import type { Plugin } from "@opencode/plugin";
import { homedir } from "node:os";
import * as z from "zod/v4";
import type { ParseConcrete } from "../core/s4-model-config/resolve-config";
import { candidateSchema, s4IdSchema } from "../core/s4-registry";
import { S4_MAX_REQUESTS, type S4MultiInput, type S4NamedRequest, type S4NativeModel } from "../core/s4-guidance";
import { createS4Advisory } from "./s4-advisory";
import {
  createS4RoutingDiagnostics,
  evaluateS4SubagentRouting,
  type S4RoutingDiagnosticCode,
} from "./s4-subagent-routing";
import {
  MODEL_CONFIG_RPC_DEFINITION,
  MODEL_CONFIG_RPC_METHOD,
  createModelConfigFixedResponder,
  createModelConfigManager,
} from "./s4-model-config/manager-rpc";
import type { ObservationIdentity } from "./observation-identity";
import { createModelConfigStore } from "./s4-model-config/store";
import { createS4CommandController, createS4FixedResponder, S4_RPC_DEFINITION, S4_RPC_METHOD, type S4RpcResponse, type S4SessionState, type S4TransitionEvent } from "./s4-rpc";
import type { SessionReadTicket } from "./diagnostic-journal";
import type { FollowOwner, FollowTarget } from "./follow-session-move";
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
    /** Model Manager RPC (`justice-model-config`): a separate definition; the S4 wire contract is unchanged. */
    register(
      definition: typeof MODEL_CONFIG_RPC_DEFINITION,
      handlers: Readonly<Record<typeof MODEL_CONFIG_RPC_METHOD, (input: unknown) => Promise<unknown>>>,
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
  /** Optional read-only Model Preset snapshot provider for Model Manager visibility (untrusted output). */
  presetSnapshot?: (sessionID: string) => unknown;
  /** Plugin-instance observation identity, shared with Daily so both show the same `instance=`. */
  identity?: ObservationIdentity;
  /** Display-only notification of S4 and Routing transitions. */
  onTransition?: (sessionID: string, event: S4TransitionEvent) => void;
  /** Observes the outcome of the controller's existing Session reads; it issues no read of its own. */
  beginSessionRead?: (sessionID: string) => SessionReadTicket;
  /** Follow session move: owner ON/OFF and STATUS are reported to it. */
  followOwner?: FollowOwner;
}>;

export type S4Plugin = Readonly<{
  /** Synchronous and read-only; what the S4 STATUS commands would report for a validated session. */
  sessionState(sessionID: string): S4SessionState;
  /** Automatic re-activation targets; absent from the fixed-responder plugin. */
  follow?: Readonly<{ s4: FollowTarget; routing: FollowTarget }>;
  dispose(): Promise<void>;
}>;

/** Hands the outcome of one existing read to a ticket; the value or error is passed through unchanged. */
function observedSessionRead(
  read: (sessionID: string) => Promise<unknown>,
  begin: S4PluginOptions["beginSessionRead"],
): (sessionID: string) => Promise<unknown> {
  if (begin === undefined) return read;
  const quietly = <T>(action: () => T): T | undefined => {
    try {
      return action();
    } catch {
      return undefined;
    }
  };
  return async (sessionID: string): Promise<unknown> => {
    const ticket = quietly(() => begin(sessionID));
    let session: unknown;
    try {
      session = await read(sessionID);
    } catch (error) {
      quietly(() => ticket?.failed());
      throw error;
    }
    quietly(() => ticket?.done(session));
    return session;
  };
}

