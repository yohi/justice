# GAP-05 Reviewer Report Observation 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily ON の親 Session が dispatch した Superpowers Task Reviewer の Spec Compliance 判定を、公開 `session.inbox.enqueued` イベントから観測し、不適合報告だけを GAP-05 の `OBSERVED_GAP / REVIEWER_REPORTED_GAP` として表示する。

**Architecture:** Pure Core に配送・prompt の解析（`review.ts`）と GAP-05 生成（`gap.ts`）を置く。Runtime の Epoch 状態（`daily-advisory-session.ts`）に観測 Lifecycle、subagent 呼出し表、子結合表、pending、配送採用ロジックを持たせ、`daily-advisory-commands.ts` が公開 `event.subscribe` の購読成否で Lifecycle を遷移させて配送を渡す。Report は snapshot の `reviews` を `buildGapAnalysis` に渡すだけ。RPC/TUI は無変更。

**Tech Stack:** TypeScript、Vitest、Bun（devcontainer 内で実行）

**Spec:** `docs/superpowers/specs/2026-12-08-gap05-reviewer-report-observation-design.md`（§6 判定規則、§8.1 Lifecycle、§10 ケース表 R01〜R43 が正本）

## Global Constraints

- `src/core/**` は `@opencode-ai/*` / `@opencode/*` を import しない。I/O なし。新規 Markdown Parser・外部依存を追加しない（fence 判定は既存 `advancePlanFence` を再利用）。
- Report `schemaVersion` は `justice-daily-advisory-report-v3` のまま。`GapEntry` 型・`GapClassification`・`evidenceStatus` の語彙は変更しない。
- 保証境界 `formalVerdict=UNKNOWN / ownerAuthorityStatus=NOT_PROVEN / coverageCompleteness=NOT_ESTABLISHED / trustLevel=OBSERVED / taskBoundary=UNKNOWN` は不変。
- Review 観測が無い場合（Lifecycle `DISABLED` を含む）、Report の text/JSON は現行と完全一致。既存テストの検証内容・期待値・既存機能の挙動は変更しない。ただし `EpochSnapshot.reviews` の必須化に伴う既存 fixture への `EMPTY_REVIEW_EVIDENCE` の機械的な補完は許可する（Task 3 で実施）。
- 判定: ISSUES 採用あり → `OBSERVED_GAP` / `OBSERVED` / `REVIEWER_REPORTED_GAP`。COMPLIANT / CANNOT_VERIFY 採用のみ → `NOT_EVALUATED` / `INSUFFICIENT` / `REVIEWER_REPORTED_NO_GAP`。不採用カウンタまたは不完全原因のみ → `NOT_EVALUATED` / `INSUFFICIENT` / `REVIEW_RESULT_UNAVAILABLE`。何も無い → 現行 `NOT_EVALUATED` / `NOT_AVAILABLE` / `DETERMINISTIC_EVIDENCE_INSUFFICIENT`。
- ✅ を `OBSERVED_CONSISTENT` / PASS にしない。Code Quality 節（`**Task quality:**` 等）は読まない。
- Reviewer 本文、prompt・description の全文を保持・永続化・ログ出力しない。
- 上限: prompt 262,144 文字、text 65,536 文字、呼出し表 64、子結合表 64、採用 32、pending 8、既読 inboxID 256、declaredPlan 128 文字、GAP-05 details 合計 11 行。
- 追加 LLM Request、独自 Reviewer、強制 Gate、再実行、自動再購読、Session への書込み（prompt/synthetic）を行わない。
- すべての hook/購読処理は fail-open（例外を外に出さない）。GAP-05 の観測停止は他機能に影響しない。
- テスト実行（devcontainer 内）: `bun run vitest run <path>`。
- git 操作は Host 側で、Owner の明示指示がある場合のみ。

## Review Focus

- 実 Host の inbox `data` に想定外のフィールド型（`metadata` が配列、`text` が非文字列）が来る → 例外なく無視または UNPARSEABLE。Task 1・Task 3 のテストで固定。
- Reviewer 本文の行末が CRLF → 判定行・見出し・wrapper が認識される。Task 1 に `accepts CRLF line endings` を追加。
- Reviewer が判定行を太字・引用にする（`- **✅ Spec compliant**`、`> - ✅ Spec compliant`）→ テンプレート外なので NO_VERDICT。Task 1 に `treats decorated or quoted verdict lines as NO_VERDICT` を追加。
- 購読イテレータが即座に終了・例外 → 他機能に影響せず、dispose が二重でも安全。Task 4 の R37/R39 テストで固定。
- OFF→ON を素早く繰り返し、旧 Epoch の配送が新 Epoch 開始後に届く → 採用されない。Task 3 の R17 テストで、ON→呼出し→OFF→ON→配送の順を固定する。

## 設計ケースとテストの対応

| ケース | Task |
|---|---|
| R02〜R11、R21、R22、R24、R25、R42 | Task 1 |
| R01〜R04、R27、AC-G5-07（行数上限）、不完全原因の表示 | Task 2 |
| R01、R12、R14〜R20、R23、R28〜R34、R40、R43、DISABLED / STOPPED の Session 側振る舞い | Task 3 |
| R13（Host 構造上 inbox を通らないことを commands 経由で確認）、R26、R35〜R39、R41、Report 配線 | Task 4 |

