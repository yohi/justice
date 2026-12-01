# GAP-04 Task 別診断 / GAP-03 AC 宣言診断 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Superpowers 標準 Plan から Task 単位の宣言情報と ChangeSet の文字列一致を Daily Advisory report に出し（GAP-04）、AC-ID がある場合だけ AC の宣言上の関連付けを出す（GAP-03）。

**Architecture:** 新規 Pure 関数 `extractPlanTasks` が Plan 本文から Task 構造を取り、`buildGapAnalysis` が `GapEntry.details` に固定語彙の行を足す。Runtime は既存の `readScope` → `PlanSelection` → `buildAdvisoryReport` の経路に `tasks` を 1 本通すだけで、新規の観測・保持・永続化はない。

**Tech Stack:** TypeScript, Vitest, Bun（Dev Container CLI で devcontainer 内から実行）。

**Spec:** `docs/superpowers/specs/2026-12-01-gap04-task-diagnostics-design.md`

## Global Constraints

- `src/core/**` は `@opencode-ai/*` を import しない（Pure core）。公開状態は `readonly` / `ReadonlyArray`。
- 既存の `extractPlanStructure` / `extractPlanScope` の戻り値、GAP-01 / GAP-02、Plan 特定ゲートを変更しない。
- GAP は 5 件固定。`GapClassification` と `reasonCode` の既存文字列契約を維持し、新規 Enum を作らない。追加するのは `GapEntry.details?` のみ。report の `schemaVersion` は `justice-daily-advisory-report-v3` のまま。
- GAP-04 は `classification=NOT_EVALUATED` / `reasonCode=TASK_BOUNDARY_UNKNOWN` のまま。`AC_EVIDENCE_OBSERVED` は発行しない。
- テスト対象パス・command・引数の新規保持はしない。S4 の未追跡 4 ファイル（`src/core/s4-authority-model.ts`、`src/runtime/s4-authority-boundary.ts`、対応する 2 テスト）には触れず、commit にも含めない。
- 検証コマンドはリポジトリルートから `devcontainer exec --workspace-folder . <command>` で実行する（例: `devcontainer exec --workspace-folder . bun run test`）。`.devcontainer/devcontainer.json` の `remoteUser` は `root`。git 操作はホストで行う（このプランでは commit しない。commit は実装後に Owner 承認範囲で別途行う）。

## Review Focus

1. Task 見出しに `Acceptance` / `受入` を含む Plan（既存 Plan にある）で、Step のチェックボックスが AC 扱いされない。→ Task 1 の test。
2. コードフェンス内に `### Task` や `- Create:` の例示がある Plan。→ Task 1 の test。
3. 同じ Task 内で同一パスを `Create:` と `Test:` の両方に書いた場合に二重計上しない。→ Task 1 の test。
4. 制御文字・長大・バッククォートを含む Task タイトル。→ Task 1 の test（`safeLabel`）。
5. 帰属 `UNKNOWN` のときは `changed=UNKNOWN`、帰属済みで `touched` が空なら `changed=0/N` / `testFileChanged=NO`。→ Task 2 の test。

---

### Task 1: `extractPlanTasks` と `parseScopeLine`

**Files:**
- Modify: `src/core/daily-advisory/classify.ts`
- Create: `src/core/daily-advisory/plan-tasks.ts`
- Test: `tests/core/daily-advisory/plan-tasks.test.ts`

**Interfaces:**
- Produces（`classify.ts`）: `export type ScopeEntry = Readonly<{ prefix: "Create:" | "Modify:" | "Test:"; path: string }>;` と `export function parseScopeLine(line: string): ScopeEntry | "MALFORMED" | null`（scope 行でなければ `null`、不正な scope 行は `"MALFORMED"`）。`parseScopeEntries` は内部でこれを使い、挙動を変えない。
- Produces（`plan-tasks.ts`）:

