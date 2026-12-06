import { vi } from "vitest";
import type { ModelConfigTuiContext, SelectOption } from "../../src/runtime/s4-model-tui";

type Route = { type: string; sessionID?: string };
export type Command = { id?: string; slash?: { name: string }; palette?: true; run: () => void | false | Promise<void> };

/** Scripted Native TUI context: one queue per dialog kind, every dialog call recorded. */
export function createTuiHarness(opts: {
  server: (input: unknown) => unknown | Promise<unknown>;
  noSelect?: boolean; noPrompt?: boolean; noConfirm?: boolean;
  /** Terminal size reported to the pager (default: tall, 60 x 200). */
  renderer?: { height?: number; width?: number };
  /** When set, the viewer's "Next" page is answered with Close (false) after this many pages were shown. */
  closeAfterPages?: number;
}) {
  const route: Route = { type: "session", sessionID: "ses_1" };
  const location: { directory: unknown } = { directory: "/fixture" };
  const selects: Array<(o: { title: string; options: readonly SelectOption<unknown>[] }) => unknown> = [];
  const prompts: Array<string | undefined> = [];
  const confirms: Array<boolean | undefined> = [];
  const log = {
    selectTitles: [] as string[],
    selectOptions: [] as Array<readonly SelectOption<unknown>[]>,
    prompts: [] as string[],
    confirms: [] as Array<{ title: string; message: string }>,
    alerts: [] as Array<{ title: string; message: string }>,
    /** Pages shown by the shared pager through `confirm` ("Next" / "Close"); auto-advanced, never queued. */
    pages: [] as Array<{ title: string; message: string }>,
    /** Every alert and pager page in the order it was shown. */
    shown: [] as Array<{ title: string; message: string }>,
    toasts: [] as string[],
  };
  const rpcCalls: Array<{ definitionId: string; input: Record<string, unknown>; options: unknown }> = [];
  const commands: Command[] = [];
  const sessionCreate = vi.fn();
  const execute = vi.fn(async (input: unknown, options?: unknown) => {
    rpcCalls.push({ definitionId: lastDefinition, input: input as Record<string, unknown>, options });
    return opts.server(input);
  });
  let lastDefinition = "";
  const ctx = {
    location,
    client: {
      session: { create: sessionCreate },
      rpc: (definition: { id: string }) => { lastDefinition = definition.id; return { execute }; },
    },
    keymap: { layer: (factory: () => { commands?: ReadonlyArray<Command> }) => { commands.push(...(factory().commands ?? [])); } },
    // A tall terminal: pages hold up to 30 rows of at most 100 characters.
    renderer: opts.renderer ?? { height: 60, width: 200 },
    ui: {
      router: { current: () => ({ ...route }) },
      toast: { show: (o: { message: string }) => { log.toasts.push(o.message); } },
      dialog: {
        alert: async (o: { title: string; message: string }) => { log.alerts.push(o); log.shown.push(o); },
        ...(opts.noConfirm ? {} : {
          confirm: async (o: { title: string; message: string; label?: { confirm?: string } }) => {
            // The shared pager's "Next" page is a viewer step, not a decision: it is recorded and advanced.
            if (o.label?.confirm === "Next") { log.pages.push(o); log.shown.push(o); return opts.closeAfterPages === undefined || log.pages.length < opts.closeAfterPages; }
            log.confirms.push(o);
            return confirms.length === 0 ? undefined : confirms.shift();
          },
        }),
        ...(opts.noPrompt ? {} : {
          prompt: async (o: { title: string }) => { log.prompts.push(o.title); return prompts.length === 0 ? undefined : prompts.shift(); },
        }),
        ...(opts.noSelect ? {} : {
          select: async (o: { title: string; options: readonly SelectOption<unknown>[] }) => {
            log.selectTitles.push(o.title);
            log.selectOptions.push(o.options);
            const next = selects.shift();
            return next === undefined ? undefined : next(o);
          },
        }),
        set: () => undefined,
      },
    },
  } as unknown as ModelConfigTuiContext;
  const pick = (value: unknown) => (o: { title: string; options: readonly SelectOption<unknown>[] }): unknown => {
    const found = o.options.find((x) => x.value === value);
    if (found === undefined) throw new Error(`option ${String(value)} not offered in "${o.title}": ${o.options.map((x) => String(x.value)).join(", ")}`);
    if (found.disabled === true) throw new Error(`option ${String(value)} is disabled in "${o.title}"`);
    return value;
  };
  return {
    ctx, route, location, log, rpcCalls, execute, commands, sessionCreate,
    pick,
    script: (...items: Array<unknown | ((o: { title: string; options: readonly SelectOption<unknown>[] }) => unknown)>): void => {
      for (const item of items) selects.push(typeof item === "function" ? (item as never) : pick(item));
    },
    typed: (...values: Array<string | undefined>): void => { prompts.push(...values); },
    answer: (...values: Array<boolean | undefined>): void => { confirms.push(...values); },
    command: (): Command => {
      const c = commands.find((x) => x.slash?.name === "justice-model");
      if (c === undefined) throw new Error("justice-model not registered");
      return c;
    },
    /** Everything the read-only viewer showed (single alerts and every pager page), as one text. */
    viewed: (): string => log.shown.map((m) => `${m.title}\n${m.message}`).join("\n"),
    remaining: (): { selects: number; prompts: number; confirms: number } => ({ selects: selects.length, prompts: prompts.length, confirms: confirms.length }),
  };
}

export const ok = (data: unknown): Record<string, unknown> => ({ outcome: "OK", data });
