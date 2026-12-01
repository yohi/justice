import { normalizeSafeRelativePath } from "../trigger-detector";

export type TestOutcome = "RED" | "GREEN" | "EXECUTION_ERROR" | "UNKNOWN";

export type TestRunner = "UNITTEST" | "PYTEST" | "BUN" | "VITEST" | "CARGO" | "GO";

/**
 * Conservative allowlist: the command must START with a known test runner and
 * contain only plain argument characters (no shell chaining, piping,
 * substitution, redirection, or quoting). Package scripts (`npm test`,
 * `bun run test`, ...) are intentionally not recognized: the script name does not
 * guarantee that a test runner is executed.
 */
const TEST_COMMAND_PREFIXES: ReadonlyArray<readonly [string, TestRunner]> = [
  ["python -m unittest", "UNITTEST"],
  ["python3 -m unittest", "UNITTEST"],
  ["python -m pytest", "PYTEST"],
  ["python3 -m pytest", "PYTEST"],
  ["bun test", "BUN"],
  ["vitest", "VITEST"],
  ["pytest", "PYTEST"],
  ["cargo test", "CARGO"],
  ["go test", "GO"],
];
const SAFE_ARGS_REGEX = /^[\w./:@=, -]*$/u;
const NON_EXECUTING_TEST_ARGS =
  /(?:^|\s)(?:--help|-h|--version|-V|--list|--list-tests|-list(?:=[^\s]*)?|list|--collect-only|--co|--fixtures|--markers|--setup-plan|--dry-run)(?:\s|$)/u;

// Note: runner flags/arguments are not vetted beyond a safe character set.
export function identifyTestRunner(commandText: unknown): TestRunner | null {
  if (typeof commandText !== "string") return null;
  const text = commandText.trim();
  if (NON_EXECUTING_TEST_ARGS.test(text)) return null;
  for (const [prefix, runner] of TEST_COMMAND_PREFIXES) {
    if (!text.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length);
    if (rest === "" || (/^\s/u.test(rest) && SAFE_ARGS_REGEX.test(rest))) return runner;
  }
  return null;
}

export function classifyTestCommand(commandText: unknown): boolean {
  return identifyTestRunner(commandText) !== null;
}

export function deriveOutcome(
  isTestCommand: boolean,
  status: "COMPLETED" | "ERROR" | "INVALID",
  exitCode: number | null,
  hasVerifiedExecutionProof = false,
): TestOutcome {
  if (
    !isTestCommand ||
    !hasVerifiedExecutionProof ||
    status !== "COMPLETED" ||
    exitCode === null ||
    !Number.isInteger(exitCode)
  ) {
    return "UNKNOWN";
  }
  return exitCode === 0 ? "GREEN" : "RED";
}

/** What the runner's own final summary says (derived in memory; the text is never retained). */
export type RunnerSummary =
  | "PASSED"
  | "FAILED"
  | "COLLECTION_ERROR"
  | "NO_TESTS"
  | "RUNNER_MISSING"
  | "UNRECOGNIZED";

const NO_MODULE_REGEX = /^.*: No module named '?(?:unittest|pytest)'?\s*$/mu;

const UNITTEST_RAN_REGEX = /^Ran (\d+) tests? in [\d.]+s$/u;
const UNITTEST_RESULT_REGEX = /^(OK|FAILED|NO TESTS RAN)(?: \((.*)\))?$/u;
const UNITTEST_ATTRIBUTE_REGEX =
  /^(failures|errors|skipped|expected failures|unexpected successes)=(\d+)$/u;

/** Parses `(failures=1, skipped=2)`; duplicates, unknown or malformed attributes are rejected. */
function parseUnittestAttributes(raw: string | undefined): ReadonlyMap<string, number> | null {
  const attrs = new Map<string, number>();
  if (raw === undefined) return attrs;
  for (const part of raw.split(", ")) {
    const m = UNITTEST_ATTRIBUTE_REGEX.exec(part);
    if (m === null || attrs.has(m[1] as string)) return null;
    attrs.set(m[1] as string, Number(m[2]));
  }
  return attrs;
}

/**
 * GREEN is only reachable when the single result line proves at least one test actually passed:
 * `Ran N` minus skipped and expected failures must be >= 1. Several Ran/result lines, unknown or
 * duplicated attributes, or inconsistent counts are UNRECOGNIZED (never a convenient pick).
 */
