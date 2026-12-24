import { describe, expect, it } from "vitest";
import type { S4MultiInput } from "../../src/core/s4-guidance";
import { createS4Advisory } from "../../src/runtime/s4-advisory";
import { createActivationRecords } from "../../src/runtime/s4-activation-record";
import {
  createS4CommandController,
  type ActivationResult,
  type S4CommandName,
  type S4RpcResponse,
} from "../../src/runtime/s4-rpc";

const model = { provider: "fixture", model: "model-a", billingRef: "secret-budget" };
const input: S4MultiInput = {
  base: {
    registry: {
      categories: [{ id: "impl", profile: "pa", enabled: true }],
      profiles: [{ id: "pa", enabled: true, candidates: [model] }],
      bindings: [],
      workers: [{ category: "impl", nativeAgent: "coder" }],
    },
    nativeAgents: new Set(["coder"]),
    agents: [{ agent: "coder", profile: "pa", categories: ["impl"], allowed: [model] }],
    ownerAllowed: [model],
    allowedAgentCategoryBindings: [],
    allowedCategoryWorkerBindings: [{ categoryId: "impl", workerAgentId: "coder", profileId: "pa" }],
    catalog: [model],
    availability: [{ candidate: model, state: "AVAILABLE" }],
  },
  requests: [{ id: "impl", category: "impl" }],
  nativeModels: new Map(),
};

function harness(
  options: Readonly<{
    directory?: string;
    load?: () => Promise<ActivationResult>;
    service?: ReturnType<typeof createS4Advisory>;
  }> = {},
): Readonly<{ send(command: S4CommandName, sessionID?: string): Promise<S4RpcResponse> }> {
  const directory = options.directory ?? "/private/fixture";
  const controller = createS4CommandController({
    service: options.service ?? createS4Advisory(),
    directory,
    projectID: "project",
    version: "6.13.0",
    getSession: async (sessionID) => ({ id: sessionID, projectID: "project", location: { directory } }),
    loadInput: options.load ?? (async (): Promise<ActivationResult> => ({ ok: true, value: input })),
  });
  return {
    send: (command, sessionID = "ses_one") => controller.executeS4Command({ command, sessionID, directory }),
  };
}

const line = (text: string, prefix: string): string | undefined =>
  text.split("\n").find((l) => l.startsWith(prefix));

const SUBJECTS = [
  { name: "Advisory", on: "justice-s4-on", off: "justice-s4-off", status: "justice-s4-status" },
  { name: "Routing", on: "justice-s4-routing-on", off: "justice-s4-routing-off", status: "justice-s4-routing-status" },
] as const;

describe.each(SUBJECTS)("S4 $name STATUS activation record", ({ on, off, status }) => {
  it("says NO_RECORD with UNKNOWN prior state for a Session this instance never handled", async () => {
    const { text } = await harness().send(status);
    expect(text).toContain("state=OFF");
    expect(line(text, "record=")).toBe("record=NO_RECORD_IN_THIS_INSTANCE priorState=UNKNOWN");
    expect(line(text, "next=")).toContain(`/${on}`);
    expect(line(text, "note=")).toContain("not evidence");
  });

  it("separates ON from an explicit OFF", async () => {
    const h = harness();
    await h.send(on);
    expect(line((await h.send(status)).text, "record=")).toBe("record=ON");
    await h.send(off);
    const text = (await h.send(status)).text;
    expect(line(text, "record=")).toBe("record=OFF_EXPLICIT_IN_THIS_INSTANCE");
    expect(text).not.toContain("priorState");
  });

  it("records an explicit OFF of a Session that was never ON", async () => {
    const h = harness();
    await h.send(off);
    expect(line((await h.send(status)).text, "record=")).toBe("record=OFF_EXPLICIT_IN_THIS_INSTANCE");
  });

  it("keeps Sessions and locations separate", async () => {
    const h = harness();
    await h.send(on);
    expect((await h.send(status, "ses_two")).text).toContain("record=NO_RECORD_IN_THIS_INSTANCE");
    const other = harness({ directory: "/private/other-project" });
    expect((await other.send(status)).text).toContain("record=NO_RECORD_IN_THIS_INSTANCE");
  });

  it("identifies the scope without raw Session ID or path, and differs per location", async () => {
    const a = line((await harness().send(status)).text, "scope=");
    const b = line((await harness({ directory: "/private/other" }).send(status)).text, "scope=");
    expect(a).toMatch(
      /^scope=THIS_PLUGIN_INSTANCE instance=[0-9a-f]{16} location=[0-9a-f]{16} session=[0-9a-f]{16}$/u,
    );
    expect(a?.split(" ")[2]).not.toBe(b?.split(" ")[2]);
    const text = (await harness().send(status)).text;
    expect(text).not.toContain("/private");
    expect(text).not.toContain("ses_one");
  });
});

