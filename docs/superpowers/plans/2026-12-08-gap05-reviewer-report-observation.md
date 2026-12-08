# GAP-05 Reviewer Report Observation 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily ON の親 Session が dispatch した Superpowers Task Reviewer の Spec Compliance 判定を、公開 `session.inbox.enqueued` イベントから観測し、不適合報告だけを GAP-05 の `OBSERVED_GAP / REVIEWER_REPORTED_GAP` として表示する。

**Architecture:** Pure Core に本文・prompt の解析（`review.ts`）と GAP-05 生成（`gap.ts`）を置く。Runtime の Epoch 状態（`daily-advisory-session.ts`）に subagent 呼出し表と配送採用ロジックを持たせ、`daily-advisory-commands.ts` が公開 `event.subscribe` を購読して渡す。Report は snapshot の `reviews` を `buildGapAnalysis` に渡すだけ。RPC/TUI は無変更。

**Tech Stack:** TypeScript、Vitest、Bun（devcontainer `flamboyant_chaplygin`、`-u root`）

**Spec:** `docs/superpowers/specs/2026-12-08-gap05-reviewer-report-observation-design.md`

## Global Constraints

- `src/core/**` は `@opencode-ai/*` / `@opencode/*` を import しない。I/O なし。
- Report `schemaVersion` は `justice-daily-advisory-report-v3` のまま。`GapEntry` 型・`GapClassification`・`evidenceStatus` の語彙は変更しない。
- 保証境界 `formalVerdict=UNKNOWN / ownerAuthorityStatus=NOT_PROVEN / coverageCompleteness=NOT_ESTABLISHED / trustLevel=OBSERVED / taskBoundary=UNKNOWN` は不変。
- Review 観測が無い場合、Report の text/JSON は現行と完全一致（既存テストは無変更で通る）。
- 判定: ISSUES → `OBSERVED_GAP` / `OBSERVED` / `REVIEWER_REPORTED_GAP`。COMPLIANT / CANNOT_VERIFY のみ → `NOT_EVALUATED` / `INSUFFICIENT` / `REVIEWER_REPORTED_NO_GAP`。不採用のみ → `NOT_EVALUATED` / `INSUFFICIENT` / `REVIEW_RESULT_UNAVAILABLE`。何も無い → 現行 `NOT_EVALUATED` / `NOT_AVAILABLE` / `DETERMINISTIC_EVIDENCE_INSUFFICIENT`。
- ✅ を `OBSERVED_CONSISTENT` / PASS にしない。Code Quality 節（`**Task quality:**` 等）は読まない。
- Reviewer 本文、prompt・description の全文を保持・永続化・ログ出力しない。
- 上限: prompt 262,144 文字、text 65,536 文字、呼出し表 64、採用 32、pending 8、既読 inboxID 256、declaredPlan 128 文字。
- 追加 LLM Request、独自 Reviewer、強制 Gate、再実行、Session への書込み（prompt/synthetic）を行わない。
- すべての hook/購読処理は fail-open（例外を外に出さない）。
- テスト実行: `docker exec -u root -w /workspaces/justice flamboyant_chaplygin bun run vitest run <path>`。
- git 操作は Host 側で、Owner の明示指示がある場合のみ。

## Review Focus

- 実 Host の inbox `data` に想定外のフィールド型（`metadata` が配列、`text` が非文字列）が来る → 例外なく無視される。Task 3 に `observeInbox ignores malformed payloads without throwing` を追加。
- Reviewer 本文の行末が CRLF → 判定行・見出しが認識される。Task 1 に `extractSpecVerdict accepts CRLF line endings` を追加。
- Reviewer が判定行を太字にする（`- **✅ Spec compliant**`）→ テンプレート外なので NO_VERDICT に縮退し誤 GAP にならない。Task 1 に `extractSpecVerdict treats decorated verdict lines as NO_VERDICT` を追加。
- 購読イテレータが即座に終了・例外 → 他機能に影響せず、dispose が二重でも安全。Task 4 に `subscription failure keeps advisory working` を追加。
- 同一 Epoch 内で OFF→ON を素早く繰り返し、旧 Epoch の配送が新 Epoch 開始後に届く → 採用されない。Task 3 の R17 テストで、ON→呼出し→OFF→ON→配送の順を固定する。

---

