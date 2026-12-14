import { describe, expect, it } from "vitest";
import {
  OBSERVATION_LINE_PATTERN,
  createObservationIdentity,
  createRegistrationIdentity,
  defaultObservationIdentity,
  describeInstance,
  formatObservationLine,
} from "../../src/runtime/observation-identity";

const keyA = Buffer.alloc(32, 1);
const keyB = Buffer.alloc(32, 2);

describe("observation-identity", () => {
  it("display token is 16 hex and domain-separated", () => {
    const a = createObservationIdentity({ hmacKey: keyA });
    const a2 = createObservationIdentity({ hmacKey: keyA });
    const b = createObservationIdentity({ hmacKey: keyB });
    const t = a.displayToken("session", "s");
    expect(t).toMatch(/^[0-9a-f]{16}$/);
    expect(a2.displayToken("session", "s")).toBe(t);
    expect(a.displayToken("location", "s")).not.toBe(t);
    expect(b.displayToken("session", "s")).not.toBe(t);
  });

  it("internal key is full 64 hex and not prefixed by display token", () => {
    const id = createObservationIdentity({ hmacKey: keyA });
    const key = id.internalKey("s");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key?.startsWith(id.displayToken("session", "s"))).toBe(false);
  });

  it("instance token is 16 hex and random", () => {
    const a = createObservationIdentity().instanceToken();
    const b = createObservationIdentity().instanceToken();
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(b).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });

  it("shared default key", () => {
    const x = describeInstance(defaultObservationIdentity, "/d").location;
    const y = describeInstance(defaultObservationIdentity, "/d").location;
    expect(x).toMatch(/^[0-9a-f]{16}$/);
    expect(x).toBe(y);
  });

  it("registration identities share the module key but not the instance token", () => {
    const a = createRegistrationIdentity();
    const b = createRegistrationIdentity();
    expect(a.instanceToken()).toMatch(/^[0-9a-f]{16}$/);
    expect(a.instanceToken()).toBe(a.instanceToken());
    expect(b.instanceToken()).not.toBe(a.instanceToken());
    expect(b.displayToken("session", "s")).toBe(a.displayToken("session", "s"));
    expect(b.displayToken("location", "/d")).toBe(defaultObservationIdentity.displayToken("location", "/d"));
    expect(b.internalKey("s")).toBe(a.internalKey("s"));
    expect(a.internalKey("s")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("length caps", () => {
    const id = createObservationIdentity({ hmacKey: keyA });
    const long = "x".repeat(513);
    expect(id.displayToken("session", long)).toBe("UNKNOWN");
    expect(id.internalKey(long)).toBeNull();
    expect(id.internalKey("x".repeat(512))).not.toBeNull();
    expect(describeInstance(id, "d".repeat(4097)).location).toBe("UNKNOWN");
    expect(describeInstance(id, "d".repeat(4096)).location).toMatch(/^[0-9a-f]{16}$/);
  });

  it("failure injection", () => {
    const boom = (): never => {
      throw new Error("boom");
    };
    expect(createObservationIdentity({ randomBytes: boom }).instanceToken()).toBe("UNKNOWN");
    const noKey = createObservationIdentity({ randomBytes: boom });
    expect(noKey.displayToken("session", "s")).toBe("UNKNOWN");
    expect(noKey.internalKey("s")).toBeNull();
    const nullKey = createObservationIdentity({ hmacKey: null });
    expect(nullKey.displayToken("location", "s")).toBe("UNKNOWN");
    expect(nullKey.internalKey("s")).toBeNull();
    expect(createObservationIdentity({ now: boom }).nowIso()).toBe("UNKNOWN");
    expect(describeInstance(createObservationIdentity({ now: boom, hmacKey: null }), "/d")).toEqual(
      expect.objectContaining({ startedAt: "UNKNOWN", location: "UNKNOWN" }),
    );
  });

  it("formatUtc", () => {
    const id = createObservationIdentity({ now: () => Date.UTC(2026, 11, 14, 3, 0, 0, 987) });
    expect(id.nowIso()).toBe("2026-12-14T03:00:00Z");
  });

  it("observation line", () => {
    const id = createObservationIdentity({ hmacKey: keyA });
    const line = formatObservationLine(id, describeInstance(id, "/home/user/secret"), "ses_sk-live-XYZ", null);
    expect(line).toMatch(OBSERVATION_LINE_PATTERN);
    expect(line.endsWith("epoch=NONE")).toBe(true);
    expect(line).not.toContain("secret");
    expect(line).not.toContain("sk-live");
    expect(formatObservationLine(id, describeInstance(id, "/d"), "s", 3)).toMatch(/epoch=3$/);
  });
});
