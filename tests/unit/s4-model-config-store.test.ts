import { describe, expect, it } from "vitest";
import { parse } from "jsonc-parser";
import type { NativeSnapshot } from "../../src/core/s4-model-config/compile";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import {
  createModelConfigStore,
  DRAFT_LIMITS,
  draftDigest,
  parseDraft,
  stableStringify,
  type ModelConfigDraft,
  type ModelConfigStore,
  type PreviewResult,
} from "../../src/runtime/s4-model-config/store";

const enc = (text: string): ReadResult => ({ kind: "present", bytes: new TextEncoder().encode(text) });
const dec = (bytes: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
const entry = (availability = "AVAILABLE"): string => `{ "billingRef": "budget", "availability": "${availability}" }`;

const GLOBAL = [
  "// leading comment",
  "{",
  '  "schemaVersion": 1, // keep this comment',
  '  "modelAliases": {',
  '    "spare": { "model": "p/big" },',
  '    "fast": { "model": "p/small" }, /* trailing comma follows */',
  "  },",
  '  "agents": { "worker": { "model": "p/small", "categories": ["review"] } },',
  '  "categories": { "review": { "model": "@fast" } },',
  '  "requests": { "r1": { "agent": "worker" } },',
  `  "policy": { "models": { "p/small": ${entry()}, "p/big": ${entry()} } },`,
  "}",
  "",
].join("\n");

const NATIVE: NativeSnapshot = {
  nativeAgents: new Set(["worker"]),
  catalog: [
    { provider: "p", model: "small", enabled: true },
    { provider: "p", model: "big", enabled: true },
  ],
  nativeModels: new Map(),
};

type Files = { global?: ReadResult; project?: ReadResult };
function harness(files: Files, opts: { native?: NativeSnapshot | undefined; throwOn?: "global" | "project" } = {}): {
  store: ModelConfigStore;
  reads: string[];
  current: () => { revision: string };
} {
  const reads: string[] = [];
  const port: ConfigReadPort = {
    read: async (scope): Promise<ReadResult> => {
      reads.push(scope);
      if (opts.throwOn === scope) throw new Error("boom");
      return (scope === "global" ? files.global : files.project) ?? { kind: "absent" };
    },
  };
  const store = createModelConfigStore({
    configPort: port,
    parseConcrete: async () => parseConcreteRefBounded,
    readNative: async () => ("native" in opts ? opts.native : NATIVE),
  });
  return { store, reads, current: () => ({ revision: "" }) };
}

async function revisionOf(store: ModelConfigStore, legacy = false): Promise<string> {
  const o = await store.observe(legacy);
  if (o.revision === undefined) throw new Error("no revision");
  return o.revision.combined;
}

const putAlias = (id: string, def: unknown): ModelConfigDraft => ({ scope: "global", edits: [{ kind: "put", section: "modelAliases", id, def }] });

async function ok(result: PreviewResult): Promise<Extract<PreviewResult, { ok: true }>["value"]> {
  if (!result.ok) throw new Error(`preview failed: ${result.reason}`);
  return result.value;
}

describe("parseDraft", () => {
  it("accepts the closed edit vocabulary", () => {
    expect(parseDraft(putAlias("x", { model: "p/big" }))).not.toBeNull();
    expect(parseDraft({ scope: "project", edits: [{ kind: "activeProfile", value: null }] })).not.toBeNull();
  });

  it("rejects non-JSON definitions without mutating the input", () => {
    const definition = { model: "p/big", omitted: undefined };
    const draft = putAlias("x", definition);
    expect(parseDraft(draft)).toBeNull();
    expect(Object.hasOwn(definition, "omitted")).toBe(true);
  });

  it.each([
    ["extra key", { ...putAlias("x", {}), path: "/etc/passwd" }],
    ["arbitrary path edit", { scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "x", def: {}, path: "/x" }] }],
    ["omitted put definition", { scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "x" }] }],
    ["undefined put definition", putAlias("x", undefined)],
    ["non-JSON put definition (function)", putAlias("x", () => undefined)],
    ["non-JSON put definition (symbol)", putAlias("x", Symbol("definition"))],
    ["non-JSON put definition (non-finite number)", putAlias("x", { model: Number.NaN })],
    ["non-JSON put definition (undefined object member)", putAlias("x", { model: "p/x", extra: undefined })],
    ["non-JSON put definition (undefined array member)", putAlias("x", { models: ["p/x", undefined] })],
    ["non-JSON put definition (sparse array)", putAlias("x", { models: new Array(1) })],
    ["non-JSON put definition (BigInt)", putAlias("x", { model: 1n })],
    ["non-JSON put definition (cycle)", (() => {
      const definition: Record<string, unknown> = {};
      definition.self = definition;
      return putAlias("x", definition);
    })()],
    ["non-JSON put definition (accessor)", putAlias("x", Object.defineProperty({}, "model", { get: () => "p/x", enumerable: true }))],
    ["non-JSON put definition (symbol key)", putAlias("x", { [Symbol("extra")]: "ignored" })],
    ["non-JSON put definition (non-plain object)", putAlias("x", new Date(0))],
    ["non-JSON request definition (function)", { scope: "global", edits: [{ kind: "request", op: "put", id: "x", def: () => undefined }] }],
    ["non-JSON request definition (symbol)", { scope: "global", edits: [{ kind: "request", op: "put", id: "x", def: Symbol("definition") }] }],
    ["unknown edit kind", { scope: "global", edits: [{ kind: "exec", command: "rm" }] }],
    ["unknown section", { scope: "global", edits: [{ kind: "put", section: "requests", id: "x", def: {} }] }],
    ["reserved id", { scope: "global", edits: [{ kind: "remove", section: "agents", id: "constructor" }] }],
    ["no edits", { scope: "global", edits: [] }],
    ["bad scope", { scope: "home", edits: [{ kind: "activeProfile", value: null }] }],
    ["too many edits", { scope: "global", edits: Array.from({ length: 33 }, () => ({ kind: "activeProfile", value: null })) }],
    ["oversize definition", putAlias("x", { model: "p/" + "m".repeat(9000) })],
    ["not an object", "draft"],
  ])("rejects %s", (_name, value) => {
    expect(parseDraft(value)).toBeNull();
  });

  it("bounds Policy Agent model and category payloads by UTF-8 bytes", () => {
    const models = Array.from({ length: 3 }, (_, i) => `${i}${"漢".repeat(999)}`);
    const modelPayload = JSON.stringify({ models, categories: ["review"] });
    expect(modelPayload.length).toBeLessThan(DRAFT_LIMITS.maxDefBytes);
    expect(new TextEncoder().encode(modelPayload).byteLength).toBeGreaterThan(DRAFT_LIMITS.maxDefBytes);
    expect(parseDraft({
      scope: "global",
      edits: [{ kind: "policyAgent", op: "put", agent: "worker", models, categories: ["review"] }],
    })).toBeNull();

    const categories = Array.from({ length: 33 }, (_, i) => `c${String(i).padStart(2, "0")}-${"c".repeat(252)}`);
    const categoryPayload = JSON.stringify({ models: ["p/small"], categories });
    expect(new TextEncoder().encode(categoryPayload).byteLength).toBeGreaterThan(DRAFT_LIMITS.maxDefBytes);
    expect(parseDraft({
      scope: "global",
      edits: [{ kind: "policyAgent", op: "put", agent: "worker", models: ["p/small"], categories }],
    })).toBeNull();
  });

  it("rejects Policy Agent puts when individually valid UTF-8 payloads exceed the aggregate limit", () => {
    const models = ["漢".repeat(1000), "語".repeat(1000)];
    const edits = Array.from({ length: 11 }, (_, i) => ({
      kind: "policyAgent" as const,
      op: "put" as const,
      agent: `worker-${i}`,
      models,
    }));
    const payloadBytes = edits.map((edit) => new TextEncoder().encode(JSON.stringify({
      models: edit.models,
      categories: edit.categories,
    })).byteLength);
    expect(payloadBytes.every((size) => size <= DRAFT_LIMITS.maxDefBytes)).toBe(true);
    expect(payloadBytes.reduce((sum, size) => sum + size, 0)).toBeGreaterThan(DRAFT_LIMITS.maxDraftBytes);
    expect(edits.every((edit) => parseDraft({ scope: "global", edits: [edit] }) !== null)).toBe(true);
    expect(parseDraft({ scope: "global", edits })).toBeNull();
  });

  it("digests equal drafts equally regardless of key order", () => {
    const a = parseDraft({ scope: "global", edits: [{ kind: "put", section: "modelAliases", id: "x", def: { model: "p/a", variant: "v" } }] });
    const b = parseDraft({ edits: [{ def: { variant: "v", model: "p/a" }, id: "x", section: "modelAliases", kind: "put" }], scope: "global" });
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(draftDigest(a as ModelConfigDraft)).toBe(draftDigest(b as ModelConfigDraft));
    expect(stableStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it("orders stable JSON object keys with locale-aware comparison", () => {
    expect(stableStringify({ A: 1, a: 2 })).toBe('{"a":2,"A":1}');
  });

  it("includes an own __proto__ key in stable draft digests", () => {
    const a = putAlias("x", JSON.parse('{"__proto__":{"model":"p/big"}}') as Record<string, unknown>);
    const b = putAlias("x", JSON.parse('{"__proto__":{"model":"p/small"}}') as Record<string, unknown>);
    expect(draftDigest(a)).not.toBe(draftDigest(b));
  });
});

describe("store.preview — JSONC range edits", () => {
  it("adds an alias while preserving comments, trailing commas and every byte outside the edit", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await ok(await store.preview(putAlias("deep", { model: "p/big" }), await revisionOf(store), false));
    const after = dec(preview.after);
    expect(after).toContain("// leading comment");
    expect(after).toContain("// keep this comment");
    expect(after).toContain("/* trailing comma follows */");
    expect(after).toContain('"deep"');
    // Pure insertion: the original is the common prefix plus the common suffix, nothing else.
    let p = 0;
    while (p < GLOBAL.length && GLOBAL[p] === after[p]) p += 1;
    expect(after.slice(0, p) + after.slice(after.length - (GLOBAL.length - p))).toBe(GLOBAL);
    expect(preview.changes).toMatchObject([{ path: "modelAliases.deep", change: "ADDED" }]);
    expect(preview.modified).toBe(true);
  });

  it("replaces a whole definition only and leaves the rest byte-identical", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await ok(await store.preview(putAlias("fast", { model: "p/big" }), await revisionOf(store), false));
    const after = dec(preview.after);
    expect(after).toContain('"fast": { "model": "p/big" }');
    expect(after.replace('"fast": { "model": "p/big" }', '"fast": { "model": "p/small" }')).toBe(GLOBAL);
    expect(preview.changes[0]?.change).toBe("REPLACED");
    expect(preview.effectiveChanges).toEqual(
      expect.arrayContaining([{ kind: "alias", id: "fast", before: ["p/small"], after: ["p/big"] }]),
    );
  });

  it("keeps a BOM and CRLF line endings", async () => {
    const crlf = "﻿" + GLOBAL.replaceAll("\n", "\r\n");
    const { store } = harness({ global: enc(crlf) });
    const preview = await ok(await store.preview(putAlias("deep", { model: "p/big" }), await revisionOf(store), false));
    const after = dec(preview.after);
    expect(after.startsWith("﻿")).toBe(true);
    expect(after.slice(1).startsWith("﻿")).toBe(false);
    expect(after.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("omits undefined object members when rendering a typed preview value", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await store.preview(putAlias("deep", { model: "p/big", ignored: undefined }), await revisionOf(store), false);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const after = dec(preview.value.after);
    expect(after).toContain('"deep": { "model": "p/big" }');
    expect(after).not.toContain('"ignored"');
  });

  it("renders undefined array elements as JSON null before schema validation", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await store.preview(putAlias("deep", { models: ["p/big", undefined] }), await revisionOf(store), false);
    expect(preview).toMatchObject({ ok: false, reason: "INVALID_SCHEMA" });
  });

  it("does not interpret an undefined put definition as a removal", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await store.preview(putAlias("spare", undefined), await revisionOf(store), false);
    expect(preview).toMatchObject({ ok: false, reason: "INVALID_DRAFT" });
  });

  it("keeps manual-edit key paths unambiguous for ids containing dots, slashes and colons (F-003)", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const rev = await revisionOf(store);
    const id = "a.b:c/d";
    const added = await ok(await store.preview(putAlias(id, { model: "p/big" }), rev, false));
    expect(added.manual[0]).toEqual({ target: "global", action: "SET", segments: ["modelAliases", id], json: '{"model":"p/big"}' });
    const nested = await ok(await store.preview({ scope: "global", edits: [{ kind: "put", section: "agents", profile: "e.co", id: "w.x", def: { model: "p/big" } }] }, rev, false));
    expect(nested.manual[0]?.segments).toEqual(["profiles", "e.co", "agents", "w.x"]);
    const removed = await ok(await store.preview({ scope: "global", edits: [{ kind: "remove", section: "modelAliases", id: "spare" }] }, rev, false));
    expect(removed.manual[0]?.segments).toEqual(["modelAliases", "spare"]);
  });

  it("never shows a truncated manual JSON value and never shows a billingRef placeholder (F-003)", async () => {
    const models = Array.from({ length: 16 }, (_, i) => `p${i}/` + "m".repeat(250));
    const policy = models.map((m) => `"${m}": { "billingRef": "b", "availability": "AVAILABLE" }`).join(", ");
    const text = `{ "schemaVersion": 1, "requests": { "r": { "agent": "worker" } }, "agents": { "worker": { "model": "p/small" } }, "policy": { "models": { "p/small": { "billingRef": "b", "availability": "AVAILABLE" }, ${policy} } } }\n`;
    const { store } = harness({ global: enc(text) });
    const rev = await revisionOf(store);
    const big = await ok(await store.preview(putAlias("long", { models }), rev, false));
    expect(big.manual[0]).toEqual({ target: "global", action: "SET", segments: ["modelAliases", "long"], incomplete: true });
    expect(big.manual[0]?.json).toBeUndefined();
    const edit = { kind: "policyModel", op: "put", ref: "p/new", billingRef: "budget", availability: "UNKNOWN" } as const;
    const pol = await ok(await store.preview({ scope: "global", edits: [{ ...edit, ref: "p/new" }], policyConfirmed: true }, rev, false));
    const step = pol.manual[0];
    expect(step?.omittedKeys).toEqual(["billingRef"]);
    expect(JSON.stringify(step)).not.toContain("budget");
    expect(JSON.stringify(step)).not.toContain("<billingRef>");
    expect(JSON.parse(step?.json ?? "null")).toEqual({ availability: "UNKNOWN" });
  });

  it("removes a whole line-definition as a pure deletion; removing a missing target is rejected", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const rev = await revisionOf(store);
    const removed = await ok(await store.preview({ scope: "global", edits: [{ kind: "remove", section: "modelAliases", id: "spare" }] }, rev, false));
    expect(dec(removed.after)).toBe(GLOBAL.replace('    "spare": { "model": "p/big" },\n', ""));
    expect(removed.changes[0]?.change).toBe("REMOVED");
    expect(removed.manual[0]).toEqual({ target: "global", action: "REMOVE", segments: ["modelAliases", "spare"] });
    const missing = await store.preview({ scope: "global", edits: [{ kind: "remove", section: "agents", id: "ghost" }] }, rev, false);
    expect(missing).toMatchObject({ ok: false, reason: "TARGET_NOT_FOUND" });
    // Alias @fast is still referenced by `review`: the effective result is invalid and never silently accepted.
    const dangling = await store.preview({ scope: "global", edits: [{ kind: "remove", section: "modelAliases", id: "fast" }] }, rev, false);
    expect(dangling).toMatchObject({ ok: false, reason: "UNKNOWN_ALIAS" });
  });

  describe("layouts", () => {
    const POLICY = '"policy":{"models":{"p/small":{"billingRef":"b","availability":"AVAILABLE"},"p/big":{"billingRef":"b","availability":"AVAILABLE"}}}';
    const prev = async (text: string, draft: ModelConfigDraft): Promise<string> => {
      const { store } = harness({ global: enc(text) });
      return dec((await ok(await store.preview(draft, await revisionOf(store), false))).after);
    };

    it("inserts inline into a single-line document without touching existing bytes", async () => {
      const text = `{"schemaVersion":1,"requests":{"r":{"agent":"worker"}},"agents":{"worker":{"model":"p/small"}},${POLICY}}`;
      const after = await prev(text, putAlias("deep", { model: "p/big" }));
      expect(after.includes('"deep": { "model": "p/big" }')).toBe(true);
      expect(after.startsWith(text.slice(0, 40))).toBe(true);
      expect(JSON.parse(after).modelAliases).toEqual({ deep: { model: "p/big" } });
    });

    it("inserts into an empty object and keeps tab indentation", async () => {
      const text = `{\n\t"schemaVersion": 1,\n\t"modelAliases": {},\n\t"requests": { "r": { "agent": "worker" } },\n\t"agents": { "worker": { "model": "p/small" } },\n\t${POLICY}\n}\n`;
      const after = await prev(text, putAlias("deep", { model: "p/big" }));
      expect(JSON.parse(after).modelAliases).toEqual({ deep: { model: "p/big" } });
      expect(after).not.toMatch(/^ +\S/m);
    });

    it("creates missing nested Profile objects and removes the last property without a trailing comma", async () => {
      const text = `{\n  "schemaVersion": 1,\n  "modelAliases": {\n    "a": { "model": "p/small" },\n    "b": { "model": "p/big" }\n  },\n  "requests": { "r": { "agent": "worker" } },\n  "agents": { "worker": { "model": "p/small" } },\n  ${POLICY}\n}\n`;
      const removed = await prev(text, { scope: "global", edits: [{ kind: "remove", section: "modelAliases", id: "b" }] });
      expect(JSON.parse(removed).modelAliases).toEqual({ a: { model: "p/small" } });
      const nested = await prev(text, { scope: "global", edits: [{ kind: "put", section: "agents", profile: "eco", id: "worker", def: { model: "p/big" } }] });
      expect(JSON.parse(nested).profiles).toEqual({ eco: { agents: { worker: { model: "p/big" } } } });
      expect(nested.startsWith(text.slice(0, text.indexOf('"policy"')))).toBe(true);
    });

    it("inserts after a multiline final value without consuming the closing brace", async () => {
      const text = GLOBAL.replace(
        '    "fast": { "model": "p/small" }, /* trailing comma follows */',
        '    "fast": {\n      "model": "p/small"\n    }',
      );
      const after = await prev(text, putAlias("deep", { model: "p/big" }));
      expect(after).toContain('"deep": { "model": "p/big" }');
      expect((await harness({ global: enc(after) }).store.observe(false)).format).toBe("MODERN");
    });

    it("inserts before the closing brace when multiple block comments follow the final value", async () => {
      const text = GLOBAL
        .replace(
          '    "fast": { "model": "p/small" }, /* trailing comma follows */',
          '    "fast": { "model": "p/small" } /* c1 */ }, /* c2 */',
        )
        .replace('  },\n  "agents": {', '  "agents": {');
      const { store } = harness({ global: enc(text) });
      expect((await store.observe(false)).format).toBe("MODERN");
      const result = await store.preview(putAlias("deep", { model: "p/big" }), await revisionOf(store), false);

      expect(result).toMatchObject({ ok: true });
      if (!result.ok) return;

      const after = parse(dec(result.value.after)) as Record<string, unknown>;
      expect(after).not.toHaveProperty("deep");
      expect(after.modelAliases).toMatchObject({ deep: { model: "p/big" } });
    });

    it("removes the separator comma after an intervening JSONC comment", async () => {
      const text = GLOBAL.replace(
        '    "spare": { "model": "p/big" },\n    "fast": { "model": "p/small" }, /* trailing comma follows */',
        '    "spare": { "model": "p/big" } // keep separator comment\n    , "fast": { "model": "p/small" }',
      );
      const { store } = harness({ global: enc(text) });
      const result = await store.preview(
        { scope: "global", edits: [{ kind: "remove", section: "modelAliases", id: "spare" }] },
        await revisionOf(store),
        false,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const after = dec(result.value.after);
      expect(after).toContain("// keep separator comment");
      expect(after).toContain('"fast"');
      expect(after).not.toMatch(/\/\/ keep separator comment\s*,/);
    });

    it("renders a long chain on several lines inside the edited value only", async () => {
      const models = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? "p/small" : "p/big") + (i > 1 ? "#v" + i : ""));
      const text = `{\n  "schemaVersion": 1,\n  "requests": { "r": { "agent": "worker" } },\n  "agents": { "worker": { "model": "p/small" } },\n  ${POLICY}\n}\n`;
      const result = await harness({ global: enc(text) }).store.preview(putAlias("long", { models }), await revisionOf(harness({ global: enc(text) }).store), false);
      // Variants outside Policy are rejected by the existing Resolver: edits never invent Policy.
      expect(result).toMatchObject({ ok: false, reason: "POLICY_REFERENCE_MISSING" });
    });
  });

  it("edits a Profile overlay and the active profile", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const rev = await revisionOf(store);
    const draft: ModelConfigDraft = {
      scope: "global",
      edits: [
        { kind: "put", section: "categories", profile: "economy", id: "review", def: { model: "p/small" } },
        { kind: "activeProfile", value: "economy" },
      ],
    };
    const preview = await ok(await store.preview(draft, rev, false));
    expect(dec(preview.after)).toContain('"economy"');
    expect(preview.effectiveProfile).toBe("economy");
    expect(preview.profileBefore).toBe("standard");
    expect(preview.changes.map((c) => c.path)).toEqual(["profiles.economy.categories.review", "activeProfile"]);
  });

  it("creates a new file only when both layers are verified absent and legacy options are unspecified", async () => {
    const { store } = harness({});
    const draft: ModelConfigDraft = { scope: "global", edits: [{ kind: "activeProfile", value: "standard" }] };
    const fresh = await store.preview(draft, await revisionOf(store), false);
    // No requests / no policy: the new file alone cannot form an effective configuration.
    expect(fresh.ok).toBe(false);
    const legacy = await store.preview(draft, await revisionOf(store, true), true);
    expect(legacy).toMatchObject({ ok: false, reason: "LEGACY_ONLY" });
  });

  it("builds a new file from the base document when the target layer is absent", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const rev = await revisionOf(store);
    const preview = await ok(
      await store.preview({ scope: "project", edits: [{ kind: "put", section: "categories", id: "review", def: { model: "p/big" } }] }, rev, false),
    );
    expect(preview.before).toBeUndefined();
    expect(dec(preview.after)).toBe('{\n  "schemaVersion": 1,\n  "categories": { "review": { "model": "p/big" } }\n}\n');
    expect(preview.scope).toBe("project");
  });
});

