import type { PresetDefinition, PresetRegistry } from "./types";

/**
 * Built-in preset definitions.
 *
 * Matching is by model id only (case-sensitive, exact); the Host-reported providerID is never
 * a selection criterion. The same model id offered by several providers therefore receives the
 * same preset. Constraint: a provider may serve a different model under an identical id. A
 * matching id does not authenticate the model or its provider; the per-preset disable option
 * is the mitigation. Provider-specific ids (for example `claude-agent/sonnet`) whose generation
 * is unknown are intentionally not registered.
 *
 * Use `match.family` entries. An `exact` entry without `variant` matches only a request with no
 * variant, but Host 2.3.2 always reports `variant: "default"`, so such an entry never matches there.
 *
 * Model ids were confirmed from the Host 2.3.2 catalog on 2026-12-08. The text is Justice-authored
 * general guidance and is a `hypothesis`, not model-specific evidence. Entries are family entries
 * (any variant) because Host 2.3.2 always reports `variant: "default"`.
 */
const REFERENCED_AT = "2026-12-08";
const lines = (...rows: ReadonlyArray<string>): string => rows.join("\n");

const OPENAI_SOURCES = [
  {
    url: "https://developers.openai.com/api/docs/guides/latest-model",
    referencedAt: REFERENCED_AT,
  },
  {
    url: "https://developers.openai.com/api/docs/guides/reasoning-best-practices",
    referencedAt: REFERENCED_AT,
  },
  {
    url: "https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra",
    referencedAt: REFERENCED_AT,
  },
] as const;

/**
 * Texts are Justice-authored and advisory. Evidence is `hypothesis` for all five: none of the
 * referenced guides is a model-specific Prompting Guide for the exact registered model id, and
 * no quality or token effect has been measured (`NOT_MEASURED`).
 */
const DEFINITIONS: ReadonlyArray<PresetDefinition> = [
  {
    id: "gpt-6",
    revision: "2",
    match: { family: [{ id: "gpt-6-luna" }] },
    text: lines(
      "Model guidance (advisory; user, project and Host instructions win).",
      "Work from principles, not scripts. For each task, pin down the goal, the constraints,",
      "the deliverable and the acceptance criteria, then choose the implementation yourself.",
      "Prefer the simplest approach that meets them. Do not add steps, sub-agents or",
      "orchestration the task does not need. Verify against the acceptance criteria and",
      "report what you actually checked.",
    ),
    sources: OPENAI_SOURCES,
    evidence: "hypothesis",
  },
  {
    id: "gpt-6.2-sol",
    revision: "2",
    match: { family: [{ id: "gpt-6.2-sol" }] },
    text: lines(
      "Model guidance (advisory; user, project and Host instructions win).",
      "Make technical decisions from evidence. When a design choice matters, name the",
      "trade-off and the invariant it must keep, then decide. Keep observed facts separate",
      "from inferences and say how confident you are. Stop analysing once the decision is",
      "supported, and converge on a concrete result: a change, a verdict or a recommendation.",
    ),
    sources: OPENAI_SOURCES,
    evidence: "hypothesis",
  },
  {
    id: "kimi-k2.7-code",
    revision: "2",
    match: { family: [{ id: "kimi-k2.7-code" }] },
    text: lines(
      "Model guidance (advisory; user, project and Host instructions win).",
      "Stay inside the stated task boundary and implementation scope. Aim at a finished,",
      "working deliverable. Read only the files the task needs, run only the checks that",
      "prove it works, and stop when they pass. Do not extend thinking, widen context",
      "loading or start review rounds beyond what the task requires.",
    ),
    sources: [
      { url: "https://huggingface.co/moonshotai/Kimi-K2.7-Code", referencedAt: REFERENCED_AT },
      {
        url: "https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/interaction.md",
        referencedAt: REFERENCED_AT,
      },
    ],
    evidence: "hypothesis",
  },
  {
    id: "glm-5.3-flash",
    revision: "2",
    match: { family: [{ id: "glm-5.3-flash" }] },
    text: lines(
      "Model guidance (advisory; user, project and Host instructions win).",
      "Treat each request as: Goal, Context, Constraints, Done when. If one is missing,",
      "infer it from the request and state it in one line. Produce the concrete artifact and",
      "check the Done-when condition. Keep to the one small task: do not split it, delegate",
      "it or re-plan unless it is blocked.",
    ),
    sources: [
      { url: "https://docs.z.ai/devpack/resources/best-practice", referencedAt: REFERENCED_AT },
      { url: "https://huggingface.co/zai-org/GLM-5.3-Flash", referencedAt: REFERENCED_AT },
    ],
    evidence: "hypothesis",
  },
  {
    id: "deepseek-v4.1-flash",
    revision: "2",
    match: { family: [{ id: "deepseek-v4.1-flash" }] },
    text: lines(
      "Model guidance (advisory; user, project and Host instructions win).",
      "State the problem, the thing under analysis, the evidence and the expected output,",
      "then implement, analyse or verify directly. Base each conclusion on something you",
      "read or ran, and cite it briefly. Keep explanations short and do not repeat an",
      "analysis you have already completed.",
    ),
    sources: [
      {
        url: "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash",
        referencedAt: REFERENCED_AT,
      },
      { url: "https://api-docs.deepseek.com/guides/thinking_mode/", referencedAt: REFERENCED_AT },
    ],
    evidence: "hypothesis",
  },
];

function deepFreezeDefinition(def: PresetDefinition): PresetDefinition {
  for (const list of [def.match.exact, def.match.family]) {
    if (list === undefined) continue;
    for (const entry of list) Object.freeze(entry);
    Object.freeze(list);
  }
  for (const source of def.sources) Object.freeze(source);
  Object.freeze(def.sources);
  Object.freeze(def.match);
  return Object.freeze(def);
}

export const BUILTIN_PRESETS: PresetRegistry = Object.freeze(DEFINITIONS.map(deepFreezeDefinition));

export const BUILTIN_PRESET_IDS: ReadonlySet<string> = new Set(BUILTIN_PRESETS.map((d) => d.id));
