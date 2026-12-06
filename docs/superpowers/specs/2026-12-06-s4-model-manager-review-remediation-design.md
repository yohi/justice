# S4 Model Manager Review Remediation

## Intent

Address the six verified S4 Model Manager findings and two test-quality nitpicks without changing configuration semantics or copying Project-only data into Global configuration implicitly.

## Goals

- Project every valid Global Agent Policy entry, preserve native model references in editable drafts, and make Profile-aware category choices complete.
- Keep Global Request editing based on Global saved definitions; improve schema guidance and expose per-model Native Variant truncation.
- Strengthen regression tests for refused Policy edits and declined Policy proposals.

## Non-goals

- Do not change schema limits, add pagination, or alter Policy confirmation requirements.
- Do not change model-chain resolution or silently copy Project Requests into Global.
- Do not modify unrelated or pre-existing untracked files.

## Approaches

1. **Focused projection, editor, and test changes (chosen):** correct the affected RPC fields and TUI flows in place and add targeted regression tests. This uses existing module boundaries and avoids broad redesign.
2. **Add paging for every bounded collection:** unnecessary for Agent Policy because the configuration file already bounds its total bytes; it would add UI and protocol complexity.
3. **Redesign the RPC around raw configuration objects:** preserves source forms but increases the exposed data surface; a focused reference projection is sufficient.

## Constraints and choices

- Keep the existing TypeScript/Bun stack and current RPC response-size guard.
- Project all schema-valid Agent Policy definitions; retain existing limits where the schema itself enforces them.
- Preserve model reference objects separately from display labels through edit-and-preview.
- For Profile Agent editing, make base and selected Profile Categories available without changing the Agent model chain's target-layer source.
- Request selection may show effective entries, but Global edit initialization must not use Project-only values.
- Represent Variant truncation per model with enough information for the detail view to distinguish shown from available counts.

## Verification

- Add focused tests for each reported behavior before changing implementation.
- Run affected unit tests, then the repository-mandated test, typecheck, lint, and build commands in `.devcontainer/`.
- Commit and push only files belonging to this remediation; preserve existing untracked files.
