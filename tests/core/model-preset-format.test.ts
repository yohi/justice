import { describe, expect, it } from "vitest";
import {
  formatPresetText,
  markerLine,
  measure,
  scanForCandidate,
  scanResidual,
} from "../../src/core/model-preset/format";

const cand = { id: "a", revision: "1" };
const part = (text: string): unknown => ({ type: "text", text });

describe("model-preset format", () => {
  it("formatPresetText starts with the exact marker line", () => {
    expect(formatPresetText({ id: "a", revision: "1", text: "body" })).toBe(
      "[justice-model-preset id=a rev=1]\nbody",
    );
    expect(markerLine(cand)).toBe("[justice-model-preset id=a rev=1]");
  });

  it("scan NONE on empty or foreign parts", () => {
    for (const sys of [[], [part("hello")], [{ type: "image" }], [null]] as unknown[][]) {
      expect(scanForCandidate(sys, cand)).toEqual({ kind: "NONE" });
      expect(scanResidual(sys)).toEqual({ kind: "NONE" });
    }
  });

  it("never throws on untrusted parts", () => {
    const sys = [undefined, 1, "x", { type: "text", text: 5 }, { type: "text" }, []];
    expect(scanForCandidate(sys, cand)).toEqual({ kind: "NONE" });
    expect(scanResidual(sys)).toEqual({ kind: "NONE" });
  });

  it("scan SAME for identical id and revision", () => {
    expect(scanForCandidate([part("[justice-model-preset id=a rev=1]\nx")], cand)).toEqual({ kind: "SAME" });
  });

  it("scan STALE for different revision or id", () => {
    expect(scanForCandidate([part("[justice-model-preset id=a rev=2]\nx")], cand)).toEqual({ kind: "STALE" });
    expect(scanForCandidate([part("[justice-model-preset id=b rev=1]")], cand)).toEqual({ kind: "STALE" });
    expect(
      scanForCandidate(
        [part("[justice-model-preset id=a rev=1]\nx"), part("[justice-model-preset id=a rev=2]")],
        cand,
      ),
    ).toEqual({ kind: "STALE" });
  });

  it("residual scan detects any Justice marker", () => {
    expect(scanResidual([part("[justice-model-preset id=zz rev=9]\nx")])).toEqual({ kind: "PRESENT" });
  });

  it("scanners do not mutate system", () => {
    const p = part("[justice-model-preset id=a rev=1]\nx");
    const sys = Object.freeze([p]);
    scanForCandidate(sys, cand);
    scanResidual(sys);
    expect(sys).toHaveLength(1);
    expect(sys[0]).toBe(p);
  });

  it("ignores marker-like text not at start", () => {
    const sys = [part("note [justice-model-preset id=a rev=1]"), part("x\n[justice-model-preset id=a rev=1]")];
    expect(scanForCandidate(sys, cand)).toEqual({ kind: "NONE" });
    expect(scanResidual(sys)).toEqual({ kind: "NONE" });
  });

  it("measure multi-byte", () => {
    expect(measure("é日")).toEqual({ addedChars: 2, addedBytes: 5 });
  });
});
