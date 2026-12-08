# Usage

[日本語](usage.ja.md) · [README](../README.md)

## Daily Advisory

Opt in before the work to observe in OpenCode V2 native TUI. The server retains state and reads Git snapshots; the TUI displays RPC results directly.

| Command | Purpose |
| --- | --- |
| /justice-on | Start a new observation epoch and capture a baseline |
| /justice-off | Stop observation |
| /justice-status | Show session, baseline and separate Strict Assurance status |
| /justice-review | Read review summary |
| /justice-report | Generate a read-only diagnostic report |

At home only Daily ON may create an empty session and navigate to it before activation. Wait for the transition/result before the first prompt. Other Daily commands require a session; S4 and Model Manager never create one.

Work normally during the epoch. Reports compare Git snapshots, recognize supported test commands and inspect a uniquely identifiable candidate plan. Candidates are changed plans or completed native read observations of `docs/superpowers/plans/<file>.md` during the epoch. Missing/ambiguous candidates remain unavailable, not an invitation to select the latest file.

| Diagnostic | Meaning |
| --- | --- |
| GAP-01 | Candidate scope deviation |
| GAP-02 | Missing observation of declared Create deliverable |
| GAP-03 | Acceptance criteria evidence and limited declared test links |
| GAP-04 | Task/step declaration details; task-boundary evaluation remains NOT_EVALUATED |
| GAP-05 | Observation of a Superpowers Task Reviewer's reported Spec Compliance non-conformance (`OBSERVED_GAP / REVIEWER_REPORTED_GAP`); a compliant report stays NOT_EVALUATED |

GAP-05 is an observation of the reviewer's report, not a Justice judgement. Known residual risks:

- Another plugin can forge synthetic metadata that looks like a subagent delivery.
- The reviewer itself can be wrong; Justice does not verify the report content.
- The association between a report and a Task is DECLARED by the review request, not observed.
- Extraction depends on the Superpowers review template format.
- When a reviewer leaves background work, the interim delivery (wrapper `state="running"`) closes the child binding. The later final report is treated as late/duplicate and is not adopted; this misses a report rather than adopting a wrong one.
- If a childID correlation conflict occurs (the Host contract says it should not), reviews already adopted are not withdrawn, and the Report marks the result incomplete as `correlation conflict`.
- If the event stream ends, observation stops and the Report marks it incomplete.
- It has not been verified in real operation.

The independent Git worktree comparison describes worktree changes, not agent authorship. UNKNOWN, NOT_EVALUATED and EVIDENCE_MISSING are limitations, not proof of failure; observed consistency does not establish formal PASS. See [technical semantics](../SPEC.md#daily-advisory) and [operations](operations.md).

## S4 guidance

Prepare [model configuration](configuration.md#s4-model-configuration) or draft it with Model Manager. Run /justice-s4-on and /justice-s4-status in the selected session, then ask the parent agent to follow the applicable named Request. Request names are user-defined; Superpowers can use distinct implementer/reviewer requests without changing its skills.

Use /justice-s4-off to stop future guidance; delivered context is not removed. Run explicit ON again after editing files. Active snapshots do not update automatically; a failed reactivation does not restore the previous snapshot.

S4 does not dispatch agents, overwrite native models, retry failed provider calls or measure quota. The parent agent decides whether to follow guidance. Workspace and linked-worktree contexts are outside the supported modern configuration boundary.

## Model Manager

Run /justice-model within an existing session. It works while S4 is OFF and does not activate S4.

1. Inspect Status / Effective Configuration. If both modern files are absent, Quick Setup can draft a new configuration without overwriting or automatically migrating legacy settings.
2. Choose the Global or Project save target. Changing targets discards the draft after confirmation. Global can affect other projects; only Global may contain policy.
3. Draft Model Aliases, Agents, Categories, Requests, Profiles and Global Policy. Select native provider/model/variant, an alias, or validated manual input. Candidate chains can be reordered. Requests are not profile overlay entries.
4. Preview Changes: inspect raw/effective changes, profile and compiler status (COMPILED or SKIPPED when native catalog unavailable). Preview does not write.
5. Apply Manual Edit Guidance yourself. See [configuration](configuration.md#manual-editing-and-revisions) for SET/REMOVE, file paths and hidden billing references.
6. Reload to observe saved revision. Explicitly activate S4 again if desired.

Direct Save is unavailable (NO_SAFE_CONDITIONAL_UPDATE). Native model application is not enabled. Read-only pages use Next/Close; native selection menus retain their search field. Discard Draft or Close if you do not want to apply changes. Home without a selected session displays guidance only.

## Strict Assurance

A separate, default-OFF, explicitly opted-in single-task diagnostic integration requires a fixed Owner-supplied package and validated read-only boundary. Daily Advisory cannot promote to it. See [contract](../SPEC.md#strict-assurance-and-offline-diagnostics). Do not fabricate an approval digest or use a writable input mount.

## V1 workflow

These commands are V1-specific and not provided by V2:

```text
/justice-start ship the feature --design docs/design.md --plan docs/plans/feature.md
/justice-implement --plan docs/plans/feature.md --approved
```

The first provides design/plan readiness guidance. Independently confirm human approval and merge before the second, which arms one eligible delegation without executing a task. Repeat for subsequent eligible delegations. The reserved chat fallback marker is not a working command.

V1 also supports task enrichment, feedback, retry/loop guidance and wisdom. Justice does not directly create or merge PRs. See [SPEC](../SPEC.md#v1-workflow-integration) for path and authority rules.

## Review summary

The public justice_review tool reads review information. V1 accepts an optional scoped resolution request through its approval boundary; V2 has no compatible approval channel and rejects it. The V2 TUI /justice-review command is read-only.
