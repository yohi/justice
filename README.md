# Justice

[日本語](README.ja.md)

[![CI](https://github.com/yohi/justice/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/yohi/justice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yohi/justice)](https://github.com/yohi/justice/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-blue)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/github/license/yohi/justice)](LICENSE)

Quality control and model-selection assistance for AI-assisted development in OpenCode.

Justice connects plan-driven development (including Superpowers) with execution and evidence. It helps developers distinguish agent completion claims from observed results, inspect development activity, and choose model candidates without taking over execution.

> [!IMPORTANT]
> OpenCode V1 and V2 have different integration contracts. The established V2 target is OpenCode 2.3.2. OpenCode 2.5.1 has bounded Server and Native TUI acceptance evidence for Justice v6.7.2, not general production compatibility. Daily Advisory and S4 guidance are opt-in, session-scoped and advisory only. Model Manager previews changes but cannot save configuration files or apply models to native execution.

## Quick Start

For the established OpenCode V2 target, obtain the package from GitHub Packages using authorized package-read credentials. Prepare OpenCode 2.3.2 and its matching SDK following [installation](docs/installation.md). For OpenCode 2.5.1, use the matching SDK and see the bounded v6.7.2 evidence and remaining gaps in [installation](docs/installation.md). Register the package with the host's V2 package entry format, restart the host, select a session and run the three commands below.

```jsonc
{
  "plugins": [{ "package": "@yohi/justice" }]
}
```

```text
/justice-status
/justice-on
/justice-report
```

Success means that the native commands are available and the status/report dialogs return server results. A usable Git baseline needs an initial commit and no staged changes. An unavailable baseline is not successful observation. See [Daily Advisory](docs/usage.md#daily-advisory).

Available real-host evidence covers local unpacked packages with a fixed host and mock provider, not registry-based host installation or general production compatibility.

## Features

| Feature | OpenCode V1 | OpenCode V2 |
| --- | --- | --- |
| Plan integration, task enrichment and feedback | V1 hooks | Not ported |
| Quality Control Plane observation and automatic gate advice | V1 hooks | Not a general V1 hook port |
| Review summary (justice_review) | Available | Available; resolution denied |
| Daily Advisory | — | Native TUI, opt-in |
| Strict Assurance | — | Separate opt-in, bounded task diagnostics |
| S4 model guidance | — | Native TUI, opt-in |
| Model Manager | — | Read, draft, preview and manual edit guidance |
| Model Presets | — | Independent opt-in model-specific context |

## How It Works

Superpowers supplies desired outcomes and plans; OpenCode agents execute work. Justice supplies the observation, evidence and advisory layer. On V2 the server owns state and the native TUI calls RPC to display results directly, without an LLM rendering them. See [architecture](docs/architecture.md) and [technical specification](SPEC.md).

For a practical evidence-driven workflow with human decision checkpoints, optional specialist agents and automated runtime acceptance, see [V2 development workflow](docs/usage.md#v2-development-workflow).

## Usage

| I want to... | Start here |
| --- | --- |
| Inspect daily work | [Daily Advisory](docs/usage.md#daily-advisory) |
| Configure recommendations | [S4 configuration](docs/configuration.md#s4-model-configuration) |
| Browse and draft model settings | [Model Manager](docs/usage.md#model-manager) |
| Use the older plan/delegation workflow | [V1 workflow](docs/usage.md#v1-workflow) |
| Diagnose a load or observation issue | [Operations](docs/operations.md) |
| Develop Justice with an agent | [AGENTS.md](AGENTS.md) |

## Configuration

S4 reads justice.jsonc from the server's Global OpenCode configuration directory and the verified project's .opencode directory. Policy is Global only; edited configuration requires explicit session reactivation. See [configuration](docs/configuration.md) for examples, precedence and legacy settings.

## Documentation

- [Installation](docs/installation.md)
- [Usage](docs/usage.md) · [日本語](docs/usage.ja.md)
- [Configuration reference](docs/configuration.md)
- [Model selection guide](docs/model-selection.md)
- [Architecture and compatibility](docs/architecture.md)
- [Operations and troubleshooting](docs/operations.md)
- [Technical specification](SPEC.md)
- [Agent instructions](AGENTS.md)
- [Release history](CHANGELOG.md) and [release runbook](docs/release/rc-runbook.md)

## Development

Use the repository devcontainer and Bun. Follow [AGENTS.md](AGENTS.md) for commands and verification requirements.

## License

See [LICENSE](LICENSE).
