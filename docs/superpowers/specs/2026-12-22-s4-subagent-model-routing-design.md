# S4 Subagent Model Routing Design

**Status:** Owner-approved approach; design contract for a separately authorized implementation.
**Baseline:** Justice `6.11.0`, OpenCode `2.5.1`, `master` HEAD `61459d1aa8aa760c3e08b17344698d715206fbf4`.

## Goal

Apply an already-resolved, named S4 Request recommendation to the model of a newly created Native `subagent` child, without changing the parent Session or replacing Native execution.

## Decision and evidence

Use a leading Request ID marker in Native `subagent`'s existing `description` input:

```text
[justice:spec-reviewer] Review specification
```

The `tool.execute.before` Hook identifies the Native `subagent` call, validates the marker and target Agent against the active S4 Request snapshot, and supplies the resolved model only when every routing precondition holds. It removes a valid marker before Native execution. Do not add a Schema field or retry with another model.

Spike B on OpenCode 2.5.1 established:

- **B1/B2:** the marker reached `tool.execute.before`; the Hook could match a fixture Request, set a model, and remove the marker. The Spike's `worker` Agent also had `spike/default-child` configured, while the Hook changed the child to the routed fixture model. This demonstrates that Hook mutation can override an Agent-configured model; it is not acceptable precedence evidence.
- **B4/B5:** an explicit tool model was preserved; parent Agent and parent model/variant were unchanged.
- **B3/B6:** UNKNOWN. The retained summary did not prove per-request Tool Call ID → child Session ID → execution model correspondence, and did not test opt-in OFF.
- S4 service integration was **NOT_PROVEN**. Recommendations in the Spike were fixtures, not the active S4 service.

The Spike used a scripted Mock Provider. It proves wiring only, not that a real model will choose a marker, follow a recommendation, or improve quality, speed, or cost.

## Feasibility assessment

The approach is viable as a narrow Host adapter: the OpenCode 2.5.1 installed Plugin type exposes `tool.execute.before` with `sessionID`, `agent`, `messageID`, `id`, and mutable `input`; Spike B observed the existing Native tool input being changed before execution. This does not prove every later Hook leaves the model unchanged.

The current S4 resolver (`resolveRequest`) returns `CANDIDATE_ONLY` or `UNAVAILABLE`, not execution authorization. The current advisory service projects recommendations for display and is not a dispatch interface. Routing must therefore consume an immutable result derived from the active S4 snapshot through the existing structured resolver and existing policy/availability checks; it must not parse guidance text, reconstruct policy from display output, or treat a candidate as authority.

The Spike exposed a precedence hazard: its Agent had `spike/default-child` configured, but the Hook-selected model was applied. Before filling `input.model`, inspect the effective Native Agent configuration for that exact Agent and decline routing if it has a model. The same applies when the tool input already has an explicit model. Session opt-in authorizes this narrow automatic application; omission of `model` alone does not. The isolation test must prove configured-Agent-model preservation, not just explicit tool-model preservation.

Natural-language Owner instructions cannot be reliably identified as a structured Hook field. Do not claim the Hook can detect or preserve every such instruction. Implement only the structured precedence contract below; report this limitation and require it to remain explicit in any later implementation acceptance.

## Design contract

### Authority and lifecycle

- Routing is **Default OFF**, separately and independently opted into by the Owner per Session. S4 ON does not turn Routing ON; Routing ON does not activate S4.
- A routing attempt requires both Routing ON and a current valid active S4 snapshot. If S4 is OFF, stale, unavailable, or invalid, routing is dormant and Native behavior is unchanged.
- Turning Routing OFF immediately makes future Hook calls ineligible. It does not alter a call already executing, prior child Sessions, Native permissions, or S4's independent Advisory state.
- State is session-scoped, bounded, disposed with the plugin, and never inherited by child Sessions.
- The Request ID is a lookup key only. It is not evidence of Owner identity, permission, approval, or authority.

### Eligibility and precedence

Route only when all conditions hold:

1. The called tool is exactly Native `subagent`, and this is a new child invocation (no `sessionID` in its tool input).
2. Routing is ON for the Hook event's parent `sessionID`, and the active S4 snapshot is valid for that Session and project/directory generation.
3. `description` begins with exactly one valid `[justice:<Request ID>] ` marker; the ID is valid under the existing S4 identifier rules.
4. The named S4 Request exists, resolves to `CANDIDATE_ONLY`, and its bound Native Agent exactly equals the requested `agent`.
5. The recommendation passes existing Provider Policy, Owner-allowed candidate, catalog, variant, and Availability checks. UNKNOWN, UNAVAILABLE, invalid, conflicting, or stale data stops routing.
6. No explicit model is present in the Native tool input, and the effective Native Agent has no configured model.

