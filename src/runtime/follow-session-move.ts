// Re-establishes owner-permitted features after a Session moved to another verified Worktree (design
// §7-§10). Owner intent comes from the ledger, the move from the Host's current Session location; no
// move event and no diagnostic state is read. The wait limit of the context hook is also the commit
// limit: after a run is closed nothing it started may change anything.

import type { FollowDecision, FollowTraceEvent } from "../core/diagnostic-trace/events";
import { parseFollowSessionMoveOptions } from "../core/follow-session-move/options";
import {
  acquireFollowLedger,
  findFollowLedger,
  type FollowFeature,
  type FollowGrant,
  type FollowLedger,
  type FollowSite,
} from "./follow-ledger";
import { verifyProjectRoot, type RootVerification } from "./s4-model-config/service";
import type { SessionReadTicket } from "./diagnostic-journal";

export const FOLLOW_LIMIT_MS = 5_000; // waiting and committing
export const FOLLOW_ATTEMPTS = 3; // before arrival, per instance and session

export type FollowUnavailable =
  | "CONFIG_INVALID"
  | "CONTEXT_UNAVAILABLE"
  | "ROOT_UNVERIFIED"
  | "SHARING_UNAVAILABLE"
  | "HOOK_FAILED";
export type { FollowDecision, FollowTraceEvent };

export type FollowRun = Readonly<{
  /** Aborted when the run closes; for releasing resources only. */
  signal: AbortSignal;
  /** A fresh `session.get` is still attributed; false on error. The diagnostics learn of the read only
   *  while `holds()` and `current` (the caller's own processing token) are still true after it. */
  confirm(current?: () => boolean): Promise<boolean>;
  /** Synchronous. False once closed, due, revoked or moved. Check after every await, before looking at the result. */
  holds(): boolean;
}>;
/** SETTLED: committed, or a genuine failure was handled. DISCARDED: no longer valid; nothing was changed. */
export type FollowOutcome = "SETTLED" | "DISCARDED";
/** One feature of one instance. */
export type FollowTarget = Readonly<{
  /** Any ON/OFF, owner or automatic, was accepted here. */
  handled(sessionID: string): boolean;
  /** Marks the session handled, then activates. */
  activate(sessionID: string, run: FollowRun): Promise<FollowOutcome>;
  /** Synchronous, idempotent. Voids and tidies an unfinished automatic activation; no effect once it settled or an owner operation took over. */
  abandon(sessionID: string): void;
  /** Synchronous, idempotent. Turns the feature off here as OFF_BY_OWNER_ELSEWHERE and voids work in progress; nothing when it is off and idle. */
  retire(sessionID: string): void;
}>;
export type FollowTargets = Readonly<Partial<Record<FollowFeature, FollowTarget>>>;

/** What Daily and S4 report. Never throws. `session` is the value the command already read; undefined if that read failed. */
export type FollowOwner = Readonly<{
  /** An ON was accepted. Call `established` once it is; not calling it leaves no permission. */
  on(sessionID: string, feature: FollowFeature, session: unknown): Readonly<{ established(): void }>;
  /** An OFF was applied, or could not be accepted for a reason other than a later operation. */
  off(sessionID: string, feature: FollowFeature, session: unknown): void;
  /** Applies a newer OFF from elsewhere. Call before a STATUS or report is built. */
  reflect(sessionID: string): void;
}>;

export type FollowDeps = Readonly<{
  verifyRoot?: (location: unknown) => Promise<RootVerification>;
  ledgerHost?: object;
  /** Defaults to `performance.now`, which a wall-clock change does not move. */
  monotonic?: () => number;
  observer?: Readonly<{
    beginSessionRead(id: string): SessionReadTicket;
    record(id: string, event: FollowTraceEvent): void;
  }>;
}>;

export type FollowContext = Readonly<{
  options?: Readonly<Record<string, unknown>>;
  location: Readonly<{
    directory?: string;
    workspaceID?: string;
    project?: Readonly<{ id?: string; directory?: string; canonical?: string }>;
  }>;
  session: Readonly<{
    get(input: { sessionID: string }): Promise<unknown>;
    hook(
      name: "context",
      cb: (event: { readonly sessionID: string }) => Promise<void>,
    ): Promise<{ dispose(): Promise<void> | void }>;
  }>;
}>;

export type FollowSessionMove = Readonly<{
  /** Undefined unless the option was given. */
  statusLine(): string | undefined;
  owner: FollowOwner;
  /** Registers the context hook. `targets` is read on each use. No-op unless ENABLED. */
  register(targets: () => FollowTargets): Promise<void>;
  dispose(): Promise<void>;
}>;

