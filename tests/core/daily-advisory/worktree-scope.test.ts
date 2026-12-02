import { describe, expect, it } from "vitest";
import type { PlanStructure } from "../../../src/core/daily-advisory/classify";
import { buildGitWorktreeScopeObservation } from "../../../src/core/daily-advisory/worktree-scope";

const planPath = "docs/superpowers/plans/feature.md";
const structure = (create: readonly string[]): PlanStructure => ({
  create,
  modify: [],
  test: [],
  acCount: 0,
});

const build = (input: {
  planStatus?: "SINGLE" | "NONE" | "AMBIGUOUS" | "INCOMPLETE" | "UNRESOLVED";
  planPath?: string;
  planScope: readonly string[] | null;
  planStructure: PlanStructure | null;
  touchedPaths?: readonly string[];
  gitReason?: "HEAD_CHANGED";
}): ReturnType<typeof buildGitWorktreeScopeObservation> =>
  buildGitWorktreeScopeObservation({
    planStatus: input.planStatus ?? "SINGLE",
    ...(input.planPath === undefined ? {} : { planPath: input.planPath }),
    planScope: input.planScope,
    planStructure: input.planStructure,
    git:
      input.gitReason === undefined
        ? { state: "AVAILABLE", touchedPaths: input.touchedPaths ?? [] }
        : { state: "UNKNOWN", reasonCode: input.gitReason },
  });

