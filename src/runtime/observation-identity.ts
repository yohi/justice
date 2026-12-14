import { createHmac, randomBytes as nodeRandomBytes } from "node:crypto";

const UNKNOWN = "UNKNOWN";
const MAX_SESSION_ID_LENGTH = 512;
const MAX_DIRECTORY_LENGTH = 4096;

export type ObservationIdentity = Readonly<{
  instanceToken(): string;
  displayToken(domain: "location" | "session", value: string): string;
  internalKey(sessionId: string): string | null;
  nowIso(): string;
}>;

export type InstanceIdentity = Readonly<{
  instance: string;
  startedAt: string;
  location: string;
}>;

type Deps = Readonly<{
  randomBytes?: (n: number) => Buffer;
  hmacKey?: Buffer | null;
  /** Lazily resolves a key shared across identities (module-scoped); takes precedence over generating one. */
  keyProvider?: () => Buffer | null;
  now?: () => number;
}>;

export const OBSERVATION_LINE_PATTERN =
  /^observation: instance=([0-9a-f]{16}|UNKNOWN) location=([0-9a-f]{16}|UNKNOWN) session=([0-9a-f]{16}|UNKNOWN) epoch=(\d+|NONE)$/;

function formatUtc(ms: number): string {
  const iso = new Date(ms).toISOString(); // throws RangeError on invalid time
  return `${iso.slice(0, 19)}Z`;
}

export function createObservationIdentity(deps: Deps = {}): ObservationIdentity {
  const random = deps.randomBytes ?? nodeRandomBytes;
  const now = deps.now ?? Date.now;
  let key: Buffer | null | undefined = deps.hmacKey;
  let instance: string | undefined;

  const getKey = (): Buffer | null => {
    if (key !== undefined) return key;
    if (deps.keyProvider !== undefined) {
      try {
        return deps.keyProvider();
      } catch {
        return null;
      }
    }
    try {
      const generated = random(32);
      key = generated.length === 32 ? generated : null;
    } catch {
      key = null;
    }
    return key;
  };

  const digest = (domain: string, value: string): string | null => {
    try {
      const k = getKey();
      if (k === null) return null;
      return createHmac("sha256", k).update(`${domain}\0${value}`).digest("hex");
    } catch {
      return null;
    }
  };

  return Object.freeze({
    instanceToken(): string {
      if (instance !== undefined) return instance;
      try {
        const token = random(8).toString("hex");
        if (!/^[0-9a-f]{16}$/.test(token)) return UNKNOWN;
        instance = token;
        return token;
      } catch {
        return UNKNOWN;
      }
    },
    displayToken(domain: "location" | "session", value: string): string {
      try {
        const limit = domain === "location" ? MAX_DIRECTORY_LENGTH : MAX_SESSION_ID_LENGTH;
        if (typeof value !== "string" || value.length > limit) return UNKNOWN;
        const full = digest(`justice-${domain}-v1`, value);
        return full === null ? UNKNOWN : full.slice(0, 16);
      } catch {
        return UNKNOWN;
      }
    },
    internalKey(sessionId: string): string | null {
      try {
        if (typeof sessionId !== "string" || sessionId.length > MAX_SESSION_ID_LENGTH) return null;
        return digest("justice-diag-key-v1", sessionId);
      } catch {
        return null;
      }
    },
    nowIso(): string {
      try {
        return formatUtc(now());
      } catch {
        return UNKNOWN;
      }
    },
  });
}

let moduleKey: Buffer | null | undefined;

// One HMAC key per module so tokens stay comparable across registrations; instance tokens are NOT shared.
function getModuleKey(): Buffer | null {
  if (moduleKey !== undefined) return moduleKey;
  try {
    const generated = nodeRandomBytes(32);
    moduleKey = generated.length === 32 ? generated : null;
  } catch {
    moduleKey = null;
  }
  return moduleKey;
}

/** Creates an identity sharing the module HMAC key but owning a fresh instance token (one per service registration). */
export function createRegistrationIdentity(): ObservationIdentity {
  return createObservationIdentity({ keyProvider: getModuleKey });
}

export const defaultObservationIdentity: ObservationIdentity = createRegistrationIdentity();

export function describeInstance(identity: ObservationIdentity, directory: string): InstanceIdentity {
  try {
    return {
      instance: identity.instanceToken(),
      startedAt: identity.nowIso(),
      location: identity.displayToken("location", directory),
    };
  } catch {
    return { instance: UNKNOWN, startedAt: UNKNOWN, location: UNKNOWN };
  }
}

export function formatObservationLine(
  identity: ObservationIdentity,
  inst: InstanceIdentity,
  sessionId: string,
  epoch: number | null,
): string {
  try {
    const session = identity.displayToken("session", sessionId);
    const epochText = epoch !== null && Number.isSafeInteger(epoch) && epoch >= 0 ? String(epoch) : "NONE";
    const line = `observation: instance=${inst.instance} location=${inst.location} session=${session} epoch=${epochText}`;
    return OBSERVATION_LINE_PATTERN.test(line) ? line : allUnknown();
  } catch {
    return allUnknown();
  }
}

function allUnknown(): string {
  return `observation: instance=${UNKNOWN} location=${UNKNOWN} session=${UNKNOWN} epoch=NONE`;
}
