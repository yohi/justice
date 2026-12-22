import { describe, expect, it } from "vitest";
import { createS4SubagentRoutingSessions } from "../../src/runtime/s4-subagent-routing-session";

describe("S4 subagent routing session state", () => {
  it("starts off and keeps opt-in isolated by parent session", () => {
    const routing = createS4SubagentRoutingSessions();

    expect(routing.isOn("parent-a")).toBe(false);
    routing.turnOn("parent-a");
    expect(routing.isOn("parent-a")).toBe(true);
    expect(routing.isOn("parent-b")).toBe(false);
  });

  it("turns off only the selected parent session", () => {
    const routing = createS4SubagentRoutingSessions();
    routing.turnOn("parent-a");
    routing.turnOn("parent-b");

    routing.turnOff("parent-a");

    expect(routing.isOn("parent-a")).toBe(false);
    expect(routing.isOn("parent-b")).toBe(true);
  });

  it("refuses a new opt-in at capacity without evicting an active session", () => {
    const routing = createS4SubagentRoutingSessions(1);
    routing.turnOn("parent-a");
    expect(routing.isOn("parent-a")).toBe(true);

    routing.turnOn("parent-b");
    expect(routing.isOn("parent-a")).toBe(true);
    expect(routing.isOn("parent-b")).toBe(false);
  });

  it("allows a repeated opt-in at capacity and frees capacity on OFF", () => {
    const routing = createS4SubagentRoutingSessions(1);
    routing.turnOn("parent-a");
    const generation = routing.generation("parent-a");

    routing.turnOn("parent-a");
    expect(routing.isOn("parent-a")).toBe(true);
    expect(routing.generation("parent-a")).toBe(generation);

    routing.turnOff("parent-a");
    expect(routing.isOn("parent-a")).toBe(false);

    routing.turnOn("parent-b");
    expect(routing.isOn("parent-b")).toBe(true);
  });

  it("keeps a generation only for one continuous opt-in", () => {
    const routing = createS4SubagentRoutingSessions();
    expect(routing.generation("parent-a")).toBeUndefined();

    routing.turnOn("parent-a");
    const first = routing.generation("parent-a");
    expect(first).toBeDefined();

    routing.turnOff("parent-a");
    expect(routing.generation("parent-a")).toBeUndefined();

    routing.turnOn("parent-a");
    expect(routing.generation("parent-a")).toBeDefined();
    expect(routing.generation("parent-a")).not.toBe(first);
  });

  it("clears state on dispose", () => {
    const routing = createS4SubagentRoutingSessions();
    routing.turnOn("parent-a");

    routing.dispose();

    expect(routing.isOn("parent-a")).toBe(false);
    expect(routing.generation("parent-a")).toBeUndefined();
  });
});