```ts
export type PlanTaskScope = "DECLARED" | "NONE" | "UNKNOWN";
export type PlanTask = Readonly<{
  number: number;            // 見出しの "Task <数字>"
  title: string;             // safeLabel(…, 40)
  scope: PlanTaskScope;      // UNKNOWN のとき create/modify/test/declared は空
  create: readonly string[]; modify: readonly string[]; test: readonly string[];
  declared: readonly string[];   // 上 3 つの和集合（重複除外、初出順）
  stepsTotal: number; stepsChecked: number;   // DECLARED のチェックボックス数
}>;
export type PlanAc = Readonly<{
  id: string;                    // "AC-<数字>"（Number() で正規化。AC-01 と AC-1 は同一 ID）
  taskIndex: number | null;      // tasks 配列の添字。所属不明は null
  duplicate: boolean;            // 同じ id が 2 回以上現れる
  linkedTests: readonly string[];// AC 行のバッククォート内パスのうち所属 Task の Test: と一致したもの
}>;
export type PlanTasks = Readonly<{ tasks: readonly PlanTask[]; acs: readonly PlanAc[] }>;
export function extractPlanTasks(planText: unknown): PlanTasks | null; // 文字列以外のみ null
export function safeLabel(value: string, max: number): string;
```

- [ ] **Step 1: Write the failing tests** — `plan-tasks.test.ts` に次の名前で書く。Plan 本文は配列 `join("\n")` の小さな fixture。
  - `parses a standard plan into per-task scope, deduped paths and DECLARED steps`: `### Task 1: A`（`- Create: \`src/a.ts\``、`- Test: tests/a.test.ts`、`- [x] **Step 1**`、`- [ ] **Step 2**`）と `### Task 2: B` → `tasks[0]` が `number=1, scope="DECLARED", create=["src/a.ts"], test=["tests/a.test.ts"], stepsTotal=2, stepsChecked=1`、`tasks.length===2`。
  - `counts a path declared under two prefixes in one task once in declared`: `Create:` と `Test:` に同じ `src/x.ts` → `declared=["src/x.ts"]`、`create` と `test` には両方残る。
  - `marks only the malformed task UNKNOWN and keeps other tasks`: Task 1 に `- Create:`（パス無し）、Task 2 に正常行 → `tasks[0].scope==="UNKNOWN"` かつ `declared=[]`、`tasks[1].scope==="DECLARED"`。
  - `scope NONE when a task has no scope lines`。
  - `ignores headings, scope lines, checkboxes and ACs inside code fences`（` ``` ` と `~~~` の両方）。
  - `ends a task section at a same-or-shallower heading`: `## Self-Review` 以降の `- [ ]` は Task に数えない。
  - `does not treat a Task heading containing Acceptance/受入 as an AC section`: `### Task 3: Acceptance verification` 配下の `- [ ] **Step 1**` は `stepsTotal` に入り、`acs` は空。
  - `extracts AC ids with owning task from an acceptance section nested in a task`、`taskIndex=null for an acceptance section outside any task`。
  - `flags every instance of a repeated AC id as duplicate (AC-01 and AC-1 collide)`。
  - `links an AC to a test only when the AC line names a declared Test path of its task`（別 Task の Test パスや未宣言パスは `linkedTests` に入らない。行外の継続行のパスは無視）。
  - `returns an empty task list for a plan without task headings`、`returns null for non-string input`。
  - `safeLabel strips control characters, backticks and quotes, collapses whitespace and truncates with "..."`（`safeLabel("a\u0000`b`\n  c", 40)` が制御文字・バッククォートを含まない。60 文字入力 → 長さ 40 以下で末尾 `...`）。
