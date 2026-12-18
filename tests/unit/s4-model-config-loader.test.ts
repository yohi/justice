import { describe, expect, it } from "vitest";
import {
  loadConfig,
  loadConfigWithRoot,
  readConfigRevision,
  readConfigRevisionWithRoot,
  rootStatusOf,
  type ConfigReadPort,
  type ReadResult,
} from "../../src/runtime/s4-model-config/loader";
import type { VerifiedRootTag } from "../../src/core/s4-model-config/project-root";

const enc = (s: string) => new TextEncoder().encode(s);
const absent: ReadResult = { kind: "absent" };
const present = (s: string | Uint8Array): ReadResult => ({ kind: "present", bytes: typeof s === "string" ? enc(s) : s });
const port = (g: ReadResult, p: ReadResult = absent): ConfigReadPort => ({
  read: async (scope) => (scope === "global" ? g : p),
});
const VALID = '{"schemaVersion":1}';
const reasonOf = async (g: ReadResult, p: ReadResult = absent, legacy = false) => {
  const r = await loadConfig(port(g, p), legacy);
  return r.ok ? "OK" : r.reason;
};

describe("loadConfig", () => {
  const unreadableGlobalPort = port({ kind: "unavailable", reason: "READ_UNAVAILABLE" });
  const absentBothPort = port(absent, absent);
  const validGlobalPort = port(present(VALID), absent);

  it("does_not_treat_unreadable_as_absent", async () => {
    const r = await loadConfig(unreadableGlobalPort, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("READ_UNAVAILABLE");
    expect((await loadConfig(unreadableGlobalPort, false)).ok).toBe(false);
    expect(await reasonOf(absent, { kind: "unavailable", reason: "ROOT_UNVERIFIED" })).toBe("ROOT_UNVERIFIED");
  });

  it("both absent delegates to legacy regardless of legacySpecified", async () => {
    expect(await loadConfig(absentBothPort, true)).toEqual({ ok: true, value: { kind: "legacy" } });
    expect(await loadConfig(absentBothPort, false)).toEqual({ ok: true, value: { kind: "legacy" } });
  });

  it("rejects mixed format", async () => {
    const r = await loadConfig(validGlobalPort, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("MIXED_FORMAT");
    expect(await reasonOf(absent, present(VALID), true)).toBe("MIXED_FORMAT");
  });

  it("loads modern layers with revisions", async () => {
    const r = await loadConfig(port(present(VALID), present('{"schemaVersion":1,"activeProfile":"economy"}')), false);
    expect(r.ok).toBe(true);
    if (r.ok && r.value.kind === "modern") {
      expect(r.value.global?.schemaVersion).toBe(1);
      expect(r.value.project?.activeProfile).toBe("economy");
      expect(r.value.revision).toMatch(/^[0-9a-f]{64}$/);
      expect(r.value.globalRevision).toMatch(/^[0-9a-f]{64}$/);
      expect(r.value.projectRevision).toMatch(/^[0-9a-f]{64}$/);
    } else throw new Error("expected modern");
  });

  it("accepts comments, trailing commas, one BOM", async () => {
    const text = '// c\n{ /* b */ "schemaVersion": 1, "modelAliases": { "a": { "models": ["p/m",], }, }, }\n';
    expect(await reasonOf(present(text))).toBe("OK");
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(VALID)]);
    expect(await reasonOf(present(bom))).toBe("OK");
    const bom2 = new Uint8Array([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, ...enc(VALID)]);
    expect(await reasonOf(present(bom2))).toBe("JSONC_SYNTAX");
  });

  it("rejects empty and whitespace-only; absent differs from empty", async () => {
    expect(await reasonOf(present(""))).toBe("JSONC_SYNTAX");
    expect(await reasonOf(present(" \n\t "))).toBe("JSONC_SYNTAX");
    expect(await reasonOf(present("// only comment\n"))).toBe("JSONC_SYNTAX");
    expect(await reasonOf(absent, present(""))).toBe("JSONC_SYNTAX");
  });

  it("rejects syntax errors and trailing garbage", async () => {
    expect(await reasonOf(present('{"schemaVersion":1'))).toBe("JSONC_SYNTAX");
    expect(await reasonOf(present('{"schemaVersion":1} x'))).toBe("JSONC_SYNTAX");
    expect(await reasonOf(present("{schemaVersion:1}"))).toBe("JSONC_SYNTAX");
  });

  it("rejects invalid UTF-8", async () => {
    expect(await reasonOf(present(new Uint8Array([0x7b, 0xff, 0x7d])))).toBe("INVALID_UTF8");
  });

  it("enforces 256 KiB", async () => {
    const pad = (n: number) => `{"schemaVersion":1}${" ".repeat(n)}`;
    const ok = pad(256 * 1024 - VALID.length);
    expect(enc(ok).length).toBe(256 * 1024);
    expect(await reasonOf(present(ok))).toBe("OK");
    expect(await reasonOf(present(ok + " "))).toBe("LIMIT_EXCEEDED");
  });

  it("detects duplicate keys incl. escape-equivalent and nested, allows across objects", async () => {
    expect(await reasonOf(present('{"schemaVersion":1,"schemaVersion":1}'))).toBe("DUPLICATE_KEY");
    expect(await reasonOf(present('{"schemaVersion":1,"\\u0073chemaVersion":1}'))).toBe("DUPLICATE_KEY");
    const nested = '{"schemaVersion":1,"modelAliases":{"a":{"model":"p/m","model":"p/n"}}}';
    expect(await reasonOf(present(nested))).toBe("DUPLICATE_KEY");
    const separate = '{"schemaVersion":1,"modelAliases":{"a":{"model":"p/m"},"b":{"model":"p/m"}}}';
    expect(await reasonOf(present(separate))).toBe("OK");
  });

  it("detects reserved keys before object conversion", async () => {
    expect(await reasonOf(present('{"schemaVersion":1,"__proto__":{}}'))).toBe("RESERVED_KEY");
    expect(await reasonOf(present('{"schemaVersion":1,"modelAliases":{"constructor":{"model":"p/m"}}}'))).toBe("RESERVED_KEY");
    expect(await reasonOf(present('{"schemaVersion":1,"agents":{"\\u0070rototype":{}}}'))).toBe("RESERVED_KEY");
  });

  it("enforces root depth 32/33 on raw text", async () => {
    const deep = (n: number) => `{"schemaVersion":1,"x":${"[".repeat(n - 1)}${"]".repeat(n - 1)}}`;
    // depth counted as root=1; "x" holds n-1 arrays, total depth n
    expect(await reasonOf(present(deep(32)))).toBe("INVALID_SCHEMA");
    expect(await reasonOf(present(deep(33)))).toBe("LIMIT_EXCEEDED");
  });

  it("maps schema failures and project policy", async () => {
    expect(await reasonOf(present('{"schemaVersion":2}'))).toBe("INVALID_SCHEMA");
    expect(await reasonOf(absent, present('{"schemaVersion":1,"policy":{}}'))).toBe("INVALID_SCHEMA");
  });

  it("revision is order/presence sensitive and unambiguous across layers", async () => {
    const rev = async (g: ReadResult, p: ReadResult) => {
      const r = await loadConfig(port(g, p), false);
      if (!r.ok || r.value.kind !== "modern") throw new Error("expected modern");
      return r.value;
    };
    const a = '{"schemaVersion":1}';
    const b = '{"schemaVersion":1,"activeProfile":"x"}';
    const gOnly = await rev(present(a), absent);
    const pOnly = await rev(absent, present(a));
    expect(gOnly.revision).not.toBe(pOnly.revision);
    const ab = await rev(present(a), present(b));
    const ba = await rev(present(b), present(a));
    expect(ab.revision).not.toBe(ba.revision);
    // whitespace-shifted concatenation must not collide
    const s1 = await rev(present(`${a} `), present(a));
    const s2 = await rev(present(a), present(` ${a}`));
    expect(s1.revision).not.toBe(s2.revision);
    const same = await rev(present(a), present(b));
    expect(same.revision).toBe(ab.revision);
  });

  it("does not leak raw paths in failures", async () => {
    const r = await loadConfig(port(present('{"schemaVersion":1,"/home/u/x":1}')), false);
    expect(JSON.stringify(r)).not.toContain("/home/u");
  });
});

