// src/runtime/daily-advisory-commands.ts
//
// RUNTIME layer: registers the five Daily Advisory slash commands and the two read-only
// observation hooks on a V2 plugin context. Structural typing only (no `@opencode/*` imports).
// Advisory only; not Strict Assurance. A command `execute` is NOT Owner/human authority; the
// prompt/arguments are ignored entirely and never echoed. Every handler is fail-open: any error
// becomes a fixed UNAVAILABLE text and nothing is thrown to the Host.
import { extractPlanScope } from "../core/daily-advisory/classify";
import {
  buildAdvisoryReport,
  computeTouchedPaths,
  formatAdvisoryReport,
  isGitUnavailableReason,
  PLAN_PATH_REGEX,
  type AdvisoryGitPort,
  type GitSnapshot,
} from "./daily-advisory-report";
import type { AdvisorySessions } from "./daily-advisory-session";

export type AdvisoryStrictState = "OFF" | "READY" | "UNAVAILABLE";

export type AdvisoryCommandDeps = Readonly<{
  sessions: AdvisorySessions;
  git: AdvisoryGitPort;
  show: (sessionId: string, text: string) => Promise<void>;
  version: string;
  reviewSummary: (sessionId: string) => Promise<string>;
  strictState: AdvisoryStrictState;
  log?: (level: "info" | "warn", message: string) => void;
}>;

type Registration = Readonly<{ dispose: () => Promise<void> | void }>;

export type AdvisoryCommandDefinition = Readonly<{
  name: string;
  description?: string;
  execute: (
    input: Readonly<{ sessionID: string; prompt?: unknown; delivery?: unknown }>,
  ) => Promise<void>;
}>;

/** Narrow command and observation surface consumed by Daily Advisory. */
export interface AdvisoryCommandContext {
  readonly command: {
    transform(callback: (editor: { add(definition: AdvisoryCommandDefinition): void }) => void): Promise<Registration>;
    list(): Promise<unknown>;
  };
  readonly tool: {
    hook(
      name: "execute.before" | "execute.after",
      callback: (input: unknown) => Promise<void> | void,
    ): Promise<Registration>;
  };
}

/** V2 plugin context with the safe synthetic-session display boundary. */
export interface AdvisoryPluginContext extends AdvisoryCommandContext {
  readonly session: {
    synthetic(input: {
      sessionID: string;
      text: string;
      description?: string;
      metadata?: Record<string, string>;
      delivery?: "steer" | "queue";
      resume?: boolean;
    }): Promise<unknown>;
  };
}

export type AdvisoryRegistration = Readonly<{
  dispose: () => Promise<void>;
  skipped: ReadonlyArray<string>;
}>;

/** Names carry no leading slash, like the V1 `registerJusticeCommands` entries. */
export const ADVISORY_COMMAND_NAMES = [
  "justice-on",
  "justice-off",
  "justice-status",
  "justice-report",
  "justice-review",
] as const;
type CommandName = (typeof ADVISORY_COMMAND_NAMES)[number];

const DESCRIPTIONS: ReadonlyMap<CommandName, string> = new Map<CommandName, string>([
  ["justice-status", "Show Justice Daily Advisory status for this session (advisory only)"],
  ["justice-on", "Turn Justice Daily Advisory observation ON for this session (advisory only)"],
  ["justice-off", "Turn Justice Daily Advisory observation OFF for this session"],
  ["justice-review", "Show the Justice review summary (read-only)"],
  ["justice-report", "Show the Justice Daily Advisory report for this session (read-only, advisory only)"],
]);

export const ADVISORY_UNAVAILABLE_TEXT =
  "Justice Daily Advisory: UNAVAILABLE (internal error; advisory only, not Strict Assurance)";
export const ADVISORY_SUPERSEDED_TEXT =
  "Justice Daily Advisory: this ON request was superseded by a later ON/OFF; no change applied (advisory only).";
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

