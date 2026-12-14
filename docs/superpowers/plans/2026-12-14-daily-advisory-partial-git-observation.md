# Daily Advisory Partial Git Observation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task after Human Owner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make incomplete Daily Advisory Git snapshots diagnosable without claiming complete change coverage, attribution, scope agreement, or acceptance.

**Architecture:** Preserve bounded Git collection and existing whole-snapshot semantics. Add a distinct, bounded diagnostic projection for trustworthy counts and (only if proven safe on current HEAD) common-comparable partial changes; keep incomplete global results UNKNOWN/UNAVAILABLE. Present only aggregate diagnostics in the existing Native TUI and document the cap.

**Tech Stack:** TypeScript, Bun, existing Daily Advisory runtime/core and Native TUI; Vitest test suites as defined by repository scripts.

**Spec:** `docs/superpowers/specs/2026-12-14-daily-advisory-partial-git-observation-design.md`

## Global Constraints

- Preserve `formalVerdict=UNKNOWN`, `ownerAuthorityStatus=NOT_PROVEN`, `coverageCompleteness=NOT_ESTABLISHED`, `trustLevel=OBSERVED`, and `taskBoundary=UNKNOWN`.
- Preserve the existing file-count cap of 2,000, Git output cap of 4 MiB, Git timeout of 10 seconds, per-file hash cap of 8 MiB, and snapshot deadline of 20 seconds unless current HEAD establishes different authoritative values; do not raise them as a workaround.
- Do not expose paths, hashes, absolute paths, content, or credentials.
- Do not treat truncated output, matching sentinels, mtime, or size as proof of a complete or unchanged snapshot.
- Do not modify/delete/move user files, backups, or `.gitignore`; do not add path exclusions.
- Keep independent reasons (including `PLAN_UNAVAILABLE`, unsafe paths, HEAD/staged changes, and snapshot instability) independent and conservative.
- Human Owner approved implementation of this plan on 2026-12-14. This does not authorize Issue updates, commits, merges, releases, or unrelated environment changes.

## Review Focus

- Git stdout truncation or timeout may leave an incomplete enumeration; assert count qualification is lower-bound/unknown and never exact.
- Both baseline and current snapshots may exceed limits differently; assert no mismatched or falsely complete partial delta.
- The same unhashable sentinel may represent changed content; assert it is never reported unchanged.
- A path may transition between added, removed, comparable, unhashable, or non-file; assert deterministic counts and no double counting.
- Independent uncertainty may coexist with `TOO_MANY_CHANGES`; assert reason preservation and no positive scope/attribution result.

---

## File and Component Map

- `src/runtime/daily-advisory-report.ts`: bounded Git snapshot classification/counting and report projection; preserve current full-snapshot attribution and scope gates.
- `src/runtime/daily-advisory-commands.ts`: validate and carry the report projection through existing STATUS/Report serialization; retain defensive snapshot validation.
- Existing Native TUI rendering source, located during implementation from `src/runtime/advisory-tui.ts` and its report/status formatters: display safe aggregate diagnostics only.
- `tests/runtime/daily-advisory-report.test.ts`: partial comparison, transitions, independent reasons, and full-observation regressions.
- `tests/runtime/daily-advisory-commands.test.ts` and existing TUI tests: projection validation and user-visible output without sensitive path data.
- `tests/real-fs/daily-advisory-git-reasons.test.ts`: bounded boundary and output-truncation behavior using synthetic fixtures only.
- `docs/usage.md`, `docs/usage.ja.md`, and, if needed, `docs/operations.md` plus its existing Japanese counterpart: explain `--untracked-files=all`, 2,000-path cap, and qualified partial observation.
- `SPEC.md`: modify only if implementation changes a normative report contract.

