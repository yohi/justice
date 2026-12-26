import { describe, expect, it, vi } from "vitest";
import { JOURNAL_SYMBOL } from "../../src/runtime/diagnostic-journal";
import { events, instance, move, traceLines, TREE, world } from "./diagnostic-trace-host";

vi.mock("../../src/runtime/daily-advisory-report", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/runtime/daily-advisory-report")>();
  return {
    ...original,
    createAdvisoryGitPort: (): ReturnType<typeof original.createAdvisoryGitPort> => ({
      snapshot: async () => ({ state: "UNAVAILABLE" }),
      readPlanFile: async () => null,
      worktreeRoot: async () => null,
    }),
  };
});

// This file must not enable diagnostics before the last test: it asserts that nothing is created.
describe("diagnostic trace off", () => {
  it.each([
    ["omitted", {}],
    ["disabled", { diagnostics: { enabled: false } }],
  ])("creates no shared property and prints no trace when %s", async (_name, options) => {
    const w = world();
    const h = await instance(w, { options });
    await h.send("justice-on");
    await h.send("justice-s4-on");
    await h.send("justice-s4-routing-on");
    await h.request();
    await h.toolAfter({ tool: "opencode_worktree_create", sessionID: w.root, status: "completed" });
    await move(w, TREE);
    expect(traceLines(await h.status())).toEqual([]);
    expect(Object.getOwnPropertySymbols(globalThis)).not.toContain(JOURNAL_SYMBOL);
    await h.cleanup();
  });

  it("keeps normal processing when the shared journal fails", async () => {
    const boom = (): never => {
      throw new Error("boom");
    };
    const impostor = { rev: 1 };
    const methods = ["open", "close", "context", "append", "read", "fail", "since", "digest"];
    for (const name of methods) Object.defineProperty(impostor, name, { value: boom });
    Object.defineProperty(globalThis, JOURNAL_SYMBOL, { value: impostor, configurable: true });
    const w = world();
    const h = await instance(w, { options: { diagnostics: { enabled: true } } });
    expect(await h.send("justice-s4-on")).toContain("ON applied");
    expect(await h.request()).toContain("- S4 Advisory: ON");
    const status = await h.status();
    expect(events(status)).toEqual([]);
    expect(status).not.toContain("boom");
    Reflect.deleteProperty(globalThis, JOURNAL_SYMBOL);
  });
});