---

### Task 1: Pure Reviewer 報告解析（`review.ts`）

**Files:**
- Create: `src/core/daily-advisory/review.ts`
- Test: `tests/core/daily-advisory/review.test.ts`

**Interfaces:**
- Consumes: 既存 `advancePlanFence(fence: string | null, line: string): Readonly<{ fence: string | null; isFenceLine: boolean }>`（`src/core/daily-advisory/classify.ts`）。
- Produces:
  - `export const REVIEW_PROMPT_MAX = 262_144; export const REVIEW_TEXT_MAX = 65_536; export const REVIEW_PLAN_NAME_MAX = 128;`
  - `export type DeclaredTask = number | "UNKNOWN" | null;`
  - `export type SubagentCall = Readonly<{ followUpChildId: string | null; specReview: boolean; declaredTask: DeclaredTask; declaredPlan: string | null }>;` — `followUpChildId` は `input.sessionID` が非空文字列ならその値。
  - `export function classifySubagentCall(input: unknown): SubagentCall` — `input` は hook の `input` フィールド。
  - `export type SpecVerdict = "ISSUES_REPORTED" | "COMPLIANT_REPORTED" | "CANNOT_VERIFY_REPORTED" | "AMBIGUOUS" | "NO_SECTION" | "NO_VERDICT";`
  - `export function extractSpecVerdict(body: string): Readonly<{ verdict: SpecVerdict; cannotVerify: boolean }>`
  - `export type DeliveryOutcome = Readonly<{ kind: "VERDICT"; verdict: SpecVerdict; cannotVerify: boolean }> | Readonly<{ kind: "FAILED_OR_INCOMPLETE" | "UNPARSEABLE" | "OBSERVATION_LIMIT" | "NO_TEXT" }>;`
  - `export function parseSubagentDelivery(item: unknown): Readonly<{ childId: string; outcome: DeliveryOutcome }> | null` — 設計 §6.3 の優先順位 1〜9。構造不一致は `null`。

- [ ] **Step 1: 失敗するテストを書く**

`tests/core/daily-advisory/review.test.ts`:

