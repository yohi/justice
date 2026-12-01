import { formatS4Guidance, formatS4MultiGuidance, type S4Guidance, type S4MultiInput } from "../core/s4-guidance";
import type { RequestInput } from "../core/s4-resolution";

type Entry =
  | Readonly<{ kind: "single"; location: string; config: RequestInput }>
  | Readonly<{ kind: "multi"; location: string; input: S4MultiInput }>;

/** Unwired service: activation is not authentication and produces no execution authority. */
export function createS4Advisory(): Readonly<{
  on(session: string, location: string, config: RequestInput): boolean;
  onMulti(session: string, location: string, input: S4MultiInput): boolean;
  off(session: string): void;
  status(session: string, location: string): Readonly<{ state: "ON" | "OFF"; advisoryOnly: true }>;
  guidance(session: string, location: string): S4Guidance | undefined;
  /** Deterministic text for a multi-request activation; undefined when the session is off or single-request. */
  guidanceText(session: string, location: string): string | undefined;
  dispose(): void;
}> {
  const sessions = new Map<string, Entry>();
  let disposed = false;
  return Object.freeze({
    on(session: string, location: string, config: RequestInput): boolean {
      if (disposed || !session || !location) return false;
      try {
        const copy = structuredClone(config);
        const result = formatS4Guidance(copy);
        if (result.state === "UNAVAILABLE" && (result.reason === "INVALID" || result.reason === "CONFLICT" || result.reason === "UNKNOWN_REFERENCE")) {
          sessions.delete(session);
          return false;
        }
        sessions.set(session, { kind: "single", location, config: copy });
        return true;
      } catch {
        sessions.delete(session);
        return false;
      }
    },
    onMulti(session: string, location: string, input: S4MultiInput): boolean {
      if (disposed || !session || !location) return false;
      try {
        const copy = structuredClone(input);
        if (formatS4MultiGuidance(copy).state !== "OK") {
          sessions.delete(session);
          return false;
        }
        sessions.set(session, { kind: "multi", location, input: copy });
        return true;
      } catch {
        sessions.delete(session);
        return false;
      }
    },
    off(session: string): void { sessions.delete(session); },
    status(session: string, location: string): Readonly<{ state: "ON" | "OFF"; advisoryOnly: true }> {
      const entry = sessions.get(session);
      return Object.freeze({ state: !disposed && entry?.location === location ? "ON" : "OFF", advisoryOnly: true });
    },
    guidance(session: string, location: string): S4Guidance | undefined {
      const entry = sessions.get(session);
      if (disposed || !entry || entry.kind !== "single" || entry.location !== location) return undefined;
      return formatS4Guidance(entry.config);
    },
    guidanceText(session: string, location: string): string | undefined {
      const entry = sessions.get(session);
      if (disposed || !entry || entry.kind !== "multi" || entry.location !== location) return undefined;
      const result = formatS4MultiGuidance(entry.input);
      return result.state === "OK" ? result.text : undefined;
    },
    dispose(): void { disposed = true; sessions.clear(); },
  });
}
