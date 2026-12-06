import { describe, expect, it } from "vitest";
import type { NativeSnapshot } from "../../src/core/s4-model-config/compile";
import type { S4StatusSnapshot } from "../../src/runtime/s4-advisory";
import type { ConfigReadPort, ReadResult } from "../../src/runtime/s4-model-config/loader";
import { createModelConfigManager, type ManagerResponse } from "../../src/runtime/s4-model-config/manager-rpc";
import { parseConcreteRefBounded } from "../../src/runtime/s4-model-config/model-ref";
import { createModelConfigStore } from "../../src/runtime/s4-model-config/store";

const enc = (text: string): ReadResult => ({ kind: "present", bytes: new TextEncoder().encode(text) });
const SECRET = "billing-secret-ref";
const GLOBAL = `{
  "schemaVersion": 1,
  "agents": { "worker": { "model": "p/small", "categories": ["review"] } },
  "categories": { "review": { "model": "p/small" } },
  "requests": { "daily": { "agent": "worker", "category": "review", "explicit": { "model": "p/big", "variant": "high" }, "allowFallback": false } },
  "policy": {
    "models": {
      "p/small": { "billingRef": "${SECRET}", "availability": "UNKNOWN" },
      "p/big#high": { "billingRef": "${SECRET}", "availability": "AVAILABLE" }
    },
    "agents": { "worker": { "models": ["p/small"], "categories": ["review"] } }
  }
}
`;
const NATIVE: NativeSnapshot = {
  nativeAgents: new Set(["worker"]),
  catalog: [
    { provider: "p", model: "small", enabled: true },
    { provider: "p", model: "big", enabled: true },
    { provider: "p", model: "big", variant: "high", enabled: true },
  ],
  nativeModels: new Map(),
};
const OFF: S4StatusSnapshot = { state: "OFF", advisoryOnly: true };

function manager(files: { global?: ReadResult; project?: ReadResult }): { read: () => Promise<ManagerResponse> } {
  const port: ConfigReadPort = { read: async (scope) => (scope === "global" ? files.global : files.project) ?? { kind: "absent" } };
  const store = createModelConfigStore({ configPort: port, parseConcrete: async () => parseConcreteRefBounded, readNative: async () => NATIVE });
  const m = createModelConfigManager({
    directory: "/fixture", projectID: "project", store, legacySpecified: false,
    getSession: async (id) => ({ id, projectID: "project", location: { directory: "/fixture" } }),
    snapshotOf: () => OFF,
  });
  return { read: () => m.handle({ op: "read", sessionID: "ses_1", directory: "/fixture" }) };
}

describe("Manager RPC read projection: requests and agent policy", () => {
  it("projects the saved requests and the agent allowances, and the effective requests", async () => {
    const response = await manager({ global: enc(GLOBAL) }).read();
    expect(response.outcome).toBe("OK");
    const data = response.data as unknown as {
      layers: { global: { requests: unknown[]; policyAgents: unknown[]; policy: unknown[] } };
      effective: { requests: unknown[] };
    };
    expect(data.layers.global.requests).toEqual([{
      id: "daily", agent: "worker", category: "review", explicit: "p/big#high",
      explicitRef: { model: "p/big", variant: "high" }, allowFallback: false,
    }]);
    expect(data.layers.global.policyAgents).toEqual([{ agent: "worker", models: ["p/small"], categories: ["review"] }]);
    expect(data.layers.global.policy).toEqual([
      { model: "p/small", availability: "UNKNOWN" },
      { model: "p/big#high", availability: "AVAILABLE" },
    ]);
    expect(data.effective.requests).toEqual([{
      id: "daily", layer: "global", agent: "worker", category: "review", explicit: "p/big#high",
      allowFallback: false,
    }]);
  });

  it("never projects a billing reference, even though requests and allowances are now shown", async () => {
    const response = await manager({ global: enc(GLOBAL) }).read();
    expect(JSON.stringify(response)).not.toContain(SECRET);
    expect(JSON.stringify(response)).not.toContain("billingRef");
  });

  it("projects the key path of an effective failure (missing requests) and no raw text or path", async () => {
    const noRequests = GLOBAL.replace(/"requests": \{[^\n]*\},\n/u, "");
    const response = await manager({ global: enc(noRequests) }).read();
    const data = response.data as unknown as { format: string; effective?: unknown; effectiveReason?: string; effectiveAt?: string };
    expect(data.format).toBe("MODERN");
    expect(data.effective).toBeUndefined();
    expect(data.effectiveReason).toBe("INVALID_SCHEMA");
    expect(data.effectiveAt).toBe("requests");
    expect(JSON.stringify(response)).not.toContain("/fixture");
  });

  it("keeps the unsaved states distinct: NONE has no layers and no requests", async () => {
    const response = await manager({}).read();
    const data = response.data as unknown as { format: string; layers: Record<string, unknown> };
    expect(data.format).toBe("NONE");
    expect(data.layers).toEqual({});
  });
});