describe("loadConfigWithRoot / readConfigRevisionWithRoot", () => {
  const tport = (g: ReadResult, p: ReadResult): ConfigReadPort => ({ read: async (s) => (s === "global" ? g : p) });
  const tagged = (root?: VerifiedRootTag): ReadResult => ({
    kind: "present",
    bytes: enc('{ "schemaVersion": 1 }'),
    ...(root ? { root } : {}),
  });
  const throwing: ConfigReadPort = {
    read: async () => {
      throw new Error("x");
    },
  };

  it("linked worktree with an unavailable project never loads Global alone", async () => {
    const r = await loadConfigWithRoot(
      tport(tagged("LINKED_WORKTREE"), { kind: "unavailable", reason: "READ_UNAVAILABLE", root: "LINKED_WORKTREE" }),
      false,
    );
    expect(r.result).toMatchObject({ ok: false, reason: "READ_UNAVAILABLE" });
    expect(r.root).toBe("LINKED_WORKTREE");
  });

  it("linked worktree with a verified-absent project loads Global only", async () => {
    const r = await loadConfigWithRoot(tport(tagged("LINKED_WORKTREE"), { kind: "absent", root: "LINKED_WORKTREE" }), false);
    expect(r.result.ok).toBe(true);
    expect(r.root).toBe("LINKED_WORKTREE");
  });

  it("root unverified is UNVERIFIED and fails as before", async () => {
    const u: ReadResult = { kind: "unavailable", reason: "ROOT_UNVERIFIED", root: "UNVERIFIED" };
    expect(await loadConfigWithRoot(tport(u, u), false)).toMatchObject({
      result: { ok: false, reason: "ROOT_UNVERIFIED" },
      root: "UNVERIFIED",
    });
  });

  it("untagged ports and thrown reads are UNKNOWN, never UNVERIFIED", async () => {
    expect((await loadConfigWithRoot(tport(tagged(), { kind: "absent" }), false)).root).toBe("UNKNOWN");
    expect((await loadConfigWithRoot(throwing, false)).root).toBe("UNKNOWN");
    expect((await readConfigRevisionWithRoot(throwing)).root).toBe("UNKNOWN");
  });

  it("mixed kinds are UNKNOWN; any UNVERIFIED wins", () => {
    expect(rootStatusOf(tagged("MAIN"), { kind: "absent", root: "LINKED_WORKTREE" })).toBe("UNKNOWN");
    expect(rootStatusOf(tagged("MAIN"), { kind: "absent", root: "UNVERIFIED" })).toBe("UNVERIFIED");
    expect(rootStatusOf(tagged("MAIN"), { kind: "absent", root: "MAIN" })).toBe("MAIN");
  });

  it("revision carries the same read's root", async () => {
    const r = await readConfigRevisionWithRoot(tport(tagged("MAIN"), { kind: "absent", root: "MAIN" }));
    expect(r.revision.state).toBe("PRESENT");
    expect(r.root).toBe("MAIN");
    const a = await readConfigRevisionWithRoot(tport({ kind: "absent", root: "MAIN" }, { kind: "absent", root: "MAIN" }));
    expect(a).toEqual({ revision: { state: "ABSENT" }, root: "MAIN" });
  });

  it("wrappers are unchanged", async () => {
    const ports = [
      tport(tagged("LINKED_WORKTREE"), { kind: "unavailable", reason: "READ_UNAVAILABLE", root: "LINKED_WORKTREE" }),
      tport(tagged("MAIN"), { kind: "absent", root: "MAIN" }),
      tport({ kind: "absent" }, { kind: "absent" }),
      throwing,
    ];
    for (const p of ports) {
      expect(await loadConfig(p, false)).toEqual((await loadConfigWithRoot(p, false)).result);
      expect(await readConfigRevision(p)).toEqual((await readConfigRevisionWithRoot(p)).revision);
    }
  });
});
