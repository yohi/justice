import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** Policy skill source consumed by the Delegation Map plugin. */
export type PolicySkillSource = Readonly<{
  id: "justice-delegation-policy";
  name: string;
  description: string;
  path: string;
  content: string;
}>;

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function readField(front: string, key: string): string | undefined {
  for (const raw of front.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const colon = line.indexOf(":");
    if (colon <= 0 || /^\s/.test(line)) continue;
    if (line.slice(0, colon).trim() !== key) continue;
    const value = line.slice(colon + 1).trim();
    return value.length > 0 ? value : undefined;
  }
  return undefined;
}

/** Parses a SKILL.md. Undefined without front matter, or without `name` / `description`. */
export function parsePolicySkill(markdown: string, absolutePath: string): PolicySkillSource | undefined {
  const match = FRONT_MATTER.exec(markdown);
  if (match === null) return undefined;
  const name = readField(match[1] ?? "", "name");
  const description = readField(match[1] ?? "", "description");
  if (name === undefined || description === undefined) return undefined;
  return { id: "justice-delegation-policy", name, description, path: absolutePath, content: match[2] ?? "" };
}

const RELATIVE_CANDIDATES = [
  "../skills/justice-delegation-policy/SKILL.md",
  "../../skills/justice-delegation-policy/SKILL.md",
] as const;

/** Loads the bundled skill relative to the module URL. First readable candidate wins; undefined on any failure. */
export async function loadPolicySkill(moduleUrl: string = import.meta.url): Promise<PolicySkillSource | undefined> {
  for (const relative of RELATIVE_CANDIDATES) {
    try {
      const path = fileURLToPath(new URL(relative, moduleUrl));
      const parsed = parsePolicySkill(await readFile(path, "utf8"), path);
      if (parsed !== undefined) return parsed;
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}
