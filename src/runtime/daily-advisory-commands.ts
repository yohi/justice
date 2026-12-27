// src/runtime/daily-advisory-commands.ts
//
// RUNTIME layer: serves the five Daily Advisory commands over Native RPC (the TUI Plugin owns the
// slash commands and the display) and registers the two read-only observation hooks on a V2
// plugin context. Structural typing only (no `@opencode/*` imports).
// Advisory only; not Strict Assurance. An RPC request is NOT Owner/human authority. Results are
// returned to the caller as display text: nothing is written to the session (no prompt, no
// synthetic message, no inbox). Every handler is fail-open: any error becomes a fixed UNAVAILABLE
// text and nothing is thrown to the Host.
import { isAbsolute, relative, resolve } from "node:path";
import { extractPlanScope, extractPlanStructure, type PlanStructure } from "../core/daily-advisory/classify";
import { extractPlanTasks, type PlanTasks } from "../core/daily-advisory/plan-tasks";
import type { FeatureState } from "../core/session-state/format";
import { normalizeSafeRelativePath } from "../core/trigger-detector";
import {
  buildAdvisoryReport,
  computeTouchedPaths,
  formatAdvisoryReport,
  formatGitSnapshotDiagnostics,
  isGitUnavailableReason,
  PLAN_PATH_REGEX,
  type AdvisoryGitPort,
  type GitSnapshot,
} from "./daily-advisory-report";
import { formatDelegationDiagnostics, type DelegationDiagnostics } from "./delegation-map-plugin";
import type {
  AdvisorySessions,
  ContinuitySnapshot,
  EpochSnapshot,
  MovementSnapshot,
} from "./daily-advisory-session";
import {
  createRegistrationIdentity,
  defaultObservationIdentity,
  describeInstance,
  formatObservationLine,
  type InstanceIdentity,
  type ObservationIdentity,
} from "./observation-identity";
import {
  ADVISORY_REJECTED_TEXT,
  ADVISORY_RPC_DEFINITION,
  ADVISORY_RPC_METHOD,
  parseAdvisoryRpcRequest,
  type AdvisoryCommandName,
  type AdvisoryRpcResponse,
} from "./advisory-rpc";
import { formatTraceUnavailable } from "../core/diagnostic-trace/format";
import type { DailyBaseline } from "../core/diagnostic-trace/events";
import type { DiagnosticRecorder, DiagnosticTracePort } from "./diagnostic-journal";
import type { FollowOutcome, FollowOwner, FollowRun, FollowTarget } from "./follow-session-move";

export { ADVISORY_COMMAND_NAMES } from "./advisory-rpc";

export type ReviewSummaryView = "session" | "project" | "raw";

export type AdvisoryStrictState = "OFF" | "READY" | "UNAVAILABLE";

export type AdvisoryCommandDeps = Readonly<{
  sessions: AdvisorySessions;
  git: AdvisoryGitPort;
  /** The Server plugin's own location directory; RPC requests for any other directory are rejected. */
  directory: string;
  /** True only if the Host knows this session (within this plugin's location). */
  sessionExists: (sessionId: string, seen?: (session: unknown) => void) => Promise<boolean>;
  /** Follow session move: owner operations are reported to it. Absent keeps every output unchanged. */
  follow?: Readonly<{ owner: FollowOwner; statusLine(): string | undefined }>;
  version: string;
  reviewSummary: (sessionId: string, view: ReviewSummaryView) => Promise<string>;
  strictState: AdvisoryStrictState;
  /** Observation identity for diagnostics; defaults to the module identity. */
  identity?: ObservationIdentity;
  /** Delegation Map diagnostics getter; absent, throwing or undefined renders `delegation: UNKNOWN`. */
  delegationDiagnostics?: (sessionId: string) => DelegationDiagnostics | undefined;
  /** Display-only trace (`options.diagnostics`); absent keeps every output unchanged. */
  diagnostics?: DiagnosticTracePort;
  log?: (level: "info" | "warn", message: string) => void;
}>;

/** Allowlist for the `continuity=` diagnostic line (design §6.1). */
export const CONTINUITY_LINE_PATTERN =
  /^continuity=(ACTIVE|ACTIVE_BASELINE_UNAVAILABLE|OFF_EXPLICIT_IN_THIS_INSTANCE|OFF_BY_OWNER_ELSEWHERE|OFF_HISTORY_UNAVAILABLE|NO_EPOCH_IN_THIS_INSTANCE|UNKNOWN)( [a-zA-Z]+=(\d+|NONE|UNKNOWN|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ))*$/;

const NO_EPOCH_NOTE =
  "No epoch was issued for this session in this instance. Earlier ON or OFF in another instance or location, or a lost OFF record, cannot be seen here; this is not evidence that ON never happened, nor of a restart or location change.";
const OFF_HISTORY_NEXT =
  "Run /justice-on in this session at this location to start a new epoch. It does not restore earlier observations.";
const ISO_OR_UNKNOWN = /^(UNKNOWN|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)$/;

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isTime = (v: unknown): v is string => typeof v === "string" && ISO_OR_UNKNOWN.test(v);

