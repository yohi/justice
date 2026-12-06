# PR #447 Codecov patch coverage design

## Intent

Keep PR #447 above its configured 84% patch-coverage threshold while resolving the stale coverage assumptions that prompted the review. Tests should cover reachable changed behavior, not force execution of impossible branches.

## Goals and constraints

- Use the PR-specific Codecov comparison for the current head, rather than an old comment percentage or whole-file coverage.
- Preserve the production API/behavior and the Codecov threshold.
- Preserve existing unrelated worktree changes.

## Approaches

- **Inspect the current PR comparison and cover reachable changed paths (chosen):** use Codecov's line-level comparison, the existing Model Manager UX harness, and current interaction tests. Add tests only where a reachable changed branch remains uncovered.
- Lower the patch threshold: rejected because it weakens the gate instead of addressing a reachable behavior gap.
- Change production code to force coverage of an unreachable branch: rejected because it adds no user-visible behavior and would distort the production contract for a metric.

## Current PR-specific baseline

At head `5a809db38282ef32a4061e7434e78486410f13ea`, Codecov's latest PR report (updated `2026-12-06T05:34:39.808989Z`) reports patch coverage of **86.81%**: 520 hits, 1 miss, and 78 partials. The `codecov/patch` check passed.

The Codecov comparison for `src/runtime/s4-model-tui.ts` contains 575 changed executable lines: 501 hits, 73 partials, and one miss, at line 151 (`savedHas`'s `activeProfile` case). That function is reached from `addEdit` only while handling an `isRemoveEdit`; `activeProfile` is not a remove edit. Do not export a private helper or alter production behavior solely to cover that unreachable case.

## Existing interaction evidence

Keep these existing cases as the regression evidence for the review-sensitive paths; do not duplicate them:

- `tests/unit/s4-model-tui-ux.test.ts` — **“makes no draft when the user declines the confirmation”**: enters `budget-2`, answers `false`, scripts `policy → models → new → native → p → small → UNKNOWN → back → back → preview`, then verifies only the read RPC ran and Preview remains disabled.
- The same file — **“Quick Setup: declining the final confirmation adds nothing and the Draft stays as it was”**: scripts the shared `QUICK` setup path followed by `policy → UNKNOWN → validate → back → close`, answers `true` to the initial prompt and `false` to the final confirmation, and verifies no Policy edit was added.
- The same file — **“explains that Policy editing needs confirm and prompt dialogs”**: constructs the harness with `noConfirm: true`, scripts `policy → close`, and verifies the user-facing unavailable-capability guidance.
- The same file — **“does not edit Policy for the Project target and says why”**: scripts `scope → project → policy → close` and verifies the Global-only explanation.

## Verification

Run development commands via `devcontainer exec --workspace-folder <repo-root> bun run ...`, as required by the repository's `AGENTS.md`:

- Focused UX suite: `bun run vitest run tests/unit/s4-model-tui-ux.test.ts`.
- Required checks: `bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build`; also run `git diff --check`.
- Before push, inspect the current PR head, `codecov/patch` result, and PR patch percentage; the target is **at least 84%**.
- If the patch check falls below target, inspect the newest PR-specific line-level comparison and add tests only for reachable changed paths. If the remaining miss is unreachable under the production contract, document the evidence and ask for a product-level decision rather than lowering the threshold, changing APIs, or retrying blindly.
