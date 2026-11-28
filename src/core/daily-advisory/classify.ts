import { normalizeSafeRelativePath } from "../trigger-detector";

export type TestOutcome = "RED" | "GREEN" | "UNKNOWN";

/**
 * Conservative allowlist: the command must START with a known test runner and
 * contain only plain argument characters (no shell chaining, piping,
 * substitution, redirection, or quoting).
 */
const TEST_COMMAND_PREFIXES: ReadonlyArray<string> = [
  "bun test",
  "vitest",
  "pytest",
  "cargo test",
  "go test",
];
const SAFE_ARGS_REGEX = /^[\w./:@=, -]*$/u;
const NON_EXECUTING_TEST_ARGS =
  /(?:^|\s)(?:--help|-h|--version|-V|--list|--list-tests|-list(?:=[^\s]*)?|list|--collect-only|--dry-run)(?:\s|$)/iu;

// Note: runner flags/arguments are not vetted beyond a safe character set.
export function classifyTestCommand(commandText: unknown): boolean {
  if (typeof commandText !== "string") return false;
  const text = commandText.trim();
  if (NON_EXECUTING_TEST_ARGS.test(text)) return false;
  return TEST_COMMAND_PREFIXES.some((prefix) => {
    if (!text.startsWith(prefix)) return false;
    const rest = text.slice(prefix.length);
    return rest === "" || (/^\s/u.test(rest) && SAFE_ARGS_REGEX.test(rest));
  });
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
