import { describe, expect, it } from "vitest";
import { appendFile, copyFile, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RUN_E2E = process.env["JUSTICE_RUN_S4_SUBAGENT_ROUTING_E2E"] === "1";
const EXPECTED_VERSION = "opencode v2.5.1";
const DUMMY_PASSWORD = "justice-routing-acceptance-dummy";
const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const JUSTICE_BUNDLE = resolve(PROJECT_ROOT, "dist/opencode-v2-plugin.js");
const EVIDENCE_FILE_ENV = "JUSTICE_ROUTING_EVIDENCE_FILE";
const OBSERVER_SERVER = `import { appendFile } from "node:fs/promises";
const evidenceFile = process.env[${JSON.stringify(EVIDENCE_FILE_ENV)}];
const modelOf = (value) => value && typeof value === "object" ? {
  providerID: typeof value.providerID === "string" ? value.providerID : undefined,
  modelID: typeof value.modelID === "string" ? value.modelID : undefined,
  variant: typeof value.variant === "string" ? value.variant : undefined,
} : undefined;
const requestIDOf = (value) => {
  if (typeof value !== "string") return undefined;
  const match = /^\[justice:([A-Za-z0-9][A-Za-z0-9._:-]{0,63})\] /u.exec(value);
  return match?.[1];
};
const childIDOf = (value) => {
  if (!value || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.map(childIDOf).find(Boolean);
  for (const [key, child] of Object.entries(value)) {
    if (key === "sessionID" && typeof child === "string") return child;
    const nested = childIDOf(child);
    if (nested) return nested;
  }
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
      });
    });
    await tool.hook("execute.after", async (event) => {
      await record({
        stage: "after",
        tool: event.tool,
        parentSessionID: event.sessionID,
        toolCallID: event.id,
        requestID: event.input && typeof event.input === "object" ? requestIDOf(event.input.description) : undefined,
        agent: event.input && typeof event.input === "object" && typeof event.input.agent === "string" ? event.input.agent : undefined,
        model: event.input && typeof event.input === "object" ? modelOf(event.input.model) : undefined,
        childSessionID: event.tool === "subagent" && event.status === "completed" ? childIDOf(event.result) : undefined,
      });
    });
  },
};
`;

type ModelIdentity = Readonly<{ providerID: string; modelID: string; variant?: string }>;
type HookEvidence = Readonly<{
  stage: "loaded" | "before" | "after";
  parentSessionID: string;
  toolCallID: string;
  requestID?: string;
  agent?: string;
  model?: ModelIdentity;
  childSessionID?: string;
}>;
type ProviderRecord = Readonly<{
  model: string;
  toolNames: readonly string[];
  requestID?: string;
  isChild: boolean;
}>;
type OpenCodeHost = Readonly<{ baseURL: string; stop(): Promise<void> }>;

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

describe.skipIf(!RUN_E2E)("OpenCode 2.5.1 S4 subagent routing acceptance", () => {
  it("correlates two active S4 Requests for one Native Agent through Provider and child Message", async () => {
    const binary = process.env["JUSTICE_OPENCODE_BIN"];
    if (!binary) throw new Error("JUSTICE_OPENCODE_BIN is required for the isolated acceptance run");
    const versionProcess = spawn(binary, ["--version"], { env: { PATH: "/usr/bin:/bin" }, stdio: ["ignore", "pipe", "ignore"] });
    let versionOutput = "";
    versionProcess.stdout?.on("data", chunk => { versionOutput += String(chunk); });
    await waitForExit(versionProcess);
    expect(versionOutput.trim()).toBe(EXPECTED_VERSION);

    const root = await mkdtemp(resolve(tmpdir(), "justice-s4-routing-"));
    const gitProcess = spawn("git", ["init", "--quiet", root], {
      env: { PATH: "/usr/bin:/bin" },
      stdio: ["ignore", "ignore", "ignore"],
    });
    await waitForExit(gitProcess);
    expect(gitProcess.exitCode).toBe(0);
    const evidenceFile = resolve(root, "evidence.jsonl");
    const hostConfigDir = resolve(root, "home", ".config", "opencode");
    const pluginDir = resolve(root, "justice-plugin");
    const observerDir = resolve(root, "observer-plugin");
    let providerServer: Server | undefined;
    let hostProcess: ChildProcess | undefined;
    const providerRecords: ProviderRecord[] = [];
    const handledRequests = new Set<string>();
    let serverDiagnostics = "";
    try {
      const providerPort = await reservePort();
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
                ? [tool["function"]["name"]]
                : [])
            : [];
          const messages = recordOf(body) && Array.isArray(body["messages"]) ? body["messages"] : [];
          const isChild = JSON.stringify(messages).includes("You are a subagent spawned by another session");
          const requestID = ["request-a", "request-b"].find(id => JSON.stringify(messages).includes(id));
          providerRecords.push({ model, toolNames, requestID, isChild });
          const isParent = model === "parent";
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
          if (isParent && requestID !== undefined && !handledRequests.has(requestID) && toolNames.includes("subagent")) {
            handledRequests.add(requestID);
            send({
              role: "assistant",
              tool_calls: [{
                index: 0,
                id: `call_${requestID}`,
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
      await mkdir(pluginDir, { recursive: true });
      await mkdir(observerDir, { recursive: true });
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
        },
        agents: { worker: { model: "@routeA", categories: ["task-a", "task-b"] } },
        categories: {
          "task-a": { model: "@routeA", agent: "worker" },
          "task-b": { model: "@routeB", agent: "worker" },
        },
        requests: { "request-a": { category: "task-a" }, "request-b": { category: "task-b" } },
        policy: {
          models: {
            "mock/model-a": { billingRef: "acceptance-a", availability: "AVAILABLE" },
            "mock/model-b": { billingRef: "acceptance-b", availability: "AVAILABLE" },
          },
          agents: { worker: { models: ["mock/model-a", "mock/model-b"], categories: ["task-a", "task-b"] } },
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
      hostProcess = spawn(binary, ["serve", "--hostname", "127.0.0.1", "--port", String(hostPort)], {
        cwd: root,
        env: {
          PATH: "/usr/bin:/bin",
          HOME: resolve(root, "home"),
          XDG_CONFIG_HOME: resolve(root, "home", ".config"),
          XDG_DATA_HOME: resolve(root, "home", ".local", "share"),
          XDG_CACHE_HOME: resolve(root, "home", ".cache"),
          XDG_STATE_HOME: resolve(root, "home", ".local", "state"),
          OPENCODE_DISABLE_PROJECT_CONFIG: "1",
          OPENCODE_DISABLE_MODELS_FETCH: "1",
          OPENCODE_DISABLE_AUTOUPDATE: "1",
          OPENCODE_DISABLE_CLAUDE_CODE: "1",
          OPENCODE_PRINT_LOGS: "1",
          OPENCODE_LOG_LEVEL: "DEBUG",
          OPENCODE_SERVER_PASSWORD: DUMMY_PASSWORD,
          [EVIDENCE_FILE_ENV]: evidenceFile,
        },
        stdio: ["ignore", "ignore", "pipe"],
      });
      hostProcess.stderr?.on("data", chunk => { serverDiagnostics += String(chunk); });
      const baseURL = `http://127.0.0.1:${hostPort}`;
      let ready = false;
      for (let attempt = 0; attempt < 80 && !ready; attempt += 1) {
        if (hostProcess.exitCode !== null || hostProcess.signalCode !== null) {
          throw new Error(JSON.stringify({
            startup: "host-exited",
            exitCode: hostProcess.exitCode,
            signalCode: hostProcess.signalCode,
            logs: {
              mentionsUnknownFlag: /unknown (?:option|flag|argument)|unrecognized/iu.test(serverDiagnostics),
              mentionsStandalone: /standalone/iu.test(serverDiagnostics),
              mentionsBind: /address already in use|listen|bind/iu.test(serverDiagnostics),
              mentionsProvider: /provider/iu.test(serverDiagnostics),
              mentionsFailure: /error|fail|invalid/iu.test(serverDiagnostics),
            },
          }));
        }
        try {
          const info = await request(baseURL, "/api/info", { signal: AbortSignal.timeout(1_000) });
          ready = recordOf(info) && info["version"] === EXPECTED_VERSION.slice("opencode v".length);
        } catch {
          await new Promise(resolveDelay => setTimeout(resolveDelay, 250));
        }
      }
      expect(ready).toBe(true);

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
      const logFlags = {
        mentionsProvider: /provider/iu.test(serverDiagnostics),
        mentionsPackage: /package|module/iu.test(serverDiagnostics),
        mentionsFailure: /error|fail|invalid|unsupported|not found/iu.test(serverDiagnostics),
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

      const evidence: HookEvidence[] = [];
      const sessions: string[] = [];
      for (const requestID of ["request-a", "request-b"]) {
        const createdResponse = await request(baseURL, "/api/session", jsonPost({
          agent: "build",
          model: { providerID: "mock", id: "parent" },
          location: { directory: resolvedLocation?.["directory"] },
        }));
        const created = recordOf(createdResponse) ? createdResponse["data"] : undefined;
        if (!recordOf(created) || typeof created["id"] !== "string") throw new Error("parent Session ID unavailable");
        const parentSessionID = created["id"];
        sessions.push(parentSessionID);
        const beforeParent = created;
        const activated = await request(baseURL, "/api/rpc/justice-s4-advisory/execute", jsonPost({
          input: { command: "justice-s4-on", sessionID: parentSessionID, directory: root },
        }));
        expect(recordOf(activated) && activated["output"]).toBeDefined();
        expect(JSON.stringify(activated)).toContain("state=ON");
        expect(JSON.stringify(activated)).toContain(requestID);
        const routingActivation = await request(baseURL, "/api/rpc/justice-s4-advisory/execute", jsonPost({
          input: { command: "justice-s4-routing-on", sessionID: parentSessionID, directory: root },
        }));
        expect(JSON.stringify(routingActivation)).toContain("state=ON");
        const promptResponse = await request(baseURL, `/api/session/${parentSessionID}/prompt`, jsonPost({
          text: `Invoke worker using Request ${requestID}.`,
        }));
        expect(promptResponse).toBeDefined();

        const afterParentResponse = await request(baseURL, `/api/session/${parentSessionID}`);
        const afterParent = recordOf(afterParentResponse) ? afterParentResponse["data"] : undefined;
        expect(recordOf(afterParent) && afterParent["agent"]).toBe(beforeParent["agent"]);
        expect(recordOf(afterParent) && afterParent["model"]).toEqual(beforeParent["model"]);
        const evidenceText = await readFile(evidenceFile, "utf8").catch(() => "");
        const parsedEvidence = evidenceText.split("\n").filter(Boolean)
          .map(line => JSON.parse(line) as HookEvidence)
        evidence.push(...parsedEvidence);
      }

      const rows = await Promise.all(["request-a", "request-b"].map(async requestID => {
        const expectedModelID = requestID === "request-a" ? "model-a" : "model-b";
        const before = evidence.find(row =>
          row.stage === "before" && row.requestID === requestID && row.agent === "worker" &&
          row.model?.providerID === "mock" && row.model.modelID === expectedModelID,
        );
        const after = before && evidence.find(row => row.stage === "after" && row.parentSessionID === before.parentSessionID && row.toolCallID === before.toolCallID);
        const childSessionID = after?.childSessionID;
        const providerRecord = providerRecords.find(record =>
          record.requestID === requestID && record.isChild && record.model === expectedModelID,
        );
        const childMessagesResponse = childSessionID
          ? await request(baseURL, `/api/session/${childSessionID}/message?limit=100&order=asc`)
          : undefined;
        const childMessages = recordOf(childMessagesResponse) && Array.isArray(childMessagesResponse["data"])
          ? childMessagesResponse["data"]
          : [];
        const assistantMessage = childMessages.find(message => recordOf(message) && message["type"] === "assistant");
        const assistantModel = recordOf(assistantMessage) && recordOf(assistantMessage["model"])
          && typeof assistantMessage["model"]["id"] === "string"
          && typeof assistantMessage["model"]["providerID"] === "string"
          ? {
              providerID: assistantMessage["model"]["providerID"],
              modelID: assistantMessage["model"]["id"],
              ...(typeof assistantMessage["model"]["variant"] === "string"
                ? { variant: assistantMessage["model"]["variant"] }
                : {}),
            }
          : undefined;
        return {
          parentSessionID: before?.parentSessionID,
          requestID: before?.requestID,
          nativeToolCallID: before?.toolCallID,
          childSessionID,
          agent: before?.agent,
          hookSelectedModel: before?.model,
          mockProviderRequestedModel: providerRecord?.model,
          childAssistantMessageModel: assistantModel,
          verdict: before && after && childSessionID && providerRecord && assistantModel &&
            assistantModel.providerID === before.model?.providerID &&
            assistantModel.modelID === before.model.modelID &&
            assistantModel.variant === before.model.variant
            ? "PASS"
            : "UNKNOWN",
        };
      }));
      expect(rows.map(row => row.verdict), JSON.stringify({
        observerLoaded: evidence.some(row => row.stage === "loaded"),
        hookRows: evidence.filter(row => row.stage !== "loaded").map(row => ({
          stage: row.stage,
          parentSessionID: row.parentSessionID,
          toolCallID: row.toolCallID,
          requestID: row.requestID,
          agent: row.agent,
          model: row.model,
          childSessionID: row.childSessionID,
        })),
        providerCalls: providerRecords.map(record => ({
          model: record.model,
          toolNames: record.toolNames,
          requestID: record.requestID,
          isChild: record.isChild,
        })),
        rows,
      })).toEqual(["PASS", "PASS"]);
      expect(rows[0]?.hookSelectedModel?.modelID).toBe("model-a");
      expect(rows[1]?.hookSelectedModel?.modelID).toBe("model-b");
      expect(rows[0]?.childSessionID).not.toBe(rows[1]?.childSessionID);
      expect(sessions).toHaveLength(2);
    } finally {
      if (hostProcess) await stopProcess(hostProcess);
      if (providerServer) await closeServer(providerServer);
      await writeFile(resolve(root, "cleanup-marker"), "owned temporary fixture", "utf8");
      await import("node:fs/promises").then(({ rm }) => rm(root, { recursive: true, force: true }));
    }
  }, 180_000);
});
