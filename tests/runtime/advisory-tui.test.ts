import { describe, expect, it, vi } from "vitest";
import {
  ADVISORY_COMMAND_NAMES,
  ADVISORY_RPC_DEFINITION,
  ADVISORY_RPC_UNAVAILABLE_TEXT,
} from "../../src/runtime/advisory-rpc";
import JusticeV2TuiEntry from "../../src/opencode-v2-tui";
import {
  createAdvisoryTuiPlugin,
  dialogPageBudget,
  paginateForDialog,
  type AdvisoryTuiContext,
} from "../../src/runtime/advisory-tui";

type Cmd = Readonly<{
  id?: string;
  title?: string;
  palette?: true;
  slash?: { name: string };
  run: (input?: string) => void | false | Promise<void>;
}>;
type Layer = Readonly<{ mode?: string; commands?: readonly Cmd[] }>;
type RpcOptions = { signal?: AbortSignal; location?: { directory: string } };

const SID = "ses_abc123";
const DIR = "/work/project";

function harness(
  opts: {
    route?: { type: string; sessionID?: string };
    location?: { directory?: unknown } | undefined;
    routerError?: Error;
    create?: (input: unknown) => Promise<unknown>;
    navigateError?: boolean;
    execute?: (input: unknown, options?: RpcOptions) => Promise<unknown>;
    confirmAnswers?: Array<boolean | undefined>;
    noConfirm?: boolean;
    setError?: boolean;
    noSet?: boolean;
    rendererHeight?: number;
    rendererWidth?: number;
    onConfirm?: () => void;
  } = {},
) {
  const layers: Layer[] = [];
  let route = opts.route ?? { type: "session", sessionID: SID };
  let location: { directory?: unknown } | undefined = "location" in opts ? opts.location : { directory: DIR };
  const toasts: Array<{ title?: string; message: string; variant?: string }> = [];
  const dialogs: Array<{ title: string; message: string }> = [];
  const accessed: string[] = [];
  const confirms: Array<{ title: string; message: string; label?: unknown }> = [];
  const dialogSets: unknown[] = [];
  const order: string[] = [];
  const execute = vi.fn(
    (input: unknown, options?: RpcOptions): Promise<unknown> => {
      order.push("rpc");
      return (
        opts.execute ??
        (async (): Promise<unknown> => ({ outcome: "OK", text: "justice server text" }))
      )(input, options);
    },
  );
  const rpcFactory = vi.fn(() => ({ execute }));
  const create = vi.fn(
    opts.create ?? (async () => ({ id: "ses_new1", location: { directory: DIR } })),
  );
  const navigate = vi.fn((d: { sessionID: string }): void => {
    order.push("navigate");
    if (opts.navigateError === true) throw new Error("nav fail");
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
    keymap: { layer: (factory: () => Layer): void => void layers.push(factory()) },
    ui: {
      router: {
        navigate,
        current: () => {
          if (opts.routerError !== undefined) throw opts.routerError;
          return route;
        },
      },
      toast: { show: (o: { title?: string; message: string; variant?: string }) => void toasts.push(o) },
      dialog: {
        alert: async (o: { title: string; message: string }): Promise<void> => void dialogs.push(o),
        ...(opts.noConfirm === true
          ? {}
          : {
              confirm: async (o: { title: string; message: string; label?: unknown }) => {
                confirms.push(o);
                opts.onConfirm?.();
                return opts.confirmAnswers === undefined ? true : opts.confirmAnswers.shift();
              },
            }),
        ...(opts.noSet === true
          ? {}
          : {
              set: (o: unknown): void => {
                dialogSets.push(o);
                if (opts.setError === true) throw new Error("set fail");
              },
            }),
      },
    },
    ...(opts.rendererHeight === undefined && opts.rendererWidth === undefined
      ? {}
      : {
          renderer: {
            ...(opts.rendererHeight === undefined ? {} : { height: opts.rendererHeight }),
            ...(opts.rendererWidth === undefined ? {} : { width: opts.rendererWidth }),
          },
        }),
  } as unknown as AdvisoryTuiContext;
  const plugin = createAdvisoryTuiPlugin();
  const setup = async (): Promise<(() => void | Promise<void>) | void> => plugin.setup(ctx);
  // The Daily layer is the one carrying `/justice-on`; S4 commands live in their own layer.
  const layer = (): Layer | undefined =>
    layers.find((l) => l.commands?.some((x) => x.slash?.name === "justice-on"));
  const command = (name: string): Cmd => {
    const c = layers.flatMap((l) => [...(l.commands ?? [])]).find((x) => x.slash?.name === name);
    if (c === undefined) throw new Error(`command ${name} not registered`);
    return c;
  };
  return {
    setup,
    command,
    layer,
    layers,
    toasts,
    dialogs,
    confirms,
    dialogSets,
    order,
    execute,
    rpcFactory,
    create,
    navigate,
    accessed,
    setRoute: (next: { type: string; sessionID?: string }): void => {
      route = next;
    },
    setLocation: (next: { directory?: unknown } | undefined): void => {
      location = next;
    },
  };
}

describe("Justice TUI plugin", () => {
  it("exports the TUI plugin entry", () => {
    expect(JusticeV2TuiEntry.id).toBe("justice-daily-advisory-tui");
  });

  it("registers the seven slash commands in a global layer, with palette entries and no overlap", async () => {
    const h = harness();
    await h.setup();
    expect(h.layer()?.mode).toBe("global");
    const cmds = h.layer()?.commands ?? [];
    expect(cmds.map((c) => c.slash?.name).sort()).toEqual([...ADVISORY_COMMAND_NAMES].sort());
    expect(new Set(cmds.map((c) => c.id)).size).toBe(7);
    expect(cmds).toHaveLength(7);
    for (const c of cmds) {
      expect(c.palette).toBe(true);
      expect(c.title).toBeTruthy();
    }
    const titleOf = (name: string): string | undefined => cmds.find((c) => c.slash?.name === name)?.title;
    expect(titleOf("justice-review")).toBe("Justice: Review digest (current session)");
    expect(titleOf("justice-review-project")).toBe("Justice: Review digest (project)");
    expect(titleOf("justice-review-raw")).toBe("Justice: Review raw (Project All, machine JSON, no descriptions)");
  });

  it("adds the S4 and Routing commands in a separate global layer and leaves the seven Daily commands untouched", async () => {
    const h = harness();
    await h.setup();
    expect(h.layers).toHaveLength(3);
    const names = h.layers.flatMap((l) => (l.commands ?? []).map((c) => c.slash?.name));
    expect(names.sort()).toEqual(
      [
        ...ADVISORY_COMMAND_NAMES,
        "justice-s4-on",
        "justice-s4-off",
        "justice-s4-status",
        "justice-s4-routing-on",
        "justice-s4-routing-off",
        "justice-s4-routing-status",
        "justice-run",
      ].sort(),
    );
    for (const l of h.layers) expect(l.mode).toBe("global");
    expect((h.layer()?.commands ?? []).map((c) => c.id)).toEqual(
      ADVISORY_COMMAND_NAMES.map((n) => `justice.advisory.${n}`),
    );
  });

  it.each(["justice-on", "justice-off"])("%s shows the server text in a Toast, not a Dialog", async (name) => {
    const h = harness();
    await h.setup();
    await h.command(name).run();
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.execute.mock.calls[0]?.[0]).toEqual({ command: name, sessionID: SID, directory: DIR });
    expect(h.execute.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ location: { directory: DIR } }));
    expect(h.toasts).toHaveLength(1);
    expect(h.toasts[0]?.message).toBe("justice server text");
    expect(h.dialogs).toHaveLength(0);
  });

  it.each(["justice-status", "justice-review", "justice-review-project", "justice-review-raw", "justice-report"])(
    "%s shows the full server text in a Dialog",
    async (name) => {
      const h = harness();
      await h.setup();
      await h.command(name).run();
      expect(h.dialogs).toHaveLength(1);
      expect(h.dialogs[0]?.message).toBe("justice server text");
      expect(h.toasts).toHaveLength(0);
    },
  );

  it("passes the server text through untouched (no summarising or rewriting)", async () => {
    const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
    const h = harness({ execute: async () => ({ outcome: "OK", text: long }) });
    await h.setup();
    await h.command("justice-report").run();
    // Long text is split into pages for the non-scrolling dialog, but never changed or shortened.
    const shown = [...h.confirms.map((c) => c.message), ...h.dialogs.map((d) => d.message)].join("\n");
    expect(shown).toBe(long);
  });

  it("does not display an RPC response after navigating to another session", async () => {
    let release: (value: unknown) => void = () => undefined;
    const h = harness({
      execute: () => new Promise((resolve) => (release = resolve)),
    });
    await h.setup();
    const pending = h.command("justice-status").run();
    h.setRoute({ type: "session", sessionID: "ses_other456" });
    release({ outcome: "OK", text: "response for original session" });
    await pending;
    expect(h.dialogs).toHaveLength(0);
    expect(h.toasts).toHaveLength(0);
  });

  it("only ever uses client.rpc (never prompt, synthetic or any other client API)", async () => {
    const h = harness();
    await h.setup();
    for (const name of ADVISORY_COMMAND_NAMES) await h.command(name).run();
    expect(new Set(h.accessed)).toEqual(new Set(["rpc"]));
    expect(h.rpcFactory).toHaveBeenCalledWith(ADVISORY_RPC_DEFINITION);
  });

  describe("pre-prompt opt-in from the home screen", () => {
    const home = { type: "home" } as const;

    it("creates an empty session, navigates to it BEFORE the ON RPC, then shows the ON result", async () => {
      const h = harness({ route: home });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.create).toHaveBeenCalledWith({ location: { directory: DIR } });
      expect(h.execute.mock.calls[0]?.[0]).toEqual({
        command: "justice-on",
        sessionID: "ses_new1",
        directory: DIR,
      });
      expect(h.execute.mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({ location: { directory: DIR } }),
      );
      expect(h.navigate).toHaveBeenCalledWith({ type: "session", sessionID: "ses_new1" });
      expect(h.order).toEqual(["navigate", "rpc"]);
      expect(h.toasts[0]?.message).toBe("justice server text (session ses_new1)");
      expect(h.dialogs).toHaveLength(0);
    });

    it.each(["justice-off", "justice-status", "justice-review", "justice-review-project", "justice-review-raw", "justice-report"])(
      "%s creates no session and states there is no target",
      async (name) => {
        const h = harness({ route: home });
        await h.setup();
        await h.command(name).run();
        expect(h.create).not.toHaveBeenCalled();
        expect(h.execute).not.toHaveBeenCalled();
        expect(h.navigate).not.toHaveBeenCalled();
        const text = [...h.toasts.map((t) => t.message), ...h.dialogs.map((d) => d.message)].join();
        expect(text).toContain("no target session");
        expect(text).not.toMatch(/no (gaps|issues|problems)/iu);
      },
    );

    it("reports a create failure without calling RPC or navigating", async () => {
      const h = harness({ route: home, create: async () => Promise.reject(new Error("/home/u/x")) });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.dialogs[0]?.message).toContain("Creating an empty session failed");
      // The create call may fail after the Host created the session: never assert that none exists.
      expect(h.dialogs[0]?.message).not.toContain("no session was created");
      expect(h.dialogs[0]?.message).toContain("unknown");
      expect(h.dialogs[0]?.message).toContain("not attempted");
      expect(JSON.stringify(h.dialogs)).not.toContain("/home/u");
      expect(h.toasts).toHaveLength(0);
    });

    it("does not opt in a session whose location differs", async () => {
      const h = harness({
        route: home,
        create: async () => ({ id: "ses_new1", location: { directory: "/elsewhere" } }),
      });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.dialogs[0]?.message).toContain("ses_new1");
      expect(h.dialogs[0]?.message).toContain("not turned ON");
    });

    it.each([[{}], [null], [{ id: "bad id!", location: { directory: DIR } }]])(
      "does not opt in an unidentifiable create result %#",
      async (value) => {
        const h = harness({ route: home, create: async () => value });
        await h.setup();
        await h.command("justice-on").run();
        expect(h.execute).not.toHaveBeenCalled();
        expect(h.dialogs).toHaveLength(1);
      },
    );

    it("reports created-but-not-ON (REJECTED) with the session id and still navigates", async () => {
      const h = harness({
        route: home,
        execute: async () => ({ outcome: "REJECTED", text: "rejected text" }),
      });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.navigate).toHaveBeenCalledTimes(1);
      expect(h.dialogs[0]?.message).toContain("ses_new1");
      expect(h.dialogs[0]?.message).toContain("ON is not established");
      expect(h.toasts).toHaveLength(0);
    });

    it("does not claim OFF or ON when the RPC result is unknown", async () => {
      const h = harness({ route: home, execute: async () => Promise.reject(new Error("timeout")) });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.dialogs[0]?.message).toContain("could not be confirmed");
      expect(h.dialogs[0]?.message).toContain("ses_new1");
      expect(h.dialogs[0]?.message).not.toMatch(/is OFF/u);
      expect(h.toasts).toHaveLength(0);
      expect(h.navigate).toHaveBeenCalledTimes(1);
    });

    it("does not call the ON RPC when navigation fails (created, not ON, nothing deleted)", async () => {
      const h = harness({ route: home, navigateError: true });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.dialogs[0]?.message).toContain("ses_new1");
      expect(h.dialogs[0]?.message).toContain("navigation failed");
      expect(h.dialogs[0]?.message).toContain("not turned ON");
      expect(h.toasts).toHaveLength(0);
    });

    it("ignores a repeated home /justice-on while one is in flight", async () => {
      let release: (v: unknown) => void = () => undefined;
      const h = harness({ route: home, create: () => new Promise((r) => (release = r)) });
      await h.setup();
      const first = h.command("justice-on").run();
      await h.command("justice-on").run();
      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.toasts.some((t) => t.variant === "warning")).toBe(true);
      release({ id: "ses_new1", location: { directory: DIR } });
      await first;
      expect(h.execute).toHaveBeenCalledTimes(1);
    });

    describe("session exclusion after the home /justice-on navigated (F-001)", () => {
      const pendingRpc = (): { execute: () => Promise<unknown>; release: (v: unknown) => void; fail: () => void } => {
        let release: (v: unknown) => void = () => undefined;
        let fail: () => void = () => undefined;
        const promise = new Promise<unknown>((res, rej) => {
          release = res;
          fail = (): void => rej(new Error("timeout"));
        });
        let calls = 0;
        // Only the first RPC (the home ON) is held back; any further RPC answers at once.
        const execute = (): Promise<unknown> => {
          calls += 1;
          return calls === 1 ? promise : Promise.resolve({ outcome: "OK", text: "later" });
        };
        return { execute, release, fail };
      };
      const startHomeOn = async (
        o: Parameters<typeof harness>[0] = {},
      ): Promise<{ h: ReturnType<typeof harness>; run: Promise<void>; cleanup: (() => void | Promise<void>) | void }> => {
        const h = harness({ route: home, ...o });
        const cleanup = await h.setup();
        const run = h.command("justice-on").run();
        // create resolved -> navigate -> RPC started (all microtasks; no timers involved)
        for (let i = 0; i < 20 && h.execute.mock.calls.length === 0; i += 1) await Promise.resolve();
        return { h, run, cleanup };
      };

      it("a repeated /justice-on in the created session does not start a second RPC while ON is pending", async () => {
        const rpc = pendingRpc();
        const { h, run } = await startHomeOn({ execute: rpc.execute });
        expect(h.execute).toHaveBeenCalledTimes(1);
        await h.command("justice-on").run();
        expect(h.execute).toHaveBeenCalledTimes(1);
        expect(h.toasts.some((t) => t.variant === "warning" && /already running/u.test(t.message))).toBe(true);
        rpc.release({ outcome: "OK", text: "ON" });
        await run;
      });

      it.each(["justice-off", "justice-status", "justice-review", "justice-review-project", "justice-review-raw", "justice-report"] as const)(
        "%s in the created session follows the existing exclusion while ON is pending",
        async (name) => {
          const rpc = pendingRpc();
          const { h, run } = await startHomeOn({ execute: rpc.execute });
          await h.command(name).run();
          expect(h.execute).toHaveBeenCalledTimes(1);
          expect(h.toasts.some((t) => t.variant === "warning" && /already running/u.test(t.message))).toBe(true);
          rpc.release({ outcome: "OK", text: "ON" });
          await run;
        },
      );

      it("releases the session after the ON RPC completes so the session accepts commands again", async () => {
        const rpc = pendingRpc();
        const { h, run } = await startHomeOn({ execute: rpc.execute });
        rpc.release({ outcome: "OK", text: "ON" });
        await run;
        await h.command("justice-status").run();
        expect(h.execute).toHaveBeenCalledTimes(2);
      });

      it("releases the session after an RPC failure or timeout", async () => {
        const rpc = pendingRpc();
        const { h, run } = await startHomeOn({ execute: rpc.execute });
        rpc.fail();
        await run;
        await h.command("justice-status").run();
        expect(h.execute).toHaveBeenCalledTimes(2);
      });

      it("does not leave the session locked when navigation fails (ON is not attempted)", async () => {
        const h = harness({ route: home, navigateError: true });
        await h.setup();
        await h.command("justice-on").run();
        expect(h.execute).not.toHaveBeenCalled();
        h.setRoute({ type: "session", sessionID: "ses_new1" });
        await h.command("justice-status").run();
        expect(h.execute).toHaveBeenCalledTimes(1);
      });

      it("does not leave the session locked when the guard aborts before navigation", async () => {
        let release: (v: unknown) => void = () => undefined;
        const h = harness({ route: home, create: () => new Promise((r) => (release = r)) });
        await h.setup();
        const run = h.command("justice-on").run();
        h.setRoute({ type: "session", sessionID: "ses_other456" });
        release({ id: "ses_new1", location: { directory: DIR } });
        await run;
        h.setRoute({ type: "session", sessionID: "ses_new1" });
        await h.command("justice-status").run();
        expect(h.execute).toHaveBeenCalledTimes(1);
      });

      it("shows nothing and sends no further RPC after dispose while ON is pending", async () => {
        const rpc = pendingRpc();
        const { h, run, cleanup } = await startHomeOn({ execute: rpc.execute });
        if (typeof cleanup === "function") await cleanup();
        rpc.release({ outcome: "OK", text: "ON" });
        await run;
        expect(h.execute).toHaveBeenCalledTimes(1);
        expect(h.toasts).toHaveLength(0);
        expect(h.dialogs).toHaveLength(0);
      });

      it("does not block commands in another session while ON is pending", async () => {
        const rpc = pendingRpc();
        const { h, run } = await startHomeOn({ execute: rpc.execute });
        h.setRoute({ type: "session", sessionID: "ses_other456" });
        await h.command("justice-status").run();
        expect(h.execute).toHaveBeenCalledTimes(2);
        rpc.release({ outcome: "OK", text: "ON" });
        await run;
      });

      it("keeps the home-screen double-run guard while the session is still being created", async () => {
        let release: (v: unknown) => void = () => undefined;
        const h = harness({ route: home, create: () => new Promise((r) => (release = r)) });
        await h.setup();
        const first = h.command("justice-on").run();
        await h.command("justice-on").run();
        expect(h.create).toHaveBeenCalledTimes(1);
        release({ id: "ses_new1", location: { directory: DIR } });
        await first;
        expect(h.execute).toHaveBeenCalledTimes(1);
      });
    });

    describe("guards between session creation and navigation", () => {
      const created = { id: "ses_new1", location: { directory: DIR } };
      const waitForCreate = (): { promise: Promise<unknown>; release: () => void } => {
        let release: () => void = () => undefined;
        const promise = new Promise<unknown>((r) => {
          release = (): void => r(created);
        });
        return { promise, release };
      };

      it.each([
        ["another session", { type: "session", sessionID: "ses_other456" }],
        ["a plugin page", { type: "plugin" }],
      ])("does not navigate or turn ON when the user moved to %s during creation", async (_n, next) => {
        const gate = waitForCreate();
        const h = harness({ route: home, create: () => gate.promise });
        await h.setup();
        const run = h.command("justice-on").run();
        h.setRoute(next);
        gate.release();
        await run;
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.execute).not.toHaveBeenCalled();
        const notice = h.toasts.find((t) => t.message.includes("ses_new1"));
        expect(notice?.variant).toBe("warning");
        expect(notice?.message).toMatch(/left untouched|not turned ON/u);
      });

      it("does not navigate or turn ON when the location changed during creation", async () => {
        const gate = waitForCreate();
        const h = harness({ route: home, create: () => gate.promise });
        await h.setup();
        const run = h.command("justice-on").run();
        h.setLocation({ directory: "/elsewhere" });
        gate.release();
        await run;
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.execute).not.toHaveBeenCalled();
        expect(h.toasts.some((t) => t.message.includes("ses_new1") && t.variant === "warning")).toBe(true);
      });

      it("does not navigate or turn ON when the location became unavailable during creation", async () => {
        const gate = waitForCreate();
        const h = harness({ route: home, create: () => gate.promise });
        await h.setup();
        const run = h.command("justice-on").run();
        h.setLocation(undefined);
        gate.release();
        await run;
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.execute).not.toHaveBeenCalled();
      });

      it("shows nothing after dispose and never deletes the created session", async () => {
        const gate = waitForCreate();
        const h = harness({ route: home, create: () => gate.promise });
        const cleanup = await h.setup();
        const run = h.command("justice-on").run();
        h.setRoute({ type: "session", sessionID: "ses_other456" });
        if (typeof cleanup === "function") await cleanup();
        gate.release();
        await run;
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.execute).not.toHaveBeenCalled();
        expect(h.toasts).toHaveLength(0);
      });
    });

    it("still shows the ON result (with the session id) when the user moved to another session while waiting", async () => {
      let release: (v: unknown) => void = () => undefined;
      const h = harness({ route: home, execute: () => new Promise((r) => (release = r)) });
      await h.setup();
      const pending = h.command("justice-on").run();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      h.setRoute({ type: "session", sessionID: "ses_other456" });
      release({ outcome: "OK", text: "on text" });
      await pending;
      const shown = [...h.toasts.map((t) => t.message), ...h.dialogs.map((d) => d.message)].join("\n");
      expect(shown).toContain("on text");
      expect(shown).toContain("ses_new1");
    });

    it("shows nothing after cleanup, but has already navigated before the RPC", async () => {
      let release: (v: unknown) => void = () => undefined;
      const h = harness({ route: home, execute: () => new Promise((r) => (release = r)) });
      const cleanup = await h.setup();
      const pending = h.command("justice-on").run();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      if (typeof cleanup === "function") await cleanup();
      release({ outcome: "OK", text: "late" });
      await pending;
      expect(h.order).toEqual(["navigate", "rpc"]);
      expect(h.toasts).toHaveLength(0);
      expect(h.dialogs).toHaveLength(0);
    });

    it("does not navigate when disposed right after the session was created", async () => {
      let release: (v: unknown) => void = () => undefined;
      const h = harness({ route: home, create: () => new Promise((r) => (release = r)) });
      const cleanup = await h.setup();
      const pending = h.command("justice-on").run();
      if (typeof cleanup === "function") await cleanup();
      release({ id: "ses_new1", location: { directory: DIR } });
      await pending;
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.execute).not.toHaveBeenCalled();
    });

    it("requires a location directory and never creates a session without one", async () => {
      const h = harness({ route: home, location: undefined });
      await h.setup();
      await h.command("justice-on").run();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.dialogs[0]?.message).toBe(ADVISORY_RPC_UNAVAILABLE_TEXT);
    });

    it("uses only client.session.create and client.rpc (no prompt or synthetic API)", async () => {
      const h = harness({ route: home });
      await h.setup();
      await h.command("justice-on").run();
      expect(new Set(h.accessed)).toEqual(new Set(["rpc", "session"]));
    });
  });

  it("keeps existing-session /justice-on from creating a session", async () => {
    const h = harness();
    await h.setup();
    await h.command("justice-on").run();
    expect(h.create).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("does not call the server for a session route without a session id", async () => {
    const h = harness({ route: { type: "session" } });
    await h.setup();
    await h.command("justice-on").run();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.toasts[0]?.message).toBe("Justice: open a session first (no session is selected).");
    expect(h.toasts[0]?.variant).toBe("warning");
  });

  it("does not call the server without a location directory", async () => {
    const h = harness({ location: undefined });
    await h.setup();
    await h.command("justice-status").run();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.dialogs[0]?.message).toBe(ADVISORY_RPC_UNAVAILABLE_TEXT);
  });

  it("does not call the server with an empty location directory", async () => {
    const h = harness({ location: { directory: "" } });
    await h.setup();
    await h.command("justice-status").run();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.dialogs[0]?.message).toBe(ADVISORY_RPC_UNAVAILABLE_TEXT);
  });

  it("shows a fixed UNAVAILABLE dialog when reading the current route throws", async () => {
    const h = harness({ routerError: new Error("route secret") });
    await h.setup();
    await h.command("justice-status").run();
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toBe(ADVISORY_RPC_UNAVAILABLE_TEXT);
    expect(JSON.stringify(h.dialogs)).not.toContain("route secret");
  });

  it.each([
    ["rejects", async () => Promise.reject(new Error("rpc.unavailable /home/u/secret"))],
    ["returns a malformed response", async () => ({ nope: true })],
    ["returns a non-object", async () => "text"],
  ])("shows a fixed UNAVAILABLE text when the RPC %s (no fallback, no leaked error)", async (_n, execute) => {
    const h = harness({ execute });
    await h.setup();
    await h.command("justice-status").run();
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toBe(ADVISORY_RPC_UNAVAILABLE_TEXT);
    expect(JSON.stringify(h.dialogs)).not.toContain("/home/u");
  });

  it("shows REJECTED and UNAVAILABLE outcomes of on/off in a Dialog so the text is never cut off", async () => {
    const h = harness({ execute: async () => ({ outcome: "REJECTED", text: "rejected text" }) });
    await h.setup();
    await h.command("justice-on").run();
    expect(h.dialogs[0]?.message).toBe("rejected text");
  });

  it("passes a timeout signal to the RPC call", async () => {
    const h = harness();
    await h.setup();
    await h.command("justice-status").run();
    const options = h.execute.mock.calls[0]?.[1];
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("ignores a repeated invocation for the same session while one is in flight", async () => {
    let release: (v: unknown) => void = () => undefined;
    const h = harness({ execute: () => new Promise((r) => (release = r)) });
    await h.setup();
    const first = h.command("justice-on").run();
    await h.command("justice-on").run();
    await h.command("justice-off").run();
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.toasts.some((t) => t.variant === "warning")).toBe(true);
    release({ outcome: "OK", text: "done" });
    await first;
    void h.command("justice-off").run(); // the lock was released; this one reaches the server again
    expect(h.execute).toHaveBeenCalledTimes(2);
  });

  it("shows nothing after cleanup", async () => {
    let release: (v: unknown) => void = () => undefined;
    const h = harness({ execute: () => new Promise((r) => (release = r)) });
    const cleanup = await h.setup();
    const pending = h.command("justice-status").run();
    if (typeof cleanup === "function") await cleanup();
    release({ outcome: "OK", text: "late" });
    await pending;
    expect(h.dialogs).toHaveLength(0);
    expect(h.toasts).toHaveLength(0);
  });

  it("does not show a successful toast when the response arrives after cleanup", async () => {
    const h = harness();
    const cleanup = await h.setup();
    const pending = h.command("justice-on").run();
    if (typeof cleanup === "function") cleanup();
    await pending;
    expect(h.toasts).toHaveLength(0);
  });
});

