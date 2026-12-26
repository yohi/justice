import { describe, expect, it } from "vitest";
import {
  formatSessionState,
  formatUnknownSessionState,
  hasSessionStateMarker,
  SESSION_STATE_MARKER,
  type FeatureState,
  type SessionStateView,
} from "../../../src/core/session-state/format";
import { parseSessionStateOptions } from "../../../src/core/session-state/options";

const ALL_ON: SessionStateView = { daily: { state: "READY" }, s4: { state: "ON" }, routing: { state: "ON" } };
const NONE: SessionStateView = {
  daily: { state: "OFF", reason: "NO_EPOCH_IN_THIS_INSTANCE" },
  s4: { state: "OFF", reason: "NO_RECORD_IN_THIS_INSTANCE" },
  routing: { state: "OFF", reason: "NO_RECORD_IN_THIS_INSTANCE" },
};
const line = (text: string, name: string): string | undefined => text.split("\n").find((l) => l.startsWith(`- ${name}:`));

describe("formatSessionState", () => {
  it("renders all ON without owner commands and without claiming that Routing was applied", () => {
    const text = formatSessionState(ALL_ON);
    expect(text.split("\n")[0]).toBe(SESSION_STATE_MARKER);
    expect(line(text, "Daily Advisory")).toBe("- Daily Advisory: READY");
    expect(line(text, "S4 Advisory")).toBe("- S4 Advisory: ON");
    expect(line(text, "S4 Subagent Routing")).toBe(
      "- S4 Subagent Routing: ON (opt-in only; not proof that Routing applies to a call)",
    );
    expect(text).not.toContain("/justice-");
    expect(text).toContain("not authorization");
  });

  it("renders all OFF with reasons and the three commands", () => {
    const text = formatSessionState(NONE);
    expect(line(text, "Daily Advisory")).toBe("- Daily Advisory: OFF (NO_EPOCH_IN_THIS_INSTANCE)");
    expect(line(text, "S4 Advisory")).toBe("- S4 Advisory: OFF (NO_RECORD_IN_THIS_INSTANCE)");
    expect(line(text, "S4 Subagent Routing")).toBe("- S4 Subagent Routing: OFF (NO_RECORD_IN_THIS_INSTANCE)");
    expect(text).toContain("/justice-on, /justice-s4-on, /justice-s4-routing-on");
    expect(text).toContain("not a reason to stop");
    expect(text).toContain("does not follow a session to another location");
    expect(text.length).toBeLessThanOrEqual(1200);
  });

  it("says Routing has no effect while S4 Advisory is not ON", () => {
    const text = formatSessionState({ ...ALL_ON, s4: { state: "OFF", reason: "ON_FAILED_IN_THIS_INSTANCE" } });
    expect(line(text, "S4 Subagent Routing")).toBe(
      "- S4 Subagent Routing: ON (opt-in only; no effect while S4 Advisory is not ON)",
    );
    expect(text).toContain("/justice-s4-on");
    expect(text).not.toContain("/justice-s4-routing-on");
  });

  it.each<[string, FeatureState]>([
    ["explicit OFF", { state: "OFF", reason: "OFF_EXPLICIT_IN_THIS_INSTANCE" }],
    ["pending", { state: "OFF", reason: "ON_PENDING" }],
    ["not registered", { state: "UNAVAILABLE", reason: "NOT_REGISTERED" }],
    ["disposed", { state: "UNAVAILABLE", reason: "DISPOSED" }],
    ["unknown", { state: "UNKNOWN", reason: "READ_FAILED" }],
  ])("does not offer a command for %s", (_name, state) => {
    const text = formatSessionState({ daily: state, s4: state, routing: state });
    expect(text).not.toContain("/justice-");
    expect(text).toContain(`${state.state} (${state.reason ?? ""})`);
    expect(text).toContain("Do not suggest a feature the owner turned off or declined.");
  });

  // The owner may have turned the feature off; the record that would show it is gone.
  it.each<[keyof SessionStateView, string, string, string]>([
    ["daily", "Daily Advisory", "OFF_HISTORY_UNAVAILABLE", "/justice-s4-on, /justice-s4-routing-on."],
    ["s4", "S4 Advisory", "HISTORY_UNAVAILABLE", "/justice-on, /justice-s4-routing-on."],
    ["routing", "S4 Subagent Routing", "HISTORY_UNAVAILABLE", "/justice-on, /justice-s4-on."],
  ])("keeps OFF but does not offer %s when its history is lost, and still offers the others", (key, name, reason, others) => {
    const text = formatSessionState({ ...NONE, [key]: { state: "OFF", reason } });
    expect(line(text, name)).toBe(`- ${name}: OFF (${reason})`);
    expect(text).toContain(`name its command: ${others}`);
    expect(text).toContain("Do not suggest a feature the owner turned off or declined.");
  });

  it("offers /justice-on again when the Daily baseline is unavailable", () => {
    const text = formatSessionState({ ...ALL_ON, daily: { state: "UNAVAILABLE", reason: "GIT_UNAVAILABLE" } });
    expect(line(text, "Daily Advisory")).toBe("- Daily Advisory: UNAVAILABLE (GIT_UNAVAILABLE)");
    expect(text).toContain("/justice-on");
  });

  it("turns anything outside the fixed shape into UNKNOWN, never ON, and never echoes it", () => {
    const secret = "/home/someone/sk-SECRET";
    const bad: unknown[] = [
      undefined, null, "ON", { state: secret }, { state: "OFF", reason: secret }, { state: "ON", reason: secret },
      { state: "OFF" }, { state: "OFF", reason: "x".repeat(200) },
    ];
    for (const value of bad) {
      const text = formatSessionState({ daily: value, s4: value, routing: value } as unknown as SessionStateView);
      expect(text).not.toContain("SECRET");
      expect(line(text, "S4 Advisory")).toBe("- S4 Advisory: UNKNOWN (STATE_INVALID)");
      expect(line(text, "S4 Subagent Routing")).toBe("- S4 Subagent Routing: UNKNOWN (STATE_INVALID)");
    }
  });

  it("does not accept a state that belongs to another feature", () => {
    const text = formatSessionState({ daily: { state: "ON" }, s4: { state: "READY" }, routing: { state: "READY" } });
    expect(text.match(/UNKNOWN \(STATE_INVALID\)/gu)).toHaveLength(3);
  });

  it("is deterministic", () => {
    expect(formatSessionState(NONE)).toBe(formatSessionState({ ...NONE }));
  });

  it("renders a fixed UNKNOWN block for a session that is no longer at this location", () => {
    const text = formatUnknownSessionState();
    expect(text.split("\n")[0]).toBe(SESSION_STATE_MARKER);
    expect(text).toContain("UNKNOWN (LOCATION_MISMATCH)");
    expect(text).not.toMatch(/: (ON|READY)/u);
  });

  it("detects its own marker only as the first line of a text part", () => {
    expect(hasSessionStateMarker([{ type: "text", text: formatSessionState(NONE) }])).toBe(true);
    expect(hasSessionStateMarker([null, 1, { type: "text" }, { type: "text", text: `see ${SESSION_STATE_MARKER}` }])).toBe(false);
  });
});

describe("parseSessionStateOptions", () => {
  it("is DISABLED by default and ENABLED only by a strict explicit true", () => {
    expect(parseSessionStateOptions(undefined)).toBe("DISABLED");
    expect(parseSessionStateOptions({ enabled: false })).toBe("DISABLED");
    expect(parseSessionStateOptions({ enabled: true })).toBe("ENABLED");
  });
  it.each([[null], [true], ["on"], [{}], [[]], [{ enabled: "true" }], [{ enabled: 1 }], [{ enabled: true, extra: 1 }]])(
    "treats %j as invalid",
    (raw) => {
      expect(parseSessionStateOptions(raw)).toBe("CONFIG_INVALID");
    },
  );
  it("never throws", () => {
    const hostile = Object.defineProperty({}, "enabled", { enumerable: true, get: () => { throw new Error("boom"); } });
    expect(parseSessionStateOptions(hostile)).toBe("CONFIG_INVALID");
  });
});
