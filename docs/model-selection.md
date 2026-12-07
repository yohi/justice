# Model selection guide

[Configuration reference](configuration.md) · [Usage](usage.md) · [Technical specification](../SPEC.md)

This guide describes how to choose models for S4 requests by role, behavioral characteristics, task complexity and available subscription capacity. It is non-normative operational guidance, not a built-in model registry, benchmark ranking, runtime authorization or requirement to use particular providers.

## Information baseline

| Item | Baseline |
| --- | --- |
| Information as of | **2026-12-07 (JST, UTC+09:00)** |
| Justice | [v6.5.0](https://github.com/yohi/justice/releases/tag/v6.5.0); documentation baseline [master at 00d6b1d](https://github.com/yohi/justice/tree/00d6b1d3c23e29b58aa70bc869fe8ac6a800bf80) |
| OpenCode | V2.3.2 (fixed target; not a new host verification) |
| OmO | [dev snapshot 589dfcd9855dcc836a580c9fb05bf69b9ed58c69](https://github.com/code-yeongyu/oh-my-openagent/tree/589dfcd9855dcc836a580c9fb05bf69b9ed58c69), inspected on 2026-12-07 JST |
| Subscription example | ChatGPT Plus, Claude Pro and Ollama Cloud Pro (legacy); selection assumptions as of 2026-12-07 JST |

This date identifies the information and recommendation snapshot, not a promise of present or future model availability, included quota, authentication compatibility or measured efficiency. Recheck the provider catalog, subscription terms and actual billing route before applying the example. Update the information date and pinned upstream references when materially reassessing these recommendations.

## Upstream reference: Oh My OpenAgent

The following observations are based on the [OmO Agent-Model Matching Guide](https://github.com/code-yeongyu/oh-my-openagent/blob/589dfcd9855dcc836a580c9fb05bf69b9ed58c69/docs/guide/agent-model-matching.md) and [Configuration Reference](https://github.com/code-yeongyu/oh-my-openagent/blob/589dfcd9855dcc836a580c9fb05bf69b9ed58c69/docs/reference/configuration.md), inspected on 2026-12-07. Both links pin the same upstream development commit. These are maintainer recommendations and harness-specific choices, not independent measurements of Justice or OpenCode V2 performance.

OmO distinguishes the main orchestration model from delegated agent and category models. Its main-agent profile, curated agent chains, category chains and model-specific prompt presets are separate mechanisms. The matching guide primarily describes OmO Native (Senpi); consult the configuration reference for the OpenCode edition rather than assuming identical runtime contracts.

### Behavioral characteristics and prompting

| Model family | Upstream observations | Practical implication for Justice |
| --- | --- | --- |
| Claude Opus / Fable | OmO's reference family for long nested workflows, delegation and repeated tool use; favors structured procedural instructions. | Consider for orchestration, architecture and planning when the model and subscription are available. |
| Claude Sonnet | OmO uses Sonnet for general lower-effort delegated work. | Consider for ordinary planning, coordination and review; this is a Justice-side recommendation, not an upstream endorsement of Sonnet as a reference controller. |
| GPT-6 family, including Luna | Shares a GPT-oriented preset focused on autonomous, principle-led problem solving. Excessive orchestration is a documented risk on bounded work. | Provide an objective, constraints, evidence requirements and acceptance conditions; let the implementer decide the mechanics. |
| Kimi K3 | Claude-like instruction adherence, with greater thinking-token consumption noted by OmO. | Consider only if its quality and actual quota cost justify selection. |
| Kimi K2.7 | Dedicated older-Kimi preset; highspeed variant heads upstream exploration and librarian chains. Not a recommended main-agent configuration. | Candidate for bounded implementation and research; do not equate an Ollama Code model with the upstream highspeed endpoint. |
| GLM-5.3 (non-Flash) | Claude-like behavior, with less maintainer validation of long nested workflows than the reference models. | Do not extrapolate this orchestration assessment to Flash. |
| GLM-5.3 Flash | Appears in OmO's low-effort `quick` fallback chain. | Candidate for small changes, narrow exploration and mechanical work; complex orchestration remains unverified. |
| DeepSeek V4.1 Flash | Has a dedicated prompt preset and appears in utility chains; not a recommended main-agent configuration. | Candidate for bounded research, code exploration, analysis and implementation, subject to local evaluation. |

A tuned preset does not establish suitability as a main agent. Model family, exact model, variant, endpoint and harness behavior are distinct. Justice does not install or apply OmO's prompt presets.

### Upstream role-selection examples

At the pinned upstream commit, selected OmO Native defaults include:

| Role | Default or first candidate |
| --- | --- |
| Main agent, Daily Normal | Claude Opus 5.5 (medium), followed by Fable 5.2 and Kimi K3.1 Pro |
| `architect` | Claude Fable 5.2 (xhigh) |
| `plan-consultant` | Claude Fable 5.2 (max) |
| `plan-reviewer` | GPT-6.2 Astra (xhigh) |
| `deep-low` | GPT-6.2 Sol (medium) |
| `deep-high` | GPT-6.2 Astra (high) |
| `ultrabrain` | GPT-6.2 Astra (max) |
| `quick` | GPT-6 Luna Fast (low) |
| `explore`, `librarian` | Kimi for Coding Highspeed (off) |
| `unspecified-low` | Claude Sonnet 5.5 (medium) |

The deep and ultrabrain lanes above pin specific models rather than silently substituting other model families. Justice users may choose different candidates because of budget, available models and observed task suitability. In particular, GPT-6 Luna high/max for implementation is a proposed Justice usage pattern, not the OmO default for deep work. Luna and Luna Fast must not be treated as identical model IDs.

## Adapt upstream guidance to finite subscription capacity

OmO's defaults are useful evidence of which model families its maintainers prefer for different roles, but they are not a quota-efficient baseline for every user. Its Daily Normal main-agent chain starts with Opus/Fable, and several delegated roles select Fable or Astra at high, xhigh or max effort. Main-agent orchestration is a high-frequency activity; delegation, long context and repeated review rounds can add substantially to the total usage. OmO itself recommends allocating scarce premium models to low-frequency, high-leverage roles rather than execution-heavy slots (see the pinned matching guide, "Where to spend one scarce premium model").

These characteristics indicate potential for high consumption under finite subscription limits, not a measured token or quota multiplier. Do not equate the upstream model ranking with cost per accepted deliverable. This guide borrows behavioral and role-matching observations while deliberately replacing the upstream default model/effort choices.

| Activity | Capacity-aware default | Escalation condition |
| --- | --- | --- |
| Main-agent coordination | Sonnet when its included route is verified; keep planning and task context bounded. | A genuinely difficult decision that a dedicated, short consultation can resolve. |
| Bounded coordination or planning | Kimi K2.7 Code or GLM-5.3 Flash as locally evaluated candidates. | Long nested workflows or demonstrated failure to maintain task boundaries; these are not OmO-endorsed unattended main agents. |
| Implementation | Luna high and Kimi K2.7 Code as parallel mainstays. | Luna max for difficult implementation, debugging or correctness-sensitive work; not merely because a task is labeled complex. |
| Exploration and routine edits | GLM-5.3 Flash; DeepSeek V4.1 Flash for broader analysis or when more reasoning is useful. | Evidence that a lightweight model cannot complete the bounded objective. |
| Architecture and review | Sonnet or a suitable GPT/DeepSeek model, selected according to difficulty and actual implementation family. | Opus or Sol for a consequential unresolved question, not a mandatory additional review. |

Prefer short, evidence-based handoffs over resending the entire conversation. Reuse existing test and review evidence where it remains applicable. Avoid redundant repository scans, unnecessary parallel workers, oversized context and open-ended correction loops. A large context window is capacity, not a requirement to fill it. Use a model's lower effort for simple work only where supported and useful; effort names and actual consumption are provider-specific. Escalate on demonstrated need or material risk, not automatically after every new finding. Stop at the agreed completion or Human Owner decision boundary.

Compare total consumption per accepted result, including reasoning/output tokens, repeated input, tool results, retries, delegation and rework. A stronger model can be more efficient if it avoids repeated attempts; a cheaper model is not automatically cheaper end to end. Avoid prescribing fixed allocation percentages without measurements of the user's actual subscription pools. Protect enough capacity for difficult implementation and necessary verification, while using otherwise available included capacity productively.

## Example: three-subscription development setup

An illustrative setup uses ChatGPT Plus, Claude Pro and Ollama Cloud Pro (legacy subscription). It prioritizes available included usage and avoids unapproved additional paid routes. It does not assert that each named model or effort is included or currently reachable through these subscriptions in a particular OpenCode installation.

| Subscription | Candidate models | Primary purpose |
| --- | --- | --- |
| ChatGPT Plus | GPT-6 Luna high/max; GPT-6.2 Sol | High-volume implementation, difficult fixes, selective deep reasoning and plan review |
| Claude Pro | Claude Sonnet; Claude Opus | Coordination, architecture, planning, specification and code review |
| Ollama Cloud Pro (legacy) | GLM-5.3 Flash; Kimi K2.7 Code; DeepSeek V4.1 Flash | Routine coding, bounded work, exploration, technical research and implementation fallback |

Prefer Luna high for ordinary implementation and Luna max for cross-component changes, complex state transitions, concurrency, safety-sensitive fixes and difficult debugging when deeper reasoning is useful. Luna max is a regular implementation candidate for this setup, not a universal default or a premium-only exception. Use Sol and Opus selectively rather than allocating them to every design or review. Kimi K2.7 Code is a parallel implementation mainstay, not merely a low-end fallback. GLM-5.3 Flash is the lightweight default; DeepSeek V4.1 Flash is a complementary candidate for investigation and implementation. GLM-5.4 and Kimi K3 are excluded from the normal chains in this example to avoid spending limited capacity on heavier models without a demonstrated benefit. No fixed token-consumption multiplier or quota allocation is assumed.

### Suggested named requests

The table specifies **candidate preference**, not automatic runtime fallback or installed native agent IDs. All entries require confirmed availability, a permitted billing route and matching native catalog identities. Claude candidates are conditional on verified included usage for the intended integration; omit any unverified paid route from the allowed policy and candidate lists.

| Request | First candidate | Second candidate | Third candidate |
| --- | --- | --- | --- |
| `controller` | Claude Sonnet | — | — |
| `architect` | Claude Sonnet | GPT-6.2 Sol | — |
| `planner` | Claude Sonnet | Kimi K2.7 Code | GLM-5.3 Flash |
| `plan-reviewer` | GPT-6 Luna high | GPT-6.2 Sol | Claude Sonnet |
| `implementer` | GPT-6 Luna high | Kimi K2.7 Code | DeepSeek V4.1 Flash |
| `complex-implementer` | GPT-6 Luna max | Kimi K2.7 Code | DeepSeek V4.1 Flash |
| `debugger` | GPT-6 Luna max | DeepSeek V4.1 Flash | Kimi K2.7 Code |
| `reviewer` | Claude Sonnet | DeepSeek V4.1 Flash | GPT-6 Luna high |
| `spec-reviewer` | Claude Sonnet | GPT-6 Luna high | Kimi K2.7 Code |
| `explorer` | GLM-5.3 Flash | DeepSeek V4.1 Flash | Kimi K2.7 Code |
| `librarian` | DeepSeek V4.1 Flash | GLM-5.3 Flash | Kimi K2.7 Code |
| `mechanical` | GLM-5.3 Flash | DeepSeek V4.1 Flash | — |
| `writer` | Claude Sonnet | Kimi K2.7 Code | GLM-5.3 Flash |

The `controller` row deliberately avoids an automatic upgrade to Opus and excludes the older Kimi and Flash models as default unattended orchestrators because the cited OmO guidance does not support that conclusion. Opus remains an explicitly selected consultation candidate for difficult architecture or workflow decisions, not an ordinary fallback. Where a Claude subscription route is not verified or Sonnet is unavailable, use a separately established host model for the parent session or leave the controller recommendation unavailable; do not infer that a paid API route is authorized. A bounded planning task is different from owning the entire workflow. If a non-reference controller is evaluated locally, document its limits and use it only within that demonstrated scope. A Justice controller request recommends a candidate; it does not replace the current parent model.

Prefer a reviewer from a different model family than the actual implementer where practical. This is a selection consideration, not a runtime-enforced separation or proof of independent review. If implementation switched to a fallback model, reconsider reviewer selection accordingly. Review only when required by the task; do not turn this table into a mandatory sequence of agents or repeated review/correction cycles.

### Profiles and quota management

| Profile | Selection intent |
| --- | --- |
| `standard` | Luna high/max and Kimi for implementation; Claude for coordination and review; Flash models for bounded work. |
| `ollama-first` | Kimi for normal and complex implementation, DeepSeek for investigation and GLM Flash for small tasks. Keep a suitable Claude or GPT candidate for work requiring their strengths, if capacity allows. |
| `openai-first` | Prefer Luna high/max for implementation and use Sol selectively; preserve independently selected review candidates when possible. |
| `economy` | Move bounded routine work to Flash models, retaining high-capability models for work that actually needs them. Do not downgrade critical work solely to exhaust quota. |

These are user-defined configuration overlays, not built-in Justice profiles. Change aliases, agents or categories through profiles; request definitions and policy are not profile overlay entries. The implicit `standard` profile can use the base definitions without an explicit overlay. Project configuration may select the active profile but may not widen Global policy.

Choose profiles using observed remaining capacity and task needs, not a fixed calendar allocation. The shared subscription pools may have different replenishment schedules and limits. These profiles are manual preference changes, not automatic quota-aware routing.

Group models that consume the same subscription allowance under the same descriptive `billingRef` (for example, `chatgpt-plus`, `claude-pro`, `ollama-cloud-pro-legacy`). Confirm the real authentication and billing route separately. Public per-token prices and a configured billing reference do not prove legacy quota consumption, included usage or separate pools. Do not assume a different model or effort resets a shared allowance.

## Applying the guidance in Justice

1. Inspect the selected OpenCode host's native model and agent catalog (`/justice-model`). Confirm exact provider/model identities, supported variants and the intended billing route. Model names in this guide are display labels, not ready-to-paste IDs.
2. Define aliases for model/effort combinations (for example `gpt-code-high`, `gpt-code-max`, `kimi-code`, `glm-flash`, `deepseek-flash`). Keep separate aliases for high and max, even when both share the same model and billing reference.
3. Bind categories and named requests to actual eligible native agents. Define the permitted concrete models (including variant where applicable) and category bindings in Global policy; only include approved routes. Use the exact [configuration schema and examples](configuration.md#s4-model-configuration).
4. Use `AVAILABLE` only when availability has been established for the intended route, `UNAVAILABLE` for known unavailable candidates and `UNKNOWN` otherwise. For a known exhausted shared allowance, update affected candidates together. `allowFallback: true` permits advancing past known `UNAVAILABLE` candidates; `UNKNOWN` stops selection. An explicit model request does not fall back to another model.
5. Preview the configuration with Model Manager, check diagnostics, apply manual edit guidance if desired and explicitly reactivate S4 in the selected session. `COMPILED` is not evidence of actual provider execution or verified billing.
6. Use the applicable named request as guidance to the parent agent. Select and execute through the host's native facilities. Keep actual execution identity separate from configured and recommended identity.

S4 is advisory and session-scoped. It does not change the parent model, dispatch agents, overwrite native worker models, automatically handle provider errors, measure live quota, enforce spending or install model-specific prompts. Model Manager cannot directly save production configuration. Daily Advisory and Strict Assurance have separate contracts. See [SPEC](../SPEC.md#s4-model-configuration-and-guidance) for the normative boundaries.

## Model Presets

Model Presets are opt-in, Justice-authored guidance that is added to the request context for a recognized model. Configure them with [`options.presets`](configuration.md#model-preset-configuration). They do not select, change or switch models, effort or variants, and they grant no authority or permission.

### Supported presets

Matching uses the model id only (case-sensitive, exact). All built-in entries are family entries (any variant) because Host 2.3.2 reports `variant: "default"`. Model ids were confirmed from the Host 2.3.2 catalog on 2026-12-08. Every preset is at revision 2 with evidence `hypothesis`: the text is general guidance, not model-specific proof. The source URLs come from the research recorded in Issue #451 (2026-12-07). They were not re-fetched or re-verified when the texts were written (2026-12-08); the `referencedAt` value `2026-12-08` is the date the registry cited them, not a date they were inspected.

| Preset id | Matched model id | Sources (listed in Issue #451; not re-fetched during implementation) |
| --- | --- | --- |
| `gpt-6` | `gpt-6-luna` | <https://developers.openai.com/api/docs/guides/latest-model>, <https://developers.openai.com/api/docs/guides/reasoning-best-practices>, <https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra> |
| `gpt-6.2-sol` | `gpt-6.2-sol` | same three OpenAI sources |
| `kimi-k2.7-code` | `kimi-k2.7-code` | <https://huggingface.co/moonshotai/Kimi-K2.7-Code>, <https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/interaction.md> |
| `glm-5.3-flash` | `glm-5.3-flash` | <https://docs.z.ai/devpack/resources/best-practice>, <https://huggingface.co/zai-org/GLM-5.3-Flash> |
| `deepseek-v4.1-flash` | `deepseek-v4.1-flash` | <https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash>, <https://api-docs.deepseek.com/guides/thinking_mode/> |

Claude models whose generation cannot be identified from the id (for example provider-specific `sonnet` or `opus` ids) are intentionally not registered.

Constraint: the same model id can be offered by several providers, and a provider may serve a different model under an identical id. A matching id does not authenticate the model or provider. Use `disabled` to opt out of a preset.

### Behavior and boundaries

- Each preset is a marker line `[justice-model-preset id=<id> rev=<revision>]`, a newline and the body, capped at 1,500 characters in total. The cap is separate from the 8,192 characters of S4 guidance.
- The text is advisory. User, project and Host instructions win. It changes no authority, permission, model or effort.
- Failures are fail-open and add no preset.
- Model Manager shows the preset state read-only. The observed model is labeled as the last observed decision, not the current execution, an S4 recommendation or the native configured model. The snapshot does not contain preset text.

### Revision process

Changing the text of a preset requires bumping its `revision`. The marker carries the revision, so stale and current markers can be told apart. Update the sources and the reference date when the rationale is reassessed.

### Phase 0 permission and excluded paths

The Phase 0 spike on an isolated Host 2.3.2 and a mock provider is recorded in the [spike document](spikes/2026-12-model-preset-context-hook.md). The resulting Phase 1 permission is `LIMITED_NO_WORKSPACE` (Owner rulings R-001 and R-002):

- Model Presets are never registered in a Workspace-scoped location. Workspace is excluded and unsupported.
- The native fallback is `NOT_APPLICABLE` on Host 2.3.2. This is neither `PROVEN_SAFE` nor generalized to other Host versions or third-party fallbacks.
- Model replacement is `PROVEN_SAFE`: the preset follows the model of each request.

### Evaluation

The quality and token effect of Model Presets is `NOT_MEASURED`. No claim of improvement is made. To measure it, run a fixed set of representative tasks with the same repository baseline, tools and acceptance conditions, once with presets disabled and once enabled for the same model. Record the accepted result rate, test evidence, rework, wall time and token use (the added preset text is at most 1,500 characters per request). Compare per accepted result, repeat enough runs to see variance, and leave unobservable values unknown.

### Limits

- Claude models are unsupported (not registered).
- Workspace-scoped locations are unsupported.
- Matching is by model id only and does not verify provider identity.

## Evaluating a model in practice

When a choice is uncertain, compare a small set of representative tasks with the same repository baseline, objective, tools and acceptance conditions. Record actual model/variant and billing route where observable, completed deliverable, test evidence, wall time, token use when available, quota change when observable, and rework. Missing measurements remain unknown. Prefer cost or quota per accepted result over raw output-token price or benchmark rank alone.

Treat the examples as a starting point and adjust only when real development outcomes justify it. Update the pinned upstream reference when reassessing upstream recommendations; do not silently convert an upstream development snapshot into a Justice compatibility guarantee.
