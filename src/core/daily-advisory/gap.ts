// src/core/daily-advisory/gap.ts
//
// Pure GAP diagnostics for the Daily Advisory report. No host imports, no I/O. Every entry is
// advisory: an observed gap is a deviation from a CANDIDATE plan, never an Owner authorization
// violation; "observed consistent" is an observed match, never a pass; missing evidence is not a
// defect. Only fixed vocabulary and plan-declared safe relative paths (bounded) are emitted.
import type { PlanStructure } from "./classify";
import type { DeclaredTask } from "./review";
import type { PlanAc, PlanTask, PlanTasks } from "./plan-tasks";

export type GapClassification =
  | "OBSERVED_GAP"
  | "EVIDENCE_MISSING"
  | "OBSERVED_CONSISTENT"
  | "NOT_EVALUATED"
  | "UNKNOWN";

export type GapEntry = Readonly<{
  id: "GAP-01" | "GAP-02" | "GAP-03" | "GAP-04" | "GAP-05";
  category: string;
  classification: GapClassification;
  /** Safe relative plan path of the single candidate plan, when one was selected. */
  reference?: string;
  expected: string;
  observed: string;
  evidenceStatus: "OBSERVED" | "INSUFFICIENT" | "NOT_AVAILABLE";
  reasonCode?: string;
  /** Bounded plan-declared / observed relative paths relevant to the entry. */
  paths?: readonly string[];
  pathsOmitted?: number;
  advisory: string;
  /** Bounded, fixed-vocabulary detail lines (per-task / per-AC declarations); omitted when empty. */
  details?: readonly string[];
}>;

export type ReviewObservation = Readonly<{
  declaredTask: DeclaredTask;
  declaredPlan: string | null;
  reported: "ISSUES" | "COMPLIANT" | "CANNOT_VERIFY";
  cannotVerify: boolean;
}>;

export type ReviewNotAdopted = Readonly<{
  failedOrIncomplete: number;
  noVerdict: number;
  ambiguous: number;
  unattributed: number;
  lateOrDuplicate: number;
  limit: number;
}>;

export type ReviewIncompleteCause = "LIMIT" | "STREAM_ENDED" | "CORRELATION_CONFLICT";

export type ReviewEvidence = Readonly<{
  adopted: readonly ReviewObservation[];
  notAdopted: ReviewNotAdopted;
  incomplete: readonly ReviewIncompleteCause[];
}>;

export const EMPTY_REVIEW_EVIDENCE: ReviewEvidence = Object.freeze({
  adopted: Object.freeze([]) as readonly ReviewObservation[],
  notAdopted: Object.freeze({
    failedOrIncomplete: 0,
    noVerdict: 0,
    ambiguous: 0,
    unattributed: 0,
    lateOrDuplicate: 0,
    limit: 0,
  }),
  incomplete: Object.freeze([]) as readonly ReviewIncompleteCause[],
});

export type GapInput = Readonly<{
  /** Candidate plan state; only SINGLE allows plan-relative diagnostics. */
  planStatus: "SINGLE" | "NONE" | "AMBIGUOUS" | "INCOMPLETE";
  planPath?: string;
  structure: PlanStructure | null;
  scope: "WITHIN_SCOPE" | "OUTSIDE_SCOPE" | "UNKNOWN";
  outsidePaths: readonly string[];
  attribution: "ATTRIBUTED" | "UNKNOWN";
  touched: readonly string[];
  testObservation: "NOT_OBSERVED" | "OBSERVED";
  /** Per-task plan declarations; only used when planStatus is SINGLE. Omitted is the same as null. */
  tasks?: PlanTasks | null;
  /** Observed Superpowers reviewer reports; omitted/null/empty keeps the fixed GAP-05 output. */
  reviews?: ReviewEvidence | null;
}>;

export const GAP_PATH_LIMIT = 5;
export const GAP_TASK_LIMIT = 8;
export const GAP_AC_LIMIT = 8;
export const GAP_DETAIL_LINE_MAX = 200;

function bounded(paths: readonly string[]): Pick<GapEntry, "paths" | "pathsOmitted"> {
  if (paths.length === 0) return {};
  const shown = paths.slice(0, GAP_PATH_LIMIT);
  return paths.length > shown.length
    ? { paths: shown, pathsOmitted: paths.length - shown.length }
    : { paths: shown };
}