### Task 1: Pure Reviewer 報告解析（`review.ts`）

**Files:**
- Create: `src/core/daily-advisory/review.ts`
- Test: `tests/core/daily-advisory/review.test.ts`

**Interfaces:**
- Produces:
  - `export const REVIEW_PROMPT_MAX = 262_144; export const REVIEW_TEXT_MAX = 65_536; export const REVIEW_PLAN_NAME_MAX = 128;`
  - `export type DeclaredTask = number | "UNKNOWN" | null;`
  - `export type SubagentCall = Readonly<{ specReview: boolean; declaredTask: DeclaredTask; declaredPlan: string | null }>;`
  - `export function classifySubagentCall(input: unknown): SubagentCall` — `input` は hook の `input` フィールド（`{agent, description, prompt, sessionID?}`）。
  - `export type SpecVerdict = "ISSUES_REPORTED" | "COMPLIANT_REPORTED" | "CANNOT_VERIFY_REPORTED" | "AMBIGUOUS" | "NO_SECTION" | "NO_VERDICT";`
  - `export function extractSpecVerdict(body: string): Readonly<{ verdict: SpecVerdict; cannotVerify: boolean }>`
  - `export type DeliveryOutcome = Readonly<{ kind: "VERDICT"; verdict: SpecVerdict; cannotVerify: boolean }> | Readonly<{ kind: "FAILED_OR_INCOMPLETE" | "UNPARSEABLE" | "OBSERVATION_LIMIT" | "NO_TEXT" }>;`
  - `export function parseSubagentDelivery(item: unknown): Readonly<{ childId: string; outcome: DeliveryOutcome }> | null` — `item` は inbox `data.item`。subagent synthetic でなければ `null`（無視、カウントしない）。

- [ ] **Step 1: 失敗するテストを書く**

`tests/core/daily-advisory/review.test.ts`（設計 §6.1・§6.3・§6.5、ケース R02〜R11/R21/R22/R24/R25）:

