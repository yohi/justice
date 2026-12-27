// Text of the diagnostic trace appended to STATUS (design §8). Lines report past observations in arrival
// order; nothing is inferred. Any value outside the fixed shapes turns the whole trace into UNKNOWN.

import {
  normalizeTraceEvent,
  TRACE_CONTEXT_REGISTRATIONS,
  TRACE_LOCATION_DIGEST,
  type ContextRegistration,
  type TraceEvent,
  type TraceView,
  type UnattributedReason,
} from "./events";

export type TraceEntry = Readonly<{
  seq: number;
  at: string;
  lastAt: string;
  count: number;
  instance: string;
  loc: string;
  event: TraceEvent;
}>;
export type TraceInstance = Readonly<{
  instance: string;
  loc: string;
  started: string;
  ended: string | null;
  context: ContextRegistration;
}>;
export type TraceSnapshot = Readonly<{
  sharing: "PROCESS" | "INSTANCE_ONLY";
  since: string;
  here: string;
  attributed: boolean; // false: no entries, and only the current instance
  current: string; // token of the instance that runs STATUS
  currentUnattributed: Readonly<Record<UnattributedReason, number>>;
  entries: readonly TraceEntry[];
  instances: readonly TraceInstance[];
  dropped: number; // this session
  evictedSessions: number;
  recordFailures: number; // whole process
  moves: "ACTIVE" | "ENDED" | "UNAVAILABLE";
}>;

const MAX_LINE = 400;
const UNKNOWN_LINE = "trace: UNKNOWN";
const UNATTRIBUTED_ORDER = ["SCOPE_MISMATCH", "SESSION_READ_FAILED", "EVENT"] as const;
const HEAD = "trace: past events of this session, not current state.";
const PROCESS = "trace.process: all sessions in this server process, not this session.";
const NOT_OBSERVED = "trace.events: NOT_OBSERVED (no retained record)";
const NOT_ATTRIBUTED = "trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)";
const NOTE =
  "trace.note=Missing events are not proof that nothing happened. Events before journalSince, in another process, in an instance with diagnostics off, not attributed to a session, or dropped are unknown.";
const LOCATION =
  "trace.location=Each location is where the record was made, not where the session is now. Only MOVED lines show an observed move. Lines are in arrival order. instanceUnattributed is not specific to this session.";

const TIME = String.raw`(?:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ|UNKNOWN)`;
const TOKEN = String.raw`(?:[0-9a-f]{16}|UNKNOWN)`;
const LABEL = String.raw`(?:HERE|OTHER_\d+)`;
const NUM = String.raw`\d+`;
const CODE = String.raw`[A-Z][A-Z0-9_]{0,63}`;
const STATE = String.raw`(?:OFF|UNAVAILABLE|UNKNOWN):${CODE}`;
const FIXED_LINES = [UNKNOWN_LINE, NOT_OBSERVED, NOT_ATTRIBUTED, NOTE, LOCATION];
const EVENT = [
  String.raw`DAILY (?:ON epoch=${NUM} baseline=${CODE}|ON_FAILED reason=${CODE}|OFF_EXPLICIT|OFF_BY_OWNER_ELSEWHERE)`,
  String.raw`(?:S4|ROUTING) (?:ON|OFF_EXPLICIT|OFF_BY_OWNER_ELSEWHERE|ON_FAILED reason=${CODE})`,
  String.raw`FOLLOW (?:ARRIVED daily=${CODE} s4=${CODE} routing=${CODE}|WAIT_LIMIT|REFUSED reason=${CODE})`,
  String.raw`WORKTREE_CREATE (?:COMPLETED|FAILED|UNKNOWN)`,
  String.raw`MOVED AWAY to=(?:${LABEL}|OTHER_PROJECT|WORKSPACE)`,
  String.raw`CONTEXT ADDED (?:LOCATION_MISMATCH|daily=(?:READY|${STATE}) s4=(?:ON|${STATE}) routing=(?:ON|${STATE}))`,
  String.raw`CONTEXT OMITTED reason=${CODE}`,
].join("|");

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const pattern = (body: string): RegExp => new RegExp(`^(?:${body})$`, "u");

