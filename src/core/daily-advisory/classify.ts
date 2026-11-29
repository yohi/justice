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

function summarizeUnittest(text: string): RunnerSummary {
  if (NO_MODULE_REGEX.test(text)) return "RUNNER_MISSING";
  const ran = /^Ran (\d+) tests? in [\d.]+s\s*$/mu.exec(text);
  if (ran === null) return "UNRECOGNIZED";
  if (text.includes("unittest.loader._FailedTest")) return "COLLECTION_ERROR";
  if (Number(ran[1]) === 0) return "NO_TESTS";
  if (/^OK(?: \([^)]*\))?\s*$/mu.test(text)) return "PASSED";
  if (/^FAILED \((?:failures|errors)=\d+(?:, [a-z ]+=\d+)*\)\s*$/mu.test(text)) return "FAILED";
  return "UNRECOGNIZED";
}

function summarizePytest(text: string): RunnerSummary {
  if (NO_MODULE_REGEX.test(text)) return "RUNNER_MISSING";
  const line = /^=+ (.+) in [\d.]+s(?: \([^)]*\))? =+\s*$/mu.exec(text);
  if (line === null) return "UNRECOGNIZED";
  const parts = (line[1] ?? "").split(", ");
  const counts = new Map<string, number>();
  for (const part of parts) {
    const m = /^(\d+) (passed|failed|error|errors|skipped|warnings?|deselected|xfailed|xpassed)$/u.exec(part);
    if (m === null) return /^no tests ran$/u.test(line[1] ?? "") ? "NO_TESTS" : "UNRECOGNIZED";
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

export function extractPlanScope(planText: unknown): readonly string[] | null {
  if (typeof planText !== "string") return null;

  const paths: string[] = [];
  for (const line of planText.split(/\r?\n/u)) {
    const scopeLine = stripBullet(line);
    const prefix = SCOPE_LINE_PREFIXES.find((candidate) => scopeLine.startsWith(candidate));
    if (prefix === undefined) continue;
    const declaration = scopeLine.slice(prefix.length).trim();
    if (declaration === "") return null;
    const raw = candidatePath(declaration);
    if (raw === null || !SAFE_PATH_REGEX.test(raw)) return null;
    const safe = normalizeSafeRelativePath(raw);
    if (safe === null || !SAFE_PATH_REGEX.test(safe)) return null;
    if (!paths.includes(safe)) paths.push(safe);
  }
  return paths.length > 0 ? paths : null;
}
