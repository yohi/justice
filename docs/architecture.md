# Architecture

[README](../README.md) · [Technical specification](../SPEC.md)

## Responsibility model

Superpowers describes desired state; OpenCode and its agents execute; Justice relates observation, evidence and advice to that work. It is not an autonomous executor or an authorization boundary. Native OpenCode owns execution and permissions; the Human Owner owns approval, risk acceptance and completion decisions. Optional specialist-agent libraries remain independent. V1 and V2 use different integration paths. See the recommended [V2 development workflow](usage.md#v2-development-workflow).

## Runtime entry points

| Entry | Responsibility |
| --- | --- |
| @yohi/justice, @yohi/justice/opencode | V1 factory and lifecycle hooks |
| @yohi/justice/server | V2 server setup, tools, RPC and state |
| @yohi/justice/tui | Native commands, dialogs and transient drafts |
| @yohi/justice/core | Library exports |
| @yohi/justice/runtime | Node filesystem entry |

See [package.json](../package.json). V1 connects OpenCodeAdapter to JusticePlugin, PlanBridge, TaskFeedback, Loop, Compaction and Observation handlers. V2 registers independent capabilities, not all V1 lifecycle hooks.

## Component map

| Area | Implementation |
| --- | --- |
| V1 integration | [JusticePlugin](../src/core/justice-plugin.ts), [adapter](../src/runtime/opencode-adapter.ts), [hooks](../src/hooks/) |
| Evidence and quality | [observation handler](../src/hooks/observation-handler.ts), [v2 core](../src/core/v2/), [log](../src/runtime/observation-log-store.ts) |
| S1 diagnostics | [S1-a](../src/core/s1a/), [S1-b](../src/core/s1b/), [S1-c](../src/core/s1c/), [S1-d](../src/core/s1d/) |
| Offline adapter | [S2-b](../src/runtime/s2b-offline-adapter.ts) |
| Strict Assurance | [daily-superpowers](../src/runtime/daily-superpowers.ts), [diagnostic](../src/runtime/daily-advisory.ts) |
| Daily Advisory | [commands](../src/runtime/daily-advisory-commands.ts), [report](../src/runtime/daily-advisory-report.ts), [core](../src/core/daily-advisory/) |
| S4 | [plugin](../src/runtime/s4-plugin.ts), [resolver](../src/core/s4-resolution.ts), [configuration](../src/core/s4-model-config/) |
| Model Manager | [TUI](../src/runtime/s4-model-tui.ts), [RPC](../src/runtime/s4-model-config/manager-rpc.ts), [store](../src/runtime/s4-model-config/store.ts) |
| Native filesystem | [Rust N-API](../native/review-artifact-linux/), [provider](../src/runtime/linux-review-artifact-provider.ts) |

## V2 server and TUI

The server owns Daily and S4 activation state and configuration observation. The TUI owns native command registration, selection, pagination and notifications, including temporary model drafts. It calls three independent RPC services: justice-daily-advisory, justice-s4-advisory and justice-model-config. RPC is not human authority. Display does not itself inject a report into a model; S4 separately supplies bounded candidate guidance to matching parent context.

## Compatibility and limitations

| Capability | Boundary |
| --- | --- |
| V1 workflow | Not ported to V2 |
| V2 host | OpenCode/SDK 2.3.2 established target; 2.5.1 has bounded v6.7.2 Server and Native TUI evidence for Daily, representative S4 and Model Manager paths; see [installation](installation.md#choose-a-host) for limits |
| V2 review | Summary only; resolution denied |
| Daily Advisory | Limited observations, not a formal gate |
| Strict Assurance | Separate opt-in, bounded Owner input |
| S4 | Guidance only, no authenticated authority, native application or quota enforcement |
| Model Manager | Read/draft/preview, no production save, existing session only |
| Native filesystem | Linux-specific; [verification reference](agents/review-artifact-linux-provider.md) |

Mock-host and fixed-host scenarios do not establish arbitrary host compatibility or real-LLM adherence. See [operations](operations.md) and [historical evidence](../SPEC.md#historical-evidence-and-governance).
