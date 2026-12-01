import type { Plugin } from "@opencode/plugin";
import * as z from "zod/v4";
import { candidateSchema, s4IdSchema } from "../core/s4-registry";
import { S4_MAX_REQUESTS, type S4MultiInput, type S4NamedRequest, type S4NativeModel } from "../core/s4-guidance";
import { createS4Advisory } from "./s4-advisory";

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

/** Session-scoped suggestions only. Configuration and activation are not authenticated. */
export async function registerS4Plugin(context: Plugin.Context): Promise<{ dispose(): Promise<void> } | undefined> {
  const parsed = configSchema.safeParse(context.options?.s4);
  if (!parsed.success) return undefined;
  const config = parsed.data;
  const requests = namedRequests(config);
  const directory = context.location.directory;
  const projectID = context.location.project.id;
  // Public SessionInfo omits workspaceID, so a workspace-scoped location cannot be verified.
  if (!directory || !projectID || context.location.workspaceID !== undefined) return undefined;
  const service = createS4Advisory();
  const generations = new Map<string, number>();
  const statusRequests = new Set<string>();
  let disposed = false;
  const registrations: Array<{ dispose(): Promise<void> }> = [];
  const next = (id: string): number => {
    const n = (generations.get(id) ?? 0) + 1;
    generations.set(id, n);
    return n;
  };
  try {
    registrations.push(await context.command.transform(editor => {
      editor.add({
        name: "justice-s4-on",
        description: "Enable S4 advisory guidance for this session (not authorization)",
        execute: async ({ sessionID }): Promise<void> => {
          const generation = next(sessionID);
          service.off(sessionID);
          try {
            const [session, agents, models] = await Promise.all([
              context.session.get({ sessionID }), context.agent.list(), context.model.list(),
            ]);
            if (disposed || generations.get(sessionID) !== generation ||
                session.id !== sessionID || session.projectID !== projectID || session.location.directory !== directory ||
                agents.location.directory !== directory || models.location.directory !== directory) return;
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
            const input: S4MultiInput = {
              base: {
                registry: config.registry as S4MultiInput["base"]["registry"], nativeAgents, catalog,
                agents: config.agents, ownerAllowed: config.ownerAllowed, availability: config.availability,
                allowedAgentCategoryBindings: config.allowedAgentCategoryBindings,
                allowedCategoryWorkerBindings: config.allowedCategoryWorkerBindings,
                ...(config.categoryAgentProfile === undefined ? {} : { categoryAgentProfile: config.categoryAgentProfile }),
              },
              requests, nativeModels,
            };
            service.onMulti(sessionID, directory, input);
          } catch {
            if (generations.get(sessionID) === generation) service.off(sessionID);
          }
        },
      });
      editor.add({
        name: "justice-s4-off",
        description: "Disable S4 advisory guidance for this session",
        execute: async ({ sessionID }): Promise<void> => { next(sessionID); service.off(sessionID); },
      });
      editor.add({
        name: "justice-s4-status",
        description: "Request S4 advisory status in the next agent context",
        execute: async ({ sessionID }): Promise<void> => { statusRequests.add(sessionID); },
      });
    }));
    registrations.push(await context.session.hook("context", async event => {
      try {
        if (disposed) return;
        const statusRequested = statusRequests.has(event.sessionID);
        if (!statusRequested && service.status(event.sessionID, directory).state !== "ON") return;
        const generation = generations.get(event.sessionID);
        const session = await context.session.get({ sessionID: event.sessionID });
        if (disposed || generation !== generations.get(event.sessionID) ||
            session.id !== event.sessionID || session.projectID !== projectID || session.location.directory !== directory) return;
        if (statusRequested && statusRequests.delete(event.sessionID)) {
          event.system.push({ type: "text", text: `Justice S4 status: ${service.status(event.sessionID, directory).state}. Advisory only; not authenticated.` });
        }
        const guidance = service.guidanceText(event.sessionID, directory);
        if (guidance === undefined) return;
        event.system.push({ type: "text", text: guidance });
      } catch {
        // S4 failures must not affect normal OpenCode execution.
      }
    }));
  } catch {
    service.dispose();
    for (const registration of registrations.reverse()) await registration.dispose().catch(() => undefined);
    return undefined;
  }
  return {
    dispose: async (): Promise<void> => {
      disposed = true;
      statusRequests.clear();
      service.dispose();
      for (const registration of registrations.reverse()) await registration.dispose().catch(() => undefined);
    },
  };
}
