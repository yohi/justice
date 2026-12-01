import * as z from "zod/v4";
import { s4IdSchema } from "./s4-registry";

/**
 * R06: separates what was requested, configured, recommended and selected from what was observed.
 * Correlation is DIRECT only through observed evidence: the parent tool call names the child session and that
 * child session's observed parent is the same parent session. Model-name equality, temporal proximity and
 * self-reported (DECLARED) values never establish correlation and never populate `observed`.
 */
const model = z.strictObject({ provider: s4IdSchema, model: s4IdSchema, variant: s4IdSchema.optional() });
const source = z.enum(["OBSERVED", "DECLARED"]);
const evidenceSchema = z.object({
  requested: model.optional(), configured: model.optional(), recommended: model.optional(), selected: model.optional(),
  toolCall: z.strictObject({ sessionId: s4IdSchema, callId: s4IdSchema, childSessionId: s4IdSchema.optional(), source }).optional(),
  child: z.strictObject({ sessionId: s4IdSchema, parentId: s4IdSchema.optional(), source }).optional(),
  messages: z.array(z.strictObject({ sessionId: s4IdSchema, messageId: s4IdSchema, model: model.optional(), variant: s4IdSchema.optional(), source })),
  result: z.strictObject({ state: z.enum(["SUCCESS", "FAILED"]), source }).optional(),
});

export type ModelRef = Readonly<z.infer<typeof model>>;
export type ExecutionEvidence = Readonly<{
  requested: ModelRef | undefined; configured: ModelRef | undefined; recommended: ModelRef | undefined; selected: ModelRef | undefined;
  toolCall: Readonly<{ sessionId: string; callId: string; childSessionId?: string; source: "OBSERVED" | "DECLARED" }> | undefined;
  child: Readonly<{ sessionId: string; parentId?: string; source: "OBSERVED" | "DECLARED" }> | undefined;
  messages: readonly Readonly<{ sessionId: string; messageId: string; model?: ModelRef; variant?: string; source: "OBSERVED" | "DECLARED" }>[];
  result: Readonly<{ state: "SUCCESS" | "FAILED"; source: "OBSERVED" | "DECLARED" }> | undefined;
}>;
export type ExecutionIdentity = Readonly<{
  correlation: "DIRECT" | "UNCORRELATED";
  requested?: ModelRef; configured?: ModelRef; recommended?: ModelRef; selected?: ModelRef;
  observed?: ModelRef;
  parentSession?: string; childSession?: string; toolCall?: string;
  result: "SUCCESS" | "FAILED" | "UNKNOWN";
  observedMatchesRecommended?: boolean;
  observedMatchesConfigured?: boolean;
}>;

const uncorrelated = (parts: Partial<ExecutionIdentity> = {}): ExecutionIdentity =>
  Object.freeze({ ...parts, correlation: "UNCORRELATED", result: "UNKNOWN" });
const same = (a: ModelRef, b: ModelRef): boolean => a.provider === b.provider && a.model === b.model && a.variant === b.variant;

export function correlateExecution(evidence: ExecutionEvidence): ExecutionIdentity {
  try {
    const parsed = evidenceSchema.safeParse(evidence);
    if (!parsed.success) return uncorrelated();
    const e = parsed.data;
    const planned = {
      ...(e.requested === undefined ? {} : { requested: Object.freeze({ ...e.requested }) }),
      ...(e.configured === undefined ? {} : { configured: Object.freeze({ ...e.configured }) }),
      ...(e.recommended === undefined ? {} : { recommended: Object.freeze({ ...e.recommended }) }),
      ...(e.selected === undefined ? {} : { selected: Object.freeze({ ...e.selected }) }),
    };
    const call = e.toolCall;
    const child = e.child;
    if (call === undefined || child === undefined || call.source !== "OBSERVED" || child.source !== "OBSERVED" ||
        call.childSessionId === undefined || child.sessionId !== call.childSessionId || child.parentId !== call.sessionId) {
      return uncorrelated(planned);
    }
    const seen = e.messages.filter(m => m.source === "OBSERVED" && m.sessionId === child.sessionId && m.model !== undefined)
      .map(m => ({ ...m.model!, ...(m.variant === undefined ? {} : { variant: m.variant }) }) as ModelRef);
    const first = seen[0];
    const observed = first !== undefined && seen.every(m => same(m, first)) ? Object.freeze({ ...first }) : undefined;
    const outcome = e.result !== undefined && e.result.source === "OBSERVED" ? e.result.state : "UNKNOWN";
    return Object.freeze({
      ...planned, correlation: "DIRECT", parentSession: call.sessionId, childSession: child.sessionId, toolCall: call.callId,
      ...(observed === undefined ? {} : {
        observed,
        ...(e.recommended === undefined ? {} : { observedMatchesRecommended: same(observed, e.recommended) }),
        ...(e.configured === undefined ? {} : { observedMatchesConfigured: same(observed, e.configured) }),
      }),
      result: outcome,
    });
  } catch {
    return uncorrelated();
  }
}
