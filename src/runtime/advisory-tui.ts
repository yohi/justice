// src/runtime/advisory-tui.ts
//
// TUI-side logic for the five Daily Advisory slash commands. Human interface only: it registers the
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

/** Narrow slice of the Host TUI plugin context used here. */
export interface AdvisoryTuiContext {
  readonly location: { readonly directory?: unknown } | undefined;
  readonly client: {
    rpc(definition: typeof ADVISORY_RPC_DEFINITION): {
      execute(
        input: AdvisoryRpcRequest,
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
    readonly router: { current(): { readonly type: string; readonly sessionID?: string } };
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
    };
  };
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

const NO_SESSION_TEXT = "Justice: open a session first (no session is selected).";
const BUSY_TEXT = "Justice: a Justice command is already running for this session.";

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
      const dialog = async (name: AdvisoryCommandName, message: string): Promise<void> => {
        if (disposed) return;
        try {
          await ctx.ui.dialog.alert({ title: COMMANDS[name].title, message });
        } catch {
          /* fail-open */
        }
      };

      const run = async (name: AdvisoryCommandName): Promise<void> => {
        try {
          const route = ctx.ui.router.current();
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

      return (): void => {
        disposed = true;
        inFlight.clear();
      };
    },
  };
}