export const TRACE_LINE_PATTERNS: readonly RegExp[] = Object.freeze([
  ...FIXED_LINES.map((line) => pattern(escape(line))),
  pattern("trace: UNAVAILABLE \\((?:CONFIG_INVALID|CONTEXT_UNAVAILABLE)\\)"),
  pattern(
    `${escape(HEAD)} sharing=(?:PROCESS|INSTANCE_ONLY) events=(?:${NUM}|UNAVAILABLE) dropped=(?:${NUM}|UNAVAILABLE)`,
  ),
  pattern(`${escape(PROCESS)} journalSince=${TIME} evictedSessions=${NUM} recordFailures=${NUM}`),
  pattern(
    `trace\\.instance: ${TOKEN} loc=${LABEL} started=${TIME} ended=(?:${TIME}|NOT_OBSERVED) context=(?:${TRACE_CONTEXT_REGISTRATIONS.join("|")})( instanceUnattributed=(?:NONE|[A-Z_]+:${NUM}(?:,[A-Z_]+:${NUM})*))?`,
  ),
  pattern(`trace\\.${NUM}: ${TIME} ${TOKEN} ${LABEL} (?:${EVENT})(?: count=${NUM} last=${TIME})?`),
  pattern(
    `trace\\.coverage: launch=NOT_OBSERVED worktreeCreate=NATIVE_TOOL_ONLY moves=(?:ACTIVE|ENDED|UNAVAILABLE) provider=NOT_OBSERVED llm=NOT_OBSERVED nativeExecution=NOT_OBSERVED`,
  ),
]);

class Invalid extends Error {}

function check(ok: boolean): asserts ok {
  if (!ok) throw new Invalid();
}

const isTime = (value: unknown): value is string =>
  typeof value === "string" && pattern(TIME).test(value);
const isToken = (value: unknown): value is string =>
  typeof value === "string" && pattern(TOKEN).test(value);
const isLoc = (value: unknown): value is string =>
  typeof value === "string" && TRACE_LOCATION_DIGEST.test(value);
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

function validate(snapshot: TraceSnapshot): TraceSnapshot {
  check(snapshot.sharing === "PROCESS" || snapshot.sharing === "INSTANCE_ONLY");
  check(isTime(snapshot.since) && isLoc(snapshot.here) && isToken(snapshot.current));
  check(typeof snapshot.attributed === "boolean");
  check(UNATTRIBUTED_ORDER.every((reason) => isCount(snapshot.currentUnattributed[reason])));
  check(
    isCount(snapshot.dropped) &&
      isCount(snapshot.evictedSessions) &&
      isCount(snapshot.recordFailures),
  );
  check(["ACTIVE", "ENDED", "UNAVAILABLE"].includes(snapshot.moves));
  check(snapshot.attributed || snapshot.entries.length === 0);
  const entries = snapshot.entries.map((item) => {
    const event = normalizeTraceEvent(item.event);
    check(event !== null && isCount(item.seq) && isCount(item.count) && item.count >= 1);
    check(isTime(item.at) && isTime(item.lastAt) && isToken(item.instance) && isLoc(item.loc));
    return { ...item, event };
  });
  const referenced = new Set([snapshot.current, ...entries.map((item) => item.instance)]);
  for (const item of snapshot.instances) {
    check(
      referenced.has(item.instance) &&
        isToken(item.instance) &&
        isLoc(item.loc) &&
        isTime(item.started),
    );
    check(item.ended === null || isTime(item.ended));
    check(TRACE_CONTEXT_REGISTRATIONS.includes(item.context));
  }
  return { ...snapshot, entries };
}

function renderView(view: TraceView): string {
  const show = (value: "READY" | "ON" | Readonly<{ state: string; reason: string }>): string =>
    typeof value === "string" ? value : `${value.state}:${value.reason}`;
  return `daily=${show(view.daily)} s4=${show(view.s4)} routing=${show(view.routing)}`;
}

