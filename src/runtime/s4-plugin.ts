import type { Plugin } from "@opencode/plugin";
import * as z from "zod/v4";
import { candidateSchema, s4IdSchema } from "../core/s4-registry";
import type { RequestInput } from "../core/s4-resolution";
import { createS4Advisory } from "./s4-advisory";

const binding = z.strictObject({ agentId: s4IdSchema, categoryId: s4IdSchema, profileId: s4IdSchema });
const workerBinding = z.strictObject({ categoryId: s4IdSchema, workerAgentId: s4IdSchema, profileId: s4IdSchema });
const configSchema = z.strictObject({
  registry: z.unknown(),
  agents: z.array(z.strictObject({ agent: s4IdSchema, profile: s4IdSchema, categories: z.array(s4IdSchema), allowed: z.array(candidateSchema) })),
  ownerAllowed: z.array(candidateSchema),
  allowedAgentCategoryBindings: z.array(binding),
  allowedCategoryWorkerBindings: z.array(workerBinding),
  availability: z.array(z.strictObject({ candidate: candidateSchema, state: z.enum(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]) })),
  agent: s4IdSchema.optional(),
  category: s4IdSchema.optional(),
  explicit: candidateSchema.optional(),
  allowFallback: z.boolean().optional(),
});

/** Session-scoped suggestions only. Configuration and activation are not authenticated. */
export async function registerS4Plugin(context: Plugin.Context): Promise<{ dispose(): Promise<void> } | undefined> {
  const parsed = configSchema.safeParse(context.options?.s4);
  if (!parsed.success) return undefined;
  const config = parsed.data;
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
            const nativeAgents = new Set(agents.data.filter(a => a.mode === "subagent" || a.mode === "all").map(a => a.id as string));
            const catalog = config.ownerAllowed.filter(c => models.data.some(m =>
              m.enabled && m.providerID === c.provider && m.id === c.model &&
              (c.variant === undefined || m.variants.some(v => v.id === c.variant))));
            const request = { ...config, registry: config.registry, nativeAgents, catalog } as RequestInput;
            service.on(sessionID, directory, request);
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
        const guidance = service.guidance(event.sessionID, directory);
        if (guidance === undefined) return;
        event.system.push({ type: "text", text: `Justice S4 advisory (not authorization; availability is user-supplied and native execution is unverified; do not override a model without explicit user instruction): ${JSON.stringify(guidance)}` });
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