type OffContinuityCode = "OFF_EXPLICIT_IN_THIS_INSTANCE" | "OFF_BY_OWNER_ELSEWHERE" | "OFF_HISTORY_UNAVAILABLE" | "NO_EPOCH_IN_THIS_INSTANCE";

/** The `continuity=` code of a session without an active epoch. */
function offContinuityCode(c: ContinuitySnapshot): OffContinuityCode {
  if (c.last !== null && c.last.epoch === c.lastEpoch) {
    if (c.last.kind === "OFF_EXPLICIT") return "OFF_EXPLICIT_IN_THIS_INSTANCE";
    if (c.last.kind === "OFF_BY_OWNER_ELSEWHERE") return "OFF_BY_OWNER_ELSEWHERE";
  }
  return c.lastEpoch === null ? "NO_EPOCH_IN_THIS_INSTANCE" : "OFF_HISTORY_UNAVAILABLE";
}

/** Throws on an invalid snapshot; callers turn that into `continuity=UNKNOWN`. */
export function formatContinuityBlock(inst: InstanceIdentity, c: ContinuitySnapshot): readonly string[] {
  if (typeof c !== "object" || c === null || !isTime(inst.startedAt)) throw new Error("invalid");
  if (!isCount(c.evictions) || !isCount(c.recordFailures)) throw new Error("invalid");
  if (c.lastEpoch !== null && !isCount(c.lastEpoch)) throw new Error("invalid");
  const last = c.last;
  if (last !== null && (typeof last !== "object" || !isTime(last.at) || (last.epoch !== null && !isCount(last.epoch))))
    throw new Error("invalid");
  const lastEpochText = c.lastEpoch === null ? "NONE" : String(c.lastEpoch);
  const tail = `transitionEvictions=${c.evictions} recordFailures=${c.recordFailures}`;
  const head = `instanceStartedAt=${inst.startedAt}`;
  let line: string;
  let extra: readonly string[] = [];
  if (c.active !== null) {
    if (!isCount(c.active.epoch)) throw new Error("invalid");
    const onAt = last !== null && last.kind === "ON" && last.epoch === c.active.epoch ? last.at : "UNKNOWN";
    const code = c.active.baselineReady ? "ACTIVE" : "ACTIVE_BASELINE_UNAVAILABLE";
    line = `continuity=${code} ${head} onAt=${onAt} lastEpoch=${lastEpochText} ${tail}`;
  } else if (last !== null && ["OFF_EXPLICIT_IN_THIS_INSTANCE", "OFF_BY_OWNER_ELSEWHERE"].includes(offContinuityCode(c))) {
    line = `continuity=${offContinuityCode(c)} ${head} offAt=${last.at} lastEpoch=${lastEpochText} ${tail}`;
  } else if (c.lastEpoch !== null) {
    line = `continuity=OFF_HISTORY_UNAVAILABLE ${head} lastEpoch=${lastEpochText} priorState=UNKNOWN ${tail}`;
    extra = [
      `note=This instance issued epoch ${c.lastEpoch} for this session, but its transition record is unavailable (evicted or not recorded). Whether it was turned off explicitly is UNKNOWN.`,
      `next=${OFF_HISTORY_NEXT}`,
    ];
  } else {
    line = `continuity=NO_EPOCH_IN_THIS_INSTANCE ${head} lastEpoch=NONE priorState=UNKNOWN ${tail}`;
    extra = [`note=${NO_EPOCH_NOTE}`, `next=${OFF_HISTORY_NEXT}`];
  }
  if (!CONTINUITY_LINE_PATTERN.test(line)) throw new Error("invalid");
  return [line, ...extra];
}

/** Allowlist for the `movement=` diagnostic line. */
export const MOVEMENT_LINE_PATTERN =
  /^movement=((OBSERVED|NOT_OBSERVED) moveEvents=\d+ toOtherLocation=\d+ lastKnownLocation=(HERE|ELSEWHERE) eventStream=(ACTIVE|ENDED|UNAVAILABLE)( countLimit=REACHED)? observationGap=(POSSIBLE|NOT_ESTABLISHED)|UNKNOWN( eventStream=(ENDED|UNAVAILABLE))? observationGap=NOT_ESTABLISHED) missedOperations=NOT_DETERMINED$/;

export const MOVEMENT_NOTE_OBSERVED =
  "movement.note=A session.moved event was observed during this epoch. Operations outside this location are not observed here; what was missed and for how long is not determined. Epoch and baseline are unchanged.";
export const MOVEMENT_NOTE_NONE =
  "movement.note=No move event observed is not proof of complete observation for this epoch.";

/** Shared by STATUS and Report. */
export function formatMovementBlock(m: MovementSnapshot): readonly string[] {
  const tail = "missedOperations=NOT_DETERMINED";
  // Without a single event, a stream that is not running can say nothing about moves.
  if (m.events === 0 && m.stream !== "ACTIVE")
    return [`movement=UNKNOWN eventStream=${m.stream} observationGap=NOT_ESTABLISHED ${tail}`, MOVEMENT_NOTE_NONE];
  const observed = m.events > 0;
  const limit = m.limitReached ? " countLimit=REACHED" : "";
  return [
    `movement=${observed ? "OBSERVED" : "NOT_OBSERVED"} moveEvents=${m.events} toOtherLocation=${m.toOtherLocation} lastKnownLocation=${m.lastKnown} eventStream=${m.stream}${limit} observationGap=${observed ? "POSSIBLE" : "NOT_ESTABLISHED"} ${tail}`,
    observed ? MOVEMENT_NOTE_OBSERVED : MOVEMENT_NOTE_NONE,
  ];
}