const IN_PROGRESS_NOTE = "Task boundary is not observed; a missing item may simply be unfinished work.";

const clip = (line: string): string =>
  line.length > GAP_DETAIL_LINE_MAX ? `${line.slice(0, GAP_DETAIL_LINE_MAX - 3)}...` : line;

function activeTasks(input: GapInput): PlanTasks | null {
  if (input.planStatus !== "SINGLE" || input.tasks === undefined || input.tasks === null) return null;
  return input.tasks;
}

/** True only when a change comparison against the ChangeSet is meaningful. */
function changeComparable(input: GapInput): boolean {
  return input.attribution === "ATTRIBUTED";
}

function taskDetails(input: GapInput): readonly string[] {
  const plan = activeTasks(input);
  if (plan === null || plan.tasks.length === 0) return [];
  const touched = new Set(input.touched);
  const comparable = changeComparable(input);
  const lines = plan.tasks.slice(0, GAP_TASK_LIMIT).map((task: PlanTask, index: number) => {
    const head = `Task ${task.number} "${task.title}":`;
    const steps = `steps(DECLARED)=${task.stepsChecked}/${task.stepsTotal}`;
    if (task.scope === "UNKNOWN") return clip(`${head} declared=UNKNOWN ${steps}`);
    if (task.scope === "NONE") return clip(`${head} declared=none ${steps}`);
    const others = new Set(plan.tasks.flatMap((other, i) => (i === index ? [] : other.declared)));
    const exclusive = task.declared.filter((path) => !others.has(path));
    const shared = task.declared.length - exclusive.length;
    const changed = comparable ? `${exclusive.filter((path) => touched.has(path)).length}/${exclusive.length}` : "UNKNOWN";
    return clip(`${head} declared=${task.declared.length} (shared=${shared}) changed=${changed} ${steps}`);
  });
  if (plan.tasks.length > GAP_TASK_LIMIT) lines.push(`(+${plan.tasks.length - GAP_TASK_LIMIT} more tasks)`);
  return lines;
}

type AcView = Readonly<{ ac: PlanAc; ambiguous: boolean; line: string; rank: number }>;

function acViews(input: GapInput): readonly AcView[] {
  const plan = activeTasks(input);
  if (plan === null) return [];
  const touched = new Set(input.touched);
  const comparable = changeComparable(input);
  return plan.acs.map((ac): AcView => {
    const task = ac.taskIndex === null ? undefined : plan.tasks[ac.taskIndex];
    const owner = task === undefined ? "Task unknown" : `Task ${task.number}`;
    const reasons = [...(ac.duplicate ? ["DUPLICATE_ID"] : []), ...(task === undefined ? ["TASK_UNKNOWN"] : [])];
    if (reasons.length > 0)
      return { ac, ambiguous: true, rank: 0, line: clip(`${ac.id} (${owner}): ambiguous=${reasons.join(",")}`) };
    if (ac.linkedTests.length === 0) {
      const candidates = (task?.test ?? []).slice(0, GAP_PATH_LIMIT);
      return {
        ac,
        ambiguous: false,
        rank: 1,
        line: clip(`${ac.id} (${owner}): link=NONE candidates=${candidates.length > 0 ? candidates.join(", ") : "none"}`),
      };
    }
    let changed: "UNKNOWN" | "YES" | "NO";
    if (!comparable) changed = "UNKNOWN";
    else if (ac.linkedTests.some((path) => touched.has(path))) changed = "YES";
    else changed = "NO";
    return {
      ac,
      ambiguous: false,
      rank: 2,
      line: clip(`${ac.id} (${owner}): link=DECLARED ${ac.linkedTests.join(", ")} testFileChanged=${changed}`),
    };
  });
}

function acDetails(views: readonly AcView[]): readonly string[] {
  const ordered = [...views].sort((a, b) => a.rank - b.rank);
  const lines = ordered.slice(0, GAP_AC_LIMIT).map((view) => view.line);
  if (ordered.length > GAP_AC_LIMIT) lines.push(`(+${ordered.length - GAP_AC_LIMIT} more ACs)`);
  return lines;
}

