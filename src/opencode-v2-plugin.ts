import type { Plugin } from "@opencode/plugin";
import type { Info as ToolInfo, ToolEditor } from "@opencode/plugin/promise/tool";
import type { JsonSchema } from "effect";
import { createRegistrationIdentity, type ObservationIdentity } from "./runtime/observation-identity";
import {
  executeJusticeReviewTool,
  type JusticeReviewToolArgs,
  type JusticeReviewToolResult,
} from "./runtime/justice-tools";
import {
  createProductionDailyPorts,
  registerDailyAssurance,
  type DailyRuntimeResult,
} from "./runtime/daily-superpowers";
import { renderReviewDigestText } from "./runtime/review-digest-view";
import { OpenCodeAdapter, type OpenCodePluginInit } from "./runtime/opencode-adapter";
import {
  registerAdvisoryService,
  type AdvisoryRegistration,
  type AdvisoryServiceContext,
  type AdvisoryStrictState,
  type ReviewSummaryView,
} from "./runtime/daily-advisory-commands";
import { createAdvisoryGitPort } from "./runtime/daily-advisory-report";
import { createAdvisorySessions } from "./runtime/daily-advisory-session";
import { registerModelPresetPlugin, type ModelPresetPlugin } from "./runtime/model-preset-plugin";
import { registerDelegationMapPlugin, type DelegationDiagnostics, type DelegationMapPlugin } from "./runtime/delegation-map-plugin";
import { registerS4Plugin, type S4Plugin } from "./runtime/s4-plugin";
import {
  createFollowSessionMove,
  type FollowContext,
  type FollowSessionMove,
} from "./runtime/follow-session-move";
import type { RootVerification } from "./runtime/s4-model-config/service";
import {
  registerSessionStatePlugin,
  type SessionStateObserver,
  type SessionStatePlugin,
} from "./runtime/session-state-plugin";
import type { FeatureState, SessionStateView } from "./core/session-state/format";
import type { ConfigReadPort } from "./runtime/s4-model-config/loader";
import { parseDiagnosticsOptions, toTraceView } from "./core/diagnostic-trace/events";
import {
  createDiagnosticRecorder,
  type DiagnosticRecorder,
  type DiagnosticTracePort,
} from "./runtime/diagnostic-journal";

/**
 * OpenCode V2 (Promise API, `@opencode/plugin@2.3.2`) entry.
 *
 * Scope (H3 limited TDD): exposes only the single public tool `justice_review`
 * through the V2 `tool` Domain. The existing V1 entry (`src/opencode-plugin.ts`)
 * and `OpenCodeAdapter` are reused unchanged.
 *
 * Intentionally NOT mapped (no certain V2 equivalent in the fixed SDK types):
 * - V1 `event` -> V2 `event.subscribe`: V2 events are `{ type, data, durable }`
 *   with different type names; V1 `message.updated` / `message.part.updated` /
 *   `session.error` have no 1:1 counterpart.
 * - V1 `tool.execute.before/after` -> V2 `tool.hook`: V2 callbacks return void
 *   (no V1 throw-to-cancel contract) and the result shape differs.
 * - V1 `command.execute.before` -> V2 `command.transform`: V2 only adds commands;
 *   there is no pre-execution hook for host commands.
 * - V1 `chat.*`, `experimental.*` -> V2 `session.hook`: different semantics.
 *
 * Daily Assurance (opt-in, advisory only): after `justice_review` is registered, setup asks the
 * fixed production supply (`createProductionDailyPorts`: fixed env digest + read-only Owner mount)
 * for a runtime. Only a READY runtime adds the Native `execute.before/after` observers, the two
 * direct boundary tools and the fixed Skill transform. OFF or any Daily failure keeps the
 * `justice_review` registration only. Cleanup disposes Daily first, then the review handle.
 *
 * Daily Advisory (always available, advisory only; not Strict Assurance): after the Daily block, setup
 * serves the five commands over Native RPC (`justice-daily-advisory`) and registers read-only
 * `execute.before/after` observers in its own fail-open step. Skipped when the context lacks
 * `rpc.register`/`session.get`/`tool.hook`. The slash commands and their Toast/Dialog display belong to the
 * TUI plugin (`@yohi/justice/tui`); this entry never writes results into the session (no prompt, no
 * synthetic message), and there is no fallback when the TUI plugin is absent. When `event.subscribe` is
 * available, `session.inbox.enqueued` is read (read-only) to observe Superpowers Reviewer reports for GAP-05;
 * when the subscription is unavailable, GAP-05 stays as before.
 *
 * S4 (advisory model guidance, opt-in per session): served over its own Native RPC
 * (`justice-s4-advisory`) when `rpc.register` exists; the Server registers no S4 slash commands and
 * only keeps the context guidance hook. Independent of Daily and fail-open.
 *
 * Session State Context (opt-in, `options.sessionState`, default OFF): a separate read-only context hook that
 * tells the parent agent the current Daily / S4 / Routing state. It changes nothing and is fail-open.
 *
 * Diagnostic trace (opt-in, `options.diagnostics`, default OFF): observes the paths above and appends a
 * display-only history to `/justice-status`. It adds no hook, tool or RPC, is never read by any decision,
 * and lives in a bounded in-process journal (`runtime/diagnostic-journal`).
 *
 * Follow session move (opt-in, `options.followSessionMove`, default OFF): after a verified move of a root
 * session to another Worktree, one context hook registered before S4's turns the features the owner had ON
 * back on before the first request there, waiting at most 5 seconds. Only the owner's intent is carried
 * (`runtime/follow-ledger`); no state is copied. Without the option only an owner OFF is reported, to
 * withdraw an existing permission.
 *
 * Importing this module has no side effects; `setup` is only invoked by a host.
 * This entry makes no Host-enforcement claim.
 */