function summarizeUnittest(text: string): RunnerSummary {
  if (NO_MODULE_REGEX.test(text)) return "RUNNER_MISSING";
  const lines = text.split(/\r?\n/u);
  const ran = lines.flatMap((line) => {
    const m = UNITTEST_RAN_REGEX.exec(line);
    return m === null ? [] : [Number(m[1])];
  });
  if (ran.length !== 1) return "UNRECOGNIZED";
  const total = ran[0] as number;
  if (text.includes("unittest.loader._FailedTest")) return "COLLECTION_ERROR";
  const results = lines.filter((line) => /^(?:OK|FAILED|NO TESTS RAN)\b/u.test(line));
  if (results.length !== 1) return "UNRECOGNIZED";
  const result = UNITTEST_RESULT_REGEX.exec(results[0] as string);
  if (result === null) return "UNRECOGNIZED";
  const attrs = parseUnittestAttributes(result[2]);
  if (attrs === null || (result[2] !== undefined && attrs.size === 0)) return "UNRECOGNIZED";
  const count = (key: string): number => attrs.get(key) ?? 0;
  const verdict = result[1];
  if (verdict === "FAILED") {
    if (count("failures") + count("errors") === 0) return "UNRECOGNIZED";
    // No executed test (e.g. a setUpClass error): a failure line alone is not a test failure.
    return total === 0 ? "NO_TESTS" : "FAILED";
  }
  if (attrs.has("failures") || attrs.has("errors") || attrs.has("unexpected successes")) {
    return "UNRECOGNIZED";
  }
  if (verdict === "NO TESTS RAN") return total === 0 && attrs.size === 0 ? "NO_TESTS" : "UNRECOGNIZED";
  const notPassed = count("skipped") + count("expected failures");
  if (notPassed > total) return "UNRECOGNIZED";
  return total - notPassed >= 1 ? "PASSED" : "NO_TESTS";
}

const PYTEST_COUNT_WORDS = /^(\d+) (passed|failed|error|errors|skipped|warnings?|deselected|xfailed|xpassed)$/u;
/** A pytest result line, decorated (`=== ... ===`) or quiet (`-q`); the body must be count parts. */
const PYTEST_RESULT_LINE =
  /^(?:=+ )?(\d+ [a-z]+(?:, \d+ [a-z]+)*|no tests ran) in [\d.]+s(?: \([^)]*\))?(?: =+)?\s*$/u;

/**
 * Exactly one result line must exist in the whole output (any form); several lines, whatever they
 * say, are UNRECOGNIZED so a line printed by a test can never be preferred over the real one.
 */
function summarizePytest(text: string): RunnerSummary {
  if (NO_MODULE_REGEX.test(text)) return "RUNNER_MISSING";
  const bodies = text.split(/\r?\n/u).flatMap((line) => {
    const m = PYTEST_RESULT_LINE.exec(line);
    return m === null ? [] : [m[1] as string];
  });
  if (bodies.length !== 1) return "UNRECOGNIZED";
  const body = bodies[0] as string;
  if (body === "no tests ran") return "NO_TESTS";
  const counts = new Map<string, number>();
  for (const part of body.split(", ")) {
    const m = PYTEST_COUNT_WORDS.exec(part);
    if (m === null) return "UNRECOGNIZED";
    counts.set(m[2] === "errors" ? "error" : (m[2] as string), Number(m[1]));
  }
  const failed = counts.get("failed") ?? 0;
  const errored = counts.get("error") ?? 0;
  const passed = counts.get("passed") ?? 0;
  if (failed > 0 && errored === 0) return "FAILED";
  if (errored > 0 && failed === 0 && passed === 0) return "COLLECTION_ERROR";
  if (failed === 0 && errored === 0 && passed > 0) return "PASSED";
  return "UNRECOGNIZED";
}

export function summarizeRunnerOutput(runner: TestRunner, outputText: unknown): RunnerSummary {
  if (typeof outputText !== "string") return "UNRECOGNIZED";
  if (runner === "UNITTEST") return summarizeUnittest(outputText);
  if (runner === "PYTEST") return summarizePytest(outputText);
  return "UNRECOGNIZED";
}

export type OutcomeReason =
  | "TEST_EXECUTION_ERROR"
  | "TEST_COLLECTION_ERROR"
  | "TEST_NO_TESTS_RAN"
  | "TEST_RESULT_UNRECOGNIZED"
  | "TEST_NOT_FINISHED"
  | "TEST_CANCELLED";