- [ ] **Step 2: Run to verify failure**: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/plan-tasks.test.ts` → FAIL（モジュールなし）。
- [ ] **Step 3: Implement** `parseScopeLine`（`parseScopeEntries` の 1 行分の処理をそのまま切り出し、`parseScopeEntries` から呼ぶ）と `plan-tasks.ts`。1 パスで行を走査し、フェンス状態・見出し深さ・AC 区間（`classify.ts` の AC 見出し規則と同じ判定。ただし Task 見出しは AC 区間を開始しない）を管理する。Task 見出しは `^#{2,4}\s+Task\s+(\d+)\b`。AC 項目は AC 区間内で、リスト項目なら `^[-*]\s+(?:\[[ xX]\]\s+)?AC[- ]?\d+\b`、リスト外なら `^AC[- ]?\d+\s*[:.)]` に一致するもの（チェックボックスはリスト記号の後にのみ許可）。`safeLabel` は `\p{L}\p{N}` と空白・`_.,:/()+#-` 以外を `?` に置換し、空白を畳んで trim し、`max` 超過時は `max-3` 文字 + `...`。
- [ ] **Step 4: Run** 同コマンドで PASS。続けて `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory` が全て PASS（`classify` の既存テストが無変更で通ることで `parseScopeLine` の挙動同一性を確認）。

---

### Task 2: `buildGapAnalysis` の GAP-04 / GAP-03 details

**Files:**
- Modify: `src/core/daily-advisory/gap.ts`
- Test: `tests/core/daily-advisory/gap.test.ts`

**Interfaces:**
- Consumes: Task 1 の `PlanTasks` / `PlanTask` / `PlanAc` / `safeLabel`。
- Produces: `GapEntry` に `details?: readonly string[]`。`GapInput` に `tasks?: PlanTasks | null`（省略は `null` と同じ）。定数 `export const GAP_TASK_LIMIT = 8; export const GAP_AC_LIMIT = 8; export const GAP_DETAIL_LINE_MAX = 200;`。

- [ ] **Step 1: Write the failing tests**（`describe("GAP-04 task details")` / `describe("GAP-03 AC declarations")`。`input({ tasks: extractPlanTasks(PLAN) })` で組み立てる）。
  - GAP-04: `emits one detail line per task with declared/shared/changed/steps(DECLARED)`（例: `Task 1 "A": declared=2 (shared=0) changed=1/2 steps(DECLARED)=1/2`）。`classification==="NOT_EVALUATED"` かつ `reasonCode==="TASK_BOUNDARY_UNKNOWN"`。
  - `excludes shared paths from changed and counts them in shared`（2 Task が同じパスを宣言）。
  - `prints changed=UNKNOWN when attribution is UNKNOWN`。帰属済みで `touched` が空なら `changed=0/N`。
  - `caps at 8 tasks and appends "(+N more tasks)"`（10 Task → details は 8 行 + 1 行）。
  - `never uses completion or not-started wording`: details と advisory に `/complete|done|finished|not started|unstarted/i` が（否定の注意書き以外では）現れない。advisory は `/not observed|declared/i` を含む。
  - `leaves GAP-04 byte-identical when tasks is null, empty, or planStatus is not SINGLE`（`details` キー自体が無い）。
  - GAP-03: `leaves GAP-03 identical for a plan without AC ids`（`tasks` 有無で `toEqual`）。
  - `reports AC_TEST_LINK_UNKNOWN with candidates when no AC line names a test`、`reports AC_ID_AMBIGUOUS for duplicate ids or unknown owner (takes precedence)`、`keeps AC_TEST_LINK_NOT_ESTABLISHED when every AC has a declared link`。
  - `shows declared link with testFileChanged=YES/NO/UNKNOWN`（UNKNOWN は帰属 UNKNOWN 時。帰属済みで `touched` が空なら `NO`）。
  - `never emits AC_EVIDENCE_OBSERVED, and keeps the base classification when a test command was not observed (EVIDENCE_MISSING stays)`。
  - `bounds details: at most 8 ACs plus "(+N more ACs)", each line at most 200 chars, ambiguous ACs listed first`。
