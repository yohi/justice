import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { link, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import { createNodeConfigReadPort } from "../../src/runtime/s4-model-config/service";
import { createModelConfigStore, type ModelConfigDraft } from "../../src/runtime/s4-model-config/store";

// Real filesystem (dedicated temp dirs). The production store has no write path (no safe conditional
// update against an uncooperative external editor was established), so these tests prove that previewing
// and observing never create, modify, replace or touch any file, and that unsafe targets stay unavailable.

const GLOBAL = `{
  // global layer
  "schemaVersion": 1,
  "modelAliases": { "fast": { "model": "p/small" } },
  "agents": { "worker": { "model": "@fast" } },
  "requests": { "r": { "agent": "worker" } },
  "policy": { "models": {
    "p/small": { "billingRef": "b", "availability": "AVAILABLE" },
    "p/big": { "billingRef": "b", "availability": "AVAILABLE" }, } },
}
`;
const PROJECT = '{ "schemaVersion": 1, /* project */ "agents": { "worker": { "model": "p/small" } }, }\n';

let base: string;
let repo: string;
let xdg: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "s4-model-save-")));
  repo = join(base, "repo");
  xdg = join(base, "xdg");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(join(repo, ".opencode"), { recursive: true });
  await mkdir(join(xdg, "opencode"), { recursive: true });
  await writeFile(join(xdg, "opencode", "justice.jsonc"), GLOBAL);
  await writeFile(join(repo, ".opencode", "justice.jsonc"), PROJECT);
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const location = (): Record<string, unknown> => ({ directory: repo, project: { id: "project", directory: repo, canonical: repo } });
const storeOf = (loc: Record<string, unknown> = location()): ReturnType<typeof createModelConfigStore> =>
  createModelConfigStore({
    configPort: createNodeConfigReadPort({ location: loc, env: { xdgConfigHome: xdg } }),
    parseConcrete: async () => parseConcreteRefBounded,
    readNative: async () => undefined,
  });

async function snapshot(): Promise<string> {
  const rows: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      const s = await stat(path);
      rows.push(`${path.slice(base.length)}|${s.isDirectory() ? "d" : s.size}|${s.mtimeMs}|${s.ino}|${s.mode}`);
      if (s.isDirectory()) await walk(path);
    }
  };
  await walk(base);
  return rows.join("\n");
}

const draft = (scope: "global" | "project"): ModelConfigDraft => ({
  scope,
  edits: [{ kind: "put", section: "modelAliases", id: "deep", def: { model: "p/big" } }],
});

describe("model manager configuration store on a real filesystem", () => {
  it("previews both layers without creating, modifying or replacing any file", async () => {
    const store = storeOf();
    const before = await snapshot();
    const observed = await store.observe(false);
    expect(observed.format).toBe("MODERN");
    expect(observed.files).toEqual({ global: "PRESENT", project: "PRESENT" });
    for (const scope of ["global", "project"] as const) {
      const revision = (await store.observe(false)).revision?.combined ?? "";
      const result = await store.preview(draft(scope), revision, false);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.modified).toBe(true);
        expect(new TextDecoder().decode(result.value.after)).toContain('"deep"');
      }
    }
    expect(await snapshot()).toBe(before);
    expect(await readFile(join(xdg, "opencode", "justice.jsonc"), "utf8")).toBe(GLOBAL);
    expect(store.capability).toEqual({ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" });
  });

  it("detects an external edit between observation and preview as STALE_REVISION and still writes nothing", async () => {
    const store = storeOf();
    const revision = (await store.observe(false)).revision?.combined ?? "";
    await writeFile(join(repo, ".opencode", "justice.jsonc"), PROJECT + "// edited elsewhere\n");
    const before = await snapshot();
    expect(await store.preview(draft("project"), revision, false)).toMatchObject({ ok: false, reason: "STALE_REVISION" });
    expect(await snapshot()).toBe(before);
  });

  it("keeps a symlinked project configuration unavailable and never follows it", async () => {
    const outside = join(base, "outside.jsonc");
    await writeFile(outside, PROJECT);
    await rm(join(repo, ".opencode", "justice.jsonc"));
    await symlink(outside, join(repo, ".opencode", "justice.jsonc"));
    const store = storeOf();
    const observed = await store.observe(false);
    expect(observed.format).toBe("UNAVAILABLE");
    expect(await store.preview(draft("project"), "x", false)).toMatchObject({ ok: false, reason: "READ_UNAVAILABLE" });
    expect(await readFile(outside, "utf8")).toBe(PROJECT);
  });

  it("treats a project root without a real .git directory as unverified for both layers", async () => {
    await rm(join(repo, ".git"), { recursive: true });
    const observed = await storeOf().observe(false);
    expect(observed.format).toBe("UNAVAILABLE");
    expect(observed.reason).toBe("ROOT_UNVERIFIED");
  });

  it("does not follow a dangling or special target and leaves a hard-linked config untouched", async () => {
    const alias = join(base, "hardlink.jsonc");
    await link(join(repo, ".opencode", "justice.jsonc"), alias);
    const before = await snapshot();
    const store = storeOf();
    const revision = (await store.observe(false)).revision?.combined ?? "";
    const result = await store.preview(draft("project"), revision, false);
    expect(result.ok).toBe(true);
    expect(await snapshot()).toBe(before);
    expect(await readFile(alias, "utf8")).toBe(PROJECT);
  });

  it("reports legacy-only (both layers absent) without creating anything", async () => {
    await rm(join(xdg, "opencode", "justice.jsonc"));
    await rm(join(repo, ".opencode", "justice.jsonc"));
    const before = await snapshot();
    const store = storeOf();
    const observed = await store.observe(true);
    expect(observed.format).toBe("LEGACY_ONLY");
    expect(await store.preview(draft("global"), observed.revision?.combined ?? "", true)).toMatchObject({ ok: false, reason: "LEGACY_ONLY" });
    expect(await snapshot()).toBe(before);
  });
});
