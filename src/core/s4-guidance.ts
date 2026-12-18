import { s4IdSchema, type Candidate } from "./s4-registry";
import { resolveRequest, validateRequestBase, type RequestInput, type Resolution } from "./s4-resolution";
import type { ProjectRootStatus } from "./s4-model-config/project-root";
import type { SourceProjection } from "./s4-model-config/resolve-config";

const notice = "Advisory only; not authorization or proof of native executability.";

export type S4Guidance =
  | Readonly<{ state: "UNAVAILABLE"; reason: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"]; notice: string }>
  | Readonly<{ state: "CANDIDATE_ONLY"; candidate: Extract<Resolution, { state: "CANDIDATE_ONLY" }>["candidate"]; nativeExecutable: false; notice: string }>;

/** Logical candidate only: no native model override, dispatch, or authority. */
export function formatS4Guidance(input: RequestInput): S4Guidance {
  const result = resolveRequest(input);
  if (result.state === "UNAVAILABLE") return Object.freeze({ ...result, notice });
  return Object.freeze({ ...result, nativeExecutable: false, notice });
}

/** Finite, documented limits: one parent context carries at most this many named requests and characters. */
export const S4_MAX_REQUESTS = 16;
export const S4_MAX_GUIDANCE_CHARS = 8192;

export type S4NamedRequest = Readonly<{
  id: string;
  agent?: string;
  category?: string;
  explicit?: Candidate;
  allowFallback?: boolean;
}>;
export type S4NativeModel = Readonly<{ provider: string; model: string; variant?: string }>;
/** Model configuration metadata recorded at activation (new format only); never read by guidance/resolution. */
/** `projectRoot` is the root status of the activation read this snapshot was built from (never re-evaluated). */
export type ModelConfigMeta = Readonly<{ profile: string; revision: string; source: SourceProjection; projectRoot?: ProjectRootStatus }>;
export type S4MultiInput = Readonly<{
  /** Snapshot and policy shared by every request; per-request fields are supplied by `requests`. */
  base: Omit<RequestInput, "agent" | "category" | "explicit" | "allowFallback">;
  requests: readonly S4NamedRequest[];
  /** Models configured on Native agents at snapshot time. Absent entries mean "not configured/unknown". */
  nativeModels?: ReadonlyMap<string, S4NativeModel>;
  /** Present only for a new-format (justice.jsonc) activation; legacy input omits it. */
  configMeta?: ModelConfigMeta;
}>;

export type S4BindingStatus = "MATCHING" | "DIFFERENT" | "NOT_CONFIGURED";
export type S4RequestGuidance = Readonly<{
  id: string;
  agent?: string;
  category?: string;
  profile?: string;
  state: "CANDIDATE_ONLY" | "UNAVAILABLE";
  candidate?: Candidate;
  reason?: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"];
  nativeAgent?: string;
  nativeModel?: S4NativeModel;
  binding?: S4BindingStatus;
}>;
export type S4MultiGuidance =
  | Readonly<{ state: "INVALID"; reason: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"] }>
  | Readonly<{ state: "OK"; entries: readonly S4RequestGuidance[]; omitted: number; text: string }>;

const byId = (x: S4NamedRequest, y: S4NamedRequest): number => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
const safe = (value: string | undefined): value is string => value !== undefined && s4IdSchema.safeParse(value).success;
const modelLabel = (m: { provider: string; model: string; variant?: string | undefined }): string =>
  `${m.provider}/${m.model}${m.variant === undefined ? "" : `#${m.variant}`}`;

function sameModel(native: S4NativeModel, candidate: Candidate): boolean {
  return native.provider === candidate.provider && native.model === candidate.model &&
    native.variant === candidate.variant;
}

function describe(request: S4NamedRequest, input: S4MultiInput): S4RequestGuidance {
  const single: RequestInput = {
    ...input.base,
    ...(request.agent === undefined ? {} : { agent: request.agent }),
    ...(request.category === undefined ? {} : { category: request.category }),
    ...(request.explicit === undefined ? {} : { explicit: request.explicit }),
    ...(request.allowFallback === undefined ? {} : { allowFallback: request.allowFallback }),
  };
  const result = resolveRequest(single);
  const category = input.base.registry.categories.find(c => c.id === request.category);
  const nativeAgent = request.agent ?? input.base.registry.workers.find(w => w.category === request.category)?.nativeAgent;
  const policy = nativeAgent === undefined ? undefined : input.base.agents.find(a => a.agent === nativeAgent);
  const profile = category?.profile ?? policy?.profile;
  const nativeModel = nativeAgent === undefined ? undefined : input.nativeModels?.get(nativeAgent);
  const shown = nativeModel !== undefined && safe(nativeModel.provider) && safe(nativeModel.model) &&
    (nativeModel.variant === undefined || safe(nativeModel.variant)) ? nativeModel : undefined;
  const head = {
    id: request.id,
    ...(safe(request.agent) ? { agent: request.agent } : {}),
    ...(safe(request.category) ? { category: request.category } : {}),
    ...(profile === undefined ? {} : { profile }),
    ...(safe(nativeAgent) ? { nativeAgent } : {}),
  };
  if (result.state === "UNAVAILABLE") return Object.freeze({ ...head, state: "UNAVAILABLE", reason: result.reason });
  const binding: S4BindingStatus = shown === undefined ? "NOT_CONFIGURED" : sameModel(shown, result.candidate) ? "MATCHING" : "DIFFERENT";
  return Object.freeze({
    ...head, state: "CANDIDATE_ONLY", candidate: result.candidate, binding,
    ...(shown === undefined ? {} : { nativeModel: Object.freeze({ ...shown }) }),
  });
}

function renderEntry(entry: S4RequestGuidance): string {
  const lines = [`Request: ${entry.id}`];
  if (entry.category !== undefined) lines.push(`  Category: ${entry.category}`);
  if (entry.nativeAgent !== undefined) lines.push(`  Native Agent: ${entry.nativeAgent}`);
  if (entry.profile !== undefined) lines.push(`  Profile: ${entry.profile}`);
  lines.push(`  Status: ${entry.state}`);
  if (entry.state === "UNAVAILABLE") {
    lines.push(`  Reason: ${entry.reason ?? "UNKNOWN"}`);
    return lines.join("\n");
  }
  if (entry.candidate !== undefined) lines.push(`  Recommended Model: ${modelLabel(entry.candidate)}`);
  lines.push(`  Native Agent Model: ${entry.nativeModel === undefined ? "NOT_CONFIGURED" : modelLabel(entry.nativeModel)}`);
  lines.push(`  Native Model Binding: ${entry.binding ?? "NOT_CONFIGURED"}`);
  if (entry.binding === "DIFFERENT") lines.push("  Note: reference candidate only; the native agent keeps its configured model.");
  return lines.join("\n");
}

const HEADER = "Justice S4 — Advisory Model Guidance (not authorization; availability is user-supplied; native execution is unverified)";
const FOOTER = [
  "Select the request that matches the current task. Nothing here is dispatched automatically.",
  "Use native delegation and preserve native permissions. Do not override a model the user explicitly requested.",
].join("\n");

/**
 * Resolves each named request with the existing resolver over one shared snapshot.
 * Configuration-wide faults stop all guidance; a request that cannot be resolved is reported as UNAVAILABLE alone.
 * Requests never borrow each other's candidates.
 */
export function formatS4MultiGuidance(input: S4MultiInput): S4MultiGuidance {
  const invalid = (reason: Extract<Resolution, { state: "UNAVAILABLE" }>["reason"]): S4MultiGuidance =>
    Object.freeze({ state: "INVALID", reason });
  if (input.requests.length === 0 || input.requests.length > S4_MAX_REQUESTS) return invalid("INVALID");
  const ids = new Set<string>();
  for (const request of input.requests) {
    if (!safe(request.id) || ids.has(request.id)) return invalid(ids.has(request.id) ? "CONFLICT" : "INVALID");
    ids.add(request.id);
  }
  const base = validateRequestBase(input.base);
  if (base !== undefined && base.state === "UNAVAILABLE") return invalid(base.reason);
  const entries = [...input.requests].sort(byId).map(request => describe(request, input));
  const budget = S4_MAX_GUIDANCE_CHARS - HEADER.length - FOOTER.length - 64;
  const shown: string[] = [];
  let used = 0;
  for (const entry of entries) {
    const rendered = renderEntry(entry);
    if (used + rendered.length + 1 > budget) break;
    shown.push(rendered);
    used += rendered.length + 1;
  }
  const omitted = entries.length - shown.length;
  const text = [HEADER, ...shown, ...(omitted > 0 ? [`(${omitted} request(s) omitted: output limit)`] : []), FOOTER].join("\n\n");
  return Object.freeze({ state: "OK", entries: Object.freeze(entries), omitted, text });
}
