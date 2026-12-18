import { describe, expect, it } from "vitest";
import {
  PROJECT_ROOT_STATUSES,
  combineRootTags,
  parseGitPointer,
  toProjectRootStatus,
} from "../../src/core/s4-model-config/project-root";

describe("s4 model config project root vocabulary", () => {
  it("combineRootTags follows the pair rule", () => {
    expect(combineRootTags("UNVERIFIED", "MAIN")).toBe("UNVERIFIED");
    expect(combineRootTags("LINKED_WORKTREE", "UNVERIFIED")).toBe("UNVERIFIED");
    expect(combineRootTags("MAIN", "MAIN")).toBe("MAIN");
    expect(combineRootTags("LINKED_WORKTREE", "LINKED_WORKTREE")).toBe("LINKED_WORKTREE");
    expect(combineRootTags("MAIN", "LINKED_WORKTREE")).toBe("UNKNOWN");
    expect(combineRootTags(undefined, "UNVERIFIED")).toBe("UNVERIFIED");
    expect(combineRootTags("UNVERIFIED", undefined)).toBe("UNVERIFIED");
    expect(combineRootTags(undefined, "MAIN")).toBe("UNKNOWN");
    expect(combineRootTags(undefined, undefined)).toBe("UNKNOWN");
  });
  it("toProjectRootStatus never invents a verified value", () => {
    for (const v of PROJECT_ROOT_STATUSES) expect(toProjectRootStatus(v)).toBe(v);
    for (const v of [undefined, null, "main", "ROOT_UNVERIFIED", 1, {}]) expect(toProjectRootStatus(v)).toBe("UNKNOWN");
  });
  it("parseGitPointer accepts only the exact grammar", () => {
    const b = (s: string) => new TextEncoder().encode(s);
    expect(parseGitPointer(b("gitdir: /r/.git/worktrees/wt\n"), "gitfile")).toBe("/r/.git/worktrees/wt");
    expect(parseGitPointer(b("gitdir: ../r/.git/worktrees/wt"), "gitfile")).toBe("../r/.git/worktrees/wt");
    expect(parseGitPointer(b("../../wt/.git\n"), "line")).toBe("../../wt/.git");
    expect(parseGitPointer(b("\uFEFFgitdir: /r/.git/worktrees/wt\n"), "gitfile")).toBeUndefined();
    expect(parseGitPointer(b("\uFEFF../../wt/.git\n"), "line")).toBe("\uFEFF../../wt/.git");
    for (const bad of ["gitdir:/x\n", "GITDIR: /x", "gitdir: \n", "gitdir: /x\r\n", "gitdir: /x\n\n", "gitdir: /x\nmore", "gitdir: /x\0", ""])
      expect([bad, parseGitPointer(b(bad), "gitfile")]).toEqual([bad, undefined]);
    for (const bad of ["", "\n", "/x\r\n", "/x\n/y", "/x\0"]) expect([bad, parseGitPointer(b(bad), "line")]).toEqual([bad, undefined]);
    expect(parseGitPointer(new Uint8Array([0xff, 0xfe]), "line")).toBeUndefined();
  });
});