export type ShellEvidence = Readonly<{
  status: "completed" | "error";
  exitCode: number | null;
  /** The call was interrupted by the user (Host `metadata.interrupted`). */
  interrupted?: boolean;
  /** The command is still running / moved to the background (no final result). */
  running?: boolean;
  timedOut?: boolean;
  /** A signal ended the process. */
  signal?: boolean;
}>;

export type ExecutionOutcome = Readonly<{ outcome: TestOutcome; reason?: OutcomeReason }>;

const SHELL_EXEC_FAILURE_EXITS: ReadonlySet<number> = new Set([126, 127]);

const unknown = (reason: OutcomeReason): ExecutionOutcome => ({ outcome: "UNKNOWN", reason });

/**
 * Pure outcome derivation from structured Native shell evidence plus the runner's own summary.
 * RED/GREEN require BOTH an exit code and a matching runner summary; anything else stays
 * UNKNOWN (or EXECUTION_ERROR when the command could not be executed). `completed` alone and
 * a non-zero exit alone never decide the outcome.
 */
export function deriveExecutionOutcome(
  _runner: TestRunner,
  evidence: ShellEvidence,
  summary: RunnerSummary,
): ExecutionOutcome {
  if (evidence.status === "error") {
    return evidence.interrupted === true
      ? unknown("TEST_CANCELLED")
      : { outcome: "EXECUTION_ERROR", reason: "TEST_EXECUTION_ERROR" };
  }
  if (evidence.running === true || evidence.timedOut === true) return unknown("TEST_NOT_FINISHED");
  const exit = evidence.exitCode;
  if (exit === null || !Number.isInteger(exit)) {
    return unknown(evidence.signal === true ? "TEST_NOT_FINISHED" : "TEST_RESULT_UNRECOGNIZED");
  }
  if (evidence.signal === true) return unknown("TEST_NOT_FINISHED");
  if (SHELL_EXEC_FAILURE_EXITS.has(exit) || summary === "RUNNER_MISSING") {
    return { outcome: "EXECUTION_ERROR", reason: "TEST_EXECUTION_ERROR" };
  }
  if (summary === "COLLECTION_ERROR") return unknown("TEST_COLLECTION_ERROR");
  if (summary === "NO_TESTS") return unknown("TEST_NO_TESTS_RAN");
  if (exit === 0 && summary === "PASSED") return { outcome: "GREEN" };
  if (exit !== 0 && summary === "FAILED") return { outcome: "RED" };
  return unknown("TEST_RESULT_UNRECOGNIZED");
}

const SCOPE_LINE_PREFIXES = ["Create:", "Modify:", "Test:"] as const;
const SAFE_PATH_REGEX = /^[\w./@-]+$/u;

function stripBullet(line: string): string {
  const t = line.trim();
  return t.startsWith("- ") || t.startsWith("* ") ? t.slice(2).trim() : t;
}

function isLineSuffix(text: string): boolean {
  const parts = text.split("-");
  return parts.length <= 2 && parts.every((part) => part.length > 0 && /^\d+$/u.test(part));
}

function stripLineSuffix(text: string): string {
  const idx = text.lastIndexOf(":");
  return idx > 0 && isLineSuffix(text.slice(idx + 1)) ? text.slice(0, idx) : text;
}

/** Returns the candidate path text for a scope entry, or null if it has trailing prose. */
function candidatePath(entry: string): string | null {
  if (!entry.startsWith("`")) return stripLineSuffix(entry);
  const close = entry.indexOf("`", 1);
  if (close < 0) return null;
  const tail = entry.slice(close + 1).trim();
  if (tail !== "" && !(tail.startsWith(":") && isLineSuffix(tail.slice(1)))) return null;
  return stripLineSuffix(entry.slice(1, close));
}

export type ScopeEntry = Readonly<{ prefix: (typeof SCOPE_LINE_PREFIXES)[number]; path: string }>;

/**
 * Parses one plan line. Returns null when it is not a scope line, "MALFORMED" when it is a scope
 * line whose declaration is unusable, otherwise the entry.
 */
export function parseScopeLine(line: string): ScopeEntry | "MALFORMED" | null {
  const scopeLine = stripBullet(line);
  const prefix = SCOPE_LINE_PREFIXES.find((candidate) => scopeLine.startsWith(candidate));
  if (prefix === undefined) return null;
  const declaration = scopeLine.slice(prefix.length).trim();
  if (declaration === "") return "MALFORMED";
  const raw = candidatePath(declaration);
  if (raw === null || !SAFE_PATH_REGEX.test(raw)) return "MALFORMED";
  const safe = normalizeSafeRelativePath(raw);
  if (safe === null || !SAFE_PATH_REGEX.test(safe)) return "MALFORMED";
  return { prefix, path: safe };
}