```ts
const call = (description: string, prompt: string, extra: Record<string, unknown> = {}) =>
  ({ agent: "general", description, prompt, ...extra });
const PART1 = "## What Was Requested\nRead the task brief: .superpowers/sdd/my-plan/task-3-brief.md\n## Part 1: Spec Compliance\n";
const wrap = (child: string, body: string, state = "completed") =>
  `<subagent sessionID="${child}" state="${state}" description="Review Task 3 (spec + quality)">\n${body}\n</subagent>`;
const item = (text: unknown, meta: Record<string, unknown> = {}) =>
  ({ type: "synthetic", payload: { text, metadata: { source: "subagent", childID: "ses_c", agent: "General", state: "completed", ...meta } } });
const kind = (i: unknown) => parseSubagentDelivery(i)?.outcome.kind;

it("classifySubagentCall recognises a spec reviewer dispatch with declared task and plan", () => {
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1)))
    .toEqual({ followUpChildId: null, specReview: true, declaredTask: 3, declaredPlan: "my-plan" });
});
it("classifySubagentCall never treats follow-ups or non-review prompts as reviews (R25)", () => {
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1, { sessionID: "ses_x" })))
    .toMatchObject({ followUpChildId: "ses_x", specReview: false });
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1, { sessionID: "" })).followUpChildId).toBeNull();
  expect(classifySubagentCall(call("Implement Task 3", "Read the task brief")).specReview).toBe(false);
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1 + "x".repeat(REVIEW_PROMPT_MAX))).specReview).toBe(false);
  expect(classifySubagentCall(null)).toEqual({ followUpChildId: null, specReview: false, declaredTask: null, declaredPlan: null });
});
it("classifySubagentCall marks conflicting task numbers UNKNOWN (R24)", () => {
  expect(classifySubagentCall(call("Review Task 4 (spec + quality)", PART1)).declaredTask).toBe("UNKNOWN");
});
it("extractSpecVerdict reads only the Spec Compliance section (R02, R03, R08)", () => {
  expect(extractSpecVerdict("### Spec Compliance\n\n- ❌ Issues found: missing x (a.ts:3)\n\n### Strengths\nok"))
    .toEqual({ verdict: "ISSUES_REPORTED", cannotVerify: false });
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ⚠️ Cannot verify from diff: y"))
    .toEqual({ verdict: "COMPLIANT_REPORTED", cannotVerify: true });
  expect(extractSpecVerdict("### Spec Compliance\n- ⚠️ Cannot verify from diff: y").verdict).toBe("CANNOT_VERIFY_REPORTED");
  expect(extractSpecVerdict("### Spec Compliance\nlooks fine\n### Issues\n- ❌ Issues found: q").verdict).toBe("NO_VERDICT");
});
it("extractSpecVerdict degrades ambiguous or missing sections (R04-R07)", () => {
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ❌ Issues found: z").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant | ❌ Issues found: [what]").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n### Spec Compliance\n- ✅ Spec compliant").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("- ❌ Issues found: z").verdict).toBe("NO_SECTION");
});
it("extractSpecVerdict ignores template quotes inside fences (R42)", () => {
  const body = "```markdown\n### Spec Compliance\n- ❌ Issues found: [what]\n```\n### Spec Compliance\n- ✅ Spec compliant";
  expect(extractSpecVerdict(body).verdict).toBe("COMPLIANT_REPORTED");
  expect(extractSpecVerdict("```\n### Spec Compliance\n- ❌ Issues found: z\n```").verdict).toBe("NO_SECTION");
});
it("extractSpecVerdict accepts CRLF line endings", () => {
  expect(extractSpecVerdict("### Spec Compliance\r\n- ❌ Issues found: z\r\n").verdict).toBe("ISSUES_REPORTED");
});
it("extractSpecVerdict treats decorated or quoted verdict lines as NO_VERDICT", () => {
  expect(extractSpecVerdict("### Spec Compliance\n- **✅ Spec compliant**").verdict).toBe("NO_VERDICT");
  expect(extractSpecVerdict("### Spec Compliance\n> - ❌ Issues found: z").verdict).toBe("NO_VERDICT");
});
it("parseSubagentDelivery returns the verdict of a completed delivery", () => {
  expect(parseSubagentDelivery(item(wrap("ses_c", "### Spec Compliance\n- ❌ Issues found: z"))))
    .toEqual({ childId: "ses_c", outcome: { kind: "VERDICT", verdict: "ISSUES_REPORTED", cannotVerify: false } });
  expect(kind(item(wrap("ses_c", "### Spec Compliance\n- ✅ Spec compliant").replace(/\n/g, "\r\n")))).toBe("VERDICT");
});
it("parseSubagentDelivery applies the documented precedence (R09-R11, R21, R22)", () => {
  expect(kind(item("x".repeat(REVIEW_TEXT_MAX + 1), { state: "error" }))).toBe("FAILED_OR_INCOMPLETE");
  expect(kind(item(wrap("ses_c", "x", "cancelled"), { state: "cancelled" }))).toBe("FAILED_OR_INCOMPLETE");
  expect(kind(item(42))).toBe("UNPARSEABLE");
  expect(kind(item("x".repeat(REVIEW_TEXT_MAX + 1)))).toBe("OBSERVATION_LIMIT");
  expect(kind(item("no wrapper"))).toBe("UNPARSEABLE");
  expect(kind(item(wrap("ses_other", "### Spec Compliance\n- ✅ Spec compliant")))).toBe("UNPARSEABLE");
  expect(kind(item(wrap("ses_c", "x\n\nBackground work still running:\n- shell (sh_1): ls", "running")))).toBe("FAILED_OR_INCOMPLETE");
  expect(kind(item(wrap("ses_c", "x", "weird")))).toBe("UNPARSEABLE");
  expect(kind(item(wrap("ses_c", "x\n\nBackground work still running:\n- shell (sh_1): ls")))).toBe("FAILED_OR_INCOMPLETE");
  expect(kind(item(wrap("ses_c", "Subagent completed without a text response.")))).toBe("NO_TEXT");
});
it("parseSubagentDelivery ignores non-subagent items", () => {
  expect(parseSubagentDelivery({ type: "user", payload: { text: "hi" } })).toBeNull();
  expect(parseSubagentDelivery(item("x", { source: "other" }))).toBeNull();
  expect(parseSubagentDelivery(item("x", { childID: "" }))).toBeNull();
  expect(parseSubagentDelivery({ type: "synthetic", payload: { text: "x", metadata: [] } })).toBeNull();
});
```

- [ ] **Step 2: 失敗を確認**

Run（devcontainer 内）: `bun run vitest run tests/core/daily-advisory/review.test.ts`
Expected: FAIL（`review.ts` が存在しない）

- [ ] **Step 3: `review.ts` を実装**

設計 §6.1（分類）、§6.3 の `parseSubagentDelivery` 優先順位 1〜9、§6.5 を実装する。行分割は `split(/\r?\n/)`。fence は `advancePlanFence` で追跡し、`isFenceLine` が真の行は見出し・判定行の判定から除外する。判定行は先頭空白を除いた行が `- ` / `* ` で始まり、マーカー直後のトリム済み文字列が `✅ Spec compliant` / `❌ Issues found` / `⚠️ Cannot verify from diff` / `⚠ Cannot verify from diff` で始まるもの。判定行に `✅ Spec compliant` と `❌ Issues found` の両マークが含まれる場合（順序を問わず、テンプレートの `|` 区切り形式を含む）は §6.5 手順 5 により `AMBIGUOUS` とする。wrapper 1 行目は `^<subagent sessionID="([^"]*)" state="([^"]*)" description=".*">$`。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS

- [ ] **Step 5: Commit**

Host 側で、Owner の明示指示がある場合のみ実行する（Global Constraints 参照）。

```bash
git add src/core/daily-advisory/review.ts tests/core/daily-advisory/review.test.ts
git commit -m "feat: Superpowers Reviewer 報告の Spec Compliance 判定を抽出する Pure Core を追加"
```

---

### Task 2: GAP-05 エントリ生成（`gap.ts`）

**Files:**
- Modify: `src/core/daily-advisory/gap.ts`（`GapInput` 型 L35-47、GAP-05 生成 L317-326）
- Test: `tests/core/daily-advisory/gap.test.ts`

**Interfaces:**
- Consumes: Task 1 の `DeclaredTask`。
- Produces:
  - `export type ReviewObservation = Readonly<{ declaredTask: DeclaredTask; declaredPlan: string | null; reported: "ISSUES" | "COMPLIANT" | "CANNOT_VERIFY"; cannotVerify: boolean }>;`
  - `export type ReviewNotAdopted = Readonly<{ failedOrIncomplete: number; noVerdict: number; ambiguous: number; unattributed: number; lateOrDuplicate: number; limit: number }>;`
  - `export type ReviewIncompleteCause = "LIMIT" | "STREAM_ENDED" | "CORRELATION_CONFLICT";`
  - `export type ReviewEvidence = Readonly<{ adopted: readonly ReviewObservation[]; notAdopted: ReviewNotAdopted; incomplete: readonly ReviewIncompleteCause[] }>;`
  - `export const EMPTY_REVIEW_EVIDENCE: ReviewEvidence` — 採用空・カウンタ全 0・`incomplete` 空、深く凍結。
  - `GapInput` に `reviews?: ReviewEvidence | null` を追加。

- [ ] **Step 1: 失敗するテストを書く**

`gap.test.ts` に追加（設計 §6.6、R01〜R04/R27、AC-G5-07）。既存 `input()` ヘルパーを使う。

```ts
const none = EMPTY_REVIEW_EVIDENCE.notAdopted;
const obs = (reported: ReviewObservation["reported"], over: Partial<ReviewObservation> = {}): ReviewObservation =>
  ({ declaredTask: 3, declaredPlan: "my-plan", reported, cannotVerify: false, ...over });
const ev = (over: Partial<ReviewEvidence> = {}): ReviewEvidence => ({ ...EMPTY_REVIEW_EVIDENCE, ...over });
const g5 = (reviews: ReviewEvidence | null, over: Partial<GapInput> = {}) =>
  buildGapAnalysis(input({ reviews, ...over })).find((e) => e.id === "GAP-05")!;
const SINGLE = { planStatus: "SINGLE", planPath: "docs/superpowers/plans/my-plan.md" } as const;

it("GAP-05 without review evidence is unchanged", () => {
  const baseline = buildGapAnalysis(input()).find((e) => e.id === "GAP-05");
  expect(g5(null)).toEqual(baseline);
  expect(g5(EMPTY_REVIEW_EVIDENCE)).toEqual(baseline);
  expect(baseline).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "NOT_AVAILABLE",
    reasonCode: "DETERMINISTIC_EVIDENCE_INSUFFICIENT", observed: "Not evaluated" });
  expect(baseline?.details).toBeUndefined();
});
it("GAP-05 reports an observed reviewer gap, never a Justice judgement (R01, R27)", () => {
  const e = g5(ev({ adopted: [obs("ISSUES"), obs("COMPLIANT")] }), SINGLE);
  expect(e).toMatchObject({ classification: "OBSERVED_GAP", evidenceStatus: "OBSERVED", reasonCode: "REVIEWER_REPORTED_GAP",
    observed: "A Superpowers reviewer reported spec-compliance issues (1 of 2 adopted reviews)" });
  expect(e.advisory).toBe("Reviewer reports are observed, not judged by Justice; the reviewer is an LLM and may be wrong; a later fix may already resolve a reported issue. Check the reviewer's findings in the session.");
  expect(e.details).toEqual([
    "review 1: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=ISSUES",
    "review 2: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=COMPLIANT",
  ]);
});
it("GAP-05 keeps compliant-only reports NOT_EVALUATED (R02, R03)", () => {
  const e = g5(ev({ adopted: [obs("COMPLIANT", { cannotVerify: true }), obs("CANNOT_VERIFY", { declaredTask: null, declaredPlan: null })] }));
  expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEWER_REPORTED_NO_GAP",
    observed: "No reviewer-reported spec-compliance issue observed (2 adopted reviews)" });
  expect(e.advisory.endsWith(" A compliant report is not a pass or a conformance guarantee.")).toBe(true);
  expect(e.details).toEqual([
    "review 1: task=3 (declared), plan=UNKNOWN (declared), reported=COMPLIANT, cannotVerify",
    "review 2: task=UNKNOWN (declared), plan=UNKNOWN (declared), reported=CANNOT_VERIFY",
  ]);
});
it("GAP-05 with only unusable results is REVIEW_RESULT_UNAVAILABLE (R04)", () => {
  const e = g5(ev({ notAdopted: { ...none, ambiguous: 1, unattributed: 2 } }));
  expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEW_RESULT_UNAVAILABLE", observed: "Not evaluated" });
  expect(e.details).toEqual(["not adopted: failed/incomplete=0, no verdict=0, ambiguous=1, unattributed=2, late/duplicate=0, limit=0"]);
});
it("GAP-05 keeps incompleteness even with zero counts and names each cause", () => {
  expect(g5(ev({ incomplete: ["STREAM_ENDED"] }))).toMatchObject({ reasonCode: "REVIEW_RESULT_UNAVAILABLE",
    details: ["review observation incomplete (event stream ended)"] });
  expect(g5(ev({ incomplete: ["LIMIT", "STREAM_ENDED", "CORRELATION_CONFLICT"] })).details)
    .toEqual(["review observation incomplete (limit reached; event stream ended; correlation conflict)"]);
});
it("GAP-05 details never exceed 11 lines (AC-G5-07)", () => {
  const adopted = Array.from({ length: 10 }, () => obs("ISSUES", { declaredPlan: "other" }));
  const e = g5(ev({ adopted, notAdopted: { ...none, limit: 1 }, incomplete: ["LIMIT"] }), SINGLE);
  expect(e.details?.length).toBe(11);
  expect(e.details?.[0]).toContain("plan=DIFFERS (declared)");
  expect(e.details?.[8]).toBe("2 more reviews omitted");
  expect(e.details?.[9]).toMatch(/^not adopted: /);
  expect(e.details?.[10]).toBe("review observation incomplete (limit reached)");
  expect(e.details?.every((line) => line.length <= GAP_DETAIL_LINE_MAX)).toBe(true);
});
```

- [ ] **Step 2: 失敗を確認**

Run（devcontainer 内）: `bun run vitest run tests/core/daily-advisory/gap.test.ts`
Expected: FAIL（新ケースのみ）

- [ ] **Step 3: `reviewEntry(input: GapInput): GapEntry` を `gap.ts` に追加し、GAP-05 の固定オブジェクトを置き換える**

設計 §6.6 の条件表・固定文言・details 4 区分をそのまま使う。「採用 0・カウンタ全 0・`incomplete` 空」または `reviews` が無ければ現行オブジェクトを返す。plan 一致は `planStatus === "SINGLE"` かつ `planPath` があるときだけ、`planPath` の basename から末尾 `.md` を除いた値と `declaredPlan` を比較する。各行は既存 `clip` で切る。`reference` は付けない（現行同様）。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS（既存ケース含む）

- [ ] **Step 5: Commit**

Host 側で、Owner の明示指示がある場合のみ実行する（Global Constraints 参照）。

```bash
git add src/core/daily-advisory/gap.ts tests/core/daily-advisory/gap.test.ts
git commit -m "feat: GAP-05 に Reviewer 不適合報告の観測を非対称に反映"
```

---

### Task 3: 観測 Lifecycle・呼出し相関・配送採用（`daily-advisory-session.ts`）

**Files:**
- Modify: `src/runtime/daily-advisory-session.ts`（`EpochSnapshot`、`AdvisorySessions`、`SessionState`、`createAdvisorySessions`、`turnOn`、`observe`、`snapshot`）
- Modify: `tests/runtime/daily-advisory-report.test.ts`（L57-69 の `snap()` fixture に `reviews: EMPTY_REVIEW_EVIDENCE` を追加するだけ。他の検証内容・期待値は変更しない）
- Test: `tests/runtime/daily-advisory-session.test.ts`

**Interfaces:**
- Consumes: Task 1 `classifySubagentCall`, `parseSubagentDelivery`, `SubagentCall`, `DeliveryOutcome`；Task 2 `ReviewEvidence`, `ReviewObservation`, `ReviewIncompleteCause`, `EMPTY_REVIEW_EVIDENCE`。
- Produces:
  - `export const REVIEW_CALL_CAP = 64; export const REVIEW_ADOPTED_CAP = 32; export const REVIEW_PENDING_CAP = 8; export const REVIEW_INBOX_SEEN_CAP = 256;`
  - `export type ReviewObservationMode = "DISABLED" | "ACTIVE" | "STOPPED";`
  - `EpochSnapshot` に必須 `reviews: ReviewEvidence` を追加。`DISABLED` では常に `EMPTY_REVIEW_EVIDENCE`。
  - `AdvisorySessions` に `setReviewObservation(mode: "ACTIVE" | "STOPPED"): void`（`DISABLED→ACTIVE`、`ACTIVE→STOPPED`、`DISABLED→STOPPED` のみ有効、他は無視）と `observeInbox(data: unknown): void` を追加。初期状態は `DISABLED`。

- [ ] **Step 1: fixture を補完し、失敗するテストを書く**

`daily-advisory-report.test.ts` の `snap()` 返り値に `reviews: EMPTY_REVIEW_EVIDENCE,` を `...over` の前に追加する（`EMPTY_REVIEW_EVIDENCE` を `../../src/core/daily-advisory/gap` から import）。

`daily-advisory-session.test.ts` の共通ヘルパー（既存 `hook()` を使う）:

```ts
const PROMPT = "## Part 1: Spec Compliance\nRead the task brief: .superpowers/sdd/p/task-1-brief.md";
const ISSUES = "### Spec Compliance\n- ❌ Issues found: z";
const subInput = (prompt = PROMPT, extra: Record<string, unknown> = {}) =>
  ({ agent: "general", description: "Review Task 1 (spec + quality)", prompt, ...extra });