const FEATURES: readonly FollowFeature[] = ["daily", "s4", "routing"];

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const quietly = (action: () => void): void => {
  try {
    action();
  } catch {
    // fail-open: nothing here may reach the Host
  }
};

/** Design §7.3. `session` is an untrusted `session.get` value. Used for issuing, revoking and arrival. */
export function isAttributed(
  session: unknown,
  sessionID: string,
  projectID: string,
  directory: string,
): boolean {
  try {
    if (!isRecord(session) || session.id !== sessionID || session.projectID !== projectID) return false;
    const { location } = session;
    return (
      session.parentID === undefined &&
      session.workspaceID === undefined &&
      isRecord(location) &&
      location.directory === directory &&
      location.workspaceID === undefined
    );
  } catch {
    return false;
  }
}

type Active = Readonly<{ ledger: FollowLedger; site: FollowSite }>;

type Run = {
  closed: boolean;
  /** The ledger arrival happened; a limit before it stops further attempts. */
  arrived: boolean;
  readonly deadline: number;
  readonly abort: AbortController;
  /** Targets that were started and have not returned SETTLED. */
  readonly pending: Map<FollowFeature, FollowTarget>;
  timer?: ReturnType<typeof setTimeout>;
  readonly done: Promise<void>;
  readonly finish: () => void;
};

const NO_TICKET: SessionReadTicket = Object.freeze({ done: (): void => {}, failed: (): void => {} });
const NOT_ESTABLISHING = Object.freeze({ established: (): void => {} });

