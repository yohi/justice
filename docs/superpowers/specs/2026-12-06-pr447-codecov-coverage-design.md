# PR #447 Codecov patch coverage design

## Intent

Keep PR #447 above its configured 84% patch-coverage threshold while resolving the stale coverage assumptions that prompted the review. Tests should cover reachable changed behavior, not force execution of impossible branches.

## Goals and constraints

- Use the PR-specific Codecov comparison for the current head, rather than an old comment percentage or whole-file coverage.
- Preserve the public production API and valid-config behavior; `parseDraft(value: unknown): ModelConfigDraft | null` in `src/runtime/s4-model-config/store.ts` rejects invalid draft payloads rather than silently accepting or coercing them.
- A put definition is valid JSON only when it consists recursively of null, strings, booleans, finite numbers, dense arrays, and plain objects with string-keyed data properties whose values are valid JSON. Reject undefined values (including omitted object members and array elements), non-finite numbers, functions, symbols, BigInts, cyclic values, accessors, symbol keys, and non-plain objects. Rejection returns `null`; parsing does not mutate the input or store/config state. Existing valid JSON definitions remain accepted, subject to the existing byte limits.
- Preserve the Codecov threshold.
- Preserve existing unrelated worktree changes.

## Approaches

- **Inspect the current PR comparison and cover reachable changed paths (chosen):** use Codecov's line-level comparison, the existing Model Manager UX harness, and current interaction tests. Add tests only where a reachable changed branch remains uncovered.
- Lower the patch threshold: rejected because it weakens the gate instead of addressing a reachable behavior gap.
- Change production code to force coverage of an unreachable branch: rejected because it adds no user-visible behavior and would distort the production contract for a metric.

## Current PR-specific baseline

**Pre-remediation baseline:** Immediately before this remediation was pushed, PR #447 was at head `182e3b296b225e49be3aab37e2f255d2cf674cb4`; GitHub reported `codecov/patch` passed at **86.82% of diff hit (target 84.00%)**. The [PR-specific Codecov comparison](https://app.codecov.io/gh/yohi/justice/pull/447) is the source for latest line-level and hit/miss/partial details. GitHub's check summary does not expose the aggregate count breakdown; do not copy counts from an older head or infer them from the rounded percentage.

**Historical evidence:** The pre-remediation head `5a809db38282ef32a4061e7434e78486410f13ea` reported 86.81% (520 hits, 1 miss, 78 partials); its `src/runtime/s4-model-tui.ts` comparison had 575 changed executable lines: 501 hits, 73 partials, and one miss at line 151 (`savedHas`'s `activeProfile` case). The post-remediation code head `7eee93ed` reported 86.82043%; both historical snapshots are not the current PR baseline.

The source call path still reaches `savedHas` from `addEdit` only while handling an `isRemoveEdit`; `activeProfile` is not a remove edit. Confirm the current Codecov line-level entry before acting on that branch. Do not export a private helper or alter production behavior solely to cover an unreachable case.

## Existing interaction evidence

Keep these existing cases as the regression evidence for the review-sensitive paths; do not duplicate them:

- `tests/unit/s4-model-tui-ux.test.ts` — **“makes no draft when the user declines the confirmation”**: enters `budget-2`, answers `false`, scripts `policy → models → new → native → p → small → UNKNOWN → back → back → preview`, then verifies only the read RPC ran and Preview remains disabled.
- The same file — **“Quick Setup: declining the final confirmation adds nothing and the Draft stays as it was”**: scripts the shared `QUICK` setup path followed by `policy → UNKNOWN → validate → back → close`, answers `true` to the initial prompt and `false` to the final confirmation, and verifies no Policy edit was added.
- The same file — **“explains that Policy editing needs confirm and prompt dialogs”**: constructs the harness with `noConfirm: true`, scripts `policy → close`, and verifies the user-facing unavailable-capability guidance.
- The same file — **“does not edit Policy for the Project target and says why”**: scripts `scope → project → policy → close` and verifies the Global-only explanation.

## Draft parsing acceptance criteria

`tests/unit/s4-model-config-store.test.ts` owns the `parseDraft` contract. It must prove that valid JSON put/request definitions continue to parse, and that invalid non-JSON definitions return `null` for functions, symbols, non-finite numbers, undefined object members/elements, sparse arrays, BigInts, cycles, accessors, symbol keys, and non-plain objects. Existing tests also cover missing definitions, byte bounds, invalid edit shapes, and accepted Policy Agent payloads. The store's direct typed `preview` API is not the untrusted parsing boundary; RPC draft input is parsed through `parseDraft`. Its existing typed-preview behavior for undefined object members remains separately tested and unchanged.

## Verification

Resolve the repository root instead of using an undefined placeholder:

```sh
REPO_ROOT="$(git rev-parse --show-toplevel)"
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-tui-ux.test.ts
devcontainer exec --workspace-folder "$REPO_ROOT" bun run vitest run tests/unit/s4-model-config-store.test.ts
devcontainer exec --workspace-folder "$REPO_ROOT" bun run test
devcontainer exec --workspace-folder "$REPO_ROOT" bun run typecheck
devcontainer exec --workspace-folder "$REPO_ROOT" bun run lint
devcontainer exec --workspace-folder "$REPO_ROOT" bun run build
git diff --check
```

**Before push:** run the focused suites and all four required repository checks fresh. Expected: each command exits 0, tests have zero failures, lint has zero errors, and `git diff --check` reports no problems. Inspect the already-pushed PR baseline with `gh pr view 447 --repo yohi/justice --json headRefOid,headRefName,updatedAt` and `gh pr checks 447 --repo yohi/justice`, then confirm the Codecov comparison URL above is showing that same remote head. Record its SHA, status, and percentage; this baseline is informational and may be below target while remediation is in progress. It does not validate new local changes. The mandatory passing `codecov/patch >= 84.00%` gate applies to the exact newly pushed SHA in After push.

**After push:** compare `git rev-parse HEAD` with the PR's `headRefOid`; they must match. Re-run `gh pr checks 447 --repo yohi/justice` and inspect the Codecov page for that exact SHA. Require `codecov/patch` to be terminal and passing at **at least 84.00%**. Pending is not a pass: wait and recheck. If the coverage-upload job fails or `codecov/patch` remains pending 15 minutes after upload completion, inspect the workflow and Codecov details; do not blindly retry, force-push, or report success. If the new head is below target, inspect its latest line-level comparison and add tests only for reachable changed paths, then rerun the focused suites, all four required checks, and `git diff --check` before a follow-up push. For coverage-only tests of already-correct production behavior, verify the reachable branch is uncovered, add a focused test that passes against unchanged production code, and do not modify production files. For an independently approved defect fix, use a regression test that fails before the fix and passes after it; explicitly include any production file in the approved allowlist. If the only remaining gap is unreachable under the production contract, document it and ask for a product-level decision rather than lowering the threshold or changing APIs.
