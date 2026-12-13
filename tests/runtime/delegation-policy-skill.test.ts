import { beforeEach, describe, expect, it, vi } from "vitest";

const readFileMock = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", () => ({ readFile: readFileMock }));

import { loadPolicySkill, parsePolicySkill } from "../../src/runtime/delegation-policy-skill";

describe("parsePolicySkill", () => {
  it("returns undefined without front matter", () => {
    expect(parsePolicySkill("# no front matter", "/x/SKILL.md")).toBeUndefined();
  });
  it("returns undefined when name or description is missing", () => {
    expect(parsePolicySkill("---\nname: a\n---\nbody", "/x")).toBeUndefined();
    expect(parsePolicySkill("---\ndescription: d\n---\nbody", "/x")).toBeUndefined();
  });
  it("parses front matter and strips it from content", () => {
    const s = parsePolicySkill("---\nname: n\ndescription: d e\n---\nbody\n", "/x/SKILL.md");
    expect(s).toEqual({ id: "justice-delegation-policy", name: "n", description: "d e", path: "/x/SKILL.md", content: "body\n" });
  });
});

describe("loadPolicySkill (mocked I/O)", () => {
  beforeEach(() => { readFileMock.mockReset(); });
  const VALID = "---\nname: n\ndescription: d\n---\nbody\n";
  it("returns undefined when nothing is readable", async () => {
    readFileMock.mockImplementation(() => { throw new Error("ENOENT"); });
    expect(await loadPolicySkill("file:///nonexistent-dir/a/b/c.js")).toBeUndefined();
    expect(readFileMock).toHaveBeenCalledTimes(2);
  });
  it("tries ../skills first, then ../../skills, and the first readable candidate wins", async () => {
    readFileMock.mockImplementationOnce(() => { throw new Error("ENOENT"); }).mockResolvedValueOnce(VALID);
    const s = await loadPolicySkill("file:///pkg/dist/runtime/x.js");
    expect(readFileMock.mock.calls.map((c) => c[0])).toEqual([
      "/pkg/dist/skills/justice-delegation-policy/SKILL.md",
      "/pkg/skills/justice-delegation-policy/SKILL.md",
    ]);
    expect(s?.path).toBe("/pkg/skills/justice-delegation-policy/SKILL.md");
    expect(s?.content).toBe("body\n");
  });
  it("skips a candidate whose content has no valid front matter", async () => {
    readFileMock.mockResolvedValueOnce("# no front matter").mockResolvedValueOnce(VALID);
    expect((await loadPolicySkill("file:///pkg/dist/x.js"))?.name).toBe("n");
  });
});
