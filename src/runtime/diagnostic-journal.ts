// Display-only diagnostic journal (design §3, §6, §7): one bounded journal per server process on
// `globalThis`, and one recorder per plugin instance. Events are evidence, never state: nothing here is
// read by a product decision. Raw session ids, project ids and directories are never retained.

import { createHmac, randomBytes } from "node:crypto";
import { isAbsolute } from "node:path";
import {
  normalizeTraceEvent,
  type ContextRegistration,
  type TRACE_S4_FAILURES,
  type TRACE_S4_STATE_REASONS,
  type TraceEvent,
  type UnattributedReason,
} from "../core/diagnostic-trace/events";
import {
  formatTrace,
  type TraceEntry,
  type TraceInstance,
  type TraceSnapshot,
} from "../core/diagnostic-trace/format";
import type { S4StatusReason } from "./s4-advisory";
import type { ActivationRecordCode } from "./s4-activation-record";
import type { S4UnavailableReason } from "./s4-rpc";

// Compile-time guard against vocabulary drift (design §6.3): a new upstream reason fails the type check.
type Unlisted<Source, List extends readonly unknown[]> = Exclude<Source, List[number]>;
type AssertNone<T extends never> = T;
export type TraceVocabularyDrift = AssertNone<
  | Unlisted<S4UnavailableReason, typeof TRACE_S4_FAILURES>
  | Unlisted<S4StatusReason | Exclude<ActivationRecordCode, "ON">, typeof TRACE_S4_STATE_REASONS>
>;

export const JOURNAL_SYMBOL: symbol = Symbol.for("@yohi/justice/diagnostic-journal/1");
export const JOURNAL_LIMITS: Readonly<{ sessions: 32; eventsPerSession: 40; instances: 64 }> =
  Object.freeze({
    sessions: 32,
    eventsPerSession: 40,
    instances: 64,
  });
/** Per recorder, not shared: confirmed sessions and remembered revocations (design §6.4). */
const ATTRIBUTION_CAP = 32;
const INSTANCE_TOKEN = /^[0-9a-f]{16}$/u;
const UNKNOWN = "UNKNOWN";
const UNKNOWN_LINES: readonly string[] = Object.freeze(["trace: UNKNOWN"]);

type NewEntry = Readonly<{ instance: string; loc: string; at: string; event: TraceEvent }>;
type JournalView = Readonly<{
  entries: readonly TraceEntry[];
  instances: readonly TraceInstance[];
  dropped: number;
  evictedSessions: number;
  recordFailures: number;
}>;

/** Internal shape of the shared object; the recorder is its only caller. */
type Journal = Readonly<{
  rev: 1;
  digest(value: string): string;
  since(): string;
  open(instance: TraceInstance): void;
  context(instance: string, value: ContextRegistration): void;
  close(instance: string, at: string): void;
  append(session: string, entry: NewEntry): void;
  /** `session` null: no session data, only the current instance. */
  read(session: string | null, current: string): JournalView;
  fail(): void;
}>;

const JOURNAL_METHODS = [
  "digest",
  "since",
  "open",
  "context",
  "close",
  "append",
  "read",
  "fail",
] as const;

type SessionLog = { entries: TraceEntry[]; dropped: number };

