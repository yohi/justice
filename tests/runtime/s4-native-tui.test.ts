import { afterEach, describe, expect, it, vi } from "vitest";
import { ADVISORY_COMMAND_NAMES, ADVISORY_RPC_DEFINITION } from "../../src/runtime/advisory-rpc";
import { createAdvisoryTuiPlugin, type AdvisoryTuiContext } from "../../src/runtime/advisory-tui";
import { S4_ALL_COMMAND_NAMES, S4_RPC_DEFINITION, S4_RPC_MAX_TEXT, formatS4Status } from "../../src/runtime/s4-rpc";
import type { S4StatusSnapshot } from "../../src/runtime/s4-advisory";

type Cmd = Readonly<{
  id?: string;
  title?: string;
  palette?: true;
  slash?: { name: string };
  run: () => void | false | Promise<void>;
}>;
type Layer = Readonly<{ mode?: string; commands?: readonly Cmd[] }>;
type Route = { type: string; sessionID?: string };

const SID = "ses_s4abc";
const DIR = "/work/project";

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every queued microtask (and their follow-ups) run without timers or sleeps. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function harness(
  opts: {
    route?: Route;
    location?: { directory?: unknown } | undefined;
    execute?: (input: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;
    confirm?: (o: { title: string; message: string }) => Promise<boolean | undefined>;
    noConfirm?: boolean;
    rendererHeight?: number;
    rendererWidth?: number;
    layerError?: (layer: Layer) => boolean;
  } = {},
) {
  const layers: Layer[] = [];
  let route: Route = opts.route ?? { type: "session", sessionID: SID };
  let location: { directory?: unknown } | undefined = "location" in opts ? opts.location : { directory: DIR };
  const toasts: Array<{ title?: string; message: string; variant?: string }> = [];
  const alerts: Array<{ title: string; message: string }> = [];
  const confirms: Array<{ title: string; message: string }> = [];
  const accessed: string[] = [];
  const execute = vi.fn(
    (input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> =>
      (opts.execute ?? (async (): Promise<unknown> => ({ outcome: "OK", text: "s4 server text" })))(input, options),
  );
  const rpcFactory = vi.fn(() => ({ execute }));
  const create = vi.fn(async () => ({ id: "ses_new1", location: { directory: DIR } }));
  const navigate = vi.fn((d: { sessionID: string }): void => {
    route = { type: "session", sessionID: d.sessionID };
  });
  const client = new Proxy(
    { rpc: rpcFactory, session: { create } },
    {
      get(target, prop) {
        accessed.push(String(prop));
        return (target as Record<string | symbol, unknown>)[prop];
      },
    },
  );
  const ctx = {
    get location(): { directory?: unknown } | undefined {
      return location;
    },
    client,
    keymap: {
      layer: (factory: () => Layer): void => {
        const layer = factory();
        if (opts.layerError?.(layer) === true) throw new Error("layer fail");
        layers.push(layer);
      },
    },
    ui: {
      router: { navigate, current: () => route },
      toast: { show: (o: { title?: string; message: string; variant?: string }) => void toasts.push(o) },
      dialog: {
        alert: async (o: { title: string; message: string }): Promise<void> => void alerts.push(o),
        ...(opts.noConfirm === true
          ? {}
          : {
              confirm: async (o: { title: string; message: string }): Promise<boolean | undefined> => {
                confirms.push(o);
                return opts.confirm === undefined ? true : opts.confirm(o);
              },
            }),
        set: (): void => undefined,
      },
    },
    ...(opts.rendererHeight === undefined && opts.rendererWidth === undefined
      ? {}
      : { renderer: { height: opts.rendererHeight, width: opts.rendererWidth } }),
  } as unknown as AdvisoryTuiContext;
  const plugin = createAdvisoryTuiPlugin();
  let dispose: (() => void) | undefined;
  const allCommands = (): Cmd[] => layers.flatMap((layer) => [...(layer.commands ?? [])]);
  return {
    setup: (): void => {
      dispose = plugin.setup(ctx);
    },
    dispose: (): void => dispose?.(),
    layers,
    allCommands,
    command: (name: string): Cmd => {
      const found = allCommands().filter((c) => c.slash?.name === name);
      if (found.length !== 1) throw new Error(`command ${name} registered ${found.length} times`);
      return found[0] as Cmd;
    },
    toasts,
    alerts,
    confirms,
    accessed,
    execute,
    rpcFactory,
    create,
    navigate,
    setRoute: (next: Route): void => {
      route = next;
    },
    setLocation: (next: { directory?: unknown } | undefined): void => {
      location = next;
    },
  };
}

/** 16 requests with long, unique IDs; the formatted STATUS is far above the 8192 guidance budget. */
function statusText16(): { text: string; ids: string[] } {
  const ids = Array.from({ length: 16 }, (_, i) => `req-${String(i).padStart(2, "0")}-${"x".repeat(200)}-end${i}`);
  const snapshot: S4StatusSnapshot = {
    state: "ON",
    advisoryOnly: true,
    entries: ids.map((id, i) => ({
      id,
      nativeAgent: `agent-${"a".repeat(180)}-${i}`,
      state: "CANDIDATE_ONLY" as const,
      configured: { provider: `prov-${"p".repeat(120)}`, model: `model-${"m".repeat(120)}` },
      recommended: { provider: `prov-${"p".repeat(120)}`, model: `model-${"m".repeat(120)}`, variant: "high" },
      binding: "MATCHING" as const,
    })),
    candidateCount: 16,
    unavailableCount: 0,
    guidanceOmitted: 9,
  };
  return { text: formatS4Status(snapshot, "6.1.0"), ids };
}

const countOf = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("S4 native TUI commands", () => {
  it("exposes independent session-scoped Native subagent routing controls", async () => {
    const h = harness();
    h.setup();

    const on = h.command("justice-s4-routing-on");
    const off = h.command("justice-s4-routing-off");
    const status = h.command("justice-s4-routing-status");

    expect(on.title?.toLowerCase()).toContain("subagent routing");
    expect(off.title?.toLowerCase()).toContain("subagent routing");
    expect(status.title?.toLowerCase()).toContain("routing");
    expect(on.id).not.toBe(off.id);

    await on.run();
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.execute.mock.calls[0]?.[0]).toEqual({ command: "justice-s4-routing-on", sessionID: SID, directory: DIR });
  });

  it("one_s4_route_one_rpc: registers the S4 slash/palette commands once each and each run sends exactly one S4 RPC", async () => {
    const h = harness();
    h.setup();
    const s4Layer = h.layers.find((layer) => layer.commands?.some((c) => c.slash?.name === "justice-s4-on"));
    expect(s4Layer?.mode).toBe("global");
    expect((s4Layer?.commands ?? []).map((c) => c.slash?.name).sort()).toEqual([...S4_ALL_COMMAND_NAMES].sort());
    for (const c of s4Layer?.commands ?? []) {
      expect(c.id).toBe(`justice.s4.${c.slash?.name ?? ""}`);
      expect(c.palette).toBe(true);
      expect(c.title).toBeTruthy();
    }
    const names = h.allCommands().map((c) => c.slash?.name);
    for (const name of S4_ALL_COMMAND_NAMES) expect(names.filter((n) => n === name)).toHaveLength(1);
    expect(new Set(h.allCommands().map((c) => c.id)).size).toBe(h.allCommands().length);

    for (const name of S4_ALL_COMMAND_NAMES) {
      h.execute.mockClear();
      h.rpcFactory.mockClear();
      await h.command(name).run();
      expect(h.execute).toHaveBeenCalledTimes(1);
      expect(h.execute.mock.calls[0]?.[0]).toEqual({ command: name, sessionID: SID, directory: DIR });
      expect(h.execute.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ location: { directory: DIR } }));
      expect(h.rpcFactory).toHaveBeenCalledTimes(1);
      expect(h.rpcFactory).toHaveBeenCalledWith(S4_RPC_DEFINITION);
    }
  });

  describe("success_toast_only_for_ok_mutation", () => {
    it.each(["justice-s4-on", "justice-s4-off"] as const)("%s OK shows the server text in a success Toast only", async (name) => {
      const h = harness({ execute: async () => ({ outcome: "OK", text: `ok ${name}` }) });
      h.setup();
      await h.command(name).run();
      expect(h.toasts).toEqual([expect.objectContaining({ message: `ok ${name}`, variant: "success" })]);
      expect(h.alerts).toHaveLength(0);
    });

    it.each([
      ["justice-s4-on", "REJECTED", "Justice S4 Advisory: REJECTED reason=SESSION_MISMATCH"],
      ["justice-s4-on", "UNAVAILABLE", "Justice S4 Advisory: UNAVAILABLE reason=CONFIG_INVALID"],
      ["justice-s4-off", "REJECTED", "Justice S4 Advisory: REJECTED reason=SUPERSEDED"],
      ["justice-s4-on", "REJECTED", "Justice S4 Advisory: REJECTED reason=SUPERSEDED"],
      ["justice-s4-status", "UNAVAILABLE", "Justice S4 Advisory STATUS\nstate=UNAVAILABLE reason=DISPOSED"],
    ] as const)("%s %s shows the reason in a Dialog and never a success Toast", async (name, outcome, text) => {
      const h = harness({ execute: async () => ({ outcome, text }) });
      h.setup();
      await h.command(name).run();
      expect(h.toasts).toHaveLength(0);
      expect(h.alerts).toHaveLength(1);
      expect(h.alerts[0]?.message).toBe(text);
    });

    it("STATUS OK is shown in a Dialog (snapshot), not a Toast", async () => {
      const h = harness({ execute: async () => ({ outcome: "OK", text: "Justice S4 Advisory STATUS\nstate=OFF" }) });
      h.setup();
      await h.command("justice-s4-status").run();
      expect(h.toasts).toHaveLength(0);
      expect(h.alerts).toHaveLength(1);
      expect(h.alerts[0]?.message).toBe("Justice S4 Advisory STATUS\nstate=OFF");
      expect(h.alerts[0]?.title).toMatch(/snapshot/iu);
    });

    it.each([
      [{ outcome: "OK", text: "x", extra: 1 }],
      [{ outcome: "MAYBE", text: "x" }],
      [{ outcome: "OK", text: "y".repeat(S4_RPC_MAX_TEXT + 1) }],
      [null],
      ["OK"],
    ])("an invalid response %# is UNAVAILABLE in a Dialog, never a success Toast or raw text", async (raw) => {
      const h = harness({ execute: async () => raw });
      h.setup();
      await h.command("justice-s4-on").run();
      expect(h.toasts).toHaveLength(0);
      expect(h.alerts).toHaveLength(1);
      expect(h.alerts[0]?.message).toContain("UNAVAILABLE");
      expect(h.alerts[0]?.message).toContain("UNKNOWN");
      expect(h.alerts[0]?.message).not.toContain("yyyy");
    });
  });

  describe("routing_commands_use_their_own_title_and_status_guidance", () => {
    it("routing STATUS OK is shown under the routing status title", async () => {
      const h = harness({ execute: async () => ({ outcome: "OK", text: "routing state=OFF" }) });
      h.setup();
      await h.command("justice-s4-routing-status").run();
      expect(h.alerts).toHaveLength(1);
      expect(h.alerts[0]?.title).toBe(h.command("justice-s4-routing-status").title);
    });

    it.each(["justice-s4-routing-on", "justice-s4-routing-off", "justice-s4-routing-status"] as const)(
      "%s unconfirmed result points at the routing status command",
      async (name) => {
        for (const execute of [
          async (): Promise<unknown> => null,
          async (): Promise<unknown> => Promise.reject(new Error("down")),
        ]) {
          const h = harness({ execute });
          h.setup();
          await h.command(name).run();
          expect(h.alerts).toHaveLength(1);
          expect(h.alerts[0]?.message).toContain("/justice-s4-routing-status");
          expect(h.alerts[0]?.message).not.toContain("/justice-s4-status");
        }
      },
    );
  });

  describe("timeout_state_unknown_no_retry", () => {
    it("uses a 45000 ms timeout signal and reports state UNKNOWN on abort, without a second call", async () => {
      const controller = new AbortController();
      const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
      const h = harness({
        execute: (_input, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => reject(new Error("aborted /secret/path")));
          }),
      });
      h.setup();
      const running = h.command("justice-s4-on").run();
      await flush();
      expect(timeout).toHaveBeenCalledWith(45_000);
      controller.abort();
      await running;
      expect(h.execute).toHaveBeenCalledTimes(1);
      expect(h.toasts).toHaveLength(0);
      expect(h.alerts).toHaveLength(1);
      expect(h.alerts[0]?.message).toContain("UNKNOWN");
      expect(h.alerts[0]?.message).not.toContain("/secret/path");
      expect(h.alerts[0]?.message).toContain("/justice-s4-status");
    });

    it.each(["justice-s4-on", "justice-s4-off", "justice-s4-status"] as const)(
      "%s transport failure is UNKNOWN, not retried and never a raw error",
      async (name) => {
        const pending = deferred<unknown>();
        const h = harness({ execute: () => pending.promise });
        h.setup();
        const running = h.command(name).run();
        await flush();
        pending.reject(new Error("ECONNRESET /srv/private/secret"));
        await running;
        expect(h.execute).toHaveBeenCalledTimes(1);
        expect(h.toasts).toHaveLength(0);
        expect(h.alerts).toHaveLength(1);
        expect(h.alerts[0]?.message).toContain("UNKNOWN");
        expect(h.alerts[0]?.message).not.toContain("ECONNRESET");
        expect(h.alerts[0]?.message).not.toContain("/srv/private");
      },
    );
  });

  describe("status_all_16_paginated", () => {
    it.each([24, 40])("shows all 16 requests once, without truncation, over pages at %i rows", async (height) => {
      const { text, ids } = statusText16();
      expect(text.length).toBeGreaterThan(8192);
      expect(text.length).toBeLessThanOrEqual(S4_RPC_MAX_TEXT);
      const h = harness({
        execute: async () => ({ outcome: "OK", text }),
        rendererHeight: height,
        rendererWidth: 120,
      });
      h.setup();
      await h.command("justice-s4-status").run();
      const pages = [...h.confirms.map((c) => c.message), ...h.alerts.map((a) => a.message)];
      expect(h.alerts).toHaveLength(1);
      expect(pages.length).toBeGreaterThan(1);
      const total = pages.length;
      [...h.confirms, ...h.alerts].forEach((dialog, index) => {
        expect(dialog.title).toContain(`(${index + 1}/${total})`);
        expect(dialog.title).toMatch(/snapshot/iu);
      });
      const shown = pages.join("").replace(/\n/gu, "");
      expect(shown).toBe(text.replace(/\n/gu, ""));
      for (const id of ids) expect(countOf(shown, id)).toBe(1);
      expect(h.toasts).toHaveLength(0);
    });

    it("multi-page STATUS without a confirm path shows a fixed UNAVAILABLE and never a partial result", async () => {
      const { text, ids } = statusText16();
      const h = harness({ execute: async () => ({ outcome: "OK", text }), noConfirm: true, rendererHeight: 24 });
      h.setup();
      await h.command("justice-s4-status").run();
      expect(h.alerts).toHaveLength(1);
      const message = h.alerts[0]?.message ?? "";
      expect(message).toContain("UNAVAILABLE");
      for (const id of ids) expect(message).not.toContain(id);
      expect(message).not.toContain("state=ON");
      expect(h.toasts).toHaveLength(0);
    });

    it("a short STATUS without confirm is still shown in a single Dialog", async () => {
      const h = harness({ execute: async () => ({ outcome: "OK", text: "state=OFF" }), noConfirm: true });
      h.setup();
      await h.command("justice-s4-status").run();
      expect(h.alerts.map((a) => a.message)).toEqual(["state=OFF"]);
    });

    it("stops when the user closes a page", async () => {
      const { text } = statusText16();
      const h = harness({
        execute: async () => ({ outcome: "OK", text }),
        confirm: async () => false,
        rendererHeight: 24,
      });
      h.setup();
      await h.command("justice-s4-status").run();
      expect(h.confirms).toHaveLength(1);
      expect(h.alerts).toHaveLength(0);
    });
  });

  describe("route_or_location_or_dispose_changes_before_response_or_next_page", () => {
    const changes: ReadonlyArray<readonly [string, (h: ReturnType<typeof harness>) => void]> = [
      ["route moved to another session", (h): void => h.setRoute({ type: "session", sessionID: "ses_other" })],
      ["route moved home", (h): void => h.setRoute({ type: "home" })],
      ["location changed", (h): void => h.setLocation({ directory: "/work/other" })],
      ["location lost", (h): void => h.setLocation(undefined)],
      ["plugin disposed", (h): void => h.dispose()],
    ];

    it.each(changes)("%s before the mutation response: no Toast or Dialog", async (_label, change) => {
      const pending = deferred<unknown>();
      const h = harness({ execute: () => pending.promise });
      h.setup();
      const running = h.command("justice-s4-on").run();
      await flush();
      change(h);
      pending.resolve({ outcome: "OK", text: "ON" });
      await running;
      expect(h.toasts).toHaveLength(0);
      expect(h.alerts).toHaveLength(0);
    });

    it.each(changes)("%s before the STATUS response: no Dialog", async (_label, change) => {
      const pending = deferred<unknown>();
      const h = harness({ execute: () => pending.promise });
      h.setup();
      const running = h.command("justice-s4-status").run();
      await flush();
      change(h);
      pending.resolve({ outcome: "OK", text: "state=OFF" });
      await running;
      expect(h.alerts).toHaveLength(0);
      expect(h.confirms).toHaveLength(0);
    });

    it.each(changes)("%s while a STATUS page is open: the next page is not shown", async (_label, change) => {
      const { text } = statusText16();
      const answer = deferred<boolean | undefined>();
      const h = harness({
        execute: async () => ({ outcome: "OK", text }),
        confirm: () => answer.promise,
        rendererHeight: 24,
      });
      h.setup();
      const running = h.command("justice-s4-status").run();
      await flush();
      expect(h.confirms).toHaveLength(1);
      change(h);
      answer.resolve(true);
      await running;
      expect(h.confirms).toHaveLength(1);
      expect(h.alerts).toHaveLength(0);
    });

    it("a later S4 operation in the same session invalidates the open STATUS pages", async () => {
      const { text } = statusText16();
      const answer = deferred<boolean | undefined>();
      const h = harness({
        execute: async (input) =>
          (input as { command: string }).command === "justice-s4-status"
            ? { outcome: "OK", text }
            : { outcome: "OK", text: "OFF" },
        confirm: () => answer.promise,
        rendererHeight: 24,
      });
      h.setup();
      const status = h.command("justice-s4-status").run();
      await flush();
      expect(h.confirms).toHaveLength(1);
      await h.command("justice-s4-off").run();
      expect(h.toasts.map((t) => t.message)).toEqual(["OFF"]);
      answer.resolve(true);
      await status;
      expect(h.confirms).toHaveLength(1);
      expect(h.alerts).toHaveLength(0);
    });
  });

  describe("busy_same_session_does_not_dispatch_twice", () => {
    it("ignores a second S4 command in the same session while one is in flight, then accepts again", async () => {
      const pending = deferred<unknown>();
      const h = harness({ execute: () => pending.promise });
      h.setup();
      const first = h.command("justice-s4-on").run();
      await flush();
      await h.command("justice-s4-on").run();
      await h.command("justice-s4-status").run();
      expect(h.execute).toHaveBeenCalledTimes(1);
      expect(h.toasts.map((t) => t.variant)).toEqual(["warning", "warning"]);
      pending.resolve({ outcome: "OK", text: "ON" });
      await first;
      h.execute.mockImplementation(async () => ({ outcome: "OK", text: "OFF" }));
      await h.command("justice-s4-off").run();
      expect(h.execute).toHaveBeenCalledTimes(2);
    });

    it("releases the session after a transport failure", async () => {
      const h = harness({ execute: async () => Promise.reject(new Error("down")) });
      h.setup();
      await h.command("justice-s4-on").run();
      await h.command("justice-s4-on").run();
      expect(h.execute).toHaveBeenCalledTimes(2);
    });

    it("does not block an S4 command in another session", async () => {
      const pending = deferred<unknown>();
      const h = harness({ execute: () => pending.promise });
      h.setup();
      const first = h.command("justice-s4-on").run();
      await flush();
      h.setRoute({ type: "session", sessionID: "ses_other" });
      const second = h.command("justice-s4-on").run();
      await flush();
      expect(h.execute).toHaveBeenCalledTimes(2);
      pending.resolve({ outcome: "OK", text: "ON" });
      await Promise.all([first, second]);
    });
  });

  describe("home_no_session_creation", () => {
    it.each(S4_ALL_COMMAND_NAMES)("%s on the home screen sends no RPC and creates no session", async (name) => {
      const h = harness({ route: { type: "home" } });
      h.setup();
      await h.command(name).run();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.accessed).toEqual([]);
      expect(h.toasts).toHaveLength(1);
      expect(h.toasts[0]?.message).toMatch(/no session/iu);
    });

    it.each([
      ["session route without id", { route: { type: "session" } }],
      ["invalid session id", { route: { type: "session", sessionID: "bad id!" } }],
      ["no location", { location: undefined }],
      ["empty location", { location: { directory: "" } }],
    ] as const)("%s: no RPC, no session creation", async (_label, opts) => {
      const h = harness(opts);
      h.setup();
      await h.command("justice-s4-on").run();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.toasts.filter((t) => t.variant === "success")).toHaveLength(0);
    });
  });

  describe("daily_five_commands_unchanged", () => {
    it("keeps the five Daily commands in their own global layer with their stable ids", () => {
      const h = harness();
      h.setup();
      const daily = h.layers.find((layer) => layer.commands?.some((c) => c.slash?.name === "justice-on"));
      expect(daily?.mode).toBe("global");
      expect((daily?.commands ?? []).map((c) => c.slash?.name)).toEqual([...ADVISORY_COMMAND_NAMES]);
      expect((daily?.commands ?? []).map((c) => c.id)).toEqual(ADVISORY_COMMAND_NAMES.map((n) => `justice.advisory.${n}`));
      expect(daily?.commands?.some((c) => c.slash?.name.startsWith("justice-s4"))).toBe(false);
    });

    it("home /justice-on still creates a session and uses the Daily RPC", async () => {
      const h = harness({ route: { type: "home" } });
      h.setup();
      await h.command("justice-on").run();
      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.navigate).toHaveBeenCalledTimes(1);
      expect(h.rpcFactory).toHaveBeenCalledWith(ADVISORY_RPC_DEFINITION);
      expect(h.rpcFactory).not.toHaveBeenCalledWith(S4_RPC_DEFINITION);
    });

    it("keeps the Daily commands when the S4 layer cannot be registered (fail-open)", () => {
      const h = harness({ layerError: (layer) => layer.commands?.some((c) => c.slash?.name === "justice-s4-on") === true });
      expect(() => h.setup()).not.toThrow();
      // The launcher has its own independent layer, so it survives an S4 layer failure too.
      expect(h.allCommands().map((c) => c.slash?.name)).toEqual([...ADVISORY_COMMAND_NAMES, "justice-run"]);
    });

    it("S4 commands use only client.rpc: no prompt, synthetic message, session API or model call", async () => {
      const h = harness();
      h.setup();
      for (const name of S4_ALL_COMMAND_NAMES) await h.command(name).run();
      expect(new Set(h.accessed)).toEqual(new Set(["rpc"]));
      expect(h.create).not.toHaveBeenCalled();
    });
  });
});
