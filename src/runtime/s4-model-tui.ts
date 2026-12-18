// src/runtime/s4-model-tui.ts
//
// TUI side of `/justice-model` (Model Manager). Human interface only:
//  - one slash command + one palette entry; the existing Daily/S4 commands are untouched,
//  - the Server plugin (`justice-model-config` RPC) is the only configuration manager; this module keeps an
//    unsaved Draft for the lifetime of one open Manager and persists nothing,
//  - it uses only the public Native TUI surface (`keymap.layer`, `ui.router`, `ui.toast`, `ui.dialog.*`,
//    `client.rpc`); never prompt / synthetic messages / LLM / public Tools, never session creation, and no
//    automatic retry. A missing optional dialog capability degrades to read-only text.
// Structural typing only (no `@opencode/*` runtime import). Nothing here applies a model to a Native execution.
//
// Screens by purpose (public V2.3.2 dialog API only):
//  - read-only screens (status, definition detail, preview, manual guidance, catalog detail) use the shared
//    pager (`dialog-pager.ts`: alert / confirm "Next" / "Close"): no search box, no selection cursor,
//    nothing cut off;
//  - menus use `dialog.select`. The public `DialogSelectOptions` has no flag to hide the search box and
//    `dialog.show` needs a JSX element (a new runtime dependency), so menus keep the Native search box;
//  - Provider / Model / Catalog / long candidate lists rely on that search box.

import { toProjectRootStatus } from "../core/s4-model-config/project-root";
import { showPagedDialog } from "./dialog-pager";
import type { ModelRef, ModelSpec } from "../core/s4-model-config/schema";
import {
  MODEL_CONFIG_RPC_DEFINITION,
  parseManagerRequest,
  parseManagerResponse,
  type ManagerProjection,
  type ManagerRequest,
  type ManagerResponse,
  type RequestView,
} from "./s4-model-config/manager-rpc";
import type { ConfigEdit, ConfigScope, EditSection } from "./s4-model-config/store";

export type ReadData = Extract<ManagerProjection, { kind: "read" }>;
export type PreviewData = Extract<ManagerProjection, { kind: "preview" }>;

export interface SelectOption<Value> {
  readonly title: string;
  readonly value: Value;
  readonly description?: string;
  readonly footer?: string;
  readonly category?: string;
  readonly disabled?: boolean;
}

/** Narrow slice of the Host TUI plugin context used here (public V2.3.2 shapes). */
export interface ModelConfigTuiContext {
  readonly location: { readonly directory?: unknown } | undefined;
  readonly client: {
    rpc(definition: typeof MODEL_CONFIG_RPC_DEFINITION): {
      execute(
        input: ManagerRequest,
        options?: { readonly signal?: AbortSignal; readonly location?: { readonly directory: string } },
      ): Promise<unknown>;
    };
  };
  readonly keymap: {
    layer(
      factory: () => {
        readonly mode?: string;
        readonly commands?: ReadonlyArray<{
          readonly id?: string;
          readonly title?: string;
          readonly description?: string;
          readonly group?: string;
          readonly palette?: true;
          readonly slash?: { readonly name: string };
          readonly run: () => void | false | Promise<void>;
        }>;
      },
    ): void;
  };
  /** Optional terminal size, used only to size dialog pages. */
  readonly renderer?: { readonly height?: unknown; readonly width?: unknown };
  readonly ui: {
    readonly router: { current(): { readonly type: string; readonly sessionID?: string } };
    readonly toast: {
      show(options: { readonly title?: string; readonly message: string; readonly variant?: "info" | "success" | "warning" | "error"; readonly duration?: number }): void;
    };
    readonly dialog: {
      alert(options: { readonly title: string; readonly message: string }): Promise<void>;
      confirm?(options: { readonly title: string; readonly message: string; readonly label?: { readonly confirm?: string; readonly cancel?: string } }): Promise<boolean | undefined>;
      prompt?(options: { readonly title: string; readonly description?: string; readonly placeholder?: string; readonly value?: string }): Promise<string | undefined>;
      select?<Value>(options: {
        readonly title: string;
        readonly placeholder?: string;
        readonly options: readonly SelectOption<Value>[];
        readonly current?: Value;
      }): Promise<Value | undefined>;
      set?(options: { readonly size?: "medium" | "large" | "xlarge"; readonly centered?: boolean }): void;
    };
  };
}

export interface ModelConfigTuiPlugin {
  readonly id: string;
  readonly setup: (context: ModelConfigTuiContext) => () => void;
}

export const MODEL_TUI_COMMAND = "justice-model";
export const MODEL_TUI_PLUGIN_ID = "justice-model-manager-tui";
const RPC_TIMEOUT_MS = 45_000;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/u;
const MAX_CHAIN = 16;
const MAX_REQUESTS = 16;
const MAX_DIAGNOSTIC_LINES = 100;

const UNKNOWN_TEXT = "Justice: the Model Manager result is UNKNOWN (timeout or transport failure). Nothing was retried; reopen /justice-model to reload.";
const INVALID_TEXT = "Justice: the Model Manager response was not valid and was not used. Reopen /justice-model to reload.";
const NO_SESSION_TEXT = "Justice: open a session first, then run /justice-model (a session is never created automatically).";
const UNAVAILABLE_TEXT = "Justice: Model Manager is unavailable in this view.";
const BUSY_TEXT = "Justice: the Model Manager is already open.";
const NEXT_ON = "Configuration changes apply only at the next explicit S4 ON (/justice-s4-on). The active Session snapshot and Native execution are not changed.";

type Kind = EditSection;
const KINDS: readonly Kind[] = ["modelAliases", "agents", "categories"];
const KIND_TITLE: Readonly<Record<Kind, string>> = { modelAliases: "Model Aliases", agents: "Agents", categories: "Categories" };
const KIND_ONE: Readonly<Record<Kind, string>> = { modelAliases: "alias", agents: "agent", categories: "category" };

type Definition = Readonly<{ id: string; models: readonly string[]; spec?: ModelSpec; categories?: readonly string[]; agent?: string }>;

// ---------------------------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------------------------

export type Draft = { scope: ConfigScope; edits: ConfigEdit[]; policyConfirmed: boolean };
export const emptyDraft = (scope: ConfigScope = "global"): Draft => ({ scope, edits: [], policyConfirmed: false });

const editKey = (edit: ConfigEdit): string =>
  edit.kind === "put" || edit.kind === "remove" ? `${edit.profile ?? ""}|${edit.section}|${edit.id}`
  : edit.kind === "activeProfile" ? "activeProfile"
  : edit.kind === "request" ? `request|${edit.id}`
  : edit.kind === "policyAgent" ? `policyAgent|${edit.agent}`
  : `policy|${edit.ref}`;

const isRemoveEdit = (edit: ConfigEdit): boolean =>
  edit.kind === "remove" || ((edit.kind === "request" || edit.kind === "policyModel" || edit.kind === "policyAgent") && edit.op === "remove");
export const isPolicyEdit = (edit: ConfigEdit): boolean => edit.kind === "policyModel" || edit.kind === "policyAgent";

/** Whether the saved file of `scope` already holds the thing an edit targets. */
function savedHas(read: ReadData, scope: ConfigScope, edit: ConfigEdit): boolean {
  switch (edit.kind) {
    case "put":
    case "remove":
      return layerDefs(read, scope, edit.section, edit.profile).some((d) => d.id === edit.id);
    case "request":
      return savedRequests(read, scope).some((r) => r.id === edit.id);
    case "policyModel":
      return scope === "global" && read.layers.global?.policy?.some((p) => p.model === edit.ref) === true;
    case "policyAgent":
      return scope === "global" && read.layers.global?.policyAgents?.some((p) => p.agent === edit.agent) === true;
    case "activeProfile":
      return false;
  }
}

function layerDefs(read: ReadData, scope: ConfigScope, kind: Kind, profile: string | undefined): readonly Definition[] {
  const layer = read.layers[scope];
  if (layer === undefined) return [];
  if (profile === undefined) return kind === "modelAliases" ? layer.aliases : kind === "agents" ? layer.agents : layer.categories;
  const overlay = layer.profiles.find((p) => p.id === profile);
  if (overlay === undefined) return [];
  return kind === "modelAliases" ? overlay.aliases : kind === "agents" ? overlay.agents : overlay.categories;
}

type SavedRequest = RequestView;
type EffectiveRequest = RequestView & { readonly layer: string };
/** A response from an older Server may lack the Request projections: treat them as empty instead of failing the screen. */
const savedRequests = (read: ReadData, scope: ConfigScope): readonly SavedRequest[] =>
  (read.layers[scope] as { requests?: readonly SavedRequest[] } | undefined)?.requests ?? [];
const effectiveRequests = (read: ReadData): readonly EffectiveRequest[] =>
  (read.effective as { requests?: readonly EffectiveRequest[] } | undefined)?.requests ?? [];