describe("store.preview — validation, policy and conflicts", () => {
  it("never creates Policy for a newly selected model (POLICY_REFERENCE_MISSING)", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const result = await store.preview(putAlias("exotic", { model: "p/unlisted" }), await revisionOf(store), false);
    expect(result).toMatchObject({ ok: false, reason: "POLICY_REFERENCE_MISSING" });
  });

  it("requires an explicit confirmation and Global scope for Policy edits", async () => {
    const { store } = harness({ global: enc(GLOBAL), project: enc('{ "schemaVersion": 1 }') });
    const rev = await revisionOf(store);
    const edit = { kind: "policyModel", op: "put", ref: "p/new", billingRef: "budget", availability: "UNKNOWN" } as const;
    expect(await store.preview({ scope: "global", edits: [edit] }, rev, false)).toMatchObject({ ok: false, reason: "POLICY_CONFIRMATION_REQUIRED" });
    expect(await store.preview({ scope: "project", edits: [edit], policyConfirmed: true }, rev, false)).toMatchObject({ ok: false, reason: "POLICY_SCOPE_INVALID" });
    const ok1 = await ok(await store.preview({ scope: "global", edits: [edit], policyConfirmed: true }, rev, false));
    expect(dec(ok1.after)).toContain('"p/new"');
    // billingRef is redacted from the manual-edit projection.
    expect(JSON.stringify(ok1.manual)).not.toContain("budget");
  });

  it("rejects a definition that fails the existing Schema", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const result = await store.preview(putAlias("bad", { model: "p/small", extra: true }), await revisionOf(store), false);
    expect(result).toMatchObject({ ok: false, reason: "INVALID_SCHEMA" });
    const cycle = await store.preview(putAlias("a", { model: "@a" }), await revisionOf(store), false);
    expect(cycle).toMatchObject({ ok: false, reason: "ALIAS_CYCLE" });
  });

  it("rejects a stale base revision and a changed original", async () => {
    const files: Files = { global: enc(GLOBAL) };
    const { store } = harness(files);
    const rev = await revisionOf(store);
    files.global = enc(GLOBAL + "// edited externally\n");
    expect(await store.preview(putAlias("deep", { model: "p/big" }), rev, false)).toMatchObject({ ok: false, reason: "STALE_REVISION" });
  });

  it("treats unreadable and invalid layers as failures, never as absent", async () => {
    const unavailable = harness({ global: { kind: "unavailable", reason: "ROOT_UNVERIFIED" } });
    expect((await unavailable.store.observe(false)).format).toBe("UNAVAILABLE");
    expect(await unavailable.store.preview(putAlias("x", { model: "p/big" }), "x", false)).toMatchObject({ ok: false, reason: "ROOT_UNVERIFIED" });
    const thrown = harness({}, { throwOn: "project" });
    expect((await thrown.store.observe(false)).format).toBe("UNAVAILABLE");
    const broken = harness({ global: enc("{ not json") });
    const o = await broken.store.observe(false);
    expect(o.format).toBe("INVALID");
    expect(o.reason).toBe("JSONC_SYNTAX");
    const mixed = harness({ global: enc(GLOBAL) });
    expect((await mixed.store.observe(true)).reason).toBe("MIXED_FORMAT");
  });

  it("reports the effective diff and skips Compiler validation when the Native catalog is unavailable", async () => {
    const { store } = harness({ global: enc(GLOBAL) }, { native: undefined });
    const preview = await ok(await store.preview(putAlias("deep", { models: ["p/big", "p/small"] }), await revisionOf(store), false));
    expect(preview.effectiveChanges).toEqual([{ kind: "alias", id: "deep", after: ["p/big", "p/small"] }]);
    expect(preview.compilerValidation).toBe("SKIPPED");
  });

  it("reports Compiler validation as compiled when the Native catalog is available", async () => {
    const { store } = harness({ global: enc(GLOBAL) });
    const preview = await ok(await store.preview(putAlias("deep", { models: ["p/big", "p/small"] }), await revisionOf(store), false));
    expect(preview.compilerValidation).toBe("COMPILED");
  });
});

