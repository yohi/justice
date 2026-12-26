import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, it } from "vitest";
import { loadPolicySkill } from "../../src/runtime/delegation-policy-skill";

// Real-fs suite: inspects the bundled SKILL.md and resolves it from disk.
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
    "Omitting `model` from a Native `subagent` call is not consent",
    "S4 Subagent Routing ON for the current parent Session",
    "one valid `[justice:<Request ID>] ` marker",
    "the effective Native Agent configuration specifies a model",
    "The marker is a Request lookup key, not authorization",
    "real-LLM instruction adherence and usefulness are not guaranteed",
    "Mock Provider success is wiring evidence only",
    "only when the owner has told you S4 Subagent Routing is ON for this Session, or the current S4 guidance for this Session says it is ON",
    "An owner statement that Routing is OFF wins",
    "an ON line seen only in earlier context is not proof",
    "start `description` with `[justice:<Request ID>]` and one space",
    "you cannot turn Routing on",
    "re-delegation",
    "not an enforced permission",
  ])("contains %s", (phrase) => {
    expect(text).toContain(phrase);
  });
  it("has no absolute host path", () => {
    expect(text).not.toMatch(/\/home\/|\/Users\//);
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
});
