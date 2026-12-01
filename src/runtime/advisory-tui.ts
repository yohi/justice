// src/runtime/advisory-tui.ts
//
// TUI-side logic for the five Daily Advisory slash commands and the three S4 Advisory commands
// (`/justice-s4-on|off|status`, Native TUI only). Human interface only: it registers the
// slash commands / palette entries, calls the Server plugin over Native RPC and displays the returned
// text verbatim in a Toast (on/off) or Dialog (status/review/report). It keeps NO diagnostic logic and
// NO ON/OFF state: the Server plugin is the single source of truth. It never uses prompt, synthetic or
// any client API other than `client.rpc`, and never falls back to the LLM when the Server is unreachable.
// Structural typing only (no `@opencode/*` runtime import).
import {
  ADVISORY_COMMAND_NAMES,
  ADVISORY_RPC_DEFINITION,
  ADVISORY_RPC_UNAVAILABLE_TEXT,
  parseAdvisoryRpcResponse,
  type AdvisoryCommandName,
  type AdvisoryRpcRequest,
} from "./advisory-rpc";
import {
  S4_COMMAND_NAMES,
  S4_RPC_DEFINITION,
  parseS4RpcRequest,
  parseS4RpcResponse,
  type S4CommandName,
  type S4RpcRequest,
  type S4RpcResponse,
} from "./s4-rpc";

