import { createHash } from "node:crypto";
import { parseTree, getNodeValue, visit, type ParseError, type ParseOptions } from "jsonc-parser";
import {
  CONFIG_LIMITS,
  RESERVED_KEYS,
  parseLayer,
  safeAt,
  type ConfigReason,
  type ConfigResult,
  type RawLayer,
} from "../../core/s4-model-config/schema";
import { combineRootTags, type ProjectRootStatus, type VerifiedRootTag } from "../../core/s4-model-config/project-root";

/**
 * `root` is the outcome of the project-root verification performed for this read (spec §6.1),
 * independent of `reason`. Ports that perform no verification (mocks, snapshots) omit it.
 */
export type ReadResult =
  | Readonly<{ kind: "absent"; root?: VerifiedRootTag }>
  | Readonly<{ kind: "present"; bytes: Uint8Array; root?: VerifiedRootTag }>
  | Readonly<{ kind: "unavailable"; reason: ConfigReason; root?: VerifiedRootTag }>;

/** Built from an already-verified location; never takes an arbitrary path. */
export interface ConfigReadPort {
  read(scope: "global" | "project"): Promise<ReadResult>;
}

export type LoadedConfig =
  | Readonly<{ kind: "legacy" }>
  | Readonly<{
      kind: "modern";
      global?: RawLayer;
      project?: RawLayer;
      revision: string;
      globalRevision: string;
      projectRevision: string;
    }>;

const PARSE_OPTIONS: ParseOptions = { disallowComments: false, allowTrailingComma: true, allowEmptyContent: false };
const BOM = "﻿";

/** Thrown from a `visit` callback to stop parsing as soon as the depth limit is exceeded (avoids unbounded recursion). */
class DepthExceeded extends Error {}

const fail = (reason: ConfigReason, segments: ReadonlyArray<string | number> = []): ConfigResult<never> => {
  const at = safeAt(segments);
  return Object.freeze(at === undefined ? { ok: false as const, reason } : { ok: false as const, reason, at });
};

/** Pre-conversion inspection with `visit`: syntax errors, duplicate/reserved keys, container depth (root = 1). */
function inspectText(text: string): ConfigResult<true> {
  const errors: ParseError[] = [];
  const keyStack: Array<Set<string>> = [];
  const kinds: Array<"o" | "a"> = [];
  const path: Array<string | number> = [];
  let violation: ConfigResult<never> | undefined;
  const note = (r: ConfigResult<never>) => {
    violation ??= r;
  };
  const enter = (kind: "o" | "a") => {
    kinds.push(kind);
    if (kinds.length > CONFIG_LIMITS.maxDepth) {
      note(fail("LIMIT_EXCEEDED", path));
      throw new DepthExceeded();
    }
  };
  // After a value completes inside an object, drop its property key from the path.
  const valueDone = () => {
    if (kinds[kinds.length - 1] === "o") path.pop();
  };
  try {
    visit(
    text,
    {
      onObjectBegin: () => {
        enter("o");
        keyStack.push(new Set());
      },
      onObjectProperty: (property) => {
        const keys = keyStack[keyStack.length - 1];
        if (RESERVED_KEYS.has(property)) note(fail("RESERVED_KEY", path));
        else if (keys?.has(property)) note(fail("DUPLICATE_KEY", [...path, property]));
        keys?.add(property);
        path.push(property);
      },
      onObjectEnd: () => {
        keyStack.pop();
        kinds.pop();
        valueDone();
      },
      onArrayBegin: () => {
        enter("a");
        path.push("[]");
      },
      onArrayEnd: () => {
        path.pop();
        kinds.pop();
        valueDone();
      },
      onLiteralValue: valueDone,
      onError: (error, offset, length) => {
        errors.push({ error, offset, length });
      },
    },
    PARSE_OPTIONS,
    );
  } catch (error) {
    if (!(error instanceof DepthExceeded)) throw error;
  }
  if (errors.length > 0) return fail("JSONC_SYNTAX");
  if (violation) return violation;
  return { ok: true, value: true };
}

function decodeLayer(bytes: Uint8Array, scope: "global" | "project"): ConfigResult<RawLayer> {
  if (bytes.byteLength > CONFIG_LIMITS.maxFileBytes) return fail("LIMIT_EXCEEDED");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return fail("INVALID_UTF8");
  }
  if (text.startsWith(BOM)) text = text.slice(1);
  if (text.startsWith(BOM)) return fail("JSONC_SYNTAX");
  const inspected = inspectText(text);
  if (!inspected.ok) return inspected;
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, PARSE_OPTIONS);
  if (errors.length > 0 || root === undefined) return fail("JSONC_SYNTAX");
  return parseLayer(getNodeValue(root), scope);
}

const sha256 = (...parts: ReadonlyArray<string | Uint8Array>): string => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest("hex");
};

