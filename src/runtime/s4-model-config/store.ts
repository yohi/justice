// src/runtime/s4-model-config/store.ts
//
// Model Manager configuration store (design §10, plan T8).
//
// What this module does:
//  - observes the two fixed layers through the verified-root read port (one read per layer per call),
//  - applies a closed set of structured edits to the JSONC text with range edits (`modify` +
//    `applyEdits`), so comments, trailing commas, BOM, line endings and every byte outside the edit are
//    preserved and the file is never re-formatted as a whole,
//  - re-validates the edited text with the existing Parser / Schema / Resolver / Compiler,
//  - exposes the server-owned `SavePreview` and the Save capability.
//
// What it deliberately does NOT do: write. Hash comparison followed by an atomic rename is not a
// compare-and-swap against an uncooperative external editor, and no public/OS contract that excludes
// such a race was established for this plugin. The production store therefore has no `save` method and
// reports `save: false`; Save is UNAVAILABLE with a manual-edit guidance. A `save` may be injected only
// by a caller that can prove a safe conditional-update contract (tests use a fake to exercise tokens).

import { createHash } from "node:crypto";
import { applyEdits, findNodeAtLocation, getNodeValue, parseTree, type Edit, type Node, type ParseError } from "jsonc-parser";
import * as z from "zod/v4";
import { s4IdSchema } from "../../core/s4-registry";
import { compileConfig, type NativeSnapshot } from "../../core/s4-model-config/compile";
import { resolveConfig, type ConcreteModel, type EffectiveConfig, type ParseConcrete } from "../../core/s4-model-config/resolve-config";
import { CONFIG_LIMITS, RESERVED_KEYS, safeAt, type ConfigReason, type RawLayer } from "../../core/s4-model-config/schema";
import type { ProjectRootStatus } from "../../core/s4-model-config/project-root";
import { layerRevision, loadConfig, rootStatusOf, twoLayerRevision, type ConfigReadPort, type ReadResult } from "./loader";

export type ConfigScope = "global" | "project";
export const EDIT_SECTIONS = ["modelAliases", "agents", "categories"] as const;
export type EditSection = (typeof EDIT_SECTIONS)[number];
export type Availability = "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";

export type ConfigEdit =
  | Readonly<{ kind: "put"; section: EditSection; id: string; profile?: string; def: unknown }>
  | Readonly<{ kind: "remove"; section: EditSection; id: string; profile?: string }>
  | Readonly<{ kind: "activeProfile"; value: string | null }>
  | Readonly<{ kind: "policyModel"; op: "put"; ref: string; billingRef: string; availability: Availability }>
  | Readonly<{ kind: "policyModel"; op: "remove"; ref: string }>
  // Named Requests live in the base layer only (never in a Profile overlay): no `profile` key exists here.
  | Readonly<{ kind: "request"; op: "put"; id: string; def: unknown }>
  | Readonly<{ kind: "request"; op: "remove"; id: string }>
  // Global Policy only: which models / Categories an Agent may use. Confirmation is required like policyModel.
  | Readonly<{ kind: "policyAgent"; op: "put"; agent: string; models: readonly string[]; categories?: readonly string[] }>
  | Readonly<{ kind: "policyAgent"; op: "remove"; agent: string }>;

export type ModelConfigDraft = Readonly<{ scope: ConfigScope; edits: readonly ConfigEdit[]; policyConfirmed?: boolean }>;

export const DRAFT_LIMITS = Object.freeze({ maxEdits: 32, maxDefBytes: 8 * 1024, maxDraftBytes: 64 * 1024 });

const id = s4IdSchema.refine((v) => !RESERVED_KEYS.has(v));
const refString = z.string().min(1).max(1024).refine((v) => !RESERVED_KEYS.has(v) && !v.includes("\0"));
const section = z.enum(EDIT_SECTIONS);
const editSchema = z.union([
  z.strictObject({ kind: z.literal("put"), section, id, profile: id.optional(), def: z.unknown().refine((value) => value !== undefined) }),
  z.strictObject({ kind: z.literal("remove"), section, id, profile: id.optional() }),
  z.strictObject({ kind: z.literal("activeProfile"), value: id.nullable() }),
  z.strictObject({
    kind: z.literal("policyModel"), op: z.literal("put"), ref: refString, billingRef: id,
    availability: z.enum(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]),
  }),
  z.strictObject({ kind: z.literal("policyModel"), op: z.literal("remove"), ref: refString }),
  z.strictObject({ kind: z.literal("request"), op: z.literal("put"), id, def: z.unknown().refine((value) => value !== undefined) }),
  z.strictObject({ kind: z.literal("request"), op: z.literal("remove"), id }),
  z.strictObject({
    kind: z.literal("policyAgent"), op: z.literal("put"), agent: id,
    models: z.array(refString).max(1024), categories: z.array(id).max(CONFIG_LIMITS.maxMapEntries).optional(),
  }),
  z.strictObject({ kind: z.literal("policyAgent"), op: z.literal("remove"), agent: id }),
]);
const draftSchema = z.strictObject({
  scope: z.enum(["global", "project"]),
  edits: z.array(editSchema).min(1).max(DRAFT_LIMITS.maxEdits),
  policyConfirmed: z.boolean().optional(),
});

