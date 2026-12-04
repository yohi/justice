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

import {
  MODEL_CONFIG_RPC_DEFINITION,
  parseManagerRequest,
  parseManagerResponse,
  type ManagerProjection,
  type ManagerRequest,
  type ManagerResponse,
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
const MAX_VIEW_LINES = 400;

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

type Definition = Readonly<{ id: string; models: readonly string[]; categories?: readonly string[]; agent?: string }>;

// ---------------------------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------------------------

export type Draft = { scope: ConfigScope; edits: ConfigEdit[]; policyConfirmed: boolean };
export const emptyDraft = (scope: ConfigScope = "global"): Draft => ({ scope, edits: [], policyConfirmed: false });

const editKey = (edit: ConfigEdit): string =>
  edit.kind === "put" || edit.kind === "remove" ? `${edit.profile ?? ""}|${edit.section}|${edit.id}`
  : edit.kind === "activeProfile" ? "activeProfile"
  : `policy|${edit.ref}`;

function layerDefs(read: ReadData, scope: ConfigScope, kind: Kind, profile: string | undefined): readonly Definition[] {
  const layer = read.layers[scope];
  if (layer === undefined) return [];
  if (profile === undefined) return kind === "modelAliases" ? layer.aliases : kind === "agents" ? layer.agents : layer.categories;
  const overlay = layer.profiles.find((p) => p.id === profile);
  if (overlay === undefined) return [];
  return kind === "modelAliases" ? overlay.aliases : kind === "agents" ? overlay.agents : overlay.categories;
}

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
  if (edit.kind === "remove" && existing !== -1) {
    draft.edits.splice(existing, 1);
    if (layerDefs(read, draft.scope, edit.section, edit.profile).some((d) => d.id === edit.id)) draft.edits.push(edit);
    return;
  }
  if (existing !== -1) draft.edits.splice(existing, 1);
  draft.edits.push(edit);
}

const isDefinition = (edit: ConfigEdit): edit is Extract<ConfigEdit, { kind: "put" }> => edit.kind === "put";