```ts
const call = (description: string, prompt: string, extra: Record<string, unknown> = {}) =>
  ({ agent: "general", description, prompt, ...extra });
const PART1 = "## What Was Requested\nRead the task brief: .superpowers/sdd/my-plan/task-3-brief.md\n## Part 1: Spec Compliance\n";
const wrap = (child: string, body: string, state = "completed") =>
  `<subagent sessionID="${child}" state="${state}" description="Review Task 3 (spec + quality)">\n${body}\n</subagent>`;
const item = (text: string, meta: Record<string, unknown> = {}) =>
  ({ type: "synthetic", payload: { text, metadata: { source: "subagent", childID: "ses_c", agent: "General", state: "completed", ...meta } } });

it("classifySubagentCall recognises a spec reviewer dispatch with declared task and plan", () => {
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1)))
    .toEqual({ specReview: true, declaredTask: 3, declaredPlan: "my-plan" });
});
it("classifySubagentCall rejects implementer prompts, follow-ups and oversized prompts", () => {
  expect(classifySubagentCall(call("Implement Task 3", "Read the task brief")).specReview).toBe(false);
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1, { sessionID: "ses_x" })).specReview).toBe(false);
  expect(classifySubagentCall(call("Review Task 3 (spec + quality)", PART1 + "x".repeat(REVIEW_PROMPT_MAX))).specReview).toBe(false);
  expect(classifySubagentCall(null)).toEqual({ specReview: false, declaredTask: null, declaredPlan: null });
});
it("classifySubagentCall marks conflicting task numbers UNKNOWN", () => {
  expect(classifySubagentCall(call("Review Task 4 (spec + quality)", PART1)).declaredTask).toBe("UNKNOWN");
});
it("extractSpecVerdict reads only the Spec Compliance section", () => {
  expect(extractSpecVerdict("### Spec Compliance\n\n- ❌ Issues found: missing x (a.ts:3)\n\n### Strengths\nok"))
    .toEqual({ verdict: "ISSUES_REPORTED", cannotVerify: false });
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ⚠️ Cannot verify from diff: y"))
    .toEqual({ verdict: "COMPLIANT_REPORTED", cannotVerify: true });
  expect(extractSpecVerdict("### Spec Compliance\n- ⚠️ Cannot verify from diff: y").verdict).toBe("CANNOT_VERIFY_REPORTED");
});
it("extractSpecVerdict degrades ambiguous or missing sections", () => {
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n- ❌ Issues found: z").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant | ❌ Issues found: [what]").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("### Spec Compliance\n- ✅ Spec compliant\n### Spec Compliance\n- ✅ Spec compliant").verdict).toBe("AMBIGUOUS");
  expect(extractSpecVerdict("- ❌ Issues found: z").verdict).toBe("NO_SECTION");
  expect(extractSpecVerdict("### Spec Compliance\nlooks fine\n### Issues\n- ❌ Issues found: q").verdict).toBe("NO_VERDICT");
});
it("extractSpecVerdict accepts CRLF line endings", () => {
  expect(extractSpecVerdict("### Spec Compliance\r\n- ❌ Issues found: z\r\n").verdict).toBe("ISSUES_REPORTED");
});
it("extractSpecVerdict treats decorated verdict lines as NO_VERDICT", () => {
  expect(extractSpecVerdict("### Spec Compliance\n- **✅ Spec compliant**").verdict).toBe("NO_VERDICT");
});
it("parseSubagentDelivery returns the verdict of a completed delivery", () => {
  expect(parseSubagentDelivery(item(wrap("ses_c", "### Spec Compliance\n- ❌ Issues found: z"))))
    .toEqual({ childId: "ses_c", outcome: { kind: "VERDICT", verdict: "ISSUES_REPORTED", cannotVerify: false } });
});
it("parseSubagentDelivery classifies failure, background work, empty text, mismatch and size", () => {
  expect(parseSubagentDelivery(item(wrap("ses_c", "boom", "error"), { state: "error" }))?.outcome.kind).toBe("FAILED_OR_INCOMPLETE");
  expect(parseSubagentDelivery(item(wrap("ses_c", "x", "cancelled"), { state: "cancelled" }))?.outcome.kind).toBe("FAILED_OR_INCOMPLETE");
  expect(parseSubagentDelivery(item(wrap("ses_c", "x\n\nBackground work still running:\n- shell (sh_1): ls", "running")))?.outcome.kind).toBe("FAILED_OR_INCOMPLETE");
  expect(parseSubagentDelivery(item(wrap("ses_c", "Subagent completed without a text response.")))?.outcome.kind).toBe("NO_TEXT");
  expect(parseSubagentDelivery(item(wrap("ses_other", "### Spec Compliance\n- ✅ Spec compliant")))?.outcome.kind).toBe("UNPARSEABLE");
  expect(parseSubagentDelivery(item("x".repeat(REVIEW_TEXT_MAX + 1)))?.outcome.kind).toBe("OBSERVATION_LIMIT");
});
it("parseSubagentDelivery ignores non-subagent items", () => {
  expect(parseSubagentDelivery({ type: "user", payload: { text: "hi" } })).toBeNull();
  expect(parseSubagentDelivery(item("x", { source: "other" }))).toBeNull();
  expect(parseSubagentDelivery({ type: "synthetic", payload: { text: "x", metadata: [] } })).toBeNull();
});
```

- [ ] **Step 2: 失敗を確認**

Run: `docker exec -u root -w /workspaces/justice flamboyant_chaplygin bun run vitest run tests/core/daily-advisory/review.test.ts`
Expected: FAIL（`review.ts` が存在しない）

- [ ] **Step 3: `review.ts` を実装**

設計 §6.1・§6.3（項目 3, 5〜8）・§6.5 をそのまま実装する。判定行マーカーは `- ` / `* ` の直後をトリムして `startsWith("✅ Spec compliant")` / `startsWith("❌ Issues found")` / `startsWith("⚠️ Cannot verify from diff")` または `startsWith("⚠ Cannot verify from diff")`。同一行に `✅ Spec compliant` と `❌ Issues found` の両方を含む場合は AMBIGUOUS。節の終端は `## ` / `### ` で始まる行。`metadata.state` が `"completed"` 以外なら本文を見ずに `FAILED_OR_INCOMPLETE`。text 長の判定は他の判定より先に行う。`declaredPlan` は正規表現 `\.superpowers/sdd/([A-Za-z0-9._-]{1,128})/task-(\d{1,4})-brief\.md` の最初の一致。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS

- [ ] **Step 5: Commit**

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
  - `export type ReviewEvidence = Readonly<{ adopted: readonly ReviewObservation[]; notAdopted: ReviewNotAdopted; incomplete: boolean }>;`
  - `GapInput` に `reviews?: ReviewEvidence | null` を追加。