export function safeHome(): string | undefined {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
): Promise<S4Plugin | undefined> {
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
  const managerFixed = context.location.workspaceID !== undefined ? "WORKSPACE_UNSUPPORTED"
    : !directory || !projectID ? "CONTEXT_UNAVAILABLE"
    : undefined;
  const configPort = options.configReadPort ?? createNodeConfigReadPort({
    location: context.location,
    env: { home: safeHome(), xdgConfigHome: process.env["XDG_CONFIG_HOME"] },
  });
  let parser: Promise<ParseConcrete> | undefined;
  const service = createS4Advisory();
  /**
   * Model Manager RPC (read/preview only; Save is UNAVAILABLE without a proven safe update contract).
   * Registered independently of S4 ON/OFF and fail-open: a failure here never affects S4 or Daily.
   */
  const registerManager = async (): Promise<{ registration: Registration; dispose(): void } | undefined> => {
    try {
      if (managerFixed !== undefined) {
        const registration = await rpc.register(MODEL_CONFIG_RPC_DEFINITION, { [MODEL_CONFIG_RPC_METHOD]: createModelConfigFixedResponder(managerFixed) });
        return { registration, dispose: (): void => undefined };
      }
      const store = createModelConfigStore({
        configPort,
        parseConcrete: () => (parser ??= loadParseConcrete()),
        readNative: async () => {
          const [agents, models] = await Promise.all([context.agent.list(), context.model.list()]);
          return nativeSnapshotFromLists(agents, models, directory);
        },
      });
      const manager = createModelConfigManager({
        directory, projectID, store, legacySpecified,
        getSession: (sessionID: string): Promise<unknown> => context.session.get({ sessionID }),
        snapshotOf: (sessionID: string) => service.statusSnapshot(sessionID, directory),
        ...(options.isSessionNotFound === undefined ? {} : { isSessionNotFound: options.isSessionNotFound }),
        ...(options.presetSnapshot === undefined ? {} : { presetSnapshot: options.presetSnapshot }),
      });
      try {
        const registration = await rpc.register(MODEL_CONFIG_RPC_DEFINITION, { [MODEL_CONFIG_RPC_METHOD]: manager.handle });
        return { registration, dispose: manager.dispose };
      } catch {
        manager.dispose();
        return undefined;
      }
    } catch {
      return undefined;
    }
  };
  if (fixed !== undefined) {
    // Safe fixed answer, no activation and no guidance.
    const manager = await registerManager();
    try {
      const follow = options.followOwner === undefined ? undefined : { directory, owner: options.followOwner };
      const registration = await rpc.register(S4_RPC_DEFINITION, { [S4_RPC_METHOD]: createS4FixedResponder(fixed, follow) });
      return {
        sessionState: (): S4SessionState => ({
          advisory: { state: "UNAVAILABLE", reason: fixed },
          routing: { state: "UNAVAILABLE", reason: fixed },
        }),
        dispose: async (): Promise<void> => {
          manager?.dispose();
          await disposeAll([registration, ...(manager === undefined ? [] : [manager.registration])]);
        },
      };
    } catch {
      manager?.dispose();
      if (manager !== undefined) await disposeAll([manager.registration]);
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
  let routingHookRegistered = false;
  const controller = createS4CommandController({
    routingAvailable: () => routingHookRegistered,
    service,
    directory,
    projectID,
    version: options.version ?? "UNKNOWN",
    getSession: observedSessionRead(
      (sessionID: string): Promise<unknown> => context.session.get({ sessionID }),
      options.beginSessionRead,
    ),
    ...(options.onTransition === undefined ? {} : { onTransition: options.onTransition }),
    loadInput,
    currentConfigRevision: () => readCurrentRevision(configPort),
    ...(options.isSessionNotFound === undefined ? {} : { isSessionNotFound: options.isSessionNotFound }),
    ...(options.identity === undefined ? {} : { identity: options.identity }),
    ...(options.followOwner === undefined ? {} : { followOwner: options.followOwner }),
  });
  const routingDiagnostics = createS4RoutingDiagnostics();
  const recordSkip = (code: S4RoutingDiagnosticCode): void => routingDiagnostics.record(code);
  const registrations: Registration[] = [];
  const manager = await registerManager();
  if (manager !== undefined) registrations.push(manager.registration);
  try {
    registrations.push(await rpc.register(S4_RPC_DEFINITION, { [S4_RPC_METHOD]: controller.handle }));
    // Routing is optional and independent: a Hook registration failure never removes S4 Advisory.
    try {
      const routingHook = await context.tool.hook("execute.before", async event => {
        try {
          if (event.tool !== "subagent") return;
          const rawInput: unknown = event.input;
          if (!isRecord(rawInput)) {
            recordSkip("MARKER_INVALID");
            return;
          }
          const input = rawInput;
          if (Object.hasOwn(input, "sessionID")) {
            recordSkip("EXISTING_CHILD");
            return;
          }
          // Pins the opt-in, S4 activation and Session seen now; all are re-checked before any mutation.
          const lease = await controller.openRoutingLease(event.sessionID);
          if (typeof lease === "string") {
            recordSkip(lease);
            return;
          }
          const targetAgent = input["agent"];
          if (typeof targetAgent !== "string") {
            recordSkip("MARKER_INVALID");
            return;
          }
          type AgentList = Awaited<ReturnType<typeof context.agent.list>>;
          const eligibleAgent = (list: AgentList): AgentList["data"][number] | undefined => {
            if (list.location.directory !== directory) {
              recordSkip("SNAPSHOT_UNAVAILABLE");
              return undefined;
            }
            const agent = list.data.find(candidate => candidate.id === targetAgent);
            if (agent === undefined || (agent.mode !== "subagent" && agent.mode !== "all")) {
              recordSkip("AGENT_MISMATCH");
              return undefined;
            }
            return agent;
          };
          const earlierAgent = eligibleAgent(await context.agent.list());
          if (earlierAgent === undefined) return;
          // The Agent is read again after the final Session read, so a model configured while the
          // Hook waited is seen. `apply` runs synchronously after that Agent read.
          const committed = await lease.commit(() => context.agent.list(), (projection, latestList) => {
            const latestAgent = eligibleAgent(latestList);
            if (latestAgent === undefined) return;
            // A model seen by either read is never overridden.
            const configured = earlierAgent.model ?? latestAgent.model;
            const configuredAgentModel = configured === undefined
              ? undefined
              : {
                  provider: typeof configured.providerID === "string" ? configured.providerID : "configured",
                  model: typeof configured.id === "string" ? configured.id : "configured",
                  ...(typeof configured.variant === "string" ? { variant: configured.variant } : {}),
                };
            // A Native or later-plugin change made while waiting is never overwritten.
            if (event.input !== input || input["agent"] !== targetAgent) {
              recordSkip("SNAPSHOT_UNAVAILABLE");
              return;
            }
            if (Object.hasOwn(input, "sessionID")) {
              recordSkip("EXISTING_CHILD");
              return;
            }
            const description = input["description"];
            const decision = evaluateS4SubagentRouting({
              description: typeof description === "string" ? description : "",
              agent: targetAgent,
              parentSessionID: event.sessionID,
              ...(Object.hasOwn(input, "model") ? { explicitModel: { provider: "explicit", model: "explicit" } } : {}),
              ...(configuredAgentModel === undefined ? {} : { configuredAgentModel }),
              routingOn: true,
              projection,
              directory,
            });
            if (decision.outcome === "SKIP") {
              recordSkip(decision.reason);
              return;
            }
            input["model"] = decision.model.variant === undefined
              ? `${decision.model.provider}/${decision.model.model}`
              : `${decision.model.provider}/${decision.model.model}#${decision.model.variant}`;
            try {
              input["description"] = decision.description;
            } catch (error) {
              // All or nothing: an unwritable description must not leave the model behind.
              delete input["model"];
              throw error;
            }
            routingDiagnostics.record("RECOMMENDATION_AVAILABLE");
            routingDiagnostics.record("MODEL_APPLIED");
            routingDiagnostics.record("CORRELATION_INCOMPLETE");
          });
          if (!committed) recordSkip("SNAPSHOT_UNAVAILABLE");
        } catch {
          // Host/plugin errors leave Native input untouched and expose no raw details.
          recordSkip("SNAPSHOT_UNAVAILABLE");
        }
      });
      registrations.push(routingHook);
      routingHookRegistered = true;
    } catch {
      recordSkip("SNAPSHOT_UNAVAILABLE");
    }
    registrations.push(await context.session.hook("context", async event => {
      try {
        await controller.supplyContextGuidance(event.sessionID, guidance => { event.system.push({ type: "text", text: guidance }); });
      } catch {
        // S4 failures must not affect normal OpenCode execution.
      }
    }));
  } catch {
    controller.dispose();
    routingDiagnostics.dispose();
    manager?.dispose();
    await disposeAll(registrations);
    return undefined;
  }
  return {
    follow: controller.follow,
    sessionState: controller.sessionState,
    dispose: async (): Promise<void> => {
      controller.dispose();
      routingDiagnostics.dispose();
      manager?.dispose();
      await disposeAll(registrations);
    },
  };
}
