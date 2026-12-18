// src/runtime/s4-model-config/service.ts
//
// Runtime activation of S4 model configuration (design §6.1, §8, §8.1).
// - Reads only the fixed Global/Project `justice.jsonc` paths through a verified-root port.
// - Converts internal ConfigReason values to the public ActivationFailure subset (never leaked).
// - Builds the per-ON immutable S4MultiInput with Core-owned ModelConfigMeta.
// Host details (paths, Location, Native list shapes) stay here; Pure Core receives only data.

import { lstat as nodeLstat, realpath as nodeRealpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, parse as parsePath, resolve, sep } from "node:path";
import type { ModelConfigMeta, S4MultiInput, S4NativeModel } from "../../core/s4-guidance";
import { compileConfig, type NativeCatalogModel, type NativeSnapshot } from "../../core/s4-model-config/compile";
import {
  ADMIN_MAX_BYTES,
  GITFILE_MAX_BYTES,
  parseGitPointer,
  type ProjectRootKind,
  type ProjectRootStatus,
  type VerifiedRootTag,
} from "../../core/s4-model-config/project-root";
import { resolveConfig, type ParseConcrete } from "../../core/s4-model-config/resolve-config";
import { CONFIG_LIMITS, type ConfigReason } from "../../core/s4-model-config/schema";
import { createS1aReadOnlySource, S1aReadError } from "../s1a-read-only-fs";
import type { ActivationFailure, ActivationResult, S4ConfigRevisionView } from "../s4-rpc";
import { loadConfigWithRoot, readConfigRevisionWithRoot, type ConfigReadPort, type ReadResult } from "./loader";

/** §8.1: CONFIG_WIDE_INVALID -> CONFIG_INVALID; root/location/read uncertainty -> CONTEXT_UNAVAILABLE. */
export function mapConfigReason(reason: ConfigReason): ActivationFailure {
  return reason === "ROOT_UNVERIFIED" || reason === "READ_UNAVAILABLE" ? "CONTEXT_UNAVAILABLE" : "CONFIG_INVALID";
}

/** Legacy `options.s4`: unspecified, specified but schema-invalid, or valid with its existing input builder. */
export type LegacySource =
  | Readonly<{ kind: "unspecified" }>
  | Readonly<{ kind: "invalid" }>
  | Readonly<{
      kind: "valid";
      /** Existing legacy builder: undefined = Native list location mismatch; throws = Native read failure. */
      build(): Promise<S4MultiInput | undefined>;
    }>;

export type ActivationDeps = Readonly<{
  /** Built from the verified project/directory identity; never takes an arbitrary path. */
  configPort: ConfigReadPort;
  legacy: LegacySource;
  /** Native agents/models for the new format; undefined = list Location mismatch; throws = read failure. */
  readNative(): Promise<NativeSnapshot | undefined>;
  parseConcrete: ParseConcrete;
}>;

const failedWith = (reason: ActivationFailure, projectRoot: ProjectRootStatus): ActivationResult =>
  Object.freeze({ ok: false as const, reason, projectRoot });

async function activateLegacy(legacy: LegacySource, projectRoot: ProjectRootStatus): Promise<ActivationResult> {
  if (legacy.kind !== "valid") return failedWith("CONFIG_INVALID", projectRoot);
  let input: S4MultiInput | undefined;
  try {
    input = await legacy.build();
  } catch {
    return failedWith("NATIVE_READ_FAILED", projectRoot);
  }
  // Legacy input is returned as-is (no configMeta): existing STATUS/Guidance stay byte-identical.
  return input === undefined ? failedWith("ACTIVATION_FAILED", projectRoot) : Object.freeze({ ok: true as const, value: input });
}

/**
 * Reads both layers on every ON (no registration-time caching), resolves and compiles the new format,
 * or defers to the legacy builder only when both files are verified absent.
 * The activation read's root status goes into `configMeta.projectRoot` and onto every failure after the
 * load; a thrown load has no verification outcome (UNKNOWN).
 */
