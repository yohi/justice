import type { PlanStructure } from "./classify";
import { compareCandidatePaths } from "../s1c/path-rules";

const WORKTREE_PATH_SAMPLE_LIMIT = 5;

export type WorktreeObservationReasonCode =
  | "PLAN_UNAVAILABLE"
  | "PLAN_AMBIGUOUS"
  | "PLAN_INCOMPLETE"
  | "PLAN_UNRESOLVED"
  | "PLAN_SCOPE_UNAVAILABLE"
  | "PLAN_STRUCTURE_UNAVAILABLE"
  | "NO_CREATE_DECLARATIONS"
  | "BASELINE_UNAVAILABLE"
  | "GIT_UNAVAILABLE"
  | "HEAD_CHANGED"
  | "UNSAFE_PATH_DROPPED"
  | "UNHASHABLE_PATH"
  | "CHANGESET_INVALID"
  | "WORKTREE_IDENTITY_UNAVAILABLE"
  | "WORKTREE_MISMATCH";

export type WorktreePlanStatus = "SINGLE" | "NONE" | "AMBIGUOUS" | "INCOMPLETE" | "UNRESOLVED";

export type WorktreeGitDelta =
  | Readonly<{ state: "AVAILABLE"; touchedPaths: readonly string[] }>
  | Readonly<{ state: "UNKNOWN"; reasonCode: WorktreeObservationReasonCode }>;

export type WorktreeScopeResult =
  | Readonly<{
      state: "EVALUATED";
      comparison: "WITHIN_SCOPE" | "OUTSIDE_SCOPE" | "NO_DELTA_OBSERVED";
      changedPathCount: number;
      outsidePaths?: readonly string[];
      outsidePathsOmitted?: number;
    }>
  | Readonly<{
      state: "UNKNOWN" | "NOT_EVALUATED";
      comparison: "UNKNOWN";
      reasonCode: WorktreeObservationReasonCode;
    }>;

export type WorktreeCreateEvidence =
  | Readonly<{
      state: "EVALUATED";
      deltaObservedPaths: readonly string[];
      deltaObservedPathsOmitted: number;
      noDeltaObservedPaths: readonly string[];
      noDeltaObservedPathsOmitted: number;
    }>
  | Readonly<{
      state: "UNKNOWN" | "NOT_EVALUATED";
      reasonCode: WorktreeObservationReasonCode;
    }>;

export type GitWorktreeScopeObservation = Readonly<{
  observationUnit: "GIT_WORKTREE";
  scope: WorktreeScopeResult;
  createEvidence: WorktreeCreateEvidence;
}>;

type WorktreeObservationInput = Readonly<{
  planStatus: WorktreePlanStatus;
  planPath?: string;
  planScope: readonly string[] | null;
  planStructure: PlanStructure | null;
  git: WorktreeGitDelta;
}>;

type UnavailablePlan = Readonly<{
  state: "UNKNOWN" | "NOT_EVALUATED";
  reasonCode: WorktreeObservationReasonCode;
}>;

function planUnavailableResult(planStatus: WorktreePlanStatus): UnavailablePlan | null {
  switch (planStatus) {
    case "NONE":
      return Object.freeze({ state: "NOT_EVALUATED", reasonCode: "PLAN_UNAVAILABLE" });
    case "AMBIGUOUS":
      return Object.freeze({ state: "UNKNOWN", reasonCode: "PLAN_AMBIGUOUS" });
    case "INCOMPLETE":
      return Object.freeze({ state: "UNKNOWN", reasonCode: "PLAN_INCOMPLETE" });
    case "UNRESOLVED":
      return Object.freeze({ state: "UNKNOWN", reasonCode: "PLAN_UNRESOLVED" });
    case "SINGLE":
      return null;
  }
}

function gitUnavailableReason(git: WorktreeGitDelta): WorktreeObservationReasonCode {
  return git.state === "UNKNOWN" ? git.reasonCode : "GIT_UNAVAILABLE";
}

function unavailableCreateEvidence(
  state: "UNKNOWN" | "NOT_EVALUATED",
  reasonCode: WorktreeObservationReasonCode,
): WorktreeCreateEvidence {
  return Object.freeze({ state, reasonCode });
}