function commandNames(value: unknown): Set<string> | null {
  const entries = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value["data"])
      ? value["data"]
      : null;
  if (entries === null) return null;
  const names = new Set<string>();
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry["name"] !== "string") return null;
    names.add(entry["name"].replace(/^\//, ""));
  }
  return names;
}

async function computePlanScope(
  deps: AdvisoryCommandDeps,
  baseline: unknown,
  now: GitSnapshot,
  signal: AbortSignal,
): Promise<ReadonlyArray<string> | null> {
  if (!isGitSnapshot(baseline)) return null;
  const touched = computeTouchedPaths(baseline, now);
  if (touched === null) return null;
  const plans = touched.filter((p) => PLAN_PATH_REGEX.test(p));
  if (plans.length !== 1) return null;
  try {
    const text = await deps.git.readPlanFile(plans[0] as string, signal);
    return text === null ? null : extractPlanScope(text);
  } catch {
    return null;
  }
}

/** Fixed reason code for an unconfirmed baseline; unclassifiable causes stay GIT_UNAVAILABLE. */
function baselineFailureReason(baseline: unknown): string {
  if (isGitSnapshot(baseline) && baseline.state === "UNAVAILABLE")
    return isGitUnavailableReason(baseline.reason) ? baseline.reason : "GIT_UNAVAILABLE";
  return "GIT_UNAVAILABLE";
}