function isJsonValue(value: unknown, ancestors = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object") return false;
  if (ancestors.has(value)) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor === undefined || !("value" in descriptor) || !isJsonValue(descriptor.value, ancestors)) return false;
      }
      return Reflect.ownKeys(value).every((key) => {
        if (key === "length") return true;
        if (typeof key !== "string" || !/^(0|[1-9]\d*)$/u.test(key)) return false;
        const index = Number(key);
        return Number.isSafeInteger(index) && index < value.length;
      });
    }
    return Reflect.ownKeys(value).every((key) => {
      if (typeof key !== "string") return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && "value" in descriptor && isJsonValue(descriptor.value, ancestors);
    });
  } finally {
    ancestors.delete(value);
  }
}

/** Stable JSON (sorted keys) so equal values always digest equally. Throws on cycles via JSON.stringify of the result. */
export function stableStringify(value: unknown): string {
  const norm = (v: unknown, depth: number): unknown => {
    if (depth > CONFIG_LIMITS.maxDepth) throw new RangeError("too deep");
    if (Array.isArray(v)) return v.map((x) => norm(x, depth + 1));
    if (typeof v === "object" && v !== null) {
      return Object.fromEntries(
        Object.keys(v)
          .sort((a, b) => a.localeCompare(b))
          .map((k) => [k, norm((v as Record<string, unknown>)[k], depth + 1)]),
      );
    }
    return v;
  };
  return JSON.stringify(norm(value, 0));
}

/** Strict, bounded draft parsing: closed edit vocabulary, no paths / contents / commands. Null on any violation. */
export function parseDraft(value: unknown): ModelConfigDraft | null {
  try {
    const parsed = draftSchema.safeParse(value);
    if (!parsed.success) return null;
    let total = 0;
    for (const edit of parsed.data.edits) {
      let serialized: string | undefined;
      if (edit.kind === "put" || (edit.kind === "request" && edit.op === "put")) {
        if (!isJsonValue(edit.def)) return null;
        serialized = JSON.stringify(edit.def);
      } else if (edit.kind === "policyAgent" && edit.op === "put") {
        const payload: { models: readonly string[]; categories?: readonly string[] } = { models: edit.models };
        if (edit.categories !== undefined) payload.categories = edit.categories;
        serialized = JSON.stringify(payload);
      }
      if (serialized === undefined) {
        continue;
      }
      const size = new TextEncoder().encode(serialized).byteLength;
      if (size > DRAFT_LIMITS.maxDefBytes) return null;
      total += size;
    }
    if (total > DRAFT_LIMITS.maxDraftBytes) return null;
    return Object.freeze(parsed.data) as ModelConfigDraft;
  } catch {
    return null;
  }
}

export const draftDigest = (draft: ModelConfigDraft): string =>
  createHash("sha256").update("justice-s4-draft-v1\n").update(stableStringify(draft)).digest("hex");

// ---------------------------------------------------------------------------------------------
// Observation
// ---------------------------------------------------------------------------------------------

export type FileState = "PRESENT" | "ABSENT" | "UNAVAILABLE";
export type ConfigFormat = "MODERN" | "LEGACY_ONLY" | "NONE" | "INVALID" | "UNAVAILABLE";

export type Observation = Readonly<{
  format: ConfigFormat;
  reason?: ConfigReason;
  at?: string;
  files: Readonly<Record<ConfigScope, FileState>>;
  /** Project root status of the same reads this observation is based on; UNKNOWN when they could not be taken. */
  projectRoot: ProjectRootStatus;
  /** Present whenever both layers were readable (valid content or not). */
  revision?: Readonly<{ global: string; project: string; combined: string }>;
  layers?: Readonly<{ global?: RawLayer; project?: RawLayer }>;
  effective?: EffectiveConfig;
  effectiveReason?: ConfigReason;
  /** Sanitized config key path of `effectiveReason` (e.g. `requests`); never a raw path or message. */
  effectiveAt?: string;
  native?: NativeSnapshot;
}>;

