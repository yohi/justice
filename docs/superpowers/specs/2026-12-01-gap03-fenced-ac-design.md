# GAP-03 Fenced AC Section Design

## Intent

Keep GAP-03's acceptance-criteria count and extracted AC details consistent when Markdown code fences contain headings.

## Approaches

- **Make `extractPlanStructure` fence-aware (selected):** Match `extractPlanTasks`' existing fence handling so headings inside code blocks do not change AC-section state.
- Suppress AC details when the structural AC count is zero: masks the contradictory output but leaves the two parsers interpreting the Plan differently.

## Scope and constraints

Add fence-aware state handling to AC counting in `classify.ts`; do not change the existing AC item syntax, task parsing, or GAP schema. Add regression coverage for the fenced `## Notes` example, including the resulting GAP-03 entry.

### Follow-up: inline backtick sequences

Backtick runs embedded in a line such as `` ```example``` `` must not open a code fence. Apply the same opening-fence validation in both `extractPlanStructure` and `extractPlanTasks`, so subsequent real AC headings and items remain visible to both parsers. Tilde-fence behavior and the existing AC syntax remain unchanged.

## Verification

Run focused classification, plan-task, and GAP tests, then the repository's applicable full checks before committing and pushing.