const WORKTREE_CREATE_TOOL = "opencode_worktree_create";

/** Reads only the tool name, the session and the status of an `execute.after` event. */
function recordWorktreeCreate(recorder: DiagnosticRecorder, input: unknown): void {
  if (typeof input !== "object" || input === null) return;
  const { tool, sessionID, status } = input as Readonly<Record<string, unknown>>;
  if (tool !== WORKTREE_CREATE_TOOL || typeof sessionID !== "string") return;
  let code: "COMPLETED" | "FAILED" | "UNKNOWN" = "UNKNOWN";
  if (status === "completed") code = "COMPLETED";
  else if (status === "error") code = "FAILED";
  recorder.record(sessionID, { kind: "WORKTREE_CREATE", code });
}

type Registration = Readonly<{ dispose: () => Promise<void> | void }>;

type RpcHandler = (input: unknown) => Promise<AdvisoryRpcResponse>;

/** Narrow RPC and observation surface consumed by Daily Advisory. */
export interface AdvisoryServiceContext {
  /** Optional read-only event domain; absent or unusable keeps GAP-05 at its fixed NOT_EVALUATED output. */
  readonly event?: {
    subscribe(options: {
      readonly types: readonly ["session.inbox.enqueued"] | readonly ["session.moved"];
      readonly signal: AbortSignal;
    }): unknown;
  };
  readonly rpc: {
    register(
      definition: typeof ADVISORY_RPC_DEFINITION,
      handlers: Readonly<Record<typeof ADVISORY_RPC_METHOD, RpcHandler>>,
    ): Promise<Registration>;
  };
  readonly tool: {
    hook(
      name: "execute.before" | "execute.after",
      callback: (input: unknown) => Promise<void> | void,
    ): Promise<Registration>;
  };
}

export type AdvisoryRegistration = Readonly<{
  /** Synchronous and read-only; the state STATUS would report. Absent when the RPC was not registered. */
  sessionState?: (sessionId: string) => FeatureState;
  /** Automatic re-activation after a verified Session move; absent when the RPC was not registered. */
  follow?: FollowTarget;
  dispose: () => Promise<void>;
}>;

type CommandName = AdvisoryCommandName;

export const ADVISORY_UNAVAILABLE_TEXT =
  "Justice Daily Advisory: UNAVAILABLE (internal error; advisory only, not Strict Assurance)";
export const ADVISORY_SUPERSEDED_TEXT =
  "Justice Daily Advisory: this request was superseded by a later ON/OFF; no result produced (advisory only).";
const GIT_TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isGitSnapshot(value: unknown): value is GitSnapshot {
  if (!isRecord(value)) return false;
  if (value["state"] === "UNAVAILABLE") return true;
  const files = value["files"];
  return (
    value["state"] === "OK" &&
    typeof value["head"] === "string" &&
    typeof value["unsafeDropped"] === "number" &&
    isRecord(files) &&
    typeof files["get"] === "function" &&
    typeof files["has"] === "function" &&
    typeof files["forEach"] === "function" &&
    typeof files["size"] === "number"
  );
}

function sameGitSnapshot(left: GitSnapshot, right: GitSnapshot): boolean {
  if (left.state !== "OK" || right.state !== "OK") return false;
  if (
    left.head !== right.head ||
    left.unsafeDropped !== right.unsafeDropped ||
    left.files.size !== right.files.size
  )
    return false;
  for (const [path, hash] of left.files) {
    if (right.files.get(path) !== hash) return false;
  }
  return true;
}

type PlanCandidates =
  | Readonly<{ state: "NONE" | "AMBIGUOUS" | "INCOMPLETE" | "UNRESOLVED" }>
  | Readonly<{ state: "SINGLE"; path: string }>;

type PlanSelection =
  | Readonly<{ state: "NONE" | "AMBIGUOUS" | "INCOMPLETE" | "UNRESOLVED" }>
  | Readonly<{
      state: "SELECTED";
      path: string;
      scope: ReadonlyArray<string> | null;
      structure: PlanStructure | null;
      tasks: PlanTasks | null;
    }>;

/**
 * Maps a path given to the Native `read` tool to the plan path relative to the Git worktree root
 * (the base `readPlanFile` uses). A relative read path is relative to the Location directory. The
 * mapping is lexical; anything outside the root or not exactly `docs/superpowers/plans/<file>.md`
 * is unresolvable, so a same-named plan elsewhere is never substituted.
 */
function readPathToPlan(raw: string, directory: string, root: string): string | null {
  const absolute = isAbsolute(raw) ? resolve(raw) : resolve(directory, raw);
  const relativePath = relative(root, absolute);
  if (relativePath === "" || relativePath.startsWith("..") || isAbsolute(relativePath)) return null;
  const safe = normalizeSafeRelativePath(relativePath);
  return safe !== null && PLAN_PATH_REGEX.test(safe) ? safe : null;
}

