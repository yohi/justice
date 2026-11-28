import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createJusticeV2Plugin, JUSTICE_PLUGIN_VERSION, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";

const mocks = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock("../../src/runtime/daily-superpowers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/runtime/daily-superpowers")>();
  return { ...actual, registerDailyAssurance: mocks.register };
});

type Cmd = { name: string; execute: (i: { sessionID: string; prompt: unknown; delivery: unknown }) => Promise<void> };

function harness(): {
  context: never;
  order: string[];
  shown: string[];
  commands: Map<string, Cmd>;
} {
  const order: string[] = [];
  const shown: string[] = [];
  const commands = new Map<string, Cmd>();
  const context = {
    location: { directory: "/nonexistent/justice-wiring" },
    tool: {
      transform: async (): Promise<{ dispose: () => Promise<void> }> => ({ dispose: async (): Promise<void> => void order.push("review") }),
      hook: async (): Promise<{ dispose: () => Promise<void> }> => ({ dispose: async (): Promise<void> => void order.push("advisory-hook") }),
    },
    session: { synthetic: async (i: { text: string }): Promise<void> => void shown.push(i.text) },
    command: {
      list: async (): Promise<{ data: never[] }> => ({ data: [] }),
      transform: async (cb: (e: { add(d: Cmd): void }) => void): Promise<{ dispose: () => Promise<void> }> => {
        cb({ add: (d) => void commands.set(d.name, d) });
        return { dispose: async (): Promise<void> => void order.push("advisory-command") };
      },
    },
  };
  return { context: context as never, order, shown, commands };
}

const adapter = (): JusticeV2AdapterPort =>
  ({ ensureInitialized: async () => undefined, getJustice: () => null, log: async () => undefined }) as unknown as JusticeV2AdapterPort;

async function strictStatus(runtime: unknown, registered: unknown): Promise<string> {
  mocks.register.mockReset();
  if (registered === "THROW") mocks.register.mockRejectedValue(new Error("x"));
  else mocks.register.mockResolvedValue(registered);
  const h = harness();
  await createJusticeV2Plugin({ createAdapter: adapter, createDailyRuntime: async () => runtime as never }).setup(h.context);
  await h.commands.get("justice-status")?.execute({ sessionID: "S", prompt: "", delivery: "queue" });
  return h.shown.join("\n");
}

describe("V2 Daily Advisory wiring", () => {
  it("version constant matches package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(JUSTICE_PLUGIN_VERSION).toBe(pkg.version);
  });

  it("disposes advisory registrations before the review registration", async () => {
    const h = harness();
    const cleanup = await createJusticeV2Plugin({ createAdapter: adapter, createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }) }).setup(h.context);
    if (typeof cleanup !== "function") throw new Error("cleanup");
    await cleanup();
    expect(h.order.indexOf("review")).toBe(h.order.length - 1);
    expect(h.order).toContain("advisory-command");
    expect(h.order).toContain("advisory-hook");
  });

  it.each([
    ["genuine OFF", { state: "OFF", reason: "NOT_OPTED_IN" }, undefined, "strictAssurance=OFF"],
    ["REGISTERED", { state: "READY" }, { state: "REGISTERED", dispose: async (): Promise<void> => undefined }, "strictAssurance=READY"],
    ["runtime UNAVAILABLE", { state: "UNAVAILABLE", reason: "X" }, undefined, "strictAssurance=UNAVAILABLE"],
    ["SETUP_FAILED", { state: "READY" }, { state: "OFF", reason: "SETUP_FAILED" }, "strictAssurance=UNAVAILABLE"],
    ["CLEANUP_FAILED", { state: "READY" }, { state: "OFF", reason: "CLEANUP_FAILED" }, "strictAssurance=UNAVAILABLE"],
    ["register throws", { state: "READY" }, "THROW", "strictAssurance=UNAVAILABLE"],
  ])("strict state mapping: %s", async (_n, runtime, registered, expected) => {
    expect(await strictStatus(runtime, registered)).toContain(expected);
  });
});
