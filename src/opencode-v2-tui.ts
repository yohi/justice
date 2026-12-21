import type { Plugin } from "@opencode/plugin/tui";
import { createAdvisoryTuiPlugin } from "./runtime/advisory-tui";
import { createModelConfigTuiPlugin } from "./runtime/s4-model-tui";

/**
 * `@yohi/justice/tui`: the OpenCode V2 TUI plugin entry. It owns only the human interface of the
 * Daily Advisory commands (`/justice-on|off|status|review|report`), the S4 Advisory commands
 * (`/justice-s4-on|off|status`), the Workflow Launcher (`/justice-run <target>`) and the Model Manager
 * (`/justice-model`), all Native TUI only: slash commands, command palette, Native RPC client, Toast and
 * Dialog. All state and diagnostics live in the Server plugin (`@yohi/justice/server`); results are
 * displayed directly and never go through the LLM. The single exception is `/justice-run`, which sends
 * exactly one `session.prompt` with the `brainstorming` skill to its fixed session (never retried).
 * Importing this module has no side effects; `setup` is only invoked by a host.
 */
const advisory = createAdvisoryTuiPlugin();
const manager = createModelConfigTuiPlugin();

type AdvisoryContext = Parameters<typeof advisory.setup>[0];
const JusticeV2TuiPlugin: Plugin.Definition = {
  id: advisory.id,
  setup: (context: AdvisoryContext): (() => void) => {
    const disposeAdvisory = advisory.setup(context);
    let disposeManager: (() => void) | undefined;
    try {
      // The Model Manager is independent and fail-open: it never affects the existing commands.
      disposeManager = manager.setup(context as unknown as Parameters<typeof manager.setup>[0]);
    } catch {
      disposeManager = undefined;
    }
    return (): void => {
      try {
        disposeAdvisory();
      } finally {
        try {
          disposeManager?.();
        } catch {
          /* fail-open */
        }
      }
    };
  },
} as unknown as Plugin.Definition;

export default JusticeV2TuiPlugin;