export type ModelConfigStoreDeps = Readonly<{
  configPort: ConfigReadPort;
  parseConcrete(): Promise<ParseConcrete>;
  /** undefined = Native list for another Location; throws = read failure (both mean "no catalog"). */
  readNative(): Promise<NativeSnapshot | undefined>;
  /** Injected only when a safe conditional-update contract is proven; absent in production. */
  save?: (preview: SavePreview) => Promise<SaveResult>;
}>;

export type SaveReason =
  | "NO_SAFE_CONDITIONAL_UPDATE" | "STALE_REVISION" | "TOKEN_INVALID" | "CONFLICT" | "WRITE_FAILED" | "COMMIT_UNCERTAIN";
export type SaveResult =
  | Readonly<{ state: "SAVED"; revision: string }>
  | Readonly<{ state: "REJECTED" | "UNAVAILABLE" | "UNKNOWN"; reason: SaveReason }>;
export type SaveCapability = Readonly<{ save: true }> | Readonly<{ save: false; reason: "NO_SAFE_CONDITIONAL_UPDATE" }>;

export type PreviewReason =
  | ConfigReason
  | "INVALID_DRAFT" | "STALE_REVISION" | "LEGACY_ONLY" | "POLICY_CONFIRMATION_REQUIRED" | "POLICY_SCOPE_INVALID"
  | "TARGET_NOT_FOUND" | "EDIT_FAILED" | "EDIT_TOUCHED_OTHER_CONTENT";

export type ChangeKind = "ADDED" | "REPLACED" | "REMOVED" | "UNCHANGED";
export type EditChange = Readonly<{ edit: ConfigEdit; path: string; segments: ReadonlyArray<string>; change: ChangeKind }>;
export type EffectiveChange = Readonly<{
  kind: "alias" | "agent" | "category";
  id: string;
  before?: readonly string[];
  after?: readonly string[];
}>;
export type ManualStep = Readonly<{
  target: ConfigScope;
  action: "SET" | "REMOVE";
  /** Key path as unambiguous segments (an id may itself contain dots, slashes or colons). */
  segments: ReadonlyArray<string>;
  /** Complete compact JSON of the value to write (billingRef redacted); absent for REMOVE or when `incomplete`. */
  json?: string;
  /** True when the value is too large to show completely: the step is NOT a usable edit instruction. */
  incomplete?: true;
  /** Keys deliberately left out of `json` (never displayed); the user supplies their own real value. */
  omittedKeys?: ReadonlyArray<"billingRef">;
}>;

/** Server-owned. Never handed to the Client as-is: the RPC projects `changes`, `effectiveChanges` and `manual` only. */
export type SavePreview = Readonly<{
  scope: ConfigScope;
  baseRevision: string;
  globalRevision: string;
  projectRevision: string;
  draftDigest: string;
  before: Uint8Array | undefined;
  after: Uint8Array;
  changes: readonly EditChange[];
  effectiveChanges: readonly EffectiveChange[];
  compilerValidation: "COMPILED" | "SKIPPED";
  effectiveProfile?: string;
  profileBefore?: string;
  manual: readonly ManualStep[];
  /** False when the edit would not alter the saved bytes at all. */
  modified: boolean;
}>;

export type PreviewResult =
  | Readonly<{ ok: true; value: SavePreview }>
  | Readonly<{ ok: false; reason: PreviewReason; at?: string }>;

export interface ModelConfigStore {
  readonly capability: SaveCapability;
  observe(legacySpecified: boolean): Promise<Observation>;
  preview(draft: ModelConfigDraft, baseRevision: string, legacySpecified: boolean): Promise<PreviewResult>;
  save?(preview: SavePreview): Promise<SaveResult>;
}

const fail = (reason: PreviewReason, segments: ReadonlyArray<string | number> = []): PreviewResult => {
  const at = safeAt(segments);
  return Object.freeze(at === undefined ? { ok: false as const, reason } : { ok: false as const, reason, at });
};

const BOM = "﻿";
const BASE_TEXT = '{\n  "schemaVersion": 1\n}\n';
const PARSE_OPTIONS = { disallowComments: false, allowTrailingComma: true, allowEmptyContent: false } as const;

const label = (c: ConcreteModel): string => `${c.provider}/${c.model}${c.variant === undefined ? "" : `#${c.variant}`}`;
const snapshotPort = (global: ReadResult, project: ReadResult): ConfigReadPort =>
  Object.freeze({ read: async (scope: ConfigScope): Promise<ReadResult> => (scope === "global" ? global : project) });
