import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, it } from "vitest";
import { loadPolicySkill, parsePolicySkill } from "../../src/runtime/delegation-policy-skill";

const SKILL_PATH = new URL("../../skills/justice-delegation-policy/SKILL.md", import.meta.url);

describe("justice-delegation-policy SKILL.md", () => {
  const text = readFileSync(SKILL_PATH, "utf8");
  it.each([
    "Owner instructions come first",
    "override this skill",
    '"実行方式: subagent-driven"',
    "native",
    '"実行方式: auto"',
    "Spec compliance review",
    "code quality review",
    "separate purposes and verdicts",
    "no NEW review after",
    "Do not repeat review just because a new finding appeared",
    "Do not escalate to a higher-tier model",
    "does not mean delegation is impossible",
    "model on every dispatch",
    "providerID/modelID",
    "does not lift that rule",
    "do not guess",
    "do not silently omit",
    "ask the owner",
    "Omit `model` only when the owner allowed it",
    "re-delegation",
    "not an enforced permission",
  ])("contains %s", (phrase) => {
    expect(text).toContain(phrase);
  });
  it("has no absolute host path", () => {
    expect(text).not.toMatch(/\/home\/|\/Users\//);
  });
});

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

describe("loadPolicySkill", () => {
  it("resolves the repo file from the src/runtime module URL", async () => {
    const s = await loadPolicySkill(new URL("../../src/runtime/delegation-policy-skill.ts", import.meta.url).href);
    expect(s?.name).toBe("justice-delegation-policy");
    expect(isAbsolute(s?.path ?? "")).toBe(true);
    expect(s?.path.endsWith("skills/justice-delegation-policy/SKILL.md")).toBe(true);
    expect(s?.content).toContain("Owner instructions come first");
    expect(s?.content.startsWith("---")).toBe(false);
  });
  it("resolves from a dist/runtime-like module URL", async () => {
    const s = await loadPolicySkill(new URL("../../dist/runtime/delegation-map-plugin.js", import.meta.url).href);
    expect(s?.id).toBe("justice-delegation-policy");
  });
  it("returns undefined when nothing is readable", async () => {
    expect(await loadPolicySkill("file:///nonexistent-dir/a/b/c.js")).toBeUndefined();
  });
});