describe("S4 activation record edge cases", () => {
  it("reports a failed activation, not an explicit OFF or a missing record", async () => {
    const h = harness({ load: async () => ({ ok: false, reason: "CONFIG_INVALID" }) });
    await h.send("justice-s4-on");
    expect((await h.send("justice-s4-status")).text).toContain("record=ON_FAILED_IN_THIS_INSTANCE");
  });

  it("reports an activation still in flight as pending", async () => {
    let release: (value: ActivationResult) => void = () => undefined;
    const h = harness({ load: () => new Promise<ActivationResult>((resolve) => { release = resolve; }) });
    const pending = h.send("justice-s4-on");
    await new Promise((resolve) => setImmediate(resolve));
    expect((await h.send("justice-s4-status")).text).toContain("record=ON_PENDING");
    release({ ok: true, value: input });
    await pending;
    expect((await h.send("justice-s4-status")).text).toContain("record=ON\n");
  });

  it("keeps Advisory and Routing records independent", async () => {
    const h = harness();
    await h.send("justice-s4-on");
    expect((await h.send("justice-s4-routing-status")).text).toContain("record=NO_RECORD_IN_THIS_INSTANCE");
  });

  it("does not add record lines to ON / OFF responses", async () => {
    const h = harness();
    for (const command of ["justice-s4-on", "justice-s4-off", "justice-s4-routing-on", "justice-s4-routing-off"] as const) {
      expect((await h.send(command)).text).not.toContain("record=");
    }
  });

  it("reports an evicted record as unavailable history, never as no record", async () => {
    const h = harness();
    await h.send("justice-s4-routing-off", "ses_first");
    await h.send("justice-s4-off", "ses_first");
    for (let i = 0; i < 256; i++) {
      await h.send("justice-s4-routing-off", `ses_${i}`);
      await h.send("justice-s4-off", `ses_${i}`);
    }
    for (const status of ["justice-s4-status", "justice-s4-routing-status"] as const) {
      expect((await h.send(status, "ses_first")).text).toContain("record=HISTORY_UNAVAILABLE priorState=UNKNOWN");
    }
  });

  it.each(["ON", "OFF"] as const)("appends no record to a %s snapshot that cannot be rendered", async (state) => {
    const service = { ...createS4Advisory(), statusSnapshot: () => ({ state, advisoryOnly: false }) as never };
    const response = await harness({ service }).send("justice-s4-status");
    expect(response.outcome).toBe("UNAVAILABLE");
    expect(response.text).toContain("state=UNAVAILABLE reason=SNAPSHOT_INVALID");
    expect(response.text).not.toContain("record=");
  });

  it("bounds the record store", () => {
    const records = createActivationRecords(2);
    records.set("a", "ON");
    records.set("b", "ON");
    records.set("c", "ON");
    expect([records.get("a"), records.get("b"), records.get("c")]).toEqual([undefined, "ON", "ON"]);
  });
});
