// Diagnostic-only record of what THIS plugin instance did with a Session's S4 opt-in.
// Never read by product decisions; process-local and bounded.

const DEFAULT_CAP = 256;

export type ActivationRecordKind = "ON_REQUESTED" | "ON" | "ON_FAILED" | "OFF_EXPLICIT" | "OFF_BY_OWNER_ELSEWHERE";

export type ActivationRecords = Readonly<{
  set(sessionID: string, kind: ActivationRecordKind): void;
  get(sessionID: string): ActivationRecordKind | undefined;
  clear(): void;
}>;

export function createActivationRecords(cap: number = DEFAULT_CAP): ActivationRecords {
  const records = new Map<string, ActivationRecordKind>();
  return Object.freeze({
    set(sessionID: string, kind: ActivationRecordKind): void {
      records.delete(sessionID);
      records.set(sessionID, kind);
      for (const oldest of records.keys()) {
        if (records.size <= cap) break;
        records.delete(oldest);
      }
    },
    get: (sessionID: string): ActivationRecordKind | undefined => records.get(sessionID),
    clear: (): void => records.clear(),
  });
}

export type ActivationSubject = "ADVISORY" | "ROUTING";

export type ActivationRecordCode =
  | "ON"
  | "OFF_EXPLICIT_IN_THIS_INSTANCE"
  | "OFF_BY_OWNER_ELSEWHERE"
  | "ON_FAILED_IN_THIS_INSTANCE"
  | "ON_PENDING"
  | "NO_RECORD_IN_THIS_INSTANCE"
  | "HISTORY_UNAVAILABLE";

const NEXT: Readonly<Record<ActivationSubject, string>> = {
  ADVISORY:
    "next=Run /justice-s4-on in this session at this location. It does not restore an earlier activation.",
  ROUTING:
    "next=Run /justice-s4-routing-on in this session at this location; it also needs /justice-s4-on here. Nothing earlier is restored.",
};
const NOTE_NO_RECORD =
  "note=This plugin instance has no record for this session. Another instance or location cannot be seen here; this is not evidence that it was ever ON or OFF.";
const NOTE_HISTORY_UNAVAILABLE =
  "note=This plugin instance handled this session, but the record is no longer available. Whether it was turned off is UNKNOWN.";

/** The `record=` code of a STATUS response. `handled` comes from state that is never evicted. */
export function activationRecordCode(
  on: boolean,
  kind: ActivationRecordKind | undefined,
  handled: boolean,
): ActivationRecordCode {
  if (on) return "ON";
  if (kind === "OFF_EXPLICIT") return "OFF_EXPLICIT_IN_THIS_INSTANCE";
  if (kind === "OFF_BY_OWNER_ELSEWHERE") return "OFF_BY_OWNER_ELSEWHERE";
  if (kind === "ON_FAILED") return "ON_FAILED_IN_THIS_INSTANCE";
  if (kind === "ON_REQUESTED") return "ON_PENDING";
  return kind === undefined && !handled ? "NO_RECORD_IN_THIS_INSTANCE" : "HISTORY_UNAVAILABLE";
}

/** Fixed lines appended to a STATUS response. `handled` comes from state that is never evicted. */
export function formatActivationRecord(
  input: Readonly<{
    subject: ActivationSubject;
    on: boolean;
    kind: ActivationRecordKind | undefined;
    handled: boolean;
    scope: string;
  }>,
): readonly string[] {
  const { subject, on, kind, handled, scope } = input;
  const code = activationRecordCode(on, kind, handled);
  if (code === "ON" || code === "ON_PENDING") return [`record=${code}`, scope];
  if (code === "OFF_EXPLICIT_IN_THIS_INSTANCE" || code === "OFF_BY_OWNER_ELSEWHERE" || code === "ON_FAILED_IN_THIS_INSTANCE")
    return [`record=${code}`, scope, NEXT[subject]];
  return [
    `record=${code} priorState=UNKNOWN`,
    scope,
    code === "NO_RECORD_IN_THIS_INSTANCE" ? NOTE_NO_RECORD : NOTE_HISTORY_UNAVAILABLE,
    NEXT[subject],
  ];
}
