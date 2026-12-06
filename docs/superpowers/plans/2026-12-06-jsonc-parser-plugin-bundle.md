# JSONC Parser Plugin Bundle Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Justice 6.4.0 OpenCode V2 server and TUI package entrypoints load without a missing `./impl/format` error.

**Architecture:** Keep `jsonc-parser` as a runtime dependency, but externalize it from both V2 Bun bundles so Node resolves it from the installed package. Extend the distribution loader contract tests to import both V2 export-map entries.

**Tech Stack:** TypeScript, Bun build, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-jsonc-parser-plugin-bundle-design.md`

## Global Constraints

- Keep `jsonc-parser` as the existing runtime dependency.
- Do not change JSONC parsing behavior, credentials, or plugin configuration.
- Verify both the server and TUI package entrypoints.

## Review Focus

- V2 server entry: import must no longer resolve `./impl/format` relative to the generated bundle.
- V2 TUI entry: import must resolve the same runtime dependency from the package.
- Existing V1 entrypoints and package export tests must remain unaffected.

---

### Task 1: Externalize the JSONC parser and test packaged V2 entries

**Files:**
- Modify: `package.json:53`
- Modify: `tests/dist/loader-contract.test.ts`

**Interfaces:**
- Consumes: the existing `jsonc-parser` package dependency and `./server` / `./tui` package exports.
- Produces: V2 bundles that leave `jsonc-parser` as a runtime import and distribution tests that load both exports.

- [ ] **Step 1: Add failing distribution tests**

Add `@yohi/justice/server` and `@yohi/justice/tui` to the list of importable export specifiers. Add a dedicated test for each V2 entry asserting its default export has a non-empty `id` and a function-valued `setup`.

- [ ] **Step 2: Run the targeted distribution test and confirm the current failure**

Run: `bun run build && bun run vitest run --config vitest.dist.config.ts tests/dist/loader-contract.test.ts`

Expected: the V2 server entry import fails with `Cannot find module './impl/format'` before the fix.

- [ ] **Step 3: Externalize `jsonc-parser` from both V2 bundles**

Add `--external jsonc-parser` to the server and TUI `bun build` commands in `package.json`. Leave the V1 bundle command and dependency declarations unchanged.

- [ ] **Step 4: Re-run the targeted distribution test**

Run: `bun run build && bun run vitest run --config vitest.dist.config.ts tests/dist/loader-contract.test.ts`

Expected: PASS; both V2 exports import and satisfy the `{ id, setup }` shape.

- [ ] **Step 5: Run the full distribution test suite**

Run: `bun run test:dist`

Expected: PASS, including existing V1 loader-contract and package-export checks.
