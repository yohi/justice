# Daily Advisory Partial Git Observation Design

Status: **Approved by Human Owner (2026-12-14); implementation is authorized within the approved scope.**
Issue: [#462](https://github.com/yohi/justice/issues/462)
Baseline: current repository HEAD; Issue observations based on Justice v6.7.2 and must be revalidated against HEAD before implementation.

## Intent

Improve Daily Advisory diagnosis when Git snapshots cannot hash every changed path or exceed the file-count cap. Help users distinguish what was safely observed from what was not, without converting incomplete evidence into a positive conclusion.

## Goals

- Report bounded counts for comparable and unhashable paths, including stable reason categories where known.
- Explain `TOO_MANY_CHANGES` with the configured cap and a trustworthy count or an explicitly lower-bound/unknown count.
- Preserve useful partial change observation only when matching and comparison of the eligible path sets are demonstrably safe.
- Keep all formal verdict, attribution, scope, completeness, and evidence claims conservative.
- Explain the 2,000-path limit and `--untracked-files=all` expansion in user guidance.

## Non-goals and anti-goals

- No raising limits, unbounded scans, path exclusions, file movement/deletion, `.gitignore` edits, or backup changes.
- No file paths, hashes, absolute paths, contents, or credentials in STATUS/Report.
- No favorable full-worktree, scope, attribution, or acceptance result derived from partial observation.
- No Review Summary UX/Scope changes, S4 changes, new execution mechanisms, or changes to existing HOLD/Save constraints.

## Constraints and invariants

- Keep `formalVerdict=UNKNOWN`, `ownerAuthorityStatus=NOT_PROVEN`, `coverageCompleteness=NOT_ESTABLISHED`, `trustLevel=OBSERVED`, and `taskBoundary=UNKNOWN`.
- Preserve existing Git output, hashing, time, memory, Session/Location, HEAD, staged, unsafe-path, and snapshot-stability protections.
- Preserve the independence of `PLAN_UNAVAILABLE` and other unrelated reasons.
- Never treat a truncated Git output as a complete enumeration. A known count may only be called exact if the bounded parser proves the enumeration complete; otherwise report a lower bound or unknown.
- Never treat metadata such as mtime/size as a substitute for content hashing or as proof that an unhashable path is unchanged.
- If baseline and current snapshots cannot be safely aligned, report no partial delta and retain UNKNOWN/UNAVAILABLE.

## Approaches

1. **Bounded partial observation with conservative whole-result state (recommended).** Add a separate diagnostic projection for safely comparable paths and reason counts. Keep existing whole-result attribution/scope unavailable whenever either side is incomplete. This meets the useful-observation goal while maintaining the safety boundary.
2. **Diagnostics only.** Report failure reason and bounded counts but never compare any paths in a partial snapshot. This is simpler but does not meet the requested observed-change count when a safe common subset can be established.
3. **Raise the path cap or filter selected paths.** Rejected: explicitly prohibited by the Issue and weakens bounded-resource or coverage guarantees.

The user specified `auto`, so approach 1 is selected. It does not require delegation: discovery and implementation are tightly coupled to one snapshot/report pipeline, and the requested output is a plan, not execution.

## Proposed design

Keep the current full-observation fields and verdict semantics intact. Add bounded diagnostic data for partial observation, separated from `changeSet` attribution and from `gitWorktreeScope`. Track counts and reason categories without exposing path identities. Distinguish exact, lower-bound, and unknown counts when the Git status stream may have been truncated or timed out.

For partial comparison, use only paths that can be safely compared on both sides; handle added/removed paths, readable-to-unreadable transitions, same-sentinel paths, and changed comparable content explicitly. A shared sentinel is not evidence of unchanged content. Do not claim complete change absence or produce a partial `AVAILABLE` delta for independent Worktree Scope. If a complete and safe eligible set cannot be proven, preserve `UNAVAILABLE`/`UNKNOWN` and surface diagnostics only.

Expose the same safe summary through Native TUI STATUS/Report and keep reason precedence/aggregation deterministic. Update English usage/operations documentation and existing Japanese translations; update SPEC only if implementation changes a normative contract.

## Acceptance outline

- Existing full-comparison behavior remains unchanged.
- Diagnostic counts never exceed trustworthy observed information and identify exact vs lower-bound/unknown.
- `TOO_MANY_CHANGES` identifies the cap and reliable count qualification without treating truncated output as complete.
- Incomplete snapshots never establish global attribution, complete zero changes, scope agreement, or acceptance PASS.
- Boundary, dual-side overflow, mixed reasons, independent reasons, unsafe paths, truncation, and existing Session/Location/HEAD/staged behavior have regression coverage.
- Report output contains no paths, hashes, absolute paths, file contents, or credentials.
- English and Japanese user guidance describe the cap and untracked-file expansion.

## Builder decisions

- The exact additive report schema and formatting should follow existing typed report/TUI conventions and use the smallest compatible change.
- Whether any partial comparison is safe must be established from current HEAD’s parsing and snapshot behavior before implementing it; if not, use diagnostics-only behavior for that case.
- Keep test fixtures bounded and synthetic; do not use owner backup data or oversized real files.

## Owner decision boundary

This approval authorizes implementation only within this design and plan. It does not authorize Issue updates, commits, merges, release actions, or unrelated environment changes. Report evidence and residual risks to the Human Owner when the planned implementation work is complete.
