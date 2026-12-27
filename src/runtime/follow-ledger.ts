// Owner intents that may follow a Session to another Worktree (design §7). One bounded ledger per
// server process on `globalThis`, separate from the diagnostic journal. It holds intents, revisions,
// HMAC digests and a time: never an epoch, baseline, snapshot, model, configuration, raw id or path.
// It is not an authorization boundary: other plugins of the same process could forge it (design §7.5).

import { createHmac, randomBytes } from "node:crypto";

export const FOLLOW_LEDGER_SYMBOL: symbol = Symbol.for("@yohi/justice/follow-session-move/1");
export const FOLLOW_LIMITS: Readonly<{ sessions: 128; idleMs: 86_400_000 }> = Object.freeze({
  sessions: 128,
  idleMs: 86_400_000,
});

export type FollowFeature = "daily" | "s4" | "routing";
export type FollowIntent = "ON" | "OFF" | "NONE";
/** Raw values are hashed inside the ledger and never kept. */
export type FollowSite = Readonly<{ projectID: string; worktree: string; repository: string }>;
export type FollowGrant = Readonly<{ intent: FollowIntent; rev: number }>;
export type FollowArrival =
  | Readonly<{ kind: "ARRIVED"; grants: Readonly<Record<FollowFeature, FollowGrant>> }>
  | Readonly<{ kind: "OTHER_REPOSITORY" }> // the entry was removed
  | Readonly<{ kind: "NONE" }>; // no entry, expired, or already here

export type FollowLedger = Readonly<{
  rev: 1;
  /** Highest revision given so far. */
  mark(): number;
  /** Attributed ON accepted: writes NONE and returns its revision. Creates the entry; never moves its worktree. */
  begin(sessionID: string, site: FollowSite, feature: FollowFeature): number;
  /** That ON is established: NONE at exactly `rev` becomes ON at the same `rev`; anything else is left alone. */
  establish(sessionID: string, projectID: string, feature: FollowFeature, rev: number): void;
  /** Attributed OFF in an enabled instance. Creates the entry when needed; returns the revision. */
  off(sessionID: string, site: FollowSite, feature: FollowFeature): number;
  /** Existing entry only. "OFF": attributed OFF of an instance that cannot issue. "NONE": unattributed OFF; ON and NONE become
   *  NONE at a new revision, so a pending `establish` fails; OFF is left alone. */
  revoke(sessionID: string, projectID: string, feature: FollowFeature, to: "OFF" | "NONE"): void;
  /** Revision of the feature's OFF when it is the current intent and newer than `mark`. */
  offAfter(sessionID: string, projectID: string, feature: FollowFeature, mark: number): number | undefined;
  /** True when a live entry was last seen in another worktree. Refreshes the entry otherwise. */
  arriving(sessionID: string, site: FollowSite): boolean;
  /** Atomic: compares and advances the worktree, so one move yields one ARRIVED. */
  arrive(sessionID: string, site: FollowSite): FollowArrival;
  /** Intent is ON with exactly `rev`, and the last seen worktree is this one. */
  holds(sessionID: string, site: FollowSite, feature: FollowFeature, rev: number): boolean;
}>;

const METHODS = [
  "mark",
  "begin",
  "establish",
  "off",
  "revoke",
  "offAfter",
  "arriving",
  "arrive",
  "holds",
] as const;

type Entry = {
  readonly repository: string;
  place: string;
  touched: number;
  readonly grants: Map<FollowFeature, FollowGrant>;
};

const NO_GRANT: FollowGrant = Object.freeze({ intent: "NONE", rev: 0 });
const grant = (intent: FollowIntent, rev: number): FollowGrant => Object.freeze({ intent, rev });