describe("buildGitWorktreeScopeObservation", () => {
  it("compares a non-empty safe delta with the selected Plan Scope", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/created.ts"]),
      touchedPaths: ["src/created.ts"],
    });

    expect(result).toMatchObject({
      observationUnit: "GIT_WORKTREE",
      scope: {
        state: "EVALUATED",
        comparison: "WITHIN_SCOPE",
        changedPathCount: 1,
      },
      createEvidence: {
        state: "EVALUATED",
        deltaObservedPaths: ["src/created.ts"],
        deltaObservedPathsOmitted: 0,
        noDeltaObservedPaths: [],
        noDeltaObservedPathsOmitted: 0,
      },
    });
  });

  it("reports bounded outside paths and the omitted count", () => {
    const touchedPaths = Array.from({ length: 7 }, (_, index) => `outside/${index}.ts`);
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure([]),
      touchedPaths,
    });

    expect(result.scope).toEqual({
      state: "EVALUATED",
      comparison: "OUTSIDE_SCOPE",
      changedPathCount: 7,
      outsidePaths: [
        "outside/0.ts",
        "outside/1.ts",
        "outside/2.ts",
        "outside/3.ts",
        "outside/4.ts",
      ],
      outsidePathsOmitted: 2,
    });
  });

  it("excludes the selected Plan document from the Scope delta", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/created.ts"]),
      touchedPaths: [planPath, "src/created.ts"],
    });

    expect(result.scope).toEqual({
      state: "EVALUATED",
      comparison: "WITHIN_SCOPE",
      changedPathCount: 1,
    });
  });

  it("reports an empty delta without claiming within-scope work", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/created.ts"]),
    });

    expect(result.scope).toEqual({
      state: "EVALUATED",
      comparison: "NO_DELTA_OBSERVED",
      changedPathCount: 0,
    });
    expect(result.createEvidence).toMatchObject({
      state: "EVALUATED",
      deltaObservedPaths: [],
      noDeltaObservedPaths: ["src/created.ts"],
    });
  });

  it("partitions Create paths into delta observed and no delta observed", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/changed.ts", "src/unchanged.ts"]),
      touchedPaths: ["src/changed.ts"],
    });

    expect(result.createEvidence).toEqual({
      state: "EVALUATED",
      deltaObservedPaths: ["src/changed.ts"],
      deltaObservedPathsOmitted: 0,
      noDeltaObservedPaths: ["src/unchanged.ts"],
      noDeltaObservedPathsOmitted: 0,
    });
  });

  it("does not describe a Create path with no delta as absent or incomplete", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/preexisting.ts"]),
    });

    expect(result.createEvidence).toEqual({
      state: "EVALUATED",
      deltaObservedPaths: [],
      deltaObservedPathsOmitted: 0,
      noDeltaObservedPaths: ["src/preexisting.ts"],
      noDeltaObservedPathsOmitted: 0,
    });
    expect(JSON.stringify(result.createEvidence)).not.toMatch(/absent|missing|failed|incomplete/iu);
  });

  it.each([
    ["NONE", "NOT_EVALUATED", "PLAN_UNAVAILABLE"],
    ["AMBIGUOUS", "UNKNOWN", "PLAN_AMBIGUOUS"],
    ["INCOMPLETE", "UNKNOWN", "PLAN_INCOMPLETE"],
    ["UNRESOLVED", "UNKNOWN", "PLAN_UNRESOLVED"],
  ] as const)("does not positively evaluate Plan status %s", (planStatus, state, reasonCode) => {
    const result = build({
      planStatus,
      planScope: null,
      planStructure: null,
    });

    expect(result.scope).toEqual({ state, comparison: "UNKNOWN", reasonCode });
    expect(result.createEvidence).toEqual({ state, reasonCode });
  });

  it("does not evaluate a missing Plan Scope", () => {
    const result = build({
      planPath,
      planScope: null,
      planStructure: structure(["src/created.ts"]),
      touchedPaths: ["src/created.ts"],
    });

    expect(result.scope).toEqual({
      state: "NOT_EVALUATED",
      comparison: "UNKNOWN",
      reasonCode: "PLAN_SCOPE_UNAVAILABLE",
    });
    expect(result.createEvidence.state).toBe("EVALUATED");
  });

  it("does not produce Create evidence without a parsed Plan structure", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: null,
      touchedPaths: ["src/created.ts"],
    });

    expect(result.scope.comparison).toBe("WITHIN_SCOPE");
    expect(result.createEvidence).toEqual({
      state: "NOT_EVALUATED",
      reasonCode: "PLAN_STRUCTURE_UNAVAILABLE",
    });
  });

  it("does not evaluate Create evidence when the Plan has no Create declarations", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure([]),
      touchedPaths: ["src/changed.ts"],
    });

    expect(result.createEvidence).toEqual({
      state: "NOT_EVALUATED",
      reasonCode: "NO_CREATE_DECLARATIONS",
    });
  });

  it("returns UNKNOWN for unavailable Git comparison", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/created.ts"]),
      gitReason: "HEAD_CHANGED",
    });

    expect(result.scope).toEqual({
      state: "UNKNOWN",
      comparison: "UNKNOWN",
      reasonCode: "HEAD_CHANGED",
    });
    expect(result.createEvidence).toEqual({
      state: "UNKNOWN",
      reasonCode: "HEAD_CHANGED",
    });
  });

  it("bounds each path sample independently and reports exact omitted counts", () => {
    const create = Array.from({ length: 7 }, (_, index) => `src/file-${index}.ts`);
    const result = build({
      planPath,
      planScope: ["allowed.ts"],
      planStructure: structure(create),
      touchedPaths: create.slice(0, 6),
    });

    expect(result.scope).toMatchObject({
      comparison: "OUTSIDE_SCOPE",
      outsidePaths: ["src/file-0.ts", "src/file-1.ts", "src/file-2.ts", "src/file-3.ts", "src/file-4.ts"],
      outsidePathsOmitted: 1,
    });
    expect(result.createEvidence).toEqual({
      state: "EVALUATED",
      deltaObservedPaths: ["src/file-0.ts", "src/file-1.ts", "src/file-2.ts", "src/file-3.ts", "src/file-4.ts"],
      deltaObservedPathsOmitted: 1,
      noDeltaObservedPaths: ["src/file-6.ts"],
      noDeltaObservedPathsOmitted: 0,
    });
  });

  it("returns immutable observation results", () => {
    const result = build({
      planPath,
      planScope: ["src/**"],
      planStructure: structure(["src/created.ts"]),
      touchedPaths: ["outside/file.ts"],
    });

    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.scope)).toBe(true);
    expect(Object.isFrozen(result.scope.outsidePaths)).toBe(true);
    expect(Object.isFrozen(result.createEvidence)).toBe(true);
    if (result.createEvidence.state === "EVALUATED") {
      expect(Object.isFrozen(result.createEvidence.deltaObservedPaths)).toBe(true);
      expect(Object.isFrozen(result.createEvidence.noDeltaObservedPaths)).toBe(true);
    }
  });
});
