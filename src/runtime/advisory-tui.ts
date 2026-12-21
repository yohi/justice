// src/runtime/advisory-tui.ts
//
// TUI-side logic for the five Daily Advisory slash commands, the three S4 Advisory commands
// (`/justice-s4-on|off|status`, Native TUI only) and the Workflow Launcher `/justice-run <target>`.
// Human interface only: it registers the slash commands / palette entries, calls the Server plugin over
// Native RPC and displays the returned text verbatim in a Toast (on/off) or Dialog (status/review/report).
// It keeps NO diagnostic logic and NO ON/OFF state: the Server plugin is the single source of truth. It
// never uses synthetic or any client API other than `client.rpc` and `client.session.create`, and never
// falls back to the LLM when the Server is unreachable. The single exception is `/justice-run`: per
// invocation it sends exactly one `client.session.prompt` with the `brainstorming` skill attached to the
// fixed session, never retries it, never uses `session.command`, and sends nothing when the TUI observes
// that the screen or the worktree location changed immediately before sending (a Host-side session move
// the TUI has not observed is not guaranteed to stop the send).
// Structural typing only (no `@opencode/*` runtime import).
import {
  ADVISORY_COMMAND_NAMES,
  ADVISORY_RPC_DEFINITION,
  ADVISORY_RPC_UNAVAILABLE_TEXT,
  parseAdvisoryRpcResponse,
  type AdvisoryCommandName,
  type AdvisoryRpcRequest,
} from "./advisory-rpc";
import { showPagedDialog as sharedShowPagedDialog } from "./dialog-pager";
import {
  WORKFLOW_LAUNCH_COMMAND,
  WORKFLOW_LAUNCH_SKILL_ID,
  WORKFLOW_LAUNCH_TITLE,
  classifyPromptError,
  renderLaunchReport,
  renderTargetRejection,
  stepOutcomeOf,
  validateLaunchTarget,
  type SendOutcome,
  type StepOutcome,
} from "./workflow-launch";
import {
  S4_ALL_COMMAND_NAMES,
  S4_RPC_DEFINITION,
  parseS4RpcRequest,
  parseS4RpcResponse,
  type S4CommandName,
  type S4RpcRequest,
  type S4RpcResponse,
} from "./s4-rpc";

// The pager lives in `dialog-pager.ts` (shared with the Model Manager); these are kept as public exports.
export { dialogPageBudget, paginateForDialog } from "./dialog-pager";

/** Narrow slice of the Host TUI plugin context used here. */
export interface AdvisoryTuiContext {
  readonly location: { readonly directory?: unknown } | undefined;
  readonly client: {
    /** Public V2.3.2 client: `session.create({ location })` resolves to the created SessionInfo. */
    readonly session?: {
      create(input: { readonly location: { readonly directory: string } }): Promise<unknown>;
      /** Used only by `/justice-run`: one prompt with the brainstorming skill attached. */
      prompt?(
        input: {
          readonly sessionID: string;
          readonly text: string;
          readonly skills: ReadonlyArray<{ readonly id: string }>;
        },
        requestOptions?: { readonly signal?: AbortSignal },
      ): Promise<unknown>;
    };
    rpc(definition: typeof ADVISORY_RPC_DEFINITION): {
      execute(
        input: AdvisoryRpcRequest,
        options?: {
          readonly signal?: AbortSignal;
          readonly location?: { readonly directory: string };
        },
      ): Promise<unknown>;
    };
    rpc(definition: typeof S4_RPC_DEFINITION): {
      execute(
        input: S4RpcRequest,
        options?: {
          readonly signal?: AbortSignal;
          readonly location?: { readonly directory: string };
        },
      ): Promise<unknown>;
    };
  };
  readonly keymap: {
    layer(
      factory: () => {
        readonly mode?: string;
        readonly commands?: ReadonlyArray<{
          readonly id?: string;
          readonly title?: string;
          readonly description?: string;
          readonly group?: string;
          readonly palette?: true;
          readonly slash?: { readonly name: string; readonly arguments?: true };
          readonly run: (input?: string) => void | false | Promise<void>;
        }>;
      },
    ): void;
  };
  readonly ui: {
    readonly router: {
      current(): { readonly type: string; readonly sessionID?: string };
      navigate?(destination: { readonly type: "session"; readonly sessionID: string }): void;
    };
    readonly toast: {
      show(options: {
        readonly title?: string;
        readonly message: string;
        readonly variant?: "info" | "success" | "warning" | "error";
        readonly duration?: number;
      }): void;
    };
    readonly dialog: {
      alert(options: { readonly title: string; readonly message: string }): Promise<void>;
      /** Optional: without it a long text degrades to a single alert. */
      confirm?(options: {
        readonly title: string;
        readonly message: string;
        readonly label?: { readonly confirm?: string; readonly cancel?: string };
      }): Promise<boolean | undefined>;
      /** Optional: widens the dialog. Failure is ignored. */
      set?(options: { readonly size?: "medium" | "large" | "xlarge"; readonly centered?: boolean }): void;
    };
  };
  /** Optional terminal size, used only to size dialog pages. */
  readonly renderer?: { readonly height?: unknown; readonly width?: unknown };
}