/**
 * Pure candidate evaluation. A plan is a candidate only with observed evidence: changed in this
 * epoch, or a completed Native `read` in this epoch. Uniqueness must be provable: a possibly lost
 * observation (INCOMPLETE), an unmappable read (UNRESOLVED) or two or more distinct candidates
 * (AMBIGUOUS) all refuse to pick one.
 */
function evaluateCandidates(
  directory: string,
  snapshot: EpochSnapshot,
  now: GitSnapshot,
  root: string | null,
): PlanCandidates {
  if (snapshot.planObservationIncomplete) return { state: "INCOMPLETE" };
  const candidates = new Set<string>();
  if (isGitSnapshot(snapshot.baseline)) {
    const touched = computeTouchedPaths(snapshot.baseline, now);
    if (touched !== null) for (const p of touched) if (PLAN_PATH_REGEX.test(p)) candidates.add(p);
  }
  for (const raw of snapshot.planReads) {
    const plan = root === null ? null : readPathToPlan(raw, directory, root);
    if (plan === null) return { state: "UNRESOLVED" };
    candidates.add(plan);
  }
  if (candidates.size === 0) return { state: "NONE" };
  if (candidates.size > 1) return { state: "AMBIGUOUS" };
  return { state: "SINGLE", path: [...candidates][0] as string };
}

async function readScope(
  deps: AdvisoryCommandDeps,
  path: string,
  signal: AbortSignal,
): Promise<{ scope: ReadonlyArray<string> | null; structure: PlanStructure | null; tasks: PlanTasks | null }> {
  try {
    const text = await deps.git.readPlanFile(path, signal);
    return text === null
      ? { scope: null, structure: null, tasks: null }
      : { scope: extractPlanScope(text), structure: extractPlanStructure(text), tasks: extractPlanTasks(text) };
  } catch {
    return { scope: null, structure: null, tasks: null };
  }
}

async function selectPlan(
  deps: AdvisoryCommandDeps,
  initial: EpochSnapshot,
  now: GitSnapshot,
  signal: AbortSignal,
): Promise<PlanSelection> {
  let root: string | null = null;
  let rootResolved = false;
  const resolveRoot = async (): Promise<void> => {
    if (rootResolved) return;
    rootResolved = true;
    try {
      root = (await deps.git.worktreeRoot?.(signal)) ?? null;
    } catch {
      root = null;
    }
  };
  if (initial.planReads.length > 0) await resolveRoot();
  const first = evaluateCandidates(deps.directory, initial, now, root);
  if (first.state !== "SINGLE") return { state: first.state };
  const { scope, structure, tasks } = await readScope(deps, first.path, signal);
  // Plan observations may have changed while the plan was being read: re-prove uniqueness.
  const latest = deps.sessions.snapshot(initial.sessionId);
  if (latest === null || latest.epoch !== initial.epoch) return { state: "INCOMPLETE" };
  // A plan read may have completed meanwhile: map it with the (bounded, single) root lookup.
  if (latest.planReads.length > 0) await resolveRoot();
  const second = evaluateCandidates(deps.directory, latest, now, root);
  if (second.state === "SINGLE") {
    return second.path === first.path
      ? { state: "SELECTED", path: first.path, scope, structure, tasks }
      : { state: "AMBIGUOUS" };
  }
  return { state: second.state === "NONE" ? "INCOMPLETE" : second.state };
}

type ActiveState = Readonly<{
  state: "READY" | "UNAVAILABLE";
  reason: string;
  gitDiagnostics: readonly string[];
}>;

/** State of an active epoch, from its baseline alone; null without one. Shared by STATUS and `sessionState`. */
function activeState(sessions: AdvisorySessions, sessionId: string): ActiveState | null {
  if (!sessions.isOn(sessionId)) return null;
  const baseline = sessions.snapshot(sessionId)?.baseline;
  if (!isGitSnapshot(baseline)) return { state: "UNAVAILABLE", reason: "BASELINE_UNAVAILABLE", gitDiagnostics: [] };
  const gitDiagnostics = formatGitSnapshotDiagnostics(baseline);
  if (baseline.state === "UNAVAILABLE")
    return { state: "UNAVAILABLE", reason: baselineFailureReason(baseline), gitDiagnostics };
  return { state: "READY", reason: "NONE", gitDiagnostics };
}

/** Fixed reason code for an unconfirmed baseline; unclassifiable causes stay GIT_UNAVAILABLE. */
function baselineFailureReason(baseline: unknown): string {
  if (isGitSnapshot(baseline) && baseline.state === "UNAVAILABLE")
    return isGitUnavailableReason(baseline.reason) ? baseline.reason : "GIT_UNAVAILABLE";
  return "GIT_UNAVAILABLE";
}

