const DEFAULT_MAX_SESSIONS = 128;
const MAX_SESSION_ID_LENGTH = 128;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]+$/u;

export interface S4SubagentRoutingSessions {
  isOn(sessionID: string): boolean;
  /** Identity of the current continuous opt-in; changes after OFF, undefined while OFF. */
  generation(sessionID: string): number | undefined;
  turnOn(sessionID: string): void;
  turnOff(sessionID: string): void;
  dispose(): void;
}

/**
 * Bounded, process-local opt-in state for parent Sessions. Capacity refusal is fail-closed:
 * existing opt-ins are never evicted to make room for another Session.
 */
export function createS4SubagentRoutingSessions(maxSessions = DEFAULT_MAX_SESSIONS): S4SubagentRoutingSessions {
  const capacity = Number.isSafeInteger(maxSessions) && maxSessions >= 0 ? maxSessions : DEFAULT_MAX_SESSIONS;
  const enabled = new Map<string, number>();
  let opened = 0;
  let disposed = false;
  const validSessionID = (sessionID: string): boolean =>
    typeof sessionID === "string" && sessionID.length > 0 && sessionID.length <= MAX_SESSION_ID_LENGTH && SESSION_ID_PATTERN.test(sessionID);

  return Object.freeze({
    isOn(sessionID: string): boolean {
      return !disposed && validSessionID(sessionID) && enabled.has(sessionID);
    },
    generation(sessionID: string): number | undefined {
      return disposed ? undefined : enabled.get(sessionID);
    },
    turnOn(sessionID: string): void {
      if (disposed || !validSessionID(sessionID) || enabled.has(sessionID) || enabled.size >= capacity) return;
      enabled.set(sessionID, ++opened);
    },
    turnOff(sessionID: string): void {
      if (!disposed && validSessionID(sessionID)) enabled.delete(sessionID);
    },
    dispose(): void {
      disposed = true;
      enabled.clear();
    },
  });
}
