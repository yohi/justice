import { describe, expect, it, vi } from "vitest";
import { dialogPageBudget, estimateDialogWidth, estimatePageBudget, paginateForDialog, showPagedDialog, type PagerDialog } from "../../src/runtime/dialog-pager";

function dialogOf(opts: { confirm?: (o: { title: string; message: string; label?: { confirm?: string; cancel?: string } }) => boolean | undefined; noConfirm?: boolean } = {}) {
  const alerts: Array<{ title: string; message: string }> = [];
  const confirms: Array<{ title: string; message: string; label?: { confirm?: string; cancel?: string } }> = [];
  const set = vi.fn();
  const dialog: PagerDialog = {
    alert: async (o) => { alerts.push(o); },
    ...(opts.noConfirm === true ? {} : { confirm: async (o) => { confirms.push(o); return opts.confirm === undefined ? true : opts.confirm(o); } }),
    set,
  };
  return { dialog, alerts, confirms, set };
}
const longText = Array.from({ length: 40 }, (_, i) => `line ${String(i).padStart(2, "0")}`).join("\n");

describe("shared Dialog pager", () => {
  it("shows a short text as one alert and widens the dialog", async () => {
    const d = dialogOf();
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 60, width: 200 }, title: "T", message: "short", isCurrent: () => true, multiPageWithoutConfirm: "x" });
    expect(d.alerts).toEqual([{ title: "T", message: "short" }]);
    expect(d.confirms).toEqual([]);
    expect(d.set).toHaveBeenCalledWith({ size: "xlarge" });
  });

  it("pages a long text with Next / Close and ends with an alert; no line is dropped", async () => {
    const d = dialogOf();
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => true, multiPageWithoutConfirm: "x" });
    expect(d.confirms.length).toBeGreaterThan(0);
    expect(d.confirms.every((c) => c.label?.confirm === "Next" && c.label.cancel === "Close")).toBe(true);
    const shown = [...d.confirms, ...d.alerts].map((m) => m.message).join("\n");
    expect(shown).toBe(longText);
    expect(d.alerts).toHaveLength(1);
    expect(d.alerts[0]?.title).toMatch(/^T \(\d+\/\d+\)$/u);
  });

  it("Close (cancel) on a page stops the remaining pages", async () => {
    const d = dialogOf({ confirm: () => false });
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => true, multiPageWithoutConfirm: "x" });
    expect(d.confirms).toHaveLength(1);
    expect(d.alerts).toEqual([]);
  });

  it("Esc (undefined) on a page also stops", async () => {
    const d = dialogOf({ confirm: () => undefined });
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => true, multiPageWithoutConfirm: "x" });
    expect(d.confirms).toHaveLength(1);
    expect(d.alerts).toEqual([]);
  });

  it("stops without another dialog when the view stops being current right after a page", async () => {
    let current = true;
    const d = dialogOf({ confirm: () => { current = false; return true; } });
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => current, multiPageWithoutConfirm: "x" });
    expect(d.confirms).toHaveLength(1);
    expect(d.alerts).toEqual([]);
  });

  it("shows nothing when the view is not current from the start", async () => {
    const d = dialogOf();
    await showPagedDialog({ dialog: d.dialog, renderer: undefined, title: "T", message: longText, isCurrent: () => false, multiPageWithoutConfirm: "x" });
    expect(d.alerts).toEqual([]);
    expect(d.confirms).toEqual([]);
  });

  it("stops at the top of the next page when the view stopped being current after a confirmed page", async () => {
    let calls = 0;
    const d = dialogOf();
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => (calls += 1) <= 3, multiPageWithoutConfirm: "x" });
    expect(d.confirms).toHaveLength(1);
    expect(d.alerts).toEqual([]);
  });

  it("without confirm a multi-page text is replaced by the caller's fallback text", async () => {
    const d = dialogOf({ noConfirm: true });
    await showPagedDialog({ dialog: d.dialog, renderer: { height: 24, width: 80 }, title: "T", message: longText, isCurrent: () => true, multiPageWithoutConfirm: longText });
    expect(d.alerts).toEqual([{ title: "T", message: longText }]);
  });

  it("fails open when a Host dialog throws", async () => {
    const dialog: PagerDialog = { alert: async () => { throw new Error("host"); } };
    await expect(showPagedDialog({ dialog, renderer: undefined, title: "T", message: "x", isCurrent: () => true, multiPageWithoutConfirm: "x" })).resolves.toBeUndefined();
  });

  it("estimates width and page budget conservatively when the size is unknown or invalid", () => {
    expect(estimateDialogWidth(undefined)).toBe(60);
    expect(estimateDialogWidth({ width: Number.NaN })).toBe(60);
    expect(estimateDialogWidth({ width: 500 })).toBe(100);
    expect(estimatePageBudget(undefined)).toBe(8);
    expect(estimatePageBudget({ height: "tall" })).toBe(8);
    expect(estimatePageBudget({ height: 24 })).toBeGreaterThanOrEqual(6);
  });

  it("preserves a blank line when an oversized indented block starts on a new page", () => {
    expect(paginateForDialog("a\nb\n\n  c\n  d", 60, 2)).toEqual(["a\nb", "\n  c", "  d"]);
  });

  it("uses finite defaults for non-finite dialog dimensions", () => {
    expect(dialogPageBudget(Number.NaN)).toBe(8);
    expect(dialogPageBudget(Number.POSITIVE_INFINITY)).toBe(8);
    expect(paginateForDialog("x".repeat(600), Number.POSITIVE_INFINITY, 8)).toEqual(["x".repeat(480), "x".repeat(120)]);
    expect(paginateForDialog(
      "line-0\nline-1\nline-2\nline-3\nline-4\nline-5\nline-6\nline-7\nline-8",
      60,
      Number.POSITIVE_INFINITY,
    )).toEqual(["line-0\nline-1\nline-2\nline-3\nline-4\nline-5\nline-6\nline-7", "line-8"]);
  });
});
