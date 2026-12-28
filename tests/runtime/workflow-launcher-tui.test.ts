import { describe, expect, it, vi } from "vitest";
import { ADVISORY_RPC_DEFINITION } from "../../src/runtime/advisory-rpc";
import { S4_RPC_DEFINITION } from "../../src/runtime/s4-rpc";
import { createAdvisoryTuiPlugin, type AdvisoryTuiContext } from "../../src/runtime/advisory-tui";

type Cmd = Readonly<{
  id?: string;
  title?: string;
  palette?: true;
  slash?: { name: string; arguments?: true };
  run: (input?: string) => void | false | Promise<void>;
}>;
type Layer = Readonly<{ mode?: string; commands?: readonly Cmd[] }>;
type RpcOptions = { signal?: AbortSignal; location?: { directory: string } };
type PromptInput = { sessionID: string; text: string };
type PromptOptions = { signal?: AbortSignal };

const SID = "ses_abc123";
const NEW_SID = "ses_new1";
const OTHER_SID = "ses_other456";
const DIR = "/work/project";
const SENT_LINE = "Target prompt: sent once to this session";
const NOT_SENT_LINE =
  "Target prompt: not sent (the TUI saw the screen or the worktree location change before sending)";
const BUSY_TEXT = "Justice: a Justice command is already running for this session.";

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const OK = { outcome: "OK", text: "server text" };

function launcherHarness(
  opts: {
    route?: { type: string; sessionID?: string };
    location?: { directory?: unknown };
    daily?: (input: unknown, options?: RpcOptions) => Promise<unknown>;
    s4?: (input: unknown, options?: RpcOptions) => Promise<unknown>;
    prompt?: (input: PromptInput, options?: PromptOptions) => Promise<unknown>;
    create?: (input: unknown) => Promise<unknown>;
    navigateError?: boolean;
    noCreate?: boolean;
    noNavigate?: boolean;
    onNavigate?: (sessionID: string) => void;
    noPrompt?: boolean;
    confirm?: () => Promise<boolean>;
  } = {},
) {
  const layers: Layer[] = [];
  let route = opts.route ?? { type: "session", sessionID: SID };
  let location: { directory?: unknown } | undefined = opts.location ?? { directory: DIR };
  const toasts: Array<{ title?: string; message: string; variant?: string }> = [];
  const dialogs: Array<{ title: string; message: string }> = [];
  const accessed: string[] = [];
  const sessionAccessed: string[] = [];
  const order: string[] = [];
  const daily = vi.fn((input: unknown, options?: RpcOptions): Promise<unknown> => {
    order.push("daily");
    return (opts.daily ?? (async () => OK))(input, options);
  });
  const s4 = vi.fn((input: unknown, options?: RpcOptions): Promise<unknown> => {
    order.push("s4");
    return (opts.s4 ?? (async () => OK))(input, options);
  });
  const prompt = vi.fn((input: PromptInput, options?: PromptOptions): Promise<unknown> => {
    order.push("prompt");
    return (opts.prompt ?? (async () => ({})))(input, options);
  });
  const create = vi.fn((input: unknown): Promise<unknown> => {
    order.push("create");
    return (opts.create ?? (async () => ({ id: NEW_SID, location: { directory: DIR } })))(input);
  });
  const navigate = vi.fn((d: { sessionID: string }): void => {
    order.push("navigate");
    if (opts.navigateError === true) throw new Error("nav fail");
    route = { type: "session", sessionID: d.sessionID };
    opts.onNavigate?.(d.sessionID);
  });
  const rpcFactory = (def: { id: string }): { execute: typeof daily } => {
    if (def.id === ADVISORY_RPC_DEFINITION.id) return { execute: daily };
    if (def.id === S4_RPC_DEFINITION.id) return { execute: s4 };
    throw new Error(`unexpected rpc ${def.id}`);
  };
  const session = new Proxy(
    {
      ...(opts.noCreate === true ? {} : { create }),
      ...(opts.noPrompt === true ? {} : { prompt }),
    },
    {
      get(target, prop) {
        sessionAccessed.push(String(prop));
        return (target as Record<string | symbol, unknown>)[prop];
      },
    },
  );
  const client = new Proxy(
    { rpc: rpcFactory, session },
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
        ...(opts.noNavigate === true ? {} : { navigate }),
        current: () => route,
      },
      toast: { show: (o: { title?: string; message: string; variant?: string }) => void toasts.push(o) },
      dialog: {
        alert: async (o: { title: string; message: string }): Promise<void> => void dialogs.push(o),
        confirm: async (): Promise<boolean> => opts.confirm?.() ?? true,
        set: (): void => undefined,
      },
    },
  } as unknown as AdvisoryTuiContext;
  const plugin = createAdvisoryTuiPlugin();
  const setup = (): (() => void) => plugin.setup(ctx);
  const command = (name: string): Cmd => {
    const c = layers.flatMap((l) => [...(l.commands ?? [])]).find((x) => x.slash?.name === name);
    if (c === undefined) throw new Error(`command ${name} not registered`);
    return c;
  };
  return {
    setup,
    command,
    layers,
    toasts,
    dialogs,
    order,
    daily,
    s4,
    prompt,
    create,
    navigate,
    accessed,
    sessionAccessed,
    setRoute: (next: { type: string; sessionID?: string }): void => {
      route = next;
    },
    setLocation: (next: { directory?: unknown } | undefined): void => {
      location = next;
    },
  };
}