/** The adapter surface used by the V2 entry, taken from the real adapter type. */
export type JusticeV2AdapterPort = Pick<
  OpenCodeAdapter,
  "ensureInitialized" | "getJustice" | "log"
>;

export interface JusticeV2PluginDeps {
  readonly createAdapter?: (init: OpenCodePluginInit) => JusticeV2AdapterPort;
  /** Internal test seam only; production always binds `createProductionDailyPorts`. */
  readonly createDailyRuntime?: (context: Plugin.Context) => Promise<DailyRuntimeResult>;
  /** Internal test seam only; production reads S4 model configuration through the verified-root file port. */
  readonly s4ConfigReadPort?: ConfigReadPort;
  /** Internal test seam only; production verifies the project root on the real file system. */
  readonly verifyProjectRoot?: (location: unknown) => Promise<RootVerification>;
}

const PLUGIN_ID = "justice";
/** Shown by `/justice-status`; kept in sync with package.json by Release Please. */
export const JUSTICE_PLUGIN_VERSION = "6.19.0"; // x-release-please-version
const ADVISORY_REVIEW_UNAVAILABLE = "Justice review summary: UNAVAILABLE (Justice not initialized)";
const JUSTICE_REVIEW_TOOL_NAME = "justice_review";
// Must stay identical to the V1 `defineJusticeReviewTool` description.
const JUSTICE_REVIEW_DESCRIPTION = "Review Summary Artifact を表示・解決します";

const JUSTICE_REVIEW_INPUT: JsonSchema.JsonSchema = Object.freeze({
  type: "object",
  properties: {
    scope: { type: "string" },
    resolve: {
      type: "object",
      properties: {
        itemKeys: { type: "array", items: { type: "string" } },
        artifactRef: { type: "string" },
      },
      required: ["itemKeys", "artifactRef"],
    },
  },
});

type ReviewToolResult = Awaited<ReturnType<ToolInfo<JsonSchema.JsonSchema, undefined>["execute"]>>;

function formatError(reason: string): string {
  return JSON.stringify({ status: "ERROR", reason }, null, 2);
}

function errorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return "unprintable error";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validates V2 tool input (typed `unknown` for a JSON Schema input) into V1 args. */
function parseReviewArgs(input: unknown): JusticeReviewToolArgs | undefined {
  const raw = input === undefined || input === null ? {} : input;
  if (!isRecord(raw)) return undefined;
  const { scope, resolve } = raw;
  if (scope !== undefined && typeof scope !== "string") return undefined;
  if (resolve === undefined) return scope === undefined ? {} : { scope };
  if (!isRecord(resolve)) return undefined;
  const { itemKeys, artifactRef } = resolve;
  if (!Array.isArray(itemKeys) || !itemKeys.every((key) => typeof key === "string")) {
    return undefined;
  }
  if (typeof artifactRef !== "string") return undefined;
  const parsedResolve = { itemKeys: [...(itemKeys as string[])], artifactRef };
  return scope === undefined ? { resolve: parsedResolve } : { scope, resolve: parsedResolve };
}

