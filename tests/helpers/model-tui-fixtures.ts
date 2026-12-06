import type { ManagerRequest } from "../../src/runtime/s4-model-config/manager-rpc";
import { createModelConfigTuiPlugin, type ReadData } from "../../src/runtime/s4-model-tui";
import type { createTuiHarness } from "./model-tui-harness";

export const REV = "a".repeat(64);
type Req = Record<string, unknown> & { op: string };

/** A read projection in today's shape (requests, agent allowances, effective requests included). */
export const baseRead = (over: Record<string, unknown> = {}): ReadData => ({
  kind: "read",
  capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
  format: "MODERN",
  files: { global: "PRESENT", project: "ABSENT" },
  revision: { global: "g".repeat(64), project: "p".repeat(64), combined: REV },
  layers: {
    global: {
      aliases: [{ id: "fast", models: ["p/small"] }],
      agents: [{ id: "worker", models: ["@fast"], categories: ["review"] }],
      categories: [{ id: "review", models: ["p/small"], agent: "worker" }],
      requests: [{ id: "daily", agent: "worker", category: "review" }],
      profiles: [],
      policy: [{ model: "p/small", availability: "UNKNOWN" }],
      policyAgents: [{ agent: "worker", models: ["p/small"], categories: ["review"] }],
    },
  },
  effective: {
    profile: "standard", profileLayer: "implicit",
    aliases: [{ id: "fast", layer: "global", models: ["p/small"] }],
    agents: [{ id: "worker", layer: "global", categories: ["review"], candidates: [{ model: "p/small", catalog: "ENABLED", availability: "UNKNOWN", agentPolicy: "ALLOWED" }] }],
    categories: [{ id: "review", layer: "global", agent: "worker", candidates: [{ model: "p/small", catalog: "ENABLED", availability: "UNKNOWN" }] }],
    requests: [{ id: "daily", layer: "global", agent: "worker", category: "review" }],
  },
  catalog: {
    state: "AVAILABLE",
    models: [
      { provider: "p", model: "small", enabled: true, variants: [] },
      { provider: "p", model: "big", enabled: true, variants: ["low", "high"] },
    ],
    truncated: false, nativeAgents: ["worker", "helper"], nativeConfigured: [],
  },
  snapshot: { state: "OFF", relation: "NOT_ACTIVE" },
  observedExecutionModel: "NOT_VERIFIED",
  nativeApplication: "NOT_ENABLED",
  ...over,
}) as ReadData;

/** The first-configuration state: no file in either layer. */
export const noneRead = (over: Record<string, unknown> = {}): ReadData =>
  baseRead({ format: "NONE", files: { global: "ABSENT", project: "ABSENT" }, layers: {}, effective: undefined, ...over });

export const previewOk = (over: Record<string, unknown> = {}): unknown => ({
  kind: "preview", scope: "global", compilerValidation: "COMPILED",
  changes: [{ path: "requests.daily", change: "ADDED" }], effectiveChanges: [],
  profile: "standard", profileBefore: "standard",
  manual: [{ target: "global", action: "SET", segments: ["requests", "daily"], json: '{"agent":"worker"}' }],
  modified: true,
  capability: { read: true, preview: true, save: false, saveReason: "NO_SAFE_CONDITIONAL_UPDATE", globalPolicyEdit: "CONFIRMATION_REQUIRED" },
  globalImpact: "MAY_AFFECT_OTHER_PROJECTS", appliesTo: "NEXT_EXPLICIT_S4_ON",
  ...over,
});

export function serverOf(read: ReadData, handlers: { preview?: (r: Req) => unknown } = {}): (input: unknown) => unknown {
  return (input: unknown): unknown => {
    const r = input as Req;
    if (r.op === "read") return { outcome: "OK", data: read };
    if (r.op === "preview") return handlers.preview?.(r) ?? { outcome: "OK", data: previewOk() };
    return { outcome: "UNAVAILABLE", reason: "NO_SAFE_CONDITIONAL_UPDATE" };
  };
}

export async function open(h: ReturnType<typeof createTuiHarness>): Promise<void> {
  createModelConfigTuiPlugin().setup(h.ctx);
  await h.command().run();
}

export const previewOf = (h: ReturnType<typeof createTuiHarness>): ManagerRequest | undefined =>
  h.rpcCalls.find((c) => c.input["op"] === "preview")?.input as unknown as ManagerRequest | undefined;