- [ ] **Step 1: 失敗するテストを書く**

`gap.test.ts` に追加（設計 §6.6、R01〜R03/R27）。既存 `input()` ヘルパーを使う。

```ts
const none: ReviewNotAdopted = { failedOrIncomplete: 0, noVerdict: 0, ambiguous: 0, unattributed: 0, lateOrDuplicate: 0, limit: 0 };
const obs = (reported: ReviewObservation["reported"], over: Partial<ReviewObservation> = {}): ReviewObservation =>
  ({ declaredTask: 3, declaredPlan: "my-plan", reported, cannotVerify: false, ...over });
const g5 = (reviews: ReviewEvidence | null, over: Partial<GapInput> = {}) =>
  buildGapAnalysis(input({ reviews, ...over })).find((e) => e.id === "GAP-05")!;

it("GAP-05 without review evidence is unchanged", () => {
  const baseline = buildGapAnalysis(input()).find((e) => e.id === "GAP-05");
  expect(g5(null)).toEqual(baseline);
  expect(g5({ adopted: [], notAdopted: none, incomplete: false })).toMatchObject({
    classification: "NOT_EVALUATED", evidenceStatus: "NOT_AVAILABLE", reasonCode: "DETERMINISTIC_EVIDENCE_INSUFFICIENT", observed: "Not evaluated",
  });
});
it("GAP-05 reports an observed reviewer gap, never a Justice judgement", () => {
  const e = g5({ adopted: [obs("COMPLIANT"), obs("ISSUES")], notAdopted: none, incomplete: false },
    { planStatus: "SINGLE", planPath: "docs/superpowers/plans/my-plan.md" });
  expect(e).toMatchObject({ classification: "OBSERVED_GAP", evidenceStatus: "OBSERVED", reasonCode: "REVIEWER_REPORTED_GAP",
    observed: "A Superpowers reviewer reported spec-compliance issues (1 of 2 adopted reviews)" });
  expect(e.advisory).toContain("Reviewer reports are observed, not judged by Justice");
  expect(e.advisory).toContain("a later fix may already resolve a reported issue");
  expect(e.details).toEqual([
    "review 1: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=COMPLIANT",
    "review 2: task=3 (declared), plan=MATCHES_CANDIDATE (declared), reported=ISSUES",
  ]);
});
it("GAP-05 keeps compliant-only reports NOT_EVALUATED", () => {
  const e = g5({ adopted: [obs("COMPLIANT", { cannotVerify: true }), obs("CANNOT_VERIFY", { declaredTask: null, declaredPlan: null })], notAdopted: none, incomplete: false });
  expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEWER_REPORTED_NO_GAP",
    observed: "No reviewer-reported spec-compliance issue observed (2 adopted reviews)" });
  expect(e.advisory).toContain("A compliant report is not a pass or a conformance guarantee.");
  expect(e.details?.[0]).toBe("review 1: task=3 (declared), plan=UNKNOWN (declared), reported=COMPLIANT, cannotVerify");
  expect(e.details?.[1]).toBe("review 2: task=UNKNOWN (declared), plan=UNKNOWN (declared), reported=CANNOT_VERIFY");
});
it("GAP-05 with only unusable results is REVIEW_RESULT_UNAVAILABLE", () => {
  const e = g5({ adopted: [], notAdopted: { ...none, failedOrIncomplete: 1, unattributed: 2 }, incomplete: true });
  expect(e).toMatchObject({ classification: "NOT_EVALUATED", evidenceStatus: "INSUFFICIENT", reasonCode: "REVIEW_RESULT_UNAVAILABLE" });
  expect(e.details).toEqual([
    "not adopted: failed/incomplete=1, no verdict=0, ambiguous=0, unattributed=2, late/duplicate=0, limit=0",
    "review observation incomplete (limit reached)",
  ]);
});
it("GAP-05 bounds detail lines and flags a differing declared plan", () => {
  const adopted = Array.from({ length: 10 }, () => obs("ISSUES", { declaredPlan: "other" }));
  const e = g5({ adopted, notAdopted: none, incomplete: false }, { planStatus: "SINGLE", planPath: "docs/superpowers/plans/my-plan.md" });
  expect(e.details?.length).toBe(9);
  expect(e.details?.[0]).toContain("plan=DIFFERS (declared)");
  expect(e.details?.[8]).toBe("2 more reviews omitted");
});
```