const fileState = (r: ReadResult): FileState => (r.kind === "present" ? "PRESENT" : r.kind === "absent" ? "ABSENT" : "UNAVAILABLE");

function editPath(edit: ConfigEdit): Array<string> {
  switch (edit.kind) {
    case "put":
    case "remove":
      return edit.profile === undefined ? [edit.section, edit.id] : ["profiles", edit.profile, edit.section, edit.id];
    case "activeProfile":
      return ["activeProfile"];
    case "policyModel":
      return ["policy", "models", edit.ref];
    case "request":
      return ["requests", edit.id];
    case "policyAgent":
      return ["policy", "agents", edit.agent];
  }
}

function editValue(edit: ConfigEdit): unknown {
  switch (edit.kind) {
    case "put":
      return edit.def;
    case "remove":
      return undefined;
    case "activeProfile":
      return edit.value === null ? undefined : edit.value;
    case "policyModel":
      return edit.op === "put" ? { billingRef: edit.billingRef, availability: edit.availability } : undefined;
    case "request":
      return edit.op === "put" ? edit.def : undefined;
    case "policyAgent": {
      if (edit.op === "remove") return undefined;
      const value: { models: string[]; categories?: string[] } = { models: [...edit.models] };
      if (edit.categories !== undefined) value.categories = [...edit.categories];
      return value;
    }
  }
}

const isPolicyEdit = (edit: ConfigEdit): boolean => edit.kind === "policyModel" || edit.kind === "policyAgent";

function isRemoval(edit: ConfigEdit): boolean {
  return edit.kind === "remove" || (edit.kind === "activeProfile" && edit.value === null) ||
    ((edit.kind === "policyModel" || edit.kind === "policyAgent" || edit.kind === "request") && edit.op === "remove");
}

const dotted = (path: ReadonlyArray<string>): string => safeAt(path) ?? path.join(".").slice(0, 200);

type Style = Readonly<{ unit: string; eol: string }>;

function detectStyle(text: string): Style {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (/^\t/m.test(text)) return { unit: "\t", eol };
  const indent = /^( +)\S/m.exec(text)?.[1]?.length;
  return { unit: " ".repeat(Math.min(8, Math.max(1, indent ?? 2))), eol };
}

function parseValue(text: string): unknown {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { ...PARSE_OPTIONS });
  if (errors.length > 0 || root === undefined) throw new SyntaxError("jsonc");
  return getNodeValue(root);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function getAt(root: unknown, path: ReadonlyArray<string>): unknown {
  let at = root;
  for (const key of path) {
    if (!isRecord(at) || !Object.hasOwn(at, key)) return undefined;
    at = at[key];
  }
  return at;
}

/** Deletes `path` and prunes ancestors that became empty (never the root). */
function stripPath(root: unknown, path: ReadonlyArray<string>): void {
  const chain: Array<Record<string, unknown>> = [];
  let at = root;
  for (const key of path.slice(0, -1)) {
    if (!isRecord(at) || !Object.hasOwn(at, key)) return;
    chain.push(at);
    at = at[key];
  }
  const last = path[path.length - 1];
  if (!isRecord(at) || last === undefined) return;
  delete at[last];
  for (let i = path.length - 2; i >= 0; i -= 1) {
    const parent = chain[i];
    const key = path[i];
    if (parent === undefined || key === undefined) return;
    const child = parent[key];
    if (isRecord(child) && Object.keys(child).length === 0) delete parent[key];
    else return;
  }
}

type Applied = Readonly<{ text: string; changes: readonly EditChange[] }>;

const lineStart = (text: string, offset: number): number => text.lastIndexOf("\n", offset - 1) + 1;
const lineIndent = (text: string, offset: number): string => /^[ \t]*/.exec(text.slice(lineStart(text, offset), offset))?.[0] ?? "";
const onlyBlankBefore = (text: string, offset: number): boolean => /^[ \t]*$/.test(text.slice(lineStart(text, offset), offset));

function tidyRestOfLine(restOfLine: string): boolean {
  const prefix = /^\s*,?\s*/.exec(restOfLine)?.[0] ?? "";
  const comment = restOfLine.slice(prefix.length);
  if (comment.length === 0) return true;
  if (comment.startsWith("//")) return !/[\r\n\u2028\u2029]/.test(comment);
  if (!comment.startsWith("/*")) return false;
  const close = comment.indexOf("*/", 2);
  return close !== -1 &&
    !/[\r\n\u2028\u2029]/.test(comment.slice(0, close)) &&
    /^\s*$/.test(comment.slice(close + 2));
}

