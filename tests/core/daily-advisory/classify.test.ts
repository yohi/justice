import { describe, expect, it } from "vitest";
import {
  classifyTestCommand,
  deriveExecutionOutcome,
  deriveOutcome,
  extractPlanScope,
  identifyTestRunner,
  summarizeRunnerOutput,
} from "../../../src/core/daily-advisory/classify";

describe("classifyTestCommand", () => {
  it.each([
    "bun test",
    "vitest",
    "pytest",
    "cargo test",
    "go test",
    "  bun test tests/core/x.test.ts  ",
    "go test ./...",
  ])("accepts %s", (cmd) => {
    expect(classifyTestCommand(cmd)).toBe(true);
  });

  it.each([
    "bun run test",
    "npm test",
    "npm run test",
    "echo bun run test",
    "bun run test && rm -rf x",
    "bun run test | tee out",
    "bun run test; ls",
    "bun run test $(whoami)",
    "bun run testing",
    "cat vitest",
    "bun run test --help",
    "vitest --version",
    "vitest list",
    "go test -list",
    "go test -list=Test",
    "pytest --collect-only",
    "",
  ])("rejects %s", (cmd) => {
    expect(classifyTestCommand(cmd)).toBe(false);
  });

  it.each([42, null, undefined, {}])("rejects non-string %s", (v) => {
    expect(classifyTestCommand(v)).toBe(false);
  });
});

describe("deriveOutcome", () => {
  it("maps exit codes", () => {
    expect(deriveOutcome(true, "COMPLETED", 0)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "COMPLETED", 2)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "ERROR", 1)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "COMPLETED", 0, true)).toBe("GREEN");
    expect(deriveOutcome(true, "COMPLETED", 2, true)).toBe("RED");
  });
  it("is UNKNOWN for non-test commands or non-integer exit codes", () => {
    expect(deriveOutcome(false, "COMPLETED", 0, true)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "COMPLETED", null, true)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "INVALID", Number.NaN, true)).toBe("UNKNOWN");
    expect(deriveOutcome(true, "COMPLETED", 0.5, true)).toBe("UNKNOWN");
  });
});

describe("extractPlanScope", () => {
  it("extracts paths from Files block", () => {
    const plan = [
      "### Task 2",
      "**Files:**",
      "- Create: `src/core/a.ts`",
      "- Modify: `src/core/b.ts:10-20`",
      "- Test: `tests/core/a.test.ts:5`",
    ].join("\n");
    expect(extractPlanScope(plan)).toEqual([
      "src/core/a.ts",
      "src/core/b.ts",
      "tests/core/a.test.ts",
    ]);
  });
  it("returns null for unsafe paths", () => {
    expect(extractPlanScope("- Create: `../x`")).toBeNull();
    expect(extractPlanScope("- Create: `/etc/x`\n- Modify: `a.ts`")).toBeNull();
  });
  it("rejects empty scope declarations, including alongside valid declarations", () => {
    for (const declaration of ["Create:", "Modify:", "Test:"]) {
      expect(extractPlanScope(declaration)).toBeNull();
      expect(extractPlanScope(`Modify: src/a.ts\n${declaration}`)).toBeNull();
    }
  });
  it("strips :line suffix inside or after backticks", () => {
    expect(extractPlanScope("- Modify: `src/b.ts`:10")).toEqual(["src/b.ts"]);
    expect(extractPlanScope("- Modify: `src/b.ts:10`")).toEqual(["src/b.ts"]);
    expect(extractPlanScope("- Modify: `src/b.ts`:10-20")).toEqual(["src/b.ts"]);
  });
  it("returns null for prose or trailing text", () => {
    expect(extractPlanScope("- Create: `a.ts` (new file)")).toBeNull();
    expect(extractPlanScope("- Test: run the suite")).toBeNull();
    expect(extractPlanScope("- Create: `unterminated")).toBeNull();
  });
  it("dedupes preserving first-seen order", () => {
    expect(extractPlanScope("- Modify: a.ts\n- Create: b.ts\n- Test: a.ts")).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });
  it("rejects backslash and traversal, normalizes ./", () => {
    expect(extractPlanScope("- Create: `a\\b`")).toBeNull();
    expect(extractPlanScope("- Create: `a/../b`")).toBeNull();
    expect(extractPlanScope("- Create: `./a.ts`")).toEqual(["a.ts"]);
  });
  it("returns null when empty or non-string", () => {
    expect(extractPlanScope("nothing here")).toBeNull();
    expect(extractPlanScope("")).toBeNull();
    expect(extractPlanScope(5)).toBeNull();
  });
  it("rejects malformed declarations without excessive backtracking", () => {
    const malformed = `Modify:${" ".repeat(8_000)}x\u2028tail`;
    const startedAt = performance.now();
    expect(extractPlanScope(malformed)).toBeNull();
    expect(performance.now() - startedAt).toBeLessThan(50);
  });
});

