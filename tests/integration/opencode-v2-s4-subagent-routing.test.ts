import { describe, expect, it } from "vitest";
import { copyFile, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RUN_E2E = process.env["JUSTICE_RUN_S4_SUBAGENT_ROUTING_E2E"] === "1";
const EXPECTED_VERSION = "opencode v2.5.1";
const DUMMY_PASSWORD = "justice-routing-acceptance-dummy";
const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const JUSTICE_BUNDLE = resolve(PROJECT_ROOT, "dist/opencode-v2-plugin.js");
const EVIDENCE_FILE_ENV = "JUSTICE_ROUTING_EVIDENCE_FILE";

/** Observer plugin that records raw tool.execute.before/after events.
 *
 * Key design points for OpenCode 2.5.1:
 * - The Justice routing Hook now supplies `model` as a string reference
 *   (`providerID/modelID` or `providerID/modelID#variant`) because the Native
 *   `subagent` tool validates that shape. This observer normalizes both string
 *   and object forms for evidence comparison.
 * - child session ID may be nested inside result.output.sessionID or result.sessionID;
 *   we record the full raw result so the harness can inspect it.
 * - We also log the description text (after mutation in after) so the harness can
 *   verify marker removal independently.
 */
const OBSERVER_SERVER = `import { appendFile } from "node:fs/promises";
const evidenceFile = process.env[${JSON.stringify(EVIDENCE_FILE_ENV)}];
const modelOf = (value) => {
  if (!value) return undefined;
  if (typeof value === "string") {
    const match = /^([^/]+)\\/([^/#]+)(?:#(.+))?$/u.exec(value);
    return match ? { providerID: match[1], modelID: match[2], ...(match[3] ? { variant: match[3] } : {}) } : undefined;
  }
  if (typeof value === "object") {
    return {
      providerID: typeof value.providerID === "string" ? value.providerID : undefined,
      modelID: typeof value.modelID === "string" ? value.modelID : undefined,
      variant: typeof value.variant === "string" ? value.variant : undefined,
    };
  }
  return undefined;
};
const requestIDOf = (value) => {
  if (typeof value !== "string") return undefined;
  const match = /^\\[justice:([A-Za-z0-9][A-Za-z0-9._:-]{0,63})\\] /u.exec(value);
  return match?.[1];
};
const record = async (row) => {
  if (evidenceFile) await appendFile(evidenceFile, JSON.stringify(row) + "\\n", "utf8");
};
export default {
  id: "justice-s4-routing-acceptance-observer",
  setup: async ({ tool }) => {
    await record({ stage: "loaded" });
    await tool.hook("execute.before", async (event) => {
      await record({
        stage: "before",
        tool: event.tool,
        parentSessionID: event.sessionID,
        toolCallID: event.id,
        requestID: event.input && typeof event.input === "object" ? requestIDOf(event.input.description) : undefined,
        agent: event.input && typeof event.input === "object" && typeof event.input.agent === "string" ? event.input.agent : undefined,
        model: event.input && typeof event.input === "object" ? modelOf(event.input.model) : undefined,
        description: event.input && typeof event.input === "object" && typeof event.input.description === "string" ? event.input.description : undefined,
        prompt: event.input && typeof event.input === "object" && typeof event.input.prompt === "string" ? event.input.prompt : undefined,
        inputSessionID: event.input && typeof event.input === "object" && typeof event.input.sessionID === "string" ? event.input.sessionID : undefined,
      });
    });
    await tool.hook("execute.after", async (event) => {
      await record({
        stage: "after",
        tool: event.tool,
        parentSessionID: event.sessionID,
        toolCallID: event.id,
        status: event.status,
        requestID: event.input && typeof event.input === "object" ? requestIDOf(event.input.description) : undefined,
        agent: event.input && typeof event.input === "object" && typeof event.input.agent === "string" ? event.input.agent : undefined,
        model: event.input && typeof event.input === "object" ? modelOf(event.input.model) : undefined,
        description: event.input && typeof event.input === "object" && typeof event.input.description === "string" ? event.input.description : undefined,
        rawResult: event.result,
        resultText: event.result && typeof event.result === "object" && "error" in event.result
          ? String(event.result.error)
          : String(event.result),
        errorProp: event.error !== undefined ? String(event.error) : undefined,
      });
    });
  },
};
`;

/**
 * Isolated Node runner that spawns the real OpenCode 2.5.1 host.
 *
 * Why a separate runner instead of spawning directly inside the Vitest test?
 * Vitest's worker process can inherit IPC/control file descriptors from its
 * parent runtime. When the OpenCode server sees one of those fds it stalls after
 * database bootstrap. The runner runs under a fresh Node process, closes all
 * inherited fds >2, and drains the host's stderr to a log file exactly like the
 * manual repro that already reached observerLoaded=true.
 */
const RUNNER_SOURCE = `import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const binary = process.env["JUSTICE_RUNNER_OPENCODE_BIN"];
const root = process.env["JUSTICE_RUNNER_ROOT"];
const hostPort = Number(process.env["JUSTICE_RUNNER_HOST_PORT"]);
const hostLogFile = process.env["JUSTICE_RUNNER_HOST_LOG_FILE"];
const evidenceFile = process.env["JUSTICE_RUNNER_EVIDENCE_FILE"];
const password = process.env["JUSTICE_RUNNER_PASSWORD"];

if (!binary || !root || Number.isNaN(hostPort)) {
  console.log(JSON.stringify({ error: "missing runner env" }));
  process.exit(1);
}

let hostLogs = "";
const hostEnv = {
  PATH: "/usr/bin:/bin",
  HOME: root + "/home",
  XDG_CONFIG_HOME: root + "/home/.config",
  XDG_DATA_HOME: root + "/home/.local/share",
  XDG_CACHE_HOME: root + "/home/.cache",
  XDG_STATE_HOME: root + "/home/.local/state",
  OPENCODE_DISABLE_PROJECT_CONFIG: "1",
  OPENCODE_DISABLE_MODELS_FETCH: "1",
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  OPENCODE_DISABLE_CLAUDE_CODE: "1",
  OPENCODE_PRINT_LOGS: "1",
  OPENCODE_LOG_LEVEL: "DEBUG",
  OPENCODE_SERVER_PASSWORD: password,
  JUSTICE_ROUTING_EVIDENCE_FILE: evidenceFile,
};
const hostProcess = spawn(binary, ["serve", "--hostname", "127.0.0.1", "--port", String(hostPort)], {
  cwd: root,
  env: hostEnv,
  stdio: ["ignore", "ignore", "pipe"],
});
hostProcess.stderr.on("data", chunk => { hostLogs += String(chunk); });

const request = async (path, init = {}) => {
  const response = await fetch("http://127.0.0.1:" + hostPort + path, {
    ...init,
    headers: {
      authorization: "Basic " + Buffer.from("opencode:" + password).toString("base64"),
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(1_000),
  });
  if (!response.ok) throw new Error(path + " -> " + response.status);
  return response.json();
};

const waitForExit = () => new Promise(resolve => {
  if (hostProcess.exitCode !== null || hostProcess.signalCode !== null) return resolve();
  hostProcess.once("exit", resolve);
});
// SIGKILL on the runner cannot be forwarded, so the runner escalates on the Host itself and
// stays alive until the Host has exited. Registered before the readiness wait.
const stopHost = async () => {
  try { hostProcess.kill("SIGTERM"); } catch {}
  const escalation = setTimeout(() => { try { hostProcess.kill("SIGKILL"); } catch {} }, 1_000);
  await waitForExit();
  clearTimeout(escalation);
};
process.on("SIGTERM", stopHost);
process.on("SIGINT", stopHost);

let ready = false;
for (let attempt = 0; attempt < 80 && !ready; attempt += 1) {
  if (hostProcess.exitCode !== null || hostProcess.signalCode !== null) break;
  try {
    const info = await request("/api/info");
    if (info?.version === "2.5.1") ready = true;
  } catch {
    await new Promise(r => setTimeout(r, 250));
  }
}

if (!ready) {
  try { hostProcess.kill("SIGKILL"); } catch {}
  await waitForExit();
  console.log(JSON.stringify({ error: "host did not become ready" }));
  process.exit(1);
}

console.log(JSON.stringify({ pid: hostProcess.pid, ready: true }));

await waitForExit();
writeFileSync(hostLogFile, hostLogs);
`;



type ModelIdentity = Readonly<{ providerID: string; modelID: string; variant?: string }>;
type HookEvidence = Readonly<{
  stage: "loaded" | "before" | "after";
  tool?: string;
  parentSessionID: string;
  toolCallID: string;
  requestID?: string;
  agent?: string;
  model?: ModelIdentity;
  description?: string;
  prompt?: string;
  inputSessionID?: string;
  status?: string;
  rawResult?: unknown;
}>;

type ProviderCall = Readonly<{
  /** The provider/model string exactly as the Mock Provider received it. */
  model: string;
  /** Case name when this is a child Session call, taken from its latest user message. */
  childCase?: string;
}>;

/** Exact arguments the Mock Provider puts into the parent's Native `subagent` tool call. */
type SubagentArgs = Readonly<{ agent: string; description: string; prompt: string; model?: string; sessionID?: string }>;

type AcceptanceCase = Readonly<{
  name: string;
  s4On: boolean;
  routingOn: boolean;
  agent: string;
  description: string;
  explicitModel?: string;
  /** Model the child must actually run on. */
  expectedModelID: string;
  /** APPLIED: marker removed and model supplied. PRESERVED: Native input unchanged. */
  expectedInput: "APPLIED" | "PRESERVED";
}>;

type CorrelationRow = Readonly<{
  case: string;
  parentSessionID: string;
  nativeToolCallID?: string;
  childSessionID?: string;
  childParentID?: string;
  hookObservedModel?: ModelIdentity;
  mockProviderRequestedModel?: string;
  childAssistantMessageModel?: ModelIdentity;
  /** UNKNOWN: a link is missing or ambiguous. FAIL: a complete link contradicts the expectation. */
  verdict: "PASS" | "FAIL" | "UNKNOWN";
  reasons: readonly string[];
}>;

/**
 * Text of the latest user message carrying a case token. The Host delivers background subagent results
 * as later user messages, so the newest user message alone does not identify the current call.
 */
function caseText(messages: readonly unknown[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (recordOf(message) && message["role"] === "user") {
      const text = typeof message["content"] === "string" ? message["content"] : JSON.stringify(message["content"]);
      if (/E2E-(?:PARENT|CHILD) /u.test(text)) return text;
    }
  }
  return "";
}

function recordOf(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("local test port unavailable");
  await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return address.port;
}

function waitForExit(process: ChildProcess): Promise<void> {
  if (process.exitCode !== null || process.signalCode !== null) return Promise.resolve();
  return new Promise(resolveExit => process.once("exit", () => resolveExit()));
}

async function stopProcess(process: ChildProcess): Promise<void> {
  if (process.exitCode !== null || process.signalCode !== null) return;
  const exited = waitForExit(process);
  process.kill("SIGTERM");
  // Longer than the runner's own Host escalation, so the runner is not killed while the Host lives.
  await Promise.race([exited, new Promise(resolveDelay => setTimeout(resolveDelay, 5_000))]);
  if (process.exitCode === null && process.signalCode === null) {
    const stopped = waitForExit(process);
    process.kill("SIGKILL");
    await stopped;
  }
}

async function readFirstJsonLine(child: ChildProcess): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const onData = (chunk: unknown) => {
      buffer += String(chunk);
      const newlineIndex = buffer.indexOf("\n");
      if (newlineIndex === -1) return;
      child.stdout?.off("data", onData);
      const line = buffer.slice(0, newlineIndex);
      try {
        resolve(JSON.parse(line) as Record<string, unknown>);
      } catch {
        reject(new Error(`runner output is not JSON: ${line}`));
      }
    };
    child.stdout?.on("data", onData);
    child.once("exit", code => {
      reject(new Error(`runner exited before producing JSON output (exit ${code})`));
    });
  });
}