function scopeEntry(input: GapInput, reference: Pick<GapEntry, "reference">): GapEntry {
  const base = { id: "GAP-01", category: "Scope deviation", ...reference } as const;
  switch (input.scope) {
    case "OUTSIDE_SCOPE":
      return {
        ...base,
        classification: "OBSERVED_GAP",
        expected: "Changes within the candidate plan scope",
        observed: "Changes outside the candidate plan scope",
        evidenceStatus: "OBSERVED",
        ...bounded(input.outsidePaths),
        advisory:
          "Review the change and the candidate plan. This is a deviation from a candidate plan, not a proven authorization violation.",
      };
    case "WITHIN_SCOPE":
      return {
        ...base,
        classification: "OBSERVED_CONSISTENT",
        expected: "Changes within the candidate plan scope",
        observed: "Observed changes match the candidate plan scope",
        evidenceStatus: "OBSERVED",
        advisory: "Observed match only; this is not a formal pass.",
      };
    default:
      return {
        ...base,
        classification: input.planStatus === "SINGLE" ? "UNKNOWN" : "NOT_EVALUATED",
        expected: "Changes within the candidate plan scope",
        observed: "Scope could not be compared",
        evidenceStatus: "NOT_AVAILABLE",
        reasonCode: input.planStatus === "SINGLE" ? "SCOPE_COMPARISON_UNAVAILABLE" : "PLAN_SCOPE_UNAVAILABLE",
        advisory: "Confirm the target plan only if a scope comparison is needed.",
      };
  }
}

function deliverableEntry(input: GapInput, reference: Pick<GapEntry, "reference">): GapEntry {
  const base = { id: "GAP-02", category: "Missing deliverable candidate", ...reference } as const;
  const expected = "Files declared with Create: in the candidate plan show creation/change evidence";
  const notEvaluated = (
    classification: "NOT_EVALUATED" | "UNKNOWN",
    reasonCode: string,
    advisory: string,
  ): GapEntry => ({
    ...base,
    classification,
    expected,
    observed: "Deliverables could not be compared",
    evidenceStatus: "NOT_AVAILABLE",
    reasonCode,
    advisory,
  });
  if (input.planStatus === "NONE")
    return notEvaluated("NOT_EVALUATED", "PLAN_UNAVAILABLE", "Identify the target plan only if deliverables must be checked.");
  if (input.planStatus !== "SINGLE" || input.structure === null)
    return notEvaluated("UNKNOWN", "PLAN_NOT_UNIQUE", "Confirm which plan is the target.");
  if (input.structure.create.length === 0)
    return notEvaluated("NOT_EVALUATED", "NO_REQUIRED_DELIVERABLE_DECLARED", "The plan declares no Create: deliverable.");
  if (input.attribution !== "ATTRIBUTED")
    return notEvaluated("UNKNOWN", "CHANGESET_NOT_ATTRIBUTED", "Confirm the existence of the declared deliverables.");
  const touched = new Set(input.touched);
  const missing = input.structure.create.filter((path) => !touched.has(path));
  if (missing.length === 0)
    return {
      ...base,
      classification: "OBSERVED_CONSISTENT",
      expected,
      observed: "Every Create: path shows change evidence",
      evidenceStatus: "OBSERVED",
      advisory: "Observed match only; content and completeness are not evaluated.",
    };
  return {
    ...base,
    classification: "EVIDENCE_MISSING",
    expected,
    observed: `${missing.length} of ${input.structure.create.length} Create: paths show no change evidence`,
    evidenceStatus: "INSUFFICIENT",
    reasonCode: "CREATE_EVIDENCE_NOT_OBSERVED",
    ...bounded(missing),
    advisory: `Confirm whether these files exist or are still being implemented (they may pre-exist or be out of the current task). ${IN_PROGRESS_NOTE}`,
  };
}