/** `p/m#v` labels of every concrete (non-alias) model a Draft selects. */
export function concreteRefs(draft: Draft): readonly string[] {
  const out = new Set<string>();
  for (const edit of draft.edits) {
    if (!isDefinition(edit)) continue;
    const def = edit.def as { model?: unknown; models?: unknown } | null;
    const refs = Array.isArray(def?.models) ? def.models : def?.model === undefined ? [] : [def.model];
    for (const ref of refs) if (typeof ref === "string" && !ref.startsWith("@")) out.add(ref);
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

export function renderStatus(read: ReadData, draft: Draft): readonly string[] {
  const lines: string[] = [
    "Justice Model Manager — advisory only; not authorization",
    "",
    "Saved Configuration",
    `  format: ${read.format}${read.formatReason === undefined ? "" : ` (${read.formatReason}${read.formatAt === undefined ? "" : ` at ${read.formatAt}`})`}`,
    `  Global file: ${read.files.global}   Project file: ${read.files.project}`,
    `  revision: ${short(read.revision?.combined)} (global ${short(read.revision?.global)}, project ${short(read.revision?.project)})`,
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
  } else {
    lines.push("", `Effective Configuration: NOT AVAILABLE${read.effectiveReason === undefined ? "" : ` (${read.effectiveReason})`}`);
  }
  lines.push("", `Draft Configuration: ${draft.edits.length === 0 ? "none" : `${draft.edits.length} unsaved edit(s), target ${draft.scope}`}`);
  const snap = read.snapshot;
  lines.push(
    "",
    `Active Session Snapshot: ${snap.state}${snap.profile === undefined ? "" : ` profile=${snap.profile}`}${snap.revision === undefined ? "" : ` revision=${snap.revision}`} (${snap.relation})`,
    "Recommended Model: see /justice-s4-status (advisory guidance of the active snapshot)",
    `Native Agent Configured Model: ${read.catalog.nativeConfigured.length === 0 ? "NOT_CONFIGURED / UNKNOWN" : read.catalog.nativeConfigured.map((c) => `${c.agent}=${c.model}`).join(", ")}`,
    `Observed Execution Model: ${read.observedExecutionModel}`,
    `Native application: ${read.nativeApplication} (configuration does not change Native execution)`,
    `Save: ${read.capability.save ? "available" : `UNAVAILABLE (${read.capability.saveReason ?? "UNKNOWN"}) — see Manual Edit Guidance`}`,
  );
  return lines;
}

const targetLabel = (scope: ConfigScope): string =>
  scope === "global" ? "Global justice.jsonc (opencode config directory)" : "Project justice.jsonc (<project root>/.opencode/)";

const compilerValidationText = (preview: PreviewData): string =>
  preview.compilerValidation === "COMPILED"
    ? "Compiler validation: COMPILED against the Native catalog."
    : "Compiler validation: SKIPPED (Native catalog unavailable).";

export function renderManual(preview: PreviewData): readonly string[] {
  const lines = [
    `Manual edit — target: ${targetLabel(preview.scope)}`,
    preview.scope === "global" ? "Note: a Global change may affect other projects (they were not audited)." : "Scope: this project only.",
    compilerValidationText(preview),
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
};
const reasonText = (reason: string | undefined, at: string | undefined): string =>
  `${REASON_TEXT[reason ?? ""] ?? "The request was not accepted."} [${reason ?? "UNKNOWN"}${at === undefined ? "" : ` at ${at}`}]`;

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

        /** Scrollable viewer: one select row per line (Host scrolls/filters); alert fallback is truncated. */
        const view = async (title: string, lines: readonly string[]): Promise<void> => {
          if (!live()) return;
          const bounded = lines.slice(0, MAX_VIEW_LINES);
          const rest = lines.length - bounded.length;
          if (rest > 0) bounded.push(`(${rest} more line(s) omitted)`);
          try {
            try { dialog.set?.({ size: "large" }); } catch { /* ignore */ }
            if (dialog.select !== undefined) {
              await dialog.select<number>({ title, options: bounded.map((line, i) => ({ title: line === "" ? " " : line, value: i })) });
            } else {
              await dialog.alert({ title, message: bounded.slice(0, 40).join("\n") });
            }
          } catch { /* fail-open */ }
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
          const provider = await choose<string>("Provider", providers.map((p) => ({ title: p, value: p, description: `${catalog.models.filter((m) => m.provider === p).length} model(s)` })), "Select a provider");
          if (provider === undefined) return undefined;
          const models = catalog.models.filter((m) => m.provider === provider);
          const model = await choose<string>(
            `Model (${provider})`,
            models.map((m) => ({ title: m.model, value: m.model, description: m.enabled ? "enabled" : "DISABLED in the Native catalog", footer: m.variants.length === 0 ? "no variants" : `variants: ${m.variants.join(", ")}` })),
            "Select a model",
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
            const action = await choose<"view" | "single" | "chain" | "remove" | "cancelRemoval" | "back">(`${KIND_ONE[kind]} ${id}`, [
              { title: "View", value: "view" },
              { title: "Set a single model", value: "single", description: "Native model / alias" },
              { title: "Edit the model chain", value: "chain", description: "ordered candidates, add / move / remove" },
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

        const catalogMenu = async (): Promise<void> => {
          const catalog = read?.catalog;
          if (catalog === undefined || catalog.state !== "AVAILABLE") {
            await note("Native Model Catalog", "The Native model catalog is unavailable in this view.");
            return;
          }
          const picked = await choose<string>(
            `Native Model Catalog (${catalog.models.length}${catalog.truncated ? "+" : ""} chat models; read-only)`,
            catalog.models.map((m) => ({ title: `${m.provider}/${m.model}`, value: `${m.provider}/${m.model}`, description: m.enabled ? "enabled" : "DISABLED", footer: m.variants.length === 0 ? "no variants" : `variants: ${m.variants.join(", ")}` })),
            "Filter models",
          );
          if (picked !== undefined) await note("Native Model Catalog", `${picked}\nA configured model is only a candidate; the catalog does not prove availability or Policy.`);
        };

        const scopeMenu = async (): Promise<void> => {
          const picked = await choose<ConfigScope>("Save target", [
            { title: "Global (~/.config/opencode/justice.jsonc)", value: "global", description: "may affect other projects" },
            { title: "Project (<project root>/.opencode/justice.jsonc)", value: "project", description: "this project only" },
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
          const pending: Extract<ConfigEdit, { kind: "policyModel" }>[] = [];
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
              { title: "Status / Effective Configuration", value: "status", description: `profile ${data.effective?.profile ?? "UNKNOWN"} · ${data.format}` },
              { title: "Model Aliases", value: "modelAliases" },
              { title: "Agents", value: "agents" },
              { title: "Categories", value: "categories" },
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