/** Shared scope-line parser. Any malformed scope line makes the whole plan unusable (null). */
function parseScopeEntries(planText: string): ScopeEntry[] | null {
  const entries: ScopeEntry[] = [];
  for (const line of planText.split(/\r?\n/u)) {
    const entry = parseScopeLine(line);
    if (entry === null) continue;
    if (entry === "MALFORMED") return null;
    entries.push(entry);
  }
  return entries;
}

export function extractPlanScope(planText: unknown): readonly string[] | null {
  if (typeof planText !== "string") return null;
  const entries = parseScopeEntries(planText);
  if (entries === null) return null;
  const paths: string[] = [];
  for (const entry of entries) if (!paths.includes(entry.path)) paths.push(entry.path);
  return paths.length > 0 ? paths : null;
}

export type PlanStructure = Readonly<{
  /** `Create:` paths only: the sole "declared deliverable candidates". */
  create: readonly string[];
  modify: readonly string[];
  test: readonly string[];
  /** Number of explicit acceptance-criteria lines (existence only; never evidence of satisfaction). */
  acCount: number;
}>;

const AC_COUNT_CAP = 200;
export const AC_HEADING = /^#{1,6}\s.*(acceptance|\bAC\b|受入|受け入れ)/iu;
const AC_ITEM = /^(?:[-*]\s+\[[ xX]\]\s+\S|[-*]\s+AC[- ]?\d+\b|AC[- ]?\d+\s*[:.)])/u;
const FENCE = /^(`{3,}|~{3,})/u;

/** Advances a Markdown fence state and reports whether the current line belongs to the fence. */
export function advancePlanFence(
  fence: string | null,
  line: string,
): Readonly<{ fence: string | null; isFenceLine: boolean }> {
  const fenceMatch = FENCE.exec(line);
  if (fence !== null) {
    const marker = fenceMatch?.[1];
    const closes =
      marker !== undefined &&
      marker[0] === fence[0] &&
      marker.length >= fence.length &&
      line.slice(marker.length).trim() === "";
    return { fence: closes ? null : fence, isFenceLine: true };
  }

  if (fenceMatch === null) return { fence: null, isFenceLine: false };
  const marker = fenceMatch[1] as string;
  if (marker[0] === "`" && line.slice(marker.length).includes("`")) {
    return { fence: null, isFenceLine: false };
  }
  return { fence: marker, isFenceLine: true };
}

/**
 * Structured view of a Superpowers plan. Create:/Modify:/Test: stay separate; acceptance criteria
 * are only counted inside an acceptance heading section. Returns null when the scope lines are
 * malformed or no scope line exists (nothing can be declared).
 */
export function extractPlanStructure(planText: unknown): PlanStructure | null {
  if (typeof planText !== "string") return null;
  const entries = parseScopeEntries(planText);
  if (entries === null || entries.length === 0) return null;
  const pick = (prefix: ScopeEntry["prefix"]): readonly string[] => {
    const out: string[] = [];
    for (const entry of entries) if (entry.prefix === prefix && !out.includes(entry.path)) out.push(entry.path);
    return out;
  };
  let inAc = false;
  let acDepth = 0;
  let acCount = 0;
  let fence: string | null = null;
  for (const line of planText.split(/\r?\n/u)) {
    const trimmed = line.trim();
    const fenceStep = advancePlanFence(fence, trimmed);
    fence = fenceStep.fence;
    if (fenceStep.isFenceLine) continue;
    if (/^#{1,6}\s/u.test(trimmed)) {
      const depth = trimmed.indexOf(" ");
      if (AC_HEADING.test(trimmed)) {
        inAc = true;
        acDepth = depth;
      } else if (!(inAc && depth > acDepth)) {
        // A same-depth or shallower heading ends the section; a deeper child heading continues it.
        inAc = false;
      }
      continue;
    }
    if (inAc && AC_ITEM.test(trimmed) && acCount < AC_COUNT_CAP) acCount += 1;
  }
  return Object.freeze({
    create: pick("Create:"),
    modify: pick("Modify:"),
    test: pick("Test:"),
    acCount,
  });
}