/** `{ "k": v }` / `["a", "b"]` on one line. */
function oneLine(value: unknown): string {
  if (value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(oneLine).join(", ")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined);
    return keys.length === 0 ? "{}" : `{ ${keys.map((k) => `${JSON.stringify(k)}: ${oneLine(value[k])}`).join(", ")} }`;
  }
  return JSON.stringify(value) ?? "null";
}

/** One line when short, otherwise indented; only ever used for the text of the edited value itself. */
function render(value: unknown, indent: string, style: Style): string {
  const flat = oneLine(value);
  if (flat.length <= 96) return flat;
  const inner = indent + style.unit;
  if (Array.isArray(value)) {
    return `[${style.eol}${value.map((v) => inner + render(v, inner, style)).join(`,${style.eol}`)}${style.eol}${indent}]`;
  }
  if (isRecord(value)) {
    const body = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .map((k) => `${inner}${JSON.stringify(k)}: ${render(value[k], inner, style)}`);
    return `{${style.eol}${body.join(`,${style.eol}`)}${style.eol}${indent}}`;
  }
  return flat;
}

const nest = (keys: readonly string[], leaf: unknown): unknown => keys.reduceRight<unknown>((acc, key) => ({ [key]: acc }), leaf);

function parseRoot(text: string): Node {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { ...PARSE_OPTIONS });
  if (errors.length > 0 || root === undefined || root.type !== "object") throw new SyntaxError("jsonc");
  return root;
}

/** Pure insertion of `"key": value` into an existing object node (no neighbouring text is touched). */
function insertProperty(text: string, object: Node, key: string, value: unknown, style: Style): Edit[] {
  const props = object.children ?? [];
  const last = props[props.length - 1];
  if (last === undefined) {
    const multiline = text.slice(object.offset, object.offset + object.length).includes("\n");
    if (!multiline) return [{ offset: object.offset + 1, length: 0, content: ` ${JSON.stringify(key)}: ${oneLine(value)}` }];
    const base = lineIndent(text, object.offset);
    const inner = base + style.unit;
    return [{ offset: object.offset + 1, length: 0, content: `${style.eol}${inner}${JSON.stringify(key)}: ${render(value, inner, style)}` }];
  }
  const valueNode = last.children?.[1];
  const valueEnd = (valueNode ?? last).offset + (valueNode ?? last).length;
  const objectMultiline = text.slice(object.offset, valueEnd).includes("\n");
  const afterValue = text.slice(valueEnd);
  const eolAt = afterValue.search(/\r?\n/);
  const restOfLine = eolAt === -1 ? afterValue : afterValue.slice(0, eolAt);
  const commaFirst = /^\s*,/.test(restOfLine);
  const tidy = tidyRestOfLine(restOfLine);
  if (
    objectMultiline &&
    tidy &&
    eolAt !== -1 &&
    valueEnd + eolAt < object.offset + object.length &&
    onlyBlankBefore(text, last.offset)
  ) {
    const indent = lineIndent(text, last.offset);
    const content = `${style.eol}${indent}${JSON.stringify(key)}: ${render(value, indent, style)}${commaFirst ? "," : ""}`;
    const edits: Edit[] = [];
    if (!commaFirst) edits.push({ offset: valueEnd, length: 0, content: "," });
    edits.push({ offset: valueEnd + eolAt, length: 0, content });
    return edits;
  }
  return [{ offset: valueEnd, length: 0, content: `, ${JSON.stringify(key)}: ${oneLine(value)}` }];
}

function setAt(text: string, path: readonly string[], value: unknown, style: Style): string {
  const root = parseRoot(text);
  const existing = findNodeAtLocation(root, [...path]);
  if (existing !== undefined) {
    const indent = lineIndent(text, existing.offset);
    return applyEdits(text, [{ offset: existing.offset, length: existing.length, content: render(value, indent, style) }]);
  }
  let depth = path.length - 1;
  let parent = findNodeAtLocation(root, path.slice(0, depth));
  while (parent === undefined && depth > 0) {
    depth -= 1;
    parent = findNodeAtLocation(root, path.slice(0, depth));
  }
  const keys = path.slice(depth);
  const key = keys[0];
  if (parent === undefined || parent.type !== "object" || key === undefined) throw new SyntaxError("parent");
  return applyEdits(text, insertProperty(text, parent, key, nest(keys.slice(1), value), style));
}