describe("/justice-run in an existing session", () => {
  it("sends a multiline target verbatim exactly once", async () => {
    const target = "# Task\r\n\n- preserve\tformatting";
    const h = launcherHarness();
    h.setup();

    await h.command("justice-run").run(target);

    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.prompt).toHaveBeenCalledWith({ sessionID: SID, text: target }, expect.anything());
  });

  it("invalidates an earlier paged S4 STATUS view when launcher S4 ON starts", async () => {
    const confirmation = deferred<boolean>();
    let confirmationCount = 0;
    const h = launcherHarness({
      s4: async (input) =>
        (input as { command: string }).command === "justice-s4-status"
          ? { outcome: "OK", text: "status ".repeat(1000) }
          : OK,
      confirm: async () => {
        confirmationCount += 1;
        return confirmation.promise;
      },
    });
    h.setup();

    const status = h.command("justice-s4-status").run();
    await tick();
    expect(confirmationCount).toBe(1);

    await h.command("justice-run").run("start work");
    confirmation.resolve(true);
    await status;

    expect(confirmationCount).toBe(1);
  });

  it("registers justice-run with arguments, in its own global layer, without a palette entry", async () => {
    const h = launcherHarness();
    h.setup();
    const layer = h.layers.find((l) => l.commands?.some((c) => c.slash?.name === "justice-run"));
    expect(layer?.mode).toBe("global");
    expect(layer?.commands).toHaveLength(1);
    const cmd = h.command("justice-run");
    expect(cmd.slash).toEqual({ name: "justice-run", arguments: true });
    expect(cmd.palette).toBeUndefined();
    expect(cmd.id).toBe("justice.launcher.justice-run");
  });

  it("turns Daily then S4 ON for the current session and sends exactly one prompt to it", async () => {
    const h = launcherHarness();
    h.setup();
    await h.command("justice-run").run("https://github.com/o/r/issues/1");
    expect(h.order).toEqual(["daily", "s4", "prompt"]);
    expect(h.daily.mock.calls[0]?.[0]).toEqual({ command: "justice-on", sessionID: SID, directory: DIR });
    expect(h.s4.mock.calls[0]?.[0]).toEqual({ command: "justice-s4-on", sessionID: SID, directory: DIR });
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.prompt.mock.calls[0]?.[0]).toEqual({
      sessionID: SID,
      text: "https://github.com/o/r/issues/1",
    });
    expect(h.prompt.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(SENT_LINE);
    expect(h.dialogs.at(-1)?.message).toContain("Daily Advisory ON: established");
    expect(h.dialogs.at(-1)?.message).toContain("S4 Advisory ON: established");
  });

  it.each([
    "Develop a JSON diff CLI with the Python standard library.",
    "失敗しているテストの原因を調査し、修正してください。",
    "Investigate how the cache is invalidated; do not change anything.",
    "Start with brainstorming, then design the CLI.",
  ])("sends only the owner's text, with no attached skill, stage or agent: %s", async (target) => {
    const h = launcherHarness();
    h.setup();
    await h.command("justice-run").run(target);
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.prompt.mock.calls[0]?.[0]).toStrictEqual({ sessionID: SID, text: target });
  });

  it("succeeds on a Host that has no skills at all", async () => {
    const h = launcherHarness({
      prompt: async (input: object) => {
        if ("skills" in input) throw { _tag: "InvalidRequestError", message: "Skill not found" };
        return {};
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.dialogs.at(-1)?.message).toContain(SENT_LINE);
  });

  it("never sends an S4 Routing command", async () => {
    const h = launcherHarness();
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.s4.mock.calls.map((call) => (call[0] as { command: string }).command)).toEqual(["justice-s4-on"]);
  });

  it.each(["a\nb", "a\r\nb", "a\rb"])(
    "sends a multi-line target intact exactly once: %j",
    async (target) => {
      for (const route of [{ type: "session", sessionID: SID }, { type: "home" }]) {
        const h = launcherHarness({ route });
        h.setup();
        await h.command("justice-run").run(target);
        const sessionID = route.type === "home" ? NEW_SID : SID;
        expect(h.prompt).toHaveBeenCalledTimes(1);
        expect(h.prompt.mock.calls[0]?.[0]).toStrictEqual({ sessionID, text: target });
      }
    },
  );

  it("rejects a missing argument (palette or programmatic dispatch) with zero calls", async () => {
    const h = launcherHarness({ route: { type: "home" } });
    h.setup();
    await h.command("justice-run").run(undefined);
    expect(h.order).toEqual([]);
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toContain("(reason: EMPTY)");
  });

  it("does not create or send when the current route is not a session or Home", async () => {
    const h = launcherHarness({ route: { type: "other" } });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual([]);
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.toasts.at(-1)?.message).toContain("no session is selected");
  });

  it("does not create or send when no worktree directory is available", async () => {
    const h = launcherHarness({ location: { directory: undefined } });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual([]);
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toContain("Justice Daily Advisory: UNAVAILABLE");
  });

  it("sends nothing when the user moved to another session before sending", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ s4: () => s4.promise });
    h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    h.setRoute({ type: "session", sessionID: OTHER_SID });
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(NOT_SENT_LINE);
  });

  it("sends nothing when the worktree location changed before sending, even on the same session screen", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ s4: () => s4.promise });
    h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    h.setLocation({ directory: "/work/other-worktree" });
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(NOT_SENT_LINE);
  });

  it("sends nothing when the user went Home before sending", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ s4: () => s4.promise });
    h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    h.setRoute({ type: "home" });
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(NOT_SENT_LINE);
  });

  it("continues to send when Daily or S4 is REJECTED, UNAVAILABLE or throws, and reports each step", async () => {
    const h = launcherHarness({
      daily: async () => ({ outcome: "REJECTED", text: "x" }),
      s4: async () => {
        throw new Error("boom");
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).toHaveBeenCalledTimes(1);
    const text = h.dialogs.at(-1)?.message ?? "";
    expect(text).toContain("Daily Advisory ON: not established (continued)");
    expect(text).toContain("S4 Advisory ON: unknown, not confirmed (continued)");
    expect(text).toContain(SENT_LINE);
    const h2 = launcherHarness({ daily: async () => ({ outcome: "UNAVAILABLE", text: "x" }) });
    h2.setup();
    await h2.command("justice-run").run("t");
    expect(h2.prompt).toHaveBeenCalledTimes(1);
    expect(h2.dialogs.at(-1)?.message).toContain("Daily Advisory ON: not established (continued)");
  });

  it("continues to send when the Daily RPC throws and reports its state as unknown", async () => {
    const h = launcherHarness({
      daily: async () => {
        throw new Error("daily transport failure");
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.dialogs.at(-1)?.message).toContain("Daily Advisory ON: unknown, not confirmed (continued)");
    expect(h.dialogs.at(-1)?.message).toContain(SENT_LINE);
    expect(h.dialogs.at(-1)?.message).not.toContain("daily transport failure");
  });

  it("reports a typed Host error as send failed and never retries or uses session.command", async () => {
    const h = launcherHarness({
      prompt: async () => {
        throw { _tag: "InvalidRequestError", message: "Skill not found: some-skill" };
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.sessionAccessed).not.toContain("command");
    const text = h.dialogs.at(-1)?.message ?? "";
    expect(text).toContain("send failed (InvalidRequestError)");
    expect(text).not.toContain("Skill not found");
  });

  it("reports SkillLoadError as send failed without retry", async () => {
    const h = launcherHarness({
      prompt: async () => {
        throw { _tag: "SkillLoadError", message: "raw /home/u/secret failure" };
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.sessionAccessed).not.toContain("command");
    const text = h.dialogs.at(-1)?.message ?? "";
    expect(text).toContain("send failed (SkillLoadError)");
    expect(text).not.toContain("secret");
  });

  it("reports a transport timeout as unknown and never resends", async () => {
    const transport = Object.assign(new Error("Transport: The operation timed out."), {
      name: "ClientError",
      reason: "Transport",
    });
    const h = launcherHarness({
      prompt: async () => {
        throw transport;
      },
    });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).toHaveBeenCalledTimes(1);
    const text = h.dialogs.at(-1)?.message ?? "";
    expect(text).toContain("result unknown");
    expect(text).toContain("not resent");
    expect(text).not.toContain("Transport");
  });

  it("holds both exclusion sets until the send settles", async () => {
    const prompt = deferred<unknown>();
    const h = launcherHarness({ prompt: () => prompt.promise });
    h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    expect(h.prompt).toHaveBeenCalledTimes(1);
    await h.command("justice-on").run();
    await h.command("justice-s4-on").run();
    await h.command("justice-run").run("second");
    expect(h.toasts.map((t) => t.message)).toEqual([
      BUSY_TEXT,
      "Justice S4 Advisory: an S4 command is already running for this session.",
      BUSY_TEXT,
    ]);
    expect(h.order).toEqual(["daily", "s4", "prompt"]);
    prompt.resolve({});
    await p;
    await h.command("justice-on").run();
    expect(h.daily).toHaveBeenCalledTimes(2);
    await h.command("justice-s4-on").run();
    expect(h.s4).toHaveBeenCalledTimes(2);
  });

  it("never releases a lock another command holds", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ s4: () => s4.promise });
    h.setup();
    const pending = h.command("justice-s4-on").run();
    await tick();
    expect(h.s4).toHaveBeenCalledTimes(1);
    await h.command("justice-run").run("t");
    expect(h.toasts.at(-1)?.message).toBe(BUSY_TEXT);
    expect(h.daily).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    await h.command("justice-s4-on").run();
    expect(h.s4).toHaveBeenCalledTimes(1);
    s4.resolve(OK);
    await pending;
    await h.command("justice-s4-on").run();
    expect(h.s4).toHaveBeenCalledTimes(2);
  });

  it("does not send after dispose while an ON RPC is pending, and shows nothing", async () => {
    const daily = deferred<unknown>();
    const h = launcherHarness({ daily: () => daily.promise });
    const dispose = h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    dispose();
    daily.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs).toEqual([]);
    expect(h.toasts).toEqual([]);
  });

  it("does not send after dispose while the S4 RPC is pending, and shows nothing", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ s4: () => s4.promise });
    const dispose = h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    expect(h.daily).toHaveBeenCalledTimes(1);
    expect(h.s4).toHaveBeenCalledTimes(1);
    dispose();
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs).toEqual([]);
    expect(h.toasts).toEqual([]);
  });

  it("shows nothing and never resends when disposed while the prompt is pending", async () => {
    const prompt = deferred<unknown>();
    const h = launcherHarness({ prompt: () => prompt.promise });
    const dispose = h.setup();
    const p = h.command("justice-run").run("t");
    await tick();
    expect(h.prompt).toHaveBeenCalledTimes(1);
    dispose();
    prompt.reject(Object.assign(new Error("late"), { name: "ClientError" }));
    await p;
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.dialogs).toEqual([]);
    expect(h.toasts).toEqual([]);
  });

  it("uses only client.rpc and client.session.prompt in an existing session", async () => {
    const h = launcherHarness();
    h.setup();
    h.accessed.length = 0;
    h.sessionAccessed.length = 0;
    await h.command("justice-run").run("t");
    expect(new Set(h.accessed)).toEqual(new Set(["rpc", "session"]));
    expect(new Set(h.sessionAccessed)).toEqual(new Set(["prompt"]));
  });

  it("without session.prompt reports a send failure and makes no call", async () => {
    const h = launcherHarness({ noPrompt: true });
    h.setup();
    await h.command("justice-run").run("t");
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain("send failed (PROMPT_UNAVAILABLE)");
  });
});

