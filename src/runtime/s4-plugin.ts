import type { Plugin } from "@opencode/plugin";
import { homedir } from "node:os";
import * as z from "zod/v4";
import type { ParseConcrete } from "../core/s4-model-config/resolve-config";
import { candidateSchema, s4IdSchema } from "../core/s4-registry";
import { S4_MAX_REQUESTS, type S4MultiInput, type S4NamedRequest, type S4NativeModel } from "../core/s4-guidance";
import { createS4Advisory } from "./s4-advisory";
import { createS4CommandController, createS4FixedResponder, S4_RPC_DEFINITION, S4_RPC_METHOD, type S4RpcResponse } from "./s4-rpc";
import type { ConfigReadPort } from "./s4-model-config/loader";
import { loadParseConcrete } from "./s4-model-config/model-ref";
import {
  createNodeConfigReadPort,
  loadActivationInput,
  nativeSnapshotFromLists,
  readCurrentRevision,
  type LegacySource,
} from "./s4-model-config/service";

const binding = z.strictObject({ agentId: s4IdSchema, categoryId: s4IdSchema, profileId: s4IdSchema });
const workerBinding = z.strictObject({ categoryId: s4IdSchema, workerAgentId: s4IdSchema, profileId: s4IdSchema });
const requestFields = {
  agent: s4IdSchema.optional(),
  category: s4IdSchema.optional(),
  explicit: candidateSchema.optional(),
  allowFallback: z.boolean().optional(),
};
const namedRequest = z.strictObject(requestFields)
  .refine(r => r.agent !== undefined || r.category !== undefined, "a request needs an agent or a category");
const configSchema = z.strictObject({
  registry: z.unknown(),
  agents: z.array(z.strictObject({ agent: s4IdSchema, profile: s4IdSchema, categories: z.array(s4IdSchema), allowed: z.array(candidateSchema) })),
  ownerAllowed: z.array(candidateSchema),
  allowedAgentCategoryBindings: z.array(binding),
  allowedCategoryWorkerBindings: z.array(workerBinding),
  availability: z.array(z.strictObject({ candidate: candidateSchema, state: z.enum(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]) })),
  /** Optional; RESTRICT (default) keeps the Agent Profile as a restriction for Category requests, IGNORE uses the Category Profile alone. */
  categoryAgentProfile: z.enum(["RESTRICT", "IGNORE"]).optional(),
  ...requestFields,
  /** Named requests chosen by the user; mutually exclusive with the single-request fields above. */
  requests: z.record(s4IdSchema, namedRequest).optional(),
}).superRefine((c, ctx) => {
  const single = c.agent !== undefined || c.category !== undefined || c.explicit !== undefined || c.allowFallback !== undefined;
  if (c.requests === undefined) {
    if (c.agent === undefined && c.category === undefined) ctx.addIssue({ code: "custom", message: "requests or a single request (agent/category) is required" });
    return;
  }
  if (single) ctx.addIssue({ code: "custom", message: "requests cannot be combined with single-request fields" });
  const count = Object.keys(c.requests).length;
  if (count < 1 || count > S4_MAX_REQUESTS) ctx.addIssue({ code: "custom", message: `requests must contain 1..${S4_MAX_REQUESTS} entries` });
});

type S4Config = z.infer<typeof configSchema>;

/** A single request is normalised to one named request so both forms share the same resolution path. */
function namedRequests(config: S4Config): S4NamedRequest[] {
  const pick = (id: string, r: { agent?: string | undefined; category?: string | undefined; explicit?: S4NamedRequest["explicit"]; allowFallback?: boolean | undefined }): S4NamedRequest => ({
    id,
    ...(r.agent === undefined ? {} : { agent: r.agent }),
    ...(r.category === undefined ? {} : { category: r.category }),
    ...(r.explicit === undefined ? {} : { explicit: r.explicit }),
    ...(r.allowFallback === undefined ? {} : { allowFallback: r.allowFallback }),
  });
  return config.requests === undefined
    ? [pick("default", config)]
    : Object.entries(config.requests).map(([id, r]) => pick(id, r));
}

type Registration = Readonly<{ dispose(): Promise<void> | void }>;
type S4RpcHandler = (input: unknown) => Promise<S4RpcResponse>;

/** Narrow RPC surface consumed by S4 (same structural pattern as Daily Advisory). */
interface S4RpcContext {
  readonly rpc: {
    register(
      definition: typeof S4_RPC_DEFINITION,
      handlers: Readonly<Record<typeof S4_RPC_METHOD, S4RpcHandler>>,
    ): Promise<Registration>;
  };
}

export type S4PluginOptions = Readonly<{
  /** Plugin version shown in STATUS. */
  version?: string;
  /** True only for a known "session does not exist" Host failure. */
  isSessionNotFound?: (error: unknown) => boolean;
  /** Internal test seam only; production reads the fixed Global/Project paths through a verified-root port. */
  configReadPort?: ConfigReadPort;
}>;

function safeHome(): string | undefined {
  try {
    return homedir();
  } catch {
    return undefined;
  }
}

function rpcOf(context: Plugin.Context): S4RpcContext["rpc"] | undefined {
  const rpc = (context as unknown as { rpc?: { register?: unknown } }).rpc;
  return typeof rpc?.register === "function" ? (context as unknown as S4RpcContext).rpc : undefined;
}

async function disposeAll(registrations: Registration[]): Promise<void> {
  for (const registration of registrations.reverse()) {
    try {
      await registration.dispose();
    } catch {
      /* fail-open */
    }
  }
}

