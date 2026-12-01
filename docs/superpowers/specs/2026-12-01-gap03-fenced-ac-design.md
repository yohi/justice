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

### Follow-up: shared fence state transitions

Opening and closing fence handling must be centralized in one state-transition helper in `classify.ts`. Both extraction loops must use it and must not define their own fence regex or duplicate closing-fence conditions. The helper reports whether the current line is fence content so both parsers skip openers, contents, and closers consistently.

## Verification

Run focused classification, plan-task, and GAP tests, then the repository's applicable full checks before committing and pushing.