export async function registerAdvisoryService(
  context: AdvisoryServiceContext,
  deps: AdvisoryCommandDeps,
): Promise<AdvisoryRegistration> {
  const log = (level: "info" | "warn", message: string): void => {
    try {
      deps.log?.(level, message);
    } catch {
      /* fail-open */
    }
  };
  const none: AdvisoryRegistration = { dispose: async (): Promise<void> => undefined };

  const { sessions, git } = deps;
  /** Display-only notifications: they run after the existing operation and never affect it. */
  const trace = (action: (recorder: DiagnosticRecorder) => void): void => {
    try {
      if (deps.diagnostics?.state === "ENABLED") action(deps.diagnostics.recorder);
    } catch {
      /* diagnostic only */
    }
  };
  const traceLines = (sessionId: string): readonly string[] => {
    try {
      const port = deps.diagnostics;
      if (port === undefined) return [];
      return port.state === "ENABLED" ? port.recorder.lines(sessionId) : formatTraceUnavailable(port.reason);
    } catch {
      return ["trace: UNKNOWN"];
    }
  };
  /** Lines for the active epoch only; a failure degrades to UNKNOWN. */
  const movementBlock = (sessionId: string): readonly string[] => {
    try {
      const movement = sessions.movement(sessionId);
      return movement === null ? [] : formatMovementBlock(movement);
    } catch {
      // The stream state is unknown too, so no `eventStream=` is claimed.
      return ["movement=UNKNOWN observationGap=NOT_ESTABLISHED missedOperations=NOT_DETERMINED"];
    }
  };
  let identity: ObservationIdentity = defaultObservationIdentity;
  let inst: InstanceIdentity = { instance: "UNKNOWN", startedAt: "UNKNOWN", location: "UNKNOWN" };
  try {
    identity = deps.identity ?? createRegistrationIdentity();
    inst = describeInstance(identity, deps.directory);
  } catch {
    /* fail-open: UNKNOWN identity */
  }
  const observationLine = (sessionId: string, epoch: number | null): string =>
    formatObservationLine(identity, inst, sessionId, epoch);
  const safeObservationLine = (sessionId: string, epoch: number | null): string => {
    try {
      return observationLine(sessionId, epoch);
    } catch {
      return "observation: instance=UNKNOWN location=UNKNOWN session=UNKNOWN epoch=NONE";
    }
  };
  // Request order is recorded at RPC arrival; only session-validated ON/OFF requests become active.
  const requestOrders = new Map<string, number>();
  const generations = new Map<string, number>();
  // Whether work in progress is still current is tracked apart from the order of owner operations:
  // voiding work removes or replaces the token and never issues an operation number.
  const activations = new Map<string, object>();
  const working = new Map<string, object>(); // token of an ON that has not finished
  const automatic = new Map<string, object>(); // token of an unfinished automatic activation
  const isCurrent = (sessionId: string, token: object): boolean => activations.get(sessionId) === token;
  /** Display-only and follow notifications never affect the operation they describe. */
  const followed = <T>(action: (owner: FollowOwner) => T): T | undefined => {
    try {
      return deps.follow === undefined ? undefined : action(deps.follow.owner);
    } catch {
      return undefined;
    }
  };
  const followLine = (): readonly string[] => {
    try {
      const line = deps.follow?.statusLine();
      return line === undefined ? [] : [line];
    } catch {
      return [];
    }
  };
  const recordRequestOrder = (sessionId: string): number => {
    const next = (requestOrders.get(sessionId) ?? 0) + 1;
    requestOrders.set(sessionId, next);
    return next;
  };

  type Operation = Readonly<{ token: object; seen: unknown; established?: () => void }>;
  type Handler = (sessionId: string, operation: Operation) => Promise<string | undefined>;

  const handlerTable: Readonly<Record<CommandName, Handler>> = {
    "justice-on": async (sessionId, { token, established }) => {
      const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
      const initialSnapshot: GitSnapshot = await git.snapshot(signal).catch(
        (): GitSnapshot => ({ state: "UNAVAILABLE" }),
      );
      if (!isCurrent(sessionId, token)) return ADVISORY_SUPERSEDED_TEXT;
      const baseline = isGitSnapshot(initialSnapshot)
        ? initialSnapshot
        : ({ state: "UNAVAILABLE" } as const);
      sessions.turnOn(sessionId, baseline);
      established?.();
      let baselineConfirmed = false;
      const activated = sessions.snapshot(sessionId);
      if (baseline.state === "OK" && activated !== null) {
        const confirmationSignal = AbortSignal.timeout(GIT_TIMEOUT_MS);
        const confirmation: GitSnapshot = await git.snapshot(confirmationSignal).catch(
          (): GitSnapshot => ({ state: "UNAVAILABLE" }),
        );
        if (!isCurrent(sessionId, token)) return undefined;
        const current = sessions.snapshot(sessionId);
        if (current?.epoch !== activated.epoch) return undefined;
        if (sameGitSnapshot(baseline, confirmation)) {
          baselineConfirmed = true;
        } else {
          // Differing reads are a verified instability; a failed confirmation keeps its own (or no) reason.
          sessions.invalidateBaseline(
            sessionId,
            activated.epoch,
            confirmation.state === "UNAVAILABLE" ? confirmation.reason : "SNAPSHOT_UNSTABLE",
            confirmation.state === "UNAVAILABLE" ? confirmation.diagnostics : undefined,
          );
        }
      }
      const baselineCode = baselineConfirmed
        ? "OK"
        : baselineFailureReason(sessions.snapshot(sessionId)?.baseline ?? baseline);
      const onLines = [
        "Justice Daily Advisory: ON for this session. Advisory only; not Strict Assurance.",
        "Changes made before ON are not attributed.",
        baselineConfirmed
          ? "baseline=OK"
          : `baseline=UNAVAILABLE (reason=${baselineCode}; attribution will be UNKNOWN)`,
      ];
      onLines.push(safeObservationLine(sessionId, activated?.epoch ?? null));
      if (activated !== null) {
        // The recorder replaces an unlisted reason with UNKNOWN_REASON.
        const epoch = activated.epoch;
        const traced = baselineCode as DailyBaseline;
        trace((recorder) => recorder.record(sessionId, { kind: "DAILY", code: "ON", epoch, baseline: traced }));
      }
      return onLines.join("\n");
    },
    "justice-off": async (sessionId, { seen }) => {
      sessions.turnOff(sessionId);
      followed((owner) => owner.off(sessionId, "daily", seen));
      trace((recorder) => recorder.record(sessionId, { kind: "DAILY", code: "OFF_EXPLICIT" }));
      return "Justice Daily Advisory: OFF for this session. Advisory only; not Strict Assurance.";
    },
    "justice-status": async (sessionId) => {
      const { state, reason, gitDiagnostics } = activeState(sessions, sessionId) ?? {
        state: "OFF" as const,
        reason: "NOT_ENABLED_OR_NO_EPOCH",
        gitDiagnostics: [],
      };
      const statusLines = [
        `Daily Advisory: ${state} (reason=${reason})`,
        "Justice Daily Advisory status (Advisory only; not Strict Assurance)",
        `advisoryState=${state}`,
        `reason=${reason}`,
        ...gitDiagnostics,
        `version=${deps.version}`,
        "features=status,on,off,review,report",
        "note=git baseline is confirmed at ON; /justice-review shows the existing V1 review log summary",
        `strictAssurance=${deps.strictState} (Strict Assurance=${deps.strictState}; separate from Daily Advisory)`,
      ];
      let obsLine: string;
      let block: readonly string[];
      try {
        const continuity = sessions.continuity(sessionId);
        const epoch = continuity.active?.epoch ?? null;
        const formatted = formatContinuityBlock(inst, continuity);
        obsLine = observationLine(sessionId, epoch);
        block = formatted;
      } catch {
        obsLine = "observation: instance=UNKNOWN location=UNKNOWN session=UNKNOWN epoch=NONE";
        block = ["continuity=UNKNOWN"];
      }
      let delegationBlock: readonly string[];
      try {
        delegationBlock = formatDelegationDiagnostics(deps.delegationDiagnostics?.(sessionId));
      } catch {
        delegationBlock = ["delegation: UNKNOWN"];
      }
      return [
        ...statusLines,
        obsLine,
        ...block,
        ...movementBlock(sessionId),
        ...delegationBlock,
        ...followLine(),
        ...traceLines(sessionId),
      ].join("\n");
    },
    "justice-report": async (sessionId) => {
      const initialSnapshot = sessions.snapshot(sessionId);
      const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
      const now = await git.snapshot(signal);
      let currentSnapshot = sessions.snapshot(sessionId);
      if (currentSnapshot?.epoch !== initialSnapshot?.epoch) return undefined;
      const plan: PlanSelection =
        currentSnapshot === null
          ? { state: "NONE" }
          : await selectPlan(deps, currentSnapshot, now, signal);
      // An OFF given elsewhere during the reads above ends this epoch before the report is built.
      followed((owner) => owner.reflect(sessionId));
      const latestSnapshot = sessions.snapshot(sessionId);
      if (latestSnapshot?.epoch !== initialSnapshot?.epoch) return undefined;
      currentSnapshot = latestSnapshot;
      const reportObservation = safeObservationLine(sessionId, currentSnapshot?.epoch ?? null);
      const movement = movementBlock(sessionId);
      const reportText = formatAdvisoryReport(
        buildAdvisoryReport(
          currentSnapshot,
          now,
          plan.state === "SELECTED" ? plan.scope : null,
          {
            ...(plan.state === "SELECTED" ? { planPath: plan.path, planStructure: plan.structure, planTasks: plan.tasks } : {}),
            ...(plan.state === "AMBIGUOUS" ? { planAmbiguous: true } : {}),
            ...(plan.state === "INCOMPLETE" ? { planIncomplete: true } : {}),
            ...(plan.state === "UNRESOLVED" ? { planUnresolved: true } : {}),
          },
        ),
        reportObservation,
      );
      return [reportText, ...movement].join("\n");
    },
    "justice-review": async (sessionId) => deps.reviewSummary(sessionId, "session"),
    "justice-review-project": async (sessionId) => deps.reviewSummary(sessionId, "project"),
    "justice-review-raw": async (sessionId) => deps.reviewSummary(sessionId, "raw"),
  };

  const handlers: ReadonlyMap<CommandName, Handler> = new Map(
    Object.entries(handlerTable) as Array<[CommandName, Handler]>,
  );

  const execute: RpcHandler = async (raw): Promise<AdvisoryRpcResponse> => {
    let currentOn: (() => void) | undefined;
    let unreadOff: (() => void) | undefined;
    try {
      const request = parseAdvisoryRpcRequest(raw);
      if (request === null) return { outcome: "REJECTED", text: ADVISORY_REJECTED_TEXT };
      // Never trust the client: the location must be this plugin's, and the Host must know the session.
      if (request.directory !== deps.directory)
        return { outcome: "REJECTED", text: ADVISORY_REJECTED_TEXT };
      const requestOrder =
        request.command === "justice-on" || request.command === "justice-off"
          ? recordRequestOrder(request.sessionID)
          : undefined;
      let seen: unknown;
      // An OFF that cannot be accepted here still withdraws the permission to follow, unless a later
      // operation already won over it.
      if (request.command === "justice-off" && requestOrder !== undefined) {
        unreadOff = (): void => {
          if (requestOrder < (generations.get(request.sessionID) ?? 0)) return;
          followed((owner) => owner.off(request.sessionID, "daily", seen));
        };
      }
      const exists = await deps.sessionExists(request.sessionID, (session) => {
        seen = session;
      });
      if (!exists) {
        unreadOff?.();
        return { outcome: "REJECTED", text: ADVISORY_REJECTED_TEXT };
      }
      unreadOff = undefined;
      const handler = handlers.get(request.command);
      if (handler === undefined) return { outcome: "REJECTED", text: ADVISORY_REJECTED_TEXT };
      let operation: Operation = { token: {}, seen };
      if (requestOrder !== undefined) {
        const activeOrder = generations.get(request.sessionID) ?? 0;
        if (requestOrder < activeOrder) return { outcome: "OK", text: ADVISORY_SUPERSEDED_TEXT };
        generations.set(request.sessionID, requestOrder);
        activations.set(request.sessionID, operation.token);
      }
      if (request.command === "justice-status" || request.command === "justice-report")
        followed((owner) => owner.reflect(request.sessionID));
      if (request.command === "justice-on" && requestOrder !== undefined) {
        working.set(request.sessionID, operation.token);
        const handle = followed((owner) => owner.on(request.sessionID, "daily", seen));
        operation = {
          ...operation,
          established: (): void => followed(() => handle?.established()),
        };
        const { token } = operation;
        currentOn = (): void => {
          if (!isCurrent(request.sessionID, token)) return;
          trace((recorder) =>
            recorder.record(request.sessionID, { kind: "DAILY", code: "ON_FAILED", reason: "INTERNAL_ERROR" }),
          );
        };
      }
      try {
        const text = await handler(request.sessionID, operation);
        return { outcome: "OK", text: text ?? ADVISORY_SUPERSEDED_TEXT };
      } finally {
        if (working.get(request.sessionID) === operation.token) working.delete(request.sessionID);
      }
    } catch {
      unreadOff?.();
      currentOn?.();
      return { outcome: "UNAVAILABLE", text: ADVISORY_UNAVAILABLE_TEXT };
    }
  };

  /** Design §9.1: unlike an owner ON, the baseline is confirmed before the epoch exists. */
  const activateFollow = async (sessionId: string, run: FollowRun): Promise<FollowOutcome> => {
    // Operation number 0: handled here, and lower than any owner number, pending or later.
    generations.set(sessionId, 0);
    const token = {};
    activations.set(sessionId, token);
    working.set(sessionId, token);
    automatic.set(sessionId, token);
    const valid = (): boolean => !disposed && isCurrent(sessionId, token) && run.holds();
    const settle = (): FollowOutcome => {
      if (working.get(sessionId) === token) working.delete(sessionId);
      if (automatic.get(sessionId) === token) automatic.delete(sessionId);
      return "SETTLED";
    };
    const read = (): Promise<GitSnapshot> =>
      git.snapshot(run.signal).catch((): GitSnapshot => ({ state: "UNAVAILABLE" }));
    try {
      const first = await read();
      if (!valid()) return "DISCARDED";
      let baseline: GitSnapshot = isGitSnapshot(first) ? first : { state: "UNAVAILABLE" };
      if (baseline.state === "OK") {
        const second = await read();
        if (!valid()) return "DISCARDED";
        if (!isGitSnapshot(second) || !sameGitSnapshot(baseline, second)) {
          const failed = isGitSnapshot(second) && second.state === "UNAVAILABLE" ? second : undefined;
          baseline = {
            state: "UNAVAILABLE",
            reason: failed === undefined ? "SNAPSHOT_UNSTABLE" : failed.reason,
            diagnostics: failed?.diagnostics,
          } as GitSnapshot;
        }
      }
      const confirmed = await run.confirm(valid);
      if (!valid() || !confirmed) return "DISCARDED";
      // Synchronous from here: no epoch is ever visible before its baseline is decided.
      sessions.turnOn(sessionId, baseline);
      const epoch = sessions.snapshot(sessionId)?.epoch;
      if (epoch !== undefined) {
        const code = (baseline.state === "OK" ? "OK" : baselineFailureReason(baseline)) as DailyBaseline;
        trace((recorder) => recorder.record(sessionId, { kind: "DAILY", code: "ON", epoch, baseline: code }));
      }
      return settle();
    } catch {
      if (!valid()) return "DISCARDED";
      trace((recorder) =>
        recorder.record(sessionId, { kind: "DAILY", code: "ON_FAILED", reason: "INTERNAL_ERROR" }),
      );
      return settle();
    }
  };

  const followTarget: FollowTarget = Object.freeze({
    handled: (sessionId: string): boolean => generations.has(sessionId),
    activate: async (sessionId: string, run: FollowRun): Promise<FollowOutcome> =>
      disposed ? "DISCARDED" : activateFollow(sessionId, run),
    abandon(sessionId: string): void {
      const token = automatic.get(sessionId);
      automatic.delete(sessionId);
      if (token === undefined || !isCurrent(sessionId, token)) return;
      activations.delete(sessionId);
      working.delete(sessionId);
    },
    retire(sessionId: string): void {
      const token = activations.get(sessionId);
      const busy = token !== undefined && working.get(sessionId) === token;
      if (!busy && !sessions.isOn(sessionId)) return;
      activations.delete(sessionId);
      working.delete(sessionId);
      sessions.turnOff(sessionId, "OWNER_ELSEWHERE");
      trace((recorder) => recorder.record(sessionId, { kind: "DAILY", code: "OFF_BY_OWNER_ELSEWHERE" }));
    },
  });

  const registrations: Registration[] = [];
  try {
    registrations.push(
      await context.rpc.register(ADVISORY_RPC_DEFINITION, { [ADVISORY_RPC_METHOD]: execute }),
    );
  } catch {
    log("warn", "[Justice] Daily Advisory RPC registration failed.");
    return none;
  }

  for (const [hookName, phase] of [
    ["execute.before", "BEFORE"],
    ["execute.after", "AFTER"],
  ] as const) {
    try {
      registrations.push(
        await context.tool.hook(hookName, (input: unknown): void => {
          try {
            sessions.observe(input, phase);
          } catch {
            /* fail-open */
          }
          if (phase === "AFTER") trace((recorder) => recordWorktreeCreate(recorder, input));
        }),
      );
    } catch {
      log("warn", `[Justice] Daily Advisory ${hookName} hook registration failed.`);
    }
  }

  const reviewAbort = new AbortController();
  let reviewSubscribed = false;
  const stopReviewObservation = (): void => {
    if (!reviewSubscribed) return;
    reviewSubscribed = false;
    try {
      sessions.setReviewObservation("STOPPED");
    } catch {
      /* fail-open */
    }
  };
  if (typeof context.event?.subscribe === "function") {
    try {
      const stream: unknown = context.event.subscribe({
        types: ["session.inbox.enqueued"],
        signal: reviewAbort.signal,
      });
      const iterate =
        typeof stream === "object" && stream !== null
          ? (stream as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator]
          : undefined;
      if (typeof iterate === "function") {
        const iterable = stream as AsyncIterable<unknown>;
        sessions.setReviewObservation("ACTIVE");
        reviewSubscribed = true;
        void (async (): Promise<void> => {
          try {
            for await (const ev of iterable) {
              if (isRecord(ev) && ev["type"] === "session.inbox.enqueued") {
                sessions.observeInbox(ev["data"]);
              }
            }
          } catch {
            /* iteration failure is treated as stream end */
          } finally {
            stopReviewObservation();
          }
        })();
      }
    } catch {
      log("warn", "[Justice] Daily Advisory inbox subscription failed.");
    }
  }

  // Separate from the inbox subscription so that neither failure disables the other.
  const moveAbort = new AbortController();
  let moveSubscribed = false;
  const stopMoveObservation = (): void => {
    if (!moveSubscribed) return;
    moveSubscribed = false;
    trace((recorder) => recorder.setMoves("ENDED"));
    try {
      sessions.setMoveObservation("ENDED");
    } catch {
      /* fail-open */
    }
  };
  if (typeof context.event?.subscribe === "function") {
    try {
      const stream: unknown = context.event.subscribe({
        types: ["session.moved"],
        signal: moveAbort.signal,
      });
      const iterate =
        typeof stream === "object" && stream !== null
          ? (stream as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator]
          : undefined;
      if (typeof iterate === "function") {
        const iterable = stream as AsyncIterable<unknown>;
        sessions.setMoveObservation("ACTIVE");
        moveSubscribed = true;
        trace((recorder) => recorder.setMoves("ACTIVE"));
        void (async (): Promise<void> => {
          try {
            for await (const ev of iterable) {
              sessions.observeMoved(ev);
              trace((recorder) => recorder.moved(ev));
            }
          } catch {
            /* iteration failure is treated as stream end */
          } finally {
            stopMoveObservation();
          }
        })();
      }
    } catch {
      log("warn", "[Justice] Daily Advisory move subscription failed.");
    }
  }

  let disposed = false;
  return {
    follow: followTarget,
    sessionState: (sessionId: string): FeatureState => {
      if (disposed) return { state: "UNAVAILABLE", reason: "DISPOSED" };
      const active = activeState(sessions, sessionId);
      if (active === null) return { state: "OFF", reason: offContinuityCode(sessions.continuity(sessionId)) };
      return active.state === "READY" ? { state: "READY" } : { state: "UNAVAILABLE", reason: active.reason };
    },
    dispose: async (): Promise<void> => {
      if (disposed) return;
      disposed = true;
      try {
        moveAbort.abort();
      } catch {
        /* fail-open */
      }
      try {
        reviewAbort.abort();
      } catch {
        /* fail-open */
      }
      stopMoveObservation();
      stopReviewObservation();
      for (const registration of registrations.reverse()) {
        try {
          await registration.dispose();
        } catch {
          /* fail-open */
        }
      }
    },
  };
}
