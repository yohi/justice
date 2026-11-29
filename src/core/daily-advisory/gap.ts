// src/core/daily-advisory/gap.ts
//
// Pure GAP diagnostics for the Daily Advisory report. No host imports, no I/O. Every entry is
// advisory: an observed gap is a deviation from a CANDIDATE plan, never an Owner authorization
// violation; "observed consistent" is an observed match, never a pass; missing evidence is not a
// defect. Only fixed vocabulary and plan-declared safe relative paths (bounded) are emitted.
import type { PlanStructure } from "./classify";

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
}>;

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
}>;

export const GAP_PATH_LIMIT = 5;

function bounded(paths: readonly string[]): Pick<GapEntry, "paths" | "pathsOmitted"> {
  if (paths.length === 0) return {};
  const shown = paths.slice(0, GAP_PATH_LIMIT);
  return paths.length > shown.length
    ? { paths: shown, pathsOmitted: paths.length - shown.length }
    : { paths: shown };
}

const IN_PROGRESS_NOTE = "Task boundary is not observed; a missing item may simply be unfinished work.";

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

function acEntry(input: GapInput, reference: Pick<GapEntry, "reference">): GapEntry {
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
      advisory: "Unchanged plan paths may be unstarted, in progress or unnecessary; no defect is implied.",
    }),
    Object.freeze<GapEntry>({
      id: "GAP-05",
      category: "Semantic requirement / design deviation",
      classification: "NOT_EVALUATED",
      expected: "Behaviour conforms to requirements and design",
      observed: "Not evaluated",
      evidenceStatus: "NOT_AVAILABLE",
      reasonCode: "DETERMINISTIC_EVIDENCE_INSUFFICIENT",
      advisory: "Semantic conformance cannot be judged from deterministic evidence; use human review.",
    }),
  ]);
}