export async function loadActivationInput(deps: ActivationDeps): Promise<ActivationResult> {
  let read: Awaited<ReturnType<typeof loadConfigWithRoot>>;
  try {
    read = await loadConfigWithRoot(deps.configPort, deps.legacy.kind !== "unspecified");
  } catch {
    return failedWith("CONTEXT_UNAVAILABLE", "UNKNOWN");
  }
  const { result: loaded, root: projectRoot } = read;
  const failed = (reason: ActivationFailure): ActivationResult => failedWith(reason, projectRoot);
  if (!loaded.ok) return failed(mapConfigReason(loaded.reason));
  if (loaded.value.kind === "legacy") return activateLegacy(deps.legacy, projectRoot);

  let effective: ReturnType<typeof resolveConfig>;
  try {
    effective = resolveConfig(loaded.value, deps.parseConcrete);
  } catch {
    return failed("ACTIVATION_FAILED");
  }
  if (!effective.ok) return failed(mapConfigReason(effective.reason));

  let native: NativeSnapshot | undefined;
  try {
    native = await deps.readNative();
  } catch {
    return failed("NATIVE_READ_FAILED");
  }
  if (native === undefined) return failed("ACTIVATION_FAILED");

  let compiled: ReturnType<typeof compileConfig>;
  try {
    compiled = compileConfig(effective.value, native);
  } catch {
    return failed("ACTIVATION_FAILED");
  }
  if (!compiled.ok) return failed(mapConfigReason(compiled.reason));
  const configMeta: ModelConfigMeta = Object.freeze({
    profile: effective.value.profile,
    revision: effective.value.revision,
    source: effective.value.source,
    projectRoot,
  });
  return Object.freeze({ ok: true as const, value: Object.freeze({ ...compiled.value, configMeta }) });
}

/**
 * Read-only observation of the current two-layer revision for STATUS; never applied to a snapshot.
 * `projectRoot` is the root status of this same read.
 */
export async function readCurrentRevision(port: ConfigReadPort): Promise<S4ConfigRevisionView> {
  const { revision, root } = await readConfigRevisionWithRoot(port);
  return Object.freeze({ ...revision, projectRoot: root });
}

// ---------------------------------------------------------------------------------------------
// Native lists (public Agent.Info / Model.Info shapes, read structurally)
// ---------------------------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function listOf(value: unknown, directory: string): readonly unknown[] | undefined {
  if (!isRecord(value) || !isRecord(value.location) || !Array.isArray(value.data)) throw new TypeError("malformed Native list");
  return value.location.directory === directory ? value.data : undefined;
}

/**
 * Native snapshot for the new format. Undefined when either list is for another Location.
 * Catalog entries keep `enabled` and the public `type` (absent = chat; Core excludes explicit non-chat).
 */
export function nativeSnapshotFromLists(agents: unknown, models: unknown, directory: string): NativeSnapshot | undefined {
  const agentData = listOf(agents, directory);
  const modelData = listOf(models, directory);
  if (agentData === undefined || modelData === undefined) return undefined;
  const nativeAgents = new Set<string>();
  const nativeModels = new Map<string, S4NativeModel>();
  for (const agent of agentData) {
    if (!isRecord(agent) || !str(agent.id)) continue;
    if (agent.mode === "subagent" || agent.mode === "all") nativeAgents.add(agent.id);
    const model = agent.model;
    if (isRecord(model) && str(model.providerID) && str(model.id)) {
      nativeModels.set(agent.id, Object.freeze({
        provider: model.providerID, model: model.id,
        ...(str(model.variant) ? { variant: model.variant } : {}),
      }));
    }
  }
  const catalog: NativeCatalogModel[] = [];
  for (const model of modelData) {
    if (!isRecord(model) || !str(model.providerID) || !str(model.id)) continue;
    const common = { enabled: model.enabled === true, ...(typeof model.type === "string" ? { type: model.type } : {}) };
    catalog.push(Object.freeze({ provider: model.providerID, model: model.id, ...common }));
    const variants = Array.isArray(model.variants) ? (model.variants as unknown[]) : [];
    for (const variant of variants) {
      if (isRecord(variant) && str(variant.id)) catalog.push(Object.freeze({ provider: model.providerID, model: model.id, variant: variant.id, ...common }));
    }
  }
  return Object.freeze({ nativeAgents, catalog: Object.freeze(catalog), nativeModels });
}

