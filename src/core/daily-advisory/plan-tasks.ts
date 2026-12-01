// src/core/daily-advisory/plan-tasks.ts
//
// Pure per-task view of a Superpowers plan (Task headings, Create:/Modify:/Test: scope lines,
// checkboxes, optional AC ids). Everything extracted is a plan DECLARATION: no completion,
// execution or satisfaction is implied. No host imports, no I/O.
import { AC_HEADING, parseScopeLine, planFenceMarker } from "./classify";
import { normalizeSafeRelativePath } from "../trigger-detector";

export type PlanTaskScope = "DECLARED" | "NONE" | "UNKNOWN";

export type PlanTask = Readonly<{
  number: number;
  title: string;
  scope: PlanTaskScope;
  create: readonly string[];
  modify: readonly string[];
  test: readonly string[];
  declared: readonly string[];
  stepsTotal: number;
  stepsChecked: number;
}>;

export type PlanAc = Readonly<{
  id: string;
  taskIndex: number | null;
  duplicate: boolean;
  linkedTests: readonly string[];
}>;

export type PlanTasks = Readonly<{ tasks: readonly PlanTask[]; acs: readonly PlanAc[] }>;

const TASK_HEADING = /^(#{2,4})\s+Task\s+(\d{1,9})\b(.*)$/u;
const CHECKBOX = /^[-*]\s+\[([ xX])\]/u;
const AC_ITEM_ID = /^AC[- ]?(\d{1,9})\b/u;
const BARE_AC_ITEM_ID = /^AC[- ]?(\d{1,9})\s*[:.)]/u;
const FENCE = /^(`{3,}|~{3,})/u;

/** Display-safe label: restricted character set, collapsed whitespace, bounded length. */
export function safeLabel(value: string, max: number): string {
  const cleaned = value
    .replace(/[^\p{L}\p{N}\s_.,:/()+#-]/gu, "?")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, Math.max(0, max - 3))}...` : cleaned;
}

type MutableTask = {
  number: number;
  title: string;
  malformed: boolean;
  entries: { prefix: "Create:" | "Modify:" | "Test:"; path: string }[];
  stepsTotal: number;
  stepsChecked: number;
};

type RawAc = { id: string; taskIndex: number | null; backtickPaths: string[] };

function unique(values: Iterable<string>): string[] {
  const out: string[] = [];
  for (const value of values) if (!out.includes(value)) out.push(value);
  return out;
}

/** Returns null only for non-string input; a plan without Task headings yields empty lists. */
export function extractPlanTasks(planText: unknown): PlanTasks | null {
  if (typeof planText !== "string") return null;
  const tasks: MutableTask[] = [];
  const rawAcs: RawAc[] = [];
  let current: MutableTask | null = null;
  let currentDepth = 0;
  let fence: string | null = null;
  let inAc = false;
  let acDepth = 0;

  for (const line of planText.split(/\r?\n/u)) {
    const trimmed = line.trim();
    const fenceMatch = FENCE.exec(trimmed);
    const fenceMarker = planFenceMarker(trimmed);
    if (fence !== null) {
      if (
        fenceMatch !== null &&
        (fenceMatch[1] as string)[0] === fence[0] &&
        (fenceMatch[1] as string).length >= fence.length &&
        trimmed.slice((fenceMatch[1] as string).length).trim() === ""
      )
        fence = null;
      continue;
    }
    if (fenceMarker !== null) {
      fence = fenceMarker;
      continue;
    }
    if (/^#{1,6}\s/u.test(trimmed)) {
      const depth = trimmed.indexOf(" ");
      const taskHeading = TASK_HEADING.exec(trimmed);
      if (current !== null && depth <= currentDepth) current = null;
      if (taskHeading !== null) {
        current = {
          number: Number(taskHeading[2]),
          title: safeLabel((taskHeading[3] as string).replace(/^[\s:：.\-–—]+/u, ""), 40),
          malformed: false,
          entries: [],
          stepsTotal: 0,
          stepsChecked: 0,
        };
        currentDepth = depth;
        tasks.push(current);
      }
      if (taskHeading !== null) {
        // A Task heading never opens an AC section and always ends a preceding one.
        inAc = false;
      } else if (AC_HEADING.test(trimmed)) {
        inAc = true;
        acDepth = depth;
      } else if (!(inAc && depth > acDepth)) {
        inAc = false;
      }
      continue;
    }
    const scope = parseScopeLine(line);
    if (scope !== null) {
      if (current !== null) {
        if (scope === "MALFORMED") current.malformed = true;
        else current.entries.push(scope);
      }
      continue;
    }
    if (inAc) {
      const bullet = /^[-*]\s+/u.exec(trimmed);
      const isBullet = bullet !== null;
      let item = bullet === null ? trimmed : trimmed.slice(bullet[0].length);
      const checkbox = /^\[[ xX]\]\s+/u.exec(item);
      if (bullet !== null && checkbox !== null) item = item.slice(checkbox[0].length);
      const ac = (isBullet ? AC_ITEM_ID : BARE_AC_ITEM_ID).exec(item);
      if (ac !== null) {
        const backtickPaths = [...trimmed.matchAll(/`([^`]+)`/gu)].map((m) => m[1] as string);
        rawAcs.push({
          id: `AC-${Number(ac[1])}`,
          taskIndex: current === null ? null : tasks.length - 1,
          backtickPaths,
        });
      }
      continue;
    }
    const checkbox = CHECKBOX.exec(trimmed);
    if (checkbox !== null && current !== null) {
      current.stepsTotal += 1;
      if (checkbox[1] !== " ") current.stepsChecked += 1;
    }
  }

  const finished: PlanTask[] = tasks.map((task) => {
    const pick = (prefix: string): readonly string[] =>
      task.malformed ? [] : unique(task.entries.filter((e) => e.prefix === prefix).map((e) => e.path));
    const create = pick("Create:");
    const modify = pick("Modify:");
    const test = pick("Test:");
    let scope: PlanTaskScope;
    if (task.malformed) scope = "UNKNOWN";
    else if (task.entries.length === 0) scope = "NONE";
    else scope = "DECLARED";
    return Object.freeze({
      number: task.number,
      title: task.title,
      scope,
      create,
      modify,
      test,
      declared: unique([...create, ...modify, ...test]),
      stepsTotal: task.stepsTotal,
      stepsChecked: task.stepsChecked,
    });
  });

  const idCounts = new Map<string, number>();
  for (const ac of rawAcs) idCounts.set(ac.id, (idCounts.get(ac.id) ?? 0) + 1);
  const acs: PlanAc[] = rawAcs.map((ac) => {
    const owner = ac.taskIndex === null ? undefined : finished[ac.taskIndex];
    const linkedTests =
      owner === undefined
        ? []
        : unique(
            ac.backtickPaths.flatMap((raw) => {
              const safe = normalizeSafeRelativePath(raw);
              return safe !== null && owner.test.includes(safe) ? [safe] : [];
            }),
          );
    return Object.freeze({
      id: ac.id,
      taskIndex: ac.taskIndex,
      duplicate: (idCounts.get(ac.id) ?? 0) > 1,
      linkedTests,
    });
  });

  return Object.freeze({ tasks: Object.freeze(finished), acs: Object.freeze(acs) });
}
