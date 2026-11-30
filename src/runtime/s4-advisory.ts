import { formatS4Guidance, type S4Guidance } from "../core/s4-guidance";
import type { RequestInput } from "../core/s4-resolution";

/** Unwired service: activation is not authentication and produces no execution authority. */
export function createS4Advisory(): Readonly<{
  on(session: string, location: string, config: RequestInput): boolean;
  off(session: string): void;
  status(session: string, location: string): Readonly<{ state: "ON" | "OFF"; advisoryOnly: true }>;
  guidance(session: string, location: string): S4Guidance | undefined;
  dispose(): void;
}> {
  const sessions = new Map<string, { location: string; config: RequestInput }>();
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
        sessions.set(session, { location, config: copy });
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
      if (disposed || !entry || entry.location !== location) return undefined;
      return formatS4Guidance(entry.config);
    },
    dispose(): void { disposed = true; sessions.clear(); },
  });
}