const before = (s: AdvisorySessions, sid: string, id: string, input = subInput()) =>
  s.observe(hook(sid, id, { tool: "subagent", input }), "BEFORE");
const after = (s: AdvisorySessions, sid: string, id: string, child: string, input = subInput()) =>
  s.observe(hook(sid, id, { tool: "subagent", input, status: "completed", result: { output: { sessionID: child, status: "running", output: "bg" } } }), "AFTER");
const sub = (s: AdvisorySessions, sid: string, id: string, child: string, input = subInput()) => { before(s, sid, id, input); after(s, sid, id, child, input); };
const deliver = (s: AdvisorySessions, sid: string, inboxID: string, child: string, body = ISSUES, state = "completed") =>
  s.observeInbox({ sessionID: sid, inboxID, item: { type: "synthetic", payload: {
    text: `<subagent sessionID="${child}" state="${state}" description="d">\n${body}\n</subagent>`,
    metadata: { source: "subagent", childID: child, agent: "General", state: state === "running" ? "completed" : state } } } });
const active = () => { const s = createAdvisorySessions(); s.setReviewObservation("ACTIVE"); s.turnOn("a", null); return s; };
const R = (s: AdvisorySessions, sid = "a") => s.snapshot(sid)!.reviews;
```

テスト（名前と主要 assert）:

- `DISABLED keeps reviews empty even past the call cap` (R35 の Session 側): `setReviewObservation` を呼ばずに `turnOn` → `REVIEW_CALL_CAP + 1` 回 `sub` と deliver → `R(s)` が `EMPTY_REVIEW_EVIDENCE` と `toEqual`。
- `adopts a correlated reviewer verdict` (R01): `active()` → `sub(a,"c1","ses_1")` → `deliver(a,"i1","ses_1")` → `adopted` が `[{declaredTask:1, declaredPlan:"p", reported:"ISSUES", cannotVerify:false}]`。
- `silently drops deliveries of non-review subagents` (R12): `subInput("Implement Task 1")` で `sub` → deliver 2 回 → `R(s)` が `EMPTY_REVIEW_EVIDENCE` と等しい。
- `counts failures and missing verdicts` (R09/R11/R43): 別々の子で state `"error"` → `failedOrIncomplete:1`。body `"Subagent completed without a text response."` → `noVerdict:1`。body `"x\n\nBackground work still running:\n- shell (s): ls"`・state `"running"` → `failedOrIncomplete:2`、同じ子へ次の inboxID で `ISSUES` → `lateOrDuplicate:1`、`adopted` 空。
- `ignores inbox replays without counting` (R15): 同じ inboxID で 2 回 → `adopted.length === 1`、`lateOrDuplicate === 0`。
- `counts later deliveries to closed review children` (R16): 異なる inboxID で 2 回 → `adopted.length === 1`、`lateOrDuplicate === 1`。
- `never adopts across epochs` (R17): `sub` → `turnOff("a")` → `turnOn("a", null)` → deliver → `adopted` 空、`unattributed === 1`。
- `resolves a delivery that arrives before the call result` (R18): `before` → deliver → `after` → `adopted.length === 1`、`unattributed === 0`。
- `marks a child returned by two initial calls ambiguous` (R19): `sub(a,"c1","ses_1")`、`sub(a,"c2","ses_1")` → deliver → `adopted` 空、`ambiguous === 1`。
- `ignores other sessions` (R20): `turnOn("b", null)`、`sub(a,"c1","ses_1")`、`deliver(b,"i1","ses_1")`、`deliver("z","i2","ses_1")` → `R(s,"a")` は全 0、`R(s,"b").notAdopted.unattributed === 1`、`s.snapshot("z") === null`。
- `enforces review caps` (R23): `REVIEW_PENDING_CAP + 1` 件の未結合 deliver → `incomplete` に `"LIMIT"`、`unattributed === REVIEW_PENDING_CAP + 1`。別 Session で `REVIEW_INBOX_SEEN_CAP` 件の既読後、結合済み子への新規 deliver は採用されず `incomplete` に `"LIMIT"`。
- `keeps the first classification on duplicate BEFORE` (R28): `before(a,"c1")` → `before(a,"c1", subInput("Implement Task 1"))` → `after(a,"c1","ses_1")` → deliver → 採用 1 件。
- `keeps the first binding on duplicate AFTER` (R29): `sub(a,"c1","ses_1")` → `after(a,"c1","ses_2")` → `deliver(a,"i1","ses_1")` は採用、`deliver(a,"i2","ses_2")` は `unattributed` +1。
- `refuses conflicting deliveries before AFTER` (R30): `before` → `deliver(a,"i1","ses_1")`・`deliver(a,"i2","ses_1", "### Spec Compliance\n- ✅ Spec compliant")` → `after` → `adopted` 空、`ambiguous === 1`、`unattributed === 0`。
- `keeps an adopted verdict after a follow-up` (R31): R01 の後、`sub(a,"c2","ses_1", subInput(PROMPT, { sessionID: "ses_1" }))` → `deliver(a,"i2","ses_1")` → `adopted.length === 1`（ISSUES のまま）、`lateOrDuplicate === 1`。
- `refuses a delivery whose round is ambiguous` (R32): `sub(a,"c1","ses_1")` → `before(a,"c2", subInput(PROMPT, { sessionID: "ses_1" }))` → deliver → `adopted` 空、`ambiguous === 1`。
- `retains adopted evidence on an impossible child conflict` (R33): R01 の後、`sub(a,"c2","ses_1")` → `adopted.length === 1`、`incomplete` に `"CORRELATION_CONFLICT"`、`ambiguous === 0`。
- `does not count deliveries to ambiguous children` (R34): R19 の後、もう 1 件 deliver → `ambiguous === 1` のまま。
- `stops adoption and settles pending on STOPPED` (R40): `before(a,"c1")` → `deliver(a,"i1","ses_1")` → `setReviewObservation("STOPPED")` → `after(a,"c1","ses_1")` → `unattributed === 1`、`adopted` 空、`incomplete` に `"STREAM_ENDED"`。その後 `turnOn("n", null)` → `R(s,"n").incomplete` が `["STREAM_ENDED"]`。
- `keeps adopted reviews after STOPPED` (R38 の Session 側): R01 → `STOPPED` → 新規 `sub` + deliver → `adopted.length === 1`、カウンタ不変。
- `observeInbox ignores malformed payloads without throwing`: `null`、`{sessionID:"a"}`、`{sessionID:"a", inboxID:1, item:{}}`、`metadata` が配列の item → 例外なし、`R(s)` が `EMPTY_REVIEW_EVIDENCE` と等しい。
- `snapshot holds no reviewer text`: R01 の後、`JSON.stringify(s.snapshot("a"))` に `"Issues found"` と `"Part 1"` を含まない。

- [ ] **Step 2: 失敗を確認**

Run（devcontainer 内）: `bun run vitest run tests/runtime/daily-advisory-session.test.ts tests/runtime/daily-advisory-report.test.ts`
Expected: session の新ケースが FAIL。report テストは型補完のみで既存ケースが PASS を維持（`EMPTY_REVIEW_EVIDENCE` 未定義なら Task 2 未完了）。

- [ ] **Step 3: 実装**

`createAdvisorySessions` のクロージャに `mode: ReviewObservationMode`（初期 `DISABLED`）を持たせる。`SessionState` に設計 §7 の 7 項目（`calls`、`children`、`adopted`、`pending`、`seenInbox`、カウンタ、`incomplete: Set<ReviewIncompleteCause>`）を追加し `turnOn` で初期化する。`turnOn` 時に `mode === "STOPPED"` なら `incomplete` に `STREAM_ENDED` を入れる。`observe` の `tool === "subagent"` 分岐で、`mode === "ACTIVE"` のときだけ設計 §6.1/§6.2 を適用する（既存 event 記録はそのまま維持）。`observeInbox` は設計 §6.3（Runtime 手順 1〜5）・§6.3.1・§6.4 を実装する。`setReviewObservation("STOPPED")` は全 Epoch 状態の pending 件数を `unattributed` に加算して pending を空にし、`STREAM_ENDED` を記録する。`snapshot` は `mode === "DISABLED"` なら `EMPTY_REVIEW_EVIDENCE`、それ以外は pending 件数を `unattributed` に加えた凍結 `ReviewEvidence`（`incomplete` は `LIMIT`→`STREAM_ENDED`→`CORRELATION_CONFLICT` の固定順）を返す。`SpecVerdict` → `reported` は `ISSUES_REPORTED→ISSUES`、`COMPLIANT_REPORTED→COMPLIANT`、`CANNOT_VERIFY_REPORTED→CANNOT_VERIFY`。`observeInbox` と `setReviewObservation` 全体を try/catch で fail-open にする。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS（既存ケース含む）

- [ ] **Step 5: Commit**

Host 側で、Owner の明示指示がある場合のみ実行する（Global Constraints 参照）。

```bash
git add src/runtime/daily-advisory-session.ts tests/runtime/daily-advisory-session.test.ts tests/runtime/daily-advisory-report.test.ts
git commit -m "feat: Daily Advisory の Epoch に Reviewer 配送の相関と観測 Lifecycle を追加"
```

---

### Task 4: 購読 Lifecycle・Report 配線・文書

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryServiceContext` L55-68、hook 登録 L404-435 付近、dispose）
- Modify: `src/runtime/daily-advisory-report.ts`（LIMITED 経路の `buildGapAnalysis` 呼出し L445-457）
- Modify: `src/opencode-v2-plugin.ts`（冒頭の Daily Advisory 説明コメントのみ。`advisoryContextOf` は変更しない）
- Modify: `SPEC.md`（L87）、`docs/usage.md`（L27）、`docs/usage.ja.md`（L30）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: Task 3 `AdvisorySessions.observeInbox`, `AdvisorySessions.setReviewObservation`, `EpochSnapshot.reviews`, `REVIEW_CALL_CAP`。
- Produces: `AdvisoryServiceContext` に `readonly event?: { subscribe(options: { readonly types: readonly ["session.inbox.enqueued"]; readonly signal: AbortSignal }): unknown }`（戻り値の async iterable 判定は commands 内で行う）。