- [ ] **Step 2: 失敗を確認**

Run: `docker exec -u root -w /workspaces/justice flamboyant_chaplygin bun run vitest run tests/core/daily-advisory/gap.test.ts`
Expected: FAIL（新ケースのみ）

- [ ] **Step 3: `reviewEntry(input: GapInput): GapEntry` を `gap.ts` に追加し、GAP-05 の固定オブジェクトを置き換える**

固定文言は設計 §6.6 をそのまま使う。advisory は共通前置き + 分岐文（OBSERVED_GAP: ` Check the reviewer's findings in the session.`、NO_GAP: ` A compliant report is not a pass or a conformance guarantee.`、UNAVAILABLE: 前置きのみ）。plan 一致は `planStatus === "SINGLE"` かつ `planPath` があるときだけ、`planPath` の basename から末尾 `.md` を除いた値と `declaredPlan` を比較（不一致 `DIFFERS`、それ以外 `UNKNOWN`）。Review 行は最大 `GAP_TASK_LIMIT` 行、超過は `"<n> more reviews omitted"`、各行を既存 `clip` で切る。`reference` は付けない（現行同様）。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS（既存ケース含む）

- [ ] **Step 5: Commit**

```bash
git add src/core/daily-advisory/gap.ts tests/core/daily-advisory/gap.test.ts
git commit -m "feat: GAP-05 に Reviewer 不適合報告の観測を非対称に反映"
```

---

### Task 3: Epoch 状態での呼出し相関と配送採用（`daily-advisory-session.ts`）

**Files:**
- Modify: `src/runtime/daily-advisory-session.ts`（`EpochSnapshot`、`AdvisorySessions`、`SessionState`、`turnOn`、`observe`、`snapshot`）
- Test: `tests/runtime/daily-advisory-session.test.ts`

**Interfaces:**
- Consumes: Task 1 `classifySubagentCall`, `parseSubagentDelivery`, `SpecVerdict`；Task 2 `ReviewEvidence`, `ReviewObservation`。
- Produces:
  - `export const REVIEW_CALL_CAP = 64; export const REVIEW_ADOPTED_CAP = 32; export const REVIEW_PENDING_CAP = 8; export const REVIEW_INBOX_SEEN_CAP = 256;`
  - `EpochSnapshot` に `reviews: ReviewEvidence` を追加（観測なしでも空の値を必ず持つ）。
  - `AdvisorySessions` に `observeInbox(data: unknown): void` を追加（`data` は `session.inbox.enqueued` の `data`）。

- [ ] **Step 1: 失敗するテストを書く**

既存 `hook()` ヘルパーを使う。共通ヘルパー:

```ts
const PROMPT = "## Part 1: Spec Compliance\nRead the task brief: .superpowers/sdd/p/task-1-brief.md";
const sub = (s: AdvisorySessions, sid: string, id: string, child: string, prompt = PROMPT, description = "Review Task 1 (spec + quality)") => {
  const input = { agent: "general", description, prompt };
  s.observe(hook(sid, id, { tool: "subagent", input }), "BEFORE");
  s.observe(hook(sid, id, { tool: "subagent", input, status: "completed", result: { output: { sessionID: child, status: "running", output: "bg" } } }), "AFTER");
};
const deliver = (s: AdvisorySessions, sid: string, inboxID: string, child: string, body = "### Spec Compliance\n- ❌ Issues found: z", state = "completed") =>
  s.observeInbox({ sessionID: sid, inboxID, item: { type: "synthetic", payload: {
    text: `<subagent sessionID="${child}" state="${state}" description="d">\n${body}\n</subagent>`,
    metadata: { source: "subagent", childID: child, agent: "General", state } } } });
```

テスト（名前と主要 assert）:

