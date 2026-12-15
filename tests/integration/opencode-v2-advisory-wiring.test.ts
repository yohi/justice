import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createJusticeV2Plugin, JUSTICE_PLUGIN_VERSION, type JusticeV2AdapterPort } from "../../src/opencode-v2-plugin";
import { ADVISORY_UNAVAILABLE_TEXT } from "../../src/runtime/daily-advisory-commands";
import { ADVISORY_RPC_DEFINITION } from "../../src/runtime/advisory-rpc";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";

const mocks = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock("../../src/runtime/daily-superpowers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/runtime/daily-superpowers")>();
  return { ...actual, registerDailyAssurance: mocks.register };
});

type Cmd = { name: string; execute: (i: { sessionID: string }) => Promise<void> };
type RpcHandler = (input: unknown) => Promise<{ outcome: string; text: string }>;
const DIR = "/nonexistent/justice-wiring";

class MemPort implements ConfigReadPort {
  constructor(public global: string | "ABSENT" = "ABSENT") {}
  async read(scope: "global" | "project"): Promise<ReadResult> {
    if (scope === "project" || this.global === "ABSENT") return { kind: "absent" };
    return { kind: "present", bytes: new TextEncoder().encode(this.global) };
  }
}

function harness(opts: { sessionGetThrows?: boolean; sessionGetError?: unknown; delegationEnabled?: boolean } = {}): {
  context: never;
  order: string[];
  shown: string[];
  commands: Map<string, Cmd>;
} {
  const order: string[] = [];
  const shown: string[] = [];
  const commands = new Map<string, Cmd>();
  const context = {
    ...(opts.delegationEnabled === undefined ? {} : { options: { delegation: { enabled: opts.delegationEnabled } } }),
    location: { directory: DIR, project: { id: "proj-fixture" } },
    agent: { list: async (): Promise<unknown> => ({ location: { directory: DIR }, data: [] }) },
    tool: {
      transform: async (): Promise<{ dispose: () => Promise<void> }> => ({ dispose: async (): Promise<void> => void order.push("review") }),
      hook: async (): Promise<{ dispose: () => Promise<void> }> => ({ dispose: async (): Promise<void> => void order.push("advisory-hook") }),
    },
    session: {
      get: async (i: { sessionID: string }): Promise<unknown> => {
        if (opts.sessionGetError !== undefined) throw opts.sessionGetError;
        if (opts.sessionGetThrows) throw new Error("session lookup failure");
        return { id: i.sessionID, projectID: "proj-fixture", location: { directory: DIR } };
      },
      hook: async (): Promise<{ dispose: () => Promise<void> }> => ({ dispose: async (): Promise<void> => undefined }),
    },
    rpc: {
      register: async (d: unknown, handlers: { execute: RpcHandler }): Promise<{ dispose: () => Promise<void> }> => {
        // Other services (S4 / Model Manager) register their own RPC once session.hook exists; keep only Daily Advisory's.
        if ((d as { id?: unknown }).id !== ADVISORY_RPC_DEFINITION.id) return { dispose: async (): Promise<void> => undefined };
        for (const name of ["justice-on", "justice-off", "justice-status", "justice-report", "justice-review", "justice-review-project", "justice-review-raw"]) {
          commands.set(name, {
            name,
            execute: async ({ sessionID }): Promise<void> => {
              const r = await handlers.execute({ command: name, sessionID, directory: DIR });
              shown.push(r.text);
            },
          });
        }
        return { dispose: async (): Promise<void> => void order.push("advisory-rpc") };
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
  await h.commands.get("justice-status")?.execute({ sessionID: "S" });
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
    expect(h.order).toContain("advisory-rpc");
    expect(h.order).toContain("advisory-hook");
  });

  it("returns fixed UNAVAILABLE when the Host session lookup fails unexpectedly", async () => {
    mocks.register.mockReset().mockResolvedValue(undefined);
    const h = harness({ sessionGetThrows: true });
    await createJusticeV2Plugin({
      createAdapter: adapter,
      createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    }).setup(h.context);

    await h.commands.get("justice-status")?.execute({ sessionID: "S" });

    expect(h.shown.join("\n")).toBe(ADVISORY_UNAVAILABLE_TEXT);
    expect(h.shown.join("\n")).not.toContain("session lookup failure");
  });

  it("rejects an RPC request when the Host reports a missing Session", async () => {
    mocks.register.mockReset().mockResolvedValue(undefined);
    const h = harness({
      sessionGetError: {
        _tag: "ClientError",
        cause: {
          _tag: "HttpClientError",
          reason: { _tag: "StatusCodeError", response: { status: 404 } },
        },
      },
    });
    await createJusticeV2Plugin({
      createAdapter: adapter,
      createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
    }).setup(h.context);

    await h.commands.get("justice-status")?.execute({ sessionID: "S" });

    expect(h.shown.join("\n")).toContain("request rejected");
    expect(h.shown.join("\n")).not.toContain("UNAVAILABLE");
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

  it.each([
    [true, "delegation: config=ENABLED registration=REGISTERED"],
    [false, "delegation: config=DISABLED registration=NOT_ATTEMPTED"],
  ])("STATUS shows Delegation diagnostics (enabled=%s)", async (enabled, expected) => {
    mocks.register.mockReset().mockResolvedValue(undefined);
    const h = harness({ delegationEnabled: enabled });
    await createJusticeV2Plugin({
      createAdapter: adapter,
      createDailyRuntime: async () => ({ state: "OFF", reason: "NOT_OPTED_IN" }),
      s4ConfigReadPort: new MemPort(),
    }).setup(h.context);
    await h.commands.get("justice-status")?.execute({ sessionID: "S" });
    const lines = h.shown.join("\n").split("\n");
    expect(lines).toContain(expected);
    expect(lines.filter((l) => l.startsWith("delegation")).length).toBe(5);
  });
});