describe("Python runner recognition", () => {
  it.each([
    ["python -m unittest", "UNITTEST"],
    ["python3 -m unittest", "UNITTEST"],
    ["python3 -m unittest -v test_example", "UNITTEST"],
    ["python3 -m unittest discover", "UNITTEST"],
    ["python3 -m unittest discover -v -s tests", "UNITTEST"],
    ["python -m pytest", "PYTEST"],
    ["python3 -m pytest -q tests/test_x.py", "PYTEST"],
    ["pytest -x", "PYTEST"],
    ["go test ./...", "GO"],
    ["cargo test", "CARGO"],
    ["bun test", "BUN"],
    ["vitest run", "VITEST"],
  ])("identifies %s as %s", (cmd, runner) => {
    expect(identifyTestRunner(cmd)).toBe(runner);
    expect(classifyTestCommand(cmd)).toBe(true);
  });

  it.each([
    "echo python3 -m unittest",
    "python3 -m unittestx",
    "python3 unittest",
    "python3 -m unittest && rm x",
    "python3 -m unittest | tee out",
    "python3 -m unittest > out",
    "python3 -m unittest $(whoami)",
    "python3 -m unittest -h",
    "python3 -m unittest --help",
    "python3 -m pytest --collect-only",
    "python3 -m pytest --co",
    "python3 -m pytest --version",
    "python3 -m pytest --fixtures",
    "python3 -m unittest discover -h",
    "python3 -m http.server",
    "python3 script.py",
    "python3 -c print(1)",
    "FOO=1 python3 -m unittest",
    "sudo python3 -m unittest",
    "python3.11 -m unittest",
    "pytest --dry-run",
    "npm test",
    "bun run test",
  ])("rejects %s", (cmd) => {
    expect(identifyTestRunner(cmd)).toBeNull();
    expect(classifyTestCommand(cmd)).toBe(false);
  });
});

describe("summarizeRunnerOutput", () => {
  const ok = "test_a (t.T.test_a) ... ok\n\n----\nRan 2 tests in 0.001s\n\nOK\n";
  const failed = "FAIL: test_a\n\n----\nRan 2 tests in 0.001s\n\nFAILED (failures=1)\n";
  const importFail =
    "ERROR: t (unittest.loader._FailedTest.t)\nImportError\n----\nRan 1 test in 0.000s\n\nFAILED (errors=1)\n";
  it("unittest", () => {
    expect(summarizeRunnerOutput("UNITTEST", ok)).toBe("PASSED");
    expect(summarizeRunnerOutput("UNITTEST", failed)).toBe("FAILED");
    expect(summarizeRunnerOutput("UNITTEST", "Ran 1 test in 0.1s\n\nFAILED (errors=1)\n")).toBe("FAILED");
    expect(summarizeRunnerOutput("UNITTEST", importFail)).toBe("COLLECTION_ERROR");
    expect(summarizeRunnerOutput("UNITTEST", "Ran 0 tests in 0.000s\n\nNO TESTS RAN\n")).toBe("NO_TESTS");
    expect(summarizeRunnerOutput("UNITTEST", "Ran 0 tests in 0.000s\n\nOK\n")).toBe("NO_TESTS");
    expect(summarizeRunnerOutput("UNITTEST", "/usr/bin/python3: No module named unittest")).toBe("RUNNER_MISSING");
    expect(summarizeRunnerOutput("UNITTEST", "whatever")).toBe("UNRECOGNIZED");
  });
  it("pytest", () => {
    expect(summarizeRunnerOutput("PYTEST", "==== 3 passed in 0.02s ====")).toBe("PASSED");
    expect(summarizeRunnerOutput("PYTEST", "==== 1 failed, 2 passed in 0.02s ====")).toBe("FAILED");
    expect(summarizeRunnerOutput("PYTEST", "==== 1 error in 0.02s ====")).toBe("COLLECTION_ERROR");
    expect(summarizeRunnerOutput("PYTEST", "==== 1 failed, 1 error in 0.02s ====")).toBe("UNRECOGNIZED");
    expect(summarizeRunnerOutput("PYTEST", "============ no tests ran in 0.01s ============")).toBe("NO_TESTS");
    expect(summarizeRunnerOutput("PYTEST", "/usr/bin/python3: No module named pytest")).toBe("RUNNER_MISSING");
  });
  it("other runners and non-strings are UNRECOGNIZED", () => {
    expect(summarizeRunnerOutput("GO", "ok pkg 0.1s")).toBe("UNRECOGNIZED");
    expect(summarizeRunnerOutput("UNITTEST", 42)).toBe("UNRECOGNIZED");
  });
});