export async function createFollowSessionMove(
  context: FollowContext,
  deps: FollowDeps = {},
): Promise<FollowSessionMove> {
  const monotonic = deps.monotonic ?? ((): number => performance.now());
  const host = deps.ledgerHost ?? globalThis;
  const verify = deps.verifyRoot ?? verifyProjectRoot;

  let option: ReturnType<typeof parseFollowSessionMoveOptions> = "DISABLED";
  let directory: string | undefined;
  let projectID: string | undefined;
  quietly(() => {
    option = parseFollowSessionMoveOptions(context.options?.followSessionMove);
  });
  quietly(() => {
    const { location } = context;
    directory = nonEmpty(location.directory) ? location.directory : undefined;
    projectID = nonEmpty(location.project?.id) ? location.project.id : undefined;
  });

  const verified = async (): Promise<boolean> => {
    try {
      return (await verify(context.location)).ok;
    } catch {
      return false;
    }
  };

  let unavailable: FollowUnavailable | undefined;
  let active: Active | undefined;
  const enable = async (): Promise<void> => {
    const { location, session } = context;
    const worktree = location.project?.directory;
    const repository = location.project?.canonical;
    if (
      location.workspaceID !== undefined ||
      directory === undefined ||
      projectID === undefined ||
      !nonEmpty(worktree) ||
      !nonEmpty(repository) ||
      typeof session.get !== "function" ||
      typeof session.hook !== "function"
    ) {
      unavailable = "CONTEXT_UNAVAILABLE";
    } else if (!(await verified())) {
      unavailable = "ROOT_UNVERIFIED";
    } else {
      const ledger = acquireFollowLedger(host);
      if (ledger === undefined) unavailable = "SHARING_UNAVAILABLE";
      else active = Object.freeze({ ledger, site: Object.freeze({ projectID, worktree, repository }) });
    }
  };
  // The option is only read here; a change needs a new instance.
  if ((option as string) === "CONFIG_INVALID") unavailable = "CONFIG_INVALID";
  else if ((option as string) === "ENABLED") {
    try {
      await enable();
    } catch {
      unavailable = "CONTEXT_UNAVAILABLE";
    }
  }

  let disposed = false;
  let targets: () => FollowTargets = () => ({});
  let registration: { dispose(): Promise<void> | void } | undefined;
  const marks = new Map<string, number>();
  const runs = new Map<string, Run>();
  const failures = new Map<string, number>();
  const gaveUp = new Set<string>();
  const markKey = (sessionID: string, feature: FollowFeature): string => `${feature}\0${sessionID}`;

  const attributed = (session: unknown, sessionID: string): boolean =>
    directory !== undefined &&
    projectID !== undefined &&
    isAttributed(session, sessionID, projectID, directory);

  const reflect = (sessionID: string): void => {
    if (active === undefined || disposed) return;
    for (const feature of FEATURES) {
      quietly(() => {
        const target = targets()[feature];
        if (active === undefined || target === undefined || !target.handled(sessionID)) return;
        const key = markKey(sessionID, feature);
        const rev = active.ledger.offAfter(sessionID, active.site.projectID, feature, marks.get(key) ?? 0);
        if (rev === undefined) return;
        target.retire(sessionID);
        marks.set(key, rev);
      });
    }
  };

  const owner: FollowOwner = Object.freeze({
    on(sessionID: string, feature: FollowFeature, session: unknown) {
      let handle = NOT_ESTABLISHING;
      quietly(() => {
        if (active === undefined) return;
        const { ledger, site } = active;
        const key = markKey(sessionID, feature);
        if (!attributed(session, sessionID)) {
          marks.set(key, ledger.mark());
          return;
        }
        const rev = ledger.begin(sessionID, site, feature);
        marks.set(key, rev);
        handle = Object.freeze({
          established: (): void =>
            quietly(() => ledger.establish(sessionID, site.projectID, feature, rev)),
        });
      });
      return handle;
    },
    off(sessionID: string, feature: FollowFeature, session: unknown): void {
      quietly(() => {
        const confirmed = attributed(session, sessionID);
        if (active === undefined) {
          // An instance that cannot issue may only revoke what already exists.
          if (projectID !== undefined)
            findFollowLedger(host)?.revoke(sessionID, projectID, feature, confirmed ? "OFF" : "NONE");
          return;
        }
        const { ledger, site } = active;
        if (confirmed) marks.set(markKey(sessionID, feature), ledger.off(sessionID, site, feature));
        // No mark here: the local state may be unchanged, and an OFF given elsewhere must still apply.
        else ledger.revoke(sessionID, site.projectID, feature, "NONE");
      });
    },
    reflect,
  });

  const record = (sessionID: string, event: FollowTraceEvent): void =>
    quietly(() => deps.observer?.record(sessionID, Object.freeze(event)));
  const beginRead = (sessionID: string): SessionReadTicket => {
    try {
      return deps.observer?.beginSessionRead(sessionID) ?? NO_TICKET;
    } catch {
      return NO_TICKET;
    }
  };

  const due = (run: Run): boolean => monotonic() >= run.deadline;
  const open = (run: Run): boolean => !run.closed && !disposed && !due(run);

  /** One synchronous step; a second close does nothing. */
  const close = (sessionID: string, run: Run, cause: "DONE" | "LIMIT" | "DISPOSE"): void => {
    if (run.closed) return;
    run.closed = true;
    clearTimeout(run.timer);
    quietly(() => run.abort.abort());
    const limit = cause === "LIMIT" || (cause === "DONE" && due(run));
    if (limit && !run.arrived) gaveUp.add(sessionID);
    for (const target of run.pending.values()) quietly(() => target.abandon(sessionID));
    if (cause !== "DISPOSE" && run.pending.size > 0) {
      record(
        sessionID,
        limit
          ? { kind: "FOLLOW", code: "WAIT_LIMIT" }
          : { kind: "FOLLOW", code: "REFUSED", reason: "SUPERSEDED" },
      );
    }
    runs.delete(sessionID);
    run.finish();
  };

  const view = (sessionID: string, run: Run, at: Active, feature: FollowFeature, rev: number): FollowRun => {
    const holds = (): boolean => open(run) && at.ledger.holds(sessionID, at.site, feature, rev);
    return Object.freeze({
      signal: run.abort.signal,
      holds,
      async confirm(current: () => boolean = () => true): Promise<boolean> {
        const ticket = beginRead(sessionID);
        // A discarded result must not change the diagnostics either (design §9.4).
        const report = (settle: () => void): void =>
          quietly(() => {
            if (holds() && current()) settle();
          });
        try {
          const session = await context.session.get({ sessionID });
          report(() => ticket.done(session));
          return attributed(session, sessionID);
        } catch {
          report(() => ticket.failed());
          return false;
        }
      },
    });
  };

  const start = async (
    sessionID: string,
    run: Run,
    at: Active,
    feature: FollowFeature,
    target: FollowTarget,
    grant: FollowGrant,
  ): Promise<void> => {
    run.pending.set(feature, target);
    try {
      // Called before the first await, so Routing's opt-in is set before Daily and S4 start.
      const outcome = await target.activate(sessionID, view(sessionID, run, at, feature, grant.rev));
      if (outcome === "SETTLED") run.pending.delete(feature);
    } catch {
      // stays unfinished; closing the run tidies it
    }
  };

  const countFailure = (sessionID: string): void => {
    failures.set(sessionID, (failures.get(sessionID) ?? 0) + 1);
  };

  const follow = async (sessionID: string, run: Run, at: Active): Promise<void> => {
    const ticket = beginRead(sessionID);
    let session: unknown;
    try {
      session = await context.session.get({ sessionID });
    } catch {
      if (!open(run)) return;
      quietly(() => ticket.failed());
      countFailure(sessionID);
      return;
    }
    if (!open(run)) return;
    quietly(() => ticket.done(session));
    if (!attributed(session, sessionID)) {
      countFailure(sessionID);
      return;
    }
    const root = await verified();
    if (!open(run)) return;
    if (!root) {
      gaveUp.add(sessionID);
      record(sessionID, { kind: "FOLLOW", code: "REFUSED", reason: "ROOT_UNVERIFIED" });
      return;
    }
    const arrival = at.ledger.arrive(sessionID, at.site);
    if (arrival.kind === "OTHER_REPOSITORY")
      record(sessionID, { kind: "FOLLOW", code: "REFUSED", reason: "OTHER_REPOSITORY" });
    if (arrival.kind !== "ARRIVED") return;
    run.arrived = true;
    const current = targets();
    const decide = (feature: FollowFeature): FollowDecision => {
      const { intent } = arrival.grants[feature];
      if (intent === "OFF") return "OWNER_OFF";
      const target = current[feature];
      if (intent === "NONE" || target === undefined) return "NOT_PERMITTED";
      return target.handled(sessionID) ? "LOCAL_STATE" : "REACTIVATE";
    };
    const decisions = { daily: decide("daily"), s4: decide("s4"), routing: decide("routing") };
    record(sessionID, { kind: "FOLLOW", code: "ARRIVED", ...decisions });
    const started: Promise<void>[] = [];
    for (const feature of ["routing", "daily", "s4"] as const) {
      const target = current[feature];
      if (target !== undefined && decisions[feature] === "REACTIVATE")
        started.push(start(sessionID, run, at, feature, target, arrival.grants[feature]));
    }
    await Promise.all(started);
  };

  const onContext = async (event: { readonly sessionID: string }): Promise<void> => {
    try {
      const { sessionID } = event;
      if (disposed || active === undefined || !nonEmpty(sessionID)) return;
      // First: an OFF given elsewhere applies to the state this instance still holds.
      reflect(sessionID);
      const running = runs.get(sessionID);
      if (running !== undefined) {
        await running.done;
        return;
      }
      if (gaveUp.has(sessionID) || (failures.get(sessionID) ?? 0) >= FOLLOW_ATTEMPTS) return;
      const at = active;
      if (!at.ledger.arriving(sessionID, at.site)) return;
      let finish: () => void = () => {};
      const done = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const run: Run = {
        closed: false,
        arrived: false,
        deadline: monotonic() + FOLLOW_LIMIT_MS,
        abort: new AbortController(),
        pending: new Map(),
        done,
        finish,
      };
      runs.set(sessionID, run);
      run.timer = setTimeout(() => close(sessionID, run, "LIMIT"), FOLLOW_LIMIT_MS);
      void follow(sessionID, run, at)
        .catch(() => {})
        .then(() => close(sessionID, run, "DONE"));
      await done;
    } catch {
      // fail-open: the request continues with whatever state is established
    }
  };

  const unregister = async (): Promise<void> => {
    const current = registration;
    registration = undefined;
    try {
      await current?.dispose();
    } catch {
      // fail-open
    }
  };

  return Object.freeze({
    owner,
    statusLine(): string | undefined {
      if (unavailable !== undefined) return `followSessionMove=UNAVAILABLE (${unavailable})`;
      return active === undefined
        ? undefined
        : "followSessionMove=ENABLED (owner opt-in; not the current state of any feature)";
    },
    async register(read: () => FollowTargets): Promise<void> {
      if (active === undefined || disposed) return;
      targets = read;
      try {
        registration = await context.session.hook("context", onContext);
      } catch {
        unavailable = "HOOK_FAILED";
        active = undefined;
      }
      // dispose() ran while the Host was registering, so it could not see this handle.
      if (disposed) await unregister();
    },
    async dispose(): Promise<void> {
      disposed = true;
      for (const [sessionID, run] of [...runs]) close(sessionID, run, "DISPOSE");
      await unregister();
    },
  });
}
