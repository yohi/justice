import { describe, expect, it } from "vitest";
import { parseFollowSessionMoveOptions } from "../../../src/core/follow-session-move/options";

describe("parseFollowSessionMoveOptions", () => {
  it.each([
    [undefined, "DISABLED"],
    [{ enabled: false }, "DISABLED"],
    [{ enabled: true }, "ENABLED"],
    [{ enabled: "yes" }, "CONFIG_INVALID"],
    [{ enabled: true, extra: 1 }, "CONFIG_INVALID"],
    [null, "CONFIG_INVALID"],
  ])("%j -> %s", (raw, expected) => {
    expect(parseFollowSessionMoveOptions(raw)).toBe(expected);
  });

  it("never throws", () => {
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error("boom"); } });
    expect(parseFollowSessionMoveOptions(hostile)).toBe("CONFIG_INVALID");
  });
});
