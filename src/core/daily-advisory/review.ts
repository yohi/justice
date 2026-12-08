// src/core/daily-advisory/review.ts
//
// Pure parsing of Superpowers Reviewer reports (GAP-05): subagent call classification, delivery
// envelope parsing and Spec Compliance verdict extraction. The verdict is a REPORT by the
// reviewer, never a verified fact. Limited structural analysis of the known template only; no
// Markdown parser, no host imports, no I/O. Reviewer body / prompt text is never retained.
import { advancePlanFence } from "./classify";

export const REVIEW_PROMPT_MAX = 262_144;
export const REVIEW_TEXT_MAX = 65_536;
export const REVIEW_PLAN_NAME_MAX = 128;

export type DeclaredTask = number | "UNKNOWN" | null;

export type SubagentCall = Readonly<{
  followUpChildId: string | null;
  specReview: boolean;
  declaredTask: DeclaredTask;
  declaredPlan: string | null;
}>;

const SPEC_PART_HEADING = "## Part 1: Spec Compliance";
const DESCRIPTION_TASK = /^Review Task (\d{1,4}) \(spec \+ quality\)$/u;
const BRIEF_PATH = new RegExp(
  `\\.superpowers/sdd/([A-Za-z0-9._-]{1,${REVIEW_PLAN_NAME_MAX}})/task-(\\d{1,4})-brief\\.md`,
  "u",
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function classifySubagentCall(input: unknown): SubagentCall {
  const none: SubagentCall = {
    followUpChildId: null,
    specReview: false,
    declaredTask: null,
    declaredPlan: null,
  };
  if (!isRecord(input)) return none;
  const followUpChildId =
    typeof input.sessionID === "string" && input.sessionID !== "" ? input.sessionID : null;
  const prompt = input.prompt;
  if (
    followUpChildId !== null ||
    typeof prompt !== "string" ||
    prompt.length > REVIEW_PROMPT_MAX ||
    !prompt.split(/\r?\n/u).some((line) => line.trim() === SPEC_PART_HEADING)
  ) {
    return { ...none, followUpChildId };
  }
  const descMatch =
    typeof input.description === "string" ? DESCRIPTION_TASK.exec(input.description.trim()) : null;
  const briefMatch = BRIEF_PATH.exec(prompt);
  const descTask = descMatch ? Number(descMatch[1]) : null;
  const briefTask = briefMatch ? Number(briefMatch[2]) : null;
  const declaredTask: DeclaredTask =
    descTask !== null && briefTask !== null && descTask !== briefTask
      ? "UNKNOWN"
      : (descTask ?? briefTask);
  return {
    followUpChildId: null,
    specReview: true,
    declaredTask,
    declaredPlan: briefMatch ? (briefMatch[1] as string) : null,
  };
}

export type SpecVerdict =
  | "ISSUES_REPORTED"
  | "COMPLIANT_REPORTED"
  | "CANNOT_VERIFY_REPORTED"
  | "AMBIGUOUS"
  | "NO_SECTION"
  | "NO_VERDICT";

const SPEC_SECTION_HEADING = "### Spec Compliance";
const COMPLIANT_MARK = "✅ Spec compliant";
const ISSUES_MARK = "❌ Issues found";
const CANNOT_VERIFY_MARKS = ["⚠️ Cannot verify from diff", "⚠ Cannot verify from diff"];

export function extractSpecVerdict(body: string): Readonly<{
  verdict: SpecVerdict;
  cannotVerify: boolean;
}> {
  // Fence-external lines only; fence lines and fenced content never count (template quotes).
  const lines: string[] = [];
  let fence: string | null = null;
  for (const raw of body.split(/\r?\n/u)) {
    const trimmed = raw.trim();
    const step = advancePlanFence(fence, trimmed);
    fence = step.fence;
    if (!step.isFenceLine) lines.push(raw);
  }

  const headings = lines.filter((line) => line.trim() === SPEC_SECTION_HEADING).length;
  if (headings === 0) return { verdict: "NO_SECTION", cannotVerify: false };
  if (headings > 1) return { verdict: "AMBIGUOUS", cannotVerify: false };

  let inSection = false;
  let compliant = false;
  let issues = false;
  let cannotVerify = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!inSection) {
      inSection = trimmed === SPEC_SECTION_HEADING;
      continue;
    }
    if (trimmed.startsWith("## ") || trimmed.startsWith("### ")) break;
    const stripped = raw.trimStart();
    if (!stripped.startsWith("- ") && !stripped.startsWith("* ")) continue;
    const content = stripped.slice(2).trim();
    const isCompliant = content.startsWith(COMPLIANT_MARK);
    const isIssues = content.startsWith(ISSUES_MARK);
    const isCannotVerify = CANNOT_VERIFY_MARKS.some((mark) => content.startsWith(mark));
    if (
      (isCompliant || isIssues || isCannotVerify) &&
      content.includes(COMPLIANT_MARK) &&
      content.includes(ISSUES_MARK)
    ) {
      return { verdict: "AMBIGUOUS", cannotVerify: false };
    }
    if (isCompliant) compliant = true;
    if (isIssues) issues = true;
    if (isCannotVerify) cannotVerify = true;
  }

  if (issues && compliant) return { verdict: "AMBIGUOUS", cannotVerify };
  if (issues) return { verdict: "ISSUES_REPORTED", cannotVerify };
  if (compliant) return { verdict: "COMPLIANT_REPORTED", cannotVerify };
  if (cannotVerify) return { verdict: "CANNOT_VERIFY_REPORTED", cannotVerify };
  return { verdict: "NO_VERDICT", cannotVerify: false };
}