/** Narrow slice of the Host TUI plugin context used here. */
export interface AdvisoryTuiContext {
  readonly location: { readonly directory?: unknown } | undefined;
  readonly client: {
    /** Public V2.3.2 client: `session.create({ location })` resolves to the created SessionInfo. */
    readonly session?: {
      create(input: { readonly location: { readonly directory: string } }): Promise<unknown>;
    };
    rpc(definition: typeof ADVISORY_RPC_DEFINITION): {
      execute(
        input: AdvisoryRpcRequest,
        options?: { readonly signal?: AbortSignal },
      ): Promise<unknown>;
    };
    rpc(definition: typeof S4_RPC_DEFINITION): {
      execute(
        input: S4RpcRequest,
        options?: { readonly signal?: AbortSignal },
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
          readonly slash?: { readonly name: string };
          readonly run: () => void | false | Promise<void>;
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
    title: "Justice: Review summary",
    description: "Show the Justice review summary (read-only)",
    presentation: "dialog",
  },
  "justice-report": {
    title: "Justice: Advisory report",
    description: "Show the Justice Daily Advisory report for this session (read-only, advisory only)",
    presentation: "dialog",
  },
};

// All sizes below are ESTIMATES of the Host Dialog (characters per row, rows per page); the real
// rendering is not measured here. `dialog.set({size:"xlarge"})` gave about 115 columns on a 200-column
// terminal on Host 2.3.2, so without a usable `renderer.width` a conservative width is assumed.
const DEFAULT_DIALOG_WIDTH_CHARS = 60;
const MAX_DIALOG_WIDTH_CHARS = 100;
const MIN_DIALOG_WIDTH_CHARS = 20;
const DEFAULT_PAGE_LINES = 8;
const MIN_PAGE_LINES = 6;
const MAX_PAGE_LINES = 30;
const DIALOG_CHROME_LINES = 14;

/**
 * Rows of message text per page for a terminal `height` rows high. ESTIMATE: the Dialog's top margin
 * is assumed to grow with the screen (a quarter of the height, conservatively), the frame, title and
 * buttons take a fixed amount, and the result is bounded so a tall terminal never gets a page taller
 * than the Dialog can show. Only 24 and 40 rows were measured on Host 2.3.2.
 */
export function dialogPageBudget(height: number): number {
  const h = Math.floor(height);
  return Math.max(MIN_PAGE_LINES, Math.min(MAX_PAGE_LINES, h - DIALOG_CHROME_LINES - Math.ceil(h / 4)));
}

function visualLines(line: string, width: number): number {
  return Math.max(1, Math.ceil(line.length / Math.max(1, width)));
}

/** Cuts at most `rows * width` characters, preferring a break after a space; always takes >= 1 char. */
function takeRows(text: string, rows: number, width: number): [string, string] {
  const limit = Math.max(1, rows * width);
  if (text.length <= limit) return [text, ""];
  const window = text.slice(0, limit);
  const space = window.lastIndexOf(" ");
  const cut = space + 1 > limit / 2 ? space + 1 : limit;
  return [text.slice(0, cut), text.slice(cut)];
}

/**
 * Splits text into pages for a Dialog that can neither scroll nor grow. Display only: no character
 * of the text is dropped or reordered; the only additions are "<GAP id> <class> (cont.)" headings on
 * the continuation pages of a split GAP block. A block (heading line + lines indented by two spaces)
 * is kept together when it fits one page; otherwise it is split between its lines, and a single line
 * larger than a page is split by characters. Each page stays within `maxLines` ESTIMATED rows
 * (characters / width), including the continuation heading when one is added.
 */
export function paginateForDialog(text: string, width: number, maxLines: number): string[] {
  const w = Math.max(1, Math.floor(width));
  const budget = Math.max(1, Math.floor(maxLines));
  type Block = { lines: string[]; contHeading: string | null; placed: boolean };
  const blocks: Block[] = [];
  for (const line of text.split("\n")) {
    const last = blocks[blocks.length - 1];
    if (line.startsWith("  ") && last !== undefined) last.lines.push(line);
    else {
      const match = /^\[GAP-\d+\] \S+/u.exec(line);
      blocks.push({ lines: [line], contHeading: match === null ? null : `${match[0]} (cont.)`, placed: false });
    }
  }
  const pages: string[][] = [];
  let current: string[] = [];
  let used = 0;
  const newPage = (): void => {
    pages.push(current);
    current = [];
    used = 0;
  };
  /** Heading for a page that continues `block`; omitted when it would leave no room for content. */
  const headingFor = (block: Block): string | null =>
    block.placed && block.contHeading !== null && visualLines(block.contHeading, w) < budget
      ? block.contHeading
      : null;
  const startPage = (block: Block): void => {
    const heading = headingFor(block);
    if (heading !== null) {
      current.push(heading);
      used += visualLines(heading, w);
    }
  };
  for (const block of blocks) {
    const blockCost = block.lines.reduce((sum, line) => sum + visualLines(line, w), 0);
    if (current.length > 0 && used + blockCost > budget && blockCost <= budget) newPage();
    for (const line of block.lines) {
      let rest = line;
      do {
        if (current.length === 0) startPage(block);
        const space = budget - used;
        const cost = visualLines(rest, w);
        if (space >= cost) {
          current.push(rest);
          used += cost;
          block.placed = true;
          rest = "";
        } else if (current.length > 0 && cost <= budget - (headingFor(block) === null ? 0 : visualLines(headingFor(block) ?? "", w))) {
          newPage(); // the whole line fits a fresh page: do not split it
        } else if (space <= 0) {
          newPage();
        } else {
          const [head, tail] = takeRows(rest, space, w);
          current.push(head);
          used += visualLines(head, w);
          block.placed = true;
          rest = tail;
          newPage();
        }
      } while (rest !== "");
    }
  }
  if (current.length > 0 || pages.length === 0) pages.push(current);
  return pages.map((page) => page.join("\n"));
}

const NO_SESSION_TEXT = "Justice: open a session first (no session is selected).";
const NO_TARGET_TEXT: Readonly<Record<Exclude<AdvisoryCommandName, "justice-on">, string>> = {
  "justice-off": "Justice: no target session (nothing to turn OFF; Justice is OFF because no session is selected).",
  "justice-status":
    "Justice: no target session. Status: OFF (no session is selected; nothing was created or observed).",
  "justice-review":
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
      const dialogWidth = (): number => {
        const width: unknown = ctx.renderer?.width;
        return typeof width === "number" && Number.isFinite(width)
          ? Math.min(MAX_DIALOG_WIDTH_CHARS, Math.max(MIN_DIALOG_WIDTH_CHARS, Math.floor(width * 0.5)))
          : DEFAULT_DIALOG_WIDTH_CHARS;
      };
      const pageBudget = (): number => {
        const height: unknown = ctx.renderer?.height;
        return typeof height === "number" && Number.isFinite(height)
          ? dialogPageBudget(height)
          : DEFAULT_PAGE_LINES;
      };
      const dialog = async (name: AdvisoryCommandName, message: string): Promise<void> => {
        if (disposed) return;
        try {
          // `dialog.set` acts on the ACTIVE dialog, so it is called right after one is opened.
          const widen = (): void => {
            try {
              ctx.ui.dialog.set?.({ size: "xlarge" });
            } catch {
              /* fail-open: a narrower dialog is still readable */
            }
          };
          const title = COMMANDS[name].title;
          const pages = paginateForDialog(message, dialogWidth(), pageBudget());
          const confirm = ctx.ui.dialog.confirm;
          if (pages.length <= 1 || typeof confirm !== "function") {
            const single = ctx.ui.dialog.alert({ title, message });
            widen();
            await single;
            return;
          }
          for (let index = 0; index < pages.length; index += 1) {
            if (disposed) return;
            const page = pages[index] ?? "";
            const label = `${title} (${index + 1}/${pages.length})`;
            if (index === pages.length - 1) {
              const last = ctx.ui.dialog.alert({ title: label, message: page });
              widen();
              await last;
              return;
            }
            const pending = confirm.call(ctx.ui.dialog, {
              title: label,
              message: page,
              label: { confirm: "Next", cancel: "Close" },
            });
            widen();
            const next = await pending;
            if (next !== true) return;
          }
        } catch {
          /* fail-open */
        }
      };

      const isHome = (): boolean => {
        try {
          return ctx.ui.router.current().type === "home";
        } catch {
          return false;
        }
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
          // 1. Create an empty session (public API only; no prompt, no synthetic message).
          let created: unknown;
          try {
            const session = ctx.client.session;
            if (session === undefined || typeof session.create !== "function") throw new Error("unavailable");
            created = await session.create({ location: { directory } });
          } catch {
            if (!disposed && isHome()) await dialog(name, CREATE_FAILED_TEXT);
            return;
          }
          const info = created as { id?: unknown; location?: { directory?: unknown } } | null;
          const newId = typeof info?.id === "string" && SESSION_ID_RE.test(info.id) ? info.id : null;
          if (newId === null) {
            if (!disposed && isHome())
              await dialog(
                name,
                "Justice: ON not applied. The created session could not be identified (it was not turned ON and is left untouched).",
              );
            return;
          }
          if (info?.location?.directory !== directory) {
            if (!disposed && isHome())
              await dialog(
                name,
                `Justice: ON not applied. Session ${newId} was created but its location does not match the current location (left untouched, not turned ON).`,
              );
            return;
          }
          if (disposed) return;
          // 2a. The user may have moved while the session was being created. Navigating (or turning ON)
          //     now would hijack the screen or apply ON to a session the user is no longer looking at.
          //     The created session is left untouched (never deleted) and its id is reported.
          if (!isHome() || ctx.location?.directory !== directory) {
            toast(
              `Justice: session ${newId} was created but the screen or location changed meanwhile; it was not opened and not turned ON (left untouched). Open it and run /justice-on there if needed.`,
              "warning",
            );
            return;
          }
          // 2a'. Take the session's exclusion BEFORE navigating, so a Justice command typed in the new
          //      session cannot overlap the ON RPC. Released (only if owned) in `finally`.
          if (inFlight.has(newId)) {
            toast(BUSY_TEXT, "warning");
            return;
          }
          inFlight.add(newId);
          ownedSession = newId;
          // 2b. Navigate BEFORE the ON RPC: whatever the user types from now on goes into the target
          //     session's prompt, not into the home prompt that navigation would discard.
          let navError = false;
          try {
            if (typeof ctx.ui.router.navigate !== "function") throw new Error(NAVIGATE_UNAVAILABLE);
            ctx.ui.router.navigate({ type: "session", sessionID: newId });
          } catch {
            navError = true;
          }
          if (navError) {
            await dialog(
              name,
              `Justice: session ${newId} was created but navigation failed; it was not turned ON (ON not attempted). Open the session manually and run /justice-on there.`,
            );
            return;
          }
          // 3. Server RPC is the single source of truth for ON / Baseline. Operations performed before
          //    ON is established are not attributed by the server (existing contract).
          let response: ReturnType<typeof parseAdvisoryRpcResponse> = null;
          try {
            const raw = await ctx.client
              .rpc(ADVISORY_RPC_DEFINITION)
              .execute(
                { command: name, sessionID: newId, directory },
                { signal: AbortSignal.timeout(RPC_TIMEOUT_MS) },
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
                { signal: AbortSignal.timeout(RPC_TIMEOUT_MS) },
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
      const s4InFlight = new Set<string>();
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
       * Shows S4 text in a Dialog, paged with the existing helpers. The view is re-checked before every
       * page and right after each confirm resolves. A multi-page text without a confirm path is never
       * shown partially: a fixed UNAVAILABLE text is shown instead.
       */
      const showS4Dialog = async (
        title: string,
        text: string,
        sessionID: string,
        directory: string,
        token: number,
      ): Promise<void> => {
        try {
          const widen = (): void => {
            try {
              ctx.ui.dialog.set?.({ size: "xlarge" });
            } catch {
              /* fail-open: a narrower dialog is still readable */
            }
          };
          const pages = paginateForDialog(text, dialogWidth(), pageBudget());
          const confirm = ctx.ui.dialog.confirm;
          if (pages.length <= 1 || typeof confirm !== "function") {
            if (!isCurrentS4View(sessionID, directory, token)) return;
            const single = ctx.ui.dialog.alert({
              title,
              message: pages.length <= 1 ? text : S4_PAGING_UNAVAILABLE_TEXT,
            });
            widen();
            await single;
            return;
          }
          for (let index = 0; index < pages.length; index += 1) {
            if (!isCurrentS4View(sessionID, directory, token)) return;
            const page = pages[index] ?? "";
            const label = `${title} (${index + 1}/${pages.length})`;
            if (index === pages.length - 1) {
              const last = ctx.ui.dialog.alert({ title: label, message: page });
              widen();
              await last;
              return;
            }
            const pending = confirm.call(ctx.ui.dialog, {
              title: label,
              message: page,
              label: { confirm: "Next", cancel: "Close" },
            });
            widen();
            const next = await pending;
            if (next !== true || !isCurrentS4View(sessionID, directory, token)) return;
          }
        } catch {
          /* fail-open */
        }
      };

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
              .execute(request, { signal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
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
          commands: S4_COMMAND_NAMES.map((name) => {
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

      return (): void => {
        disposed = true;
        s4ViewToken += 1;
        inFlight.clear();
        s4InFlight.clear();
      };
    },
  };
}
