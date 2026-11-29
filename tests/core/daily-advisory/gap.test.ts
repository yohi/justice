import { describe, expect, it } from "vitest";
import { extractPlanScope, extractPlanStructure } from "../../../src/core/daily-advisory/classify";
import { buildGapAnalysis, GAP_PATH_LIMIT, type GapInput } from "../../../src/core/daily-advisory/gap";

const PLAN = [
  "### Task 1",
  "- Create: `src/a.ts`",
  "- Modify: src/b.ts",
  "- Test: tests/a.test.ts",
  "",
  "## Acceptance Criteria",
  "- [x] AC one",
  "- [ ] AC two",
  "",
].join("\n");

const structure = extractPlanStructure(PLAN);

function input(over: Partial<GapInput> = {}): GapInput {
  return {
    planStatus: "SINGLE",
    planPath: "docs/superpowers/plans/p.md",
    structure,
    scope: "WITHIN_SCOPE",
    outsidePaths: [],
    attribution: "ATTRIBUTED",
    touched: ["src/a.ts"],
    testObservation: "NOT_OBSERVED",
    ...over,
  };
}
const get = (entries: ReturnType<typeof buildGapAnalysis>, id: string) => entries.find((e) => e.id === id)!;

describe("extractPlanStructure", () => {
  it("keeps Create/Modify/Test separate and counts AC lines only in AC sections", () => {
    expect(structure).toEqual({
      create: ["src/a.ts"],
      modify: ["src/b.ts"],
      test: ["tests/a.test.ts"],
      acCount: 2,
    });
  });
  it("does not change extractPlanScope", () => {
    expect(extractPlanScope(PLAN)).toEqual(["src/a.ts", "src/b.ts", "tests/a.test.ts"]);
  });
  it("is null for malformed or scope-less plans", () => {
    expect(extractPlanStructure("- Create:")).toBeNull();
    expect(extractPlanStructure("no scope")).toBeNull();
    expect(extractPlanStructure(42)).toBeNull();
  });
  it("keeps counting inside child headings of an acceptance section", () => {
    const plan = "- Create: a.ts\n## Acceptance Criteria\n### Criteria 1\n- [ ] one\n### Criteria 2\n- [ ] two\n## Steps\n- [ ] not an AC";
    expect(extractPlanStructure(plan)?.acCount).toBe(2);
  });
  it("still ends the acceptance section at a same-depth or shallower heading", () => {
    expect(extractPlanStructure("- Create: a.ts\n## Acceptance\n- [ ] a\n## Other\n- [ ] b")?.acCount).toBe(1);
    expect(extractPlanStructure("- Create: a.ts\n### AC\n- [ ] a\n## Other\n- [ ] b")?.acCount).toBe(1);
  });
  it("does not count checkboxes outside an AC section", () => {
    expect(extractPlanStructure("- Create: a.ts\n## Steps\n- [ ] do it")?.acCount).toBe(0);
  });
});

