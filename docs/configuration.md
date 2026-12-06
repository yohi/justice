# Configuration reference

[README](../README.md) · [Usage](usage.md)

This guide owns human-facing configuration examples. Normative resolution and authority rules are in [SPEC.md](../SPEC.md#s4-model-configuration-and-guidance); exact field definitions are in [schema.ts](../src/core/s4-model-config/schema.ts).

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

## V1 configuration

V1 enableAdvisoryOutputAppend (default false) enables best-effort gate banner append. The notifier remains the established channel. .justice/gate.yaml defines project gate rules; see [SPEC](../SPEC.md#quality-control-plane).

Wisdom uses .justice/wisdom.json and, when available, ~/.justice/wisdom.json. JUSTICE_GLOBAL_WISDOM_PATH can override the global file with an absolute path; relative override or unavailable home disables global persistence. Global promotion screens common secret-like patterns and can retain an entry locally instead, not comprehensive secret protection.

Controller/worker category configuration depends on oh-my-openagent. Use [doctor](operations.md#doctor) for pinned controller commands and host-resolved authority; do not infer V2 model settings from V1 categories.

## Strict Assurance configuration

JUSTICE_DAILY_APPROVAL_SHA256 is the explicit production opt-in, not a general approval mechanism. Validated read-only Owner input and bound identity checks are also required. See [contract](../SPEC.md#strict-assurance-and-offline-diagnostics). Daily Advisory and S4 have independent opt-in.