describe("/justice-run input validation side effects", () => {
  it.each([
    { route: "session", target: "x".repeat(10_001) },
    { route: "home", target: "x".repeat(10_001) },
    { route: "session", target: "valid\u0000invalid" },
    { route: "home", target: "valid\u0000invalid" },
  ])("rejects invalid input from $route before any side effect", async ({ route, target }) => {
    const h = launcherHarness({
      route: route === "home" ? { type: "home" } : { type: "session", sessionID: SID },
    });
    h.setup();

    await h.command("justice-run").run(target);

    expect(h.create).not.toHaveBeenCalled();
    expect(h.daily).not.toHaveBeenCalled();
    expect(h.s4).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
  });
});

describe("/justice-run from Home", () => {
  const home = { type: "home" } as const;
  const S4_BUSY = "Justice S4 Advisory: an S4 command is already running for this session.";

  it("creates, navigates, then Daily ON, S4 ON and one prompt, all to the created session", async () => {
    const h = launcherHarness({ route: home });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["create", "navigate", "daily", "s4", "prompt"]);
    for (const call of [h.daily, h.s4]) {
      expect(call.mock.calls[0]?.[0]).toMatchObject({ sessionID: NEW_SID, directory: DIR });
    }
    expect(h.prompt.mock.calls[0]?.[0]).toEqual({
      sessionID: NEW_SID,
      text: "target",
    });
    expect(h.dialogs.at(-1)?.message).toContain(`Session: ${NEW_SID}`);
    expect(h.dialogs.at(-1)?.message).toContain(SENT_LINE);
  });

  it("sends nothing and calls no RPC when creation fails", async () => {
    const h = launcherHarness({
      route: home,
      create: async () => {
        throw new Error("create boom");
      },
    });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["create"]);
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]?.message).toBe(
      "Justice: /justice-run did not send anything. Creating an empty session failed; whether a session was created is unknown.",
    );
  });

  it("reports unavailable session creation without navigating or sending", async () => {
    const h = launcherHarness({ route: home, noCreate: true });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual([]);
    expect(h.daily).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs[0]?.message).toContain("Creating an empty session failed");
  });

  it("sends nothing when the created session cannot be identified or has another location", async () => {
    const h = launcherHarness({ route: home, create: async () => ({ id: "bad id!" }) });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["create"]);
    expect(h.dialogs[0]?.message).toBe(
      "Justice: /justice-run did not send anything. The created session could not be identified (left untouched).",
    );
    const h2 = launcherHarness({
      route: home,
      create: async () => ({ id: NEW_SID, location: { directory: "/elsewhere" } }),
    });
    h2.setup();
    await h2.command("justice-run").run("target");
    expect(h2.order).toEqual(["create"]);
    expect(h2.dialogs[0]?.message).toBe(
      `Justice: /justice-run did not send anything. Session ${NEW_SID} was created but its location does not match the current location; it was left untouched (no ON, no send).`,
    );
  });

  it("sends nothing when navigation fails", async () => {
    const h = launcherHarness({ route: home, navigateError: true });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["create", "navigate"]);
    expect(h.dialogs[0]?.message).toBe(
      `Justice: /justice-run did not send anything. Session ${NEW_SID} was created but navigation failed; it was left untouched (no ON, no send).`,
    );
  });

  it("reports unavailable navigation without turning ON or sending", async () => {
    const h = launcherHarness({ route: home, noNavigate: true });
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["create"]);
    expect(h.daily).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs[0]?.message).toContain("navigation failed");
  });

  it("sends nothing when the screen changed during creation", async () => {
    const create = deferred<unknown>();
    const h = launcherHarness({ route: home, create: () => create.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    h.setRoute({ type: "session", sessionID: OTHER_SID });
    create.resolve({ id: NEW_SID, location: { directory: DIR } });
    await p;
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.order).toEqual(["create"]);
    expect(h.dialogs[0]?.message).toContain("the screen or location changed meanwhile");
  });

  it("sends nothing when the worktree location changed during creation", async () => {
    const create = deferred<unknown>();
    const h = launcherHarness({ route: home, create: () => create.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    h.setLocation({ directory: "/work/other-worktree" });
    create.resolve({ id: NEW_SID, location: { directory: DIR } });
    await p;
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.order).toEqual(["create"]);
    expect(h.dialogs[0]?.message).toContain("the screen or location changed meanwhile");
  });

  it("shows nothing and sends nothing when disposed while creating the Home session", async () => {
    const create = deferred<unknown>();
    const h = launcherHarness({ route: home, create: () => create.promise });
    const dispose = h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    dispose();
    create.resolve({ id: NEW_SID, location: { directory: DIR } });
    await p;
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.daily).not.toHaveBeenCalled();
    expect(h.s4).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs).toEqual([]);
    expect(h.toasts).toEqual([]);
  });

  it("sends nothing when the user left the created session before sending", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ route: home, s4: () => s4.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    h.setRoute(home);
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(NOT_SENT_LINE);
  });

  it("sends nothing when the location changed after navigation, before sending", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({ route: home, s4: () => s4.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    h.setLocation({ directory: "/work/other-worktree" });
    s4.resolve(OK);
    await p;
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain(NOT_SENT_LINE);
  });

  it("never re-resolves the target from the screen", async () => {
    const daily = deferred<unknown>();
    const h = launcherHarness({ route: home, daily: () => daily.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    h.setRoute({ type: "session", sessionID: OTHER_SID });
    h.setRoute({ type: "session", sessionID: NEW_SID });
    daily.resolve(OK);
    await p;
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.prompt.mock.calls[0]?.[0].sessionID).toBe(NEW_SID);
    expect(h.daily.mock.calls[0]?.[0]).toMatchObject({ sessionID: NEW_SID });
  });

  it("shares the Home key with /justice-on", async () => {
    const create = deferred<unknown>();
    const h = launcherHarness({ route: home, create: () => create.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    await h.command("justice-on").run();
    expect(h.toasts.at(-1)?.message).toBe(BUSY_TEXT);
    expect(h.create).toHaveBeenCalledTimes(1);
    create.resolve({ id: NEW_SID, location: { directory: DIR } });
    await p;
  });

  it("blocks a second Home launch while the first owns the Home key", async () => {
    const create = deferred<unknown>();
    const h = launcherHarness({ route: home, create: () => create.promise });
    h.setup();
    const p = h.command("justice-run").run("first");
    await tick();
    await h.command("justice-run").run("second");
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.toasts.at(-1)?.message).toBe(BUSY_TEXT);
    create.resolve({ id: NEW_SID, location: { directory: DIR } });
    await p;
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.prompt.mock.calls[0]?.[0].text).toBe("first");
  });

  it("does not claim a created session while another command already holds its S4 lock", async () => {
    const s4 = deferred<unknown>();
    const h = launcherHarness({
      route: { type: "session", sessionID: NEW_SID },
      s4: () => s4.promise,
      create: async () => ({ id: NEW_SID, location: { directory: DIR } }),
    });
    h.setup();
    const pendingS4 = h.command("justice-s4-on").run();
    await tick();
    h.setRoute(home);
    await h.command("justice-run").run("target");
    expect(h.order).toEqual(["s4", "create"]);
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.dialogs.at(-1)?.message).toContain("Justice command is already running");
    s4.resolve(OK);
    await pendingS4;
  });

  it("does not let Home /justice-on claim a session already locked by a Daily command", async () => {
    const daily = deferred<unknown>();
    const h = launcherHarness({
      route: { type: "session", sessionID: NEW_SID },
      daily: () => daily.promise,
      create: async () => ({ id: NEW_SID, location: { directory: DIR } }),
    });
    h.setup();
    const pendingDaily = h.command("justice-on").run();
    await tick();
    h.setRoute(home);
    await h.command("justice-on").run();
    expect(h.order).toEqual(["daily", "create"]);
    expect(h.daily).toHaveBeenCalledTimes(1);
    expect(h.toasts.at(-1)?.message).toContain("already running");
    daily.resolve(OK);
    await pendingDaily;
  });

  it("holds the created session in both exclusion sets until the send settles", async () => {
    const prompt = deferred<unknown>();
    const h = launcherHarness({ route: home, prompt: () => prompt.promise });
    h.setup();
    const p = h.command("justice-run").run("target");
    await tick();
    expect(h.prompt).toHaveBeenCalledTimes(1);
    await h.command("justice-s4-on").run();
    await h.command("justice-on").run();
    expect(h.toasts.map((t) => t.message)).toEqual([S4_BUSY, BUSY_TEXT]);
    expect(h.s4).toHaveBeenCalledTimes(1);
    expect(h.daily).toHaveBeenCalledTimes(1);
    prompt.resolve({});
    await p;
    await h.command("justice-s4-on").run();
    expect(h.s4).toHaveBeenCalledTimes(2);
  });

  it("blocks an S4 command started during navigation", async () => {
    const ref: { harness?: ReturnType<typeof launcherHarness> } = {};
    const h = launcherHarness({
      route: home,
      onNavigate: () => {
        void ref.harness?.command("justice-s4-on").run();
      },
    });
    ref.harness = h;
    h.setup();
    await h.command("justice-run").run("target");
    expect(h.toasts.map((t) => t.message)).toContain(S4_BUSY);
    expect(h.s4).toHaveBeenCalledTimes(1);
    expect(h.prompt).toHaveBeenCalledTimes(1);
  });

  it("releases exactly the acquired locks when navigation fails", async () => {
    const h = launcherHarness({ route: home, navigateError: true });
    h.setup();
    await h.command("justice-run").run("target");
    h.setRoute({ type: "session", sessionID: NEW_SID });
    await h.command("justice-s4-on").run();
    await h.command("justice-on").run();
    expect(h.s4).toHaveBeenCalledTimes(1);
    expect(h.daily).toHaveBeenCalledTimes(1);
  });
});
