# S4 Model Config Review Fixes

## Intent

Correct the approved review findings across the S4 Model Config loader, store, RPC manager, TUI, and plugin registration so invalid inputs, oversized responses, and draft state are handled without silent data loss or misleading UI.

## Goals

- Preserve the invariant that unavailable config layers are never hashed as absent.
- Reject incomplete `put` edits, produce valid JSONC for JSON-compatible values, and preserve special own keys in stable digests.
- Bound RPC responses by UTF-8 bytes, avoid token-state changes for undelivered oversized previews, and ensure only validated sessions affect request ordering.
- Make profile-specific definitions, pending removals, alias choices, and Global Policy prompts reflect the current draft and target scope.
- Register a fixed Model Manager responder whenever its Host location cannot be validated, independently of legacy S4 option validity.

## Non-goals

- Do not enable production Save or change the safe conditional-update contract.
- Do not change S4 activation, authorization, Native execution, or configuration schema semantics.
- Do not refactor unrelated subsystems or modify pre-existing untracked files.

## Approaches

1. **Focused fixes with regression tests (chosen):** change the existing helpers and UI flows in place, with focused tests in their current test files. This preserves the module boundaries and surrounding behavior.
2. **Broad parser/manager/TUI redesign:** could centralize several invariants, but increases the review surface and is unnecessary for these concrete defects.
3. **Defer fixes that are not currently production-reachable:** smaller immediate diff, but leaves exported helpers and supported injected/test paths incorrect and allows regressions as capabilities evolve.

The focused approach is selected because every finding has a local, testable correction and the existing module/test structure already provides the needed seams.

## Constraints and implementation choices

- Keep the established TypeScript/Bun stack and use `.devcontainer` for development commands.
- Preserve closed request schemas, reserved-key rejection for config files, read-only production Save capability, and current scope/profile semantics.
- Treat deletion according to edit kind/operation, not by interpreting an arbitrary `undefined` value as a deletion.
- Stage and commit only files belonging to these fixes; leave unrelated workspace files untouched.
