import { describe, expect, it } from "vitest";
import {
  advancePlanFence,
  classifyTestCommand,
  deriveExecutionOutcome,
  deriveOutcome,
  extractPlanScope,
  identifyTestRunner,
  summarizeRunnerOutput,
} from "../../../src/core/daily-advisory/classify";

describe("advancePlanFence", () => {
  it("shares fence opening, content, closing, and post-fence transitions", () => {
    const opened = advancePlanFence(null, "```ts");
    expect(opened).toEqual({ fence: "```", isFenceLine: true });

    const content = advancePlanFence(opened.fence, "## Acceptance Criteria");
    expect(content).toEqual({ fence: "```", isFenceLine: true });

    const closed = advancePlanFence(content.fence, "````");
    expect(closed).toEqual({ fence: null, isFenceLine: true });

    expect(advancePlanFence(closed.fence, "## Acceptance Criteria")).toEqual({
      fence: null,
      isFenceLine: false,
    });
  });

  it("does not close a fence on a different marker or non-whitespace suffix", () => {
    const opened = advancePlanFence(null, "~~~");
    expect(advancePlanFence(opened.fence, "```")).toEqual({
      fence: "~~~",
      isFenceLine: true,
    });
    expect(advancePlanFence(opened.fence, "~~~ trailing")).toEqual({
      fence: "~~~",
      isFenceLine: true,
    });
  });
});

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

describe("unittest summary: only genuinely passed tests make GREEN (F-001)", () => {
  const ran = (n: number, tail: string): string =>
    `----------------------------------------------------------------------\nRan ${n} test${n === 1 ? "" : "s"} in 0.001s\n\n${tail}\n`;
  const summarize = (text: string) => summarizeRunnerOutput("UNITTEST", text);

  it.each([
    [ran(3, "OK"), "PASSED"],
    [ran(1, "OK"), "PASSED"],
    [ran(3, "OK (skipped=1)"), "PASSED"],
    [ran(3, "OK (skipped=1, expected failures=1)"), "PASSED"],
    [ran(3, "OK (expected failures=1)"), "PASSED"],
  ])("passed: %#", (text, expected) => {
    expect(summarize(text)).toBe(expected);
  });

  it.each([
    ran(3, "OK (skipped=3)"),
    ran(2, "OK (skipped=1, expected failures=1)"),
    ran(2, "OK (expected failures=2)"),
    ran(0, "NO TESTS RAN"),
    ran(0, "OK"),
  ])("no test actually passed is NO_TESTS: %#", (text) => {
    expect(summarize(text)).toBe("NO_TESTS");
  });

  it.each([
    ran(3, "OK (skipped=4)"),
    ran(2, "OK (skipped=2, expected failures=1)"),
    ran(3, "OK (skipped=x)"),
    ran(3, "OK (mystery=1)"),
    ran(3, "OK (skipped=1, skipped=1)"),
    ran(3, "OK ()"),
    ran(3, "OK (skipped=1"),
    ran(3, "OK\nFAILED (failures=1)"),
    ran(3, "FAILED (failures=1)\nOK"),
    ran(3, "OK (skipped=1) trailing"),
    `${ran(3, "OK")}${ran(3, "FAILED (failures=1)")}`,
    `${ran(3, "OK")}${ran(2, "OK")}`,
    "Ran 3 tests in 0.001s\n",
  ])("contradictory or malformed is UNRECOGNIZED: %#", (text) => {
    expect(summarize(text)).toBe("UNRECOGNIZED");
  });

  it("failures are FAILED, including mixed attributes", () => {
    expect(summarize(ran(3, "FAILED (failures=1)"))).toBe("FAILED");
    expect(summarize(ran(3, "FAILED (failures=1, errors=1, skipped=1)"))).toBe("FAILED");
    expect(summarize(ran(3, "FAILED (errors=1)"))).toBe("FAILED");
    expect(summarize(ran(3, "FAILED (failures=1, mystery=1)"))).toBe("UNRECOGNIZED");
    expect(summarize(ran(3, "FAILED (skipped=1)"))).toBe("UNRECOGNIZED");
    expect(summarize(ran(3, "FAILED (unexpected successes=1)"))).toBe("UNRECOGNIZED");
    expect(summarize(ran(3, "FAILED (failures=0)"))).toBe("UNRECOGNIZED");
  });

  it("collection errors stay COLLECTION_ERROR and never GREEN or RED", () => {
    const text = `ERROR: t (unittest.loader._FailedTest.t)\n${ran(1, "FAILED (errors=1)")}`;
    expect(summarize(text)).toBe("COLLECTION_ERROR");
  });

  it("exit code and summary must agree (outcome level)", () => {
    expect(
      deriveExecutionOutcome("UNITTEST", { status: "completed", exitCode: 0 }, summarize(ran(3, "OK (skipped=3)"))),
    ).toEqual({ outcome: "UNKNOWN", reason: "TEST_NO_TESTS_RAN" });
    expect(
      deriveExecutionOutcome("UNITTEST", { status: "completed", exitCode: 1 }, summarize(ran(3, "OK"))).outcome,
    ).toBe("UNKNOWN");
    expect(
      deriveExecutionOutcome("UNITTEST", { status: "completed", exitCode: 0 }, summarize(ran(3, "FAILED (failures=1)"))).outcome,
    ).toBe("UNKNOWN");
    expect(
      deriveExecutionOutcome("UNITTEST", { status: "completed", exitCode: 1 }, summarize(ran(3, "FAILED (failures=1)"))),
    ).toEqual({ outcome: "RED" });
  });
});