/**
 * Session-scoped suggestions only. Configuration and activation are not authenticated.
 * ON/OFF/STATUS are served only through the dedicated RPC (`justice-s4-advisory`), driven by the
 * TUI plugin; there is no Server slash command and STATUS is never queued into the LLM context.
 * The context hook supplies guidance only after the same session/generation validation.
 */
export async function registerS4Plugin(
  context: Plugin.Context,
  options: S4PluginOptions = {},
): Promise<{ dispose(): Promise<void> } | undefined> {
  const rpc = rpcOf(context);
  // Without RPC there is no exclusive public route; nothing is registered.
  if (rpc === undefined) return undefined;
  const directory = context.location.directory;
  const projectID = context.location.project.id;
  const legacySpecified = context.options?.s4 !== undefined;
  const parsed = configSchema.safeParse(context.options?.s4);
  // Public SessionInfo omits workspaceID, so a workspace-scoped location cannot be verified.
  // A specified but malformed legacy `options.s4` is CONFIG_INVALID whatever the files contain (mixed or
  // legacy-invalid), so its fixed responder is safe to keep. Without `options.s4` the new-format files are
  // re-read on every ON, so a corrected file is picked up by the next ON of the same Host.
  const fixed = context.location.workspaceID !== undefined ? "WORKSPACE_UNSUPPORTED"
    : legacySpecified && !parsed.success ? "CONFIG_INVALID"
    : !directory || !projectID ? "CONTEXT_UNAVAILABLE"
    : undefined;
  if (fixed !== undefined) {
    // Safe fixed answer, no activation and no guidance.
    try {
      const registration = await rpc.register(S4_RPC_DEFINITION, { [S4_RPC_METHOD]: createS4FixedResponder(fixed) });
      return { dispose: async (): Promise<void> => { await disposeAll([registration]); } };
    } catch {
      return undefined;
    }
  }
  /** Existing legacy builder, unchanged: reads Native agents/models and assembles the legacy input. */
  const buildLegacyInput = (config: S4Config) => async (): Promise<S4MultiInput | undefined> => {
    const requests = namedRequests(config);
    const [agents, models] = await Promise.all([context.agent.list(), context.model.list()]);
    if (agents.location.directory !== directory || models.location.directory !== directory) return undefined;
    const nativeAgents = new Set<string>(agents.data.filter(a => a.mode === "subagent" || a.mode === "all").map(a => a.id as string));
    const catalog = config.ownerAllowed.filter(c => models.data.some(m =>
      m.enabled && m.providerID === c.provider && m.id === c.model &&
      (c.variant === undefined || m.variants.some(v => v.id === c.variant))));
    const nativeModels = new Map<string, S4NativeModel>();
    for (const a of agents.data) {
      if (a.model === undefined) continue;
      nativeModels.set(a.id as string, {
        provider: a.model.providerID as string, model: a.model.id as string,
        ...(a.model.variant === undefined ? {} : { variant: a.model.variant as string }),
      });
    }
    return {
      base: {
        registry: config.registry as S4MultiInput["base"]["registry"], nativeAgents, catalog,
        agents: config.agents, ownerAllowed: config.ownerAllowed, availability: config.availability,
        allowedAgentCategoryBindings: config.allowedAgentCategoryBindings,
        allowedCategoryWorkerBindings: config.allowedCategoryWorkerBindings,
        ...(config.categoryAgentProfile === undefined ? {} : { categoryAgentProfile: config.categoryAgentProfile }),
      },
      requests, nativeModels,
    };
  };
  const legacy: LegacySource = !legacySpecified ? { kind: "unspecified" }
    : parsed.success ? { kind: "valid", build: buildLegacyInput(parsed.data) }
    : { kind: "invalid" };
  const configPort = options.configReadPort ?? createNodeConfigReadPort({
    location: context.location,
    env: { home: safeHome(), xdgConfigHome: process.env["XDG_CONFIG_HOME"] },
  });
  let parser: Promise<ParseConcrete> | undefined;
  const loadInput = async (): ReturnType<typeof loadActivationInput> => loadActivationInput({
    configPort,
    legacy,
    readNative: async () => {
      const [agents, models] = await Promise.all([context.agent.list(), context.model.list()]);
      return nativeSnapshotFromLists(agents, models, directory);
    },
    // Lazy: the public parser is imported on first use and falls back to the bounded adapter.
    parseConcrete: await (parser ??= loadParseConcrete()),
  });
  const controller = createS4CommandController({
    service: createS4Advisory(),
    directory,
    projectID,
    version: options.version ?? "UNKNOWN",
    getSession: (sessionID: string): Promise<unknown> => context.session.get({ sessionID }),
    loadInput,
    currentConfigRevision: () => readCurrentRevision(configPort),
    ...(options.isSessionNotFound === undefined ? {} : { isSessionNotFound: options.isSessionNotFound }),
  });
  const registrations: Registration[] = [];
  try {
    registrations.push(await rpc.register(S4_RPC_DEFINITION, { [S4_RPC_METHOD]: controller.handle }));
    registrations.push(await context.session.hook("context", async event => {
      try {
        await controller.supplyContextGuidance(event.sessionID, guidance => { event.system.push({ type: "text", text: guidance }); });
      } catch {
        // S4 failures must not affect normal OpenCode execution.
      }
    }));
  } catch {
    controller.dispose();
    await disposeAll(registrations);
    return undefined;
  }
  return {
    dispose: async (): Promise<void> => {
      controller.dispose();
      await disposeAll(registrations);
    },
  };
}