- [ ] **Step 1: 失敗するテストを書く**

commands テストの context 生成ヘルパーに任意の `event` を追加する。テスト側で制御できる非同期キュー（`push(ev)`、`end()`、`fail(err)`）を返す `subscribe` と、`subscribe` が同期 throw する版を用意する。`sessions` は既存どおり実体を使い、必要に応じて `vi.spyOn(sessions, "observeInbox")` / `vi.spyOn(sessions, "setReviewObservation")` を使う。`/justice-on` → subagent hook → `/justice-report` の経路で Report を得るヘルパーを使う。

- `subscribes to inbox events and forwards their data`: `subscribe` が `{types:["session.inbox.enqueued"], signal}` で 1 回呼ばれ、`setReviewObservation("ACTIVE")` が呼ばれる。`{type:"session.inbox.enqueued", data:D}` を流すと `observeInbox(D)` が呼ばれる。`{type:"session.tool.success", …}` は渡されない（R13: tool 結果は inbox を通らない）。
- `keeps GAP-05 unchanged without an event domain` (R26/R35): `event` 無しで `/justice-on`、subagent 呼出し `REVIEW_CALL_CAP + 1` 件を hook に流して `/justice-report` → GAP-05 行が `[GAP-05] NOT_EVALUATED` の現行テキストと一致し、`review observation incomplete` を含まない。`setReviewObservation` は呼ばれない。
- `keeps GAP-05 unchanged when subscribe throws` (R36): 同期 throw 版で同上。`subscribe` が `{}`（非 iterable）を返す版でも同上。
- `marks stream end without dropping adopted reviews` (R37/R38): ACTIVE で ISSUES を採用させた Session と、採用前の Session を用意し `end()` → 前者は `[GAP-05] OBSERVED_GAP` と `review observation incomplete (event stream ended)`、後者は `REVIEW_RESULT_UNAVAILABLE` と同じ不完全行。`limit reached` を含まない。
- `treats iteration failure as stream end` (R39): `fail(new Error("x"))` → R37 と同じ。RPC と tool hook は引き続き動作し、`/justice-status` が従来どおり応答する。
- `stops observation on dispose` (R41): dispose 後 `signal.aborted === true`、`setReviewObservation("STOPPED")` が呼ばれ、その後に push した配送は採用されない。dispose 2 回目も例外なし。

