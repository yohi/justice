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
  await new Promise(r => setTimeout(r, 500));
  console.log(JSON.stringify({ error: "host did not become ready" }));
  process.exit(1);
}

console.log(JSON.stringify({ pid: hostProcess.pid, ready: true }));

const waitForExit = () => new Promise(resolve => {
  if (hostProcess.exitCode !== null || hostProcess.signalCode !== null) return resolve();
  hostProcess.once("exit", resolve);
});
const onTerm = () => { try { hostProcess.kill("SIGTERM"); } catch {} };
process.on("SIGTERM", onTerm);
process.on("SIGINT", onTerm);
await waitForExit();
writeFileSync(hostLogFile, hostLogs);
`;



type ModelIdentity = Readonly<{ providerID: string; modelID: string; variant?: string }>;
type HookEvidence = Readonly<{
  stage: "loaded" | "before" | "after";
  parentSessionID: string;
  toolCallID: string;
  requestID?: string;
  agent?: string;
  model?: ModelIdentity;
  description?: string;
  status?: string;
  rawResult?: unknown;
}>;

type ProviderCall = Readonly<{
  /** The provider/model string exactly as the Mock Provider received it. */
  model: string;
  /** Names of tools available in this call. */
  toolNames: readonly string[];
  /** Request ID derived from the actual tool_call arguments, not from scanning messages. */
  requestID?: string;
  /** Whether this call belongs to a subagent child session. */
  isChild: boolean;
  /** Unique tool call id from the parent assistant message, when known. */
  toolCallID?: string;
}>;

type CorrelationRow = Readonly<{
  parentSessionID?: string;
  requestID?: string;
  nativeToolCallID?: string;
  childSessionID?: string;
  childParentID?: string;
  agent?: string;
  hookSelectedModel?: ModelIdentity;
  mockProviderRequestedModel?: string;
  childAssistantMessageModel?: ModelIdentity;
  verdict: "PASS" | "FAIL" | "UNKNOWN";
  reason?: string;
}>;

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
  await Promise.race([exited, new Promise(resolveDelay => setTimeout(resolveDelay, 2_000))]);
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

/** Resolve the wrapper to the real OpenCode 2.5.1 host executable.
 *
 * The /home/y_ohi/.local/bin/opencode wrapper refuses to run when HOME is
 * unset or relative (as the test deliberately uses for the --version probe),
 * so we detect that case and redirect to the real ELF binary it points to.
 */
function resolveHostBinary(pathOrWrapper: string): string {
  if (pathOrWrapper === "/home/y_ohi/.local/bin/opencode" || pathOrWrapper === "opencode") {
    return "/home/y_ohi/.local/opt/opencode-v2-2.5.1/node_modules/.bin/opencode";
  }
  return pathOrWrapper;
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
  it("correlates two active S4 Requests for one Native Agent through Provider and child Message", async () => {
    const binaryEnv = process.env["JUSTICE_OPENCODE_BIN"];
    if (!binaryEnv) throw new Error("JUSTICE_OPENCODE_BIN is required for the isolated acceptance run");
    const binary = resolveHostBinary(binaryEnv);

    const versionProcess = spawn(binary, ["--version"], { env: { PATH: "/usr/bin:/bin" }, stdio: ["ignore", "pipe", "ignore"] });
    let versionOutput = "";
    versionProcess.stdout?.on("data", chunk => { versionOutput += String(chunk); });
    await waitForExit(versionProcess);
    expect(versionOutput.trim()).toBe(EXPECTED_VERSION);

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
      /** Tracks Request IDs for which the mock Provider has already generated a subagent tool_call. */
      const subagentGeneratedForRequestID = new Set<string>();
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
          const toolNames = recordOf(body) && Array.isArray(body["tools"])
            ? body["tools"].flatMap(tool => recordOf(tool) && recordOf(tool["function"]) && typeof tool["function"]["name"] === "string"
                ? [tool["function"]["name"] as string]
                : [])
            : [];
          const messages = recordOf(body) && Array.isArray(body["messages"]) ? body["messages"] : [];
          // Identify parent vs child Provider calls structurally. A parent call is the one
          // where the user asks the Native agent to invoke the subagent; child calls carry
          // the routed model and the subagent prompt, but never the parent invocation phrase.
          // This stays correct even when the routed model happens to be "mock/parent".
          const isParentInvocation = messages.some(m => {
            if (!recordOf(m) || m["role"] !== "user") return false;
            const text = typeof m["content"] === "string" ? m["content"] : JSON.stringify(m["content"]);
            return /Invoke worker using Request /u.test(text);
          });
          const isChild = !isParentInvocation;

          // Derive the requestID from the actual tool_call arguments when available (child call),
          // otherwise fall back to scanning the message text for the parent prompt marker.
          let requestID: string | undefined;
          let toolCallID: string | undefined;
          for (const message of messages) {
            if (!recordOf(message) || !Array.isArray(message["tool_calls"])) continue;
            for (const call of message["tool_calls"]) {
              if (!recordOf(call)) continue;
              const fn = recordOf(call["function"]) ? call["function"] : undefined;
              const argsRaw = recordOf(fn) && typeof fn["arguments"] === "string" ? fn["arguments"] : undefined;
              if (argsRaw === undefined) continue;
              let args: unknown;
              try { args = JSON.parse(argsRaw); } catch { continue; }
              if (!recordOf(args) || args["agent"] !== "worker") continue;
              const description = typeof args["description"] === "string" ? args["description"] : undefined;
              const match = description ? /^\[justice:([A-Za-z0-9][A-Za-z0-9._:-]{0,63})\] /u.exec(description) : null;
              if (match) {
                requestID = match[1];
                toolCallID = typeof call["id"] === "string" ? call["id"] : undefined;
                break;
              }
            }
            if (requestID !== undefined) break;
          }
          if (requestID === undefined) {
            // Parent calls carry the desired Request in the latest user prompt; the system guidance
            // may mention all configured requests, so only scan the last user message.
            const userMessages = messages.filter(m => recordOf(m) && m["role"] === "user");
            const lastUser = userMessages[userMessages.length - 1];
            const userText = recordOf(lastUser)
              ? (typeof lastUser["content"] === "string" ? lastUser["content"] : JSON.stringify(lastUser["content"]))
              : "";
            requestID = ["request-a", "request-b", "request-parent"].find(id => userText.includes(id));
          }

          const shouldGenerateSubagent = isParentInvocation &&
            typeof requestID === "string" &&
            toolNames.includes("subagent") &&
            !subagentGeneratedForRequestID.has(requestID);

          const callID = toolCallID ?? `record-${providerRecords.length}`;
          providerRecords.push({ model, toolNames, requestID, isChild, toolCallID: callID });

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
          if (shouldGenerateSubagent) {
            subagentGeneratedForRequestID.add(requestID);
            send({
              role: "assistant",
              tool_calls: [{
                index: 0,
                id: callID,
                type: "function",
                function: {
                  name: "subagent",
                  arguments: JSON.stringify({
                    agent: "worker",
                    description: `[justice:${requestID}] inspect the fixture`,
                    prompt: `Request ${requestID}: reply with exactly ROUTING_CHILD_COMPLETE.`,
                  }),
                },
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
        },
        agents: { worker: { model: "@routeA", categories: ["task-a", "task-b", "task-parent"] } },
        categories: {
          "task-a": { model: "@routeA", agent: "worker" },
          "task-b": { model: "@routeB", agent: "worker" },
          "task-parent": { model: "@routeParent", agent: "worker" },
        },
        requests: {
          "request-a": { category: "task-a" },
          "request-b": { category: "task-b" },
          "request-parent": { category: "task-parent" },
        },
        policy: {
          models: {
            "mock/model-a": { billingRef: "acceptance-a", availability: "AVAILABLE" },
            "mock/model-b": { billingRef: "acceptance-b", availability: "AVAILABLE" },
            "mock/parent": { billingRef: "acceptance-parent", availability: "AVAILABLE" },
          },
          agents: { worker: { models: ["mock/model-a", "mock/model-b", "mock/parent"], categories: ["task-a", "task-b", "task-parent"] } },
        },
      }), "utf8");

      const hostPort = await reservePort();
      const config = {
        model: "mock/parent",
        default_agent: "build",
        agents: {
          worker: { mode: "subagent", description: "Deterministic test subagent", system: "Follow the prompt." },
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

      // Drive one Request at a time; wait for the full correlation before moving to the next.
      const rows: CorrelationRow[] = [];
      const cases: ReadonlyArray<Readonly<{ requestID: string; expectedModelID: string; expectedVerdict: "PASS" | "FAIL" }>> = [
        { requestID: "request-a", expectedModelID: "model-a", expectedVerdict: "PASS" },
        { requestID: "request-b", expectedModelID: "model-b", expectedVerdict: "PASS" },
        // Deliberately expect a non-parent model so the fixture proves structural child
        // detection still works and reports the model mismatch when the child is routed to
        // the same "mock/parent" model the parent session uses.
        { requestID: "request-parent", expectedModelID: "model-a", expectedVerdict: "FAIL" },
      ];
      for (const { requestID, expectedModelID, expectedVerdict } of cases) {
        const createdResponse = await request(baseURL, "/api/session", jsonPost({
          agent: "build",
          model: { providerID: "mock", id: "parent" },
          location: { directory: resolvedLocation?.["directory"] },
        }));
        const created = recordOf(createdResponse) ? createdResponse["data"] : undefined;
        if (!recordOf(created) || typeof created["id"] !== "string") throw new Error("parent Session ID unavailable");
        const parentSessionID = created["id"];
        const beforeParent = created;

        const activated = await request(baseURL, "/api/rpc/justice-s4-advisory/execute", jsonPost({
          input: { command: "justice-s4-on", sessionID: parentSessionID, directory: root },
        }));
        expect(recordOf(activated) && activated["output"]).toBeDefined();
        expect(JSON.stringify(activated)).toContain("state=ON");
        const activatedText = recordOf(activated) && typeof activated["output"] === "object" && activated["output"] !== null
          ? (activated["output"] as Record<string, unknown>)["text"]
          : undefined;
        expect(typeof activatedText === "string" && activatedText.includes(requestID)).toBe(true);

        const routingActivation = await request(baseURL, "/api/rpc/justice-s4-advisory/execute", jsonPost({
          input: { command: "justice-s4-routing-on", sessionID: parentSessionID, directory: root },
        }));
        expect(JSON.stringify(routingActivation)).toContain("state=ON");

        await request(baseURL, `/api/session/${parentSessionID}/prompt`, jsonPost({
          text: `Invoke worker using Request ${requestID}.`,
        }));

        // Wait for the routing Hook to fire and for the child session to be created.
        const relevantEvidence = await poll(
          async () => {
            const all = await readEvidence(evidenceFile);
            return all.filter(e =>
              e.parentSessionID === parentSessionID &&
              e.tool === "subagent" &&
              (e.stage === "before" || e.stage === "after"),
            );
          },
          list => list.length >= 2 && list.some(e => e.stage === "before") && list.some(e => e.stage === "after"),
          20_000,
        );

        const afterParentResponse = await request(baseURL, `/api/session/${parentSessionID}`);
        const afterParent = recordOf(afterParentResponse) ? afterParentResponse["data"] : undefined;
        expect(recordOf(afterParent) && afterParent["agent"]).toBe(beforeParent["agent"]);
        expect(recordOf(afterParent) && afterParent["model"]).toEqual(beforeParent["model"]);

        if (relevantEvidence === undefined || relevantEvidence.length < 2) {
          rows.push({
            parentSessionID,
            requestID,
            verdict: "UNKNOWN",
            reason: `subagent Hook evidence did not appear within timeout (found ${relevantEvidence?.length ?? 0})`,
          });
          continue;
        }

        const before = relevantEvidence.find(e => e.stage === "before");
        const after = relevantEvidence.find(e => e.stage === "after" && e.toolCallID === before?.toolCallID);
        const childSessionID = after !== undefined ? childSessionIDOf(after.rawResult) : undefined;

        // Wait for the Mock Provider to record the child call.
        const providerCall = await poll(
          async () => {
            // Correlate the child Provider request by Request ID rather than tool call ID;
            // the child request body carries the marker in its prompt, not a tool_call id.
            return providerRecords.find(r => r.requestID === requestID && r.isChild);
          },
          r => r !== undefined,
          20_000,
        );

        // Fetch the child session via Session API and verify parentID.
        let childParentID: string | undefined;
        let assistantModel: ModelIdentity | undefined;
        if (childSessionID !== undefined) {
          const childResponse = await request(baseURL, `/api/session/${childSessionID}`).catch(() => undefined);
          const child = recordOf(childResponse) ? childResponse["data"] : undefined;
          childParentID = recordOf(child) && typeof child["parentID"] === "string" ? child["parentID"] : undefined;

          const assistantMessage = await poll(
            async () => {
              const childMessagesResponse = await request(baseURL, `/api/session/${childSessionID}/message?limit=100&order=asc`).catch(() => undefined);
              const childMessages = recordOf(childMessagesResponse) && Array.isArray(childMessagesResponse["data"])
                ? childMessagesResponse["data"]
                : [];
              return childMessages.find((message: unknown) =>
                recordOf(message) && (message["type"] === "assistant" || message["role"] === "assistant")
              );
            },
            m => m !== undefined,
            10_000,
          );
          if (recordOf(assistantMessage) && recordOf(assistantMessage["model"])) {
            assistantModel = {
              providerID: typeof assistantMessage["model"]["providerID"] === "string" ? assistantMessage["model"]["providerID"] : "",
              modelID: typeof assistantMessage["model"]["id"] === "string" ? assistantMessage["model"]["id"] : "",
              ...(typeof assistantMessage["model"]["variant"] === "string"
                ? { variant: assistantMessage["model"]["variant"] }
                : {}),
            };
          }
        }

        const hookModel = before?.model;
        const hookOK = hookModel?.providerID === "mock" && hookModel.modelID === expectedModelID;
        const providerOK = providerCall?.model === expectedModelID;
        const childOK = childSessionID !== undefined && childParentID === parentSessionID;
        const assistantOK = assistantModel?.providerID === "mock" && assistantModel.modelID === expectedModelID;

        let verdict: "PASS" | "FAIL" | "UNKNOWN" = "UNKNOWN";
        let reason: string | undefined;
        if (hookOK && providerOK && childOK && assistantOK) {
          verdict = "PASS";
        } else {
          verdict = "FAIL";
          const parts: string[] = [];
          if (!hookOK) parts.push(`hook=${hookModel?.providerID}/${hookModel?.modelID ?? "?"}`);
          if (!providerOK) parts.push(`provider=${providerCall?.model ?? "?"}`);
          if (!childOK) parts.push(`child=${childSessionID ?? "?"}/parent=${childParentID ?? "?"}`);
          if (!assistantOK) parts.push(`assistant=${assistantModel?.providerID}/${assistantModel?.modelID ?? "?"}`);
          reason = parts.join(" ");
        }
        if (verdict !== "UNKNOWN") {
          expect(verdict, reason).toBe(expectedVerdict);
        }

        rows.push({
          parentSessionID,
          requestID,
          nativeToolCallID: before?.toolCallID,
          childSessionID,
          childParentID: childParentID,
          agent: before?.agent,
          hookSelectedModel: hookModel,
          mockProviderRequestedModel: providerCall?.model,
          childAssistantMessageModel: assistantOK ? assistantModel : assistantModel,
          verdict,
          reason,
        });
      }

      const passRows = rows.filter(r => r.requestID === "request-a" || r.requestID === "request-b");
      const parentRow = rows.find(r => r.requestID === "request-parent");
      expect(passRows.map(r => r.verdict), JSON.stringify({
        observerLoaded: true,
        rows,
        providerCalls: providerRecords.map(r => ({ model: r.model, requestID: r.requestID, isChild: r.isChild, toolCallID: r.toolCallID })),
      })).toEqual(["PASS", "PASS"]);
      expect(rows.every(r => r.childParentID === r.parentSessionID)).toBe(true);
      expect(parentRow?.verdict).toBe("FAIL");
      expect(parentRow?.mockProviderRequestedModel).toBe("parent");
      expect(parentRow?.childAssistantMessageModel?.modelID).toBe("parent");
    } finally {
      if (hostProcess) await stopProcess(hostProcess);
      if (providerServer) await closeServer(providerServer);
      // Keep the temporary directory for post-mortem when this test fails.
      // It will be cleaned up by a follow-up run or by the caller.
      await writeFile(resolve(root, "cleanup-marker"), "owned temporary fixture", "utf8");
      if (process.env["JUSTICE_KEEP_FIXTURE"] !== "1") {
        await import("node:fs/promises").then(({ rm }) => rm(root, { recursive: true, force: true }));
      }
    }
  }, 180_000);
});