// ---------------------------------------------------------------------------------------------
// Location / root rules and the fixed-path read port
// ---------------------------------------------------------------------------------------------

export type ConfigStat = Readonly<{ isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number }>;
/** Injected filesystem boundary (real implementation: node:fs + the existing S1-a bounded reader). */
export type ConfigFsOps = Readonly<{
  realpath(path: string): Promise<string>;
  lstat(path: string): Promise<ConfigStat>;
  /** Bounded, no-follow read of `relative` under an already canonical `root`. */
  readFile(root: string, relative: string, maxBytes: number): Promise<Uint8Array>;
}>;

const s1a = createS1aReadOnlySource();
const NODE_OPS: ConfigFsOps = Object.freeze({
  realpath: (path: string) => nodeRealpath(path),
  lstat: (path: string) => nodeLstat(path),
  readFile: (root: string, relative: string, maxBytes: number) => s1a.readArtifact(root, relative, maxBytes),
});

export type ConfigEnv = Readonly<{ home?: string | undefined; xdgConfigHome?: string | undefined }>;

const normalizedAbsolute = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && !value.includes("\0") && isAbsolute(value) && resolve(value) === value;

/**
 * Global configuration directory by the fixed upstream rule (`@opencode/util` 2.3.2 global-roots:
 * `XDG_CONFIG_HOME || ~/.config`, then `opencode`). A non-absolute or unknown base is undefined.
 */
export function globalConfigDirectory(env: ConfigEnv): string | undefined {
  const xdg = env.xdgConfigHome;
  const home = env.home;
  const base = xdg !== undefined && xdg !== "" ? xdg : home !== undefined && home !== "" ? join(home, ".config") : undefined;
  if (base === undefined || base.includes("\0") || !isAbsolute(base)) return undefined;
  return join(base, "opencode");
}

/** `root` is in-process only (never displayed or persisted); `kind` is the path that verified it. */
export type RootVerification = Readonly<{ ok: true; root: string; kind: ProjectRootKind }> | Readonly<{ ok: false }>;
const UNVERIFIED: RootVerification = Object.freeze({ ok: false as const });

const isFilesystemRoot = (path: string): boolean => path === parsePath(path).root;

/**
 * Linked worktree path (spec §5.3), with P = realpath(project.directory), C = realpath(project.canonical),
 * S = realpath(location.directory). Follows only the Git pointers, never guesses from names:
 * 1. S is P or inside it; 2. G = C/.git is a real directory (a bare-style C fails here);
 * 3. P/.git is a regular gitfile within GITFILE_MAX_BYTES whose `gitdir:` pointer resolves (P-relative) to A;
 * 4. A is a real directory directly under G/worktrees; 5. A/commondir resolves (A-relative) to G;
 * 6. A/gitdir resolved against A (no realpath) equals P/.git as a string; 7. P is neither G nor inside G.
 * This checks the structural consistency of Git metadata that point at each other, not authenticity:
 * anyone able to write files as the same user can build a consistent set, and TOCTOU remains.
 * Any exception, limit, grammar or comparison failure is false.
 */