describe("review follow-ups: pytest forms, uniqueness and zero-run failures", () => {
  const pytest = (text: string) => summarizeRunnerOutput("PYTEST", text);

  it("recognizes both the decorated and the quiet pytest result line", () => {
    expect(pytest("==== 1 failed, 2 passed in 0.03s ====")).toBe("FAILED");
    expect(pytest("1 failed, 2 passed in 0.03s")).toBe("FAILED");
    expect(pytest("3 passed in 0.02s")).toBe("PASSED");
    expect(pytest("..F\nFAILED t.py::t - AssertionError\n1 failed, 2 passed in 0.03s (0:00:00)\n")).toBe("FAILED");
    expect(pytest("1 error in 0.02s")).toBe("COLLECTION_ERROR");
    expect(pytest("no tests ran in 0.01s")).toBe("NO_TESTS");
    expect(pytest("1 failed, 1 error in 0.02s")).toBe("UNRECOGNIZED");
  });

  it("any second result line makes pytest output UNRECOGNIZED, in any form", () => {
    expect(pytest("=== 3 passed in 0.1s ===\n=== 1 failed in 0.1s ===")).toBe("UNRECOGNIZED");
    expect(pytest("=== 3 passed in 0.1s ===\n3 passed in 0.1s")).toBe("UNRECOGNIZED");
    expect(pytest("3 passed in 0.1s\n3 passed in 0.1s")).toBe("UNRECOGNIZED");
    expect(pytest("1 failed in 0.1s\n==== 3 passed in 0.1s ====")).toBe("UNRECOGNIZED");
  });

  it("lines that merely look similar do not count as result lines", () => {
    expect(pytest("took 5 s in 0.1s\n3 passed in 0.02s")).toBe("PASSED");
    expect(pytest("hello in 1.0s")).toBe("UNRECOGNIZED");
  });

  it("unittest FAILED without any executed test is not FAILED", () => {
    const text = "ERROR: setUpClass (t.T)\n----------------------------------------------------------------------\nRan 0 tests in 0.000s\n\nFAILED (errors=1)\n";
    expect(summarizeRunnerOutput("UNITTEST", text)).toBe("NO_TESTS");
    expect(
      deriveExecutionOutcome("UNITTEST", { status: "completed", exitCode: 1 }, summarizeRunnerOutput("UNITTEST", text)),
    ).toEqual({ outcome: "UNKNOWN", reason: "TEST_NO_TESTS_RAN" });
    const normal = "FAIL: test_a\n----------------------------------------------------------------------\nRan 2 tests in 0.001s\n\nFAILED (failures=1)\n";
    expect(summarizeRunnerOutput("UNITTEST", normal)).toBe("FAILED");
  });
});
