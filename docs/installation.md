# Installation

[README](../README.md) · [Architecture](architecture.md)

## Choose a host

V1 exports the factory at @yohi/justice and @yohi/justice/opencode. V2 resolves the package's ./server and ./tui exports. Do not assume V1 hook behavior in V2.

V2's established target is OpenCode 2.3.2 with @opencode/plugin@2.3.2. OpenCode 2.5.1 with @opencode/plugin@2.5.1 has partial compatibility evidence: the isolated Host loaded the Server plugin and served its Daily Advisory RPCs. Native TUI loading and interaction, Model Preset behavior, and Freedom/Profile coexistence remain unverified; do not treat 2.5.1 as fully supported. The SDK is an optional peer and must be provided explicitly. NodeNext consumers with full dependency checking may also need @types/json-schema@7.0.15 for the upstream SDK dependency.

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

For the limited OpenCode 2.5.1 Server-plugin evidence, install the matching SDK explicitly:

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