If eligible, set only the Native tool input's `model` to the already-resolved exact `provider/model[#variant]`. Remove only the valid leading marker from `description`. Preserve the rest of the input byte-for-byte/value-for-value.

If any condition fails, do not infer a model, invoke fallback, retry, relax policy, or alter `model`. Invalid, unknown, and Agent-mismatched markers are not stripped. Existing child Session calls are not changed, including their descriptions. Parent Agent, model, and variant are never changed.

Do not treat the absence of a `model` field as approval. The independent Session Routing opt-in is the explicit Owner permission for this narrow behavior.

### S4 integration and snapshots

Reuse the existing S4 activation and structured Request resolution path. Do not create a second model catalog, Provider Policy, Availability reader, fallback policy, or authorization model. Store or retrieve a bounded immutable routing projection tied to the active S4 Session snapshot/generation. A projection must retain only what routing needs: Request ID, exact target Native Agent, resolution state/reason, and safe exact candidate identity. Never derive it from formatted guidance or mutable STATUS output.

If current runtime composition cannot expose a structured active resolution without changing the existing Advisory contract, stop and request an Owner design decision rather than weakening the contract or treating advisory text as data.

### Diagnostics and observability

Diagnostics are bounded, aggregate-only, and do not include prompt, description, raw tool input/output, credentials, billing references, or unrestricted model text. Use fixed reason codes and bounded counters for: opt-in off, S4 unavailable, marker invalid/unknown, Agent mismatch, explicit/configured model preserved, existing child skipped, resolution unavailable/unknown, model applied, and correlation incomplete.

For verification, correlate the Hook's `sessionID` + Tool Call `id` + Request ID with the Native `execute.after` result's returned child Session ID, then read the child's Assistant Message model. Keep those identities in test memory or redact/hash them in retained summaries. Configured, Hook-selected, Provider-requested, and Assistant-recorded models are separate observations.

An independent plugin may run a later `tool.execute.before` Hook and change input. Report the Hook's own applied model, and separately verify the final Provider request and child Assistant Message. Justice does not claim exclusive ownership of Native input after its Hook.

## Scope

Included:

1. Separate Default-OFF, Session-scoped Routing opt-in state and control.
2. Request ID marker generation guidance.
3. `execute.before` model completion for eligible new Native children.
4. A limited update to `justice-delegation-policy`.
5. Bounded, redacted routing diagnostics.
6. Unit tests and isolated OpenCode 2.5.1 acceptance.

Excluded:

- Freedom, Aegis, dotfiles-ai, Superpowers, or OpenCode source changes.
- New Native Schema fields, a replacement delegation tool, custom dispatch, or changes to Agent model configuration.
- Parent Session routing, retries, fallback, permission changes, model enforcement, G2, or G3.
- Treating Mock Provider success as real-LLM instruction-following evidence.
- Product claims about quality, speed, cost, provider quota, or authorization enforcement.

## Acceptance contract

Implementation acceptance must establish all of the following; unknown is not pass:

1. On OpenCode 2.5.1, an isolated run records Request ID, Native Tool Call ID, parent Session ID, returned child Session ID, Provider-requested model, and child Assistant Message model as a complete per-call mapping.
2. Two distinct Requests for the same Agent select their different configured models without cross-assignment.
3. The real existing S4 service/resolver and its active snapshot are used; fixture-only resolution does not pass.
4. Routing OFF preserves Native input and behavior. Test malformed/unknown IDs, exact Agent mismatch, S4 OFF/unavailable, and unknown/unavailable recommendation.
5. Explicit tool model, configured Native Agent model, and parent Agent/model/variant remain unchanged.
6. Existing child continuation is unchanged; no new routing is applied.
7. Mock Provider results are labeled wiring evidence only. Real-LLM adherence/usefulness is a separate later acceptance stage requiring separate authorization.
8. Exercise coexistence with Freedom and Aegis when available; record Hook ordering/input mutation as residual risk. Do not infer exclusive Hook execution from Justice's own test.
9. Unit tests and deterministic isolated acceptance run on the pinned OpenCode 2.5.1 version.

## Risks and stop conditions

- Request marker generation is guidance, not enforcement. A Native Agent or model can omit, misstate, or ignore it.
- Exact call/child/model correlation can remain incomplete despite Hook observation; report UNKNOWN, not inferred success.
- Later Hooks can alter input after Justice. If final model cannot be observed reliably, no claim of completed routing acceptance.
- The current S4 public/status projection may not expose sufficient structured runtime data. Do not widen its Advisory contract casually.
- Opt-in state races, stale snapshots, location changes, or disposal must make routing ineligible.
- If effective Agent model state or S4 snapshot identity cannot be verified, leave Native input unchanged.
