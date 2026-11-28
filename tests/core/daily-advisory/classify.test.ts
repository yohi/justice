import { describe, expect, it } from "vitest";
import {
  classifyTestCommand,
  deriveOutcome,
  extractPlanScope,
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
