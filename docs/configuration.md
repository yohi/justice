# Configuration reference

[README](../README.md) · [Usage](usage.md)

This guide owns human-facing configuration examples. Normative resolution and authority rules are in [SPEC.md](../SPEC.md#s4-model-configuration-and-guidance); exact field definitions are in [schema.ts](../src/core/s4-model-config/schema.ts).

For role-based model choices and subscription-capacity trade-offs, see the [model selection guide](model-selection.md).

## S4 model configuration

### Files and precedence

| Layer | Path |
| --- | --- |
| Global | `$XDG_CONFIG_HOME/opencode/justice.jsonc` or `~/.config/opencode/justice.jsonc` if unset/empty |
| Project | `<verified-project-root>/.opencode/justice.jsonc` |

Both use JSONC with schemaVersion: 1. Same-ID project definitions replace global definitions as a whole. There is no deep merge. Project activeProfile wins; the selected overlay applies once, without inheritance. The implicit default is standard. Only Global can define policy.

The server environment determines Global. For the same environment, inspect the expected path with:

```bash
printf '%s/opencode/justice.jsonc\n' "${XDG_CONFIG_HOME:-$HOME/.config}"
```

Workspace, linked worktree, unverifiable root, symlink, unreadable file or missing Global base directory are not verified file absence. See [operations](operations.md#model-configuration).

### Fields

| Key | Purpose |
| --- | --- |
| schemaVersion | Required literal 1 |
| modelAliases | Named model specifications |
| agents | Native agent, model specification and optional categories |
| categories | Model specification and optional worker agent |
| requests | Named agent and/or category query, optional explicit and allowFallback |
| profiles | Overlays of aliases, agents and categories |
| activeProfile | Selected profile ID |
| policy.models | Global-only concrete model permissions, billingRef, availability |
| policy.agents | Global-only permitted concrete models and categories |

A model specification is a single {"model":"provider/model"} (optional variant) or ordered {"models":[...]} chain. References may use `@alias` or a model/variant object. Model selection does not grant permission; policy is explicit. Unknown/cyclic/duplicate references, invalid schema and reserved keys are rejected.

### Modern example

Use real native IDs instead of these fictional test examples. The second model deliberately has UNKNOWN availability.

Global:

<!-- s4-model-config-example:global -->
```jsonc
{
  "schemaVersion": 1,
  "modelAliases": {
    "coding": { "models": ["example-a/model-a", "example-b/model-b"] },
    "fast": { "model": "example-b/model-b" }
  },
  "agents": {
    "example-coder": { "model": "@coding", "categories": ["implementation"] },
    "example-reviewer": { "model": "@fast", "categories": ["review"] }
  },
  "categories": {
    "implementation": { "model": "@coding", "agent": "example-coder" },
    "review": { "model": "@fast", "agent": "example-reviewer" }
  },
  "requests": {
    "implementer": { "category": "implementation", "allowFallback": true },
    "reviewer": { "category": "review" }
  },
  "profiles": {
    "economy": { "modelAliases": { "coding": { "model": "@fast" } } }
  },
  // Explicit policy: sole source of permissions, billingRef and availability (Global only)
  "policy": {
    "models": {
      "example-a/model-a": { "billingRef": "budget-a", "availability": "AVAILABLE" },
      "example-b/model-b": { "billingRef": "budget-b", "availability": "UNKNOWN" }
    },
    "agents": {
      "example-coder": { "models": ["example-a/model-a", "example-b/model-b"], "categories": ["implementation"] },
      "example-reviewer": { "models": ["example-b/model-b"], "categories": ["review"] }
    }
  }
}
```

Project (optional):

<!-- s4-model-config-example:project -->
```jsonc
{ "schemaVersion": 1, "activeProfile": "economy" }
```

The standard profile recommends the first implementation candidate; the reviewer is unavailable because availability is unknown. Economy selects the unknown candidate for both. UNKNOWN stops fallback.

### Limits and availability

Global policy and native catalog bound eligibility. Disabled, missing, non-chat or variant-mismatched models cannot be positively recommended. Availability is configured by the user, not fetched quota: AVAILABLE, UNAVAILABLE or UNKNOWN. Known UNAVAILABLE advances only when fallback is allowed; UNKNOWN stops; explicit model selection never falls back to another model. billingRef is not verified billing or authority.

Limits include 256 KiB per file, depth 32, 64 definitions per bounded map, 16 candidates per chain, 16 requests, 1,024 expanded references and 8,192 guidance characters. Shared structural errors can reject the configuration; per-request unavailability does not necessarily suppress other requests.

### Legacy inline configuration

Only used if both modern files are verified absent. Mixing modern files and options.s4 is invalid. Manager does not edit or migrate the legacy format automatically. The following is retained as a compatibility example and regression-test input.

<!-- s4-legacy-config-example -->
```jsonc
{
  "plugins": [{
    "package": "@yohi/justice",
    "options": {
      "s4": {
        "registry": {
          "categories": [
            {"id": "implementation", "profile": "impl-profile", "enabled": true},
            {"id": "review", "profile": "review-profile", "enabled": true}
          ],
          "profiles": [
            {"id": "impl-profile", "enabled": true, "candidates": [{"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}]},
            {"id": "review-profile", "enabled": true, "candidates": [{"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}]}
          ],
          "bindings": [
            {"agent": "example-coder", "category": "implementation", "nativeAgent": "example-coder"},
            {"agent": "example-reviewer", "category": "review", "nativeAgent": "example-reviewer"}
          ],
          "workers": [
            {"category": "implementation", "nativeAgent": "example-coder"},
            {"category": "review", "nativeAgent": "example-reviewer"}
          ]
        },
        "agents": [
          {"agent": "example-coder", "profile": "impl-profile", "categories": ["implementation"], "allowed": [{"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}]},
          {"agent": "example-reviewer", "profile": "review-profile", "categories": ["review"], "allowed": [{"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}]}
        ],
        "ownerAllowed": [
          {"provider": "example-a", "model": "model-a", "billingRef": "budget-a"},
          {"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}
        ],
        "allowedAgentCategoryBindings": [
          {"agentId": "example-coder", "categoryId": "implementation", "profileId": "impl-profile"},
          {"agentId": "example-reviewer", "categoryId": "review", "profileId": "review-profile"}
        ],
        "allowedCategoryWorkerBindings": [
          {"categoryId": "implementation", "workerAgentId": "example-coder", "profileId": "impl-profile"},
          {"categoryId": "review", "workerAgentId": "example-reviewer", "profileId": "review-profile"}
        ],
        "availability": [
          {"candidate": {"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}, "state": "AVAILABLE"},
          {"candidate": {"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}, "state": "AVAILABLE"}
        ],
        "requests": {
          "implementer": {"agent": "example-coder", "category": "implementation"},
          "reviewer": {"agent": "example-reviewer", "category": "review"}
        }
      }
    }
  }]
}
```

Single-request legacy settings may use top-level agent/category/explicit/allowFallback instead of requests; do not mix forms. Agent or category is required. Verified absence and context checks also apply to legacy activation.

### Manual editing and revisions

Use Manual Edit Guidance's SET/REMOVE in the selected file. Start a new file with {"schemaVersion":1}. Preserve comments and unrelated values. Global policy input requires independent confirmation in the draft; hidden billingRef must be filled with the user's actual value. Preview validates parser, schema and resolver; compiler validation only runs when native catalog facts are available. Production Manager cannot save. Reload observes saved configuration, not activation. Explicit ON captures the current profile/revision.

## Model Preset configuration

Model Presets add short, model-specific guidance to the request context. They are default OFF and independent of S4, Daily Assurance and Strict Assurance. See the [model selection guide](model-selection.md#model-presets) for the supported models, sources and evaluation method.

Enable them with the `presets` option of the Justice plugin entry:

<!-- model-preset-config-example -->
```jsonc
{
  "plugins": [{
    "package": "@yohi/justice",
    "options": {
      "presets": { "enabled": true, "disabled": ["gpt-6.2-sol"] }
    }
  }]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `enabled` | boolean, required | `true` turns Model Presets on. Absent `presets` or `enabled: false` means OFF. |
| `disabled` | string array, optional | Built-in preset ids to opt out of. At most 64 entries. Unknown ids are ignored for matching. |

- Keys are strict. Any unknown key, wrong type or more than 64 `disabled` entries makes the option invalid, and Model Presets stay OFF.
- The option is read once at plugin registration. Restart the Host to apply a change.
- Matching uses the model id only (case-sensitive, exact). The Host provider id is never a selection criterion. An exact id and variant entry beats a family entry (id, any variant). Conflicting entries of the same tier are rejected.
- A disabled preset never falls back to another preset.
- `disabled` takes preset ids (for example `gpt-6`), not model ids (`gpt-6-luna`). Each entry must be a well-formed id: 1 to 256 characters, starting with a letter or digit, followed by letters, digits, `.`, `_`, `:`, `/` or `-`. A well-formed id that matches no built-in preset is ignored, the feature stays ON, and the Model Manager status shows `Warning: Unknown disabled preset IDs (ignored): ...`. A malformed id makes the whole option invalid (`CONFIG_INVALID`), and Model Presets stay OFF.
- A provider may serve a different model under an identical id. A matching id does not authenticate the model or its provider. Use `disabled` to opt out.
- Each preset is one marker line plus a body, capped at 1,500 characters. This cap is separate from the 8,192 S4 guidance characters.
- Failures are fail-open: an invalid option, a failed match or a hook error adds no preset and does not affect the session.

## V1 configuration

V1 enableAdvisoryOutputAppend (default false) enables best-effort gate banner append. The notifier remains the established channel. .justice/gate.yaml defines project gate rules; see [SPEC](../SPEC.md#quality-control-plane).

Wisdom uses .justice/wisdom.json and, when available, ~/.justice/wisdom.json. JUSTICE_GLOBAL_WISDOM_PATH can override the global file with an absolute path; relative override or unavailable home disables global persistence. Global promotion screens common secret-like patterns and can retain an entry locally instead, not comprehensive secret protection.

Controller/worker category configuration depends on oh-my-openagent. Use [doctor](operations.md#doctor) for pinned controller commands and host-resolved authority; do not infer V2 model settings from V1 categories.

### Quality Gate configuration

Use `.justice/gate.yaml` in the project directory used by the OpenCode V1 plugin. This configures the V1 Quality Control Plane, not OpenCode V2 Daily Advisory or Strict Assurance. Those V2 capabilities have separate observation and authorization contracts.

#### Built-in gates

| ID | Evaluation target |
| --- | --- |
| `required-tests` | Authoritative test evidence with outcome `pass` |
| `build-green` | Authoritative build evidence with outcome `pass` |
| `review-clean` | No unresolved review items of severity `major` or higher in the applicable observed review scope |

All three are enabled task gates triggered on `task_complete`. Both `onViolation` and `onMissingEvidence` default to `warn` for these built-ins. There is no built-in lint or plan gate.

#### Add, override or disable gates

Create the YAML file with the following example to add a lint gate without removing the built-ins. This example follows the existing [loader test fixture](../tests/runtime/gate-loader.test.ts), with its description translated into English.

```yaml
schemaVersion: 1
authority: human_approved
gates:
  - id: lint-clean
    description: "Require passing lint evidence before task completion"
    gateType: task
    trigger: { scope: task, on: task_complete }
    check: { type: evidence_outcome, evidenceKind: lint, requireOutcome: pass }
    onViolation: warn
    onMissingEvidence: warn
    enabled: true
```

- Add a new gate by choosing a new `id` and supplying a complete rule.
- Override a built-in by using its exact ID and supplying a complete valid rule with the desired check, trigger and actions. Unmentioned built-ins remain enabled. An omitted `description` retains the previous description when overriding.
- Disable a built-in by supplying a complete rule with the same ID and `enabled: false`. For example, use `required-tests` as the ID, `test` as the evidence kind and `false` as `enabled` in the example above. An ID and `enabled: false` alone are not a valid rule.

#### Choose a gate scope

| `gateType` | `trigger.scope` | Allowed `trigger.on` |
| --- | --- | --- |
| `task` | `task`, or omitted | `task_complete`, `tool_observed` |
| `plan` | `plan` (required) | `final_review_complete` |

For a plan gate, set `gateType: plan` and `trigger: { scope: plan, on: final_review_complete }` together. The trigger is evaluated only within the corresponding established task or plan context; configuring it does not create that context.

Checks may require evidence presence, a specific evidence outcome, or a review severity threshold. See [gate schema and scope](../SPEC.md#gate-schema-and-scope) for the accepted fields and defaults, and [evaluation boundary](../SPEC.md#gate-evaluation-boundary) for the meaning of the configured actions.

#### Missing or invalid configuration

| Configuration state | Effective behavior |
| --- | --- |
| File absent (`ENOENT`) | Built-in gates, without a loader warning |
| Valid header with `gates: []` | Built-in gates |
| Other read error | Warn and use built-in gates |
| Empty file, malformed YAML or invalid schema | Warn and use built-in gates |
| Valid custom rules | Merge with built-ins, then exclude disabled rules |

One invalid rule rejects the custom configuration as a whole; the fallback does not retain other custom rules or disabled overrides. In particular, a malformed override can cause a built-in you intended to disable to remain enabled. The host can continue even when custom settings were rejected. Inspect the loader warning or use the V1 [doctor](operations.md#doctor); do not mistake a fallback for successful configuration.

The actions `pass`, `warn` and `fail` express rule evaluation policy, not host execution enforcement. Missing authoritative execution evidence cannot be turned into PASS merely by setting `onMissingEvidence: pass`. The Quality Control Plane remains L0 advisory; a Gate FAIL alone does not stop host execution. See [the normative resolution contract](../SPEC.md#gate-configuration-resolution).

## Strict Assurance configuration

JUSTICE_DAILY_APPROVAL_SHA256 is the explicit production opt-in, not a general approval mechanism. Validated read-only Owner input and bound identity checks are also required. See [contract](../SPEC.md#strict-assurance-and-offline-diagnostics). Daily Advisory and S4 have independent opt-in.