- `adopts a correlated reviewer verdict` (R01): `turnOn("a")` → `sub(a,"c1","ses_1")` → `deliver(a,"i1","ses_1")` → `snapshot("a").reviews.adopted` が `[{declaredTask:1, declaredPlan:"p", reported:"ISSUES", cannotVerify:false}]`。
- `silently drops deliveries of non-review subagents` (R12): prompt `"Implement Task 1"` で `sub` → deliver → `adopted` 空、`notAdopted` 全 0。
- `counts failures and missing verdicts` (R09/R11): state `"error"` → `failedOrIncomplete: 1`。別呼出しで body `"Subagent completed without a text response."` → `noVerdict: 1`。`NO_SECTION`・`NO_VERDICT` は `noVerdict`、`AMBIGUOUS`・`UNPARSEABLE` は `ambiguous`、`OBSERVATION_LIMIT` は `limit` に計上する。
- `adopts each inbox delivery once` (R15): 同じ `inboxID` で 2 回 deliver → `adopted.length === 1`、`lateOrDuplicate === 0`。
- `rejects a second delivery for the same child` (R16): 異なる inboxID で 2 回 → `adopted.length === 1`、`lateOrDuplicate === 1`。
- `never adopts across epochs` (R17): `turnOn` → `sub` → `turnOff` → `turnOn` → deliver → `adopted` 空、`unattributed === 1`。
- `resolves a delivery that arrives before the call result` (R18): BEFORE → deliver → AFTER（`sub` を分割して呼ぶ）→ `adopted.length === 1`、`unattributed === 0`。
- `marks a child shared by two calls ambiguous` (R19): `sub(a,"c1","ses_1")`、`sub(a,"c2","ses_1")` → deliver → `adopted` 空、`ambiguous === 1`。
- `ignores other sessions` (R20): `turnOn("a")`・`turnOn("b")`、`sub(a,"c1","ses_1")`、`deliver(b,"i1","ses_1")` と OFF の `"z"` への deliver → 両 Session とも `adopted` 空。`a` の `notAdopted` は全 0、`b` は `unattributed === 1`（自 Session の呼出しに結合できない配送）、`"z"` は snapshot が `null`。
- `enforces review caps` (R23): `REVIEW_PENDING_CAP + 1` 件の未結合 deliver → `incomplete === true`、`unattributed === REVIEW_PENDING_CAP`。`REVIEW_INBOX_SEEN_CAP` 件の既読後は新規 deliver が採用されず `incomplete === true`。
- `observeInbox ignores malformed payloads without throwing`: `null`、`{sessionID:"a"}`、`{sessionID:"a", inboxID:1, item:{}}`、`metadata` が配列 → 例外なし、`notAdopted` 全 0。
- `snapshot holds no reviewer text`: R01 の後、`JSON.stringify(snapshot("a"))` に `"Issues found"` と `"Part 1"` を含まない。

- [ ] **Step 2: 失敗を確認**

Run: `docker exec -u root -w /workspaces/justice flamboyant_chaplygin bun run vitest run tests/runtime/daily-advisory-session.test.ts`
Expected: FAIL

- [ ] **Step 3: 実装**

`SessionState` に `subagentCalls: Map<string /*callId*/, {state, childId?, call: SubagentCall}>`、`childToCall: Map<string, string | "AMBIGUOUS">`、`adopted: ReviewObservation[]`、`pending: Map<string /*childId*/, DeliveryOutcome>`、`seenInbox: Set<string>`、カウンタ、`reviewIncomplete` を追加し、`turnOn` で初期化する。`observe` の `tool === "subagent"` 分岐（既存の event 記録はそのまま維持）で設計 §6.1/§6.2 を、`observeInbox` で §6.3/§6.4 を実装する。`SpecVerdict` → `reported` の対応は `ISSUES_REPORTED→ISSUES`、`COMPLIANT_REPORTED→COMPLIANT`、`CANNOT_VERIFY_REPORTED→CANNOT_VERIFY`。`snapshot` では `unattributed` に `pending.size` を加え、凍結した `ReviewEvidence` を返す。`observeInbox` 全体を try/catch で fail-open にする。

- [ ] **Step 4: 成功を確認**

Run: 上と同じ。Expected: PASS（既存ケース含む）

- [ ] **Step 5: Commit**

```bash
git add src/runtime/daily-advisory-session.ts tests/runtime/daily-advisory-session.test.ts
git commit -m "feat: Daily Advisory の Epoch に subagent 呼出し相関と Reviewer 配送の採用を追加"
```

---

