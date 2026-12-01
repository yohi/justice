import type { Plugin } from "@opencode/plugin/tui";
import { createAdvisoryTuiPlugin } from "./runtime/advisory-tui";

/**
 * `@yohi/justice/tui`: the OpenCode V2 TUI plugin entry. It owns only the human interface of the
 * Daily Advisory commands (`/justice-on|off|status|review|report`) and the S4 Advisory commands
 * (`/justice-s4-on|off|status`, Native TUI only): slash commands, command palette,
 * Native RPC client, Toast and Dialog. All state and diagnostics live in the Server plugin
 * (`@yohi/justice/server`); results are displayed directly and never go through the LLM.
 * Importing this module has no side effects; `setup` is only invoked by a host.
 */
const JusticeV2TuiPlugin: Plugin.Definition = createAdvisoryTuiPlugin() as unknown as Plugin.Definition;

export default JusticeV2TuiPlugin;
