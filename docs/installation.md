# Installation

[README](../README.md) · [Architecture](architecture.md)

## Choose a host

V1 exports the factory at @yohi/justice and @yohi/justice/opencode. V2 resolves the package's ./server and ./tui exports. Do not assume V1 hook behavior in V2.

V2's established target is OpenCode 2.3.2 with @opencode/plugin@2.3.2. OpenCode 2.5.1 with @opencode/plugin@2.5.1 has bounded compatibility evidence, including actual Native TUI interaction with Justice v6.7.2; do not treat 2.5.1 as fully supported. The SDK is an optional peer and must be provided explicitly. NodeNext consumers with full dependency checking may also need @types/json-schema@7.0.15 for the upstream SDK dependency.

### OpenCode 2.5.1 evidence boundary

The owner-reported automated acceptance in [#456](https://github.com/yohi/justice/issues/456) used a local isolated build of the [v6.7.2 release source](https://github.com/yohi/justice/releases/tag/v6.7.2), revision `9ec6644c2778947cf87bac45b7fb868be2d873f8`, with fixed OpenCode 2.5.1. [PR #459](https://github.com/yohi/justice/pull/459) corrected Daily RPC Location routing and missing-session error recognition.

- Actual PTY-driven Native TUI: Home ON, READY, REPORT, REVIEW, OFF; shared-service project/session separation; representative Standalone, S4 ON/OFF and Model Manager; Strict Assurance remained OFF.
- 514 regression tests and 10 real-filesystem tests passed per the acceptance report. Invalid Location, missing session and RPC failure handling were checked through regression tests; no invalid RPC was injected into the live TUI.
- This was not registry-package installation or normal-host deployment. The reported artifact hashes and local evidence were not independently recomputed for this documentation update. Earlier bounded mock-provider evidence for model guidance and Presets does not establish all request paths, real-LLM adherence or measured benefit.
- Freedom coexistence, effective permission and profile boundaries, other host versions, general production compatibility and the existing Strict/Production restrictions are not established or lifted by this acceptance.

## Package installation

The package publishes to GitHub Packages. Configure an authorized package-read credential, without committing or exposing it. For example, use the user's npm registry configuration:

```ini
@yohi:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Obtain the selected package and matching V2 SDK in the environment used by the host:

```bash
npm install @yohi/justice @opencode/plugin@2.3.2
```

For the bounded OpenCode 2.5.1 path, install the matching SDK explicitly:

```bash
npm install @yohi/justice @opencode/plugin@2.5.1
```

Register the V2 package entry as in the [Quick Start](../README.md#quick-start), then restart OpenCode. Check [releases](https://github.com/yohi/justice/releases) and pin an intended version for reproducibility. Repository version and published package availability are distinct. Recorded V2 host tests used an unpacked local package with a mock provider; registry-based host installation/update is not established by this evidence.

## Local build

Use the devcontainer and Bun per [AGENTS.md](../AGENTS.md). Clone the repository, select the intended revision, run bun install --frozen-lockfile and bun run build. For Linux native review artifact capability see [the provider reference](agents/review-artifact-linux-provider.md).

For V2, use a local package directory containing its manifest, built files and runtime dependencies. A direct JS-file path in plugins[].package is not supported by the fixed host. The package must expose both ./server and ./tui to provide native commands. Use the actual package layout defined by [package.json](../package.json), rather than a single copied server JS file.

## V1 installation

With V1 and registry authentication configured, use the V1 host installation command:

```bash
opencode plugin @yohi/justice
```

For a local V1 build, use its plugin array with an absolute path to dist/opencode-plugin.js. The factory provides hooks; do not manually duplicate them. See [V1 workflow](usage.md#v1-workflow) and [doctor](operations.md#doctor). Do not use V1 configuration syntax for V2.

## Verification

V2: select a session and run /justice-status. A server result confirms basic RPC/UI connectivity, not valid baseline or completed observation. V1: use justice doctor and relevant host logs. See [operations](operations.md) for diagnostics and [release runbook](release/rc-runbook.md) for release/rollback.