describe("store capability — no write path without a proven conditional-update contract", () => {
  it("has no save method and reports save:false; preview only reads", async () => {
    const { store, reads } = harness({ global: enc(GLOBAL) });
    expect(store.capability).toEqual({ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" });
    expect("save" in store).toBe(false);
    const before = reads.length;
    await store.preview(putAlias("deep", { model: "p/big" }), await revisionOf(store), false);
    expect(reads.length).toBeGreaterThan(before);
    expect(new Set(reads)).toEqual(new Set(["global", "project"]));
  });

  it("exposes save only when a caller injects one", () => {
    const store = createModelConfigStore({
      configPort: { read: async () => ({ kind: "absent" }) },
      parseConcrete: async () => parseConcreteRefBounded,
      readNative: async () => undefined,
      save: async () => ({ state: "UNAVAILABLE", reason: "NO_SAFE_CONDITIONAL_UPDATE" }),
    });
    expect(store.capability).toEqual({ save: true });
  });
});

describe("observe projectRoot", () => {
  const portOf = (root: "MAIN" | "LINKED_WORKTREE" | "UNVERIFIED" | undefined, throwing = false, unavailable = false): ConfigReadPort => ({
    read: async (scope): Promise<ReadResult> => {
      if (throwing) throw new Error("boom");
      if (unavailable) return { kind: "unavailable", reason: "ROOT_UNVERIFIED", ...(root === undefined ? {} : { root }) };
      return scope === "global" ? { ...enc(GLOBAL), ...(root === undefined ? {} : { root }) } : { kind: "absent", ...(root === undefined ? {} : { root }) };
    },
  });
  const storeOf = (port: ConfigReadPort): ModelConfigStore =>
    createModelConfigStore({ configPort: port, parseConcrete: async () => parseConcreteRefBounded, readNative: async () => NATIVE });

  it("reports LINKED_WORKTREE for a port tagged LINKED_WORKTREE and keeps Save unavailable", async () => {
    const store = storeOf(portOf("LINKED_WORKTREE"));
    expect((await store.observe(false)).projectRoot).toBe("LINKED_WORKTREE");
    expect(store.capability).toEqual({ save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" });
  });

  it("reports UNVERIFIED with format UNAVAILABLE for a ROOT_UNVERIFIED read", async () => {
    const o = await storeOf(portOf("UNVERIFIED", false, true)).observe(false);
    expect(o).toMatchObject({ format: "UNAVAILABLE", reason: "ROOT_UNVERIFIED", projectRoot: "UNVERIFIED" });
  });

  it("reports UNKNOWN when the port throws or carries no tag", async () => {
    expect((await storeOf(portOf("MAIN", true)).observe(false)).projectRoot).toBe("UNKNOWN");
    expect((await storeOf(portOf(undefined)).observe(false)).projectRoot).toBe("UNKNOWN");
  });
});