describe("deriveExecutionOutcome", () => {
  const done = (exitCode: number | null, extra = {}) => ({
    status: "completed" as const,
    exitCode,
    ...extra,
  });
  it("GREEN needs exit 0 plus a passing runner summary", () => {
    expect(deriveExecutionOutcome("UNITTEST", done(0), "PASSED")).toEqual({ outcome: "GREEN" });
    expect(deriveExecutionOutcome("UNITTEST", done(0), "UNRECOGNIZED")).toEqual({
      outcome: "UNKNOWN",
      reason: "TEST_RESULT_UNRECOGNIZED",
    });
    expect(deriveExecutionOutcome("UNITTEST", done(0), "NO_TESTS")).toEqual({
      outcome: "UNKNOWN",
      reason: "TEST_NO_TESTS_RAN",
    });
  });
  it("RED needs a failing exit plus a failed runner summary", () => {
    expect(deriveExecutionOutcome("UNITTEST", done(1), "FAILED")).toEqual({ outcome: "RED" });
    expect(deriveExecutionOutcome("PYTEST", done(1), "FAILED")).toEqual({ outcome: "RED" });
    expect(deriveExecutionOutcome("UNITTEST", done(1), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
    expect(deriveExecutionOutcome("UNITTEST", done(0), "FAILED").outcome).toBe("UNKNOWN");
    expect(deriveExecutionOutcome("UNITTEST", done(1), "PASSED").outcome).toBe("UNKNOWN");
  });
  it("collection errors never become RED", () => {
    expect(deriveExecutionOutcome("UNITTEST", done(1), "COLLECTION_ERROR")).toEqual({
      outcome: "UNKNOWN",
      reason: "TEST_COLLECTION_ERROR",
    });
  });
  it("EXECUTION_ERROR for shell exec failures, a missing runner and tool errors", () => {
    expect(deriveExecutionOutcome("UNITTEST", done(127), "UNRECOGNIZED")).toEqual({
      outcome: "EXECUTION_ERROR",
      reason: "TEST_EXECUTION_ERROR",
    });
    expect(deriveExecutionOutcome("PYTEST", done(126), "UNRECOGNIZED").outcome).toBe("EXECUTION_ERROR");
    expect(deriveExecutionOutcome("PYTEST", done(1), "RUNNER_MISSING").outcome).toBe("EXECUTION_ERROR");
    expect(
      deriveExecutionOutcome("GO", { status: "error", exitCode: null }, "UNRECOGNIZED").outcome,
    ).toBe("EXECUTION_ERROR");
  });
  it("cancel, timeout/background, signal and missing exit stay UNKNOWN with a reason", () => {
    expect(
      deriveExecutionOutcome("GO", { status: "error", exitCode: null, interrupted: true }, "UNRECOGNIZED"),
    ).toEqual({ outcome: "UNKNOWN", reason: "TEST_CANCELLED" });
    expect(deriveExecutionOutcome("GO", done(null, { running: true }), "UNRECOGNIZED")).toEqual({
      outcome: "UNKNOWN",
      reason: "TEST_NOT_FINISHED",
    });
    expect(deriveExecutionOutcome("GO", done(0, { timedOut: true }), "UNRECOGNIZED")).toEqual({
      outcome: "UNKNOWN",
      reason: "TEST_NOT_FINISHED",
    });
    expect(deriveExecutionOutcome("GO", done(null, { signal: true }), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
    expect(deriveExecutionOutcome("GO", done(null), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
    expect(deriveExecutionOutcome("GO", done(0.5), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
  });
  it("runners without a summary parser never reach RED/GREEN from an exit code alone", () => {
    for (const r of ["GO", "CARGO", "BUN", "VITEST"] as const) {
      expect(deriveExecutionOutcome(r, done(0), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
      expect(deriveExecutionOutcome(r, done(1), "UNRECOGNIZED").outcome).toBe("UNKNOWN");
    }
  });
});

describe("extractPlanScope (Superpowers writing-plans format)", () => {
  const plan = [
    "### Task 1: Fibonacci",
    "",
    "**Files:**",
    "- Create: `fibonacci.py`",
    "- Modify: `src/main.py:123-145`",
    "- Test: `tests/test_fibonacci.py`",
    "",
    "- [ ] **Step 1: Write the failing test**",
  ].join("\n");

  it("reads the canonical Create/Modify/Test declarations", () => {
    expect(extractPlanScope(plan)).toEqual(["fibonacci.py", "src/main.py", "tests/test_fibonacci.py"]);
  });

  it("keeps the strict policy: any trailing annotation makes the whole plan ambiguous (UNKNOWN)", () => {
    expect(extractPlanScope("- Modify: `src/a.ts` (setup only)")).toBeNull();
    expect(extractPlanScope("- Test: `tests/a.test.ts`（拡張）")).toBeNull();
  });

  it.each([
    "- Create: `src/a.ts` and also `src/b.ts`",
    "- Create: `src/a.ts`, `src/b.ts`",
    "- Create: `../outside.ts`",
    "- Create: `/etc/passwd`",
    "- Create: `src/*.ts`",
    "- Create: `src/a.ts` extra prose",
    "- Create:",
  ])("returns null for ambiguous or unsafe declaration %s", (line) => {
    expect(extractPlanScope(`- Test: \`t.ts\`\n${line}`)).toBeNull();
  });

  it("returns null when there is no declaration", () => {
    expect(extractPlanScope("# just prose")).toBeNull();
  });
});