export function createFollowLedger(now: () => number = Date.now): FollowLedger {
  const key = randomBytes(32);
  const entries = new Map<string, Entry>(); // insertion order = least recently used first
  let counter = 0;

  const digest = (value: string): string => createHmac("sha256", key).update(value).digest("hex");
  const keyOf = (sessionID: string, projectID: string): string =>
    digest(`session\0${projectID}\0${sessionID}`);
  const placeOf = (site: FollowSite): string => digest(`worktree\0${site.worktree}`);
  const repositoryOf = (site: FollowSite): string => digest(`repository\0${site.repository}`);

  /** Undefined for a missing or expired entry; a clock that went back also expires it. An entry seen
   *  as expired is removed, so a later clock change cannot bring its permission back. */
  const live = (id: string): Entry | undefined => {
    const entry = entries.get(id);
    if (entry === undefined) return undefined;
    const idle = now() - entry.touched;
    if (idle >= 0 && idle <= FOLLOW_LIMITS.idleMs) return entry;
    entries.delete(id);
    return undefined;
  };
  const touch = (id: string, entry: Entry): void => {
    entry.touched = now();
    entries.delete(id);
    entries.set(id, entry);
    for (const oldest of entries.keys()) {
      if (entries.size <= FOLLOW_LIMITS.sessions) break;
      entries.delete(oldest);
    }
  };
  const create = (site: FollowSite): Entry => ({
    repository: repositoryOf(site),
    place: placeOf(site),
    touched: now(),
    grants: new Map(),
  });
  const next = (): number => {
    counter += 1;
    return counter;
  };
  const grantOf = (entry: Entry, feature: FollowFeature): FollowGrant =>
    entry.grants.get(feature) ?? NO_GRANT;

  return Object.freeze({
    rev: 1 as const,
    mark: (): number => counter,
    begin(sessionID: string, site: FollowSite, feature: FollowFeature): number {
      const id = keyOf(sessionID, site.projectID);
      const found = live(id);
      const entry =
        found !== undefined && found.repository === repositoryOf(site) ? found : create(site);
      const rev = next();
      entry.grants.set(feature, grant("NONE", rev));
      touch(id, entry);
      return rev;
    },
    establish(sessionID: string, projectID: string, feature: FollowFeature, rev: number): void {
      const id = keyOf(sessionID, projectID);
      const entry = live(id);
      if (entry === undefined) return;
      const current = grantOf(entry, feature);
      if (current.intent !== "NONE" || current.rev !== rev) return;
      entry.grants.set(feature, grant("ON", rev));
      touch(id, entry);
    },
    off(sessionID: string, site: FollowSite, feature: FollowFeature): number {
      const id = keyOf(sessionID, site.projectID);
      const entry = live(id) ?? create(site);
      const rev = next();
      entry.grants.set(feature, grant("OFF", rev));
      touch(id, entry);
      return rev;
    },
    revoke(sessionID: string, projectID: string, feature: FollowFeature, to: "OFF" | "NONE"): void {
      const id = keyOf(sessionID, projectID);
      const entry = live(id);
      if (entry === undefined) return;
      if (to === "OFF" || grantOf(entry, feature).intent !== "OFF")
        entry.grants.set(feature, grant(to, next()));
      touch(id, entry);
    },
    offAfter(
      sessionID: string,
      projectID: string,
      feature: FollowFeature,
      mark: number,
    ): number | undefined {
      const entry = live(keyOf(sessionID, projectID));
      if (entry === undefined) return undefined;
      const { intent, rev } = grantOf(entry, feature);
      return intent === "OFF" && rev > mark ? rev : undefined;
    },
    arriving(sessionID: string, site: FollowSite): boolean {
      const id = keyOf(sessionID, site.projectID);
      const entry = live(id);
      if (entry === undefined) return false;
      if (entry.place !== placeOf(site)) return true;
      touch(id, entry);
      return false;
    },
    arrive(sessionID: string, site: FollowSite): FollowArrival {
      const id = keyOf(sessionID, site.projectID);
      const entry = live(id);
      const place = placeOf(site);
      if (entry === undefined || entry.place === place) return Object.freeze({ kind: "NONE" });
      if (entry.repository !== repositoryOf(site)) {
        entries.delete(id);
        return Object.freeze({ kind: "OTHER_REPOSITORY" });
      }
      entry.place = place;
      touch(id, entry);
      return Object.freeze({
        kind: "ARRIVED",
        grants: Object.freeze({
          daily: grantOf(entry, "daily"),
          s4: grantOf(entry, "s4"),
          routing: grantOf(entry, "routing"),
        }),
      });
    },
    holds(sessionID: string, site: FollowSite, feature: FollowFeature, rev: number): boolean {
      const entry = live(keyOf(sessionID, site.projectID));
      if (entry === undefined || entry.place !== placeOf(site)) return false;
      const current = grantOf(entry, feature);
      return current.intent === "ON" && current.rev === rev;
    },
  });
}

const isLedger = (value: unknown): value is FollowLedger => {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Readonly<Record<string, unknown>>;
  return candidate.rev === 1 && METHODS.every((name) => typeof candidate[name] === "function");
};

const occupant = (host: object): unknown =>
  (host as { [key: symbol]: unknown })[FOLLOW_LEDGER_SYMBOL];

/** Undefined when the property is occupied by something else or cannot be defined; there is no private fallback. */
export function acquireFollowLedger(host: object = globalThis): FollowLedger | undefined {
  try {
    const existing = occupant(host);
    if (existing !== undefined) return isLedger(existing) ? existing : undefined;
    const ledger = createFollowLedger();
    Object.defineProperty(host, FOLLOW_LEDGER_SYMBOL, {
      value: ledger,
      enumerable: false,
      writable: false,
      configurable: false,
    });
    return ledger;
  } catch {
    return undefined;
  }
}

/** The ledger another instance created, or undefined. Never defines the property. */
export function findFollowLedger(host: object = globalThis): FollowLedger | undefined {
  try {
    const existing = occupant(host);
    return isLedger(existing) ? existing : undefined;
  } catch {
    return undefined;
  }
}
