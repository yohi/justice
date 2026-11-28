# Justice v6 Daily Advisory — Minimal Design (Issue #413)

Status: approved by the Owner in conversation (approach A). Size: small/limited change. Advisory Only.

## Intent

Let a user who explicitly opts in, per session, get an advisory about negative divergence between plan, implementation and test evidence in a normal OpenCode V2 + Superpowers flow, without building a per-task Owner Package environment. Strict Assurance (Daily Assurance, fixed Owner Package path) stays unchanged.

## Goals / Non-goals / Anti-goals

- Goals: Default OFF; per-session `/justice-on` / `/justice-off`; `/justice-status`; `/justice-review` (read-only summary of `justice_review`); `/justice-report` (on-demand advisory); README update.
- Non-goals: automatic notification, persistent event collection, custom workflow/orchestrator, enforcement gate, new LLM review, V1 `/justice-start` port, RC2 publication, real-LLM pilot, real-environment install.
- Anti-goals: loosening any Strict authorization or evidence-validation boundary; any fallback or promotion from Advisory to Strict; claiming formal assurance, Owner approval, or complete evidence.

## Constraints (verified in code)

- `runDailyAdvisory` / `verifyDailyBinding` require an Owner-derived `DailyBinding`. They are NOT reused or modified.
- Reusable binding-independent parts: `inspectChangeSet` (`src/core/s1c`), `DailyGitReadPort` ChangeSet collection, `NativeObservation` types.
- S1-d reuse is optional (decided by the spike). If unusable without touching Strict boundaries, degrade to S1-c scope comparison + test-command candidate observation; hook outcomes remain UNKNOWN without verified execution proof.
- V2 `command.transform` adds `{name, description, execute({sessionID, prompt, delivery}): Promise<void>}`. `execute` is NOT proof of human/Owner authority.
- `src/core/**` must not import `@opencode/*` or `@opencode-ai/*`. Fail-open at hook/adapter boundaries. Public state immutable. `OpenCodeAdapter.getTools()` still exposes only `justice_review`; no new tools.

## Approaches

- **A (chosen)**: new lightweight path (`daily-advisory-session.ts`, `daily-advisory-report.ts`), Strict untouched.
- B: add an "advisory mode" branch to the existing coordinator. Rejected: puts a branch into the Strict authorization path.
- C: LLM-summarised Intent. Rejected: new LLM mechanism is out of scope.

## Design

| Part | Behaviour |
| --- | --- |
| Session state | In-memory `Map<sessionID, SessionState>`; absent = OFF. No cross-session reads. No persistence. |
| Epoch | Each ON creates a new observation epoch. OFF stops recording and discards the buffer. Re-ON starts a fresh epoch. |
| Observation | Existing `tool.hook` `execute.before/after`. Records only while the session is ON. Bounded buffer; overflow sets an explicit `TRUNCATED` flag and the result is never treated as complete. |
| Baseline | At ON, a read-only Git snapshot is taken. Changes present before ON are never attributed to the current task. |
| Attribution | If more than one session is observed on the same worktree, or attribution cannot be proven, ChangeSet attribution is `UNKNOWN`. |
| Test outcome | Hook calls may identify test-command candidates, but `Tool.Result` provides no verified execution proof. Hook-derived outcomes therefore remain `UNKNOWN` regardless of status or host metadata exit codes; no pass/fail claim is inferred. |
| Scope | Only an observably obtained scope allows `WITHIN_SCOPE`/`OUTSIDE_SCOPE`. No clear scope means never `WITHIN_SCOPE` (`UNKNOWN`). |
| Task boundary | The report's fixed `taskBoundary` value is `UNKNOWN`; completion and attribution are not inferred from an ambiguous boundary. |
| Report | Generated on `/justice-report` from the current epoch only. Pure and idempotent; starts no review or corrective task. Fixed vocabulary. Always carries `formalVerdict=UNKNOWN`, `ownerAuthorityStatus=NOT_PROVEN`, `coverageCompleteness=NOT_ESTABLISHED`, trust level `OBSERVED`. |
| Status | `OFF` / `READY` / `UNAVAILABLE` with safe reason codes. An ON session whose baseline is unavailable reports `UNAVAILABLE` (for example, `GIT_UNAVAILABLE`); an unavailable/invalid baseline is never reported as `READY`. Also show version, available features, and Strict state separately. No secrets, raw evidence or absolute paths. |
| Commands | Registered via `command.transform`. Existing same-name command is never overwritten (skip + warn). `execute` is not treated as authority; commands only toggle in-memory advisory state and read. |
| Output path | Determined by spike item 1. |

## Spike (Task 1, before TDD; each item independent)

1. Command output path: confirm a safe official display route in the V2 SDK. No route and no alternative: stop and report to the Owner.
2. S1-d: confirm whether it can run without Owner Package inputs without changing Strict boundaries. Unusable: degrade (S1-c + test-command candidate observation; hook outcomes UNKNOWN without verified execution proof) and continue.
3. `tool.hook`: confirm the needed observations (command text, before/after, session id) are available. No safe existing observation route: stop and report.

A single failed item does not stop the work unless its stop condition above applies.

## Test plan (Superpowers TDD)

Default OFF; ON/OFF; session isolation; epoch reset on re-ON; no pre-ON attribution; no OFF-period observation; buffer overflow flagged; ambiguous scope never `WITHIN_SCOPE`; test-command candidate detection with UNKNOWN hook outcomes absent verified execution proof; report read-only/idempotent; command collision skip; fail-open; regression of Strict Daily Assurance, V1 and `justice_review`. Real-LLM pilot and real-host install are out of scope; unverified items are reported as such.

## Left to the builder

File names/types inside the two new modules, test-command pattern list (minimal, conservative), buffer cap value, README wording within the limits above.