report テスト:

- `passes epoch reviews to GAP-05`: `snap({ reviews: { ...EMPTY_REVIEW_EVIDENCE, adopted: [ISSUES 1 件] } })` → `report.gap[4]` が `OBSERVED_GAP / REVIEWER_REPORTED_GAP`、`formatAdvisoryReport` に `[GAP-05] OBSERVED_GAP` と `detail: review 1:` を含む。保証境界フィールドと `schemaVersion` は不変。
- `report is unchanged with empty reviews`: `snap()` の Report が既存の期待（`[GAP-05] NOT_EVALUATED` 等）と一致。

- [ ] **Step 2: 失敗を確認**

Run（devcontainer 内）: `bun run vitest run tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts`
Expected: FAIL（新ケースのみ）

- [ ] **Step 3: 実装**

- commands: hook 登録の後、`typeof context.event?.subscribe === "function"` のときだけ `AbortController` を作り、`subscribe(...)` を try/catch で呼ぶ。同期 throw、または戻り値に関数の `Symbol.asyncIterator` が無ければ何もしない（`DISABLED` のまま）。iterable なら `sessions.setReviewObservation("ACTIVE")` を呼び、fire-and-forget の async 関数で反復する。`isRecord(ev) && ev.type === "session.inbox.enqueued"` のときだけ `sessions.observeInbox(ev.data)`。fire-and-forget の反復には no-op の `catch`（fail-open）を置き、iterator の reject が unhandled rejection にならないようにする。反復の正常終了・reject は `finally` で `sessions.setReviewObservation("STOPPED")`。dispose では既存 registration 解放の前に `abort()` と `setReviewObservation("STOPPED")`。再購読しない。
- report: LIMITED 経路の `buildGapAnalysis` 引数に `reviews: snapshot.reviews` を追加（`snapshot === null` 経路は変更しない）。
- plugin コメント: Daily Advisory の段落に「`event.subscribe` が利用できる場合、`session.inbox.enqueued` を読み取り専用で購読し GAP-05 の Reviewer 報告観測に使う。購読不能時は GAP-05 を従来どおりとする」を追記。
- 文書: SPEC.md L87 の GAP-05 を「Superpowers Task Reviewer の Spec Compliance 不適合報告の観測（`OBSERVED_GAP / REVIEWER_REPORTED_GAP`）。適合報告は NOT_EVALUATED のまま。Justice の判定ではない」に更新。`docs/usage.md` → `docs/usage.ja.md` の順で表の行を更新し、表の直後に設計 §9 の残存リスクを箇条書きで追加。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS

