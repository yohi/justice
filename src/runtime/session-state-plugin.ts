import {
  formatSessionState,
  formatUnknownSessionState,
  hasSessionStateMarker,
  type SessionStateView,
} from "../core/session-state/format";
import { parseSessionStateOptions } from "../core/session-state/options";
import type { ContextOmission, ContextRegistration } from "../core/diagnostic-trace/events";
import type { SessionReadTicket } from "./diagnostic-journal";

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

/** Diagnostics only: notified after the fact; nothing it does can change what the hook adds. */
export type SessionStateObserver = Readonly<{
  registration(value: ContextRegistration): void;
  /** Around the `session.get` this hook already makes. */
  beginSessionRead(sessionID: string): SessionReadTicket;
  added(sessionID: string, view: SessionStateView | "LOCATION_MISMATCH"): void;
  omitted(sessionID: string, reason: ContextOmission): void;
}>;

const quietly = (notify: () => void): void => {
  try {
    notify();
  } catch {
    // diagnostic only
  }
};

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
  observer?: SessionStateObserver,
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

  const registered = (value: ContextRegistration): SessionStatePlugin => {
    quietly(() => observer?.registration(value));
    return plugin;
  };
  try {
    const option = parseSessionStateOptions(context.options?.sessionState);
    if (option !== "ENABLED") return registered(option);
    const { directory, workspaceID, project } = context.location;
    const projectID = project?.id;
    // Public session info carries no workspace identity, so a workspace-scoped location cannot be verified.
    if (workspaceID !== undefined || !nonEmpty(directory) || !nonEmpty(projectID)) return registered("CONTEXT_UNAVAILABLE");

    /** The one Host read of a request; the observer only sees its result or failure. */
    const readSession = async (sessionID: string): Promise<unknown> => {
      let ticket: SessionReadTicket | undefined;
      quietly(() => {
        ticket = observer?.beginSessionRead(sessionID);
      });
      let session: unknown;
      try {
        session = await context.session.get({ sessionID });
      } catch (error) {
        quietly(() => ticket?.failed());
        throw error;
      }
      quietly(() => ticket?.done(session));
      return session;
    };

    /** Undefined unless this is a confirmed root session of this project. */
    const locate = async (sessionID: string): Promise<"HERE" | "ELSEWHERE" | undefined> => {
      const session = await readSession(sessionID);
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
        if (place === undefined) return;
        // No await from here on: the state is read and published in one synchronous section.
        const omit = (reason: ContextOmission): void => quietly(() => observer?.omitted(sessionID, reason));
        if (disposed) return omit("DISPOSED");
        if (hasSessionStateMarker(system)) return omit("DUPLICATE_MARKER");
        let view: SessionStateView | "LOCATION_MISMATCH" = "LOCATION_MISMATCH";
        let text: string;
        try {
          if (place === "HERE") view = read(sessionID);
          text = view === "LOCATION_MISMATCH" ? formatUnknownSessionState() : formatSessionState(view);
        } catch {
          return omit("BUILD_FAILED");
        }
        try {
          system.push({ type: "text", text });
        } catch {
          return omit("ADD_FAILED");
        }
        quietly(() => observer?.added(sessionID, view));
      } catch {
        // fail-open: never reach the Host
      }
    });
  } catch {
    // fail-open: no block is added
    return registered("HOOK_FAILED");
  }
  return registered("REGISTERED");
}