/** Length-prefixed per-layer digest: absent and present(empty) differ; no concatenation ambiguity. */
export function layerRevision(scope: "global" | "project", r: Exclude<ReadResult, { kind: "unavailable" }>): string {
  const head = `justice-s4-config-layer-v1\n${scope}\n`;
  switch (r.kind) {
    case "present":
      return sha256(head, `present:${r.bytes.byteLength}:`, r.bytes);
    case "absent":
      return sha256(head, "absent");
    default:
      throw new TypeError("Cannot compute a revision for an unavailable config layer");
  }
}

/** Root status of the two reads a result is based on (pair rule: spec §6.1). */
export const rootStatusOf = (global: ReadResult, project: ReadResult): ProjectRootStatus =>
  combineRootTags(global.root, project.root);

/**
 * Load both layers. Unreadable is never treated as absent. Both absent defers to the legacy path.
 * Any new-format file combined with a specified legacy `options.s4` is a mixed format.
 * `root` is derived only from the same reads; a throwing read yields UNKNOWN.
 */
export async function loadConfigWithRoot(
  port: ConfigReadPort,
  legacySpecified: boolean,
): Promise<Readonly<{ result: ConfigResult<LoadedConfig>; root: ProjectRootStatus }>> {
  let globalRead: ReadResult;
  let projectRead: ReadResult;
  try {
    globalRead = await port.read("global");
    projectRead = await port.read("project");
  } catch {
    return Object.freeze({ result: fail("READ_UNAVAILABLE"), root: "UNKNOWN" as const });
  }
  return Object.freeze({
    result: decodeReads(globalRead, projectRead, legacySpecified),
    root: rootStatusOf(globalRead, projectRead),
  });
}

export async function loadConfig(port: ConfigReadPort, legacySpecified: boolean): Promise<ConfigResult<LoadedConfig>> {
  return (await loadConfigWithRoot(port, legacySpecified)).result;
}

function decodeReads(globalRead: ReadResult, projectRead: ReadResult, legacySpecified: boolean): ConfigResult<LoadedConfig> {
  if (globalRead.kind === "unavailable") return fail(globalRead.reason);
  if (projectRead.kind === "unavailable") return fail(projectRead.reason);
  if (globalRead.kind === "absent" && projectRead.kind === "absent") {
    return Object.freeze({ ok: true as const, value: Object.freeze({ kind: "legacy" as const }) });
  }
  if (legacySpecified) return fail("MIXED_FORMAT");

  let global: RawLayer | undefined;
  let project: RawLayer | undefined;
  if (globalRead.kind === "present") {
    const r = decodeLayer(globalRead.bytes, "global");
    if (!r.ok) return r;
    global = r.value;
  }
  if (projectRead.kind === "present") {
    const r = decodeLayer(projectRead.bytes, "project");
    if (!r.ok) return r;
    project = r.value;
  }
  const globalRevision = layerRevision("global", globalRead);
  const projectRevision = layerRevision("project", projectRead);
  const revision = twoLayerRevision(globalRevision, projectRevision);
  const value: LoadedConfig = Object.freeze({
    kind: "modern" as const,
    ...(global === undefined ? {} : { global }),
    ...(project === undefined ? {} : { project }),
    revision,
    globalRevision,
    projectRevision,
  });
  return Object.freeze({ ok: true as const, value });
}

export type FileRevision =
  | Readonly<{ state: "PRESENT"; revision: string }>
  | Readonly<{ state: "ABSENT" }>
  | Readonly<{ state: "UNKNOWN" }>;

export const twoLayerRevision = (globalRevision: string, projectRevision: string): string =>
  sha256("justice-s4-config-v1\n", `${globalRevision.length}:${globalRevision}`, `${projectRevision.length}:${projectRevision}`);

/**
 * Read-only observation of the current two-layer revision (same digest as {@link loadConfig}),
 * computed from raw bytes whether or not the content is valid. Unreadable is UNKNOWN, never absent.
 * `root` is derived only from the same reads; a throwing read yields UNKNOWN.
 */
export async function readConfigRevisionWithRoot(
  port: ConfigReadPort,
): Promise<Readonly<{ revision: FileRevision; root: ProjectRootStatus }>> {
  try {
    const globalRead = await port.read("global");
    const projectRead = await port.read("project");
    const root = rootStatusOf(globalRead, projectRead);
    if (globalRead.kind === "unavailable" || projectRead.kind === "unavailable") {
      return Object.freeze({ revision: Object.freeze({ state: "UNKNOWN" as const }), root });
    }
    if (globalRead.kind === "absent" && projectRead.kind === "absent") {
      return Object.freeze({ revision: Object.freeze({ state: "ABSENT" as const }), root });
    }
    const revision = twoLayerRevision(layerRevision("global", globalRead), layerRevision("project", projectRead));
    return Object.freeze({ revision: Object.freeze({ state: "PRESENT" as const, revision }), root });
  } catch {
    return Object.freeze({ revision: Object.freeze({ state: "UNKNOWN" as const }), root: "UNKNOWN" as const });
  }
}

export async function readConfigRevision(port: ConfigReadPort): Promise<FileRevision> {
  return (await readConfigRevisionWithRoot(port)).revision;
}