/** Alias IDs visible from a target scope, draft, and optional profile overlay. */
export function aliasIds(read: ReadData, draft: Draft, profile: string | undefined): readonly string[] {
  const ids = new Set<string>();
  const targetScopes: readonly ConfigScope[] = draft.scope === "global" ? ["global"] : ["global", "project"];
  for (const scope of targetScopes) {
    const scopedIds = new Set(layerDefs(read, scope, "modelAliases", undefined).map((definition) => definition.id));
    if (scope === draft.scope) {
      for (const edit of draft.edits) {
        if ((edit.kind !== "put" && edit.kind !== "remove") || edit.section !== "modelAliases" || edit.profile !== undefined) continue;
        if (edit.kind === "put") scopedIds.add(edit.id);
        else scopedIds.delete(edit.id);
      }
    }
    for (const id of scopedIds) ids.add(id);
  }
  if (profile !== undefined) {
    const projectProfileExists = read.layers.project?.profiles.some((entry) => entry.id === profile) === true
      || (draft.scope === "project" && draft.edits.some((edit) =>
        (edit.kind === "put" || edit.kind === "remove") && edit.profile === profile,
      ));
    const globalProfileExists = read.layers.global?.profiles.some((entry) => entry.id === profile) === true
      || (draft.scope === "global" && draft.edits.some((edit) =>
        (edit.kind === "put" || edit.kind === "remove") && edit.profile === profile,
      ));
    const profileScope: ConfigScope | undefined = draft.scope === "global"
      ? (globalProfileExists ? "global" : undefined)
      : projectProfileExists
        ? "project"
        : globalProfileExists ? "global" : undefined;
    if (profileScope !== undefined) {
      const overlayIds = new Set(layerDefs(read, profileScope, "modelAliases", profile).map((definition) => definition.id));
      if (profileScope === draft.scope) {
        for (const edit of draft.edits) {
          if ((edit.kind !== "put" && edit.kind !== "remove") || edit.section !== "modelAliases" || edit.profile !== profile) continue;
          if (edit.kind === "put") overlayIds.add(edit.id);
          else overlayIds.delete(edit.id);
        }
      }
      for (const id of overlayIds) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

/** Adds/replaces a draft edit; removing something that exists only in the draft just drops the draft put. */
export function addEdit(draft: Draft, read: ReadData, edit: ConfigEdit): void {
  const key = editKey(edit);
  const existing = draft.edits.findIndex((e) => editKey(e) === key);
  if (isRemoveEdit(edit) && existing !== -1) {
    draft.edits.splice(existing, 1);
    if (savedHas(read, draft.scope, edit)) draft.edits.push(edit);
    return;
  }
  if (existing !== -1) draft.edits.splice(existing, 1);
  draft.edits.push(edit);
}

const isDefinition = (edit: ConfigEdit): edit is Extract<ConfigEdit, { kind: "put" }> => edit.kind === "put";

/** `p/m#v` labels of every concrete (non-alias) model a Draft selects. */
export function concreteRefs(draft: Draft): readonly string[] {
  const out = new Set<string>();
  const add = (ref: unknown, variant?: unknown): void => {
    if (typeof ref !== "string" || ref.startsWith("@")) return;
    out.add(typeof variant === "string" && !ref.includes("#") ? `${ref}#${variant}` : ref);
  };
  for (const edit of draft.edits) {
    if (isDefinition(edit)) {
      const def = edit.def as { model?: unknown; models?: unknown; variant?: unknown } | null;
      if (Array.isArray(def?.models)) {
        for (const ref of def.models) {
          if (typeof ref === "object" && ref !== null) add((ref as { model?: unknown }).model, (ref as { variant?: unknown }).variant);
          else add(ref);
        }
      } else add(def?.model, def?.variant);
    } else if (edit.kind === "request" && edit.op === "put") {
      const explicit = (edit.def as { explicit?: unknown } | null)?.explicit;
      if (typeof explicit === "object" && explicit !== null) add((explicit as { model?: unknown }).model, (explicit as { variant?: unknown }).variant);
      else add(explicit);
    } else if (edit.kind === "policyAgent" && edit.op === "put") {
      for (const ref of edit.models) add(ref);
    }
  }
  return [...out];
}

/** Concrete refs a Draft selects that Global Policy does not list yet (used to offer an explicit Policy edit). */
export function missingPolicyRefs(draft: Draft, read: ReadData): readonly string[] {
  const listed = new Set((read.layers.global?.policy ?? []).map((p) => p.model));
  for (const edit of draft.edits) if (edit.kind === "policyModel" && edit.op === "put") listed.add(edit.ref);
  return concreteRefs(draft).filter((ref) => !listed.has(ref));
}

const short = (digest: string | undefined): string => (digest === undefined ? "UNKNOWN" : digest.slice(0, 12));

/** What a Quick Setup Draft contains so far (counts of the user's own base-layer edits) and what is still missing. */
export function setupChecklist(read: ReadData, draft: Draft): Readonly<{
  aliases: number; agents: number; categories: number; requests: number; missingPolicy: readonly string[];
}> {
  const count = (section: Kind): number => draft.edits.filter((e) => e.kind === "put" && e.section === section && e.profile === undefined).length;
  return {
    aliases: count("modelAliases"),
    agents: count("agents"),
    categories: count("categories"),
    requests: draft.edits.filter((e) => e.kind === "request" && e.op === "put").length,
    missingPolicy: missingPolicyRefs(draft, read),
  };
}

// ---- where the files live (UX-06) -------------------------------------------------------------
// The Server plugin resolves the Global directory from ITS OWN environment (fixed upstream rule:
// `XDG_CONFIG_HOME` when set and non-empty, else `~/.config`, then `opencode`). No absolute path is
// requested or projected: the user reads the rule and checks their own shell.
export const GLOBAL_FILE_TEXT = "$XDG_CONFIG_HOME/opencode/justice.jsonc (~/.config/opencode/justice.jsonc when XDG_CONFIG_HOME is unset or empty)";
export const PROJECT_FILE_TEXT = "<project root>/.opencode/justice.jsonc";

export function renderLocationGuidance(): readonly string[] {
  return [
    "Where the configuration files live",
    `  Global : ${GLOBAL_FILE_TEXT}`,
    `  Project: ${PROJECT_FILE_TEXT}`,
    "  The Justice server plugin reads the Global file using the XDG_CONFIG_HOME of the process that runs the Host.",
    "  If you start the Host through separate launchers (for example a V1 and a V2 launcher with different",
    "  XDG_CONFIG_HOME values), each one has its own Global file. Check the value in the shell that starts the Host:",
    "    printf '%s\\n' \"${XDG_CONFIG_HOME:-$HOME/.config}/opencode/justice.jsonc\"",
    "  This screen never shows or asks for an absolute path.",
  ];
}

// ---- diagnostics (UX-04) ----------------------------------------------------------------------
const CATALOG_TEXT: Readonly<Record<string, string>> = {
  ENABLED: "enabled in the Native catalog",
  DISABLED: "DISABLED in the Native catalog",
  NOT_IN_CATALOG: "NOT in the Native catalog",
  VARIANT_MISMATCH: "this variant is not offered for the model in the Native catalog",
  NOT_CHAT: "not a chat model",
  CATALOG_UNAVAILABLE: "Native catalog unavailable (not checked)",
};
const AVAILABILITY_TEXT: Readonly<Record<string, string>> = {
  AVAILABLE: "AVAILABLE (declared in Global Policy)",
  UNAVAILABLE: "UNAVAILABLE (declared in Global Policy)",
  UNKNOWN: "UNKNOWN (not confirmed)",
  NO_POLICY: "no Global Policy entry",
};

const REASON_TEXT: Readonly<Record<string, string>> = {
  POLICY_REFERENCE_MISSING: "Global Policy does not list a selected model. Policy is never created automatically.",
  LEGACY_ONLY: "Only legacy options.s4 exists; it is not converted automatically.",
  POLICY_CONFIRMATION_REQUIRED: "Global Policy edits need an explicit confirmation.",
  POLICY_SCOPE_INVALID: "Policy can only be edited in the Global file.",
  TARGET_NOT_FOUND: "A definition to remove does not exist in the selected file.",
  UNKNOWN_ALIAS: "A referenced alias does not exist.",
  ALIAS_CYCLE: "Aliases reference each other in a cycle.",
  STRUCTURE_INVALID: "The change breaks a reference between agents/categories.",
  INVALID_SCHEMA: "The definition does not match the configuration schema.",
  ROOT_UNVERIFIED: "The project root could not be verified.",
  READ_UNAVAILABLE: "The configuration could not be read.",
  LIMIT_EXCEEDED: "A configuration limit was exceeded.",
  INVALID_MODEL_REF: "A model reference is not valid.",
  DUPLICATE_CANDIDATE: "A model chain lists the same model twice.",
  UNKNOWN_PROFILE: "The selected Profile does not exist.",
  BASE_INVALID: "The Compiler rejected the configuration as a whole.",
  JSONC_SYNTAX: "The configuration file is not valid JSONC.",
  DUPLICATE_KEY: "The configuration file repeats a key.",
  MIXED_FORMAT: "Modern justice.jsonc and legacy options.s4 are both present.",
};

/** A concrete next step for a (reason, key path) pair. Fixed texts only; `at` is already a sanitized key path. */
export function problemHint(reason: string | undefined, at: string | undefined): string | undefined {
  const where = at === undefined ? "" : ` at ${at}`;
  switch (reason) {
    case "INVALID_SCHEMA":
      if (at === "requests") return "The requests value must be an object keyed by Request ID. If it is not an object, correct its type; if it is empty, add a Request (an agent or a category is required), then Preview again.";
      if (at?.startsWith("requests.") === true) return "A Request is not valid: it needs an agent or a category; only agent, category, explicit and allowFallback are allowed. Fix it under Requests.";
      if (at?.startsWith("policy") === true) return "Global Policy does not match the schema. Re-enter the entry under Global Policy.";
      return at === undefined ? undefined : `Check the definition${where}.`;
    case "UNKNOWN_ALIAS":
      return `An alias referenced${where} is not defined. Define it under Model Aliases or choose a Native model instead.`;
    case "POLICY_REFERENCE_MISSING":
      if (at?.startsWith("policy.agents") === true) return "An Agent's allowed-model list names a model that Global Policy (models) does not list. Add that model under Global Policy first.";
      return `Global Policy has no entry for a model used${where}. Add it under Global Policy (you give the billing reference; availability stays UNKNOWN unless you confirm otherwise).`;
    case "STRUCTURE_INVALID":
      return `A link between an Agent and a Category${where} points to something that is not defined. Define the missing Agent/Category or remove the link.`;
    case "INVALID_MODEL_REF":
      return `The model reference${where} is not usable. Use provider/model or provider/model#variant from the Native catalog, or @alias for a defined alias.`;
    case "ALIAS_CYCLE":
      return `Aliases refer to each other${where}. Break the cycle by pointing one alias at a Native model.`;
    case "DUPLICATE_CANDIDATE":
      return `A chain${where} lists the same candidate twice. Remove the duplicate.`;
    case "UNKNOWN_PROFILE":
      return "The active Profile is not defined. Select an existing Profile or define it under Profiles.";
    case "BASE_INVALID":
      return "Check that every Agent is a Native agent and read the candidate diagnostics in Status / Effective Configuration.";
    case "LIMIT_EXCEEDED":
      return `A size limit was exceeded${where} (for example more than ${MAX_REQUESTS} Requests or ${MAX_CHAIN} models in a chain). Remove entries.`;
    case "LEGACY_ONLY":
      return "Create justice.jsonc manually (see README) or remove options.s4; nothing is converted automatically.";
    default:
      return undefined;
  }
}

/** Problems of the saved configuration (not of a Draft): format error, or an Effective Configuration that could not be built. */
export function configProblemLines(read: ReadData): readonly string[] {
  const reason = read.format === "INVALID" || read.format === "UNAVAILABLE" ? read.formatReason : read.effective === undefined ? read.effectiveReason : undefined;
  if (reason === undefined) return [];
  const at = read.format === "INVALID" || read.format === "UNAVAILABLE" ? read.formatAt : read.effectiveAt;
  const hint = problemHint(reason, at);
  const rootTag = toProjectRootStatus(read.projectRoot);
  const text = reason === "ROOT_UNVERIFIED" && (rootTag === "MAIN" || rootTag === "LINKED_WORKTREE")
    ? "The Global configuration directory could not be determined."
    : REASON_TEXT[reason];
  return [
    `Configuration problem: ${text ?? "The saved configuration is not usable."} [${reason}${at === undefined ? "" : ` at ${at}`}]`,
    ...(hint === undefined ? [] : [`  Next: ${hint}`]),
  ];
}

/** Candidates whose catalog / availability / Agent Policy state is not clean; the three kinds of "not usable" stay distinct. */
export function candidateProblemLines(read: ReadData): readonly string[] {
  const out: string[] = [];
  const effective = read.effective;
  if (effective === undefined) return out;
  const scan = (kind: string, id: string, candidates: readonly { model: string; catalog: string; availability: string; agentPolicy?: string }[]): void => {
    for (const c of candidates) {
      const notes: string[] = [];
      if (c.catalog !== "ENABLED") notes.push(`catalog: ${CATALOG_TEXT[c.catalog] ?? c.catalog}`);
      if (c.availability !== "AVAILABLE") notes.push(`availability: ${AVAILABILITY_TEXT[c.availability] ?? c.availability}`);
      if (c.agentPolicy === "NOT_ALLOWED") notes.push("Agent Policy: this Agent is not allowed to use it");
      else if (c.agentPolicy === "NO_AGENT_POLICY") notes.push("Agent Policy: none for this Agent");
      if (notes.length > 0) out.push(`  ${kind} ${id}: ${c.model} — ${notes.join("; ")}`);
    }
  };
  for (const a of effective.agents) scan("agent", a.id, a.candidates);
  for (const c of effective.categories) scan("category", c.id, c.candidates);
  if (out.length > MAX_DIAGNOSTIC_LINES) {
    const rest = out.length - MAX_DIAGNOSTIC_LINES;
    out.length = MAX_DIAGNOSTIC_LINES;
    out.push(`  (${rest} more candidate note(s) not listed here; see each definition)`);
  }
  return out;
}

const modelRefLabel = (ref: ModelRef): string => typeof ref === "string" ? ref : `${ref.model}${ref.variant === undefined ? "" : `#${ref.variant}`}`;

const requestText = (r: { agent?: string; category?: string; explicit?: ModelRef; allowFallback?: boolean }): string =>
  [
    r.agent === undefined ? undefined : `agent=${r.agent}`,
    r.category === undefined ? undefined : `category=${r.category}`,
    r.explicit === undefined ? undefined : `explicit=${modelRefLabel(r.explicit)}`,
    r.allowFallback === undefined ? undefined : `allowFallback=${r.allowFallback}`,
  ].filter((x): x is string => x !== undefined).join(" ") || "(empty)";

function presetLines(presets: ReadData["presets"]): readonly string[] {
  if (presets === undefined || presets.status !== "AVAILABLE") return ["Model Preset: UNAVAILABLE"];
  const { plugin, lastDecision: d } = presets.snapshot;
  if (plugin !== "ENABLED") return [`Model Preset: ${plugin}`];
  const lines = ["Model Preset: ENABLED (last observed decision; not the current execution, S4 recommendation, or native configured model)"];
  const unknown = presets.snapshot.unknownDisabled;
  if (unknown !== undefined && unknown.length > 0) {
    lines.push(`  Warning: Unknown disabled preset IDs (ignored): ${unknown.join(", ")}`, "  Use preset IDs, not model IDs.");
  }
  const m = d.observedModel;
  if (d.state !== "NOT_OBSERVED" && m !== undefined) {
    lines.push(`  Observed model: ${m.providerID === undefined ? "" : `${m.providerID}/`}${m.id}${m.variant === undefined ? "" : ` variant=${m.variant}`}`);
  }
  if (d.state === "NOT_OBSERVED") return [...lines, "  Decision: NOT_OBSERVED"];
  const parts: string[] = [d.state];
  if (d.presetId !== undefined) parts.push(`preset=${d.presetId}`);
  if (d.presetRevision !== undefined) parts.push(`rev=${d.presetRevision}`);
  if (d.matchBasis !== undefined) parts.push(`match=${d.matchBasis}`);
  if (d.state === "APPLIED") parts.push(`added=${d.addedChars} chars/${d.addedBytes} bytes`);
  if (d.residualMarker === true) parts.push("RESIDUAL_MARKER (anomaly)");
  else if (d.state === "STALE_PRESET_DETECTED") parts.push("(anomaly)");
  return [...lines, `  Decision: ${parts.join(" ")}`];
}

export function renderStatus(read: ReadData, draft: Draft): readonly string[] {
  const lines: string[] = [
    "Justice Model Manager — advisory only; not authorization",
    "",
    "Saved Configuration",
    `  format: ${read.format}${read.formatReason === undefined ? "" : ` (${read.formatReason}${read.formatAt === undefined ? "" : ` at ${read.formatAt}`})`}`,
    `  Global file: ${read.files.global}   Project file: ${read.files.project}`,
    `  Project Root: ${toProjectRootStatus(read.projectRoot)}`,
    `  revision: ${short(read.revision?.combined)} (global ${short(read.revision?.global)}, project ${short(read.revision?.project)})`,
    ...configProblemLines(read),
    "",
    ...renderLocationGuidance(),
  ];
  if (read.effective !== undefined) {
    lines.push("", `Effective Configuration (profile: ${read.effective.profile}, from ${read.effective.profileLayer})`);
    for (const kind of KINDS) {
      const items = kind === "modelAliases" ? read.effective.aliases : kind === "agents" ? read.effective.agents : read.effective.categories;
      lines.push(`  ${KIND_TITLE[kind]}: ${items.length === 0 ? "(none)" : ""}`);
      for (const item of items) {
        const chain = "candidates" in item ? item.candidates.map((c) => c.model) : item.models;
        lines.push(`    ${item.id} [${item.layer}] -> ${chain.join(" > ")}`);
      }
    }
    const requests = effectiveRequests(read);
    lines.push(`  Requests: ${requests.length === 0 ? "(none)" : ""}`);
    for (const r of requests) lines.push(`    ${r.id} [${r.layer}] ${requestText(r)}`);
    const notes = candidateProblemLines(read);
    if (notes.length > 0) lines.push("", "Candidate notes (a listed model is only a candidate; none of this proves availability, billing or quota)", ...notes);
  } else {
    lines.push("", `Effective Configuration: NOT AVAILABLE${read.effectiveReason === undefined ? "" : ` (${read.effectiveReason}${read.effectiveAt === undefined ? "" : ` at ${read.effectiveAt}`})`}`);
  }
  const globalLayer = read.layers.global;
  lines.push("", "Global Policy (the only place that lists allowed models; never inferred)");
  lines.push(`  Models: ${globalLayer?.policy === undefined || globalLayer.policy.length === 0 ? "(none)" : ""}`);
  for (const p of globalLayer?.policy ?? []) lines.push(`    ${p.model} availability=${p.availability}`);
  lines.push(`  Agent allowances: ${globalLayer?.policyAgents === undefined || globalLayer.policyAgents.length === 0 ? "(none)" : ""}`);
  for (const a of globalLayer?.policyAgents ?? []) lines.push(`    ${a.agent}: models ${a.models.length === 0 ? "(none)" : a.models.join(", ")}; categories ${a.categories === undefined || a.categories.length === 0 ? "(none)" : a.categories.join(", ")}`);
  lines.push("", `Draft Configuration: ${draft.edits.length === 0 ? "none" : `${draft.edits.length} unsaved edit(s), target ${draft.scope}`}`);
  const snap = read.snapshot;
  lines.push(
    "",
    `Active Session Snapshot: ${snap.state}${snap.profile === undefined ? "" : ` profile=${snap.profile}`}${snap.revision === undefined ? "" : ` revision=${snap.revision}`} (${snap.relation})`,
    "Recommended Model: see /justice-s4-status (advisory guidance of the active snapshot)",
    `Native Agent Configured Model: ${read.catalog.nativeConfigured.length === 0 ? "NOT_CONFIGURED / UNKNOWN" : read.catalog.nativeConfigured.map((c) => `${c.agent}=${c.model}`).join(", ")}`,
    `Observed Execution Model: ${read.observedExecutionModel}`,
    `Native application: ${read.nativeApplication} (configuration does not change Native execution)`,
    ...presetLines(read.presets),
    `Save: ${read.capability.save ? "available" : `UNAVAILABLE (${read.capability.saveReason ?? "UNKNOWN"}) — see Manual Edit Guidance`}`,
  );
  return lines;
}

const targetLabel = (scope: ConfigScope): string =>
  scope === "global" ? `Global ${GLOBAL_FILE_TEXT}` : `Project ${PROJECT_FILE_TEXT}`;

const compilerValidationText = (preview: PreviewData): string =>
  preview.compilerValidation === "COMPILED"
    ? "Compiler validation: COMPILED against the Native catalog."
    : "Compiler validation: SKIPPED (Native catalog unavailable).";

export function renderManual(preview: PreviewData): readonly string[] {
  const lines = [
    `Manual edit — target: ${targetLabel(preview.scope)}`,
    preview.scope === "global" ? "Note: a Global change may affect other projects (they were not audited)." : "Scope: this project only.",
    compilerValidationText(preview),
    "If the file does not exist yet, create it first with the content {\"schemaVersion\":1}.",
    "",
  ];
  for (const step of preview.manual) {
    const at = JSON.stringify(step.segments); // key path as segments: an id may contain dots, slashes or colons
    if (step.action === "REMOVE") lines.push(`  REMOVE  ${at}`);
    else if (step.incomplete === true || step.json === undefined) lines.push(`  SET     ${at} = (value too large to show completely: NOT a usable instruction; use a smaller draft)`);
    else lines.push(`  SET     ${at} = ${step.json}`);
    if (step.omittedKeys !== undefined) lines.push(`          (${step.omittedKeys.join(", ")} is not displayed: enter your own value)`);
  }
  lines.push(
    "",
    "Keep comments and other content as they are; edit only the keys above.",
    "Manual edits are NOT protected by an atomic compare-and-swap: if the file changes after this was computed, re-run Preview.",
    "",
    ...renderLocationGuidance(),
    "",
    NEXT_ON,
  );
  return lines;
}

export function renderPreview(preview: PreviewData): readonly string[] {
  const lines = [
    `Preview — target: ${targetLabel(preview.scope)}${preview.modified ? "" : " (no byte change)"}`,
    `Profile: ${preview.profileBefore ?? "UNKNOWN"} -> ${preview.profile ?? "UNKNOWN"}`,
    compilerValidationText(preview),
    "",
    "Definition changes:",
    ...preview.changes.map((c) => `  ${c.change.padEnd(8)} ${c.path}`),
    "",
    "Effective changes:",
    ...(preview.effectiveChanges.length === 0
      ? ["  (none)"]
      : preview.effectiveChanges.map((c) => `  ${c.kind} ${c.id}: ${c.before?.join(" > ") ?? "(none)"} -> ${c.after?.join(" > ") ?? "(removed)"}`)),
    "",
    preview.globalImpact === "MAY_AFFECT_OTHER_PROJECTS" ? "Impact: Global — may affect other projects (not audited)." : "Impact: this project only.",
    NEXT_ON,
  ];
  if (!preview.capability.save) lines.push("", "Save is UNAVAILABLE; use Manual Edit Guidance.", "", ...renderManual(preview));
  return lines;
}

export type CatalogModel = ReadData["catalog"]["models"][number];

/** Full, untruncated detail of one Native catalog model (UX-05): the complete IDs and every variant. */
export function renderCatalogModel(model: CatalogModel): readonly string[] {
  return [
    `${model.provider}/${model.model}`,
    "",
    `  provider: ${model.provider}`,
    `  model   : ${model.model}`,
    `  state   : ${model.enabled ? "enabled in the Native catalog" : "DISABLED in the Native catalog"}`,
    `  variants: ${model.variantCount !== undefined && model.variantCount > model.variants.length
      ? `${model.variants.length} shown of ${model.variantCount}`
      : model.variants.length === 0 ? "none" : String(model.variants.length)}`,
    ...model.variants.map((v) => `    ${model.provider}/${model.model}#${v}`),
    "",
    "A catalog entry is only a candidate. It does not confirm a contract, billing, authentication or quota,",
    "and it never proves availability or Global Policy.",
  ];
}

const reasonText = (reason: string | undefined, at: string | undefined): string => {
  const hint = problemHint(reason, at);
  return `${REASON_TEXT[reason ?? ""] ?? "The request was not accepted."}${hint === undefined ? "" : ` ${hint}`} [${reason ?? "UNKNOWN"}${at === undefined ? "" : ` at ${at}`}]`;
};

// ---------------------------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------------------------

type Call = Readonly<{ state: "ok"; response: ManagerResponse }> | Readonly<{ state: "unknown" }> | Readonly<{ state: "invalid" }>;

export function createModelConfigTuiPlugin(): ModelConfigTuiPlugin {
  return {
    id: MODEL_TUI_PLUGIN_ID,
    setup(ctx: ModelConfigTuiContext): () => void {
      let disposed = false;
      let active = false;
      /** Bumped by every opened Manager and by dispose; a result from an older view is never shown. */
      let viewToken = 0;

      const toast = (message: string, variant: "info" | "success" | "warning" | "error" = "info"): void => {
        try { ctx.ui.toast.show({ title: "Justice", message, variant, duration: 8000 }); } catch { /* fail-open */ }
      };

      const run = async (): Promise<void> => {
        try {
          if (disposed) return;
          let route: { type: string; sessionID?: string };
          try { route = ctx.ui.router.current(); } catch { toast(UNAVAILABLE_TEXT, "warning"); return; }
          const sessionID = route.type === "session" ? route.sessionID : undefined;
          // No selected session (home or otherwise): no RPC and never a session creation.
          if (typeof sessionID !== "string" || sessionID.length === 0) { toast(NO_SESSION_TEXT, "warning"); return; }
          const directory = ctx.location?.directory;
          if (typeof directory !== "string" || directory.length === 0) { toast(UNAVAILABLE_TEXT, "warning"); return; }
          if (active) { toast(BUSY_TEXT, "warning"); return; }
          active = true;
          viewToken += 1;
          const token = viewToken;
          try {
            await manage(sessionID, directory, token);
          } finally {
            active = false;
          }
        } catch {
          /* fail-open: a display failure must never reach the Host */
        }
      };

      const current = (sessionID: string, directory: string, token: number): boolean => {
        if (disposed || token !== viewToken) return false;
        try {
          const route = ctx.ui.router.current();
          return route.type === "session" && route.sessionID === sessionID && ctx.location?.directory === directory;
        } catch {
          return false;
        }
      };

      async function manage(sessionID: string, directory: string, token: number): Promise<void> {
        const live = (): boolean => current(sessionID, directory, token);
        const dialog = ctx.ui.dialog;

        const call = async (op: Omit<ManagerRequest, "sessionID" | "directory"> & Record<string, unknown>): Promise<Call> => {
          const request = parseManagerRequest({ ...op, sessionID, directory });
          if (request === null) return { state: "invalid" };
          try {
            const raw = await ctx.client.rpc(MODEL_CONFIG_RPC_DEFINITION).execute(request, { signal: AbortSignal.timeout(RPC_TIMEOUT_MS), location: { directory } });
            const response = parseManagerResponse(raw);
            return response === null ? { state: "invalid" } : { state: "ok", response };
          } catch {
            return { state: "unknown" }; // timeout or transport failure: UNKNOWN, never retried
          }
        };

        const note = async (title: string, message: string): Promise<void> => {
          if (!live()) return;
          try { await dialog.alert({ title, message }); } catch { /* fail-open */ }
        };

        /**
         * Read-only viewer (UX-01 / UX-08): the shared pager shows the whole text page by page (Next / Close;
         * Esc closes). No search box, no selection cursor, and no line is dropped. Without `dialog.confirm`
         * the full text is shown in a single alert instead of being cut.
         */
        const view = async (title: string, lines: readonly string[]): Promise<void> => {
          if (!live()) return;
          const message = lines.join("\n");
          await showPagedDialog({ dialog, renderer: ctx.renderer, title, message, isCurrent: live, multiPageWithoutConfirm: message });
        };

        const choose = async <V,>(title: string, options: readonly SelectOption<V>[], placeholder?: string): Promise<V | undefined> => {
          if (!live() || dialog.select === undefined) return undefined;
          try {
            const picked = await dialog.select<V>({ title, options, ...(placeholder === undefined ? {} : { placeholder }) });
            return live() ? picked : undefined;
          } catch { return undefined; }
        };
        const ask = async (title: string, description: string, placeholder?: string): Promise<string | undefined> => {
          if (!live() || dialog.prompt === undefined) return undefined;
          try {
            const text = await dialog.prompt({ title, description, ...(placeholder === undefined ? {} : { placeholder }) });
            return live() && typeof text === "string" ? text.trim() : undefined;
          } catch { return undefined; }
        };
        const confirm = async (title: string, message: string, ok = "Confirm"): Promise<boolean> => {
          if (!live() || dialog.confirm === undefined) return false;
          try {
            return (await dialog.confirm({ title, message, label: { confirm: ok, cancel: "Cancel" } })) === true && live();
          } catch { return false; }
        };

        const load = async (): Promise<ReadData | undefined> => {
          const result = await call({ op: "read" });
          if (!live()) return undefined;
          if (result.state === "unknown") { await note("Justice Model Manager", UNKNOWN_TEXT); return undefined; }
          if (result.state === "invalid") { await note("Justice Model Manager", INVALID_TEXT); return undefined; }
          const { response } = result;
          if (response.outcome !== "OK" || response.data?.kind !== "read") {
            await note("Justice Model Manager", `Justice: the Model Manager could not read the configuration. [${response.outcome}${response.reason === undefined ? "" : ` ${response.reason}`}]`);
            return undefined;
          }
          return response.data;
        };

        let read = await load();
        if (read === undefined) return;
        const draft = emptyDraft("global");
        let lastPreview: PreviewData | undefined;
        // Revision the current (non-empty) draft was made against. A draft is never rebased onto a newer one.
        let draftBase: string | undefined;

        const reload = async (notifyDraftDiscard = true): Promise<boolean> => {
          lastPreview = undefined; // a Preview/Manual Edit Guidance is never reused across a reload (even a failed one)
          const next = await load();
          if (next === undefined) return false;
          read = next;
          if (draft.edits.length === 0) draftBase = undefined;
          else if (draftBase !== next.revision?.combined) {
            draft.edits.length = 0;
            draft.policyConfirmed = false;
            draftBase = undefined;
            if (notifyDraftDiscard) {
              await note("Justice Model Manager", "The saved configuration changed after this draft was made. The unsaved draft was discarded (it is never applied to a newer revision automatically); make the edits again.");
            }
          }
          return true;
        };
        const staleRevisionGuidance = (reloaded: boolean): string => {
          if (!reloaded) {
            return "The server reported STALE_REVISION, but reloading failed. The Draft is retained against the previously loaded configuration; retry Reload before previewing it.";
          }
          if (draft.edits.length === 0) {
            return "The server reported STALE_REVISION; the saved configuration was reloaded and the Draft was discarded. Make the edits again.";
          }
          return "The server reported STALE_REVISION; the saved configuration was reloaded and the Draft is retained. Review it and Preview again.";
        };
        const dirty = (): void => {
          lastPreview = undefined;
          // A Policy confirmation belongs to the Policy edits it was given for; none left, none remembered.
          if (!draft.edits.some(isPolicyEdit)) draft.policyConfirmed = false;
          draftBase = draft.edits.length === 0 ? undefined : draftBase ?? read?.revision?.combined;
        };

        // ---- model selection ---------------------------------------------------------------
        const pickNative = async (): Promise<string | undefined> => {
          const catalog = read?.catalog;
          if (catalog === undefined || catalog.state !== "AVAILABLE" || catalog.models.length === 0) {
            const typed = await ask("Model reference", "Native catalog unavailable. Enter provider/model or provider/model#variant (validated by the Server).", "provider/model#variant");
            return typed !== undefined && typed.length > 0 && typed.length <= 1024 ? typed : undefined;
          }
          const providers = [...new Set(catalog.models.map((m) => m.provider))].sort((a, b) => a.localeCompare(b));
          const provider = await choose<string>("Provider", providers.map((p) => ({ title: p, value: p, description: `${catalog.models.filter((m) => m.provider === p).length} model(s)` })), "Filter providers");
          if (provider === undefined) return undefined;
          const models = catalog.models.filter((m) => m.provider === provider);
          const model = await choose<string>(
            `Model (${provider})`,
            models.map((m) => ({ title: m.model, value: m.model, description: `${provider}/${m.model} · ${m.enabled ? "enabled" : "DISABLED in the Native catalog"}`, footer: m.variants.length === 0 ? "no variants" : `variants: ${m.variants.join(", ")}` })),
            "Filter models",
          );
          if (model === undefined) return undefined;
          const variants = models.find((m) => m.model === model)?.variants ?? [];
          let variant: string | undefined;
          if (variants.length > 0) {
            const picked = await choose<string>(`Variant (${provider}/${model})`, [{ title: "(no variant)", value: "" }, ...variants.map((v) => ({ title: v, value: v }))]);
            if (picked === undefined) return undefined;
            variant = picked === "" ? undefined : picked;
          }
          return `${provider}/${model}${variant === undefined ? "" : `#${variant}`}`;
        };

        const pickRef = async (excludeAlias?: string, profile?: string): Promise<string | undefined> => {
          const aliases = read === undefined ? [] : aliasIds(read, draft, profile).filter((a) => a !== excludeAlias);
          const source = await choose<"native" | "alias" | "manual">("Select a model source", [
            { title: "Native model catalog", value: "native", description: "provider / model / variant" },
            ...(aliases.length === 0 ? [] : [{ title: "Alias reference", value: "alias" as const, description: `${aliases.length} alias(es)` }]),
            ...(dialog.prompt === undefined ? [] : [{ title: "Enter a reference manually", value: "manual" as const, description: "validated by the Server" }]),
          ]);
          if (source === "native") return pickNative();
          if (source === "alias") {
            const picked = await choose<string>("Alias", aliases.map((a) => ({ title: a, value: a })));
            return picked === undefined ? undefined : `@${picked}`;
          }
          if (source === "manual") {
            const typed = await ask("Model reference", "provider/model[#variant] or @alias", "provider/model#variant");
            return typed !== undefined && typed.length > 0 && typed.length <= 1024 ? typed : undefined;
          }
          return undefined;
        };

        const editChain = async (initial: readonly string[], excludeAlias?: string, profile?: string): Promise<readonly string[] | undefined> => {
          const chain = [...initial];
          for (;;) {
            if (!live()) return undefined;
            const picked = await choose<string>(
              `Model chain (${chain.length}/${MAX_CHAIN}) — order is the candidate order`,
              [
                ...chain.map((ref, i) => ({ title: `${i + 1}. ${ref}`, value: `item:${i}`, description: "select to reorder or remove" })),
                ...(chain.length < MAX_CHAIN ? [{ title: "Add a model…", value: "add" }] : []),
                { title: chain.length === 0 ? "Done (add at least one model first)" : "Done", value: "done", disabled: chain.length === 0 },
                { title: "Cancel", value: "cancel" },
              ],
            );
            if (picked === undefined || picked === "cancel") return undefined;
            if (picked === "done") return chain;
            if (picked === "add") {
              const ref = await pickRef(excludeAlias, profile);
              if (ref !== undefined && !chain.includes(ref)) chain.push(ref);
              continue;
            }
            const index = Number(picked.slice(5));
            const action = await choose<"up" | "down" | "remove" | "back">(`Item ${index + 1}: ${chain[index] ?? ""}`, [
              { title: "Move up", value: "up", disabled: index === 0 },
              { title: "Move down", value: "down", disabled: index >= chain.length - 1 },
              { title: "Remove", value: "remove" },
              { title: "Back", value: "back" },
            ]);
            const item = chain[index];
            if (item === undefined) continue;
            if (action === "up" && index > 0) { chain.splice(index, 1); chain.splice(index - 1, 0, item); }
            if (action === "down" && index < chain.length - 1) { chain.splice(index, 1); chain.splice(index + 1, 0, item); }
            if (action === "remove") chain.splice(index, 1);
          }
        };

        // ---- entity editing ----------------------------------------------------------------
        const draftPut = (kind: Kind, id: string, profile: string | undefined): Extract<ConfigEdit, { kind: "put" }> | undefined =>
          draft.edits.find((e): e is Extract<ConfigEdit, { kind: "put" }> => e.kind === "put" && e.section === kind && e.id === id && e.profile === profile);
        const draftRemove = (kind: Kind, id: string, profile: string | undefined): Extract<ConfigEdit, { kind: "remove" }> | undefined =>
          draft.edits.find((e): e is Extract<ConfigEdit, { kind: "remove" }> => e.kind === "remove" && e.section === kind && e.id === id && e.profile === profile);

        // Non-model attributes come only from the edit target layer: the existing draft, else the saved
        // definition of the same scope/profile/section/id. Never from the effective configuration (which
        // merges other layers/profiles), and nothing is created for a brand-new definition.
        const extras = (kind: Kind, id: string, profile: string | undefined): Record<string, unknown> => {
          if (kind === "modelAliases") return {};
          const drafted = draftPut(kind, id, profile)?.def as { categories?: unknown; agent?: unknown } | undefined;
          const saved = drafted !== undefined || read === undefined ? undefined : layerDefs(read, draft.scope, kind, profile).find((d) => d.id === id);
          if (kind === "agents") {
            const cats = drafted !== undefined ? drafted.categories : saved?.categories;
            return Array.isArray(cats) && cats.length > 0 ? { categories: [...(cats as string[])] } : {};
          }
          const agent = drafted !== undefined ? drafted.agent : saved?.agent;
          return typeof agent === "string" ? { agent } : {};
        };

        const setModels = (kind: Kind, id: string, profile: string | undefined, models: readonly string[]): void => {
          if (read === undefined) return;
          const only = models.length === 1 ? models[0] : undefined;
          const def = { ...(only === undefined ? { models: [...models] } : { model: only }), ...extras(kind, id, profile) };
          addEdit(draft, read, { kind: "put", section: kind, id, ...(profile === undefined ? {} : { profile }), def });
          dirty();
        };

        /** Attribute-only edit (Agent -> Categories, Category -> worker Agent); the model chain is kept as it is. */
        const setLink = (kind: Kind, id: string, profile: string | undefined, link: { categories?: readonly string[]; agent?: string | null }): boolean => {
          if (read === undefined || kind === "modelAliases") return false;
          // The model references come ONLY from this target layer (Draft, else saved definition): never from the
          // Effective Configuration, which would copy an inherited or alias-expanded definition into this file.
          const base = requireLinkBase(kind, id, profile);
          if (base === undefined) return false;
          const def: Record<string, unknown> = { ...base };
          if (kind === "agents" && link.categories !== undefined) {
            if (link.categories.length === 0) delete def["categories"]; else def["categories"] = [...link.categories];
          }
          if (kind === "categories" && link.agent !== undefined) {
            if (link.agent === null) delete def["agent"]; else def["agent"] = link.agent;
          }
          addEdit(draft, read, { kind: "put", section: kind, id, ...(profile === undefined ? {} : { profile }), def });
          dirty();
          return true;
        };
        const requireLinkBase = (kind: Kind, id: string, profile: string | undefined): Record<string, unknown> | undefined => {
          const base = linkBase(kind, id, profile);
          if (base === undefined) {
            toast(draftRemove(kind, id, profile) !== undefined
              ? "This definition has a pending removal: cancel it first."
              : `Set a model for ${KIND_ONE[kind]} ${id} in the ${draft.scope} target first: it has no definition there to keep (nothing is copied from another layer).`, "warning");
          }
          return base;
        };
        /** The definition of this target layer as a plain object: the existing Draft put, else the saved one; else undefined. */
        const linkBase = (kind: Kind, id: string, profile: string | undefined): Record<string, unknown> | undefined => {
          const drafted = draftPut(kind, id, profile)?.def;
          if (typeof drafted === "object" && drafted !== null && !Array.isArray(drafted)) return JSON.parse(JSON.stringify(drafted)) as Record<string, unknown>;
          if (draftRemove(kind, id, profile) !== undefined || read === undefined) return undefined;
          const saved = layerDefs(read, draft.scope, kind, profile).find((d) => d.id === id);
          if (saved === undefined || saved.models.length === 0) return undefined;
          return {
            ...(saved.spec ?? (saved.models.length === 1 ? { model: saved.models[0] } : { models: [...saved.models] })),
            ...(kind === "agents" && saved.categories !== undefined && saved.categories.length > 0 ? { categories: [...saved.categories] } : {}),
            ...(kind === "categories" && saved.agent !== undefined ? { agent: saved.agent } : {}),
          };
        };

        /** IDs of a section as the user would see them: effective + target file + Draft (removals applied). */
        const visibleIds = (kind: Kind, profile: string | undefined): readonly string[] => {
          const data = read;
          if (data === undefined) return [];
          const ids = new Set<string>();
          const baseScopes: readonly ConfigScope[] = draft.scope === "global" ? ["global"] : ["global", "project"];
          if (kind === "categories" && profile !== undefined) {
            for (const scope of baseScopes) for (const d of layerDefs(data, scope, "categories", undefined)) ids.add(d.id);
          }
          const effective = profile === undefined ? (kind === "modelAliases" ? data.effective?.aliases : kind === "agents" ? data.effective?.agents : data.effective?.categories) : undefined;
          for (const e of effective ?? []) ids.add(e.id);
          for (const d of layerDefs(data, draft.scope, kind, profile)) ids.add(d.id);
          for (const e of draft.edits) {
            if ((e.kind !== "put" && e.kind !== "remove") || e.section !== kind) continue;
            const baseCategoryEdit = kind === "categories" && profile !== undefined && e.profile === undefined;
            if (e.profile !== profile && !baseCategoryEdit) continue;
            if (e.kind === "put") ids.add(e.id);
            else {
              const hasBaseFallback = kind === "categories" && profile !== undefined && baseScopes.some((scope) =>
                (!baseCategoryEdit || scope !== draft.scope) && layerDefs(data, scope, "categories", undefined).some((d) => d.id === e.id),
              );
              const hasProfileFallback = baseCategoryEdit && layerDefs(data, draft.scope, "categories", profile).some((d) => d.id === e.id);
              if (!hasBaseFallback && !hasProfileFallback) ids.delete(e.id);
            }
          }
          return [...ids].sort((a, b) => a.localeCompare(b));
        };

        /** Checklist toggle: `[x]` / `[ ]` rows until Done. Undefined = cancelled. */
        const toggleList = async (title: string, candidates: readonly string[], initial: readonly string[]): Promise<readonly string[] | undefined> => {
          const chosen = new Set(initial);
          for (const id of initial) if (!candidates.includes(id)) candidates = [...candidates, id];
          for (;;) {
            if (!live()) return undefined;
            const picked = await choose<string>(title, [
              ...candidates.map((id) => ({ title: `${chosen.has(id) ? "[x]" : "[ ]"} ${id}`, value: `id:${id}` })),
              { title: "Done", value: "done" },
              { title: "Cancel", value: "cancel" },
            ]);
            if (picked === undefined || picked === "cancel") return undefined;
            if (picked === "done") return candidates.filter((id) => chosen.has(id));
            const id = picked.slice(3);
            if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
          }
        };

        /** Pick an existing name or type one; the Server validates unknown IDs. */
        const pickName = async (title: string, names: readonly string[], allowNone: boolean): Promise<string | null | undefined> => {
          const picked = await choose<string>(title, [
            ...names.map((n) => ({ title: n, value: `n:${n}` })),
            ...(dialog.prompt === undefined ? [] : [{ title: "Type an identifier…", value: "type" }]),
            ...(allowNone ? [{ title: "(none)", value: "none" }] : []),
            { title: "Cancel", value: "cancel" },
          ], "Filter");
          if (picked === undefined || picked === "cancel") return undefined;
          if (picked === "none") return null;
          if (picked === "type") {
            const typed = await ask(title, "Identifier (letters, digits, . _ : / -)", "my-id");
            if (typed === undefined) return undefined;
            if (!ID_PATTERN.test(typed)) { toast("Invalid identifier.", "warning"); return undefined; }
            return typed;
          }
          return picked.slice(2);
        };

        const currentChain = (kind: Kind, id: string, profile: string | undefined): readonly string[] => {
          const put = draftPut(kind, id, profile)?.def as { model?: unknown; models?: unknown } | undefined;
          if (put !== undefined) return Array.isArray(put.models) ? (put.models as string[]) : typeof put.model === "string" ? [put.model] : [];
          const saved = read === undefined ? undefined : layerDefs(read, draft.scope, kind, profile).find((d) => d.id === id);
          if (saved !== undefined) return saved.models;
          if (profile !== undefined) return [];
          const eff = kind === "modelAliases" ? read?.effective?.aliases.find((a) => a.id === id)?.models
            : kind === "agents" ? read?.effective?.agents.find((a) => a.id === id)?.candidates.map((c) => c.model)
            : read?.effective?.categories.find((c) => c.id === id)?.candidates.map((c) => c.model);
          return eff ?? [];
        };

        const showEntity = async (kind: Kind, id: string, profile: string | undefined): Promise<void> => {
          const data = read;
          if (data === undefined) return;
          const saved = profile === undefined ? undefined : layerDefs(data, draft.scope, kind, profile).find((definition) => definition.id === id);
          const eff = kind === "modelAliases" ? data.effective?.aliases.find((a) => a.id === id)
            : kind === "agents" ? data.effective?.agents.find((a) => a.id === id) : data.effective?.categories.find((c) => c.id === id);
          const lines = [`${KIND_ONE[kind]} ${id}${profile === undefined ? "" : ` (profile ${profile})`}`];
          if (profile !== undefined) {
            lines.push(saved === undefined
              ? `  no saved definition in the ${draft.scope} overlay`
              : `  saved overlay (${draft.scope}) -> ${saved.models.join(" > ")}`);
            if (saved?.categories !== undefined) lines.push(`  categories: ${saved.categories.join(", ")}`);
            if (saved?.agent !== undefined) lines.push(`  agent: ${saved.agent}`);
          } else {
            lines.push(eff === undefined ? "  not in the effective configuration" : `  layer: ${eff.layer}`);
          }
          if (profile === undefined && eff !== undefined && "candidates" in eff) {
            for (const c of eff.candidates) {
              lines.push(`  - ${c.model}  catalog=${c.catalog}  availability=${c.availability}${c.agentPolicy === undefined ? "" : `  agentPolicy=${c.agentPolicy}`}`);
            }
          } else if (profile === undefined && eff !== undefined && "models" in eff) for (const m of eff.models) lines.push(`  - ${m}`);
          const put = draftPut(kind, id, profile);
          if (put !== undefined) lines.push("", `  DRAFT (unsaved): ${JSON.stringify(put.def)}`);
          if (draftRemove(kind, id, profile) !== undefined) lines.push("", "  DRAFT (unsaved): pending removal");
          await view("Definition", lines);
        };

        const entityMenu = async (kind: Kind, profile?: string): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const rows = new Map<string, { layer: string; drafted: boolean; pendingRemoval?: boolean }>();
            const effective = profile === undefined ? (kind === "modelAliases" ? data.effective?.aliases : kind === "agents" ? data.effective?.agents : data.effective?.categories) : undefined;
            for (const e of effective ?? []) rows.set(e.id, { layer: e.layer, drafted: false });
            for (const d of layerDefs(data, draft.scope, kind, profile)) if (!rows.has(d.id)) rows.set(d.id, { layer: draft.scope, drafted: false });
            for (const e of draft.edits) {
              if ((e.kind !== "put" && e.kind !== "remove") || e.section !== kind || e.profile !== profile) continue;
              const row = rows.get(e.id);
              rows.set(e.id, {
                layer: row?.layer ?? draft.scope,
                drafted: true,
                ...(e.kind === "remove" ? { pendingRemoval: true } : {}),
              });
            }
            if (kind === "agents") for (const a of data.catalog.nativeAgents) if (!rows.has(a)) rows.set(a, { layer: "—", drafted: false });
            const picked = await choose<string>(
              `${KIND_TITLE[kind]}${profile === undefined ? "" : ` — profile ${profile}`} (save target: ${draft.scope})`,
              [
                ...[...rows].sort(([a], [b]) => a.localeCompare(b)).map(([id, r]) => ({
                  title: id, value: `id:${id}`,
                  description: `${r.layer === "—" ? "native agent, not configured" : `defined in ${r.layer}`}${r.pendingRemoval ? " · DRAFT: pending removal" : r.drafted ? " · DRAFT" : ""}`,
                })),
                ...(kind === "agents" ? [] : [{ title: `New ${KIND_ONE[kind]}…`, value: "new" }]),
                { title: "Back", value: "back" },
              ],
            );
            if (picked === undefined || picked === "back") return;
            let id: string | undefined;
            if (picked === "new") {
              id = await ask(`New ${KIND_ONE[kind]}`, "Identifier (letters, digits, . _ : / -)", "my-id");
              if (id === undefined || !ID_PATTERN.test(id)) { if (id !== undefined) toast("Invalid identifier.", "warning"); continue; }
            } else id = picked.slice(3);
            await entityActions(kind, id, profile);
          }
        };

        const entityActions = async (kind: Kind, id: string, profile: string | undefined): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const pendingRemoval = draftRemove(kind, id, profile) !== undefined;
            const existsHere = layerDefs(data, draft.scope, kind, profile).some((d) => d.id === id) || draftPut(kind, id, profile) !== undefined;
            const action = await choose<"view" | "single" | "chain" | "link" | "remove" | "cancelRemoval" | "back">(`${KIND_ONE[kind]} ${id}`, [
              { title: "View", value: "view" },
              { title: "Set a single model", value: "single", description: "Native model / alias" },
              { title: "Edit the model chain", value: "chain", description: "ordered candidates, add / move / remove" },
              ...(kind === "agents"
                ? [{ title: "Edit declared Categories", value: "link" as const, description: "which Categories this Agent declares (Policy must also allow them)" }]
                : kind === "categories"
                  ? [{ title: "Set the worker Agent", value: "link" as const, description: "the Agent that works this Category (or none)" }]
                  : []),
              pendingRemoval
                ? { title: "Cancel pending removal", value: "cancelRemoval" as const, description: `keep the definition in the ${draft.scope} file` }
                : { title: "Remove definition", value: "remove" as const, disabled: !existsHere, description: existsHere ? `from the ${draft.scope} file (draft)` : `not defined in the ${draft.scope} file` },
              { title: "Back", value: "back" },
            ]);
            if (action === undefined || action === "back") return;
            if (action === "view") { await showEntity(kind, id, profile); continue; }
            if (action === "cancelRemoval") {
              const index = draft.edits.findIndex((edit) =>
                edit.kind === "remove" && edit.section === kind && edit.id === id && edit.profile === profile,
              );
              if (index !== -1) {
                draft.edits.splice(index, 1);
                dirty();
                toast(`Draft: canceled removal of ${KIND_ONE[kind]} ${id}`);
              }
              continue;
            }
            if (action === "remove") {
              addEdit(draft, data, { kind: "remove", section: kind, id, ...(profile === undefined ? {} : { profile }) });
              dirty();
              toast(`Draft: remove ${KIND_ONE[kind]} ${id}`);
              return;
            }
            if (action === "link") {
              if (requireLinkBase(kind, id, profile) === undefined) continue; // checked before any picker opens
              if (kind === "agents") {
                // A Draft definition is authoritative: an emptied list stays empty (never restored from the saved file).
                const drafted = draftPut(kind, id, profile)?.def as { categories?: readonly string[] } | undefined;
                const current = drafted !== undefined
                  ? drafted.categories ?? []
                  : layerDefs(data, draft.scope, kind, profile).find((d) => d.id === id)?.categories ?? [];
                const categories = await toggleList(`Categories declared by agent ${id}`, visibleIds("categories", profile), current);
                if (categories !== undefined && setLink(kind, id, profile, { categories })) toast(`Draft: ${id} declares ${categories.length} categor${categories.length === 1 ? "y" : "ies"}`);
              } else if (kind === "categories") {
                const agent = await pickName(`Worker agent for category ${id}`, visibleIds("agents", profile), true);
                if (agent !== undefined && setLink(kind, id, profile, { agent })) toast(`Draft: category ${id} worker -> ${agent ?? "(none)"}`);
              }
              continue;
            }
            if (action === "single") {
              const ref = await pickRef(kind === "modelAliases" ? id : undefined, profile);
              if (ref !== undefined) { setModels(kind, id, profile, [ref]); toast(`Draft: ${id} -> ${ref}`); }
              continue;
            }
            const chain = await editChain(currentChain(kind, id, profile), kind === "modelAliases" ? id : undefined, profile);
            if (chain !== undefined && chain.length > 0) { setModels(kind, id, profile, chain); toast(`Draft: ${id} chain set (${chain.length})`); }
          }
        };

        // ---- profiles ----------------------------------------------------------------------
        const profileIds = (): readonly string[] => {
          const ids = new Set<string>(["standard"]);
          for (const scope of ["global", "project"] as const) for (const p of read?.layers[scope]?.profiles ?? []) ids.add(p.id);
          for (const edit of draft.edits) {
            if (edit.kind === "activeProfile" && edit.value !== null) ids.add(edit.value);
            else if ((edit.kind === "put" || edit.kind === "remove") && edit.profile !== undefined) ids.add(edit.profile);
          }
          return [...ids].sort((a, b) => a.localeCompare(b));
        };
        const profileMenu = async (): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const draftActive = draft.edits.find((e) => e.kind === "activeProfile");
            const active = draftActive?.kind === "activeProfile" ? draftActive.value ?? "standard" : data.effective?.profile ?? "standard";
            const picked = await choose<string>("Profiles (selection applies from the next explicit S4 ON)", [
              ...profileIds().map((p) => ({ title: p, value: `p:${p}`, description: p === active ? "selected" : "" })),
              { title: "New profile…", value: "new" },
              { title: "Back", value: "back" },
            ]);
            if (picked === undefined || picked === "back") return;
            let id: string | undefined;
            if (picked === "new") {
              id = await ask("New profile", "Identifier (letters, digits, . _ : / -)", "economy");
              if (id === undefined || !ID_PATTERN.test(id)) { if (id !== undefined) toast("Invalid identifier.", "warning"); continue; }
            } else id = picked.slice(2);
            const action = await choose<"select" | "aliases" | "agents" | "categories" | "diff" | "back">(`Profile ${id}`, [
              { title: "Select as the active profile (draft)", value: "select" },
              { title: "View overlay differences", value: "diff", disabled: id === "standard" },
              { title: "Edit overlay: Model Aliases", value: "aliases" },
              { title: "Edit overlay: Agents", value: "agents" },
              { title: "Edit overlay: Categories", value: "categories" },
              { title: "Back", value: "back" },
            ]);
            if (action === "select") {
              addEdit(draft, data, { kind: "activeProfile", value: id });
              dirty();
              toast(`Draft: active profile -> ${id}. Applies from the next explicit S4 ON.`);
            } else if (action === "diff") {
              const lines: string[] = [`Profile ${id}: whole-definition replacement over the base (no inheritance)`];
              for (const scope of ["global", "project"] as const) {
                const overlay = data.layers[scope]?.profiles.find((p) => p.id === id);
                if (overlay === undefined) continue;
                lines.push("", `${scope} file:`);
                for (const kind of KINDS) {
                  const defs = kind === "modelAliases" ? overlay.aliases : kind === "agents" ? overlay.agents : overlay.categories;
                  for (const d of defs) lines.push(`  ${KIND_ONE[kind]} ${d.id} -> ${d.models.join(" > ")}`);
                }
              }
              await view("Profile differences", lines);
            } else if (action === "aliases") await entityMenu("modelAliases", id);
            else if (action === "agents") await entityMenu("agents", id);
            else if (action === "categories") await entityMenu("categories", id);
          }
        };

        /** Provider -> Model (search at both levels) -> full detail. Read-only; a long list stays usable by search. */
        const catalogMenu = async (): Promise<void> => {
          const catalog = read?.catalog;
          if (catalog === undefined || catalog.state !== "AVAILABLE") {
            await note("Native Model Catalog", "The Native model catalog is unavailable in this view.");
            return;
          }
          const providers = [...new Set(catalog.models.map((m) => m.provider))].sort((a, b) => a.localeCompare(b));
          for (;;) {
            const provider = await choose<string>(
              `Native Model Catalog — providers (${providers.length}; ${catalog.models.length}${catalog.truncated ? "+" : ""} chat models; read-only)`,
              providers.map((p) => ({ title: p, value: p, description: `${catalog.models.filter((m) => m.provider === p).length} model(s)` })),
              "Filter providers",
            );
            if (provider === undefined) return;
            const models = catalog.models.filter((m) => m.provider === provider);
            for (;;) {
              const picked = await choose<string>(
                `${provider} — models (${models.length}; select one for the full ID and variants)`,
                models.map((m) => ({ title: m.model, value: m.model, description: `${m.enabled ? "enabled" : "DISABLED"} · ${m.variants.length === 0 ? "no variants" : `${m.variants.length} variant(s)`}` })),
                "Filter models",
              );
              if (picked === undefined) break;
              const model = models.find((m) => m.model === picked);
              if (model !== undefined) await view("Native Model Detail", renderCatalogModel(model));
            }
          }
        };

        const scopeMenu = async (): Promise<void> => {
          const picked = await choose<ConfigScope>("Save target", [
            { title: "Global (opencode config directory)", value: "global", description: "may affect other projects; see Status for the XDG location" },
            { title: "Project (<project root>/.opencode/)", value: "project", description: "this project only" },
          ]);
          if (picked === undefined || picked === draft.scope) return;
          if (draft.edits.length > 0) {
            if (!(await confirm("Change save target", `Switching to ${picked} discards the ${draft.edits.length} unsaved draft edit(s).`, "Discard and switch"))) return;
            draft.edits.length = 0;
            draft.policyConfirmed = false;
          }
          draft.scope = picked;
          dirty();
        };

        // ---- requests (UX-03) --------------------------------------------------------------
        type RequestFields = { agent?: string; category?: string; explicit?: ModelRef; allowFallback?: boolean };
        const draftRequestPut = (id: string): Extract<ConfigEdit, { kind: "request"; op: "put" }> | undefined =>
          draft.edits.find((e): e is Extract<ConfigEdit, { kind: "request"; op: "put" }> => e.kind === "request" && e.op === "put" && e.id === id);
        const draftRequestRemove = (id: string): boolean => draft.edits.some((e) => e.kind === "request" && e.op === "remove" && e.id === id);
        /** Fields to start from: the Draft, else the target file. Effective Requests are listing-only. */
        const requestBase = (id: string): RequestFields => {
          const drafted = draftRequestPut(id)?.def as RequestFields | undefined;
          if (drafted !== undefined) return { ...drafted };
          const saved = read === undefined ? undefined : savedRequests(read, draft.scope).find((r) => r.id === id);
          if (saved === undefined) return {};
          return {
            ...(saved.agent === undefined ? {} : { agent: saved.agent }),
            ...(saved.category === undefined ? {} : { category: saved.category }),
            ...(saved.explicit === undefined ? {} : { explicit: saved.explicitRef ?? saved.explicit }),
            ...(saved.allowFallback === undefined ? {} : { allowFallback: saved.allowFallback }),
          };
        };
        const requestRows = (): Map<string, { layer: string; drafted: boolean; pendingRemoval: boolean }> => {
          const rows = new Map<string, { layer: string; drafted: boolean; pendingRemoval: boolean }>();
          const data = read;
          if (data === undefined) return rows;
          for (const r of effectiveRequests(data)) rows.set(r.id, { layer: r.layer, drafted: false, pendingRemoval: false });
          for (const r of savedRequests(data, draft.scope)) if (!rows.has(r.id)) rows.set(r.id, { layer: draft.scope, drafted: false, pendingRemoval: false });
          for (const e of draft.edits) {
            if (e.kind !== "request") continue;
            const row = rows.get(e.id);
            rows.set(e.id, { layer: row?.layer ?? draft.scope, drafted: true, pendingRemoval: e.op === "remove" });
          }
          return rows;
        };
        const activeRequestCount = (): number => {
          const data = read;
          if (data === undefined) return 0;
          const idsByScope: Record<ConfigScope, Set<string>> = {
            global: new Set(savedRequests(data, "global").map((request) => request.id)),
            project: new Set(savedRequests(data, "project").map((request) => request.id)),
          };
          const targetIds = idsByScope[draft.scope];
          for (const edit of draft.edits) {
            if (edit.kind !== "request") continue;
            if (edit.op === "put") targetIds.add(edit.id);
            else targetIds.delete(edit.id);
          }
          return new Set([...idsByScope.global, ...idsByScope.project]).size;
        };

        const requestEditor = async (id: string): Promise<void> => {
          const data = read;
          if (data === undefined) return;
          const fields = requestBase(id);
          for (;;) {
            if (!live()) return;
            const picked = await choose<"agent" | "category" | "explicit" | "fallback" | "apply" | "cancel">(`Request ${id} (unsaved; needs an agent or a category)`, [
              { title: `Agent: ${fields.agent ?? "(none)"}`, value: "agent" },
              { title: `Category: ${fields.category ?? "(none)"}`, value: "category" },
              { title: `Explicit model: ${fields.explicit === undefined ? "(none)" : modelRefLabel(fields.explicit)}`, value: "explicit", description: "a model or alias this Request names directly" },
              { title: `allowFallback: ${fields.allowFallback === undefined ? "(unset)" : String(fields.allowFallback)}`, value: "fallback", description: "advisory flag only; nothing is retried or dispatched" },
              { title: "Apply to the Draft", value: "apply", disabled: fields.agent === undefined && fields.category === undefined, description: fields.agent === undefined && fields.category === undefined ? "set an agent or a category first" : "replaces the whole Request definition" },
              { title: "Cancel", value: "cancel" },
            ]);
            if (picked === undefined || picked === "cancel") return;
            if (picked === "agent") {
              const agent = await pickName("Request agent", [...new Set([...data.catalog.nativeAgents, ...visibleIds("agents", undefined)])].sort((a, b) => a.localeCompare(b)), true);
              if (agent === null) delete fields.agent; else if (agent !== undefined) fields.agent = agent;
            } else if (picked === "category") {
              const category = await pickName("Request category", visibleIds("categories", undefined), true);
              if (category === null) delete fields.category; else if (category !== undefined) fields.category = category;
            } else if (picked === "explicit") {
              const action = await choose<"pick" | "clear" | "back">("Explicit model", [
                { title: "Choose a model or alias…", value: "pick" },
                ...(fields.explicit === undefined ? [] : [{ title: "Clear", value: "clear" as const }]),
                { title: "Back", value: "back" },
              ]);
              if (action === "clear") delete fields.explicit;
              else if (action === "pick") {
                const ref = await pickRef(undefined, undefined);
                if (ref !== undefined) fields.explicit = ref;
              }
            } else if (picked === "fallback") {
              const value = await choose<"unset" | "true" | "false">("allowFallback", [
                { title: "(unset)", value: "unset" },
                { title: "true", value: "true" },
                { title: "false", value: "false" },
              ]);
              if (value === "unset") delete fields.allowFallback;
              else if (value !== undefined) fields.allowFallback = value === "true";
            } else {
              if (fields.agent === undefined && fields.category === undefined) { toast("A Request needs an agent or a category.", "warning"); continue; }
              addEdit(draft, data, { kind: "request", op: "put", id, def: { ...fields } });
              dirty();
              toast(`Draft: request ${id} set`);
              return;
            }
          }
        };

        const requestActions = async (id: string): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const pendingRemoval = draftRequestRemove(id);
            const existsHere = savedRequests(data, draft.scope).some((r) => r.id === id) || draftRequestPut(id) !== undefined;
            const action = await choose<"view" | "edit" | "remove" | "cancelRemoval" | "back">(`request ${id}`, [
              { title: "View", value: "view" },
              { title: "Edit", value: "edit", disabled: pendingRemoval },
              pendingRemoval
                ? { title: "Cancel pending removal", value: "cancelRemoval" as const }
                : { title: "Remove definition", value: "remove" as const, disabled: !existsHere, description: existsHere ? `from the ${draft.scope} file (draft)` : `not defined in the ${draft.scope} file` },
              { title: "Back", value: "back" },
            ]);
            if (action === undefined || action === "back") return;
            if (action === "view") {
              const fields = requestBase(id);
              const lines = [`request ${id}`, `  ${requestText(fields)}`];
              const put = draftRequestPut(id);
              if (put !== undefined) lines.push("", `  DRAFT (unsaved): ${JSON.stringify(put.def)}`);
              if (pendingRemoval) lines.push("", "  DRAFT (unsaved): pending removal");
              lines.push("", "A Request is a named question for the advisory resolver; it never selects a model for Native execution.");
              await view("Request", lines);
            } else if (action === "edit") await requestEditor(id);
            else if (action === "cancelRemoval") {
              const index = draft.edits.findIndex((e) => e.kind === "request" && e.op === "remove" && e.id === id);
              if (index !== -1) { draft.edits.splice(index, 1); dirty(); toast(`Draft: canceled removal of request ${id}`); }
            } else {
              addEdit(draft, data, { kind: "request", op: "remove", id });
              dirty();
              toast(`Draft: remove request ${id}`);
              return;
            }
          }
        };

        const requestsMenu = async (): Promise<void> => {
          for (;;) {
            if (read === undefined || !live()) return;
            const rows = requestRows();
            const active = activeRequestCount();
            const picked = await choose<string>(`Requests (${active}/${MAX_REQUESTS}; save target: ${draft.scope}; not part of any Profile)`, [
              ...[...rows].sort(([a], [b]) => a.localeCompare(b)).map(([id, r]) => ({
                title: id, value: `id:${id}`,
                description: `defined in ${r.layer}${r.pendingRemoval ? " · DRAFT: pending removal" : r.drafted ? " · DRAFT" : ""}`,
              })),
              { title: "New request…", value: "new", disabled: active >= MAX_REQUESTS, description: active >= MAX_REQUESTS ? `limit of ${MAX_REQUESTS} reached` : "at least one is required for a valid configuration" },
              { title: "Back", value: "back" },
            ], "Filter requests");
            if (picked === undefined || picked === "back") return;
            if (picked === "new") {
              const id = await ask("New request", "Identifier (letters, digits, . _ : / -)", "my-request");
              if (id === undefined || !ID_PATTERN.test(id)) { if (id !== undefined) toast("Invalid identifier.", "warning"); continue; }
              if (rows.has(id) && rows.get(id)?.pendingRemoval !== true) { toast(`Request ${id} already exists; open it to edit.`, "warning"); continue; }
              await requestEditor(id);
            } else await requestActions(picked.slice(3));
          }
        };

        // ---- Global Policy (UX-03) ---------------------------------------------------------
        /** The independent confirmation of one Policy edit: asked AFTER the values were entered, never skipped. */
        const confirmPolicyEdit = async (summary: string): Promise<boolean> =>
          confirm(
            "Global Policy edit",
            `${summary}\nThis edits the GLOBAL file and may affect other projects. It is advisory configuration only: it is not proof of an owner authorization, entitlement or quota, and nothing is inferred (availability stays UNKNOWN unless you say otherwise).`,
            "Confirm Policy edit",
          );
        const pickConcrete = async (): Promise<string | undefined> => {
          const source = await choose<"native" | "manual">("Select a model", [
            { title: "Native model catalog", value: "native", description: "provider / model / variant" },
            ...(dialog.prompt === undefined ? [] : [{ title: "Enter a reference manually", value: "manual" as const, description: "provider/model[#variant]; validated by the Server" }]),
          ]);
          if (source === "native") return pickNative();
          if (source === "manual") {
            const typed = await ask("Model reference", "provider/model[#variant]", "provider/model#variant");
            return typed !== undefined && typed.length > 0 && typed.length <= 1024 && !typed.startsWith("@") ? typed : undefined;
          }
          return undefined;
        };

        const putPolicyModel = async (ref: string): Promise<void> => {
          const data = read;
          if (data === undefined || dialog.confirm === undefined || dialog.prompt === undefined) return;
          const billing = await ask(`Billing reference for ${ref}`, "Identifier of the billing condition you approved (not a secret value; it is never displayed again).", "budget-id");
          if (billing === undefined || !ID_PATTERN.test(billing)) { if (billing !== undefined) toast("Invalid identifier.", "warning"); return; }
          const availability = await choose<"AVAILABLE" | "UNAVAILABLE" | "UNKNOWN">(`Availability of ${ref}`, [
            { title: "UNKNOWN", value: "UNKNOWN", description: "not confirmed (default; choose another only if you know)" },
            { title: "AVAILABLE", value: "AVAILABLE", description: "you confirmed it is usable" },
            { title: "UNAVAILABLE", value: "UNAVAILABLE", description: "you confirmed it is not usable" },
          ]);
          if (availability === undefined) return;
          if (!(await confirmPolicyEdit(`Allow model ${ref} in Global Policy with availability ${availability}.`))) return;
          addEdit(draft, data, { kind: "policyModel", op: "put", ref, billingRef: billing, availability });
          draft.policyConfirmed = true;
          dirty();
          toast(`Draft: Policy model ${ref} (${availability})`);
        };

        const policyModelsMenu = async (): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const rows = new Map<string, { availability: string; drafted: boolean; pendingRemoval: boolean }>();
            for (const p of data.layers.global?.policy ?? []) rows.set(p.model, { availability: p.availability, drafted: false, pendingRemoval: false });
            for (const e of draft.edits) {
              if (e.kind !== "policyModel") continue;
              rows.set(e.ref, { availability: e.op === "put" ? e.availability : rows.get(e.ref)?.availability ?? "UNKNOWN", drafted: true, pendingRemoval: e.op === "remove" });
            }
            const picked = await choose<string>(`Global Policy — models (${rows.size}; Global file)`, [
              ...[...rows].sort(([a], [b]) => a.localeCompare(b)).map(([ref, r]) => ({
                title: ref, value: `m:${ref}`,
                description: `availability ${r.availability}${r.pendingRemoval ? " · DRAFT: pending removal" : r.drafted ? " · DRAFT" : ""}`,
              })),
              { title: "Allow a model…", value: "new", description: "you choose the model, billing reference and availability" },
              { title: "Back", value: "back" },
            ], "Filter models");
            if (picked === undefined || picked === "back") return;
            if (picked === "new") {
              const ref = await pickConcrete();
              if (ref !== undefined) await putPolicyModel(ref);
              continue;
            }
            const ref = picked.slice(2);
            const row = rows.get(ref);
            const action = await choose<"replace" | "remove" | "cancelRemoval" | "back">(`Policy model ${ref}`, [
              { title: "Replace billing reference / availability", value: "replace", disabled: row?.pendingRemoval === true, description: "billing references are never shown; you enter yours again" },
              row?.pendingRemoval === true
                ? { title: "Cancel pending removal", value: "cancelRemoval" as const }
                : { title: "Remove from Policy (draft)", value: "remove" as const },
              { title: "Back", value: "back" },
            ]);
            if (action === "replace") await putPolicyModel(ref);
            else if (action === "cancelRemoval") {
              const index = draft.edits.findIndex((e) => e.kind === "policyModel" && e.op === "remove" && e.ref === ref);
              if (index !== -1) { draft.edits.splice(index, 1); dirty(); }
            } else if (action === "remove") {
              if (!(await confirmPolicyEdit(`Remove model ${ref} from Global Policy.`))) continue;
              addEdit(draft, data, { kind: "policyModel", op: "remove", ref });
              draft.policyConfirmed = true;
              dirty();
              toast(`Draft: remove Policy model ${ref}`);
            }
          }
        };

        const editRefList = async (title: string, initial: readonly string[]): Promise<readonly string[] | undefined> => {
          const refs = [...initial];
          for (;;) {
            if (!live()) return undefined;
            const picked = await choose<string>(title, [
              ...refs.map((ref, i) => ({ title: `${i + 1}. ${ref}`, value: `item:${i}`, description: "select to remove" })),
              ...(refs.length < 1024 ? [{ title: "Add a model…", value: "add" }] : []),
              { title: "Done", value: "done" },
              { title: "Cancel", value: "cancel" },
            ]);
            if (picked === undefined || picked === "cancel") return undefined;
            if (picked === "done") return refs;
            if (picked === "add") {
              const ref = await pickConcrete();
              if (ref !== undefined && !refs.includes(ref)) refs.push(ref);
              continue;
            }
            refs.splice(Number(picked.slice(5)), 1);
          }
        };

        const policyAgentsMenu = async (): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            const rows = new Map<string, { models: readonly string[]; categories: readonly string[]; drafted: boolean; pendingRemoval: boolean }>();
            for (const a of data.layers.global?.policyAgents ?? []) rows.set(a.agent, { models: a.models, categories: a.categories ?? [], drafted: false, pendingRemoval: false });
            for (const e of draft.edits) {
              if (e.kind !== "policyAgent") continue;
              rows.set(e.agent, e.op === "put"
                ? { models: e.models, categories: e.categories ?? [], drafted: true, pendingRemoval: false }
                : { models: rows.get(e.agent)?.models ?? [], categories: rows.get(e.agent)?.categories ?? [], drafted: true, pendingRemoval: true });
            }
            const picked = await choose<string>(`Global Policy — agent allowances (${rows.size}; Global file)`, [
              ...[...rows].sort(([a], [b]) => a.localeCompare(b)).map(([agent, r]) => ({
                title: agent, value: `a:${agent}`,
                description: `${r.models.length} model(s), ${r.categories.length} categor${r.categories.length === 1 ? "y" : "ies"}${r.pendingRemoval ? " · DRAFT: pending removal" : r.drafted ? " · DRAFT" : ""}`,
              })),
              { title: "Add an agent allowance…", value: "new", description: "which models and Categories one Agent may use" },
              { title: "Back", value: "back" },
            ], "Filter agents");
            if (picked === undefined || picked === "back") return;
            let agent: string | undefined;
            if (picked === "new") {
              const name = await pickName("Agent", [...new Set([...data.catalog.nativeAgents, ...visibleIds("agents", undefined)])].sort((a, b) => a.localeCompare(b)), false);
              if (typeof name !== "string") continue;
              agent = name;
            } else agent = picked.slice(2);
            const current = rows.get(agent);
            const action = await choose<"edit" | "remove" | "cancelRemoval" | "back">(`Agent allowance ${agent}`, [
              { title: "Set allowed models and Categories", value: "edit", disabled: current?.pendingRemoval === true },
              current?.pendingRemoval === true
                ? { title: "Cancel pending removal", value: "cancelRemoval" as const }
                : { title: "Remove allowance (draft)", value: "remove" as const, disabled: current === undefined },
              { title: "Back", value: "back" },
            ]);
            if (action === "edit") {
              const models = await editRefList(`Models allowed for ${agent}`, current?.models ?? []);
              if (models === undefined) continue;
              const categories = await toggleList(`Categories allowed for ${agent}`, visibleIds("categories", undefined), current?.categories ?? []);
              if (categories === undefined) continue;
              if (!(await confirmPolicyEdit(`Set the allowance of agent ${agent}: ${models.length} model(s), ${categories.length} categor${categories.length === 1 ? "y" : "ies"}.`))) continue;
              addEdit(draft, data, { kind: "policyAgent", op: "put", agent, models, ...(categories.length === 0 ? {} : { categories }) });
              draft.policyConfirmed = true;
              dirty();
              toast(`Draft: Policy allowance for ${agent}`);
            } else if (action === "cancelRemoval") {
              const index = draft.edits.findIndex((e) => e.kind === "policyAgent" && e.op === "remove" && e.agent === agent);
              if (index !== -1) { draft.edits.splice(index, 1); dirty(); }
            } else if (action === "remove") {
              if (!(await confirmPolicyEdit(`Remove the allowance of agent ${agent}.`))) continue;
              addEdit(draft, data, { kind: "policyAgent", op: "remove", agent });
              draft.policyConfirmed = true;
              dirty();
              toast(`Draft: remove Policy allowance for ${agent}`);
            }
          }
        };

        const policyMenu = async (): Promise<void> => {
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            if (draft.scope !== "global") {
              await note("Global Policy", "Policy lives only in the Global file and cannot be edited for the Project target. Choose Save target: Global first (this discards a Project draft).");
              return;
            }
            if (dialog.confirm === undefined || dialog.prompt === undefined) {
              await note("Global Policy", "Policy edits need the Host confirm and prompt dialogs, which are unavailable here. Edit justice.jsonc manually (see README).");
              return;
            }
            const choice = await choose<"models" | "agents" | "back">(`Global Policy (Global file; every change asks for your confirmation)`, [
              { title: "Models", value: "models", description: `${data.layers.global?.policy?.length ?? 0} listed — which models may be used, with availability` },
              { title: "Agent allowances", value: "agents", description: `${data.layers.global?.policyAgents?.length ?? 0} listed — allowed models and Categories per Agent` },
              { title: "Back", value: "back" },
            ]);
            if (choice === undefined || choice === "back") return;
            if (choice === "models") await policyModelsMenu();
            else await policyAgentsMenu();
          }
        };

        // ---- preview / save ----------------------------------------------------------------
        const offerPolicy = async (): Promise<boolean> => {
          const data = read;
          if (data === undefined || draft.scope !== "global" || dialog.confirm === undefined || dialog.prompt === undefined) return false;
          const missing = missingPolicyRefs(draft, data);
          if (missing.length === 0) return false;
          const yes = await confirm(
            "Global Policy edit",
            `Global Policy does not allow: ${missing.join(", ")}.\nAdd Policy entries? You provide the billing reference and availability for each. This edits the GLOBAL file and may affect other projects. Policy is never created automatically.`,
            "Edit Global Policy",
          );
          if (!yes) return false;
          const pending: Extract<ConfigEdit, { kind: "policyModel"; op: "put" }>[] = [];
          for (const ref of missing) {
            const billing = await ask(`Billing reference for ${ref}`, "Identifier of the billing condition you approved (not a secret value).", "budget-id");
            if (billing === undefined || !ID_PATTERN.test(billing)) return false;
            const availability = await choose<"AVAILABLE" | "UNAVAILABLE" | "UNKNOWN">(`Availability of ${ref}`, [
              { title: "UNKNOWN", value: "UNKNOWN", description: "not confirmed (recommended unless you know)" },
              { title: "AVAILABLE", value: "AVAILABLE" },
              { title: "UNAVAILABLE", value: "UNAVAILABLE" },
            ]);
            if (availability === undefined) return false;
            pending.push({ kind: "policyModel", op: "put", ref, billingRef: billing, availability });
          }
          // Independent confirmation AFTER every value was entered; nothing reaches the Draft before it.
          // The billing references are never shown.
          const summary = pending.map((e) => `${e.ref} (availability ${e.availability})`).join(", ");
          if (!(await confirmPolicyEdit(`Allow in Global Policy: ${summary}.`))) return false;
          if (!live()) return false;
          for (const edit of pending) addEdit(draft, data, edit);
          draft.policyConfirmed = true;
          dirty();
          return true;
        };

        const previewFlow = async (): Promise<void> => {
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const data = read;
            if (data === undefined || !live()) return;
            if (draft.edits.length === 0) { toast("No draft changes to preview.", "info"); return; }
            const base = data.revision?.combined;
            if (base === undefined) { await note("Preview", "The saved configuration could not be observed; preview is unavailable."); return; }
            const result = await call({ op: "preview", baseRevision: base, draft: { scope: draft.scope, edits: draft.edits, ...(draft.policyConfirmed ? { policyConfirmed: true } : {}) } });
            if (!live()) return;
            if (result.state !== "ok") { await note("Preview", result.state === "unknown" ? UNKNOWN_TEXT : INVALID_TEXT); return; }
            const { response } = result;
            if (response.outcome === "OK" && response.data?.kind === "preview") {
              lastPreview = response.data;
              await view("Preview Changes", renderPreview(response.data));
              return;
            }
            lastPreview = undefined;
            if (response.reason === "POLICY_REFERENCE_MISSING" && attempt === 0 && (await offerPolicy())) continue;
            if (response.reason === "STALE_REVISION") {
              const reloaded = await reload(false);
              await note("Preview", staleRevisionGuidance(reloaded));
              return;
            }
            const at = response.data?.kind === "diagnostic" ? response.data.at : undefined;
            const guidance = response.data?.kind === "diagnostic" ? response.data.guidance : undefined;
            await note("Preview", `${reasonText(response.reason, at)}${guidance === undefined ? "" : `\n${guidance}`}`);
            return;
          }
        };

        const saveFlow = async (): Promise<void> => {
          const p = lastPreview;
          if (p === undefined || p.token === undefined || read?.capability.save !== true) return;
          const lines = [
            `Target: ${targetLabel(p.scope)}`,
            ...p.changes.map((c) => `  ${c.change} ${c.path}`),
            p.globalImpact === "MAY_AFFECT_OTHER_PROJECTS" ? "This is a GLOBAL change and may affect other projects." : "This changes this project only.",
            NEXT_ON,
          ];
          if (draft.edits.some((e) => e.kind === "policyModel")) lines.push("It edits the GLOBAL Policy (explicitly confirmed).");
          if (!(await confirm("Save changes", lines.join("\n"), "Save"))) return;
          const result = await call({ op: "save", token: p.token });
          if (!live()) return;
          lastPreview = undefined;
          if (result.state === "unknown") { await note("Save", `${UNKNOWN_TEXT} The save result could not be confirmed and was not retried.`); await reload(); return; }
          if (result.state === "invalid") { await note("Save", INVALID_TEXT); await reload(); return; }
          const { response } = result;
          if (response.outcome === "OK" && response.data?.kind === "save") {
            draft.edits.length = 0;
            draft.policyConfirmed = false;
            await note("Save", `Saved. ${NEXT_ON}`);
            await reload();
            return;
          }
          if (response.outcome === "UNKNOWN") { await note("Save", "The save result is UNKNOWN. It was not retried. Reloading the saved configuration."); await reload(); return; }
          if (response.reason === "STALE_REVISION") {
            const reloaded = await reload(false);
            await note("Save", staleRevisionGuidance(reloaded));
            return;
          }
          await note("Save", reasonText(response.reason, undefined));
        };

        const manualGuidance = async (): Promise<void> => {
          if (lastPreview?.scope !== draft.scope) lastPreview = undefined;
          if (lastPreview === undefined && draft.edits.length > 0) await previewFlow();
          if (lastPreview === undefined) {
            await view("Manual Edit Guidance", [
              "Save is unavailable in this environment: no safe conditional update against external editors was established.",
              `Edit the files by hand: ${targetLabel("global")} / ${targetLabel("project")}.`,
              "Make a draft and run Preview Changes: it lists exactly which definitions to set or remove.",
              NEXT_ON,
            ]);
            return;
          }
          await view("Manual Edit Guidance", renderManual(lastPreview));
        };

        // ---- Quick Setup (UX-02) -----------------------------------------------------------
        // A checklist hub over the same building blocks as the main menu. Nothing is preselected: no provider,
        // model, agent or role is fixed by this code, and nothing is saved or applied to Native execution.
        const quickSetup = async (): Promise<void> => {
          const first = read;
          if (first === undefined) return;
          if (first.format !== "NONE") { await note("Quick Setup", "Quick Setup is only for a first configuration (no justice.jsonc yet). Existing configuration is never overwritten; edit it from the main menu."); return; }
          if (draft.scope !== "global") {
            if (draft.edits.length > 0 && !(await confirm("Quick Setup", `Quick Setup writes to the Global file. Switching discards the ${draft.edits.length} unsaved draft edit(s).`, "Discard and switch"))) return;
            draft.edits.length = 0;
            draft.policyConfirmed = false;
            draft.scope = "global";
            dirty();
          }
          await note("Quick Setup", [
            "Quick Setup helps you build a minimal, valid justice.jsonc as an UNSAVED Draft.",
            "You choose every Agent, Category, model and Request yourself; nothing is preselected or guessed.",
            "A valid configuration needs: at least one Request, the models it uses, and a Global Policy entry for each model.",
            "Nothing is saved. Preview validates the Draft with the same Compiler and shows the manual steps.",
            "Configuration never changes Native execution; it applies only at the next explicit S4 ON.",
          ].join("\n"));
          for (;;) {
            const data = read;
            if (data === undefined || !live()) return;
            if (data.format !== "NONE") return; // a Reload found a file: Quick Setup does not continue over it
            const c = setupChecklist(data, draft);
            const choice = await choose<"agents" | "categories" | "aliases" | "requests" | "policy" | "validate" | "back">("Quick Setup — unsaved Draft (target: Global)", [
              { title: "1. Agents", value: "agents", description: `${c.agents} in the Draft — Native agents and their models` },
              { title: "2. Categories (optional)", value: "categories", description: `${c.categories} in the Draft` },
              { title: "3. Model Aliases (optional)", value: "aliases", description: `${c.aliases} in the Draft — reusable names for models` },
              { title: "4. Requests (at least one is required)", value: "requests", description: c.requests === 0 ? "REQUIRED — none in the Draft yet" : `${c.requests} in the Draft` },
              { title: "5. Global Policy for the selected models", value: "policy", description: c.missingPolicy.length === 0 ? "no selected model is missing from Policy" : `${c.missingPolicy.length} selected model(s) need a Policy entry` },
              { title: "6. Validate (Preview) and manual steps", value: "validate", disabled: draft.edits.length === 0, description: draft.edits.length === 0 ? "build the Draft first" : "checks the Draft with the Compiler" },
              { title: "Back to the main menu", value: "back" },
            ]);
            if (choice === undefined || choice === "back") return;
            if (choice === "agents") await entityMenu("agents");
            else if (choice === "categories") await entityMenu("categories");
            else if (choice === "aliases") await entityMenu("modelAliases");
            else if (choice === "requests") await requestsMenu();
            else if (choice === "policy") {
              if (setupChecklist(data, draft).missingPolicy.length === 0) await policyMenu();
              else if (!(await offerPolicy())) toast("No Policy entry was added.", "info");
            } else await previewFlow();
          }
        };

        // ---- main menu ---------------------------------------------------------------------
        if (dialog.select === undefined) {
          // No public selector: read-only text only (no editing, no Save).
          await view("Justice Model Manager", [...renderStatus(read, draft), "", "Interactive editing needs a Host dialog selector; edit justice.jsonc manually (see README)."]);
          return;
        }
        for (;;) {
          const data = read;
          if (data === undefined || !live()) return;
          const saveReady = data.capability.save && lastPreview?.token !== undefined;
          const choice = await choose<string>(
            `Justice Model Manager${draft.edits.length === 0 ? "" : ` — ${draft.edits.length} unsaved edit(s)`}`,
            [
              ...(data.format === "NONE"
                ? [{ title: "Quick Setup (no configuration yet)", value: "setup", description: "build a minimal valid Draft step by step" }]
                : []),
              { title: "Status / Effective Configuration", value: "status", description: `profile ${data.effective?.profile ?? "UNKNOWN"} · ${data.format}${(data.formatReason ?? data.effectiveReason) === undefined ? "" : ` · ${data.formatReason ?? data.effectiveReason}${(data.formatAt ?? data.effectiveAt) === undefined ? "" : ` at ${data.formatAt ?? data.effectiveAt}`}`}` },
              { title: "Model Aliases", value: "modelAliases" },
              { title: "Agents", value: "agents" },
              { title: "Categories", value: "categories" },
              { title: "Requests", value: "requests", description: `${data.effective === undefined ? savedRequests(data, draft.scope).length : effectiveRequests(data).length} defined` },
              { title: "Global Policy", value: "policy", description: "allowed models, availability, agent allowances" },
              { title: "Profiles", value: "profiles" },
              { title: "Native Model Catalog", value: "catalog", description: data.catalog.state },
              { title: `Save target: ${draft.scope}`, value: "scope", description: draft.scope === "global" ? "Global file — may affect other projects" : "Project file" },
              { title: "Preview Changes", value: "preview", disabled: draft.edits.length === 0 },
              ...(data.capability.save
                ? [{ title: "Save Changes", value: "save", disabled: !saveReady, description: saveReady ? "after Preview" : "run Preview first" }]
                : [{ title: "Manual Edit Guidance", value: "manual", description: `Save unavailable (${data.capability.saveReason ?? "UNKNOWN"})` }]),
              { title: "Discard Draft", value: "discard", disabled: draft.edits.length === 0 },
              { title: "Reload", value: "reload" },
              { title: "Close", value: "close" },
            ],
          );
          if (choice === undefined || choice === "close") {
            if (draft.edits.length > 0 && live()) toast("Draft discarded; nothing was saved.", "info");
            return;
          }
          if (choice === "status") await view("Status / Effective Configuration", renderStatus(data, draft));
          else if (choice === "modelAliases" || choice === "agents" || choice === "categories") await entityMenu(choice);
          else if (choice === "setup") await quickSetup();
          else if (choice === "requests") await requestsMenu();
          else if (choice === "policy") await policyMenu();
          else if (choice === "profiles") await profileMenu();
          else if (choice === "catalog") await catalogMenu();
          else if (choice === "scope") await scopeMenu();
          else if (choice === "preview") await previewFlow();
          else if (choice === "save") await saveFlow();
          else if (choice === "manual") await manualGuidance();
          else if (choice === "reload") await reload();
          else if (choice === "discard") {
            if (await confirm("Discard Draft", `Discard ${draft.edits.length} unsaved edit(s)?`, "Discard")) { draft.edits.length = 0; draft.policyConfirmed = false; dirty(); }
          }
        }
      }

      // A separate layer: a failure here never affects the Daily / S4 commands (fail-open).
      try {
        ctx.keymap.layer(() => ({
          // `global` is required: the default `base` mode did not offer slash commands (checked on Host 2.3.2).
          mode: "global",
          commands: [
            {
              id: "justice.model.manager",
              title: "Justice: Model Manager",
              description: "View and edit Justice S4 model configuration (Draft / Preview; advisory only)",
              group: "Justice",
              palette: true as const,
              slash: { name: MODEL_TUI_COMMAND },
              run: (): Promise<void> => run(),
            },
          ],
        }));
      } catch {
        /* fail-open: /justice-model is unavailable, other commands are unaffected */
      }

      return (): void => {
        disposed = true;
        viewToken += 1;
      };
    },
  };
}
