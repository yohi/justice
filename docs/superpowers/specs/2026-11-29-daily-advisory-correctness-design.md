# Daily Advisory Classification and Plan-Scope Design

## Goal

Make Daily Advisory's test classification and outcome reporting match its
published contract, and provide the planned report-time plan-scope lookup
without exposing raw touched paths in report output.

## Design

1. Keep the conservative test-command allowlist limited to directly identifiable
   test runners. Package-script commands such as `bun run test`, `npm test`,
   and `npm run test` are not classified because their scripts can invoke
   arbitrary commands. Retain safe-argument and shell-metacharacter rejection.
2. Keep `deriveOutcome` gated by verified execution proof: a recognized test
   command with `status: "COMPLETED"` and an integer exit code is GREEN for zero
   and RED for nonzero only when `hasVerifiedExecutionProof` is true. Missing
   or unverified proof, missing/noninteger exit codes, ERROR status, and invalid
   status remain UNKNOWN. The current `Tool.Result` hook provides no verified
   execution proof, so hook-observed test outcomes remain UNKNOWN regardless of
   host metadata.
3. Export a pure helper that computes touched paths from baseline and current
   Git snapshots using the same comparison as the report builder. At report
   time, the command layer uses it only when there is exactly one touched path
   matching `docs/superpowers/plans/*.md`. It reads that file through an
   injected `readPlan(relPath)` dependency, parses it with `extractPlanScope`,
   and supplies the result to the report builder. Zero/multiple matching paths
   or failed reads yield a null plan scope.
4. Keep safety boundaries: validate the plan path with the existing path
   validator, use the read-only bounded Git-port reader, and do not include raw
   touched paths in the public report or formatted output.

## Components

- `src/core/daily-advisory/classify.ts`: allowlist and outcome semantics.
- `src/runtime/daily-advisory-report.ts`: export touched-path computation.
- `src/runtime/daily-advisory-commands.ts`: command dependency seam and
  report-time plan lookup, if this module exists or is introduced by the
  implementation.
- Corresponding core/runtime tests: pin command classification, outcome
  evidence, touched-path selection, and plan-read behavior.

## Verification

Run targeted Daily Advisory tests, then the repository's documented final gate:
`bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build`.
