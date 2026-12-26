---
name: justice-delegation-policy
description: Use when choosing a plan execution method (subagent-driven vs native) or deciding whether to delegate exploration, implementation, or review to a subagent
---

# Justice Delegation Policy

This skill helps choose an execution method and decide when to delegate. It is guidance only; it does not enforce execution. Consult it at the `superpowers:writing-plans` execution handoff and again just before each subagent-driven-development dispatch.

## Owner instructions come first

- Explicit owner instructions (review bans, round limits, approval scope, execution method) always override this skill. This skill only fills in where the owner said nothing.
- "実行方式: subagent-driven" / "native" → that is the explicitly supplied execution method for superpowers:writing-plans; keep it.
- "実行方式: auto" or nothing → recommend one in the writing-plans handoff using the criteria below.

## Prefer subagent-driven when most of these hold

- Tasks can be separated with clear interfaces and limited shared state.
- A specialist agent adds value (focused exploration, isolated implementation, independent review).
- A fresh context or an independent review is likely to catch what the controller would miss.
- The extra contexts are worth their cost for this plan's size and risk.

## Prefer native (inline) when

- The work is small, tightly coupled, or strictly sequential (runbooks, operations, step-by-step investigation).

## Reviews belong to the approved task

- Spec compliance review and code quality review keep their separate purposes and verdicts.
- Unless the owner said otherwise, "no automatic independent review" means no NEW review after the task is reported complete. It does not forbid delegation, spec compliance review, code quality review, the needed final review, or bounded fixes required to meet acceptance criteria.
- Do not repeat review just because a new finding appeared. Decide by real impact, evidence certainty, and effect on the next step: bounded fix, backlog, or stop and report.
- Do not escalate to a higher-tier model, spend extra LLM calls beyond the plan, or widen the task without owner approval. Ask instead.

## Models and permissions

- Whether an agent can be delegated to (Justice Delegation Map) and which model to dispatch with are separate questions. No model recommendation does not mean delegation is impossible.
- Keep the workflow's model rule: superpowers:subagent-driven-development asks for an explicit model on every dispatch. In OpenCode V2 the `subagent` tool takes `model` as "providerID/modelID" or "providerID/modelID#variant".
- Pick the model in this order: explicit owner instruction; then a model that complies with the existing model/provider policy (for example an S4 candidate when S4 is ON).
- S4 OFF or UNAVAILABLE does not lift that rule. If no compliant model is known, do not guess and do not silently omit `model`: ask the owner, or run that task inline if the owner already allowed it. Omit `model` only when the owner allowed it; which model is then used on this host is not verified. The single standing allowance is S4 Subagent Routing below.
- Never bypass model/provider policy or native permissions, and never override a model the owner or the agent configuration set.

## S4 Native subagent model completion

Omitting `model` from a Native `subagent` call is not consent to choose a model.

Your part: only when the owner has told you S4 Subagent Routing is ON for this Session, or the current S4 guidance for this Session says it is ON, and the work matches a named S4 Request shown as `CANDIDATE_ONLY`, omit `model` and start `description` with `[justice:<Request ID>]` and one space. You do not set the candidate yourself and you cannot turn Routing on. An explicit owner model instruction still comes first. An owner statement that Routing is OFF wins over the guidance, and an ON line seen only in earlier context is not proof that it is still ON.

The Justice Hook's part: it completes the model. Automatic model completion is permitted only when all of these observable conditions hold:

- The Owner separately turned S4 Subagent Routing ON for the current parent Session. S4 Advisory ON alone does not opt in.
- The current S4 snapshot is active and valid for that parent Session and location.
- The `description` starts with exactly one valid `[justice:<Request ID>] ` marker, and that Request resolves from the active structured S4 snapshot to the exact Native Agent named by the call.
- The existing S4 resolver has returned `CANDIDATE_ONLY` after its current policy, catalog, variant, and availability checks.
- This is a new child call, with no existing child `sessionID`.
- Neither the tool input nor the effective Native Agent configuration specifies a model.

When every condition holds, set only the new child's model to that exact S4 candidate and remove only the leading marker. An explicit tool model or configured Native Agent model wins. If any condition is missing, stale, invalid, unknown, unavailable, or mismatched, preserve Native input unchanged; do not guess, retry, or use fallback. The child then runs on whatever model Native OpenCode selects, which is not verified.

The marker is a Request lookup key, not authorization, permission, or Owner approval. Routing opt-in authorizes only this narrow model completion; it does not activate S4 Advisory or change Native permissions. A model may omit, alter, or ignore the marker, so real-LLM instruction adherence and usefulness are not guaranteed. Mock Provider success is wiring evidence only, not evidence of real-LLM compliance or product benefit.

## Subagents

- Avoid re-delegation from a subagent (operating guideline, not an enforced permission).
- Use the Justice Delegation Map for which agent fits a role.