async function request(baseURL: string, path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${baseURL}${path}`, {
    ...init,
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${DUMMY_PASSWORD}`).toString("base64")}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`OpenCode API returned HTTP ${response.status}`);
  if (response.status === 204) return undefined;
  return response.json() as Promise<unknown>;
}

function jsonPost(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
}

/** Read and parse evidence lines from disk. */
async function readEvidence(evidenceFile: string): Promise<HookEvidence[]> {
  const text = await readFile(evidenceFile, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map(line => JSON.parse(line) as HookEvidence);
}

/** Poll until a predicate succeeds or timeout expires. */
async function poll<T>(
  factory: () => Promise<T | undefined>,
  predicate: (value: T) => boolean,
  timeoutMs: number,
  intervalMs = 250,
): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await factory();
    if (last !== undefined && predicate(last)) return last;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return last;
}

/** Extract the first nested string value under key chain values from an object tree. */
function findNestedString(value: unknown, keys: readonly string[]): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findNestedString(item, keys);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === keys[0] && keys.length === 1 && typeof v === "string") return v;
    const found = findNestedString(v, k === keys[0] ? keys.slice(1) : keys);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Try common locations for a child session ID inside an execute.after result. */
function childSessionIDOf(rawResult: unknown): string | undefined {
  if (rawResult === null || typeof rawResult !== "object") return undefined;
  const result = rawResult as Record<string, unknown>;
  const direct = result["sessionID"];
  if (typeof direct === "string") return direct;
  const output = result["output"];
  if (recordOf(output) && typeof output["sessionID"] === "string") return output["sessionID"];
  const nested = findNestedString(rawResult, ["sessionID"]);
  if (typeof nested === "string") return nested;
  return undefined;
}

