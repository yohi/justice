import { describe, expect, it } from "vitest";
import { extractPlanTasks, safeLabel } from "../../../src/core/daily-advisory/plan-tasks";

const plan = (...lines: string[]): string => lines.join("\n");

describe("extractPlanTasks", () => {
  it("parses a standard plan into per-task scope, deduped paths and DECLARED steps", () => {
    const result = extractPlanTasks(
      plan(
        "### Task 1: A",
        "**Files:**",
        "- Create: `src/a.ts`",
        "- Test: tests/a.test.ts",
        "- [x] **Step 1**",
        "- [ ] **Step 2**",
        "### Task 2: B",
        "- Modify: src/b.ts",
      ),
    );
    expect(result?.tasks.length).toBe(2);
    expect(result?.tasks[0]).toMatchObject({
      number: 1,
      title: "A",
      scope: "DECLARED",
      create: ["src/a.ts"],
      modify: [],
      test: ["tests/a.test.ts"],
      declared: ["src/a.ts", "tests/a.test.ts"],
      stepsTotal: 2,
      stepsChecked: 1,
    });
    expect(result?.tasks[1]?.modify).toEqual(["src/b.ts"]);
  });

  it("counts a path declared under two prefixes in one task once in declared", () => {
    const result = extractPlanTasks(plan("### Task 1: A", "- Create: `src/x.ts`", "- Test: src/x.ts"));
    expect(result?.tasks[0]?.declared).toEqual(["src/x.ts"]);
    expect(result?.tasks[0]?.create).toEqual(["src/x.ts"]);
    expect(result?.tasks[0]?.test).toEqual(["src/x.ts"]);
  });

  it("marks only the malformed task UNKNOWN and keeps other tasks", () => {
    const result = extractPlanTasks(
      plan("### Task 1: A", "- Create:", "- Test: tests/a.test.ts", "### Task 2: B", "- Create: src/b.ts"),
    );
    expect(result?.tasks[0]).toMatchObject({ scope: "UNKNOWN", declared: [], create: [], modify: [], test: [] });
    expect(result?.tasks[1]).toMatchObject({ scope: "DECLARED", declared: ["src/b.ts"] });
  });

  it("scope NONE when a task has no scope lines", () => {
    const result = extractPlanTasks(plan("### Task 1: A", "- [ ] **Step 1**"));
    expect(result?.tasks[0]).toMatchObject({ scope: "NONE", declared: [], stepsTotal: 1 });
  });

  it("ignores headings, scope lines, checkboxes and ACs inside code fences", () => {
    for (const fence of ["```", "~~~"]) {
      const result = extractPlanTasks(
        plan(
          "### Task 1: A",
          "- Create: src/a.ts",
          fence,
          "### Task 9: fake",
          "- Create: src/fake.ts",
          "- [ ] fake step",
          "## Acceptance Criteria",
          "- AC-1 fake",
          fence,
          "- [ ] real step",
        ),
      );
      expect(result?.tasks.length).toBe(1);
      expect(result?.tasks[0]).toMatchObject({ declared: ["src/a.ts"], stepsTotal: 1 });
      expect(result?.acs).toEqual([]);
    }
  });

  it("does not treat inline backtick runs as code fences", () => {
    const result = extractPlanTasks(
      plan(
        "### Task 1: A",
        "- Test: tests/a.test.ts",
        "```example```",
        "#### Acceptance Criteria",
        "- AC-1: Users can log in",
      ),
    );
    expect(result?.acs.map((ac) => ac.id)).toEqual(["AC-1"]);
  });

  it("ends a task section at a same-or-shallower heading", () => {
    const result = extractPlanTasks(
      plan("### Task 1: A", "- [ ] one", "#### Sub", "- [ ] two", "## Self-Review", "- [ ] outside"),
    );
    expect(result?.tasks[0]?.stepsTotal).toBe(2);
  });

  it("does not treat a Task heading containing Acceptance/受入 as an AC section", () => {
    const result = extractPlanTasks(
      plan("### Task 3: Acceptance verification", "- [ ] **Step 1**", "### Task 4: 受入確認", "- [ ] **Step 1**"),
    );
    expect(result?.tasks[0]?.stepsTotal).toBe(1);
    expect(result?.tasks[1]?.stepsTotal).toBe(1);
    expect(result?.acs).toEqual([]);
  });

  it("extracts AC ids with owning task from an acceptance section nested in a task", () => {
    const result = extractPlanTasks(
      plan("### Task 1: A", "- Test: tests/a.test.ts", "#### Acceptance", "- AC-1 foo", "- [ ] AC-02: bar", "- [ ] step-like"),
    );
    expect(result?.acs.map((a) => [a.id, a.taskIndex])).toEqual([
      ["AC-1", 0],
      ["AC-2", 0],
    ]);
    expect(result?.tasks[0]?.stepsTotal).toBe(0);
  });

  it("does not extract a checkbox AC without a list marker", () => {
    const result = extractPlanTasks(
      plan("## Acceptance Criteria", "[ ] AC-1: bare checkbox", "- [ ] AC-2: checkbox list item"),
    );
    expect(result?.acs.map((ac) => ac.id)).toEqual(["AC-2"]);
  });

  it("taskIndex=null for an acceptance section outside any task", () => {
    const result = extractPlanTasks(plan("### Task 1: A", "## Acceptance Criteria", "- AC-1 foo"));
    expect(result?.acs).toMatchObject([{ id: "AC-1", taskIndex: null, duplicate: false }]);
  });

  it("flags every instance of a repeated AC id as duplicate (AC-01 and AC-1 collide)", () => {
    const result = extractPlanTasks(plan("## Acceptance", "- AC-01 a", "- AC-1 b", "- AC-2 c"));
    expect(result?.acs.map((a) => a.duplicate)).toEqual([true, true, false]);
  });

  it("links an AC to a test only when the AC line names a declared Test path of its task", () => {
    const result = extractPlanTasks(
      plan(
        "### Task 1: A",
        "- Test: tests/a.test.ts",
        "#### Acceptance",
        "- AC-1 verified by `tests/a.test.ts`",
        "- AC-2 verified by `tests/other.test.ts`",
        "- AC-3 no link",
        "  continuation `tests/a.test.ts`",
        "### Task 2: B",
        "- Test: tests/b.test.ts",
        "#### Acceptance",
        "- AC-4 uses `tests/a.test.ts`",
      ),
    );
    expect(result?.acs.map((a) => [a.id, a.linkedTests])).toEqual([
      ["AC-1", ["tests/a.test.ts"]],
      ["AC-2", []],
      ["AC-3", []],
      ["AC-4", []],
    ]);
  });

  it("ends a preceding acceptance section at a Task heading so the task's steps are still counted", () => {
    const result = extractPlanTasks(
      plan("## Acceptance Criteria", "- AC-1: first", "### Task 1: A", "- Create: `src/a.ts`", "- [ ] **Step 1**", "- [x] **Step 2**"),
    );
    expect(result?.tasks[0]).toMatchObject({ stepsTotal: 2, stepsChecked: 1 });
    expect(result?.acs.map((ac) => ac.id)).toEqual(["AC-1"]);
  });

  it("returns an empty task list for a plan without task headings", () => {
    expect(extractPlanTasks(plan("# Title", "- [ ] item"))).toEqual({ tasks: [], acs: [] });
  });

  it("returns null for non-string input", () => {
    expect(extractPlanTasks(undefined)).toBeNull();
    expect(extractPlanTasks(42)).toBeNull();
  });
});

describe("safeLabel", () => {
  it("strips control characters, backticks and quotes, collapses whitespace and truncates with '...'", () => {
    const cleaned = safeLabel("a\u0000`b`\n  c\"d'", 40);
    // eslint-disable-next-line no-control-regex
    expect(cleaned).not.toMatch(/[\u0000-\u001f`"']/u);
    expect(cleaned).not.toMatch(/\s{2,}/u);
    const long = safeLabel("x".repeat(60), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("...")).toBe(true);
  });
});