export async function registerAdvisoryCommands(
  context: AdvisoryCommandContext,
  deps: AdvisoryCommandDeps,
): Promise<AdvisoryRegistration> {
  const log = (level: "info" | "warn", message: string): void => {
    try {
      deps.log?.(level, message);
    } catch {
      /* fail-open */
    }
  };
  const all: ReadonlyArray<string> = ADVISORY_COMMAND_NAMES;
  const none: AdvisoryRegistration = { dispose: async (): Promise<void> => undefined, skipped: all };

  let existing: Set<string> | null = null;
  try {
    existing = commandNames(await context.command.list());
    if (existing === null) throw new Error("unexpected command list shape");
  } catch {
    log("warn", "[Justice] command list unavailable; Daily Advisory commands not registered.");
    return none;
  }

  const skipped = ADVISORY_COMMAND_NAMES.filter((name) => existing.has(name));
  for (const name of skipped) {
    log("warn", `[Justice] Command "${name}" is already defined; skipping Daily Advisory registration.`);
  }
  const toRegister = ADVISORY_COMMAND_NAMES.filter((name) => !existing.has(name));
  if (toRegister.length === 0) return { dispose: async (): Promise<void> => undefined, skipped };

  const { sessions, git } = deps;
  // Per-session ON/OFF generation: each /justice-on and /justice-off bumps it before awaiting.
  const generations = new Map<string, number>();
  const isCurrent = (sessionId: string, current: number): boolean => generations.get(sessionId) === current;
  const bump = (sessionId: string): number => {
    const next = (generations.get(sessionId) ?? 0) + 1;
    generations.set(sessionId, next);
    return next;
  };

  async function respond(
    sessionId: string,
    build: () => Promise<string | undefined>,
  ): Promise<void> {
    let text: string | undefined;
    try {
      text = await build();
    } catch {
      text = ADVISORY_UNAVAILABLE_TEXT;
    }
    if (text === undefined) return;
    try {
      await deps.show(sessionId, text);
    } catch {
      /* fail-open: display failure must not reach the Host */
    }
  }

  const handlerTable: Readonly<
    Record<CommandName, (sessionId: string) => Promise<string | undefined>>
  > = {
    "justice-on": async (sessionId) => {
      const token = bump(sessionId);
      const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
      const initialSnapshot: GitSnapshot = await git.snapshot(signal).catch(
        (): GitSnapshot => ({ state: "UNAVAILABLE" }),
      );
      if (!isCurrent(sessionId, token)) return ADVISORY_SUPERSEDED_TEXT;
      const baseline = isGitSnapshot(initialSnapshot)
        ? initialSnapshot
        : ({ state: "UNAVAILABLE" } as const);
      sessions.turnOn(sessionId, baseline);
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
          );
        }
      }
      return [
        "Justice Daily Advisory: ON for this session. Advisory only; not Strict Assurance.",
        "Changes made before ON are not attributed.",
        baselineConfirmed
          ? "baseline=OK"
          : `baseline=UNAVAILABLE (reason=${baselineFailureReason(sessions.snapshot(sessionId)?.baseline ?? baseline)}; attribution will be UNKNOWN)`,
      ].join("\n");
    },
    "justice-off": async (sessionId) => {
      bump(sessionId);
      sessions.turnOff(sessionId);
      return "Justice Daily Advisory: OFF for this session. Advisory only; not Strict Assurance.";
    },
    "justice-status": async (sessionId) => {
      let state: "OFF" | "READY" | "UNAVAILABLE" = "OFF";
      let reason = "NOT_ENABLED_OR_NO_EPOCH";
      if (sessions.isOn(sessionId)) {
        const snap = sessions.snapshot(sessionId);
        const baseline = snap?.baseline;
        if (!isGitSnapshot(baseline)) {
          state = "UNAVAILABLE";
          reason = "BASELINE_UNAVAILABLE";
        } else if (baseline.state === "UNAVAILABLE") {
          state = "UNAVAILABLE";
          reason = isGitUnavailableReason(baseline.reason) ? baseline.reason : "GIT_UNAVAILABLE";
        } else {
          state = "READY";
          reason = "NONE";
        }
      }
      return [
        `Daily Advisory: ${state} (reason=${reason})`,
        "Justice Daily Advisory status (Advisory only; not Strict Assurance)",
        `advisoryState=${state}`,
        `reason=${reason}`,
        `version=${deps.version}`,
        "features=status,on,off,review,report",
        "note=git baseline is confirmed at ON; /justice-review shows the existing V1 review log summary",
        `strictAssurance=${deps.strictState} (Strict Assurance=${deps.strictState}; separate from Daily Advisory)`,
      ].join("\n");
    },
    "justice-report": async (sessionId) => {
      const initialSnapshot = sessions.snapshot(sessionId);
      const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
      const now = await git.snapshot(signal);
      let currentSnapshot = sessions.snapshot(sessionId);
      if (currentSnapshot?.epoch !== initialSnapshot?.epoch) return undefined;
      const planScope =
        currentSnapshot === null
          ? null
          : await computePlanScope(deps, currentSnapshot.baseline, now, signal);
      const latestSnapshot = sessions.snapshot(sessionId);
      if (latestSnapshot?.epoch !== initialSnapshot?.epoch) return undefined;
      currentSnapshot = latestSnapshot;
      return formatAdvisoryReport(buildAdvisoryReport(currentSnapshot, now, planScope));
    },
    "justice-review": async (sessionId) => deps.reviewSummary(sessionId),
  };

  const handlers: ReadonlyMap<CommandName, (sessionId: string) => Promise<string | undefined>> = new Map(
    Object.entries(handlerTable) as Array<
      [CommandName, (sessionId: string) => Promise<string | undefined>]
    >,
  );

  const editorAdd = (add: (definition: AdvisoryCommandDefinition) => void): void => {
    for (const name of toRegister) {
      add({
        name,
        description: DESCRIPTIONS.get(name),
        execute: async (input): Promise<void> => {
          const sessionId: unknown = isRecord(input) ? input["sessionID"] : undefined;
          if (typeof sessionId !== "string" || sessionId.length === 0) return;
          const handler = handlers.get(name);
          if (handler === undefined) return;
          await respond(sessionId, () => handler(sessionId));
        },
      });
    }
  };

  const registrations: Registration[] = [];
  try {
    registrations.push(
      await context.command.transform((editor) => {
        editorAdd((definition) => editor.add(definition));
      }),
    );
  } catch {
    log("warn", "[Justice] Daily Advisory command registration failed.");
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
        }),
      );
    } catch {
      log("warn", `[Justice] Daily Advisory ${hookName} hook registration failed.`);
    }
  }

  let disposed = false;
  return {
    skipped,
    dispose: async (): Promise<void> => {
      if (disposed) return;
      disposed = true;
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
