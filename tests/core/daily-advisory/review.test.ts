import { describe, expect, it } from "vitest";
import {
  REVIEW_PROMPT_MAX,
  REVIEW_TEXT_MAX,
  classifySubagentCall,
  extractSpecVerdict,
  parseSubagentDelivery,
} from "../../../src/core/daily-advisory/review";

describe("daily-advisory review parsing", () => {
  const call = (description: string, prompt: string, extra: Record<string, unknown> = {}) =>
    ({ agent: "general", description, prompt, ...extra });
  const PART1 = "## What Was Requested\nRead the task brief: .superpowers/sdd/my-plan/task-3-brief.md\n## Part 1: Spec Compliance\n";
  const wrap = (child: string, body: string, state = "completed") =>
    `<subagent sessionID="${child}" state="${state}" description="Review Task 3 (spec + quality)">\n${body}\n</subagent>`;
  const item = (text: unknown, meta: Record<string, unknown> = {}) =>
    ({ type: "synthetic", payload: { text, metadata: { source: "subagent", childID: "ses_c", agent: "General", state: "completed", ...meta } } });
  const kind = (i: unknown) => parseSubagentDelivery(i)?.outcome.kind;

  it("classifySubagentCall recognises a spec reviewer dispatch with declared task and plan", () => {
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1)))
      .toEqual({ followUpChildId: null, specReview: true, declaredTask: 3, declaredPlan: "my-plan" });
  });
  it("classifySubagentCall never treats follow-ups or non-review prompts as reviews (R25)", () => {
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1, { sessionID: "ses_x" })))
      .toMatchObject({ followUpChildId: "ses_x", specReview: false });
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1, { sessionID: "" })).followUpChildId).toBeNull();
    expect(classifySubagentCall(call("Implement Task 3", "Read the task brief")).specReview).toBe(false);
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1 + "x".repeat(REVIEW_PROMPT_MAX))).specReview).toBe(false);
    expect(classifySubagentCall(null)).toEqual({ followUpChildId: null, specReview: false, declaredTask: null, declaredPlan: null });
  });
  it("classifySubagentCall marks conflicting task numbers UNKNOWN (R24)", () => {
    expect(classifySubagentCall(call("Review Task 4 (spec + quality)", PART1)).declaredTask).toBe("UNKNOWN");
  });
  it("extractSpecVerdict reads only the Spec Compliance section (R02, R03, R08)", () => {
    expect(extractSpecVerdict("### Spec Compliance\n\n- ❌ Issues found: missing x (a.ts:3)\n\n### Strengths\nok"))
      .toEqual({ verdict: "ISSUES_REPORTED", cannotVerify: false });
    expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ⚠️ Cannot verify from diff: y"))
      .toEqual({ verdict: "COMPLIANT_REPORTED", cannotVerify: true });
    expect(extractSpecVerdict("### Spec Compliance\n- ⚠️ Cannot verify from diff: y").verdict).toBe("CANNOT_VERIFY_REPORTED");
    expect(extractSpecVerdict("### Spec Compliance\nlooks fine\n### Issues\n- ❌ Issues found: q").verdict).toBe("NO_VERDICT");
  });
  it("extractSpecVerdict degrades ambiguous or missing sections (R04-R07)", () => {
    expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ❌ Issues found: z").verdict).toBe("AMBIGUOUS");
    expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant | ❌ Issues found: [what]").verdict).toBe("AMBIGUOUS");
    expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n### Spec Compliance\n- ✅ Spec compliant").verdict).toBe("AMBIGUOUS");
    expect(extractSpecVerdict("- ❌ Issues found: z").verdict).toBe("NO_SECTION");
  });
  it("extractSpecVerdict treats one line with both marks as AMBIGUOUS whichever comes first (design 6.5)", () => {
    expect(extractSpecVerdict("### Spec Compliance\n- ❌ Issues found: x ✅ Spec compliant").verdict).toBe("AMBIGUOUS");
  });
  it("extractSpecVerdict treats both verdict marks on a warning line as AMBIGUOUS", () => {
    expect(extractSpecVerdict(
      "### Spec Compliance\n- ⚠️ Cannot verify from diff: ✅ Spec compliant, ❌ Issues found",
    ).verdict).toBe("AMBIGUOUS");
  });
  it("extractSpecVerdict keeps separate issue and warning lines adoptable", () => {
    expect(extractSpecVerdict(
      "### Spec Compliance\n- ❌ Issues found: missing x\n- ⚠️ Cannot verify from diff: y",
    )).toEqual({ verdict: "ISSUES_REPORTED", cannotVerify: true });
  });
  it("extractSpecVerdict accepts * bullets and the short lone warning mark", () => {
    expect(extractSpecVerdict("### Spec Compliance\n* ✅ Spec compliant").verdict).toBe("COMPLIANT_REPORTED");
    expect(extractSpecVerdict("### Spec Compliance\n* ❌ Issues found: z").verdict).toBe("ISSUES_REPORTED");
    expect(extractSpecVerdict("### Spec Compliance\n- ⚠ Cannot verify from diff: y"))
      .toEqual({ verdict: "CANNOT_VERIFY_REPORTED", cannotVerify: true });
  });
  it("parseSubagentDelivery is UNPARSEABLE without a closing wrapper line or with a one-line wrapper", () => {
    const open = '<subagent sessionID="ses_c" state="completed" description="Review Task 3 (spec + quality)">';
    expect(kind(item(`${open}\n### Spec Compliance\n- ✅ Spec compliant`))).toBe("UNPARSEABLE");
    expect(kind(item(`${open}</subagent>`))).toBe("UNPARSEABLE");
  });
  it("classifySubagentCall does not capture a declared plan name longer than 128 chars", () => {
    const longPrompt = PART1.replace("my-plan", "p".repeat(129));
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", longPrompt)).declaredPlan).toBeNull();
    const okPrompt = PART1.replace("my-plan", "p".repeat(128));
    expect(classifySubagentCall(call("Review Task 3 (spec + quality)", okPrompt)).declaredPlan).toBe("p".repeat(128));
  });
  it("extractSpecVerdict ignores template quotes inside fences (R42)", () => {
    const body = "```markdown\n### Spec Compliance\n- ❌ Issues found: [what]\n```\n### Spec Compliance\n- ✅ Spec compliant";
    expect(extractSpecVerdict(body).verdict).toBe("COMPLIANT_REPORTED");
    expect(extractSpecVerdict("```\n### Spec Compliance\n- ❌ Issues found: z\n```").verdict).toBe("NO_SECTION");
  });
  it("extractSpecVerdict accepts CRLF line endings", () => {
    expect(extractSpecVerdict("### Spec Compliance\r\n- ❌ Issues found: z\r\n").verdict).toBe("ISSUES_REPORTED");
  });
  it("extractSpecVerdict treats decorated or quoted verdict lines as NO_VERDICT", () => {
    expect(extractSpecVerdict("### Spec Compliance\n- **✅ Spec compliant**").verdict).toBe("NO_VERDICT");
    expect(extractSpecVerdict("### Spec Compliance\n> - ❌ Issues found: z").verdict).toBe("NO_VERDICT");
  });
  it("parseSubagentDelivery returns the verdict of a completed delivery", () => {
    expect(parseSubagentDelivery(item(wrap("ses_c", "### Spec Compliance\n- ❌ Issues found: z"))))
      .toEqual({ childId: "ses_c", outcome: { kind: "VERDICT", verdict: "ISSUES_REPORTED", cannotVerify: false } });
    expect(kind(item(wrap("ses_c", "### Spec Compliance\n- ✅ Spec compliant").replace(/\n/g, "\r\n")))).toBe("VERDICT");
  });
  it("parseSubagentDelivery applies the documented precedence (R09-R11, R21, R22)", () => {
    expect(kind(item("x".repeat(REVIEW_TEXT_MAX + 1), { state: "error" }))).toBe("FAILED_OR_INCOMPLETE");
    expect(kind(item(wrap("ses_c", "x", "cancelled"), { state: "cancelled" }))).toBe("FAILED_OR_INCOMPLETE");
    expect(kind(item(42))).toBe("UNPARSEABLE");
    expect(kind(item("x".repeat(REVIEW_TEXT_MAX + 1)))).toBe("OBSERVATION_LIMIT");
    expect(kind(item("no wrapper"))).toBe("UNPARSEABLE");
    expect(kind(item(wrap("ses_other", "### Spec Compliance\n- ✅ Spec compliant")))).toBe("UNPARSEABLE");
    expect(kind(item(wrap("ses_c", "x\n\nBackground work still running:\n- shell (sh_1): ls", "running")))).toBe("FAILED_OR_INCOMPLETE");
    expect(kind(item(wrap("ses_c", "x", "weird")))).toBe("UNPARSEABLE");
    expect(kind(item(wrap("ses_c", "x\n\nBackground work still running:\n- shell (sh_1): ls")))).toBe("FAILED_OR_INCOMPLETE");
    expect(kind(item(wrap("ses_c", "Subagent completed without a text response.")))).toBe("NO_TEXT");
  });
  it("parseSubagentDelivery ignores non-subagent items", () => {
    expect(parseSubagentDelivery({ type: "user", payload: { text: "hi" } })).toBeNull();
    expect(parseSubagentDelivery(item("x", { source: "other" }))).toBeNull();
    expect(parseSubagentDelivery(item("x", { childID: "" }))).toBeNull();
    expect(parseSubagentDelivery({ type: "synthetic", payload: { text: "x", metadata: [] } })).toBeNull();
  });
});
