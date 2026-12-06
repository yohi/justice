# PR #447 Codecov patch coverage design

## Intent

Raise PR #447's Codecov patch coverage from 75.29% to the configured 84% target by covering newly added Model Manager paths.

## Goals and constraints

- Add focused tests for uncovered or partially covered paths in `src/runtime/s4-model-tui.ts`.
- Keep production behavior and the Codecov threshold unchanged.
- Preserve existing unrelated worktree changes.

## Approaches

- **Add targeted UX tests (chosen):** exercise uncovered Model Manager interactions in `tests/unit/s4-model-tui-ux.test.ts`; this addresses the cause without changing runtime behavior.
- Lower the patch threshold: rejected because it weakens the gate rather than covering the PR's changed paths.
- Change production code: rejected because the failure is test coverage, not a runtime defect.

## Verification

Run the focused test file, lint, `git diff --check`, and the full test suite. After pushing, verify the new Codecov check result on PR #447.
