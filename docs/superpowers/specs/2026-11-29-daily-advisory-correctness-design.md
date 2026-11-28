# Daily Advisory Classification and Plan-Scope Design

## Goal

Make Daily Advisory's test classification and outcome reporting match its
published contract, and provide the planned report-time plan-scope lookup
without exposing raw touched paths in report output.

## Design

1. Extend the conservative test-command allowlist to recognize `bun run test`,
   `npm test`, and `npm run test`, retaining the existing safe-argument and
   shell-metacharacter rejection behavior.
2. Keep `deriveOutcome` aligned with its three-argument public contract:
   a recognized test command with an integer exit code is GREEN for zero and
   RED for nonzero, except `status: "ERROR"` remains UNKNOWN per the Spike
   Ruling. Missing/noninteger exit codes and invalid status remain UNKNOWN.
   Remove the unused `executionVerified` gate.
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