function toV2Result(result: JusticeReviewToolResult): ReviewToolResult {
  return typeof result === "string"
    ? { content: result }
    : { content: result.output, metadata: result.metadata };
}

function isErrorContent(content: string): boolean {
  try {
    const parsed: unknown = JSON.parse(content);
    return isRecord(parsed) && parsed["status"] === "ERROR";
  } catch {
    return false;
  }
}

/**
 * The V2 ToolContext exposes no approval (`ask`) channel, so review resolution is
 * denied fail-closed: an approval can never be assumed.
 */
async function denyApproval(): Promise<void> {
  throw new Error("approval channel unavailable in the V2 entry");
}

function defineV2JusticeReviewTool(
  adapter: JusticeV2AdapterPort,
): ToolInfo<JsonSchema.JsonSchema, undefined> {
  return {
    name: JUSTICE_REVIEW_TOOL_NAME,
    description: JUSTICE_REVIEW_DESCRIPTION,
    input: JUSTICE_REVIEW_INPUT,
    execute: async (input): Promise<ReviewToolResult> => {
      try {
        const args = parseReviewArgs(input);
        if (args === undefined) return { content: formatError("Invalid justice_review input") };

        await adapter.ensureInitialized();
        const justice = adapter.getJustice();
        if (justice === null) return { content: formatError("Justice not initialized") };

        const result = await executeJusticeReviewTool({
          logReader: justice.getObservationHandler().getLogStore(),
          args,
          requestApproval: denyApproval,
          log: adapter.log.bind(adapter),
        });
        return toV2Result(result);
      } catch (error: unknown) {
        return { content: formatError(errorMessage(error)) };
      }
    },
  };
}

function fn(value: unknown): boolean {
  return typeof value === "function";
}

type AdvisoryHostContext = AdvisoryServiceContext & {
  readonly session: { get(input: { sessionID: string }): Promise<unknown> };
};

function advisoryContextOf(context: Plugin.Context): AdvisoryHostContext | undefined {
  const c = context as unknown as {
    rpc?: { register?: unknown };
    session?: { get?: unknown };
    tool?: { hook?: unknown };
  };
  if (!fn(c.rpc?.register) || !fn(c.session?.get) || !fn(c.tool?.hook)) return undefined;
  return context as unknown as AdvisoryHostContext;
}

function isSessionNotFoundError(error: unknown): boolean {
  type SessionLookupError = {
    readonly _tag?: unknown;
    readonly name?: unknown;
    readonly reason?: unknown;
    readonly response?: unknown;
    readonly cause?: unknown;
  };
  const isNotFoundStatus = (value: {
    readonly _tag?: unknown;
    readonly name?: unknown;
    readonly response?: unknown;
  }): boolean => {
    const response = value.response;
    return (
      (value._tag === "StatusCodeError" || value.name === "StatusCodeError") &&
      typeof response === "object" &&
      response !== null &&
      (response as { readonly status?: unknown }).status === 404
    );
  };
  const isSessionNotFoundTag = (value: SessionLookupError): boolean =>
    value._tag === "SessionNotFoundError" ||
    value.name === "SessionNotFoundError" ||
    value._tag === "Session.NotFoundError" ||
    value.name === "Session.NotFoundError";
  const isSessionNotFoundResponse = (value: SessionLookupError): boolean => {
    if (value._tag === "StatusCodeError") return isNotFoundStatus(value);
    if (value._tag !== "HttpClientError") return false;
    const reason = value.reason;
    return (
      typeof reason === "object" &&
      reason !== null &&
      isNotFoundStatus(reason as SessionLookupError)
    );
  };
  let current = error;
  for (let depth = 0; depth < 4; depth++) {
    if (typeof current !== "object" || current === null) return false;
    const record = current as SessionLookupError;
    if (isSessionNotFoundTag(record) || isSessionNotFoundResponse(record)) return true;
    current =
      record._tag === "HttpClientError"
        ? (record.cause ?? record.reason)
        : record.cause;
    if (current === undefined) return false;
  }
  return false;
}

