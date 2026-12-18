export type ProjectRootKind = "MAIN" | "LINKED_WORKTREE";
export type VerifiedRootTag = ProjectRootKind | "UNVERIFIED";
export type ProjectRootStatus = VerifiedRootTag | "UNKNOWN";

export const PROJECT_ROOT_STATUSES: readonly ProjectRootStatus[] = Object.freeze([
  "MAIN",
  "LINKED_WORKTREE",
  "UNVERIFIED",
  "UNKNOWN",
] as const);

export const GITFILE_MAX_BYTES = 4096;
export const ADMIN_MAX_BYTES = 4096;

const GITFILE_PREFIX = "gitdir: ";

export function toProjectRootStatus(value: unknown): ProjectRootStatus {
  return PROJECT_ROOT_STATUSES.find((s) => s === value) ?? "UNKNOWN";
}

export function combineRootTags(
  a: VerifiedRootTag | undefined,
  b: VerifiedRootTag | undefined,
): ProjectRootStatus {
  if (a === "UNVERIFIED" || b === "UNVERIFIED") return "UNVERIFIED";
  if (a === undefined || b === undefined) return "UNKNOWN";
  return a === b ? a : "UNKNOWN";
}

export function parseGitPointer(bytes: Uint8Array, form: "gitfile" | "line"): string | undefined {
  const max = form === "gitfile" ? GITFILE_MAX_BYTES : ADMIN_MAX_BYTES;
  if (bytes.byteLength === 0 || bytes.byteLength > max) return undefined;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: form === "gitfile" }).decode(bytes);
  } catch {
    return undefined;
  }
  let body = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (form === "gitfile") {
    if (!body.startsWith(GITFILE_PREFIX)) return undefined;
    body = body.slice(GITFILE_PREFIX.length);
  }
  if (body.length === 0 || /[\n\r\0]/.test(body)) return undefined;
  return body;
}
