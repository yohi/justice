import {
  formatSessionState,
  formatUnknownSessionState,
  hasSessionStateMarker,
  type SessionStateView,
} from "../core/session-state/format";
import { parseSessionStateOptions } from "../core/session-state/options";

export type SessionStateContextEvent = { readonly sessionID: string; system: unknown[] };

export type SessionStatePluginContext = Readonly<{
  options?: Readonly<Record<string, unknown>>;
  location: Readonly<{ directory?: string; workspaceID?: string; project?: Readonly<{ id?: string }> }>;
  session: Readonly<{
    get(input: { sessionID: string }): Promise<unknown>;
    hook(
      name: "context",
      cb: (event: SessionStateContextEvent) => Promise<void>,
    ): Promise<{ dispose(): Promise<void> | void }>;
  }>;
}>;

export type SessionStatePlugin = Readonly<{ dispose(): Promise<void> }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/**
 * Independent, Default-OFF context hook (`options.sessionState`). For each request of a verified root
 * session it adds one short block with the state that `read` returns at that moment. It holds no state,
 * changes none, listens to no move event and is fail-open.
 */
export async function registerSessionStatePlugin(
  context: SessionStatePluginContext,
  read: (sessionID: string) => SessionStateView,
): Promise<SessionStatePlugin> {
  let disposed = false;
  let registration: { dispose(): Promise<void> | void } | undefined;
  const plugin: SessionStatePlugin = Object.freeze({
    async dispose(): Promise<void> {
      disposed = true;
      const current = registration;
      registration = undefined;
      try {
        await current?.dispose();
      } catch {
        // fail-open
      }
    },
  });

  try {
    if (parseSessionStateOptions(context.options?.sessionState) !== "ENABLED") return plugin;
    const { directory, workspaceID, project } = context.location;
    const projectID = project?.id;
    // Public session info carries no workspace identity, so a workspace-scoped location cannot be verified.
    if (workspaceID !== undefined || !nonEmpty(directory) || !nonEmpty(projectID)) return plugin;

    /** Undefined unless this is a confirmed root session of this project. */
    const locate = async (sessionID: string): Promise<"HERE" | "ELSEWHERE" | undefined> => {
      const session = await context.session.get({ sessionID });
      if (!isRecord(session) || session.id !== sessionID || session.projectID !== projectID) return undefined;
      if (session.workspaceID !== undefined || session.parentID !== undefined) return undefined;
      if (!isRecord(session.location) || !nonEmpty(session.location.directory)) return undefined;
      return session.location.directory === directory ? "HERE" : "ELSEWHERE";
    };

    registration = await context.session.hook("context", async (event): Promise<void> => {
      try {
        const { sessionID, system } = event;
        if (disposed || !nonEmpty(sessionID) || !Array.isArray(system)) return;
        const place = await locate(sessionID);
        // No await from here on: the state is read and published in one synchronous section.
        if (disposed || place === undefined || hasSessionStateMarker(system)) return;
        const text = place === "HERE" ? formatSessionState(read(sessionID)) : formatUnknownSessionState();
        system.push({ type: "text", text });
      } catch {
        // fail-open: never reach the Host
      }
    });
  } catch {
    // fail-open: no block is added
  }
  return plugin;
}