function createJournal(since: string): Journal {
  const key = randomBytes(32);
  const instances = new Map<string, TraceInstance>();
  const sessions = new Map<string, SessionLog>(); // insertion order = least recently updated first
  let seq = 0;
  let evictedSessions = 0;
  let recordFailures = 0;

  const update = (instance: string, change: (current: TraceInstance) => TraceInstance): void => {
    const current = instances.get(instance);
    if (current !== undefined) instances.set(instance, Object.freeze(change(current)));
  };

  return Object.freeze({
    rev: 1 as const,
    digest: (value: string): string => createHmac("sha256", key).update(value).digest("hex"),
    since: (): string => since,
    open(instance: TraceInstance): void {
      instances.set(instance.instance, Object.freeze({ ...instance }));
      while (instances.size > JOURNAL_LIMITS.instances) {
        const all = [...instances.values()];
        const victim = all.find((item) => item.ended !== null) ?? all[0];
        if (victim === undefined) break;
        instances.delete(victim.instance);
      }
    },
    context(instance: string, value: ContextRegistration): void {
      update(instance, (current) => ({ ...current, context: value }));
    },
    close(instance: string, at: string): void {
      update(instance, (current) => (current.ended === null ? { ...current, ended: at } : current));
    },
    append(session: string, entry: NewEntry): void {
      const log = sessions.get(session) ?? { entries: [], dropped: 0 };
      const { event } = entry;
      // The same durable move reaches several instances; it is one fact.
      if (
        event.kind === "MOVED" &&
        log.entries.some((e) => e.event.kind === "MOVED" && e.event.seq === event.seq)
      ) {
        return;
      }
      const last = log.entries.at(-1);
      if (
        event.kind === "CONTEXT" &&
        last !== undefined &&
        last.instance === entry.instance &&
        JSON.stringify(last.event) === JSON.stringify(event)
      ) {
        const count = Math.min(last.count + 1, Number.MAX_SAFE_INTEGER);
        log.entries[log.entries.length - 1] = Object.freeze({ ...last, count, lastAt: entry.at });
      } else {
        seq += 1;
        log.entries.push(Object.freeze({ ...entry, seq, lastAt: entry.at, count: 1 }));
        if (log.entries.length > JOURNAL_LIMITS.eventsPerSession) {
          log.entries.shift();
          log.dropped += 1;
        }
      }
      sessions.delete(session);
      sessions.set(session, log);
      for (const oldest of sessions.keys()) {
        if (sessions.size <= JOURNAL_LIMITS.sessions) break;
        sessions.delete(oldest);
        evictedSessions += 1;
      }
    },
    read(session: string | null, current: string): JournalView {
      const log = session === null ? undefined : sessions.get(session);
      const entries = Object.freeze([...(log?.entries ?? [])]);
      // Scope (design §7): only instances this session's retained events refer to, plus the reader.
      const visible = new Set([current, ...entries.map((entry) => entry.instance)]);
      return Object.freeze({
        entries,
        instances: Object.freeze(
          [...instances.values()].filter((item) => visible.has(item.instance)),
        ),
        dropped: log?.dropped ?? 0,
        evictedSessions,
        recordFailures,
      });
    },
    fail(): void {
      recordFailures += 1;
    },
  });
}

const isJournal = (value: unknown): value is Journal => {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Readonly<Record<string, unknown>>;
  return (
    candidate.rev === 1 && JOURNAL_METHODS.every((name) => typeof candidate[name] === "function")
  );
};

/** The process journal, or an instance-only one when the host property cannot be used. */
function acquireJournal(
  host: object,
  since: string,
): Readonly<{ journal: Journal; sharing: TraceSnapshot["sharing"] }> {
  try {
    const existing: unknown = (host as { [key: symbol]: unknown })[JOURNAL_SYMBOL];
    if (existing === undefined) {
      const journal = createJournal(since);
      Object.defineProperty(host, JOURNAL_SYMBOL, {
        value: journal,
        enumerable: false,
        writable: false,
        configurable: false,
      });
      return { journal, sharing: "PROCESS" };
    }
    if (isJournal(existing)) return { journal: existing, sharing: "PROCESS" };
  } catch {
    // fall through to an instance-only journal
  }
  return { journal: createJournal(since), sharing: "INSTANCE_ONLY" };
}