## Task 1: Bounded Snapshot Diagnostics

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts` (Git snapshot types, snapshot parser, cap failure path)
- Test: `tests/runtime/daily-advisory-report.test.ts`
- Test: `tests/real-fs/daily-advisory-git-reasons.test.ts`

**Interfaces:**
- Consumes: existing `GitSnapshot`, `GitUnavailableReason`, `createAdvisoryGitPort`, `MAX_FILES`, and report reason patterns.
- Produces: additive bounded diagnostics that distinguish trustworthy exact counts from lower-bound/unknown counts and retain the configured cap; no path identity or sensitive data.

- [ ] **Step 1: Add failing tests** for exactly 1,999, 2,000, and 2,001 status paths; verify 2,001 remains `TOO_MANY_CHANGES`, identifies the 2,000 cap, and does not claim complete enumeration where stdout is truncated or timeout occurs.
- [ ] **Step 2: Run focused tests** with `bun run vitest run tests/runtime/daily-advisory-report.test.ts tests/real-fs/daily-advisory-git-reasons.test.ts`; confirm the new assertions fail for missing diagnostics.
- [ ] **Step 3: Implement the smallest additive snapshot diagnostic** in `src/runtime/daily-advisory-report.ts`; preserve 4 MiB/10 s/20 s bounds, and qualify count as exact only when parser completion is known.
- [ ] **Step 4: Re-run the focused tests** with the same Vitest command; expect PASS, with existing TOO_MANY_CHANGES behavior preserved.

## Task 2: Conservative Partial Comparison and Report Contract

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts` (`hasUnreadable`, `computeTouched`, `deriveWorktreeDelta`, `buildAdvisoryReport` and report types)
- Modify: `src/core/daily-advisory/worktree-scope.ts` only if needed to preserve or tighten existing UNKNOWN semantics; avoid scope broadening.
- Test: `tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: Task 1 bounded diagnostics; current baseline/current `GitSnapshot` data.
- Produces: a separate immutable partial-observation summary; existing `changeSet` and Worktree Scope contracts remain conservative.

- [ ] **Step 1: Add failing tests** for 1,350 paths with one `TOO_LARGE` and 1,349 comparable paths, comparable content changed/unchanged, unreadable/non-file reasons, same-sentinel content changes, additions/removals, reason transitions, and mixed independent reasons.
- [ ] **Step 2: Add failing tests** for baseline-only and current-only cap overflow and for unsafe/missing alignment; assert unavailable/unknown partial deltas and no full `NO_CHANGES_OBSERVED`, attribution, scope, or PASS inference.
- [ ] **Step 3: Run `bun run vitest run tests/runtime/daily-advisory-report.test.ts`**; confirm new assertions fail before implementation.
- [ ] **Step 4: Implement a bounded comparison** only for a safely identified common-comparable set. If current parser/snapshot semantics do not prove safe alignment, implement diagnostics-only for that case. Never use a shared sentinel or metadata as evidence of unchanged content.
- [ ] **Step 5: Run `bun run vitest run tests/runtime/daily-advisory-report.test.ts`**; expect PASS and unchanged ordinary full-snapshot behavior.

## Task 3: STATUS/Report Projection and Native TUI Display

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts` (snapshot/report validation and serialization)
- Modify: existing formatter(s) under `src/runtime/advisory-tui.ts` (confirm exact locations before editing)
- Test: `tests/runtime/daily-advisory-commands.test.ts`
- Test: existing Daily Advisory Native TUI tests (identify exact file from test tree before editing)

**Interfaces:**
- Consumes: additive immutable partial-observation summary from Task 2.
- Produces: bounded human-readable diagnostic in STATUS/Report, with no path/hash/content exposure; preserve current report rendering and reason independence.

- [ ] **Step 1: Add failing tests** proving STATUS/Report differentiates `TOO_MANY_CHANGES`, cap, exact vs lower-bound/unknown count, and partial comparable/observed-changed counts when available.
- [ ] **Step 2: Add output-safety tests** asserting no file path, hash, absolute path, file content, or credential is emitted; verify simultaneous reasons remain visible without implying that one resolved another.
- [ ] **Step 3: Run the focused command and TUI suites**; confirm new assertions fail before implementation.
- [ ] **Step 4: Add defensive validation and a concise Native TUI presentation** using existing formatting conventions; malformed optional diagnostics must degrade safely and not break STATUS/Report.
- [ ] **Step 5: Re-run focused suites**; expect PASS and unchanged baseline command behavior.

## Task 4: Guidance, Regression Verification, and Owner Handoff

**Files:**
- Modify: `docs/usage.md`, `docs/usage.ja.md`
- Modify: `docs/operations.md` and existing Japanese counterpart only if operational detail is needed.
- Modify: `SPEC.md` only if a normative contract changed.
- Tests: relevant Daily Advisory runtime, command, TUI, and real-FS suites.

- [ ] **Step 1: Update English guidance** to explain that `--untracked-files=all` expands path enumeration, the 2,000-path cap, and the meaning/limits of partial counts.
- [ ] **Step 2: Update existing Japanese guidance** with equivalent meaning and verify it contains no non-Japanese Han repertoire characters or Hangul.
- [ ] **Step 3: Run targeted regression tests** covering 1,999/2,000/2,001, both-side overflow, multiple reasons, truncation, HEAD/staged/unsafe paths, Session/Location checks, and existing normal snapshots.
- [ ] **Step 4: Run repository verification** inside the project devcontainer: `bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build`; report exact results and any unrun check.
- [ ] **Step 5: Report completion at the Human Owner Checkpoint** with changed-file summary, evidence, and residual limitations. Do not proceed to additional review cycles, Issue updates, commit, merge, release, or unrelated environment changes without authorization.

## Execution Method

`auto` resolves to native (inline) execution: this is one tightly coupled, sequential snapshot-to-report change, and the safety contract benefits from a single implementation context. No subagent dispatch is planned.
