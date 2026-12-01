# GAP-03 Checkbox AC Parsing Design

## Intent

Keep GAP-03 AC diagnostics consistent with the existing acceptance-criteria parser, avoiding contradictory “no AC” and AC-detail output.

## Approaches

- **Restrict checkbox removal to list items (selected):** Aligns `extractPlanTasks` with `classify.ts` while retaining the existing AC-ID recognition rules.
- Broaden `classify.ts` to accept checkbox-only lines: changes the existing definition of an AC item and is outside this fix.
- Suppress AC details when the base reason says no AC: hides the inconsistent extraction instead of fixing it.

## Scope and constraints

Only strip an AC checkbox after a recognized `-` or `*` list marker; leave bare lines to the existing bare-AC pattern. Add a regression test for `[ ] AC-1: ...` without a list marker, and retain valid checkbox-list coverage. No output/schema changes or broader parser changes.

## Verification

Run the focused plan-task and GAP-03 tests, followed by the repository’s applicable checks before committing and pushing.