function unavailableScope(
  state: "UNKNOWN" | "NOT_EVALUATED",
  reasonCode: WorktreeObservationReasonCode,
): WorktreeScopeResult {
  return Object.freeze({ state, comparison: "UNKNOWN", reasonCode });
}

function samplePaths(paths: readonly string[]): Readonly<{
  paths: readonly string[];
  omitted: number;
}> {
  const sampled = paths.slice(0, WORKTREE_PATH_SAMPLE_LIMIT);
  return Object.freeze({
    paths: Object.freeze(sampled),
    omitted: paths.length - sampled.length,
  });
}

function evaluateScope(
  input: WorktreeObservationInput,
  touchedPaths: readonly string[] | null,
): WorktreeScopeResult {
  const unavailablePlan = planUnavailableResult(input.planStatus);
  if (unavailablePlan !== null) {
    return unavailableScope(unavailablePlan.state, unavailablePlan.reasonCode);
  }
  if (input.planScope === null || input.planScope.length === 0) {
    return unavailableScope("NOT_EVALUATED", "PLAN_SCOPE_UNAVAILABLE");
  }
  if (touchedPaths === null) return unavailableScope("UNKNOWN", gitUnavailableReason(input.git));

  const comparisonPaths = touchedPaths.filter((path) => path !== input.planPath);
  if (comparisonPaths.length === 0) {
    return Object.freeze({
      state: "EVALUATED",
      comparison: "NO_DELTA_OBSERVED",
      changedPathCount: 0,
    });
  }

  const comparison = compareCandidatePaths(input.planScope, comparisonPaths);
  const outside = samplePaths(comparison.outsidePaths);
  return Object.freeze({
    state: "EVALUATED",
    comparison:
      comparison.comparison === "WITHIN_CANDIDATE_SCOPE" ? "WITHIN_SCOPE" : "OUTSIDE_SCOPE",
    changedPathCount: comparisonPaths.length,
    ...(outside.paths.length > 0 ? { outsidePaths: outside.paths } : {}),
    ...(outside.omitted > 0 ? { outsidePathsOmitted: outside.omitted } : {}),
  });
}

function evaluateCreateEvidence(
  input: WorktreeObservationInput,
  touchedPaths: readonly string[] | null,
): WorktreeCreateEvidence {
  const unavailablePlan = planUnavailableResult(input.planStatus);
  if (unavailablePlan !== null) {
    return unavailableCreateEvidence(unavailablePlan.state, unavailablePlan.reasonCode);
  }
  if (input.planStructure === null) {
    return unavailableCreateEvidence("NOT_EVALUATED", "PLAN_STRUCTURE_UNAVAILABLE");
  }
  if (input.planStructure.create.length === 0) {
    return unavailableCreateEvidence("NOT_EVALUATED", "NO_CREATE_DECLARATIONS");
  }
  if (touchedPaths === null) {
    return unavailableCreateEvidence("UNKNOWN", gitUnavailableReason(input.git));
  }

  const touched = new Set(touchedPaths);
  const deltaObserved = input.planStructure.create.filter((path) => touched.has(path));
  const noDeltaObserved = input.planStructure.create.filter((path) => !touched.has(path));
  const deltaSample = samplePaths(deltaObserved);
  const noDeltaSample = samplePaths(noDeltaObserved);
  return Object.freeze({
    state: "EVALUATED",
    deltaObservedPaths: deltaSample.paths,
    deltaObservedPathsOmitted: deltaSample.omitted,
    noDeltaObservedPaths: noDeltaSample.paths,
    noDeltaObservedPathsOmitted: noDeltaSample.omitted,
  });
}

/** Builds independent, bounded Worktree scope and Create-path observations. */
export function buildGitWorktreeScopeObservation(
  input: WorktreeObservationInput,
): GitWorktreeScopeObservation {
  const touchedPaths =
    input.git.state === "AVAILABLE" ? [...new Set(input.git.touchedPaths)] : null;
  return Object.freeze({
    observationUnit: "GIT_WORKTREE",
    scope: evaluateScope(input, touchedPaths),
    createEvidence: evaluateCreateEvidence(input, touchedPaths),
  });
}