describe.skipIf(!RUN_E2E)("OpenCode 2.5.1 S4 subagent routing acceptance", () => {
  it("correlates applied and Native-unchanged subagent calls through Provider and child Message", async () => {
    // Pass the Host executable itself: the probe below runs without HOME, so a wrapper needing it fails.
    const binary = process.env["JUSTICE_OPENCODE_BIN"];
    if (!binary) throw new Error("JUSTICE_OPENCODE_BIN is required for the isolated acceptance run");

    const versionProcess = spawn(binary, ["--version"], { env: { PATH: "/usr/bin:/bin" }, stdio: ["ignore", "pipe", "ignore"] });
    let versionOutput = "";
    versionProcess.stdout?.on("data", chunk => { versionOutput += String(chunk); });
    // An unavailable executable emits "error" and never "exit".
    await new Promise<void>((resolveProbe, rejectProbe) => {
      versionProcess.once("error", rejectProbe);
      versionProcess.once("exit", () => resolveProbe());
    });
    expect(versionOutput.trim()).toBe(EXPECTED_VERSION);

    await mkdir("/tmp/opencode", { recursive: true });
    const root = await mkdtemp(resolve("/tmp/opencode", "justice-s4-routing-"));
    const gitProcess = spawn("git", ["init", "--quiet", root], {
      env: { PATH: "/usr/bin:/bin" },
      stdio: ["ignore", "ignore", "ignore"],
    });
    await waitForExit(gitProcess);
    expect(gitProcess.exitCode).toBe(0);

    const evidenceFile = resolve(root, "evidence.jsonl");
    const hostLogFile = resolve(root, "host-stderr.log");
    const homeDir = resolve(root, "home");
    const hostConfigDir = resolve(homeDir, ".config", "opencode");
    const pluginDir = resolve(root, "justice-plugin");
    const observerDir = resolve(root, "observer-plugin");
    let providerServer: Server | undefined;
    let hostProcess: ChildProcess | undefined;

    try {
      const providerPort = await reservePort();
      /** Parent tool calls still to be generated, keyed by case name. */
      const pendingCalls = new Map<string, SubagentArgs>();
      /** Records of actual Provider HTTP requests. */
      const providerRecords: ProviderCall[] = [];

      providerServer = createServer((request, response) => {
        void (async () => {
          if (request.method !== "POST" || !request.url?.includes("/chat/completions")) {
            response.writeHead(404).end();
            return;
          }
          let data = "";
          for await (const chunk of request) data += String(chunk);
          const body: unknown = JSON.parse(data);
          const model = recordOf(body) && typeof body["model"] === "string" ? body["model"] : "UNKNOWN";
          const messages = recordOf(body) && Array.isArray(body["messages"]) ? body["messages"] : [];
          // Agent turns carry tools; title and summary requests reuse the same user text without them.
          const isAgentTurn = recordOf(body) && Array.isArray(body["tools"]) && body["tools"].length > 0;
          const userText = isAgentTurn ? caseText(messages) : "";
          const childCase = /E2E-CHILD ([a-z0-9-]+)\b/u.exec(userText)?.[1];
          const parentCase = childCase === undefined ? /E2E-PARENT ([a-z0-9-]+)\b/u.exec(userText)?.[1] : undefined;
          const toolArgs = parentCase === undefined ? undefined : pendingCalls.get(parentCase);
          if (parentCase !== undefined && toolArgs !== undefined) pendingCalls.delete(parentCase);
          providerRecords.push({ model, childCase });

          const send = (delta: Record<string, unknown>, finishReason: string | null = null) => {
            response.write(`data: ${JSON.stringify({
              id: `chatcmpl-${providerRecords.length}`,
              object: "chat.completion.chunk",
              created: 1,
              model,
              choices: [{ index: 0, delta, finish_reason: finishReason }],
            })}\n\n`);
          };

          response.writeHead(200, { "content-type": "text/event-stream" });
          if (toolArgs !== undefined) {
            send({
              role: "assistant",
              tool_calls: [{
                index: 0,
                id: `call-${parentCase}`,
                type: "function",
                function: { name: "subagent", arguments: JSON.stringify(toolArgs) },
              }],
            });
            send({}, "tool_calls");
          } else {
            send({ role: "assistant", content: "ROUTING_CHILD_COMPLETE" });
            send({}, "stop");
          }
          response.end("data: [DONE]\n\n");
        })().catch(() => {
          if (!response.headersSent) response.writeHead(500);
          response.end();
        });
      });
      await new Promise<void>((resolveListen, reject) => {
        providerServer?.once("error", reject);
        providerServer?.listen(providerPort, "127.0.0.1", resolveListen);
      });

      await mkdir(hostConfigDir, { recursive: true });
      await mkdir(resolve(homeDir, ".local", "share"), { recursive: true });
      await mkdir(resolve(homeDir, ".cache"), { recursive: true });
      await mkdir(resolve(homeDir, ".local", "state"), { recursive: true });
      await mkdir(pluginDir, { recursive: true });
      await mkdir(observerDir, { recursive: true });
      // OpenCode 2.5.1 only initializes project context and loads plugins after it
      // detects a git repository in the working directory.
      await new Promise<void>((resolveGit, rejectGit) => {
        const git = spawn("git", ["init", "--quiet", root], { env: { PATH: "/usr/bin:/bin" } });
        git.on("exit", code => (code === 0 ? resolveGit() : rejectGit(new Error(`git init exited ${code}`))));
        git.on("error", rejectGit);
      });
      await copyFile(JUSTICE_BUNDLE, resolve(pluginDir, "server.js"));
      await writeFile(resolve(pluginDir, "package.json"), JSON.stringify({
        name: "justice-s4-routing-acceptance",
        type: "module",
        exports: { ".": "./server.js" },
      }), "utf8");
      await symlink(resolve(PROJECT_ROOT, "node_modules"), resolve(pluginDir, "node_modules"), "dir");
      await writeFile(resolve(observerDir, "server.js"), OBSERVER_SERVER, "utf8");
      await writeFile(resolve(observerDir, "package.json"), JSON.stringify({
        name: "justice-s4-routing-acceptance-observer",
        type: "module",
        exports: { ".": "./server.js" },
      }), "utf8");

      await writeFile(resolve(hostConfigDir, "justice.jsonc"), JSON.stringify({
        schemaVersion: 1,
        modelAliases: {
          routeA: { model: "mock/model-a" },
          routeB: { model: "mock/model-b" },
          routeParent: { model: "mock/parent" },
          routeUnknown: { model: "mock/model-u" },
        },
        agents: {
          worker: { model: "@routeA", categories: ["task-a", "task-b", "task-parent", "task-unknown"] },
          pinned: { model: "@routeA", categories: ["task-pinned"] },
        },
        categories: {
          "task-a": { model: "@routeA", agent: "worker" },
          "task-b": { model: "@routeB", agent: "worker" },
          "task-parent": { model: "@routeParent", agent: "worker" },
          "task-unknown": { model: "@routeUnknown", agent: "worker" },
          "task-pinned": { model: "@routeA", agent: "pinned" },
        },
        requests: {
          "request-a": { category: "task-a" },
          "request-b": { category: "task-b" },
          "request-parent": { category: "task-parent" },
          "request-unknown-availability": { category: "task-unknown" },
          "request-pinned": { category: "task-pinned" },
        },
        policy: {
          models: {
            "mock/model-a": { billingRef: "acceptance-a", availability: "AVAILABLE" },
            "mock/model-b": { billingRef: "acceptance-b", availability: "AVAILABLE" },
            "mock/parent": { billingRef: "acceptance-parent", availability: "AVAILABLE" },
            "mock/model-u": { billingRef: "acceptance-u", availability: "UNKNOWN" },
          },
          agents: {
            worker: {
              models: ["mock/model-a", "mock/model-b", "mock/parent", "mock/model-u"],
              categories: ["task-a", "task-b", "task-parent", "task-unknown"],
            },
            pinned: { models: ["mock/model-a"], categories: ["task-pinned"] },
          },
        },
      }), "utf8");

      const hostPort = await reservePort();
      const config = {
        model: "mock/parent",
        default_agent: "build",
        agents: {
          worker: { mode: "subagent", description: "Deterministic test subagent", system: "Follow the prompt." },
          other: { mode: "subagent", description: "Unbound test subagent", system: "Follow the prompt." },
          pinned: { mode: "subagent", description: "Configured-model test subagent", system: "Follow the prompt.", model: "mock/pinned" },
        },
        providers: {
          mock: {
            name: "Local deterministic Mock Provider",
            package: "@opencode/ai/providers/openai-compatible",
            settings: {
              baseURL: `http://127.0.0.1:${providerPort}/v1`,
              apiKey: "acceptance-dummy",
            },
            models: {
              parent: { name: "Parent Mock Model" },
              "model-a": { name: "Request A Mock Model" },
              "model-b": { name: "Request B Mock Model" },
              "model-u": { name: "Unknown Availability Mock Model" },
              pinned: { name: "Agent Configured Mock Model" },
            },
          },
        },
        plugins: [{ package: pluginDir }, { package: observerDir }],
      };
      await writeFile(resolve(hostConfigDir, "opencode.json"), JSON.stringify(config), "utf8");

      // Launch the real OpenCode 2.5.1 host inside an isolated Node runner. Vitest's worker
      // can inherit IPC/control fds that make the host stall after database bootstrap. We use a
      // tiny /bin/sh wrapper to close inherited fds 3..9 and then exec the runner, so libuv's
      // internal fds are created after the cleanup instead of being closed by Node code.
      const runnerFile = resolve(root, "runner.mjs");
      const wrapperFile = resolve(root, "run-runner.sh");
      await writeFile(runnerFile, RUNNER_SOURCE, "utf8");
      const closeFds = Array.from({ length: 7 }, (_, index) => `exec ${index + 3}>&- 2>/dev/null || true`).join("\n");
      await writeFile(wrapperFile, `#!/bin/sh\n${closeFds}\nexec /usr/bin/node "${runnerFile}"\n`, "utf8");
      hostProcess = spawn("/bin/sh", [wrapperFile], {
        cwd: root,
        env: {
          PATH: "/usr/bin:/bin",
          JUSTICE_RUNNER_OPENCODE_BIN: binary,
          JUSTICE_RUNNER_ROOT: root,
          JUSTICE_RUNNER_HOST_PORT: String(hostPort),
          JUSTICE_RUNNER_HOST_LOG_FILE: hostLogFile,
          JUSTICE_RUNNER_EVIDENCE_FILE: evidenceFile,
          JUSTICE_RUNNER_PASSWORD: DUMMY_PASSWORD,
        },
        stdio: ["ignore", "pipe", "ignore"],
      });
      const runnerOutput = await readFirstJsonLine(hostProcess);
      if (!runnerOutput.ready) {
        const hostLogText = await readFile(hostLogFile, "utf8").catch(() => "");
        throw new Error(JSON.stringify({
          runner: runnerOutput,
          hostLogTail: hostLogText.split("\n").filter(l => /plugin|observer|justice|error|fail|hook|loading/i.test(l)).slice(-40).join("\n"),
        }));
      }
      const baseURL = `http://127.0.0.1:${hostPort}`;

      // OpenCode 2.5.1 initializes project context lazily. Probe config/provider so the
      // watcher scans the directory and loads the justice + observer plugins.
      await request(baseURL, "/api/config");
      let bootstrapProviderIDs: string[] = [];
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const providers = await request(baseURL, "/api/provider");
        bootstrapProviderIDs = recordOf(providers) && Array.isArray(providers["data"])
          ? providers["data"].flatMap(provider => recordOf(provider) && typeof provider["id"] === "string" ? [provider["id"]] : [])
          : [];
        if (bootstrapProviderIDs.includes("mock")) break;
        await new Promise(resolveDelay => setTimeout(resolveDelay, 250));
      }
      expect(bootstrapProviderIDs).toContain("mock");

      // Allow the Observer plugin setup to settle before we start reading evidence.
      await new Promise(r => setTimeout(r, 1_000));

      // Wait for the Observer plugin to record its loaded event before starting cases.
      const loadedEvidence = await poll(
        async () => {
          const all = await readEvidence(evidenceFile);
          return all.some(e => e.stage === "loaded") ? all : undefined;
        },
        value => value !== undefined,
        15_000,
      );
      if (loadedEvidence === undefined) {
        const hostLogText = await readFile(hostLogFile, "utf8").catch(() => "");
        const tail = hostLogText.split("\n").filter(l => /plugin|observer|justice|error|fail|hook|loading/i.test(l)).slice(-40).join("\n");
        throw new Error(JSON.stringify({
          observerLoaded: false,
          logFlags: {
            mentionsObserver: /observer/i.test(hostLogText),
            mentionsPlugin: /plugin/i.test(hostLogText),
            mentionsFailure: /error|fail|invalid/i.test(hostLogText),
          },
          hostLogTail: tail,
          rawEvidenceSample: (await readFile(evidenceFile, "utf8").catch(() => "")).split("\n").filter(Boolean).slice(0, 10),
        }));
      }

      const configDocuments = await request(baseURL, "/api/config");
      expect(JSON.stringify(configDocuments)).toContain("mock");
      let providers: unknown = undefined;
      let providerIDs: string[] = [];
      for (let attempt = 0; attempt < 40; attempt += 1) {
        providers = await request(baseURL, "/api/provider");
        providerIDs = recordOf(providers) && Array.isArray(providers["data"])
          ? providers["data"].flatMap(provider => recordOf(provider) && typeof provider["id"] === "string" ? [provider["id"]] : [])
          : [];
        if (providerIDs.includes("mock")) break;
        await new Promise(resolveDelay => setTimeout(resolveDelay, 250));
      }
      const effectiveProviderIDs = Array.isArray(configDocuments)
        ? configDocuments.flatMap(document => recordOf(document) && recordOf(document["info"]) && recordOf(document["info"]["providers"])
          ? Object.keys(document["info"]["providers"])
          : [])
        : [];
      const hostLogText = await readFile(hostLogFile, "utf8").catch(() => "");
      const logFlags = {
        mentionsProvider: /provider/iu.test(hostLogText),
        mentionsPackage: /package|module/iu.test(hostLogText),
        mentionsFailure: /error|fail|invalid|unsupported|not found/iu.test(hostLogText),
      };
      expect(providerIDs, JSON.stringify({
        providerIDs,
        effectiveProviderIDs,
        providerResponseKeys: recordOf(providers) ? Object.keys(providers) : [],
        providerDataLength: recordOf(providers) && Array.isArray(providers["data"]) ? providers["data"].length : null,
        logFlags,
      })).toContain("mock");
      const providerCatalog = await request(baseURL, "/api/model");
      const registeredModelRefs = recordOf(providerCatalog) && Array.isArray(providerCatalog["data"])
        ? providerCatalog["data"].flatMap(model =>
            recordOf(model) && model["providerID"] === "mock" && typeof model["id"] === "string"
              ? [`mock/${model["id"]}`]
              : [],
          )
        : [];
      expect(registeredModelRefs).toContain("mock/model-a");
      expect(registeredModelRefs).toContain("mock/model-b");

      const resolvedLocationResponse = await request(
        baseURL,
        `/api/location?location%5Bdirectory%5D=${encodeURIComponent(root)}`,
      );
      const resolvedLocation = recordOf(resolvedLocationResponse) ? resolvedLocationResponse : undefined;
      const project = resolvedLocation && recordOf(resolvedLocation["project"]) ? resolvedLocation["project"] : undefined;
      expect(
        resolvedLocation && project && typeof project["id"] === "string" &&
          project["id"] !== "global" && project["directory"] === root &&
          project["canonical"] === root && resolvedLocation["directory"] === root,
      ).toBe(true);

      const applied = (name: string, requestID: string, expectedModelID: string): AcceptanceCase => ({
        name, s4On: true, routingOn: true, agent: "worker",
        description: `[justice:${requestID}] inspect the fixture`, expectedModelID, expectedInput: "APPLIED",
      });
      const preserved = (name: string, overrides: Partial<AcceptanceCase> = {}): AcceptanceCase => ({
        name, s4On: true, routingOn: true, agent: "worker",
        description: "[justice:request-a] inspect the fixture",
        // A Native child without any model inherits the parent Session model.
        expectedModelID: "parent", expectedInput: "PRESERVED", ...overrides,
      });
      const cases: readonly AcceptanceCase[] = [
        applied("request-a", "request-a", "model-a"),
        applied("request-b", "request-b", "model-b"),
        preserved("routing-off", { routingOn: false }),
        preserved("s4-off", { s4On: false }),
        preserved("s4-unavailable", { description: "[justice:request-unknown-availability] inspect the fixture" }),
        preserved("marker-invalid", { description: "[justice:bad id] inspect the fixture" }),
        preserved("request-unknown", { description: "[justice:request-missing] inspect the fixture" }),
        preserved("agent-mismatch", { agent: "other" }),
        preserved("explicit-model", { explicitModel: "mock/model-b", expectedModelID: "model-b" }),
        preserved("agent-model", {
          agent: "pinned", description: "[justice:request-pinned] inspect the fixture", expectedModelID: "pinned",
        }),
        // Negative control: request-parent routes to mock/parent, so expecting model-a must be reported as FAIL.
        applied("negative-control", "request-parent", "model-a"),
      ];

      const rows: CorrelationRow[] = [];
      const command = async (name: string, sessionID: string, expected: string): Promise<void> => {
        const response = await request(baseURL, "/api/rpc/justice-s4-advisory/execute", jsonPost({
          input: { command: name, sessionID, directory: root },
        }));
        expect(JSON.stringify(response)).toContain(expected);
      };

      /** Drives one parent tool call and correlates Tool Call -> child Session -> Provider -> Message. */
      const drive = async (
        testCase: AcceptanceCase,
        parentSessionID: string,
        continuedChild?: string,
      ): Promise<CorrelationRow> => {
        const prompt = `E2E-CHILD ${testCase.name} reply with exactly ROUTING_CHILD_COMPLETE.`;
        pendingCalls.set(testCase.name, {
          agent: testCase.agent,
          description: testCase.description,
          prompt,
          ...(testCase.explicitModel === undefined ? {} : { model: testCase.explicitModel }),
          ...(continuedChild === undefined ? {} : { sessionID: continuedChild }),
        });
        const readParent = async (): Promise<Record<string, unknown>> => {
          const value = await request(baseURL, `/api/session/${parentSessionID}`);
          const data = recordOf(value) ? value["data"] : undefined;
          if (!recordOf(data)) throw new Error("parent Session unavailable");
          return data;
        };
        const parentBefore = await readParent();
        await request(baseURL, `/api/session/${parentSessionID}/prompt`, jsonPost({ text: `E2E-PARENT ${testCase.name}` }));

        const hookRows = await poll(
          async () => (await readEvidence(evidenceFile)).filter(e => e.parentSessionID === parentSessionID && e.tool === "subagent"),
          list => {
            const call = list.find(e => e.stage === "before" && e.prompt === prompt);
            return call !== undefined && list.some(e => e.stage === "after" && e.toolCallID === call.toolCallID);
          },
          20_000,
        ) ?? [];
        const befores = hookRows.filter(e => e.stage === "before" && e.prompt === prompt);
        const before = befores.length === 1 ? befores[0] : undefined;
        const afters = hookRows.filter(e => e.stage === "after" && e.toolCallID === before?.toolCallID);
        const childSessionID = afters.length === 1 ? childSessionIDOf(afters[0]?.rawResult) : undefined;

        await poll(
          async () => providerRecords.filter(r => r.childCase === testCase.name),
          list => list.length > 0,
          20_000,
        );
        // Let a duplicate request arrive before counting.
        await new Promise(r => setTimeout(r, 500));
        const providerCalls = providerRecords.filter(r => r.childCase === testCase.name);
        const providerModel = providerCalls.length === 1 ? providerCalls[0]?.model : undefined;

        let childParentID: string | undefined;
        let assistantModel: ModelIdentity | undefined;
        if (childSessionID !== undefined) {
          const childResponse = await request(baseURL, `/api/session/${childSessionID}`).catch(() => undefined);
          const child = recordOf(childResponse) ? childResponse["data"] : undefined;
          childParentID = recordOf(child) && typeof child["parentID"] === "string" ? child["parentID"] : undefined;
          // A continued child already holds older Messages; the newest one belongs to this call.
          const assistants = await poll(
            async () => {
              const value = await request(baseURL, `/api/session/${childSessionID}/message?limit=100&order=asc`).catch(() => undefined);
              const data = recordOf(value) && Array.isArray(value["data"]) ? value["data"] : [];
              return data.filter((m: unknown): m is Record<string, unknown> =>
                recordOf(m) && (m["type"] === "assistant" || m["role"] === "assistant"));
            },
            list => list.length >= (continuedChild === undefined ? 1 : 2),
            10_000,
          ) ?? [];
          const newest = assistants.length >= (continuedChild === undefined ? 1 : 2) ? assistants.at(-1) : undefined;
          if (newest !== undefined && recordOf(newest["model"])) {
            const { providerID, id, variant } = newest["model"];
            if (typeof providerID === "string" && typeof id === "string") {
              assistantModel = { providerID, modelID: id, ...(typeof variant === "string" ? { variant } : {}) };
            }
          }
        }

        const missing: string[] = [];
        if (before === undefined) missing.push(`hook-before=${befores.length}`);
        if (afters.length !== 1) missing.push(`hook-after=${afters.length}`);
        if (childSessionID === undefined) missing.push("child-session");
        if (providerModel === undefined) missing.push(`provider-requests=${providerCalls.length}`);
        if (assistantModel === undefined) missing.push("assistant-message");

        const mismatched: string[] = [];
        if (missing.length === 0 && before !== undefined) {
          const marker = /^\[justice:[^\]]*\] /u;
          const description = testCase.expectedInput === "APPLIED"
            ? testCase.description.replace(marker, "")
            : testCase.description;
          const inputModel = testCase.expectedInput === "APPLIED"
            ? `mock/${testCase.expectedModelID}`
            : testCase.explicitModel;
          const observedModel = before.model === undefined ? undefined : `${before.model.providerID}/${before.model.modelID}`;
          if (before.toolCallID !== `call-${testCase.name}`) mismatched.push(`tool-call=${before.toolCallID}`);
          if (before.description !== description) mismatched.push("description");
          if (observedModel !== inputModel) mismatched.push(`input-model=${observedModel ?? "absent"}`);
          if (providerModel !== testCase.expectedModelID) mismatched.push(`provider=${providerModel}`);
          if (assistantModel?.providerID !== "mock" || assistantModel.modelID !== testCase.expectedModelID) {
            mismatched.push(`assistant=${assistantModel?.modelID}`);
          }
          if (childParentID !== parentSessionID) mismatched.push("child-parent");
          if (continuedChild !== undefined && childSessionID !== continuedChild) mismatched.push("continued-child");
        }
        const parentAfter = await readParent();
        expect(parentAfter["agent"]).toBe(parentBefore["agent"]);
        expect(parentAfter["model"]).toEqual(parentBefore["model"]);

        return {
          case: testCase.name,
          parentSessionID,
          nativeToolCallID: before?.toolCallID,
          childSessionID,
          childParentID,
          hookObservedModel: before?.model,
          mockProviderRequestedModel: providerModel,
          childAssistantMessageModel: assistantModel,
          verdict: missing.length > 0 ? "UNKNOWN" : mismatched.length > 0 ? "FAIL" : "PASS",
          reasons: [...missing, ...mismatched],
        };
      };

      for (const testCase of cases) {
        const createdResponse = await request(baseURL, "/api/session", jsonPost({
          agent: "build",
          model: { providerID: "mock", id: "parent" },
          location: { directory: resolvedLocation?.["directory"] },
        }));
        const created = recordOf(createdResponse) ? createdResponse["data"] : undefined;
        if (!recordOf(created) || typeof created["id"] !== "string") throw new Error("parent Session ID unavailable");
        const parentSessionID = created["id"];

        if (testCase.s4On) await command("justice-s4-on", parentSessionID, "state=ON");
        if (testCase.routingOn) await command("justice-s4-routing-on", parentSessionID, "state=ON");
        const row = await drive(testCase, parentSessionID);
        rows.push(row);

        // Continue the unrouted child with Routing and S4 both ON: it must stay on its model.
        if (testCase.name === "routing-off") {
          await command("justice-s4-routing-on", parentSessionID, "state=ON");
          const continuation = preserved("child-continuation");
          rows.push(row.childSessionID === undefined
            ? { case: continuation.name, parentSessionID, verdict: "UNKNOWN", reasons: ["no-child-to-continue"] }
            : await drive(continuation, parentSessionID, row.childSessionID));
        }
      }

      const report = JSON.stringify({ hostVersion: versionOutput.trim(), rows });
      console.log(report);
      expect(rows, report).toHaveLength(cases.length + 1);
      expect(rows.map(r => `${r.case}=${r.verdict}`), report).toEqual(
        rows.map(r => `${r.case}=${r.case === "negative-control" ? "FAIL" : "PASS"}`),
      );
      // The control may fail only on the intended model difference: the marker was removed
      // ("description" absent) and the Hook, Provider and child Message all used mock/parent.
      expect(rows.find(r => r.case === "negative-control")?.reasons, report).toEqual(
        ["input-model=mock/parent", "provider=parent", "assistant=parent"],
      );
    } finally {
      if (hostProcess) await stopProcess(hostProcess);
      if (providerServer) await closeServer(providerServer);
      // Keep the temporary directory for post-mortem when this test fails.
      // It will be cleaned up by a follow-up run or by the caller.
      await writeFile(resolve(root, "cleanup-marker"), "owned temporary fixture", "utf8");
      if (process.env["JUSTICE_KEEP_FIXTURE"] !== "1") {
        // The Host can still be flushing snapshot objects just after exit; never let cleanup mask a verdict.
        await import("node:fs/promises")
          .then(({ rm }) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
          .catch(() => { console.warn(`temporary fixture was not fully removed: ${root}`); });
      }
    }
  }, 420_000);
});
