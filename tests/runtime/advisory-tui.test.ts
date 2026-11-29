import { describe, expect, it, vi } from "vitest";
import {
  ADVISORY_COMMAND_NAMES,
  ADVISORY_RPC_DEFINITION,
  ADVISORY_RPC_UNAVAILABLE_TEXT,
} from "../../src/runtime/advisory-rpc";
import JusticeV2TuiEntry from "../../src/opencode-v2-tui";
import { createAdvisoryTuiPlugin, type AdvisoryTuiContext } from "../../src/runtime/advisory-tui";

type Cmd = Readonly<{
  id?: string;
  title?: string;
  palette?: true;
  slash?: { name: string };
  run: (input?: string) => void | false | Promise<void>;
}>;
type Layer = Readonly<{ mode?: string; commands?: readonly Cmd[] }>;

const SID = "ses_abc123";
const DIR = "/work/project";

function harness(
  opts: {
    route?: { type: string; sessionID?: string };
    location?: { directory?: unknown } | undefined;
    routerError?: Error;
    execute?: (input: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;
  } = {},
) {
  let layer: Layer | undefined;
  let route = opts.route ?? { type: "session", sessionID: SID };
  const toasts: Array<{ title?: string; message: string; variant?: string }> = [];
  const dialogs: Array<{ title: string; message: string }> = [];
  const accessed: string[] = [];
  const execute = vi.fn(
    opts.execute ??
      (async (): Promise<unknown> => ({ outcome: "OK", text: "justice server text" })),
  );
  const rpcFactory = vi.fn(() => ({ execute }));
  const client = new Proxy(
    { rpc: rpcFactory },
    {
      get(target, prop) {
        accessed.push(String(prop));
        return (target as Record<string | symbol, unknown>)[prop];
      },
    },
  );
  const ctx = {
    location: "location" in opts ? opts.location : { directory: DIR },
    client,
    keymap: { layer: (factory: () => Layer): void => void (layer = factory()) },
    ui: {
      router: {
        current: () => {
          if (opts.routerError !== undefined) throw opts.routerError;
          return route;
        },
      },
      toast: { show: (o: { title?: string; message: string; variant?: string }) => void toasts.push(o) },
      dialog: {
        alert: async (o: { title: string; message: string }): Promise<void> => void dialogs.push(o),
      },
    },
  } as unknown as AdvisoryTuiContext;
  const plugin = createAdvisoryTuiPlugin();
  const setup = async (): Promise<(() => void | Promise<void>) | void> => plugin.setup(ctx);
  const command = (name: string): Cmd => {
    const c = layer?.commands?.find((x) => x.slash?.name === name);
    if (c === undefined) throw new Error(`command ${name} not registered`);
    return c;
  };
  return {
    setup,
    command,
    layer: () => layer,
    toasts,
    dialogs,
    execute,
    rpcFactory,
    accessed,
    setRoute: (next: { type: string; sessionID?: string }): void => {
      route = next;
    },
  };
}

describe("Justice TUI plugin", () => {
  it("exports the TUI plugin entry", () => {
    expect(JusticeV2TuiEntry.id).toBe("justice-daily-advisory-tui");
  });

  it("registers the five slash commands in a global layer, with palette entries and no overlap", async () => {
    const h = harness();
    await h.setup();
    expect(h.layer()?.mode).toBe("global");
    const cmds = h.layer()?.commands ?? [];
    expect(cmds.map((c) => c.slash?.name).sort()).toEqual([...ADVISORY_COMMAND_NAMES].sort());
    expect(new Set(cmds.map((c) => c.id)).size).toBe(5);
    for (const c of cmds) {
      expect(c.palette).toBe(true);
      expect(c.title).toBeTruthy();
    }
  });

  it.each(["justice-on", "justice-off"])("%s shows the server text in a Toast, not a Dialog", async (name) => {
    const h = harness();
    await h.setup();
    await h.command(name).run();
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.execute.mock.calls[0]?.[0]).toEqual({ command: name, sessionID: SID, directory: DIR });
    expect(h.toasts).toHaveLength(1);
    expect(h.toasts[0]?.message).toBe("justice server text");
    expect(h.dialogs).toHaveLength(0);
  });

  it.each(["justice-status", "justice-review", "justice-report"])(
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
    expect(h.dialogs[0]?.message).toBe(long);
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

  it("does not call the server outside a session and says so", async () => {
    const h = harness({ route: { type: "home" } });
    await h.setup();
    await h.command("justice-on").run();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.toasts[0]?.variant).toBe("warning");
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