describe("buildGapAnalysis", () => {
  it("always returns five entries", () => {
    expect(buildGapAnalysis(input()).map((e) => e.id)).toEqual(["GAP-01", "GAP-02", "GAP-03", "GAP-04", "GAP-05"]);
  });

  it("GAP-01 scope outside -> OBSERVED_GAP with bounded paths, not an authorization claim", () => {
    const outside = Array.from({ length: 8 }, (_, i) => `x${i}.ts`);
    const e = get(buildGapAnalysis(input({ scope: "OUTSIDE_SCOPE", outsidePaths: outside })), "GAP-01");
    expect(e.classification).toBe("OBSERVED_GAP");
    expect(e.paths).toHaveLength(GAP_PATH_LIMIT);
    expect(e.pathsOmitted).toBe(3);
    expect(e.advisory).toContain("not a proven authorization violation");
  });
  it("GAP-01 within -> OBSERVED_CONSISTENT; unknown -> UNKNOWN or NOT_EVALUATED", () => {
    expect(get(buildGapAnalysis(input()), "GAP-01").classification).toBe("OBSERVED_CONSISTENT");
    expect(get(buildGapAnalysis(input({ scope: "UNKNOWN" })), "GAP-01").classification).toBe("UNKNOWN");
    expect(get(buildGapAnalysis(input({ scope: "UNKNOWN", planStatus: "NONE", structure: null })), "GAP-01").classification).toBe("NOT_EVALUATED");
  });

  it("GAP-02 Create: touched -> consistent; untouched -> EVIDENCE_MISSING (not 'absent')", () => {
    expect(get(buildGapAnalysis(input()), "GAP-02").classification).toBe("OBSERVED_CONSISTENT");
    const e = get(buildGapAnalysis(input({ touched: ["src/b.ts", "tests/a.test.ts"] })), "GAP-02");
    expect(e.classification).toBe("EVIDENCE_MISSING");
    expect(e.paths).toEqual(["src/a.ts"]);
    expect(e.advisory).toMatch(/pre-exist/);
  });
  it("GAP-02 never promotes Modify:/Test: to required deliverables", () => {
    const s = extractPlanStructure("- Modify: src/b.ts\n- Test: tests/a.test.ts");
    const e = get(buildGapAnalysis(input({ structure: s, touched: [] })), "GAP-02");
    expect(e.classification).toBe("NOT_EVALUATED");
    expect(e.reasonCode).toBe("NO_REQUIRED_DELIVERABLE_DECLARED");
  });
  it("GAP-02 without plan / ambiguous / unattributed does not claim missing", () => {
    expect(get(buildGapAnalysis(input({ planStatus: "NONE", structure: null, touched: [] })), "GAP-02").classification).toBe("NOT_EVALUATED");
    expect(get(buildGapAnalysis(input({ planStatus: "AMBIGUOUS", structure: null, touched: [] })), "GAP-02").classification).toBe("UNKNOWN");
    expect(get(buildGapAnalysis(input({ attribution: "UNKNOWN", touched: [] })), "GAP-02").classification).toBe("UNKNOWN");
  });

  it("GAP-03 AC present without test observation -> EVIDENCE_MISSING", () => {
    expect(get(buildGapAnalysis(input()), "GAP-03").classification).toBe("EVIDENCE_MISSING");
  });
  it("GAP-03 AC without a declared Test: requirement is not treated as missing evidence", () => {
    const noTest = extractPlanStructure("- Create: src/a.ts\n## Acceptance Criteria\n- [ ] AC one");
    const e = get(buildGapAnalysis(input({ structure: noTest })), "GAP-03");
    expect(e.classification).toBe("NOT_EVALUATED");
    expect(e.reasonCode).toBe("NO_TEST_REQUIREMENT_DECLARED");
  });
  it("GAP-03 test observation never yields a pass/consistent for ACs", () => {
    const e = get(buildGapAnalysis(input({ testObservation: "OBSERVED" })), "GAP-03");
    expect(e.classification).toBe("NOT_EVALUATED");
    expect(e.reasonCode).toBe("AC_TEST_LINK_NOT_ESTABLISHED");
  });
  it("GAP-03 no AC or no plan -> NOT_EVALUATED", () => {
    expect(get(buildGapAnalysis(input({ structure: extractPlanStructure("- Create: a.ts") })), "GAP-03").reasonCode).toBe("NO_ACCEPTANCE_CRITERIA_IDENTIFIED");
    expect(get(buildGapAnalysis(input({ planStatus: "NONE", structure: null })), "GAP-03").classification).toBe("NOT_EVALUATED");
  });

  it("GAP-04/05 are always NOT_EVALUATED", () => {
    for (const over of [input(), input({ scope: "OUTSIDE_SCOPE", outsidePaths: ["z.ts"] })]) {
      const g = buildGapAnalysis(over);
      expect(get(g, "GAP-04").classification).toBe("NOT_EVALUATED");
      expect(get(g, "GAP-05").classification).toBe("NOT_EVALUATED");
    }
  });

  it("known gap coexists with missing evidence and is not cancelled", () => {
    const g = buildGapAnalysis(input({ scope: "OUTSIDE_SCOPE", outsidePaths: ["z.ts"], touched: ["z.ts"] }));
    expect(get(g, "GAP-01").classification).toBe("OBSERVED_GAP");
    expect(get(g, "GAP-02").classification).toBe("EVIDENCE_MISSING");
    expect(get(g, "GAP-03").classification).toBe("EVIDENCE_MISSING");
  });

  it("does not create gaps from absent plan/RED/review (everything NOT_EVALUATED)", () => {
    const g = buildGapAnalysis(input({ planStatus: "NONE", structure: null, scope: "UNKNOWN", touched: [], attribution: "UNKNOWN" }));
    expect(g.some((e) => e.classification === "OBSERVED_GAP" || e.classification === "EVIDENCE_MISSING")).toBe(false);
  });
});