/** Undefined unless `options.diagnostics` asks for the trace; OFF creates no recorder and no shared property. */
function createTracePort(
  context: Plugin.Context,
  identity: ObservationIdentity,
): DiagnosticTracePort | undefined {
  try {
    const option = parseDiagnosticsOptions(context.options?.diagnostics);
    if (option === "DISABLED") return undefined;
    if (option === "CONFIG_INVALID") return { state: "UNAVAILABLE", reason: "CONFIG_INVALID" };
    const directory: unknown = context.location?.directory;
    const projectID: unknown = context.location?.project?.id;
    if (
      context.location?.workspaceID !== undefined ||
      typeof directory !== "string" ||
      directory.length === 0 ||
      typeof projectID !== "string" ||
      projectID.length === 0
    )
      return { state: "UNAVAILABLE", reason: "CONTEXT_UNAVAILABLE" };
    const recorder = createDiagnosticRecorder({
      instance: identity.instanceToken(),
      directory,
      projectID,
    });
    return { state: "ENABLED", recorder };
  } catch {
    // fail-open: a diagnostics failure leaves every feature as without the option.
    return undefined;
  }
}

/** Session State observations as trace events. */
function sessionStateObserver(recorder: DiagnosticRecorder): SessionStateObserver {
  return {
    registration: (value) => recorder.setContextRegistration(value),
    beginSessionRead: (id) => recorder.beginSessionRead(id),
    added: (id, view) =>
      recorder.record(id, {
        kind: "CONTEXT",
        code: "ADDED",
        view: view === "LOCATION_MISMATCH" ? view : toTraceView(view),
      }),
    omitted: (id, reason) => recorder.record(id, { kind: "CONTEXT", code: "OMITTED", reason }),
  };
}

async function registerDailyAdvisory(
  context: Plugin.Context,
  adapter: JusticeV2AdapterPort,
  strictState: AdvisoryStrictState,
  delegationDiagnostics?: (sessionId: string) => DelegationDiagnostics | undefined,
  identity?: ObservationIdentity,
  diagnostics?: DiagnosticTracePort,
  follow?: FollowSessionMove,
): Promise<AdvisoryRegistration | undefined> {
  const advisory = advisoryContextOf(context);
  if (advisory === undefined) return undefined;
  const directory: unknown = context.location?.directory;
  const root = typeof directory === "string" && directory.length > 0 ? directory : process.cwd();
  return registerAdvisoryService(advisory, {
    sessions: createAdvisorySessions({ directory: root, ...(identity === undefined ? {} : { identity }) }),
    ...(identity === undefined ? {} : { identity }),
    ...(diagnostics === undefined ? {} : { diagnostics }),
    ...(follow === undefined ? {} : { follow }),
    git: createAdvisoryGitPort(root),
    version: JUSTICE_PLUGIN_VERSION,
    strictState,
    ...(delegationDiagnostics === undefined ? {} : { delegationDiagnostics }),
    directory: root,
    sessionExists: async (sessionId: string, seen?: (session: unknown) => void): Promise<boolean> => {
      // The recorder's calls never throw; the ticket only observes this existing read.
      const ticket =
        diagnostics?.state === "ENABLED"
          ? diagnostics.recorder.beginSessionRead(sessionId)
          : undefined;
      try {
        const found = await advisory.session.get({ sessionID: sessionId });
        ticket?.done(found);
        seen?.(found);
        return found !== undefined && found !== null;
      } catch (error) {
        ticket?.failed();
        if (isSessionNotFoundError(error)) return false;
        throw error;
      }
    },
    reviewSummary: async (sessionId: string, view: ReviewSummaryView): Promise<string> => {
      await adapter.ensureInitialized();
      const justice = adapter.getJustice();
      if (justice === null) return ADVISORY_REVIEW_UNAVAILABLE;
      if (view !== "raw") {
        return renderReviewDigestText({
          logReader: justice.getObservationHandler().getLogStore(),
          target: view === "session" ? { kind: "session", sessionId } : { kind: "project" },
          log: adapter.log.bind(adapter),
        });
      }
      const result = await executeJusticeReviewTool({
        logReader: justice.getObservationHandler().getLogStore(),
        args: {},
        requestApproval: denyApproval,
        log: adapter.log.bind(adapter),
      });
      const summary = typeof result === "string" ? result : result.output;
      return isErrorContent(summary) ? "Review summary unavailable." : summary;
    },
  });
}

