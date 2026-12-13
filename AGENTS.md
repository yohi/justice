# Justice Plugin — Agent Guide

## Overview (WHY & WHAT)

Justice is an OpenCode plugin for plan-driven development, quality observation and advisory model guidance. The V1 Superpowers/oh-my-openagent path and V2 native server/TUI paths are distinct; do not infer V2 capability from V1 hooks.

- **Thinking Plane**: Superpowers (`plan.md`, `design.md`) — Desired State
- **Execution Plane**: V1 oh-my-openagent (`task()`); V2 OpenCode native agents/tools — Actual State
- **Quality Control Plane**: Justice — V1 advisory gates; V2 bounded observation and guidance, not a formal verdict; never executes directly
- **Authority**: Human Owner — authorization, risk acceptance and completion decisions; see [V2 development workflow](docs/usage.md#v2-development-workflow) for recommended human-facing practice.

## Project Structure & Architecture

- `src/core/` — Pure business logic; no `@opencode-ai/*` imports. `src/core/v2/` houses the observation, evidence, and gate engine.
- `src/hooks/` — V1 hook handlers coordinating core logic with plugin lifecycle events.
- `src/runtime/` — Node/OpenCode adapters, storage, Daily Advisory/Strict Assurance, S4, Model Manager and I/O boundaries.
- `src/opencode-v2-plugin.ts`, `src/opencode-v2-tui.ts` — V2 server and native TUI entry points.
- `native/` — Rust N-API crate for descriptor-relative Linux filesystem operations.
- `tests/` — Unit and integration tests (mocked I/O by default; real-fs suites are designated exceptions).

## Verification & Commands (HOW)

Run all development commands inside `.devcontainer/` using **Bun**. Never rely on manual style checks when deterministic tools exist:

```bash
bun run test        # Unit and integration tests
bun run typecheck   # TypeScript compiler check (tsc --noEmit)
bun run lint        # ESLint (0 errors required)
bun run build       # Production bundle to dist/
```

Before declaring any task complete, run all four commands fresh and ensure they pass with zero errors.

## Non-Negotiable Invariants

Core invariants that must never be broken:

1. **Pure core**: `src/core/**` never imports `@opencode-ai/*`. Hooks coordinate; core owns business logic.
2. **Fail-open**: Hook/adapter I/O and notifier boundaries catch errors and degrade to `PROCEED` or safe fallback. Plugin failure never crashes a session.
3. **Immutable public state**: Use `readonly`, `ReadonlyArray`, and `ReadonlyMap`. Mutate only private internal state; return resolved immutable snapshots.
4. **JSON-only persistence**: Atomic temp-file-plus-rename writes. No external databases or binary storage.
5. **One public tool**: `OpenCodeAdapter.getTools()` exposes only `justice_review`. Internal tools stay behind the trust boundary. Exception: the opt-in Daily Assurance tools `justice_task_begin`/`justice_task_finish` are registered by the V2 plugin only when daily mode is explicitly enabled (`JUSTICE_DAILY_APPROVAL_SHA256`); default OFF.
6. **Evidence trust**: `declared` provenance (agent self-claims) never satisfies a Gate PASS; only `observed` and `derived` evidence can (FF-008).
7. **Advisory bootstrap**: `/justice-start` and `/justice-implement` guidance never invokes a skill or `task()`.
8. **Implementation arm**: `handlePreToolUse` enriches `task()` only when explicitly armed via `/justice-implement` or trusted trigger; otherwise emits `implementation_unauthorized`.
9. **Reserved fallback**: Do not wire `parseWorkflowStartFallbackMarker()` into `PlanBridge.handleMessage()` without explicit approval.

## Testing & Safety Rules

- **Mock I/O**: Use injected mocks (`mock-file-system.ts`, `mock-notifier.ts`). Ordinary unit tests never touch real disk.
- **Type safety**: Inspect private fields in tests via `unknown` cast (`(obj as unknown as { field: T }).field`), never `any`.
- **Path safety**: Validate every relative path via `normalizeSafeRelativePath` or `TriggerDetector` before dereferencing.
- **Redaction**: Never output absolute host paths, API keys, or credentials to logs or persisted files.

## Documentation ownership

Follow the [shared documentation standard](https://github.com/yohi/.github/blob/926a5360f38a9daf9bcb59cfb60c5cf2a178428d/docs/documentation-architecture.md). README is onboarding, SPEC English normative documentation, AGENTS English agent instructions, and docs/ lowercase kebab-case human guidance. Update English first, then existing Japanese translations. Preserve historical evidence and approved design/plan records. The S4 examples in `docs/configuration.md` are regression-test inputs: preserve their markers and semantic coverage.

## Progressive Disclosure (Read When Needed)

To preserve context and instruction budget, consult detailed documentation only when relevant:

- [SPEC.md](./SPEC.md) — Current integration contracts, safety boundaries and references to detailed source and historical decisions. Read before design-level or structural changes.
- [README.md](./README.md) — User entry point; follow [usage](./docs/usage.md), [configuration](./docs/configuration.md), or [installation](./docs/installation.md) for detail.
- [docs/agents/upstream-drift.md](./docs/agents/upstream-drift.md) — Upstream error classification and retry policies. Read only when modifying error handling.
- [docs/agents/review-artifact-linux-provider.md](./docs/agents/review-artifact-linux-provider.md) — Linux review artifact provider probe and audit conditions. Read when modifying native I/O or review artifacts.
- For exact signatures and call paths, explore the codebase directly (via CodeGraph or symbol navigation) rather than relying on stale narrative docs.
