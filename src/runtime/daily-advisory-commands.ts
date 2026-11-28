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
  formatAdvisoryReport,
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

type AdvisoryCommandDefinition = Readonly<{
  name: string;
  description?: string;
  execute: (input: Readonly<{ sessionID: string; prompt: unknown; delivery: unknown }>) => Promise<void>;
}>;

/** Narrow structural view of the V2 plugin context used by Daily Advisory. */
export interface AdvisoryPluginContext {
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
  "justice-status",
  "justice-on",
  "justice-off",
  "justice-review",
  "justice-report",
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

function baselineIsUnavailable(baseline: unknown): boolean {
  return !isRecord(baseline) || baseline["state"] !== "OK";
}

function touchedPaths(baseline: unknown, now: GitSnapshot): ReadonlyArray<string> | null {
  if (now.state !== "OK" || !isRecord(baseline) || baseline["state"] !== "OK") return null;
  const files: unknown = baseline["files"];
  if (!isRecord(files) || typeof files["forEach"] !== "function" || typeof files["get"] !== "function") {
    return null;
  }
  const base = files as unknown as ReadonlyMap<string, string>;
  const touched: string[] = [];
  now.files.forEach((digest, path) => {
    if (base.get(path) !== digest) touched.push(path);
  });
  base.forEach((_digest, path) => {
    if (!now.files.has(path)) touched.push(path);
  });
  return touched;
}

async function computePlanScope(
  deps: AdvisoryCommandDeps,
  baseline: unknown,
  now: GitSnapshot,
  signal: AbortSignal,
): Promise<ReadonlyArray<string> | null> {
  const touched = touchedPaths(baseline, now);
  if (touched === null) return null;
  const plans = touched.filter((p) => PLAN_PATH_REGEX.test(p));
  if (plans.length !== 1) return null;
  const text = await deps.git.readPlanFile(plans[0] as string, signal);
  return text === null ? null : extractPlanScope(text);
}

export async function registerAdvisoryCommands(
  context: AdvisoryPluginContext,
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

  const existing = new Set<string>();
  try {
    const listed: unknown = await context.command.list();
    const data = isRecord(listed) ? listed["data"] : undefined;
    if (!Array.isArray(data)) throw new Error("unexpected command list shape");
    for (const entry of data as unknown[]) {
      if (isRecord(entry) && typeof entry["name"] === "string") {
        existing.add(entry["name"].replace(/^\//, ""));
      }
    }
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

  async function respond(sessionId: string, build: () => Promise<string>): Promise<void> {
    let text: string;
    try {
      text = await build();
    } catch {
      text = ADVISORY_UNAVAILABLE_TEXT;
    }
    try {
      await deps.show(sessionId, text);
    } catch {
      /* fail-open: display failure must not reach the Host */
    }
  }

  const handlerTable: Readonly<Record<CommandName, (sessionId: string) => Promise<string>>> = {
    "justice-on": async (sessionId) => {
      const token = bump(sessionId);
      const baseline: GitSnapshot = await git.snapshot(AbortSignal.timeout(GIT_TIMEOUT_MS)).catch(
        (): GitSnapshot => ({ state: "UNAVAILABLE" }),
      );
      if (!isCurrent(sessionId, token)) return ADVISORY_SUPERSEDED_TEXT;
      sessions.turnOn(sessionId, baseline);
      return [
        "Justice Daily Advisory: ON for this session. Advisory only; not Strict Assurance.",
        "Changes made before ON are not attributed.",
        baseline.state === "OK"
          ? "baseline=OK"
          : "baseline=UNAVAILABLE (attribution will be UNKNOWN)",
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
        if (snap !== null && baselineIsUnavailable(snap.baseline)) {
          state = "UNAVAILABLE";
          reason = "BASELINE_UNAVAILABLE";
        } else {
          state = "READY";
          reason = "NONE";
        }
      }
      return [
        "Justice Daily Advisory status (Advisory only; not Strict Assurance)",
        `advisoryState=${state}`,
        `reason=${reason}`,
        `version=${deps.version}`,
        "features=status,on,off,review,report",
        "note=git baseline is read once at ON; /justice-review shows the existing V1 review log summary",
        `strictAssurance=${deps.strictState} (separate from Daily Advisory)`,
      ].join("\n");
    },
    "justice-report": async (sessionId) => {
      const snap = sessions.snapshot(sessionId);
      const signal = AbortSignal.timeout(GIT_TIMEOUT_MS);
      const now = await git.snapshot(signal);
      const planScope = snap === null ? null : await computePlanScope(deps, snap.baseline, now, signal);
      return formatAdvisoryReport(buildAdvisoryReport(snap, now, planScope));
    },
    "justice-review": async (sessionId) => deps.reviewSummary(sessionId),
  };

  const handlers: ReadonlyMap<CommandName, (sessionId: string) => Promise<string>> = new Map(
    Object.entries(handlerTable) as Array<[CommandName, (sessionId: string) => Promise<string>]>,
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

  return {
    skipped,
    dispose: async (): Promise<void> => {
      for (const registration of registrations) {
        try {
          await registration.dispose();
        } catch {
          /* fail-open */
        }
      }
    },
  };
}