async function verifyLinkedWorktree(P: string, C: string, S: string, ops: ConfigFsOps): Promise<boolean> {
  try {
    if (S !== P && !S.startsWith(P + sep)) return false;

    const G = join(C, ".git");
    const common = await ops.lstat(G);
    if (common.isSymbolicLink() || !common.isDirectory()) return false;
    if ((await ops.realpath(G)) !== G) return false;

    const gitfile = await ops.lstat(join(P, ".git"));
    if (gitfile.isSymbolicLink() || !gitfile.isFile() || gitfile.size > GITFILE_MAX_BYTES) return false;
    const pointer = parseGitPointer(await ops.readFile(P, ".git", GITFILE_MAX_BYTES), "gitfile");
    if (pointer === undefined) return false;
    const A = await ops.realpath(resolve(P, pointer));

    const admin = await ops.lstat(A);
    if (admin.isSymbolicLink() || !admin.isDirectory()) return false;
    if (dirname(A) !== join(G, "worktrees") || basename(A) === "") return false;

    const commondir = parseGitPointer(await ops.readFile(A, "commondir", ADMIN_MAX_BYTES), "line");
    if (commondir === undefined || (await ops.realpath(resolve(A, commondir))) !== G) return false;

    // Back-link: string comparison without realpath, so re-pointing a symlink cannot forge a match.
    const backLink = parseGitPointer(await ops.readFile(A, "gitdir", ADMIN_MAX_BYTES), "line");
    if (backLink === undefined || resolve(A, backLink) !== join(P, ".git")) return false;

    return P !== G && !P.startsWith(G + sep);
  } catch {
    return false;
  }
}

/**
 * The published Location.Info `project.directory`/`project.canonical` alone do not prove a safe root.
 * Common preconditions: no workspace; a non-global project id; both published roots and the session
 * directory are normalized absolute paths; their realpaths resolve and are not the filesystem root.
 * - Same canonical realpath (main worktree, kind MAIN): the root holds a real `.git` directory and the
 *   session directory's realpath is the root or inside it. Decisions and order are unchanged.
 * - Different realpaths (kind LINKED_WORKTREE): the seven checks of `verifyLinkedWorktree`.
 * Both paths verify structural consistency of the Git metadata, not authenticity; this is neither
 * authorization nor proof of the agent's working directory. Anything else is ROOT_UNVERIFIED (never absent).
 */
export async function verifyProjectRoot(location: unknown, ops: ConfigFsOps = NODE_OPS): Promise<RootVerification> {
  if (!isRecord(location) || location.workspaceID !== undefined || !isRecord(location.project)) return UNVERIFIED;
  const { id, directory, canonical } = location.project;
  if (!str(id) || id === "global") return UNVERIFIED;
  if (!normalizedAbsolute(directory) || !normalizedAbsolute(canonical) || !normalizedAbsolute(location.directory)) return UNVERIFIED;
  try {
    const [root, canonicalRoot, session] = await Promise.all([ops.realpath(directory), ops.realpath(canonical), ops.realpath(location.directory)]);
    if (root === canonicalRoot) {
      if (isFilesystemRoot(root)) return UNVERIFIED;
      if (session !== root && !session.startsWith(root + sep)) return UNVERIFIED;
      const git = await ops.lstat(join(root, ".git"));
      if (git.isSymbolicLink() || !git.isDirectory()) return UNVERIFIED;
      return Object.freeze({ ok: true as const, root, kind: "MAIN" as const });
    }
    if (isFilesystemRoot(root) || isFilesystemRoot(canonicalRoot)) return UNVERIFIED;
    if (!(await verifyLinkedWorktree(root, canonicalRoot, session, ops))) return UNVERIFIED;
    return Object.freeze({ ok: true as const, root, kind: "LINKED_WORKTREE" as const });
  } catch {
    return UNVERIFIED;
  }
}

const ABSENT: ReadResult = Object.freeze({ kind: "absent" as const });
const unavailable = (reason: ConfigReason): ReadResult => Object.freeze({ kind: "unavailable" as const, reason });
const isEnoent = (error: unknown): boolean => isRecord(error) && error.code === "ENOENT";

/**
 * Walks fixed relative components under a canonical root with lstat: ENOENT below a verified directory
 * is absent; symlinks, non-directories, non-regular files and other errors are unavailable. The size
 * limit is checked from metadata before any byte is read, then the bounded no-follow reader re-checks.
 */
