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
- S4 OFF or UNAVAILABLE does not lift that rule. If no compliant model is known, do not guess and do not silently omit `model`: ask the owner, or run that task inline if the owner already allowed it. Omit `model` only when the owner allowed it; which model is then used on this host is not verified.
- Never bypass model/provider policy or native permissions, and never override a model the owner or the agent configuration set.

## Subagents

- Avoid re-delegation from a subagent (operating guideline, not an enforced permission).
- Use the Justice Delegation Map for which agent fits a role.
