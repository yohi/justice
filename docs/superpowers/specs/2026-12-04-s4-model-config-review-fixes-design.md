# S4 Model Config Review Fixes

## Intent

Correct the approved review findings across the S4 Model Config loader, store, RPC manager, TUI, and plugin registration so invalid inputs, oversized responses, and draft state are handled without silent data loss or misleading UI.

## Goals

- Preserve the invariant that unavailable config layers are never hashed as absent. `layerRevision(scope, result)` accepts only `absent | present` at compile time and throws `TypeError("Cannot compute a revision for an unavailable config layer")` if an unavailable value reaches it at runtime. `loadConfig` returns the unavailable layer's reason and `readConfigRevision` returns `UNKNOWN`; neither calls `layerRevision` for an unavailable result.
- Reject incomplete `put` edits at both the strict draft parser and the draft-application boundary: `def` must be an own, defined value, and only an explicit `remove` edit deletes a value. For JSON-compatible values, undefined object properties are omitted and undefined array entries serialize as `null`. Stable digests sort object keys while preserving special own keys such as `__proto__`; configuration parsing still rejects `__proto__`, `constructor`, and `prototype`.
- Keep JSONC range edits local. Insert a missing property before its containing object's closing brace, adding a separator only when needed; remove only the target property and its required separator, preserving unrelated comments and formatting. If a comment prevents safe comma relocation, retain a syntactically valid comma rather than deleting the comment.
- Bound every projected RPC response by `MODEL_CONFIG_MAX_RESPONSE_BYTES` (256 KiB measured with UTF-8 bytes). An oversized response returns `UNAVAILABLE / RESPONSE_TOO_LARGE`; an oversized Preview invalidates earlier tokens for that session because the newer preview supersedes them, but issues no token for the undelivered preview. Invalid sessions never update `latest`. A validated session remains protected from `latest` eviction until its request's store operation finishes; among validated requests for one session, the newest order wins and older requests return `REJECTED / SUPERSEDED`.
- Resolve profile definitions using the existing core rule: merge Global then Project definitions by whole ID (Project replaces Global), select Project `activeProfile` before Global `activeProfile` before `"standard"`, then apply that profile's overlay once (whole-definition replacement; no inheritance). In the TUI, show the selected saved profile plus draft edits for the selected target; pending removals are visibly marked and can be undone, and removing a definition created only in the draft removes that draft `put`.
- Restrict Alias choices to definitions visible at the selected target: Global edits see Global aliases; Project edits see Global then Project aliases. For a selected profile, use a Project profile when one exists for a Project edit, otherwise fall back to a Global profile; a Global edit can use only a Global profile. Apply a Global Policy edit to Draft only after every prompt validates; cancellation or invalid input leaves the Draft unchanged.
- Register a fixed Model Manager responder independently of legacy S4 option validity. If `workspaceID` is present, return `{ outcome: "UNAVAILABLE", reason: "WORKSPACE_UNSUPPORTED" }`; otherwise, if directory or project ID is missing, return `{ outcome: "UNAVAILABLE", reason: "CONTEXT_UNAVAILABLE" }`. With a valid location, register the live manager even if legacy `options.s4` is invalid; that condition affects only the S4 responder (`CONFIG_INVALID`).
- Validate `variant` with the same bounded `s4IdSchema` rule as `agent`, `provider`, and `model` before formatting `native.nativeModels` in the Manager catalog projection. Omit a configured-model entry if any identifier is unsafe.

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
- Keep preview-token state consistent with preview ordering: a successful delivered preview replaces prior session tokens, a rejected or oversized newer preview invalidates prior tokens, and an oversized preview never issues a token.
- Keep session ordering limited to validated requests, and protect the active request's session entry until the request settles, including while store I/O is pending.
- Stage and commit only files belonging to these fixes; leave unrelated workspace changes untouched. Do not name or depend on any workstation-local untracked file.

## Verification contracts

- `layerRevision` regression: invoke it through an `unknown` cast with `{ kind: "unavailable", reason: "READ_UNAVAILABLE" }`; expect the exact `TypeError` message above. Verify `loadConfig` and `readConfigRevision` retain their fail-closed behavior.
- Draft/JSONC regressions: omitted or `undefined` `put.def` is rejected; direct undefined `put` application returns `INVALID_DRAFT`; stable digest retains an own `__proto__` key; object `undefined` is omitted and array `undefined` becomes `null`; insertion at `}` and removal beside line/block comments both reparse as valid JSONC without changing unrelated comments.
- RPC regressions: a response of more than 262,144 UTF-8 bytes returns `RESPONSE_TOO_LARGE`; an oversized Preview invalidates prior session tokens and issues no replacement; invalid sessions do not win request order; a valid request held in store I/O survives 256 other distinct valid sessions; an older validated request is still superseded when a newer validated request wins.
- TUI regressions: profile overlay and Draft precedence are observable; pending removal is marked and undo restores the saved definition; Alias choices follow the target/profile rules above; canceling any Global Policy prompt leaves all pre-existing Draft edits unchanged; a canceled Save asks exactly once and consumes the queued `false` answer without sending Save RPC.
- Registration regressions: test the decision matrix for workspace present, missing directory, missing project ID, valid location with malformed legacy options, and valid location with valid legacy options. Assert exact fixed response payloads and that Manager registration does not depend on `CONFIG_INVALID`.