export type DeliveryOutcome =
  | Readonly<{ kind: "VERDICT"; verdict: SpecVerdict; cannotVerify: boolean }>
  | Readonly<{ kind: "FAILED_OR_INCOMPLETE" | "UNPARSEABLE" | "OBSERVATION_LIMIT" | "NO_TEXT" }>;

const WRAPPER_OPEN = /^<subagent sessionID="([^"]*)" state="([^"]*)" description=".*">$/u;
const WRAPPER_CLOSE = "</subagent>";
const BACKGROUND_WORK = "\n\nBackground work still running:\n";
const NO_TEXT_BODY = "Subagent completed without a text response.";

export function parseSubagentDelivery(
  item: unknown,
): Readonly<{ childId: string; outcome: DeliveryOutcome }> | null {
  // 1. structure
  if (!isRecord(item) || item.type !== "synthetic" || !isRecord(item.payload)) return null;
  const payload = item.payload;
  const metadata = payload.metadata;
  if (!isRecord(metadata) || metadata.source !== "subagent") return null;
  const childId = metadata.childID;
  if (typeof childId !== "string" || childId === "") return null;
  const done = (outcome: DeliveryOutcome): { childId: string; outcome: DeliveryOutcome } => ({
    childId,
    outcome,
  });

  // 2. host state
  if (metadata.state !== "completed") return done({ kind: "FAILED_OR_INCOMPLETE" });
  // 3. text
  const text = payload.text;
  if (typeof text !== "string") return done({ kind: "UNPARSEABLE" });
  if (text.length > REVIEW_TEXT_MAX) return done({ kind: "OBSERVATION_LIMIT" });
  // 4. wrapper
  const lines = text.split(/\r?\n/u);
  const open = WRAPPER_OPEN.exec(lines[0] ?? "");
  if (open === null || lines.length < 2 || lines[lines.length - 1] !== WRAPPER_CLOSE) {
    return done({ kind: "UNPARSEABLE" });
  }
  // 5. child id agreement
  if (open[1] !== childId) return done({ kind: "UNPARSEABLE" });
  // 6. wrapper state
  if (open[2] === "running") return done({ kind: "FAILED_OR_INCOMPLETE" });
  if (open[2] !== "completed") return done({ kind: "UNPARSEABLE" });
  const body = lines.slice(1, -1).join("\n");
  // 7. defensive background work marker
  if (body.includes(BACKGROUND_WORK)) return done({ kind: "FAILED_OR_INCOMPLETE" });
  // 8. no text
  if (body === NO_TEXT_BODY) return done({ kind: "NO_TEXT" });
  // 9. verdict
  const { verdict, cannotVerify } = extractSpecVerdict(body);
  return done({ kind: "VERDICT", verdict, cannotVerify });
}
