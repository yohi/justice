import { extractPlanScope } from "../core/daily-advisory/classify";
import {
  buildAdvisoryReport,
  computeTouchedPaths,
  formatAdvisoryReport,
  PLAN_PATH_REGEX,
  type AdvisoryGitPort,
  type GitSnapshot,
} from "./daily-advisory-report";
import type { AdvisorySessions } from "./daily-advisory-session";

export interface AdvisoryCommandDefinition {
  readonly name: string;
  readonly description: string;
  readonly execute: (input: { readonly sessionID: string }) => Promise<void>;
}

export interface AdvisoryCommandContext {
  readonly command: {
    list(): Promise<unknown>;
    transform(callback: (editor: { add(definition: AdvisoryCommandDefinition): void }) => void): Promise<{
      dispose(): Promise<void>;
    }>;
  };
  readonly tool: {
    hook(
      name: "execute.before" | "execute.after",
      callback: (input: unknown) => void,
    ): Promise<{ dispose(): Promise<void> }>;
  };
}

export interface AdvisoryCommandDeps {
  readonly sessions: AdvisorySessions;
  readonly git: AdvisoryGitPort;
  readonly show: (sessionID: string, text: string) => Promise<void>;
  readonly readPlan: (relPath: string) => Promise<string | null>;
  readonly version: string;
  readonly reviewSummary: (sessionID: string) => Promise<string>;
  readonly strictState: "OFF" | "READY" | "UNAVAILABLE";
}

const COMMANDS = [
  ["justice-on", "Enable the opt-in Daily Advisory for this session."],
  ["justice-off", "Disable the Daily Advisory for this session."],
  ["justice-status", "Show Daily Advisory status and available features."],
  ["justice-report", "Show the read-only Daily Advisory report."],
  ["justice-review", "Show the existing Justice review summary."],
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function commandNames(value: unknown): Set<string> | null {
  const result = new Set<string>();
  const entries = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value["data"])
      ? value["data"]
      : null;
  if (entries === null) return null;
  for (const entry of entries) {
    if (!isRecord(entry)) return null;
    const name = entry["name"];
    if (typeof name !== "string") return null;
    result.add(name);
  }
  return result;
}