const NOT_REGISTERED: FeatureState = Object.freeze({ state: "UNAVAILABLE", reason: "NOT_REGISTERED" });
const READ_FAILED: FeatureState = Object.freeze({ state: "UNKNOWN", reason: "READ_FAILED" });

/** Synchronous; one feature that cannot be read is UNKNOWN and does not hide the others. */
function readSessionState(
  sessionId: string,
  advisory: AdvisoryRegistration | undefined,
  s4: S4Plugin | undefined,
): SessionStateView {
  let daily: FeatureState;
  let s4State = { advisory: NOT_REGISTERED, routing: NOT_REGISTERED };
  try {
    daily = advisory?.sessionState?.(sessionId) ?? NOT_REGISTERED;
  } catch {
    daily = READ_FAILED;
  }
  try {
    s4State = s4?.sessionState(sessionId) ?? s4State;
  } catch {
    s4State = { advisory: READ_FAILED, routing: READ_FAILED };
  }
  return { daily, s4: s4State.advisory, routing: s4State.routing };
}

function unavailableShell(): never {
  throw new Error("shell is not available to the Justice V2 entry");
}

function toAdapterInit(context: Plugin.Context): OpenCodePluginInit {
  const directory: unknown = context.location?.directory;
  return {
    project: {},
    // The fixed V2 Context exposes no logging domain; diagnostics are dropped.
    client: { app: { log: (): void => undefined } },
    $: unavailableShell,
    ...(typeof directory === "string" && directory.length > 0 ? { directory } : {}),
  };
}

function defaultCreateAdapter(init: OpenCodePluginInit): JusticeV2AdapterPort {
  return new OpenCodeAdapter(init);
}