/** Settled once; later calls are ignored. Keeps no raw value. */
export type SessionReadTicket = Readonly<{ done(session: unknown): void; failed(): void }>;
export type DiagnosticRecorder = Readonly<{
  /** Call right before an existing `session.get`; settle with its result or failure (design §6.4). */
  beginSessionRead(sessionID: string): SessionReadTicket;
  /** Dropped and counted as `EVENT` unless attribution is confirmed. */
  record(sessionID: string, event: Exclude<TraceEvent, { kind: "MOVED" }>): void;
  /** Takes a raw `session.moved` event; ignores it when the destination is this directory without a workspace. */
  moved(event: unknown): void;
  setMoves(mode: "ACTIVE" | "ENDED" | "UNAVAILABLE"): void;
  setContextRegistration(value: ContextRegistration): void;
  lines(sessionID: string): readonly string[]; // no events for an unconfirmed session
  end(): void; // nothing is added afterwards
}>;
/** What a STATUS handler gets when diagnostics is opted in; absent means diagnostics is off. */
export type DiagnosticTracePort =
  | Readonly<{ state: "ENABLED"; recorder: DiagnosticRecorder }>
  | Readonly<{ state: "UNAVAILABLE"; reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE" }>;
export type RecorderInput = Readonly<{
  instance: string; // identity.instanceToken()
  directory: string;
  projectID: string;
  now?: () => number;
  host?: object; // defaults to globalThis; tests pass their own object
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isDirectory = (value: unknown): value is string => nonEmpty(value) && isAbsolute(value);

/** Design §6.4, diagnostics only: stricter than the existing product checks and never used by them. */
function verdict(
  session: unknown,
  sessionID: string,
  projectID: string,
): "CONFIRMED" | "CHILD" | "REFUSED" {
  if (!isRecord(session) || session.id !== sessionID || session.projectID !== projectID)
    return "REFUSED";
  const { location } = session;
  if (!isRecord(location) || !isDirectory(location.directory)) return "REFUSED";
  if (location.workspaceID !== undefined || session.workspaceID !== undefined) return "REFUSED";
  return session.parentID === undefined ? "CONFIRMED" : "CHILD";
}

const NO_TICKET: SessionReadTicket = Object.freeze({
  done: (): void => {},
  failed: (): void => {},
});
const INERT: DiagnosticRecorder = Object.freeze({
  beginSessionRead: (): SessionReadTicket => NO_TICKET,
  record: (): void => {},
  moved: (): void => {},
  setMoves: (): void => {},
  setContextRegistration: (): void => {},
  lines: (): readonly string[] => UNKNOWN_LINES,
  end: (): void => {},
});

const trim = <K, V>(map: Map<K, V>, evicted: (value: V) => void): void => {
  for (const [key, value] of map) {
    if (map.size <= ATTRIBUTION_CAP) break;
    map.delete(key);
    evicted(value);
  }
};

function buildRecorder(input: RecorderInput): DiagnosticRecorder {
  const { instance, directory, projectID } = input;
  const now = input.now ?? Date.now;
  const time = (): string => {
    try {
      return `${new Date(now()).toISOString().slice(0, 19)}Z`;
    } catch {
      return UNKNOWN;
    }
  };
  const started = time();
  // Without a usable token, instances could not be told apart in a shared table.
  const shared = INSTANCE_TOKEN.test(instance)
    ? acquireJournal(input.host ?? globalThis, started)
    : { journal: createJournal(started), sharing: "INSTANCE_ONLY" as const };
  const { journal, sharing } = shared;

  const here = journal.digest(`location\0${directory}`);
  let own: TraceInstance = Object.freeze({
    instance,
    loc: here,
    started,
    ended: null,
    context: UNKNOWN,
  });
  journal.open(own);

  let moves: TraceSnapshot["moves"] = "UNAVAILABLE";
  let ended = false;
  let counter = 0; // orders reads and revocations
  let floor = 0; // newest forgotten revocation
  const confirmed = new Map<string, true>();
  const revoked = new Map<string, number>();
  const unattributed: Record<UnattributedReason, number> = {
    SCOPE_MISMATCH: 0,
    SESSION_READ_FAILED: 0,
    EVENT: 0,
  };

  const sessionKey = (sessionID: string): string =>
    journal.digest(`session\0${projectID}\0${sessionID}`);
  const revoke = (session: string): void => {
    confirmed.delete(session);
    counter += 1;
    revoked.delete(session);
    revoked.set(session, counter);
    trim(revoked, (number) => {
      floor = Math.max(floor, number);
    });
  };
  const append = (session: string, event: TraceEvent): void => {
    if (!confirmed.has(session)) {
      unattributed.EVENT += 1;
      return;
    }
    journal.append(session, { instance, loc: here, at: time(), event });
  };
  /** Every entry point is synchronous and never throws; a failure is only counted. */
  const guarded = (action: () => void): void => {
    try {
      if (!ended) action();
    } catch {
      try {
        journal.fail();
      } catch {
        // diagnostic only
      }
    }
  };

  const onMoved = (event: unknown): void => {
    if (!isRecord(event) || event.type !== "session.moved") return;
    const { data, durable, id, created } = event;
    if (!isRecord(data) || !isRecord(durable)) return;
    const { sessionID, location, projectID: target } = data;
    const { seq, aggregateID, version } = durable;
    if (!nonEmpty(sessionID) || aggregateID !== sessionID || version !== 1) return;
    if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return;
    const session = sessionKey(sessionID);
    if (!isRecord(location) || !isDirectory(location.directory) || !nonEmpty(target)) {
      revoke(session);
      return;
    }
    const otherProject = target !== projectID;
    const workspace = location.workspaceID !== undefined || data.workspaceID !== undefined;
    if (!otherProject && !workspace && location.directory === directory) return;
    let to: string;
    if (otherProject) to = "OTHER_PROJECT";
    else if (workspace) to = "WORKSPACE";
    else to = journal.digest(`location\0${location.directory}`);
    // Same envelope rule as Daily movement: an incomplete event is not an observed move.
    // It gates the record only, so a negative destination still revokes attribution.
    const complete =
      typeof id === "string" &&
      id.startsWith("evt_") &&
      typeof created === "number" &&
      Number.isFinite(created);
    try {
      if (complete) append(session, Object.freeze({ kind: "MOVED", code: "AWAY", to, seq }));
    } finally {
      // Losing the record must not keep a session that left the scope attributed.
      if (otherProject || workspace) revoke(session);
    }
  };

  return Object.freeze({
    beginSessionRead(sessionID: string): SessionReadTicket {
      try {
        if (ended || !nonEmpty(sessionID)) return NO_TICKET;
        const session = sessionKey(sessionID);
        counter += 1;
        const ticket = counter;
        let settled = false;
        const settle = (action: () => void): void => {
          if (settled) return;
          settled = true;
          guarded(action);
        };
        return Object.freeze({
          done(result: unknown): void {
            settle(() => {
              let outcome: ReturnType<typeof verdict> = "REFUSED";
              try {
                outcome = verdict(result, sessionID, projectID);
              } catch {
                // an unreadable result is a refused one
              }
              if (outcome !== "CONFIRMED") {
                revoke(session);
                if (outcome === "REFUSED") unattributed.SCOPE_MISMATCH += 1;
                return;
              }
              // A read begun before the latest revocation must not restore attribution.
              if (ticket <= Math.max(revoked.get(session) ?? 0, floor)) return;
              confirmed.delete(session);
              confirmed.set(session, true);
              trim(confirmed, () => {});
            });
          },
          failed(): void {
            settle(() => {
              revoke(session);
              unattributed.SESSION_READ_FAILED += 1;
            });
          },
        });
      } catch {
        return NO_TICKET;
      }
    },
    record(sessionID: string, event: Exclude<TraceEvent, { kind: "MOVED" }>): void {
      guarded(() => {
        const normalized = normalizeTraceEvent(event);
        if (normalized === null) {
          journal.fail();
          return;
        }
        if (nonEmpty(sessionID)) append(sessionKey(sessionID), normalized);
      });
    },
    moved(event: unknown): void {
      guarded(() => onMoved(event));
    },
    setMoves(mode: "ACTIVE" | "ENDED" | "UNAVAILABLE"): void {
      moves = mode;
    },
    setContextRegistration(value: ContextRegistration): void {
      guarded(() => {
        own = Object.freeze({ ...own, context: value });
        journal.context(instance, value);
      });
    },
    lines(sessionID: string): readonly string[] {
      try {
        const session = sessionKey(sessionID);
        const attributed = confirmed.has(session);
        const view = journal.read(attributed ? session : null, instance);
        const listed = view.instances.some((item) => item.instance === instance);
        return formatTrace({
          sharing,
          since: journal.since(),
          here,
          attributed,
          current: instance,
          currentUnattributed: { ...unattributed },
          entries: view.entries,
          // The reader can always describe itself, even after its table entry was evicted.
          instances: listed ? view.instances : [...view.instances, own],
          dropped: view.dropped,
          evictedSessions: view.evictedSessions,
          recordFailures: view.recordFailures,
          moves,
        });
      } catch {
        return UNKNOWN_LINES;
      }
    },
    end(): void {
      guarded(() => {
        const at = time();
        own = Object.freeze({ ...own, ended: at });
        journal.close(instance, at);
        ended = true;
      });
    },
  });
}

export function createDiagnosticRecorder(input: RecorderInput): DiagnosticRecorder {
  try {
    return buildRecorder(input);
  } catch {
    return INERT;
  }
}