function commaAfterTrivia(text: string, offset: number): number | undefined {
  let at = offset;
  while (at < text.length) {
    if (/\s/.test(text[at] ?? "")) {
      at += 1;
      continue;
    }
    if (text.startsWith("//", at)) {
      const newline = text.indexOf("\n", at + 2);
      if (newline === -1) return undefined;
      at = newline + 1;
      continue;
    }
    if (text.startsWith("/*", at)) {
      const close = text.indexOf("*/", at + 2);
      if (close === -1) return undefined;
      at = close + 2;
      continue;
    }
    return text[at] === "," ? at : undefined;
  }
  return undefined;
}

function removeAt(text: string, path: readonly string[]): string {
  const root = parseRoot(text);
  const valueNode = findNodeAtLocation(root, [...path]);
  const property = valueNode?.parent;
  if (valueNode === undefined || property === undefined || property.type !== "property") throw new SyntaxError("target");
  let end = property.offset + property.length;
  const immediateComma = /^[ \t]*,/.exec(text.slice(end));
  const commaOffset = commaAfterTrivia(text, end);
  if (immediateComma !== null) end += immediateComma[0].length;
  let start = property.offset;
  const restOfLine = /^[ \t]*(\r?\n|$)/.exec(text.slice(end));
  if (onlyBlankBefore(text, start) && restOfLine !== null) {
    start = lineStart(text, start);
    end += restOfLine[0].length;
  }
  const edits: Edit[] = [{ offset: start, length: end - start, content: "" }];
  if (commaOffset !== undefined && immediateComma === null) edits.push({ offset: commaOffset, length: 1, content: "" });
  // Removing the last property without a trailing comma: drop the now-dangling comma of its previous sibling
  // when nothing but whitespace lies between them (a comment in between keeps the comma: still valid JSONC).
  const siblings = property.parent?.children ?? [];
  const previous = siblings[siblings.indexOf(property) - 1];
  if (commaOffset === undefined && previous !== undefined) {
    const previousEnd = previous.offset + previous.length;
    const between = text.slice(previousEnd, property.offset);
    if (/^\s*,\s*$/.test(between)) edits.push({ offset: previousEnd + between.indexOf(","), length: 1, content: "" });
  }
  return applyEdits(text, edits);
}

/** Range-edit application. Returns the failure reason instead of throwing. */
function applyDraftText(original: string, draft: ModelConfigDraft): Applied | PreviewReason {
  let text = original;
  const style = detectStyle(original);
  const changes: EditChange[] = [];
  try {
    for (const edit of draft.edits) {
      const path = editPath(edit);
      const present = getAt(parseValue(text), path) !== undefined;
      const value = editValue(edit);
      const removal = isRemoval(edit);
      if (removal && !present) return "TARGET_NOT_FOUND";
      if (!removal && value === undefined) return "INVALID_DRAFT";
      text = removal ? removeAt(text, path) : setAt(text, path, value, style);
      const change: ChangeKind = removal ? "REMOVED" : present ? "REPLACED" : "ADDED";
      changes.push(Object.freeze({ edit, path: dotted(path), segments: Object.freeze([...path]), change }));
    }
  } catch {
    return "EDIT_FAILED";
  }
  return Object.freeze({ text, changes: Object.freeze(changes) });
}

/** Semantic guard: apart from the edited paths, the document must be identical before and after. */
function untouchedElsewhere(before: string, after: string, draft: ModelConfigDraft): boolean {
  try {
    const a = parseValue(before);
    const b = parseValue(after);
    for (const edit of draft.edits) {
      const path = editPath(edit);
      stripPath(a, path);
      stripPath(b, path);
    }
    return stableStringify(a) === stableStringify(b);
  } catch {
    return false;
  }
}

function effectiveChanges(before: EffectiveConfig | undefined, after: EffectiveConfig): readonly EffectiveChange[] {
  const out: EffectiveChange[] = [];
  const labels = (list: readonly ConcreteModel[] | undefined): readonly string[] | undefined => list?.map(label);
  const diff = (kind: EffectiveChange["kind"], b: ReadonlyMap<string, readonly ConcreteModel[]>, a: ReadonlyMap<string, readonly ConcreteModel[]>): void => {
    for (const key of new Set([...b.keys(), ...a.keys()])) {
      const x = labels(b.get(key));
      const y = labels(a.get(key));
      if (x !== undefined && y !== undefined && x.length === y.length && x.every((v, i) => v === y[i])) continue;
      out.push(Object.freeze({ kind, id: key, ...(x === undefined ? {} : { before: x }), ...(y === undefined ? {} : { after: y }) }));
    }
  };
  const listOf = <T extends { candidates: readonly ConcreteModel[] }>(m: ReadonlyMap<string, T>): ReadonlyMap<string, readonly ConcreteModel[]> =>
    new Map([...m].map(([k, v]) => [k, v.candidates] as const));
  const empty = new Map<string, readonly ConcreteModel[]>();
  diff("alias", before?.aliases ?? empty, after.aliases);
  diff("agent", before === undefined ? empty : listOf(before.agents), listOf(after.agents));
  diff("category", before === undefined ? empty : listOf(before.categories), listOf(after.categories));
  return Object.freeze(out);
}

