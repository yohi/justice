import { describe, expect, it } from "vitest";
import { DELEGATION_ROLES, parseDelegationOptions } from "../../../src/core/delegation-map/options";

describe("parseDelegationOptions", () => {
  it("exposes the role order", () => {
    expect(DELEGATION_ROLES).toEqual(["explorer", "implementer", "task-reviewer", "final-reviewer"]);
  });

  it("treats undefined and enabled:false as DISABLED", () => {
    expect(parseDelegationOptions(undefined)).toEqual({ state: "DISABLED" });
    expect(parseDelegationOptions({ enabled: false })).toEqual({ state: "DISABLED" });
  });

  it("enables with an empty roles map", () => {
    const r = parseDelegationOptions({ enabled: true });
    expect(r.state).toBe("ENABLED");
    if (r.state === "ENABLED") expect(r.roles.size).toBe(0);
  });

  it("normalizes roles to arrays", () => {
    const r = parseDelegationOptions({
      enabled: true,
      roles: { "task-reviewer": "reviewer", implementer: ["implementer", "mechanical"] },
    });
    expect(r.state).toBe("ENABLED");
    if (r.state === "ENABLED") {
      expect(r.roles.get("task-reviewer")).toEqual(["reviewer"]);
      expect(r.roles.get("implementer")).toEqual(["implementer", "mechanical"]);
    }
  });

  it.each([
    ["non-boolean enabled", { enabled: "yes" }],
    ["extra key", { enabled: true, foo: 1 }],
    ["unknown role", { enabled: true, roles: { planner: "x" } }],
    ["empty array", { enabled: true, roles: { explorer: [] } }],
    ["five candidates", { enabled: true, roles: { explorer: ["a", "b", "c", "d", "e"] } }],
    ["bad id", { enabled: true, roles: { explorer: "bad id!" } }],
    ["non-object", "x"],
  ])("CONFIG_INVALID for %s", (_n, raw) => {
    expect(parseDelegationOptions(raw)).toEqual({ state: "CONFIG_INVALID" });
  });
});