function renderEvent(event: TraceEvent, label: (loc: string) => string): string {
  const head = `${event.kind} ${event.code}`;
  switch (event.kind) {
    case "FOLLOW":
      if (event.code === "ARRIVED")
        return `${head} daily=${event.daily} s4=${event.s4} routing=${event.routing}`;
      return event.code === "REFUSED" ? `${head} reason=${event.reason}` : head;
    case "DAILY":
      if (event.code === "ON") return `${head} epoch=${event.epoch} baseline=${event.baseline}`;
      return event.code === "ON_FAILED" ? `${head} reason=${event.reason}` : head;
    case "S4":
    case "ROUTING":
      return event.code === "ON_FAILED" ? `${head} reason=${event.reason}` : head;
    case "WORKTREE_CREATE":
      return head;
    case "MOVED": {
      const fixed = event.to === "OTHER_PROJECT" || event.to === "WORKSPACE";
      return `${head} to=${fixed ? event.to : label(event.to)}`;
    }
    case "CONTEXT":
      if (event.code === "OMITTED") return `${head} reason=${event.reason}`;
      return `${head} ${event.view === "LOCATION_MISMATCH" ? event.view : renderView(event.view)}`;
  }
}

function render(snapshot: TraceSnapshot): readonly string[] {
  const { entries, instances, here, current, attributed } = snapshot;
  const labels = new Map<string, string>([[here, "HERE"]]);
  const label = (loc: string): string => {
    let value = labels.get(loc);
    if (value === undefined) {
      value = `OTHER_${labels.size}`;
      labels.set(loc, value);
    }
    return value;
  };

  const known = new Set(instances.map((item) => item.instance));
  const missing = new Map<string, string>();
  for (const item of entries) if (!known.has(item.instance)) missing.set(item.instance, item.loc);

  const unattributed = UNATTRIBUTED_ORDER.filter(
    (reason) => snapshot.currentUnattributed[reason] > 0,
  )
    .map((reason) => `${reason}:${snapshot.currentUnattributed[reason]}`)
    .join(",");
  const instanceLines = [
    ...instances.map((item) => {
      const own =
        item.instance === current ? ` instanceUnattributed=${unattributed || "NONE"}` : "";
      return `trace.instance: ${item.instance} loc=${label(item.loc)} started=${item.started} ended=${item.ended ?? "NOT_OBSERVED"} context=${item.context}${own}`;
    }),
    ...[...missing].map(
      ([instance, loc]) =>
        `trace.instance: ${instance} loc=${label(loc)} started=UNKNOWN ended=UNKNOWN context=UNKNOWN`,
    ),
  ];

  const eventLines = entries.map((item, index) => {
    const repeat = item.count > 1 ? ` count=${item.count} last=${item.lastAt}` : "";
    return `trace.${index + 1}: ${item.at} ${item.instance} ${label(item.loc)} ${renderEvent(item.event, label)}${repeat}`;
  });
  const counts = attributed
    ? `events=${entries.length} dropped=${snapshot.dropped}`
    : "events=UNAVAILABLE dropped=UNAVAILABLE";
  let bodyLines = eventLines;
  if (!attributed) bodyLines = [NOT_ATTRIBUTED];
  else if (eventLines.length === 0) bodyLines = [NOT_OBSERVED];

  return [
    `${HEAD} sharing=${snapshot.sharing} ${counts}`,
    `${PROCESS} journalSince=${snapshot.since} evictedSessions=${snapshot.evictedSessions} recordFailures=${snapshot.recordFailures}`,
    ...instanceLines,
    ...bodyLines,
    `trace.coverage: launch=NOT_OBSERVED worktreeCreate=NATIVE_TOOL_ONLY moves=${snapshot.moves} provider=NOT_OBSERVED llm=NOT_OBSERVED nativeExecution=NOT_OBSERVED`,
    NOTE,
    LOCATION,
  ];
}

/** Never throws; any invalid value yields ["trace: UNKNOWN"]. */
export function formatTrace(snapshot: TraceSnapshot): readonly string[] {
  try {
    const lines = render(validate(snapshot));
    check(
      lines.every(
        (line) => line.length <= MAX_LINE && TRACE_LINE_PATTERNS.some((p) => p.test(line)),
      ),
    );
    return Object.freeze(lines);
  } catch {
    return Object.freeze([UNKNOWN_LINE]);
  }
}

export function formatTraceUnavailable(
  reason: "CONFIG_INVALID" | "CONTEXT_UNAVAILABLE",
): readonly string[] {
  return Object.freeze([
    `trace: UNAVAILABLE (${reason === "CONFIG_INVALID" ? reason : "CONTEXT_UNAVAILABLE"})`,
  ]);
}