export interface AdvisoryTuiPlugin {
  readonly id: string;
  readonly setup: (context: AdvisoryTuiContext) => () => void;
}

export const ADVISORY_TUI_PLUGIN_ID = "justice-daily-advisory-tui";
/** `/justice-on` takes up to two Git snapshots (15 s each on the Server side). */
const RPC_TIMEOUT_MS = 45_000;
/** `/justice-run` prompt timeout. The spec does not fix it; a timeout means "unknown" and is never resent. */
const PROMPT_TIMEOUT_MS = 30_000;
const TOAST_MS = 10_000;

type Presentation = "toast" | "dialog";
const COMMANDS: Readonly<
  Record<AdvisoryCommandName, Readonly<{ title: string; description: string; presentation: Presentation }>>
> = {
  "justice-on": {
    title: "Justice: Daily Advisory ON",
    description: "Turn Justice Daily Advisory observation ON for this session (advisory only)",
    presentation: "toast",
  },
  "justice-off": {
    title: "Justice: Daily Advisory OFF",
    description: "Turn Justice Daily Advisory observation OFF for this session",
    presentation: "toast",
  },
  "justice-status": {
    title: "Justice: Status",
    description: "Show Justice Daily Advisory status for this session (advisory only)",
    presentation: "dialog",
  },
  "justice-review": {
    title: "Justice: Review digest (current session)",
    description:
      "Show the review digest for observations directly attributed to this session (read-only, advisory only)",
    presentation: "dialog",
  },
  "justice-review-project": {
    title: "Justice: Review digest (project)",
    description: "Show the review digest for all review observations in this project (read-only, advisory only)",
    presentation: "dialog",
  },
  "justice-review-raw": {
    title: "Justice: Review raw (Project All, machine JSON, no descriptions)",
    description: "Show the existing aggregate review JSON (read-only, compatibility view)",
    presentation: "dialog",
  },
  "justice-report": {
    title: "Justice: Advisory report",
    description: "Show the Justice Daily Advisory report for this session (read-only, advisory only)",
    presentation: "dialog",
  },
};


const NO_SESSION_TEXT = "Justice: open a session first (no session is selected).";
const NO_TARGET_TEXT: Readonly<Record<Exclude<AdvisoryCommandName, "justice-on">, string>> = {
  "justice-off": "Justice: no target session (nothing to turn OFF; Justice is OFF because no session is selected).",
  "justice-status":
    "Justice: no target session. Status: OFF (no session is selected; nothing was created or observed).",
  "justice-review":
    "Justice: no target session is selected. This says nothing about whether review records exist.",
  "justice-review-project":
    "Justice: no target session is selected. This says nothing about whether review records exist.",
  "justice-review-raw":
    "Justice: no target session is selected. This says nothing about whether review records exist.",
  "justice-report":
    "Justice: no target session is selected, so nothing is observed. This says nothing about whether gaps exist.",
};
const HOME_ON_KEY = "\0home-on";
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/u;
// The create call can fail after the Host already created the session, so existence is never asserted.
const CREATE_FAILED_TEXT =
  "Justice: ON not applied. Creating an empty session failed; whether a session was created is unknown. ON was not attempted (nothing was turned ON by Justice).";
const NAVIGATE_UNAVAILABLE = "navigation failed";
const BUSY_TEXT = "Justice: a Justice command is already running for this session.";