function isGitSnapshot(value: unknown): value is GitSnapshot {
  if (!isRecord(value)) return false;
  if (value["state"] === "UNAVAILABLE") return true;
  const files = value["files"];
  return (
    value["state"] === "OK" &&
    typeof value["head"] === "string" &&
    isRecord(files) &&
    typeof files["get"] === "function" &&
    typeof files["has"] === "function" &&
    typeof files["forEach"] === "function" &&
    typeof files["size"] === "number" &&
    typeof value["unsafeDropped"] === "number"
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

async function safeShow(
  deps: AdvisoryCommandDeps,
  sessionID: string,
  text: string,
): Promise<void> {
  try {
    await deps.show(sessionID, text);
  } catch {
    // The display channel is best-effort and must not fail the host command.
  }
}

export async function registerAdvisoryCommands(
  context: AdvisoryCommandContext,
  deps: AdvisoryCommandDeps,
): Promise<{ dispose: () => Promise<void> }> {
  const registrations: Array<{ dispose(): Promise<void> }> = [];
  const commandGenerations = new Map<string, number>();
  try {
    const existing = commandNames(await context.command.list());
    if (existing === null) throw new Error("Invalid command list response");
    registrations.push(
      await context.command.transform((editor) => {
        for (const [name, description] of COMMANDS) {
          if (existing.has(name)) continue;
          editor.add({
            name,
            description,
            execute: async ({ sessionID }): Promise<void> => {
              try {
                if (name === "justice-on") {
                  const generation = (commandGenerations.get(sessionID) ?? 0) + 1;
                  commandGenerations.set(sessionID, generation);
                  const baseline = await deps.git.snapshot(new AbortController().signal);
                  if (commandGenerations.get(sessionID) !== generation) return;
                  // Start observing before confirmation so edits after activation are never
                  // treated as pre-activation baseline changes.
                  deps.sessions.turnOn(sessionID, baseline);
                  const activated = deps.sessions.snapshot(sessionID);
                  let baselineConfirmed = false;
                  if (activated !== null && baseline.state === "OK") {
                    let confirmation: GitSnapshot;
                    try {
                      confirmation = await deps.git.snapshot(new AbortController().signal);
                    } catch {
                      if (commandGenerations.get(sessionID) !== generation) return;
                      if (deps.sessions.snapshot(sessionID)?.epoch !== activated.epoch) return;
                      deps.sessions.invalidateBaseline(sessionID, activated.epoch);
                      await safeShow(
                        deps,
                        sessionID,
                        "Daily Advisory is ON (baseline unavailable).",
                      );
                      return;
                    }
                    if (commandGenerations.get(sessionID) !== generation) return;
                    const current = deps.sessions.snapshot(sessionID);
                    if (current?.epoch !== activated.epoch) return;
                    if (!sameGitSnapshot(baseline, confirmation)) {
                      deps.sessions.invalidateBaseline(sessionID, activated.epoch);
                    } else {
                      baselineConfirmed = true;
                    }
                  }
                  await safeShow(
                    deps,
                    sessionID,
                    baselineConfirmed
                      ? "Daily Advisory is ON (advisory only)."
                      : "Daily Advisory is ON (baseline unavailable).",
                  );
                  return;
                }
                if (name === "justice-off") {
                  commandGenerations.set(
                    sessionID,
                    (commandGenerations.get(sessionID) ?? 0) + 1,
                  );
                  deps.sessions.turnOff(sessionID);
                  await safeShow(deps, sessionID, "Daily Advisory is OFF.");
                  return;
                }
                if (name === "justice-status") {
                  const snapshot = deps.sessions.snapshot(sessionID);
                  const enabled = deps.sessions.isOn(sessionID);
                  const baseline = snapshot?.baseline;
                  const reason = !enabled
                    ? "NOT_ENABLED_OR_NO_EPOCH"
                    : !isGitSnapshot(baseline)
                      ? "BASELINE_UNAVAILABLE"
                      : baseline.state === "UNAVAILABLE"
                        ? "GIT_UNAVAILABLE"
                        : null;
                  const state = !enabled ? "OFF" : reason === null ? "READY" : "UNAVAILABLE";
                  await safeShow(
                    deps,
                    sessionID,
                    [
                      `Daily Advisory: ${state}${reason === null ? "" : ` (reason=${reason})`}`,
                      `version=${deps.version}`,
                      "features=per-session observation, read-only report, candidate plan scope",
                      `Strict Assurance=${deps.strictState}`,
                      "Advisory only; not Strict Assurance",
                    ].join("\n"),
                  );
                  return;
                }
                if (name === "justice-review") {
                  await safeShow(deps, sessionID, await deps.reviewSummary(sessionID));
                  return;
                }

                const initialSnapshot = deps.sessions.snapshot(sessionID);
                const nowGit = await deps.git.snapshot(new AbortController().signal);
                let snapshot = deps.sessions.snapshot(sessionID);
                if (snapshot?.epoch !== initialSnapshot?.epoch) return;
                let planScope: readonly string[] | null = null;
                if (snapshot !== null && isGitSnapshot(snapshot.baseline)) {
                  const touched = computeTouchedPaths(snapshot.baseline, nowGit);
                  const planPaths = touched?.filter((path) => PLAN_PATH_REGEX.test(path)) ?? [];
                  if (planPaths.length === 1) {
                    const planPath = planPaths[0];
                    if (planPath !== undefined) {
                      try {
                        const planText = await deps.readPlan(planPath);
                        planScope = extractPlanScope(planText);
                      } catch {
                        planScope = null;
                      }
                    }
                  }
                }
                const latestSnapshot = deps.sessions.snapshot(sessionID);
                if (latestSnapshot?.epoch !== initialSnapshot?.epoch) return;
                snapshot = latestSnapshot;
                await safeShow(
                  deps,
                  sessionID,
                  formatAdvisoryReport(buildAdvisoryReport(snapshot, nowGit, planScope)),
                );
              } catch {
                await safeShow(deps, sessionID, "Daily Advisory unavailable.");
              }
            },
          });
        }
      }),
    );
    registrations.push(
      await context.tool.hook("execute.before", (input) => deps.sessions.observe(input, "BEFORE")),
    );
    registrations.push(
      await context.tool.hook("execute.after", (input) => deps.sessions.observe(input, "AFTER")),
    );
  } catch {
    await Promise.allSettled(registrations.reverse().map((registration) => registration.dispose()));
    throw new Error("Daily Advisory command registration unavailable");
  }

  let disposed = false;
  return {
    dispose: async (): Promise<void> => {
      if (disposed) return;
      disposed = true;
      await Promise.allSettled(registrations.reverse().map((registration) => registration.dispose()));
    },
  };
}
