import { describe, expect, it } from "vitest";
import { extractPlanScope, extractPlanStructure } from "../../../src/core/daily-advisory/classify";
import {
  buildGapAnalysis,
  GAP_AC_LIMIT,
  GAP_DETAIL_LINE_MAX,
  GAP_PATH_LIMIT,
  GAP_TASK_LIMIT,
  EMPTY_REVIEW_EVIDENCE,
  type GapInput,
  type ReviewEvidence,
  type ReviewObservation,
} from "../../../src/core/daily-advisory/gap";
import { extractPlanTasks } from "../../../src/core/daily-advisory/plan-tasks";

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
  it("ignores headings inside fenced code when reporting GAP-03 ACs", () => {
    const plan = [
      "### Task 1: A",
      "- Test: tests/a.test.ts",
      "```example```",
      "#### Acceptance Criteria",
      "```",
      "## Notes",
      "```",
      "- AC-1: Users can log in",
    ].join("\n");
    const structure = extractPlanStructure(plan);
    expect(structure?.acCount).toBe(1);

    const e = get(
      buildGapAnalysis(input({ structure, tasks: extractPlanTasks(plan) })),
      "GAP-03",
    );
    expect(e.reasonCode).toBe("NO_TEST_COMMAND_OBSERVED");
    expect(e.details).toEqual(["AC-1 (Task 1): link=NONE candidates=tests/a.test.ts"]);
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

const WORDING = /complete|done|finished|not started|unstarted/i;
const tasksOf = (...lines: string[]) => extractPlanTasks(lines.join("\n"));

describe("GAP-04 task details", () => {
  const plan = [
    "### Task 1: A",
    "- Create: `src/a.ts`",
    "- Test: tests/a.test.ts",
    "- [x] **Step 1**",
    "- [ ] **Step 2**",
    "### Task 2: B",
    "- Modify: src/b.ts",
  ];

  it("emits one detail line per task with declared/shared/changed/steps(DECLARED)", () => {
    const g = get(buildGapAnalysis(input({ tasks: tasksOf(...plan), touched: ["src/a.ts"] })), "GAP-04");
    expect(g.details).toEqual([
      'Task 1 "A": declared=2 (shared=0) changed=1/2 steps(DECLARED)=1/2',
      'Task 2 "B": declared=1 (shared=0) changed=0/1 steps(DECLARED)=0/0',
    ]);
    expect(g.classification).toBe("NOT_EVALUATED");
    expect(g.reasonCode).toBe("TASK_BOUNDARY_UNKNOWN");
  });

  it("excludes shared paths from changed and counts them in shared", () => {
    const tasks = tasksOf("### Task 1: A", "- Modify: src/s.ts", "- Create: src/a.ts", "### Task 2: B", "- Modify: src/s.ts");
    const g = get(buildGapAnalysis(input({ tasks, touched: ["src/s.ts", "src/a.ts"] })), "GAP-04");
    expect(g.details).toEqual([
      'Task 1 "A": declared=2 (shared=1) changed=1/1 steps(DECLARED)=0/0',
      'Task 2 "B": declared=1 (shared=1) changed=0/0 steps(DECLARED)=0/0',
    ]);
  });

  it("prints changed=UNKNOWN only when attribution is UNKNOWN", () => {
    const unknown = get(
      buildGapAnalysis(input({ tasks: tasksOf(...plan), attribution: "UNKNOWN", touched: ["src/a.ts"] })),
      "GAP-04",
    );
    expect(unknown.details?.[0]).toBe('Task 1 "A": declared=2 (shared=0) changed=UNKNOWN steps(DECLARED)=1/2');

    const unchanged = get(buildGapAnalysis(input({ tasks: tasksOf(...plan), touched: [] })), "GAP-04");
    expect(unchanged.details?.[0]).toBe('Task 1 "A": declared=2 (shared=0) changed=0/2 steps(DECLARED)=1/2');
  });

  it("prints declared=UNKNOWN / declared=none for UNKNOWN / NONE scope tasks", () => {
    const tasks = tasksOf("### Task 1: A", "- Create:", "### Task 2: B", "- [ ] s");
    const g = get(buildGapAnalysis(input({ tasks })), "GAP-04");
    expect(g.details).toEqual([
      'Task 1 "A": declared=UNKNOWN steps(DECLARED)=0/0',
      'Task 2 "B": declared=none steps(DECLARED)=0/1',
    ]);
  });

  it("caps at 8 tasks and appends (+N more tasks)", () => {
    const lines = Array.from({ length: 10 }, (_, i) => [`### Task ${i + 1}: T`, `- Create: src/f${i}.ts`]).flat();
    const g = get(buildGapAnalysis(input({ tasks: tasksOf(...lines) })), "GAP-04");
    expect(GAP_TASK_LIMIT).toBe(8);
    expect(g.details?.length).toBe(9);
    expect(g.details?.[8]).toBe("(+2 more tasks)");
  });

  it("never uses completion or not-started wording in details or the added advisory", () => {
    const g = get(buildGapAnalysis(input({ tasks: tasksOf(...plan), touched: [] })), "GAP-04");
    expect((g.details ?? []).join("\n")).not.toMatch(WORDING);
    expect(g.advisory).toMatch(/not observed|declared/i);
    expect(g.advisory).not.toMatch(/complete|done|finished|not started/i);
  });

  it("leaves GAP-04 byte-identical when tasks is null, empty, or planStatus is not SINGLE", () => {
    const base = get(buildGapAnalysis(input()), "GAP-04");
    expect("details" in base).toBe(false);
    for (const tasks of [null, tasksOf("# no tasks")]) {
      expect(get(buildGapAnalysis(input({ tasks })), "GAP-04")).toEqual(base);
    }
    const ambiguous = get(buildGapAnalysis(input({ tasks: tasksOf(...plan), planStatus: "AMBIGUOUS" })), "GAP-04");
    expect("details" in ambiguous).toBe(false);
    expect(ambiguous.advisory).toBe(base.advisory);
  });
});

describe("GAP-03 AC declarations", () => {
  const withAc = (...lines: string[]) =>
    tasksOf(
      "### Task 1: A",
      "- Test: tests/a.test.ts",
      "#### Acceptance",
      ...lines,
      "### Task 2: B",
      "- Test: tests/b.test.ts",
    );
  it("does not show AC details for a bare ID that the structure parser does not count", () => {
    const plan = [
      "### Task 1: A",
      "- Test: tests/a.test.ts",
      "#### Acceptance Criteria",
      "AC-1 Users can log in",
    ].join("\n");
    const tasks = tasksOf(...plan.split("\n"));
    const structure = extractPlanStructure(plan);
    const entry = get(
      buildGapAnalysis(input({ tasks, structure, testObservation: "OBSERVED" })),
      "GAP-03",
    );

    expect(structure?.acCount).toBe(0);
    expect(entry.reasonCode).toBe("NO_ACCEPTANCE_CRITERIA_IDENTIFIED");
    expect(entry.details).toBeUndefined();
  });

  const acStructure = (tasks: ReturnType<typeof tasksOf>) =>
    extractPlanStructure(
      ["- Create: src/a.ts", "- Test: tests/a.test.ts", "## Acceptance", ...(tasks?.acs ?? []).map((a) => `- ${a.id} x`)].join("\n"),
    );

  it("leaves GAP-03 identical for a plan without AC ids", () => {
    const tasks = tasksOf(...["### Task 1: A", "- Test: tests/a.test.ts"]);
    expect(get(buildGapAnalysis(input({ tasks, testObservation: "OBSERVED" })), "GAP-03")).toEqual(
      get(buildGapAnalysis(input({ testObservation: "OBSERVED" })), "GAP-03"),
    );
  });

  it("reports AC_TEST_LINK_UNKNOWN with candidates when no AC line names a test", () => {
    const tasks = withAc("- AC-1 plain");
    const g = get(buildGapAnalysis(input({ tasks, structure: acStructure(tasks), testObservation: "OBSERVED" })), "GAP-03");
    expect(g.reasonCode).toBe("AC_TEST_LINK_UNKNOWN");
    expect(g.details).toEqual(["AC-1 (Task 1): link=NONE candidates=tests/a.test.ts"]);
  });

  it("reports AC_ID_AMBIGUOUS for duplicate ids or unknown owner (takes precedence)", () => {
    const dup = withAc("- AC-1 a", "- AC-1 b");
    const g1 = get(buildGapAnalysis(input({ tasks: dup, structure: acStructure(dup), testObservation: "OBSERVED" })), "GAP-03");
    expect(g1.reasonCode).toBe("AC_ID_AMBIGUOUS");
    expect(g1.details?.[0]).toBe("AC-1 (Task 1): ambiguous=DUPLICATE_ID");
    const orphan = tasksOf("## Acceptance", "- AC-1 a", "### Task 1: A", "- Test: tests/a.test.ts");
    const g2 = get(buildGapAnalysis(input({ tasks: orphan, structure: acStructure(orphan), testObservation: "OBSERVED" })), "GAP-03");
    expect(g2.reasonCode).toBe("AC_ID_AMBIGUOUS");
    expect(g2.details).toEqual(["AC-1 (Task unknown): ambiguous=TASK_UNKNOWN"]);
  });

  it("keeps AC_TEST_LINK_NOT_ESTABLISHED when every AC has a declared link", () => {
    const tasks = withAc("- AC-1 see `tests/a.test.ts`");
    const g = get(buildGapAnalysis(input({ tasks, structure: acStructure(tasks), testObservation: "OBSERVED" })), "GAP-03");
    expect(g.reasonCode).toBe("AC_TEST_LINK_NOT_ESTABLISHED");
    expect(g.classification).toBe("NOT_EVALUATED");
  });

  it("shows declared link with testFileChanged=YES/NO/UNKNOWN", () => {
    const tasks = withAc("- AC-1 see `tests/a.test.ts`");
    const run = (over: Partial<GapInput>) =>
      get(buildGapAnalysis(input({ tasks, structure: acStructure(tasks), testObservation: "OBSERVED", ...over })), "GAP-03").details?.[0];
    expect(run({ touched: ["tests/a.test.ts"] })).toBe("AC-1 (Task 1): link=DECLARED tests/a.test.ts testFileChanged=YES");
    expect(run({ touched: ["src/a.ts"] })).toBe("AC-1 (Task 1): link=DECLARED tests/a.test.ts testFileChanged=NO");
    expect(run({ attribution: "UNKNOWN", touched: ["tests/a.test.ts"] })).toBe(
      "AC-1 (Task 1): link=DECLARED tests/a.test.ts testFileChanged=UNKNOWN",
    );
    expect(run({ touched: [] })).toBe("AC-1 (Task 1): link=DECLARED tests/a.test.ts testFileChanged=NO");
  });

  it("never emits AC_EVIDENCE_OBSERVED, and keeps EVIDENCE_MISSING when no test command was observed", () => {
    const tasks = withAc("- AC-1 see `tests/a.test.ts`");
    const g = get(buildGapAnalysis(input({ tasks, structure: acStructure(tasks), testObservation: "NOT_OBSERVED" })), "GAP-03");
    expect(g.classification).toBe("EVIDENCE_MISSING");
    expect(g.reasonCode).toBe("NO_TEST_COMMAND_OBSERVED");
    expect(JSON.stringify(g)).not.toContain("AC_EVIDENCE_OBSERVED");
  });

  it("bounds details: at most 8 ACs plus (+N more ACs), each line at most 200 chars, ambiguous first", () => {
    const acLines = Array.from({ length: 10 }, (_, i) => `- AC-${i + 1} plain`);
    const tasks = withAc(...acLines, "- AC-3 dup");
    const g = get(buildGapAnalysis(input({ tasks, structure: acStructure(tasks), testObservation: "OBSERVED" })), "GAP-03");
    expect(GAP_AC_LIMIT).toBe(8);
    expect(g.details?.length).toBe(9);
    expect(g.details?.[0]).toContain("ambiguous=DUPLICATE_ID");
    expect(g.details?.[1]).toContain("ambiguous=DUPLICATE_ID");
    expect(g.details?.[8]).toBe("(+3 more ACs)");
    expect((g.details ?? []).every((l) => l.length <= GAP_DETAIL_LINE_MAX)).toBe(true);
  });
});

describe("GAP-05 reviewer report observation", () => {
  const none = EMPTY_REVIEW_EVIDENCE.notAdopted;
  const obs = (
    reported: ReviewObservation["reported"],
    over: Partial<ReviewObservation> = {},
  ): ReviewObservation => ({ declaredTask: 3, declaredPlan: "my-plan", reported, cannotVerify: false, ...over });
  const ev = (over: Partial<ReviewEvidence> = {}): ReviewEvidence => ({ ...EMPTY_REVIEW_EVIDENCE, ...over });
  const g5 = (reviews: ReviewEvidence | null, over: Partial<GapInput> = {}): ReturnType<typeof buildGapAnalysis>[number] =>
    buildGapAnalysis(input({ reviews, ...over })).find((e) => e.id === "GAP-05")!;
  const SINGLE = { planStatus: "SINGLE", planPath: "docs/superpowers/plans/my-plan.md" } as const;

  it("GAP-05 without review evidence is unchanged", () => {
    const baseline = buildGapAnalysis(input()).find((e) => e.id === "GAP-05");
    expect(g5(null)).toEqual(baseline);
    expect(g5(EMPTY_REVIEW_EVIDENCE)).toEqual(baseline);
    expect(baseline).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "DETERMINISTIC_EVIDENCE_INSUFFICIENT", observed: "Not evaluated" });
    expect(baseline?.details).toBeUndefined();
  });
  it("GAP-05 reports an observed reviewer gap, never a Justice judgement (R01, R27)", () => {
    const e = g5(ev({ adopted: [obs("ISSUES"), obs("COMPLIANT")] }), SINGLE);
    expect(e).toMatchObject({ classification: "OBSERVED_GAP", evidenceStatus: "OBSERVED", reasonCode: "REVIEWER_REPORTED_GAP",
      observed: "A Superpowers reviewer reported spec-compliance issues (1 of 2 adopted reviews)" });
    expect(e.advisory).toBe("Reviewer reports are observed, not judged by Justice; the reviewer is an LLM and may be wrong; a later fix may already resolve a reported issue. Check the reviewer's findings in the session.");
    expect(e.details).toEqual([
      "review 1: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=ISSUES",
      "review 2: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=COMPLIANT",
    ]);
  });
  it("GAP-05 keeps compliant-only reports NOT_EVALUATED (R02, R03)", () => {
    // No SINGLE candidate plan here, so plan comparison is UNKNOWN.
    const e = g5(ev({ adopted: [obs("COMPLIANT", { cannotVerify: true }), obs("CANNOT_VERIFY", { declaredTask: null, declaredPlan: null })] }), { planStatus: "NONE" });
    expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEWER_REPORTED_NO_GAP",
      observed: "No reviewer-reported spec-compliance issue observed (2 adopted reviews)" });
    expect(e.advisory.endsWith(" A compliant report is not a pass or a conformance guarantee.")).toBe(true);
    expect(e.details).toEqual([
      "review 1: task=3 (declared), plan=UNKNOWN (declared), reported=COMPLIANT, cannotVerify",
      "review 2: task=UNKNOWN (declared), plan=UNKNOWN (declared), reported=CANNOT_VERIFY",
    ]);
  });
  it("GAP-05 with only unusable results is REVIEW_RESULT_UNAVAILABLE (R04)", () => {
    const e = g5(ev({ notAdopted: { ...none, ambiguous: 1, unattributed: 2 } }));
    expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEW_RESULT_UNAVAILABLE", observed: "Not evaluated" });
    expect(e.details).toEqual(["not adopted: failed/incomplete=0, no verdict=0, ambiguous=1, unattributed=2, late/duplicate=0, limit=0"]);
  });
  it("GAP-05 keeps incompleteness even with zero counts and names each cause", () => {
    expect(g5(ev({ incomplete: ["STREAM_ENDED"] }))).toMatchObject({ reasonCode: "REVIEW_RESULT_UNAVAILABLE",
      details: ["review observation incomplete (event stream ended)"] });
    expect(g5(ev({ incomplete: ["LIMIT", "STREAM_ENDED", "CORRELATION_CONFLICT"] })).details)
      .toEqual(["review observation incomplete (limit reached; event stream ended; correlation conflict)"]);
  });
  it("GAP-05 details never exceed 11 lines (AC-G5-07)", () => {
    const adopted = Array.from({ length: 10 }, () => obs("ISSUES", { declaredPlan: "other" }));
    const e = g5(ev({ adopted, notAdopted: { ...none, limit: 1 }, incomplete: ["LIMIT"] }), SINGLE);
    expect(e.details?.length).toBe(11);
    expect(e.details?.[0]).toContain("plan=DIFFERS (declared)");
    expect(e.details?.[8]).toBe("2 more reviews omitted");
    expect(e.details?.[9]).toMatch(/^not adopted: /);
    expect(e.details?.[10]).toBe("review observation incomplete (limit reached)");
    expect(e.details?.every((line) => line.length <= GAP_DETAIL_LINE_MAX)).toBe(true);
  });
});