function baseAcEntry(input: GapInput, reference: Pick<GapEntry, "reference">): GapEntry {
  const base = { id: "GAP-03", category: "Acceptance criteria evidence", ...reference } as const;
  const expected = "Evidence that each explicit acceptance criterion is satisfied";
  const acCount = input.planStatus === "SINGLE" ? (input.structure?.acCount ?? 0) : 0;
  if (acCount === 0)
    return {
      ...base,
      classification: "NOT_EVALUATED",
      expected,
      observed: "No explicit acceptance criteria were identified",
      evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "NO_ACCEPTANCE_CRITERIA_IDENTIFIED",
      advisory: "Identify acceptance criteria only if they are required.",
    };
  // Without a declared Test: requirement, an unobserved test run is not evidence of anything missing.
  if (input.testObservation === "NOT_OBSERVED" && (input.structure?.test.length ?? 0) === 0)
    return {
      ...base,
      classification: "NOT_EVALUATED",
      expected,
      observed: `${acCount} criteria declared (stage 1); the plan declares no test requirement`,
      evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "NO_TEST_REQUIREMENT_DECLARED",
      advisory: "Confirm verification evidence only if the criteria require it.",
    };
  if (input.testObservation === "NOT_OBSERVED")
    return {
      ...base,
      classification: "EVIDENCE_MISSING",
      expected,
      observed: `${acCount} criteria declared (stage 1); no test command observed`,
      evidenceStatus: "INSUFFICIENT",
      reasonCode: "NO_TEST_COMMAND_OBSERVED",
      advisory: "Confirm the corresponding test or verification evidence.",
    };
  return {
    ...base,
    classification: "NOT_EVALUATED",
    expected,
    observed: `${acCount} criteria declared (stage 1); a test command was observed (stage 3 at most)`,
    evidenceStatus: "INSUFFICIENT",
    reasonCode: "AC_TEST_LINK_NOT_ESTABLISHED",
    advisory:
      "A test command result is not tied to individual criteria, so no criterion is judged satisfied. Confirm per-criterion evidence.",
  };
}

function acEntry(input: GapInput, reference: Pick<GapEntry, "reference">): GapEntry {
  const base = baseAcEntry(input, reference);
  const views = acViews(input);
  if (views.length === 0) return base;
  const details = acDetails(views);
  const refinable = base.classification === "NOT_EVALUATED" && base.reasonCode === "AC_TEST_LINK_NOT_ESTABLISHED";
  let reasonCode = base.reasonCode;
  if (refinable) {
    if (views.some((view) => view.ambiguous)) reasonCode = "AC_ID_AMBIGUOUS";
    else if (views.some((view) => view.rank === 1)) reasonCode = "AC_TEST_LINK_UNKNOWN";
  }
  return { ...base, ...(reasonCode !== undefined ? { reasonCode } : {}), details };
}

const REVIEW_ADVISORY_BASE =
  "Reviewer reports are observed, not judged by Justice; the reviewer is an LLM and may be wrong; a later fix may already resolve a reported issue.";

const INCOMPLETE_LABEL: Readonly<Record<ReviewIncompleteCause, string>> = {
  LIMIT: "limit reached",
  STREAM_ENDED: "event stream ended",
  CORRELATION_CONFLICT: "correlation conflict",
};
const INCOMPLETE_ORDER: readonly ReviewIncompleteCause[] = ["LIMIT", "STREAM_ENDED", "CORRELATION_CONFLICT"];

function planName(planPath: string): string {
  const base = planPath.slice(planPath.lastIndexOf("/") + 1);
  return base.endsWith(".md") ? base.slice(0, -3) : base;
}