- [ ] **Step 2: Run to verify failure**: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/gap.test.ts` → 追加分が FAIL。
- [ ] **Step 3: Implement** `taskDetails(input)` と `acDetails(input)` を `gap.ts` に追加し、GAP-04 エントリと `acEntry` の結果に `details`（空なら付けない）を足す。`changed` は shared を除いた宣言パスのうち `touched` に含まれるもの / shared を除いた宣言数。AC の行順は ambiguous → link=NONE → link=DECLARED。各行は `GAP_DETAIL_LINE_MAX` で切る。`tasks` が有効なのは `planStatus==="SINGLE"` のときだけ。GAP-04 の advisory は details があるときだけ「チェックボックスは宣言であり観測ではない。変更は Task に帰属させない」を追記する。GAP-03 の reasonCode 置換は、基底の結果が `NOT_EVALUATED` かつ `AC_TEST_LINK_NOT_ESTABLISHED` の場合のみ（`AC_ID_AMBIGUOUS` > `AC_TEST_LINK_UNKNOWN` > 変更なし）。
- [ ] **Step 4: Run** `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory` が全て PASS。

---

### Task 3: Runtime 配線と report 表示

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`
- Modify: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`
- 必要に応じて追加: `tests/runtime/daily-advisory-commands.test.ts`
- 対象箇所: `daily-advisory-commands.ts` の `readScope` / `PlanSelection` / `buildAdvisoryReport` 呼び出し。
- 対象箇所: `daily-advisory-report.ts` の `planOptions.planTasks` / `gapDetailLines`。

**Interfaces:**
- Consumes: Task 1 の `extractPlanTasks`、Task 2 の `GapInput.tasks`。
- Produces: `buildAdvisoryReport` の `planOptions` に `planTasks?: PlanTasks | null`。`PlanSelection` の `SELECTED` に `tasks: PlanTasks | null`。report 文字列の GAP 項目に `  detail: <行>` が 1 行ずつ追加される（`paths:` 行の後、`reason:` 行の前）。

- [ ] **Step 1: Write the failing tests**（既存の report テストのヘルパー・Mock を再利用。新規 Harness は作らない）。
  - `renders task detail lines under GAP-04 for a selected standard plan`（`planStructure` と `planTasks` の両方を渡し、`[GAP-04] NOT_EVALUATED` の直下に `  detail: Task 1 "…"` が出る。`  reason: TASK_BOUNDARY_UNKNOWN` が残る）。
  - `shows no task detail when the plan gate does not hold` — scope 行が認識できない Plan（`planStructure: null`、`planPath` 無し）では `detail:` 行が出ない（A2r。Runtime ゲート維持）。
  - `keeps the four guarantee-boundary values and the five GAP entries` — 4 値は `UNKNOWN` / `NOT_PROVEN` / `NOT_ESTABLISHED` / `OBSERVED`、`report.gap.length===5`、`schemaVersion` は v3。
  - commands 側: `readScope` が `tasks` を返し、`SELECTED` の Plan で report に details が出る既存テストの形に 1 本。既存の `readPlanFile` Mock が `null` / 例外を返す場合は `tasks: null`（fail-open）。
- [ ] **Step 2: Run to verify failure**: `devcontainer exec --workspace-folder . bunx vitest run tests/runtime/daily-advisory-report.test.ts` → 追加分が FAIL。
- [ ] **Step 3: Implement**: `readScope` の戻り値と `PlanSelection.SELECTED` に `tasks` を追加（読み取り失敗は `null`）。`buildAdvisoryReport` は `planOptions.planTasks` を `buildGapAnalysis` の `tasks` に渡す。`gapDetailLines` は `entry.details` を 1 行ずつ `  detail: …` で出す。
- [ ] **Step 4: Run** 全検証: `devcontainer exec --workspace-folder . bun run test`、`devcontainer exec --workspace-folder . bun run typecheck`、`devcontainer exec --workspace-folder . bun run lint`、`devcontainer exec --workspace-folder . bun run build` がすべて 0 エラー。ベースラインは master で 220 ファイル / 3923 テスト PASS。