const MANUAL_JSON_MAX = 4096;

function manualSteps(scope: ConfigScope, changes: readonly EditChange[]): readonly ManualStep[] {
  return Object.freeze(
    changes.map((c): ManualStep => {
      const edit = c.edit;
      const value = editValue(edit);
      if (value === undefined) return Object.freeze({ target: scope, action: "REMOVE" as const, segments: c.segments });
      const redacted = isRecord(value) && "billingRef" in value;
      const shown = redacted ? Object.fromEntries(Object.entries(value).filter(([k]) => k !== "billingRef")) : value;
      const omittedKeys = redacted ? { omittedKeys: Object.freeze(["billingRef" as const]) } : {};
      const json = JSON.stringify(shown);
      if (json.length > MANUAL_JSON_MAX) return Object.freeze({ target: scope, action: "SET" as const, segments: c.segments, incomplete: true as const, ...omittedKeys });
      return Object.freeze({ target: scope, action: "SET" as const, segments: c.segments, json, ...omittedKeys });
    }),
  );
}

export function createModelConfigStore(deps: ModelConfigStoreDeps): ModelConfigStore {
  const capability: SaveCapability = deps.save === undefined ? { save: false, reason: "NO_SAFE_CONDITIONAL_UPDATE" } : { save: true };

  async function readBoth(): Promise<{ global: ReadResult; project: ReadResult } | undefined> {
    try {
      const global = await deps.configPort.read("global");
      const project = await deps.configPort.read("project");
      return { global, project };
    } catch {
      return undefined;
    }
  }

  async function nativeOrUndefined(): Promise<NativeSnapshot | undefined> {
    try {
      return await deps.readNative();
    } catch {
      return undefined;
    }
  }

  async function observeFrom(global: ReadResult, project: ReadResult, legacySpecified: boolean, native: NativeSnapshot | undefined): Promise<Observation> {
    const files = Object.freeze({ global: fileState(global), project: fileState(project) });
    const base = { files, projectRoot: rootStatusOf(global, project), ...(native === undefined ? {} : { native }) };
    if (global.kind === "unavailable") {
      return Object.freeze({ ...base, format: "UNAVAILABLE" as const, reason: global.reason });
    }
    if (project.kind === "unavailable") {
      return Object.freeze({ ...base, format: "UNAVAILABLE" as const, reason: project.reason });
    }
    const gr = layerRevision("global", global);
    const pr = layerRevision("project", project);
    const revision = Object.freeze({ global: gr, project: pr, combined: twoLayerRevision(gr, pr) });
    if (global.kind === "absent" && project.kind === "absent") {
      return Object.freeze({ ...base, revision, format: legacySpecified ? ("LEGACY_ONLY" as const) : ("NONE" as const) });
    }
    const loaded = await loadConfig(snapshotPort(global, project), legacySpecified);
    if (!loaded.ok) {
      return Object.freeze({
        ...base, revision, format: "INVALID" as const, reason: loaded.reason, ...(loaded.at === undefined ? {} : { at: loaded.at }),
      });
    }
    if (loaded.value.kind !== "modern") return Object.freeze({ ...base, revision, format: "NONE" as const });
    const layers = Object.freeze({
      ...(loaded.value.global === undefined ? {} : { global: loaded.value.global }),
      ...(loaded.value.project === undefined ? {} : { project: loaded.value.project }),
    });
    let parse: ParseConcrete;
    try {
      parse = await deps.parseConcrete();
    } catch {
      return Object.freeze({ ...base, revision, layers, format: "MODERN" as const, effectiveReason: "READ_UNAVAILABLE" as const });
    }
    let effective: ReturnType<typeof resolveConfig>;
    try {
      effective = resolveConfig(loaded.value, parse);
    } catch {
      return Object.freeze({ ...base, revision, layers, format: "MODERN" as const, effectiveReason: "STRUCTURE_INVALID" as const });
    }
    if (!effective.ok) {
      return Object.freeze({
        ...base, revision, layers, format: "MODERN" as const, effectiveReason: effective.reason,
        ...(effective.at === undefined ? {} : { effectiveAt: effective.at }),
      });
    }
    return Object.freeze({ ...base, revision, layers, format: "MODERN" as const, effective: effective.value });
  }

  return Object.freeze({
    capability,
    async observe(legacySpecified: boolean): Promise<Observation> {
      const reads = await readBoth();
      if (reads === undefined) {
        return Object.freeze({ format: "UNAVAILABLE" as const, reason: "READ_UNAVAILABLE" as const, files: { global: "UNAVAILABLE" as const, project: "UNAVAILABLE" as const }, projectRoot: "UNKNOWN" as const });
      }
      return observeFrom(reads.global, reads.project, legacySpecified, await nativeOrUndefined());
    },

    async preview(draft: ModelConfigDraft, baseRevision: string, legacySpecified: boolean): Promise<PreviewResult> {
      try {
        const hasPolicy = draft.edits.some(isPolicyEdit);
        if (hasPolicy && draft.scope !== "global") return fail("POLICY_SCOPE_INVALID");
        if (hasPolicy && draft.policyConfirmed !== true) return fail("POLICY_CONFIRMATION_REQUIRED");

        const reads = await readBoth();
        if (reads === undefined) return fail("READ_UNAVAILABLE");
        const native = await nativeOrUndefined();
        const observed = await observeFrom(reads.global, reads.project, legacySpecified, native);
        if (observed.format === "UNAVAILABLE") return fail(observed.reason ?? "READ_UNAVAILABLE");
        if (observed.revision === undefined) return fail("READ_UNAVAILABLE");
        if (observed.revision.combined !== baseRevision) return fail("STALE_REVISION");
        if (observed.format === "LEGACY_ONLY") return fail("LEGACY_ONLY");
        if (observed.format === "INVALID") return fail(observed.reason ?? "INVALID_SCHEMA", observed.at === undefined ? [] : [observed.at]);

        const targetRead = draft.scope === "global" ? reads.global : reads.project;
        let original = BASE_TEXT;
        let bom = false;
        if (targetRead.kind === "present") {
          let decoded: string;
          try {
            decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(targetRead.bytes);
          } catch {
            return fail("INVALID_UTF8");
          }
          bom = decoded.startsWith(BOM);
          original = bom ? decoded.slice(1) : decoded;
        }
        const applied = applyDraftText(original, draft);
        if (typeof applied === "string") return fail(applied);
        if (!untouchedElsewhere(original, applied.text, draft)) return fail("EDIT_TOUCHED_OTHER_CONTENT");
        const afterBytes = new TextEncoder().encode((bom ? BOM : "") + applied.text);
        if (afterBytes.byteLength > CONFIG_LIMITS.maxFileBytes) return fail("LIMIT_EXCEEDED");
        const afterRead: ReadResult = Object.freeze({ kind: "present" as const, bytes: afterBytes });
        const reloaded = await observeFrom(
          draft.scope === "global" ? afterRead : reads.global,
          draft.scope === "project" ? afterRead : reads.project,
          false,
          native,
        );
        if (reloaded.format === "INVALID") return fail(reloaded.reason ?? "INVALID_SCHEMA", reloaded.at === undefined ? [] : [reloaded.at]);
        if (reloaded.effective === undefined) {
          return fail(reloaded.effectiveReason ?? "STRUCTURE_INVALID", reloaded.effectiveAt === undefined ? [] : [reloaded.effectiveAt]);
        }
        let compilerValidation: SavePreview["compilerValidation"] = "SKIPPED";
        if (native !== undefined) {
          const compiled = compileConfig(reloaded.effective, native);
          if (!compiled.ok) return fail(compiled.reason, compiled.at === undefined ? [] : [compiled.at]);
          compilerValidation = "COMPILED";
        }
        const value: SavePreview = Object.freeze({
          scope: draft.scope,
          baseRevision,
          globalRevision: observed.revision.global,
          projectRevision: observed.revision.project,
          draftDigest: draftDigest(draft),
          before: targetRead.kind === "present" ? targetRead.bytes : undefined,
          after: afterBytes,
          changes: applied.changes,
          effectiveChanges: effectiveChanges(observed.effective, reloaded.effective),
          compilerValidation,
          effectiveProfile: reloaded.effective.profile,
          ...(observed.effective === undefined ? {} : { profileBefore: observed.effective.profile }),
          manual: manualSteps(draft.scope, applied.changes),
          modified: applied.text !== original,
        });
        return Object.freeze({ ok: true as const, value });
      } catch {
        return fail("EDIT_FAILED");
      }
    },

    ...(deps.save === undefined ? {} : { save: deps.save }),
  });
}