- [ ] **Step 5: 全体検証**

Run（すべて devcontainer、`-u root`）:
`bun run test` → 全 pass（新規分のみ増加）
`bun run typecheck` → master と同じ既知 8 件以内、変更ファイルにエラーなし
`bun run lint` → 0 errors
`bun run build` → 既知の tsc 停止があれば master と同一であることを記録
`npx markdownlint-cli2 SPEC.md docs/usage.md docs/usage.ja.md docs/superpowers/specs/2026-12-08-gap05-reviewer-report-observation-design.md docs/superpowers/plans/2026-12-08-gap05-reviewer-report-observation.md`（未導入なら未実行と記録）

- [ ] **Step 6: Commit**

Host 側で、Owner の明示指示がある場合のみ実行する（Global Constraints 参照）。

```bash
git add src/runtime/daily-advisory-commands.ts src/runtime/daily-advisory-report.ts src/opencode-v2-plugin.ts SPEC.md docs/usage.md docs/usage.ja.md tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts
git commit -m "feat: inbox 購読 Lifecycle で GAP-05 の Reviewer 報告観測を Report に配線し文書を更新"
```

## 完了境界

Task 1〜4 で 1 実装増分（1 PR）として完了する。隔離 Host での R01/R02/R09 再確認は Owner 判断の任意項目（設計 §11）。完了後は Human Owner Checkpoint で停止し、Merge・Release・追加レビュー・Issue 更新・後続 Task を自動開始しない。