export function createJusticeV2Plugin(deps: JusticeV2PluginDeps = {}): Plugin.Plugin {
  const createAdapter = deps.createAdapter ?? defaultCreateAdapter;
  const createDailyRuntime = deps.createDailyRuntime ?? createProductionDailyPorts;
  return {
    id: PLUGIN_ID,
    setup: async (context): Promise<Plugin.Cleanup | void> => {
      try {
        const adapter = createAdapter(toAdapterInit(context));
        const tool = defineV2JusticeReviewTool(adapter);
        const registration = await context.tool.transform((editor: ToolEditor): void => {
          editor.add(tool);
        });
        let daily: { readonly dispose: () => Promise<void> } | undefined;
        let strictState: AdvisoryStrictState = "OFF";
        try {
          const runtime = await createDailyRuntime(context);
          // The declared runtime type has no UNAVAILABLE member; treat it defensively as fixed UNAVAILABLE.
          if ((runtime.state as string) === "UNAVAILABLE") strictState = "UNAVAILABLE";
          if (runtime.state === "READY") {
            const registered = await registerDailyAssurance(context, runtime);
            if (registered.state === "REGISTERED") {
              daily = registered;
              strictState = "READY";
            } else {
              strictState = "UNAVAILABLE";
            }
          } else if (runtime.reason !== "NOT_OPTED_IN") {
            strictState = "UNAVAILABLE";
          }
        } catch {
          strictState = "UNAVAILABLE";
          // fail-open: Daily stays OFF; the existing justice_review registration is kept.
        }
        // Declared before Advisory so STATUS can read Delegation diagnostics once the plugin is assigned below.
        let delegation: DelegationMapPlugin | undefined;
        // One observation identity per plugin instance, so Daily and S4 show the same `instance=`.
        const identity = createRegistrationIdentity();
        const diagnostics = createTracePort(context, identity);
        const recorder = diagnostics?.state === "ENABLED" ? diagnostics.recorder : undefined;
        // Created before Daily and S4, which report owner ON/OFF to it, also when the option is absent:
        // that is how an OFF withdraws a permission issued by another instance.
        let follow: FollowSessionMove | undefined;
        try {
          follow = await createFollowSessionMove(context as unknown as FollowContext, {
            ...(deps.verifyProjectRoot === undefined ? {} : { verifyRoot: deps.verifyProjectRoot }),
            ...(recorder === undefined
              ? {}
              : {
                  observer: {
                    beginSessionRead: (id) => recorder.beginSessionRead(id),
                    record: (id, event) => recorder.record(id, event),
                  },
                }),
          });
        } catch {
          // fail-open: nothing follows a moved session; every feature keeps working.
        }
        let advisory: AdvisoryRegistration | undefined;
        try {
          advisory = await registerDailyAdvisory(context, adapter, strictState, (id) => delegation?.diagnostics(id), identity, diagnostics, follow);
        } catch {
          // fail-open: Daily Advisory stays unavailable; everything registered above is kept.
        }
        // Model Preset is an independent context hook (default OFF, fail-open); registered before S4.
        let preset: ModelPresetPlugin | undefined;
        try {
          preset = await registerModelPresetPlugin(context as unknown as Parameters<typeof registerModelPresetPlugin>[0]);
        } catch {
          // fail-open: presets stay unavailable; S4/Daily/review are unaffected.
        }
        let s4: S4Plugin | undefined;
        // Registered before S4's context hook, so its guidance and the state block see the re-activation.
        try {
          await follow?.register(() => ({
            ...(advisory?.follow === undefined ? {} : { daily: advisory.follow }),
            ...(s4?.follow === undefined ? {} : s4.follow),
          }));
        } catch {
          // fail-open
        }
        try {
          s4 = await registerS4Plugin(context, {
            ...(follow === undefined ? {} : { followOwner: follow.owner }),
            ...(preset === undefined ? {} : { presetSnapshot: preset.snapshotOf }),
            version: JUSTICE_PLUGIN_VERSION,
            identity,
            isSessionNotFound: isSessionNotFoundError,
            ...(recorder === undefined
              ? {}
              : {
                  onTransition: (id, event) => recorder.record(id, event),
                  beginSessionRead: (id) => recorder.beginSessionRead(id),
                }),
            ...(deps.s4ConfigReadPort === undefined ? {} : { configReadPort: deps.s4ConfigReadPort }),
          });
        } catch {
          // S4 is independent and fail-open.
        }
        // Delegation Map is an independent context hook (default OFF, fail-open); registered after S4.
        try {
          delegation = await registerDelegationMapPlugin(
            context as unknown as Parameters<typeof registerDelegationMapPlugin>[0],
            deps.s4ConfigReadPort === undefined ? {} : { configReadPort: deps.s4ConfigReadPort },
          );
        } catch {
          // fail-open: the Map stays unavailable; S4/presets/review are unaffected.
        }
        // Session State is an independent context hook (default OFF, fail-open); it only reads Daily and S4.
        let sessionState: SessionStatePlugin | undefined;
        try {
          sessionState = await registerSessionStatePlugin(
            context as unknown as Parameters<typeof registerSessionStatePlugin>[0],
            (id) => readSessionState(id, advisory, s4),
            recorder === undefined ? undefined : sessionStateObserver(recorder),
          );
        } catch {
          // fail-open: no state block; everything registered above is kept.
        }
        return async (): Promise<void> => {
          // First: closes runs in progress while the features they belong to still exist.
          try {
            await follow?.dispose();
          } catch {
            /* fail-open */
          }
          try {
            await sessionState?.dispose();
          } catch {
            /* fail-open */
          }
          try {
            await preset?.dispose();
          } catch {
            /* fail-open */
          }
          try {
            await delegation?.dispose();
          } catch {
            /* fail-open */
          }
          try {
            await s4?.dispose();
          } catch {
            /* fail-open */
          }
          try {
            await advisory?.dispose();
          } catch {
            /* fail-open: Advisory cleanup failure must not block Daily/review cleanup */
          }
          try {
            await daily?.dispose();
          } catch {
            /* fail-open: Daily cleanup failure must not block the review handle */
          }
          try {
            await registration.dispose();
          } catch {
            /* fail-open: cleanup failure must not crash the host */
          }
          // Last, so observations made during cleanup are still attributed; never throws.
          recorder?.end();
        };
      } catch {
        // fail-open: a setup failure leaves Justice inactive instead of crashing the session.
        return undefined;
      }
    },
  };
}

const JusticeV2Plugin: Plugin.Plugin = createJusticeV2Plugin();

export default JusticeV2Plugin;
