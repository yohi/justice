import type { PresetDefinition } from "./types";

export function markerLine(def: Pick<PresetDefinition, "id" | "revision">): string {
  return `[justice-model-preset id=${def.id} rev=${def.revision}]`;
}

export function formatPresetText(def: Pick<PresetDefinition, "id" | "revision" | "text">): string {
  return `${markerLine(def)}\n${def.text}`;
}

export type CandidateMarkerScan = Readonly<{ kind: "NONE" } | { kind: "SAME" } | { kind: "STALE" }>;
export type ResidualMarkerScan = Readonly<{ kind: "NONE" } | { kind: "PRESENT" }>;

const MARKER_RE = /^\[justice-model-preset id=([^ \]]+) rev=([^ \]]+)\]$/;

/** Returns the parsed marker of a part, or undefined. Never throws on untrusted input. */
function readMarker(part: unknown): Readonly<{ id: string; revision: string }> | undefined {
  if (typeof part !== "object" || part === null) return undefined;
  const p = part as { type?: unknown; text?: unknown };
  if (p.type !== "text" || typeof p.text !== "string") return undefined;
  const newline = p.text.indexOf("\n");
  const firstLine = newline === -1 ? p.text : p.text.slice(0, newline);
  const m = MARKER_RE.exec(firstLine);
  const id = m?.[1];
  const revision = m?.[2];
  return id !== undefined && revision !== undefined ? { id, revision } : undefined;
}

/** With a candidate preset: distinguishes no marker, only identical markers, and any stale marker. */
export function scanForCandidate(
  system: ReadonlyArray<unknown>,
  candidate: Pick<PresetDefinition, "id" | "revision">,
): CandidateMarkerScan {
  let same = false;
  for (const part of system) {
    const marker = readMarker(part);
    if (!marker) continue;
    if (marker.id === candidate.id && marker.revision === candidate.revision) same = true;
    else return { kind: "STALE" };
  }
  return same ? { kind: "SAME" } : { kind: "NONE" };
}

/** Without a candidate (NO_MATCH / PRESET_DISABLED / AMBIGUOUS / IDENTITY_UNAVAILABLE): detects any residual Justice marker. */
export function scanResidual(system: ReadonlyArray<unknown>): ResidualMarkerScan {
  for (const part of system) {
    if (readMarker(part)) return { kind: "PRESENT" };
  }
  return { kind: "NONE" };
}

export function measure(text: string): Readonly<{ addedChars: number; addedBytes: number }> {
  return { addedChars: text.length, addedBytes: new TextEncoder().encode(text).length };
}