function reviewEntry(input: GapInput): GapEntry {
  const base = {
    id: "GAP-05",
    category: "Semantic requirement / design deviation",
    expected: "Behaviour conforms to requirements and design",
  } as const;
  const reviews = input.reviews;
  const n = reviews?.notAdopted;
  const notAdoptedTotal =
    n === undefined
      ? 0
      : n.failedOrIncomplete + n.noVerdict + n.ambiguous + n.unattributed + n.lateOrDuplicate + n.limit;
  if (
    reviews === undefined ||
    reviews === null ||
    n === undefined ||
    (reviews.adopted.length === 0 && notAdoptedTotal === 0 && reviews.incomplete.length === 0)
  ) {
    return {
      ...base,
      classification: "NOT_EVALUATED",
      observed: "Not evaluated",
      evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "DETERMINISTIC_EVIDENCE_INSUFFICIENT",
      advisory: "Semantic conformance cannot be judged from deterministic evidence; use human review.",
    };
  }
  const candidate =
    input.planStatus === "SINGLE" && input.planPath !== undefined ? planName(input.planPath) : null;
  const lines: string[] = [];
  reviews.adopted.slice(0, GAP_TASK_LIMIT).forEach((r, i) => {
    const task = typeof r.declaredTask === "number" ? String(r.declaredTask) : "UNKNOWN";
    let plan: string;
    if (candidate === null || r.declaredPlan === null) plan = "UNKNOWN";
    else if (r.declaredPlan === candidate) plan = "MATCHES_CANDIDATE";
    else plan = "DIFFERS";
    lines.push(
      clip(
        `review ${i + 1}: task=${task} (declared), plan=${plan} (declared), reported=${r.reported}` +
          (r.cannotVerify ? ", cannotVerify" : ""),
      ),
    );
  });
  if (reviews.adopted.length > GAP_TASK_LIMIT) {
    lines.push(clip(`${reviews.adopted.length - GAP_TASK_LIMIT} more reviews omitted`));
  }
  if (notAdoptedTotal > 0) {
    lines.push(
      clip(
        `not adopted: failed/incomplete=${n.failedOrIncomplete}, no verdict=${n.noVerdict}, ` +
          `ambiguous=${n.ambiguous}, unattributed=${n.unattributed}, ` +
          `late/duplicate=${n.lateOrDuplicate}, limit=${n.limit}`,
      ),
    );
  }
  if (reviews.incomplete.length > 0) {
    const causes = INCOMPLETE_ORDER.filter((c) => reviews.incomplete.includes(c))
      .map((c) => INCOMPLETE_LABEL[c])
      .join("; ");
    lines.push(clip(`review observation incomplete (${causes})`));
  }
  const details = Object.freeze(lines);
  const issues = reviews.adopted.filter((r) => r.reported === "ISSUES").length;
  if (issues > 0) {
    return {
      ...base,
      classification: "OBSERVED_GAP",
      observed: `A Superpowers reviewer reported spec-compliance issues (${issues} of ${reviews.adopted.length} adopted reviews)`,
      evidenceStatus: "OBSERVED",
      reasonCode: "REVIEWER_REPORTED_GAP",
      advisory: `${REVIEW_ADVISORY_BASE} Check the reviewer's findings in the session.`,
      details,
    };
  }
  if (reviews.adopted.length > 0) {
    return {
      ...base,
      classification: "NOT_EVALUATED",
      observed: `No reviewer-reported spec-compliance issue observed (${reviews.adopted.length} adopted reviews)`,
      evidenceStatus: "INSUFFICIENT",
      reasonCode: "REVIEWER_REPORTED_NO_GAP",
      advisory: `${REVIEW_ADVISORY_BASE} A compliant report is not a pass or a conformance guarantee.`,
      details,
    };
  }
  return {
    ...base,
    classification: "NOT_EVALUATED",
    observed: "Not evaluated",
    evidenceStatus: "INSUFFICIENT",
    reasonCode: "REVIEW_RESULT_UNAVAILABLE",
    advisory: REVIEW_ADVISORY_BASE,
    details,
  };
}

/** Builds the fixed five-entry GAP analysis. Never throws; total over its input. */
export function buildGapAnalysis(input: GapInput): ReadonlyArray<GapEntry> {
  const reference: Pick<GapEntry, "reference"> =
    input.planStatus === "SINGLE" && input.planPath !== undefined ? { reference: input.planPath } : {};
  const unchanged =
    input.planStatus === "SINGLE" && input.structure !== null && input.attribution === "ATTRIBUTED"
      ? [...new Set([...input.structure.create, ...input.structure.modify, ...input.structure.test])].filter(
          (path) => !input.touched.includes(path),
        ).length
      : null;
  const gap04Details = taskDetails(input);
  return Object.freeze([
    Object.freeze(scopeEntry(input, reference)),
    Object.freeze(deliverableEntry(input, reference)),
    Object.freeze(acEntry(input, reference)),
    Object.freeze<GapEntry>({
      id: "GAP-04",
      category: "Plan / progress deviation",
      ...reference,
      classification: "NOT_EVALUATED",
      expected: "Plan items compared with progress at a task boundary",
      observed:
        unchanged === null
          ? "Task boundary and completion claim are not observed"
          : `Task boundary and completion claim are not observed (reference only: ${unchanged} plan paths show no change)`,
      evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "TASK_BOUNDARY_UNKNOWN",
      advisory:
        "Unchanged plan paths may be unstarted, in progress or unnecessary; no defect is implied." +
        (gap04Details.length > 0
          ? " Checkboxes are declared, not observed; changes are not attributed to a Task."
          : ""),
      ...(gap04Details.length > 0 ? { details: gap04Details } : {}),
    }),
    Object.freeze<GapEntry>(reviewEntry(input)),
  ]);
}