describe("existing session /justice-on", () => {
  it("never creates a session or navigates", async () => {
    const h = harness();
    await h.setup();
    await h.command("justice-on").run();
    expect(h.create).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe("paginateForDialog", () => {
  const text = [
    "title line",
    "[GAP-01] OBSERVED_GAP - Scope",
    "  expected: " + "x".repeat(120),
    "[GAP-02] EVIDENCE_MISSING - Deliverable",
    "  observed: " + "y".repeat(120),
    "[GAP-03] NOT_EVALUATED - AC",
    "  observed: z",
    "reasons=NONE",
  ].join("\n");

  const compact = (value: string): string => value.replace(/\s+/gu, "");
  /** Drops the continuation headings the paginator may add, then compares ignoring whitespace/line breaks. */
  const content = (pages: readonly string[]): string =>
    compact(
      pages
        .join("\n")
        .split("\n")
        .filter((line) => !/ \(cont\.\)$/u.test(line))
        .join("\n"),
    );
  /** Internal estimate (chars / width), not the real rendering. */
  const rows = (page: string, width: number): number =>
    page.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0);
  const gapBlock = (id: string, cls: string, pathLen: number, paths: number): string =>
    [
      `[${id}] ${cls} - Scope deviation`,
      "  expected: Changes within the candidate plan scope",
      "  observed: Changes outside the candidate plan scope",
      `  paths: ${Array.from({ length: paths }, (_, i) => `${String(i)}/${"p".repeat(pathLen)}.ts`).join(", ")} (+3 more)`,
      "  reason: SCOPE_REASON_CODE",
      "  reference: docs/superpowers/plans/example-plan.md",
      "  advisory: Review the change and the candidate plan; not a proven authorization violation.",
    ].join("\n");

  it("preserves all content, in order, across pages and keeps each page within the budget", () => {
    const pages = paginateForDialog(text, 50, 8);
    expect(pages.length).toBeGreaterThan(1);
    expect(content(pages)).toBe(compact(text));
    for (const page of pages) expect(rows(page, 50)).toBeLessThanOrEqual(8);
  });
  it("does not start a page with an indented continuation line when its block fits a page", () => {
    for (const page of paginateForDialog(text, 50, 8)) {
      expect(page.split("\n")[0]?.startsWith("  ")).toBe(false);
    }
  });
  it.each([1, 2])("terminates with a tiny budget of %i and still keeps all content", (budget) => {
    const pages = paginateForDialog(text, 10, budget);
    expect(content(pages)).toBe(compact(text));
    for (const page of pages) expect(rows(page, 10)).toBeLessThanOrEqual(budget);
  });
  it("returns one page for short text and one empty page for empty text", () => {
    expect(paginateForDialog("short", 50, 8)).toEqual(["short"]);
    expect(paginateForDialog("", 50, 8)).toEqual([""]);
  });
  it.each([
    ["24-row terminal budget", 10],
    ["40-row terminal budget", 26],
  ])("splits a whole GAP block larger than the %s (5 paths of about 240 characters)", (_name, budget) => {
    const block = gapBlock("GAP-01", "OBSERVED_GAP", 240, 5);
    const full = ["Justice Daily Advisory report", block, gapBlock("GAP-02", "EVIDENCE_MISSING", 20, 1), "reasons=NONE"].join("\n");
    const pages = paginateForDialog(full, 100, budget);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(rows(page, 100)).toBeLessThanOrEqual(budget);
    expect(content(pages)).toBe(compact(full));
    const last = pages[pages.length - 1] ?? "";
    expect(last).toContain("reasons=NONE");
    for (const needle of ["GAP-01", "GAP-02", "SCOPE_REASON_CODE", "docs/superpowers/plans/example-plan.md", "not a proven authorization violation"])
      expect(pages.join("\n")).toContain(needle);
    for (let i = 0; i < 5; i += 1) expect(compact(pages.join("\n"))).toContain(`${String(i)}/${"p".repeat(240)}.ts`);
  });
  it("splits a single logical line larger than the page budget without dropping a character", () => {
    const line = "  paths: " + "q".repeat(1000);
    const pages = paginateForDialog(line, 50, 8);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(rows(page, 50)).toBeLessThanOrEqual(8);
    expect(content(pages)).toBe(compact(line));
  });
  it("labels the continuation of a split GAP block with its id and classification", () => {
    const pages = paginateForDialog(gapBlock("GAP-01", "OBSERVED_GAP", 240, 5), 100, 10);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]).toContain("[GAP-01] OBSERVED_GAP - Scope deviation");
    for (const page of pages.slice(1)) expect(page.split("\n")[0]).toBe("[GAP-01] OBSERVED_GAP (cont.)");
  });
  it("paginates Worktree continuation lines without loss and labels each continuation page", () => {
    const paths = Array.from({ length: 5 }, (_, i) => `src/${i}/${"p".repeat(36)}.ts`);
    const block = [
      "[GIT-WORKTREE-SCOPE]",
      "  observationUnit=GIT_WORKTREE",
      "  scope.state=EVALUATED comparison=OUTSIDE_SCOPE changedPathCount=8",
      "  createEvidence.state=EVALUATED",
      ...paths.map((path) => `  deltaObservedPath=${path}`),
      "  deltaObservedPathsOmitted=3",
      "  noDeltaObservedPaths=src/no-delta.ts",
      "  noDeltaObservedPathsOmitted=0",
      "  limits=Git path-set comparison only; no Session/Task/Agent/person attribution.",
    ].join("\n");

    const pages = paginateForDialog(block, 50, 6);

    expect(pages.length).toBeGreaterThan(1);
    expect(content(pages)).toBe(compact(block));
    expect(pages[0]?.split("\n")[0]).toBe("[GIT-WORKTREE-SCOPE]");
    for (const page of pages.slice(1)) {
      expect(page.split("\n")[0]).toBe("[GIT-WORKTREE-SCOPE] (cont.)");
    }
    for (const path of paths) expect(pages.join("\n")).toContain(path);
    expect(pages.join("\n")).toContain("deltaObservedPathsOmitted=3");
    expect(pages.join("\n")).toContain("noDeltaObservedPaths=src/no-delta.ts");
    for (const page of pages) expect(rows(page, 50)).toBeLessThanOrEqual(6);
  });
  it("splits for a narrow width", () => {
    const block = gapBlock("GAP-01", "OBSERVED_GAP", 30, 2);
    const pages = paginateForDialog(block, 20, 10);
    for (const page of pages) expect(rows(page, 20)).toBeLessThanOrEqual(10);
    expect(content(pages)).toBe(compact(block));
  });
});

describe("multi-page dialog display", () => {
  const long = Array.from({ length: 12 }, (_, i) => `[GAP-0${i}] X - c\n  detail ${"d".repeat(100)}`).join("\n");
  const reply = { outcome: "OK", text: long };

  it("walks the pages with confirm (Next/Close) and ends with an alert; all text is shown", async () => {
    const h = harness({ execute: async () => reply });
    await h.setup();
    await h.command("justice-report").run();
    expect(h.confirms.length).toBeGreaterThan(0);
    expect(h.confirms[0]?.title).toMatch(/\(1\/\d+\)/u);
    expect(h.confirms[0]?.label).toEqual({ confirm: "Next", cancel: "Close" });
    expect(h.dialogs).toHaveLength(1);
    const shown = [...h.confirms.map((c) => c.message), ...h.dialogs.map((d) => d.message)].join("\n");
    expect(shown).toBe(long);
  });
  it("widens the active dialog with dialog.set right after opening it", async () => {
    const h = harness({ execute: async () => reply });
    await h.setup();
    await h.command("justice-report").run();
    expect(h.dialogSets[0]).toEqual({ size: "xlarge" });
  });
  it("stops paging when the user closes (confirm not true)", async () => {
    const h = harness({ execute: async () => reply, confirmAnswers: [true, undefined] });
    await h.setup();
    await h.command("justice-report").run();
    expect(h.confirms).toHaveLength(2);
    expect(h.dialogs).toHaveLength(0);
  });
  it("degrades to a single alert with the full text when confirm is unavailable", async () => {
    const h = harness({ execute: async () => reply, noConfirm: true });
    await h.setup();
    await h.command("justice-report").run();
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toBe(long);
  });
  it("still displays when dialog.set throws or is missing", async () => {
    for (const o of [{ setError: true }, { noSet: true }]) {
      const h = harness({ execute: async () => ({ outcome: "OK", text: "short text" }), ...o });
      await h.setup();
      await h.command("justice-status").run();
      expect(h.dialogs[0]?.message).toBe("short text");
    }
  });
  it("uses renderer.height for the page budget when it is a number (taller terminal, fewer pages)", async () => {
    const small = harness({ execute: async () => reply, rendererHeight: 24 });
    await small.setup();
    await small.command("justice-report").run();
    const tall = harness({ execute: async () => reply, rendererHeight: 100 });
    await tall.setup();
    await tall.command("justice-report").run();
    expect(tall.confirms.length).toBeLessThan(small.confirms.length);
  });
  describe("dialogPageBudget", () => {
    it("reserves the dialog chrome and a top margin that grows with the terminal height", () => {
      for (let height = 40; height <= 200; height += 1) {
        const budget = dialogPageBudget(height);
        expect(Number.isInteger(budget)).toBe(true);
        expect(budget + 14 + Math.ceil(height / 4)).toBeLessThanOrEqual(height);
      }
    });
    it("is bounded, never below the minimum and never decreasing with height", () => {
      let previous = 0;
      for (let height = 1; height <= 300; height += 1) {
        const budget = dialogPageBudget(height);
        expect(budget).toBeGreaterThanOrEqual(6);
        expect(budget).toBeLessThanOrEqual(30);
        expect(budget).toBeGreaterThanOrEqual(previous);
        previous = budget;
      }
    });
  });
  it("uses renderer.width for the width estimate when it is a number (wider terminal, fewer pages)", async () => {
    const narrow = harness({ execute: async () => reply, rendererHeight: 40, rendererWidth: 60 });
    await narrow.setup();
    await narrow.command("justice-report").run();
    const wide = harness({ execute: async () => reply, rendererHeight: 40, rendererWidth: 400 });
    await wide.setup();
    await wide.command("justice-report").run();
    expect(wide.confirms.length).toBeLessThan(narrow.confirms.length);
  });
  it("shows a short status in a single alert without paging", async () => {
    const h = harness({ execute: async () => ({ outcome: "OK", text: "short status" }) });
    await h.setup();
    await h.command("justice-status").run();
    expect(h.confirms).toHaveLength(0);
    expect(h.dialogs[0]?.message).toBe("short status");
  });
  it("stops paging when the plugin is disposed between pages", async () => {
    const disposer: { run?: () => void | Promise<void> } = {};
    const h = harness({
      execute: async () => reply,
      onConfirm: (): void => {
        void disposer.run?.();
      },
    });
    const cleanup = await h.setup();
    if (typeof cleanup === "function") disposer.run = cleanup;
    await h.command("justice-report").run();
    expect(h.confirms).toHaveLength(1);
    expect(h.dialogs).toHaveLength(0);
  });
  it("stops paging after cleanup", async () => {
    let release: (v: unknown) => void = () => undefined;
    const h = harness({ execute: () => new Promise((r) => (release = r)) });
    const cleanup = await h.setup();
    const pending = h.command("justice-report").run();
    await Promise.resolve();
    if (typeof cleanup === "function") await cleanup();
    release(reply);
    await pending;
    expect(h.confirms).toHaveLength(0);
    expect(h.dialogs).toHaveLength(0);
  });
});