// --- S4 Advisory (Native TUI only) ---------------------------------------------------------------
// The Server plugin (`justice-s4-advisory.execute`) is the single state holder; the TUI shows the
// returned text verbatim. Display never claims an observed execution model (Native execution is
// NOT_VERIFIED in this release). Fixed texts only: no raw error, path or credential.
const S4_COMMANDS: Readonly<
  Record<S4CommandName, Readonly<{ title: string; description: string; mutation: boolean }>>
> = {
  "justice-s4-on": {
    title: "Justice: S4 Advisory ON",
    description: "Turn Justice S4 model advisory ON for this session (advisory only, no model override)",
    mutation: true,
  },
  "justice-s4-off": {
    title: "Justice: S4 Advisory OFF",
    description: "Turn Justice S4 model advisory OFF for this session",
    mutation: true,
  },
  "justice-s4-status": {
    title: "Justice: S4 Status (snapshot)",
    description: "Show a point-in-time snapshot of Justice S4 advisory for this session (read-only)",
    mutation: false,
  },
  "justice-s4-routing-on": {
    title: "Justice: S4 Subagent Routing ON",
    description: "Opt in to automatic S4 model completion for eligible Native subagent calls in this session",
    mutation: true,
  },
  "justice-s4-routing-off": {
    title: "Justice: S4 Subagent Routing OFF",
    description: "Opt out of automatic S4 model completion for Native subagent calls in this session",
    mutation: true,
  },
  "justice-s4-routing-status": {
    title: "Justice: S4 Subagent Routing Status",
    description: "Show independent session-scoped S4 Subagent Routing opt-in state and Request ID marker guidance",
    mutation: false,
  },
};
const S4_NO_SESSION_TEXT =
  "Justice S4 Advisory: no session is selected. Open a session first (nothing was sent, created or changed).";
const S4_UNAVAILABLE_TEXT =
  "Justice S4 Advisory: UNAVAILABLE. The S4 request could not be sent for this view (nothing was sent or changed).";
const S4_INVALID_RESPONSE_TEXT =
  "Justice S4 Advisory: UNAVAILABLE (invalid server response). The result and the S4 state are UNKNOWN. Not retried; run /justice-s4-status to check.";
const S4_UNKNOWN_TEXT =
  "Justice S4 Advisory: result UNKNOWN. The request timed out or the connection failed, so the S4 state was not confirmed. Not retried; run /justice-s4-status to check.";
const S4_PAGING_UNAVAILABLE_TEXT =
  "Justice S4 Advisory: UNAVAILABLE. The result needs several dialog pages, which this view cannot show safely, so no partial result is shown.";
const S4_BUSY_TEXT = "Justice S4 Advisory: an S4 command is already running for this session.";