### Task 4: 購読・Report 配線・文書

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryServiceContext` L55-68、hook 登録 L404-435 付近）
- Modify: `src/runtime/daily-advisory-report.ts`（LIMITED 経路の `buildGapAnalysis` 呼出し L445-457）
- Modify: `src/opencode-v2-plugin.ts`（冒頭の Daily Advisory 説明コメントのみ）
- Modify: `SPEC.md`（L87）、`docs/usage.md`（L27）、`docs/usage.ja.md`（L30）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: Task 3 `AdvisorySessions.observeInbox`, `EpochSnapshot.reviews`。
- Produces: `AdvisoryServiceContext` に `readonly event?: { subscribe(options: { readonly types: readonly ["session.inbox.enqueued"]; readonly signal: AbortSignal }): AsyncIterable<unknown> }`。

- [ ] **Step 1: 失敗するテストを書く**

commands テストの context 生成ヘルパーに任意の `event`（テストが push できる非同期キュー）を追加し:

- `subscribes to inbox events and forwards their data`: `subscribe` が `{types:["session.inbox.enqueued"], signal}` で 1 回呼ばれる。`{type:"session.inbox.enqueued", data:D}` を流すと `sessions.observeInbox` が `D` で呼ばれる。他の `type` は渡されない。
- `dispose aborts the subscription`: dispose 後 `signal.aborted === true`。2 回 dispose しても例外なし。
- `subscription failure keeps advisory working`: `subscribe` が throw / イテレータが reject しても RPC と tool hook が登録され、`/justice-status` が従来どおり応答する。
- `works without an event domain`: `event` 無しで従来どおり登録される（既存テストが無変更で通ること自体も確認）。

report テスト:

- `passes epoch reviews to GAP-05`: `reviews.adopted` に ISSUES 1 件を持つ snapshot → `report.gap[4]` が `OBSERVED_GAP / REVIEWER_REPORTED_GAP`、`formatAdvisoryReport` に `[GAP-05] OBSERVED_GAP` と `detail: review 1:` を含む。保証境界フィールドと `schemaVersion` は不変。
- `report is unchanged without reviews`: 空の `reviews` の snapshot で、既存の期待 text（`[GAP-05] NOT_EVALUATED` 等）と一致。

- [ ] **Step 2: 失敗を確認**

Run: `docker exec -u root -w /workspaces/justice flamboyant_chaplygin bun run vitest run tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts`
Expected: FAIL（新ケースのみ）

- [ ] **Step 3: 実装**

- commands: hook 登録の後、`typeof context.event?.subscribe === "function"` のときだけ `AbortController` を作り、`subscribe` 呼出しとイテレーションを fire-and-forget の async 関数内で try/catch する。`isRecord(ev) && ev.type === "session.inbox.enqueued"` のときだけ `sessions.observeInbox(ev.data)`。dispose で既存 registration 解放の前に `abort()`。再購読しない。
- report: LIMITED 経路の `buildGapAnalysis` 引数に `reviews: snapshot.reviews` を追加（`snapshot === null` 経路は変更しない）。
- plugin コメント: Daily Advisory の段落に「`event.subscribe` が利用できる場合、`session.inbox.enqueued` を読み取り専用で購読し GAP-05 の Reviewer 報告観測に使う」を追記。
- 文書: SPEC.md L87 の GAP-05 を「Superpowers Task Reviewer の Spec Compliance 不適合報告の観測（`OBSERVED_GAP / REVIEWER_REPORTED_GAP`）。適合報告は NOT_EVALUATED のまま。Justice の判定ではない」に更新。`docs/usage.md` → `docs/usage.ja.md` の順で表の行を更新し、表の直後に設計 §9 の残存リスク（他 plugin による synthetic metadata 偽装、Reviewer の誤り、DECLARED 関連付け、書式依存、実運用未検証）を箇条書きで追加。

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

```bash
git add src/runtime/daily-advisory-commands.ts src/runtime/daily-advisory-report.ts src/opencode-v2-plugin.ts SPEC.md docs/usage.md docs/usage.ja.md tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts
git commit -m "feat: inbox 購読で GAP-05 の Reviewer 報告観測を Report に配線し文書を更新"
```

## 完了境界

Task 1〜4 で 1 実装増分（1 PR）として完了する。隔離 Host での R01/R02/R09 再確認は Owner 判断の任意項目（設計 §11）。完了後は Human Owner Checkpoint で停止し、Merge・Release・追加レビュー・Issue 更新・後続 Task を自動開始しない。