async function readUnder(root: string, components: readonly string[], ops: ConfigFsOps): Promise<ReadResult> {
  let at = root;
  for (const [i, component] of components.entries()) {
    at = join(at, component);
    let stat: ConfigStat;
    try {
      stat = await ops.lstat(at);
    } catch (error) {
      return isEnoent(error) ? ABSENT : unavailable("READ_UNAVAILABLE");
    }
    if (stat.isSymbolicLink()) return unavailable("READ_UNAVAILABLE");
    if (i < components.length - 1) {
      if (!stat.isDirectory()) return unavailable("READ_UNAVAILABLE");
      continue;
    }
    if (!stat.isFile()) return unavailable("READ_UNAVAILABLE");
    if (stat.size > CONFIG_LIMITS.maxFileBytes) return unavailable("LIMIT_EXCEEDED");
  }
  try {
    const bytes = await ops.readFile(root, components.join("/"), CONFIG_LIMITS.maxFileBytes);
    return Object.freeze({ kind: "present" as const, bytes });
  } catch (error) {
    return error instanceof S1aReadError && error.kind === "over_limit" ? unavailable("LIMIT_EXCEEDED") : unavailable("READ_UNAVAILABLE");
  }
}

/** The configuration base directory is trusted as a root (it may be a symlink); nothing below it may be. */
async function readGlobal(directory: string, ops: ConfigFsOps): Promise<ReadResult> {
  let root: string;
  try {
    root = await ops.realpath(directory);
  } catch (error) {
    if (!isEnoent(error)) return unavailable("READ_UNAVAILABLE");
    // realpath ENOENT also happens for a dangling symlink: absent only when the entry itself is
    // verified missing (lstat ENOENT) and its parent is a verified directory.
    try {
      try {
        await ops.lstat(directory);
        return unavailable("READ_UNAVAILABLE");
      } catch (entryError) {
        if (!isEnoent(entryError)) return unavailable("READ_UNAVAILABLE");
      }
      const parent = await ops.lstat(await ops.realpath(dirname(directory)));
      return parent.isDirectory() ? ABSENT : unavailable("READ_UNAVAILABLE");
    } catch {
      return unavailable("READ_UNAVAILABLE");
    }
  }
  const stat = await ops.lstat(root);
  if (!stat.isDirectory()) return unavailable("READ_UNAVAILABLE");
  return readUnder(root, ["justice.jsonc"], ops);
}

export type NodeConfigPortInput = Readonly<{ location: unknown; env: ConfigEnv; ops?: ConfigFsOps }>;

const withRoot = (result: ReadResult, root: VerifiedRootTag): ReadResult => Object.freeze({ ...result, root });

/**
 * Fixed-path read port: Global `<XDG config>/opencode/justice.jsonc`, Project `<verified root>/.opencode/justice.jsonc`.
 * The project root is verified on every read (files and roots can change between ONs); a scope whose
 * verification fails stops with ROOT_UNVERIFIED before that scope's configuration file is read.
 * Each result carries `root`, the outcome of this read's own verification (spec §6.1), independent of
 * `reason`: UNVERIFIED on failure, otherwise the verified kind (also for the undeterminable Global
 * directory, which keeps ROOT_UNVERIFIED). An exception before any verification outcome has no tag.
 */
export function createNodeConfigReadPort(input: NodeConfigPortInput): ConfigReadPort {
  const ops = input.ops ?? NODE_OPS;
  const globalDirectory = globalConfigDirectory(input.env);
  return Object.freeze({
    async read(scope: "global" | "project"): Promise<ReadResult> {
      let tag: VerifiedRootTag | undefined;
      try {
        const verified = await verifyProjectRoot(input.location, ops);
        if (!verified.ok) return withRoot(unavailable("ROOT_UNVERIFIED"), "UNVERIFIED");
        tag = verified.kind;
        if (scope === "project") return withRoot(await readUnder(verified.root, [".opencode", "justice.jsonc"], ops), tag);
        if (globalDirectory === undefined) return withRoot(unavailable("ROOT_UNVERIFIED"), tag);
        return withRoot(await readGlobal(globalDirectory, ops), tag);
      } catch {
        const failure = unavailable("READ_UNAVAILABLE");
        return tag === undefined ? failure : withRoot(failure, tag);
      }
    },
  });
}