export function createAdvisoryTuiPlugin(): AdvisoryTuiPlugin {
  return {
    id: ADVISORY_TUI_PLUGIN_ID,
    setup: (ctx): (() => void) => {
      let disposed = false;
      const inFlight = new Set<string>();
      const s4InFlight = new Set<string>();

      const toast = (
        message: string,
        variant: "info" | "success" | "warning" | "error",
      ): void => {
        if (disposed) return;
        try {
          ctx.ui.toast.show({ title: "Justice", message, variant, duration: TOAST_MS });
        } catch {
          /* fail-open: display failure must not reach the Host */
        }
      };
      const showPagedDialog = (
        title: string,
        message: string,
        isCurrent: () => boolean,
        multiPageWithoutConfirm: string,
      ): Promise<void> =>
        sharedShowPagedDialog({ dialog: ctx.ui.dialog, renderer: ctx.renderer, title, message, isCurrent, multiPageWithoutConfirm });
      // Daily: a long text without confirm degrades to a single alert with the full text.
      const dialog = (name: AdvisoryCommandName, message: string): Promise<void> =>
        showPagedDialog(COMMANDS[name].title, message, () => !disposed, message);

      const isHome = (): boolean => {
        try {
          return ctx.ui.router.current().type === "home";
        } catch {
          return false;
        }
      };

      type HomeOpenResult =
        | Readonly<{ kind: "OPENED"; sessionID: string }> // every lock requested in `claim` is held; caller must release them
        | Readonly<{ kind: "CREATE_FAILED" }>
        | Readonly<{ kind: "UNIDENTIFIED" }>
        | Readonly<{ kind: "LOCATION_MISMATCH"; sessionID: string }>
        | Readonly<{ kind: "MOVED"; sessionID: string }> // screen or location changed during create
        | Readonly<{ kind: "BUSY"; sessionID: string }> // a requested lock was already held; nothing acquired
        | Readonly<{ kind: "NAVIGATE_FAILED"; sessionID: string }> // locks acquired here are released before returning
        | Readonly<{ kind: "DISPOSED" }>;

      /**
       * Home session-opening step shared by `/justice-on` and `/justice-run`: create an empty session
       * (public API only), validate it, claim the exclusion locks for the new ID BEFORE navigating, then
       * navigate. It shows nothing; callers map each result to their own text.
       */
      const openHomeSession = async (
        directory: string,
        claim: Readonly<{ s4: boolean }>,
      ): Promise<HomeOpenResult> => {
        // 1. Create an empty session (public API only; no prompt, no synthetic message).
        let created: unknown;
        try {
          const session = ctx.client.session;
          if (session === undefined || typeof session.create !== "function") throw new Error("unavailable");
          created = await session.create({ location: { directory } });
        } catch {
          return { kind: "CREATE_FAILED" };
        }
        const info = created as { id?: unknown; location?: { directory?: unknown } } | null;
        const newId = typeof info?.id === "string" && SESSION_ID_RE.test(info.id) ? info.id : null;
        if (newId === null) return { kind: "UNIDENTIFIED" };
        if (info?.location?.directory !== directory) return { kind: "LOCATION_MISMATCH", sessionID: newId };
        if (disposed) return { kind: "DISPOSED" };
        // 2a. The user may have moved while the session was being created. Navigating now would hijack
        //     the screen or act on a session the user is no longer looking at. The created session is
        //     left untouched (never deleted) and its id is reported.
        if (!isHome() || ctx.location?.directory !== directory) return { kind: "MOVED", sessionID: newId };
        // 2a'. Take the session's exclusion BEFORE navigating, so a Justice command typed in the new
        //      session cannot overlap the following RPCs.
        if (inFlight.has(newId) || (claim.s4 && s4InFlight.has(newId))) return { kind: "BUSY", sessionID: newId };
        inFlight.add(newId);
        if (claim.s4) s4InFlight.add(newId);
        // 2b. Navigate BEFORE any RPC: whatever the user types from now on goes into the target
        //     session's prompt, not into the home prompt that navigation would discard.
        let navError = false;
        try {
          if (typeof ctx.ui.router.navigate !== "function") throw new Error(NAVIGATE_UNAVAILABLE);
          ctx.ui.router.navigate({ type: "session", sessionID: newId });
        } catch {
          navError = true;
        }
        if (navError) {
          inFlight.delete(newId);
          if (claim.s4) s4InFlight.delete(newId);
          return { kind: "NAVIGATE_FAILED", sessionID: newId };
        }
        return { kind: "OPENED", sessionID: newId };
      };

      const runHome = async (name: AdvisoryCommandName): Promise<void> => {
        if (name !== "justice-on") {
          const text = NO_TARGET_TEXT[name];
          if (COMMANDS[name].presentation === "toast") toast(text, "info");
          else await dialog(name, text);
          return;
        }
        const directory = ctx.location?.directory;
        if (typeof directory !== "string" || directory.length === 0) {
          await dialog(name, ADVISORY_RPC_UNAVAILABLE_TEXT);
          return;
        }
        if (inFlight.has(HOME_ON_KEY)) {
          toast(BUSY_TEXT, "warning");
          return;
        }
        inFlight.add(HOME_ON_KEY);
        // The created session's own exclusion key, held from before navigation until the ON RPC ends.
        let ownedSession: string | null = null;
        try {
          const opened = await openHomeSession(directory, { s4: false });
          switch (opened.kind) {
            case "CREATE_FAILED":
              if (!disposed && isHome()) await dialog(name, CREATE_FAILED_TEXT);
              return;
            case "UNIDENTIFIED":
              if (!disposed && isHome())
                await dialog(
                  name,
                  "Justice: ON not applied. The created session could not be identified (it was not turned ON and is left untouched).",
                );
              return;
            case "LOCATION_MISMATCH":
              if (!disposed && isHome())
                await dialog(
                  name,
                  `Justice: ON not applied. Session ${opened.sessionID} was created but its location does not match the current location (left untouched, not turned ON).`,
                );
              return;
            case "DISPOSED":
              return;
            case "MOVED":
              toast(
                `Justice: session ${opened.sessionID} was created but the screen or location changed meanwhile; it was not opened and not turned ON (left untouched). Open it and run /justice-on there if needed.`,
                "warning",
              );
              return;
            case "BUSY":
              toast(BUSY_TEXT, "warning");
              return;
            case "NAVIGATE_FAILED":
              await dialog(
                name,
                `Justice: session ${opened.sessionID} was created but navigation failed; it was not turned ON (ON not attempted). Open the session manually and run /justice-on there.`,
              );
              return;
            case "OPENED":
              break;
          }
          const newId = opened.sessionID;
          ownedSession = newId;
          // 3. Server RPC is the single source of truth for ON / Baseline. Operations performed before
          //    ON is established are not attributed by the server (existing contract).
          let response: ReturnType<typeof parseAdvisoryRpcResponse> = null;
          try {
            const raw = await ctx.client
              .rpc(ADVISORY_RPC_DEFINITION)
              .execute(
                { command: name, sessionID: newId, directory },
                {
                  signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
                  location: { directory },
                },
              );
            response = parseAdvisoryRpcResponse(raw);
          } catch {
            response = null;
          }
          if (disposed) return;
          // The result always names the session, so it is never mistaken for another session's state.
          if (response === null) {
            await dialog(
              name,
              `Justice: ON could not be confirmed for session ${newId} (the server result is unknown; it may or may not be ON). Run /justice-status in that session.`,
            );
          } else if (response.outcome !== "OK") {
            await dialog(
              name,
              `Justice: session ${newId} was created but ON is not established.\n${response.text}`,
            );
          } else {
            toast(`${response.text} (session ${newId})`, "info");
          }
        } catch {
          if (!disposed && isHome()) await dialog(name, ADVISORY_RPC_UNAVAILABLE_TEXT);
        } finally {
          inFlight.delete(HOME_ON_KEY);
          if (ownedSession !== null) inFlight.delete(ownedSession);
        }
      };

      const run = async (name: AdvisoryCommandName): Promise<void> => {
        try {
          const route = ctx.ui.router.current();
          if (route.type === "home") {
            await runHome(name);
            return;
          }
          const sessionID = route.type === "session" ? route.sessionID : undefined;
          if (typeof sessionID !== "string" || sessionID.length === 0) {
            toast(NO_SESSION_TEXT, "warning");
            return;
          }
          const directory = ctx.location?.directory;
          if (typeof directory !== "string" || directory.length === 0) {
            await dialog(name, ADVISORY_RPC_UNAVAILABLE_TEXT);
            return;
          }
          if (inFlight.has(sessionID)) {
            toast(BUSY_TEXT, "warning");
            return;
          }
          inFlight.add(sessionID);
          let response: ReturnType<typeof parseAdvisoryRpcResponse> = null;
          try {
            const raw = await ctx.client
              .rpc(ADVISORY_RPC_DEFINITION)
              .execute(
                { command: name, sessionID, directory },
                {
                  signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
                  location: { directory },
                },
              );
            response = parseAdvisoryRpcResponse(raw);
          } catch {
            response = null; // RPC failure, disconnect or timeout: fixed text only, never the raw error.
          } finally {
            inFlight.delete(sessionID);
          }
          const currentRoute = (():
            | ReturnType<AdvisoryTuiContext["ui"]["router"]["current"]>
            | undefined => {
            try {
              return ctx.ui.router.current();
            } catch {
              return undefined;
            }
          })();
          if (currentRoute?.type !== "session" || currentRoute.sessionID !== sessionID) return;
          if (response === null) {
            await dialog(name, ADVISORY_RPC_UNAVAILABLE_TEXT);
            return;
          }
          // Anything but a clean OK goes to the Dialog so the reason can never be cut off.
          if (COMMANDS[name].presentation === "toast" && response.outcome === "OK") {
            toast(response.text, "info");
            return;
          }
          await dialog(name, response.text);
        } catch {
          await dialog(name, ADVISORY_RPC_UNAVAILABLE_TEXT);
        }
      };

      // --- S4 Advisory ---------------------------------------------------------------------------
      /** Local view token: bumped by every dispatched S4 command and by dispose. */
      let s4ViewToken = 0;

      /** True only while the S4 result still belongs to the view that started the command. */
      const isCurrentS4View = (sessionID: string, directory: string, token: number): boolean => {
        if (disposed || token !== s4ViewToken) return false;
        try {
          const route = ctx.ui.router.current();
          return route.type === "session" && route.sessionID === sessionID && ctx.location?.directory === directory;
        } catch {
          return false;
        }
      };

      /**
       * Shows S4 text with the shared pager. The S4 view is re-checked before every page and right
       * after each confirm resolves. A multi-page text without a confirm path is never shown
       * partially: a fixed UNAVAILABLE text is shown instead.
       */
      const showS4Dialog = (
        title: string,
        text: string,
        sessionID: string,
        directory: string,
        token: number,
      ): Promise<void> =>
        showPagedDialog(
          title,
          text,
          () => isCurrentS4View(sessionID, directory, token),
          S4_PAGING_UNAVAILABLE_TEXT,
        );

      /** STATUS is a point-in-time snapshot shown in a paged Dialog. */
      const showS4Status = (text: string, sessionID: string, directory: string, token: number): Promise<void> =>
        showS4Dialog(S4_COMMANDS["justice-s4-status"].title, text, sessionID, directory, token);

      const runS4 = async (name: S4CommandName): Promise<void> => {
        const spec = S4_COMMANDS[name];
        const title = spec.title;
        try {
          let route: ReturnType<AdvisoryTuiContext["ui"]["router"]["current"]>;
          try {
            route = ctx.ui.router.current();
          } catch {
            toast(S4_UNAVAILABLE_TEXT, "warning");
            return;
          }
          // No selected session (home or otherwise): no RPC and never a session creation.
          const sessionID = route.type === "session" ? route.sessionID : undefined;
          if (typeof sessionID !== "string" || sessionID.length === 0) {
            toast(S4_NO_SESSION_TEXT, "warning");
            return;
          }
          const directory = ctx.location?.directory;
    const request = parseS4RpcRequest({ command: name, sessionID, directory });
          if (request === null) {
            toast(S4_UNAVAILABLE_TEXT, "warning");
            return;
          }
          if (s4InFlight.has(sessionID)) {
            toast(S4_BUSY_TEXT, "warning");
            return;
          }
          s4InFlight.add(sessionID);
          s4ViewToken += 1;
          const token = s4ViewToken;
          let response: S4RpcResponse | null = null;
          let transportFailed = false;
          try {
            const raw = await ctx.client
              .rpc(S4_RPC_DEFINITION)
              .execute(request, {
                signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
                location: { directory: request.directory },
              });
            response = parseS4RpcResponse(raw);
          } catch {
            transportFailed = true; // timeout or transport failure: state UNKNOWN, never retried.
          } finally {
            s4InFlight.delete(sessionID);
          }
          if (!isCurrentS4View(request.sessionID, request.directory, token)) return;
          if (transportFailed) {
            await showS4Dialog(title, S4_UNKNOWN_TEXT, request.sessionID, request.directory, token);
            return;
          }
          if (response === null) {
            await showS4Dialog(title, S4_INVALID_RESPONSE_TEXT, request.sessionID, request.directory, token);
            return;
          }
          if (response.outcome === "OK" && spec.mutation) {
            toast(response.text, "success");
            return;
          }
          if (response.outcome === "OK") {
            await showS4Status(response.text, request.sessionID, request.directory, token);
            return;
          }
          // REJECTED / UNAVAILABLE (including SUPERSEDED): the reason goes to a Dialog, never a Toast.
          await showS4Dialog(title, response.text, request.sessionID, request.directory, token);
        } catch {
          /* fail-open: an S4 display failure must never reach the Host */
        }
      };

      // --- Workflow Launcher (/justice-run) --------------------------------------------------------
      /** True only while the TUI still shows the fixed session at the start location. */
      const expectedLaunchState = (sessionID: string, directory: string): boolean => {
        if (disposed) return false;
        try {
          const route = ctx.ui.router.current();
          return route.type === "session" && route.sessionID === sessionID && ctx.location?.directory === directory;
        } catch {
          return false;
        }
      };

      /**
       * Steps 4-9 on the fixed session: Daily ON, S4 ON, one prompt, one result dialog. The caller has
       * already acquired the exclusion locks flagged in `owns`; they are released here, and only those.
       */
      const launchOnFixedSession = async (
        sessionID: string,
        directory: string,
        target: string,
        owns: Readonly<{ daily: boolean; s4: boolean }>,
      ): Promise<void> => {
        let report: string;
        try {
          let daily: StepOutcome;
          try {
            const raw = await ctx.client
              .rpc(ADVISORY_RPC_DEFINITION)
              .execute(
                { command: "justice-on", sessionID, directory },
                { signal: AbortSignal.timeout(RPC_TIMEOUT_MS), location: { directory } },
              );
            daily = stepOutcomeOf(parseAdvisoryRpcResponse(raw));
          } catch {
            daily = "UNKNOWN";
          }
          if (disposed) return;
          let s4: StepOutcome;
          const s4Request = parseS4RpcRequest({ command: "justice-s4-on", sessionID, directory });
          if (s4Request === null) {
            s4 = "NOT_ESTABLISHED";
          } else {
            s4ViewToken += 1;
            try {
              const raw = await ctx.client
                .rpc(S4_RPC_DEFINITION)
                .execute(s4Request, {
                  signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
                  location: { directory: s4Request.directory },
                });
              s4 = stepOutcomeOf(parseS4RpcResponse(raw));
            } catch {
              s4 = "UNKNOWN";
            }
          }
          if (disposed) return;
          let send: SendOutcome;
          if (!expectedLaunchState(sessionID, directory)) {
            send = { kind: "NOT_SENT_STATE_CHANGED" };
          } else {
            const session = ctx.client.session;
            if (session === undefined || typeof session.prompt !== "function") {
              send = { kind: "FAILED", tag: "PROMPT_UNAVAILABLE" };
            } else {
              // Exactly one call: there is no retry path and no other route (never `session.command`).
              try {
                await session.prompt(
                  { sessionID, text: target, skills: [{ id: WORKFLOW_LAUNCH_SKILL_ID }] },
                  { signal: AbortSignal.timeout(PROMPT_TIMEOUT_MS) },
                );
                send = { kind: "SENT" };
              } catch (error) {
                const classified = classifyPromptError(error);
                send = classified.kind === "FAILED" ? { kind: "FAILED", tag: classified.tag } : { kind: "UNKNOWN" };
              }
            }
          }
          if (disposed) return;
          report = renderLaunchReport({ sessionID, daily, s4, send });
        } finally {
          if (owns.daily) inFlight.delete(sessionID);
          if (owns.s4) s4InFlight.delete(sessionID);
        }
        if (!disposed) await showPagedDialog(WORKFLOW_LAUNCH_TITLE, report, () => !disposed, report);
      };

      const homeLaunchRejection = (opened: Exclude<HomeOpenResult, { kind: "OPENED" }>): string | null => {
        const prefix = "Justice: /justice-run did not send anything.";
        const left = "it was left untouched (no ON, no send).";
        switch (opened.kind) {
          case "CREATE_FAILED":
            return `${prefix} Creating an empty session failed; whether a session was created is unknown.`;
          case "UNIDENTIFIED":
            return `${prefix} The created session could not be identified (left untouched).`;
          case "LOCATION_MISMATCH":
            return `${prefix} Session ${opened.sessionID} was created but its location does not match the current location; ${left}`;
          case "MOVED":
            return `${prefix} Session ${opened.sessionID} was created but the screen or location changed meanwhile; ${left}`;
          case "BUSY":
            return `${prefix} Session ${opened.sessionID} was created but a Justice command is already running for it; ${left}`;
          case "NAVIGATE_FAILED":
            return `${prefix} Session ${opened.sessionID} was created but navigation failed; ${left}`;
          case "DISPOSED":
            return null;
        }
      };

      /** Home: create + navigate (both locks claimed before navigation), then the shared steps 4-9. */
      const launchFromHome = async (directory: string, target: string): Promise<void> => {
        if (inFlight.has(HOME_ON_KEY)) {
          toast(BUSY_TEXT, "warning");
          return;
        }
        inFlight.add(HOME_ON_KEY);
        try {
          const opened = await openHomeSession(directory, { s4: true });
          if (opened.kind !== "OPENED") {
            const text = homeLaunchRejection(opened);
            if (text !== null && !disposed) await showPagedDialog(WORKFLOW_LAUNCH_TITLE, text, () => !disposed, text);
            return;
          }
          // Both locks for the created session are held by this invocation; steps 4-9 release them.
          await launchOnFixedSession(opened.sessionID, directory, target, { daily: true, s4: true });
        } finally {
          inFlight.delete(HOME_ON_KEY);
        }
      };

      const runLaunch = async (input?: string): Promise<void> => {
        try {
          // 1. Validate before reading the route, creating a session or calling any RPC.
          const validated = validateLaunchTarget(input);
          if (!validated.ok) {
            await showPagedDialog(
              WORKFLOW_LAUNCH_TITLE,
              renderTargetRejection(validated.reason),
              () => !disposed,
              renderTargetRejection(validated.reason),
            );
            return;
          }
          const target = validated.target;
          const route = ctx.ui.router.current();
          const directory = ctx.location?.directory;
          if (typeof directory !== "string" || directory.length === 0) {
            await showPagedDialog(WORKFLOW_LAUNCH_TITLE, ADVISORY_RPC_UNAVAILABLE_TEXT, () => !disposed, ADVISORY_RPC_UNAVAILABLE_TEXT);
            return;
          }
          if (route.type === "home") {
            await launchFromHome(directory, target);
            return;
          }
          const sessionID = route.type === "session" ? route.sessionID : undefined;
          if (typeof sessionID !== "string" || !SESSION_ID_RE.test(sessionID)) {
            toast(NO_SESSION_TEXT, "warning");
            return;
          }
          if (inFlight.has(sessionID) || s4InFlight.has(sessionID)) {
            toast(BUSY_TEXT, "warning");
            return;
          }
          inFlight.add(sessionID);
          s4InFlight.add(sessionID);
          await launchOnFixedSession(sessionID, directory, target, { daily: true, s4: true });
        } catch {
          /* fail-open: a launcher failure must never reach the Host */
        }
      };

      ctx.keymap.layer(() => ({
        // `global` is required: the default `base` mode did not offer the slash commands (checked on Host 2.3.2).
        mode: "global",
        commands: ADVISORY_COMMAND_NAMES.map((name) => ({
          id: `justice.advisory.${name}`,
          title: COMMANDS[name].title,
          description: COMMANDS[name].description,
          group: "Justice",
          palette: true as const,
          slash: { name },
          run: (): Promise<void> => run(name),
        })),
      }));

      // A separate layer so the Daily layer above stays exactly as before; a failure here never
      // affects the Daily commands (fail-open).
      try {
        ctx.keymap.layer(() => ({
          mode: "global",
          commands: S4_ALL_COMMAND_NAMES.map((name) => {
            const spec = S4_COMMANDS[name];
            return {
              id: `justice.s4.${name}`,
              title: spec.title,
              description: spec.description,
              group: "Justice",
              palette: true as const,
              slash: { name },
              run: (): Promise<void> => runS4(name),
            };
          }),
        }));
      } catch {
        /* fail-open: S4 commands are unavailable, Daily commands are unaffected */
      }

      // A third layer for the launcher; no palette entry because it is useless without an argument.
      try {
        ctx.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: `justice.launcher.${WORKFLOW_LAUNCH_COMMAND}`,
              title: "Justice: Run workflow (brainstorming)",
              description:
                "Turn Daily Advisory and S4 ON, then start brainstorming once with the given one-line target (advisory only)",
              group: "Justice",
              slash: { name: WORKFLOW_LAUNCH_COMMAND, arguments: true as const },
              run: (input?: string): Promise<void> => runLaunch(input),
            },
          ],
        }));
      } catch {
        /* fail-open: the launcher is unavailable, Daily and S4 commands are unaffected */
      }

      return (): void => {
        disposed = true;
        s4ViewToken += 1;
        inFlight.clear();
        s4InFlight.clear();
      };
    },
  };
}
