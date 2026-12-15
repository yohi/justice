# Review Summary UX & Scope（人間向け Digest）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/justice-review` を Current Session の人間向け Digest に置き換え、`/justice-review-project`（Project All）と `/justice-review-raw`（従来 JSON）を追加する。機械向け `justice_review` と既存の集約・解決意味論は変えない。

**Architecture:** 純粋な `src/core/v2/review-digest.ts` が、1 回の読取で得た記録スナップショットと既存 `aggregateReviews` の結果から、サニタイズ済みの構造化 Digest を作る。`src/runtime/review-digest-view.ts` が I/O と文字列整形を担当する。I/O は `readAllWithIntegrity` を 1 回、`project`、Digest 専用の健全性の組み立てで、`collectHealth` は使わない。既存の Daily Advisory RPC・コマンド表・Native Pager にコマンドを 2 つ足して配線する。

**Tech Stack:** TypeScript、Bun、Vitest、OpenCode V2 Native TUI（`alert` / `confirm` Pager）

**Spec:** `docs/superpowers/specs/2026-12-15-review-summary-ux-design.md`

## Global Constraints

- `src/core/**` は `@opencode-ai/*` / `@opencode/*` を import しない。
- 同一スナップショット: Digest 経路は `readAllWithIntegrity()` を 1 回だけ呼ぶ。`readAll()`・`getLastReadIntegrity()`・`collectHealth()` は使わない。取得できない健全性情報は `UNKNOWN` とし、`OK` に置き換えない。
- 変更しないもの: `src/runtime/justice-tools.ts` 全体（`executeJusticeReviewTool` の出力と解決拒否、`collectHealth`）、`ReviewSummary` / `ReviewSummaryItem` / `ScopeReviewSummary` 型、`state-projection-cache` の検証、ログ Schema、V1 経路、`aggregateReviews` の意味論。
- 集約は全記録で行う。Session で記録を先に絞らない。Finding Identity は `(reviewScope, itemKey)`。
- 帰属: item の `ref.sessionId`（最後に観測した記録の Session）が現在 Session と一致する場合だけ「直接帰属」とする。親子 Session は推測しない。Project All へ暗黙に Fallback しない。
- 上限: Finding 100 件、Scope 別要約 20 Scope、`summary` 200 文字、`location` 120 文字、`reviewScope` 80 文字。
- 説明が取得できないときは `SUMMARY_UNAVAILABLE`、`location` だけ欠損したときは `UNAVAILABLE`。推測・LLM 生成・重大度の再判定はしない。
- 出力 Digest（型と表示）は、raw Session ID・writer ID・itemKey・Evidence Ref・SHA-256・未加工ログ・生 JSON を保持しない。入力の `ReviewDigestTarget` と、出力の `ReviewDigestScopeLabel` は別の型にする。
- 表示文字列の安全化の順序: 型の検証 → 制御文字の除去 → 空白の正規化 → `redactForPersistence` → `sliceCodeUnitsSafe` による切り詰め → 最終確認。安全化できない値は元の値を出さず、固定の UNAVAILABLE 表示にする。既存の redaction は完全な除去を保証しない。
- Fixture はすべて合成値にする。実際の Credential や実利用ログは使わない。
- 新規の Collector・永続化・LLM 呼び出し・検索 UI・独自 Pager・対話 Dialog は作らない。
- 失敗時は fail-open にし、固定文言を返す（例外・パス・生のエラーを表示しない）。
- 表示文言は英語の固定語彙とし、本計画のコピーを正とする。
- 検証コマンドは devcontainer 内で root 実行する: `docker exec -u root -w /workspaces/justice <container> bun run test|typecheck|lint|build`。
- Typecheck の判定は、開始 HEAD と実装後の診断の比較で行う（下の「実行前の準備」と Task 5 Step 2）。報告は、実行状態 `typecheck_run` と比較結果 `typecheck_comparison`（`TYPECHECK_PASS` / `NO_NEW_TYPECHECK_ERRORS` / `NEW_TYPECHECK_ERRORS` / `BASELINE_UNAVAILABLE`、または実装後の実行が不成立なら `NOT_EVALUATED` で検証は `BLOCKED`）に分ける。Typecheck を実行できていない状態を、エラー 0 件や検証成功として報告しない。総件数は補助指標とし、既存エラーの修正は対象外とする。
- git 操作は host 側で行う。Commit は Human Owner の実装承認の範囲内でのみ行う。

## Review Focus

1. **他 Session が書いた解決マーカー**: Current Session の表示で Resolved として数え、Open に戻さない（Task 2 のテスト `keeps resolution written by another session`）。
2. **同一 Scope・同一 itemKey を複数 Session が観測した場合**: 最後に観測した Session だけに帰属させ、二重に数えない（Task 2 `attributes to the latest observing session only`）。
3. **制御文字で分断された Credential 風の値や絶対パス**: 制御文字を除去した後で redaction がかかり、復元された値が表示されない。`reviewScope` も対象（Task 1 `redacts secrets split by control characters`、`sanitizes reviewScope too`）。
4. **Evidence Ref の対応が曖昧な場合**（同じ ref の記録が複数ある、同じ記録内で同じ itemKey が重複する、区切り文字を含む ID でキーが衝突しそうな場合）: 推測せず `SUMMARY_UNAVAILABLE` にする（Task 1 `ambiguous match yields SUMMARY_UNAVAILABLE`、`index keys do not collide`）。
5. **並行する読取で共有 Integrity が書き換わる場合**: Digest はスナップショットに付いた Integrity だけを使う（Task 3 `ignores shared integrity from another read`）。

---

## 実行前の準備（Task 1 の前に 1 回）

- [ ] 開始 HEAD を記録する（`git rev-parse HEAD`、host 側）。
- [ ] Typecheck の基準を取得する。開始 HEAD のまま、devcontainer 内（root、bash）で次の関数を定義し、`tc_capture base` を実行する。結果はリポジトリ外に保存する。git は devcontainer 内で実行しない（HEAD は host 側で記録する）。

```bash
# $1 = base | after。前回の結果は最初に削除し、再利用しない。
tc_capture() {
  out="/tmp/issue463-tc-$1"
  rm -f "$out".*
  date -u +%Y-%m-%dT%H:%M:%SZ > "$out.started"
  bun run typecheck > "$out.raw" 2>&1; echo "$?" > "$out.exit"
  grep -E '^[^ ].*\([0-9]+,[0-9]+\): error TS[0-9]+: ' "$out.raw" > "$out.diag"; echo "$?" > "$out.grep"
  if [ "$(cat "$out.grep")" -le 1 ] \
     && sed -E 's/\(([0-9]+),([0-9]+)\): /(L,C): /' "$out.diag" | sort > "$out.norm"; then
    echo 0 > "$out.extract"
  else
    echo 1 > "$out.extract"
  fi
  wc -l < "$out.diag" | tr -d ' ' > "$out.count"
}
```

実行状態（`typecheck_run`）は、次の表で判定する。今回の実行の結果であることは、開始時に旧ファイルを削除していることと、`.started` と `.exit` が存在することで確認する。

| `typecheck_run` | 条件 | 比較に使えるか |
| --- | --- | --- |
| `RUN_OK_CLEAN` | `exit=0`、`grep=1`（診断 0 件）、`extract=0` | 使える |
| `RUN_WITH_DIAGNOSTICS` | `exit≠0`、`grep=0`、`count>0`、`extract=0` | 使える |
| `NOT_STARTED` | `.exit` がない、または `exit` が 126 か 127（起動不能） | 使えない |
| `RUN_FAILED_UNPARSED` | `exit` が 0・126・127 以外で、`grep=1`（非ゼロ終了なのに診断を抽出できない） | 使えない |
| `EXTRACTION_FAILED` | `grep≥2`、または `extract=1`（抽出処理そのものの失敗） | 使えない |
| `RUN_INCONSISTENT` | `exit=0` なのに `count>0` | 使えない |
| `NOT_RUN` | `tc_capture` を実行していない | 使えない |

基準（base）が「使えない」状態であれば、Task 5 で `BASELINE_UNAVAILABLE` として報告する。

### Task 1: 表示文字列のサニタイズと Finding 説明の取得（core）

**Files:**
- Create: `src/core/v2/review-digest.ts`
- Test: `tests/core/v2/review-digest.test.ts`

**Interfaces:**
- Consumes: `redactForPersistence`, `sliceCodeUnitsSafe`（`src/core/v2/redaction.ts`。`redactForPersistence` は内部で `redactAbsolutePaths` も適用する）、`PersistedLogRecord`, `ReviewItem`（`src/core/v2/observation-model.ts`）、`ReviewSummaryItem`（`src/core/v2/review-types.ts`）
- Produces:
  - `export const REVIEW_DIGEST_LIMITS = { findings: 100, scopes: 20, summaryChars: 200, locationChars: 120, scopeChars: 80 } as const;`
  - `export const SUMMARY_UNAVAILABLE = "SUMMARY_UNAVAILABLE";`
  - `export const LOCATION_UNAVAILABLE = "UNAVAILABLE";`（`reviewScope` など、summary 以外の表示値にも使う）
  - `export function sanitizeDisplayText(value: unknown, maxChars: number): string | undefined` — 安全に表示できない場合は `undefined`（呼び出し側が固定の UNAVAILABLE 表示に置き換える）
  - `export function toDisplayTimestamp(value: unknown): string | undefined` — `Date.parse` で解析できる文字列だけを `toISOString()` で再生成して返す。それ以外は `undefined`
  - `export type ReviewRecordIndex`（不透明な型。内部は ref キー → 記録配列の `ReadonlyMap`）
  - `export function indexReviewRecords(records: readonly PersistedLogRecord[]): ReviewRecordIndex`
  - `export type FindingDescription = { readonly summary: string; readonly location: string; readonly observedAt: string | undefined }`
  - `export function resolveFindingDescription(index: ReviewRecordIndex, reviewScope: string, item: ReviewSummaryItem): FindingDescription`

- [ ] **Step 1: 失敗するテストを書く**

`tests/core/v2/review-digest.test.ts` を作り、`review-aggregator.test.ts` と同じ形の `reviewObserved({ sequence, scope, sessionId?, writerId?, items, ... })` / `reviewItem(itemKey, severity, { summary?, location? })` ヘルパーを書く（sessionId / writerId を引数で変えられるようにする）。テスト:

```ts
describe("sanitizeDisplayText", () => {
  it("strips C0/C1, DEL, ESC sequences, bidi and zero-width controls", () => {
    expect(sanitizeDisplayText("a\u001b[31mb\u0007c\u202Ed\u200Be\u007Ff\u0085g", 200)).toBe("a[31mbcdefg");
  });
  it("collapses whitespace including newlines and tabs", () => {
    expect(sanitizeDisplayText("  a\n\tb   c ", 200)).toBe("a b c");
  });
  it("truncates with an ellipsis within the limit", () => {
    const out = sanitizeDisplayText("x".repeat(500), 200);
    expect(out).toHaveLength(200);
    expect(out?.endsWith("…")).toBe(true);
  });
  it("re-applies redaction for absolute paths", () => {
    expect(sanitizeDisplayText("see /home/alice/secret.ts", 200)).not.toContain("/home/alice");
  });
  it("redacts secrets split by control characters", () => {
    // 合成値のみ。制御文字の除去後に復元される値が redaction される
    const path = sanitizeDisplayText("see /ho\u200Bme/al\u001bice/x.ts", 200);
    expect(path).toContain("[REDACTED_PATH]");
    expect(path).not.toMatch(/home|alice/);
    const cred = sanitizeDisplayText("api_\u0007key=fa\u202Eke-synthetic-value", 200);
    expect(cred).toContain("[REDACTED_CREDENTIAL]");
    expect(cred).not.toContain("fake-synthetic-value");
  });
  it("is idempotent on already-redacted text", () => {
    const once = sanitizeDisplayText("see /home/alice/secret.ts api_key=fake-synthetic-value", 200);
    expect(sanitizeDisplayText(once, 200)).toBe(once);
  });
  it("truncates without producing lone surrogates and drops lone surrogates in input", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
    const out = sanitizeDisplayText("😀".repeat(150), 200);
    expect(out!.length).toBeLessThanOrEqual(200);
    expect(out).not.toMatch(lone);
    expect(sanitizeDisplayText("a\uD800b", 200)).toBe("ab");
  });
  it.each([undefined, null, 1, {}, "", "   ", "\u001b\u0007"])("returns undefined for %p", (v) => {
    expect(sanitizeDisplayText(v, 200)).toBeUndefined();
  });
});

describe("toDisplayTimestamp", () => {
  it("regenerates ISO from a parsable timestamp", () => {
    expect(toDisplayTimestamp("2026-07-15T00:00:01Z")).toBe("2026-07-15T00:00:01.000Z");
  });
  it.each([undefined, 1, "not-a-date", "2026-07-15\u001b[2J"])("returns undefined for %p", (v) => {
    expect(toDisplayTimestamp(v)).toBeUndefined();
  });
});

describe("resolveFindingDescription", () => {
  // item = aggregateReviews(records).byScope.get(scope)!.open[0]
  it("returns sanitized summary/location/observedAt for an exact ref match", ...);   // summary 200, location 120 上限
  it("ambiguous match yields SUMMARY_UNAVAILABLE when two records share the ref", ...);
  it("ambiguous match yields SUMMARY_UNAVAILABLE when one record repeats the itemKey", ...);
  it("yields SUMMARY_UNAVAILABLE when the reviewScope differs from the matched record", ...);
  it("yields SUMMARY_UNAVAILABLE when ref.evidenceId !== itemKey", ...);
  it("does not match an item of the same itemKey in another scope", ...);  // Scope をまたぐ誤対応の防止
  it("index keys do not collide", ...);  // sessionId "a\u0000b"+writerId "c" と sessionId "a"+writerId "b\u0000c" の 2 記録が別キーになる
  it("keeps summary and sets location to UNAVAILABLE when only location is empty", ...);
  it("sanitizes reviewScope too", () => {
    // reviewScope に "\u001b[2J" + "s".repeat(200) を入れた記録で aggregate → 照合が成立し、
    // sanitizeDisplayText(scope, REVIEW_DIGEST_LIMITS.scopeChars) の結果が 80 文字以下で ESC を含まない
  });
});
```

期待値: 一致する場合は `{ summary: <sanitized>, location: <sanitized>, observedAt: toDisplayTimestamp(record.timestamp) }`。不一致の場合は `{ summary: "SUMMARY_UNAVAILABLE", location: "UNAVAILABLE", observedAt: undefined }`。

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `bun run test tests/core/v2/review-digest.test.ts`
Expected: FAIL（module not found）

- [ ] **Step 3: `src/core/v2/review-digest.ts` に上記の関数を実装する**

- `sanitizeDisplayText` の処理順（F-002）:
  1. `typeof value !== "string"` なら `undefined`。
  2. 制御文字と不対サロゲートを除去する。正規表現は CONTROL_RE: `/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu`。これに不対サロゲートの選択肢 `|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]` を加える。`\t\n\r` はこの段階では残す。
  3. `/\s+/gu` を空白 1 個に置き換え、trim する。
  4. `redactForPersistence` を適用する。
  5. 長さが `maxChars` を超える場合は、`sliceCodeUnitsSafe(text, maxChars - 1) + "…"` にする。
  6. 結果が空、または CONTROL_RE に一致する文字が残っていれば `undefined`。
  - ESC の後に続く `[31m` などは文字として残る。テストの期待値もこれに合わせている。
- 索引キー: `JSON.stringify([agentId, sessionId, writerId, sequence])`（区切り文字の連結は使わない）。`kind === "review_observed"` の記録だけを索引に入れる。
- `resolveFindingDescription` が不一致として扱う条件: `ref.kind !== "full"`、`ref.evidenceId !== item.itemKey`、該当する記録が 1 件でない、`record.reviewScope !== reviewScope`、`itemKey` が一致する item が 1 件でない、summary のサニタイズ結果が `undefined`。

- [ ] **Step 4: テストを実行して成功を確認する**

Run: `bun run test tests/core/v2/review-digest.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/v2/review-digest.ts tests/core/v2/review-digest.test.ts
git commit -m "feat(review): Review Digest の表示サニタイズと説明取得を追加"
```

---

### Task 2: Digest Projection（帰属・状態・件数・順序・上限）

**Files:**
- Modify: `src/core/v2/review-digest.ts`
- Test: `tests/core/v2/review-digest.test.ts`

**Interfaces:**
- Consumes: Task 1 の全 export、`ReviewSummary`（`review-types.ts`）
- Produces:

```ts
// 入力専用（Session ID を含む）。出力の ReviewDigest には入れない。
export type ReviewDigestTarget =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "project" };
// 出力専用の Scope 表示値。
export type ReviewDigestScopeLabel = "CURRENT_SESSION" | "PROJECT_ALL";
export type ReviewDigestState =
  | "NO_PROJECT_REVIEW_RECORDS"
  | "NO_SESSION_ATTRIBUTED_OBSERVATION"
  | "SESSION_OBSERVED_NO_OPEN"
  | "PROJECT_OBSERVED_NO_OPEN"
  | "OPEN_FINDINGS_PRESENT";
export type ReviewDigestFinding = {
  readonly severity: "critical" | "major" | "minor";
  readonly reviewScope: string; // sanitized ≤80, or UNAVAILABLE
  readonly summary: string;     // sanitized or SUMMARY_UNAVAILABLE
  readonly location: string;    // sanitized or UNAVAILABLE
  readonly observedAt: string | undefined; // toDisplayTimestamp の結果
};
export type ReviewDigestScopeRow = { readonly reviewScope: string; readonly open: number; readonly resolved: number };
export type ReviewDigest = {
  readonly scope: ReviewDigestScopeLabel;
  readonly state: ReviewDigestState;
  // envelope sessionId が現在 Session の review_observed 記録の最新時刻（session のみ。該当なしは undefined）
  readonly latestSessionObservedAt: string | undefined;
  // Project 全体の review_observed 記録の最新時刻（該当なしは undefined）
  readonly latestProjectObservedAt: string | undefined;
  readonly openTotal: number;
  readonly resolvedTotal: number;
  readonly openBySeverity: { readonly critical: number; readonly major: number; readonly minor: number };
  readonly findings: readonly ReviewDigestFinding[]; // ≤100
  readonly omittedFindings: number;                   // openTotal - findings.length
  readonly otherAttributionOpen: number | undefined;  // session のみ
  readonly scopes: readonly ReviewDigestScopeRow[] | undefined; // project のみ、≤20
  readonly omittedScopes: number;
  readonly itemKeysInMultipleScopes: number;          // 表示対象内
};
export function buildReviewDigest(
  records: readonly PersistedLogRecord[],
  summary: ReviewSummary,
  target: ReviewDigestTarget,
): ReviewDigest;
```

- [ ] **Step 1: 失敗するテストを書く**

各テストは `records` から `aggregateReviews(records)` を作り、`buildReviewDigest(records, summary, target)` を呼ぶ。

```ts
describe("buildReviewDigest", () => {
  it("returns NO_PROJECT_REVIEW_RECORDS when no review_observed exists", ...);           // session/project 両方
  it("returns NO_SESSION_ATTRIBUTED_OBSERVATION with otherAttributionOpen", ...);         // 他 Session に open 2 → otherAttributionOpen === 2、findings は空
  it("returns SESSION_OBSERVED_NO_OPEN when the session wrote only a resolution", ...);   // 現在 Session の記録は resolutionMarkers だけ
  it("returns PROJECT_OBSERVED_NO_OPEN when everything is resolved", ...);
  it("keeps resolution written by another session", () => {
    // S1 seq1: scope "t" item "k" open; S2 seq2: scope "t" resolutionMarkers [{itemKey:"k", resolution:"explicit_marker"}]
    // target session S1 → openTotal 0, resolvedTotal 1, state SESSION_OBSERVED_NO_OPEN
    // target session S2 → resolvedTotal 0（解決を書いた Session には帰属しない）
  });
  it("attributes to the latest observing session only", ...);  // S1 seq1、S2 seq2 が同じ scope/itemKey を観測 → S2 の openTotal 1、S1 の openTotal 0
  it("differs from pre-filtering records by session", () => {
    // 回帰検出: S1 の記録だけを集約すると open だが、本関数では resolved
  });
  it("counts open by state, not by severity arrays", ...);     // critical 1 件が resolved → openBySeverity.critical === 0
  it("orders by severity, reviewScope, observedAt desc, itemKey", ...);
  it("caps findings at 100 and reports omittedFindings", ...); // open 130 → findings 100、omitted 30、openTotal 130
  it("caps project scopes at 20 ordered by open desc then name", ...); // 25 scopes → scopes 20、omittedScopes 5
  it("counts itemKeys appearing in more than one scope", ...);
  it.each([
    [{ kind: "session", sessionId: "session-1" }, "CURRENT_SESSION"],
    [{ kind: "project" }, "PROJECT_ALL"],
  ] as const)("never exposes internal identifiers (%o → %s)", (target, label) => {
    const digest = buildReviewDigest(records, aggregateReviews(records), target);
    expect(digest.scope).toBe(label);
    expect(JSON.stringify(digest)).not.toMatch(/session-1|writer-1|item-key-|"ref"|evidenceId|sequence|"target"|sessionId/);
  });
  it("keeps session and project latest observation times separate", ...);
  // S1 は 00:00:01、S2 は 00:00:05 → target S1: latestSessionObservedAt "…01.000Z"、latestProjectObservedAt "…05.000Z"
  it("reports undefined latest time when timestamps are unparsable or absent", ...);
  it("produces identical output for identical input", ...); // 2 回呼んで toStrictEqual
});
```

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `bun run test tests/core/v2/review-digest.test.ts`
Expected: FAIL（`buildReviewDigest` is not exported）

- [ ] **Step 3: `buildReviewDigest` を実装する**

1. `summary.byScope` を走査し、各 Scope の `open` / `resolved` から `(reviewScope, item, status)` のエントリを作る。
2. target が session の場合は `item.ref.sessionId === sessionId` のエントリだけを残す。
3. state を判定する。
   - `review_observed` 記録が 0 件 → `NO_PROJECT_REVIEW_RECORDS`。
   - session の場合、帰属エントリが 0 件で、かつ envelope の `sessionId` が一致する `review_observed` 記録も 0 件 → `NO_SESSION_ATTRIBUTED_OBSERVATION`。
   - 残りは open の有無で決める。
4. `otherAttributionOpen` は、全 Scope の open 件数から session に帰属する open 件数を引いた値。
5. open の findings は Task 1 の `resolveFindingDescription` で説明を取得してから並べ替え、先頭 100 件を残す。
   - 並べ替えのキー: 重大度の順位、サニタイズ前の `reviewScope`、`observedAt` の降順（`undefined` は最後）、`itemKey`。
   - 文字列比較は `<` / `>` で行う。`localeCompare` は使わない。
6. `reviewScope` の表示値は `sanitizeDisplayText(scope, 80) ?? LOCATION_UNAVAILABLE`（`"UNAVAILABLE"`）。
7. 最新観測時刻は `review_observed` 記録の `toDisplayTimestamp(timestamp)` の最大値（ISO 文字列の比較）。session では envelope の `sessionId` が一致する記録と全記録で別々に求める。project では `latestSessionObservedAt` を `undefined` にする。
8. 出力オブジェクトには入力の `target` や Session ID を入れない。

- [ ] **Step 4: テストを実行して成功を確認する**

Run: `bun run test tests/core/v2/review-digest.test.ts tests/core/v2/review-aggregator.test.ts`
Expected: PASS（aggregator のテストは無変更のまま通る）

- [ ] **Step 5: Commit**

```bash
git add src/core/v2/review-digest.ts tests/core/v2/review-digest.test.ts
git commit -m "feat(review): Current Session/Project の Review Digest Projection を追加"
```

---

### Task 3: Digest View（同一スナップショットでの読取と文字列整形）

**Files:**
- Create: `src/runtime/review-digest-view.ts`
- Test: `tests/runtime/review-digest-view.test.ts`
- 変更しない: `src/runtime/justice-tools.ts`（`collectHealth` は使わない。F-001）

**Interfaces:**
- Consumes: Task 1 の `toDisplayTimestamp`、Task 2 の `buildReviewDigest` / `ReviewDigest` / `ReviewDigestTarget`、`project`（`state-projection.ts`）、`ReadOnlyObservationLog` と `DurableLogSnapshot`
- Produces:

```ts
export type ReviewDigestHealth = {
  readonly recordCount: number;
  readonly shardCount: number;                          // records の agentId/sessionId/writerId の組の数（ID 自体は保持しない）
  readonly integrity: "OK" | "VIOLATION";               // snapshot.integrity のみが根拠
  readonly rotation: "OK" | "DEGRADED" | "UNKNOWN";     // getRotationHealth()。無い・例外・不正値は UNKNOWN
  readonly lastWrite: string | undefined;               // toDisplayTimestamp(getLastSuccessfulWriteAt())。取れなければ undefined
};
export function buildDigestHealth(logReader: ReadOnlyObservationLog, snapshot: DurableLogSnapshot): ReviewDigestHealth; // 例外を投げない
export function formatReviewDigest(digest: ReviewDigest, health: ReviewDigestHealth): string;
export const REVIEW_DIGEST_LOG_READ_FAILED_TEXT: string;
export async function renderReviewDigestText(input: {
  readonly logReader: ReadOnlyObservationLog;
  readonly target: ReviewDigestTarget;
  readonly now?: () => string;
  readonly log?: (level: "warn", message: string) => void;
}): Promise<string>; // 例外を投げない
```

固定コピー（この文言を正とする。`<>` の部分は値に置き換える。取得できない値は `UNKNOWN`）。出力順はこの並びのとおりで、設計 §9 の優先順位 1〜6 に対応する（F-003）:

```text
Justice review digest — scope=CURRENT_SESSION (observations directly attributed to this session only)
Justice review digest — scope=PROJECT_ALL (all review observations in this project)
state=<STATE>
<state sentence>
open=<n> resolved=<n> | open by severity: critical=<n> major=<n> minor=<n>
coverage: does not cover the current Task or parent/child sessions; zero findings here does not mean no problems.
other sessions or unattributed: open=<n> (see /justice-review-project)
PARTIAL: the log snapshot has integrity violations; only the confirmed range is shown and it is not a complete observation.
shown=<n> of open=<n>
omitted=<n> (see /justice-review-raw for the aggregate JSON; it does not include descriptions)
note: <n> itemKey(s) appear in more than one review scope (not necessarily independent findings)
commands: /justice-review /justice-review-project /justice-review-raw
This is a diagnostic of observed review logs, not a formal quality verdict or authorization. No action is required by this summary alone.
log: records=<n> shards=<n> integrity=<OK|VIOLATION> rotation=<OK|DEGRADED|UNKNOWN> lastWrite=<iso|UNKNOWN>
latest review observation: session=<iso|UNKNOWN> project=<iso|UNKNOWN>
latest review observation: project=<iso|UNKNOWN>
scopes (open/resolved), up to 20:
  <scope>: open=<n> resolved=<n>
  ... <n> more scope(s) omitted
```

状態ごとの `<state sentence>`:

| state | 文言 |
| --- | --- |
| `NO_PROJECT_REVIEW_RECORDS` | `No review observations are recorded in this project. Whether findings exist is unknown.` |
| `NO_SESSION_ATTRIBUTED_OBSERVATION` | `No review observation is directly attributed to this session (attribution unknown; observation range limited).` |
| `SESSION_OBSERVED_NO_OPEN` | `No open finding in the observations attributed to this session. This is not a verdict that there are no problems.` |
| `PROJECT_OBSERVED_NO_OPEN` | `No open finding in the observed review records. This is not a verdict that there are no problems.` |
| `OPEN_FINDINGS_PRESENT` | `Open findings are listed below by severity. They do not by themselves require a fix, a stop or another review.` |

Finding のブロック（要約の後。Critical → Major → Minor の順）。既存 Pager は、ブロック全体が 1 ページの予算に収まる場合に限り同じページに保つ。収まらない場合は分割されることがあり、Pager は変更しない:

```text
[CRITICAL] <summary>
  location=<location> scope=<reviewScope> observed=<observedAt|UNKNOWN>
```

`REVIEW_DIGEST_LOG_READ_FAILED_TEXT` の内容:

```text
Justice review digest — state=LOG_READ_FAILED
The review log could not be read. Whether findings exist is unknown.
commands: /justice-review /justice-review-project /justice-review-raw
```

行ごとの出し分け:
- `coverage:` 行、`other sessions` 行、`latest review observation: session=… project=…` 行: session のときだけ出す。
- `latest review observation: project=…` 行、`scopes` の行: project のときだけ出す。
- `PARTIAL` 行: `health.integrity === "VIOLATION"` のときだけ出す。
- `omitted=` 行: `omittedFindings > 0` のときだけ出す。
- `note:` 行: 件数が 1 以上のときだけ出す。

要約部分の行はすべて先頭スペースなしで出す（Pager のブロック分割が既存どおり働く）。

- [ ] **Step 1: 失敗するテストを書く**

Mock の `ReadOnlyObservationLog` を用意する。
- `readAllWithIntegrity`: スナップショットを返す。呼び出し回数を数える。
- `readAll`: 呼ばれたら失敗する `vi.fn`。
- `getLastReadIntegrity`: スナップショットと異なる値を返す `vi.fn`。
- throw させる版も用意する。

```ts
it("reads the snapshot exactly once and never calls readAll", ...);      // readAllWithIntegrity 1 回、readAll 0 回
it("ignores shared integrity from another read", ...);                    // snapshot は OK、getLastReadIntegrity は violation → integrity=OK、PARTIAL なし、getLastReadIntegrity 0 回
it("marks a partial snapshot and never presents it as complete", ...);    // snapshot.integrity.hasIntegrityViolation → integrity=VIOLATION と PARTIAL 行
it("shows UNKNOWN instead of OK when health getters are absent or throw", ...); // rotation=UNKNOWN、lastWrite=UNKNOWN
it("returns LOG_READ_FAILED text when readAllWithIntegrity throws", ...);  // === REVIEW_DIGEST_LOG_READ_FAILED_TEXT、例外文言を含まない
it("prints session-only and project-only lines correctly", ...);
it("prints latest observation times with UNKNOWN when absent", ...);
it("orders blocks critical, major, minor", ...);
it("places priority lines before scope details and findings", () => {
  // 30 scopes × 10 items（3 sessions、重大度混在）の合成ログ。project と session の両方
  const idx = (re: RegExp) => text.search(re);
  expect(idx(/^state=/mu)).toBeLessThan(idx(/^coverage:|^PARTIAL|^shown=/mu));
  expect(idx(/^note: /mu)).toBeLessThan(idx(/^commands:/mu));   // itemKey 注記は要約部分（Scope 別詳細より前）
  expect(idx(/^commands:/mu)).toBeLessThan(idx(/^log:/mu));
  expect(idx(/^latest review observation:/mu)).toBeLessThan(idx(/^scopes |^\[(CRITICAL|MAJOR|MINOR)\]/mu));
});
it("keeps a finding block together when it fits the page budget", () => {
  // 既存 Pager の契約どおり、収まる場合だけ同じページに保たれることを確認する（収まらない場合の分割は許容）
  const pages = paginateForDialog(text, 100, 30);
  // 合成 Finding は 2 行で 100×30 に収まるため、見出し行でページが終わらない
  for (const page of pages) expect(page.trimEnd().split("\n").at(-1)).not.toMatch(/^\[(CRITICAL|MAJOR|MINOR)\]/u);
});
it.each([[100, 30], [80, 15], [60, 10]])("keeps state on the first page at budget %i×%i", (w, h) => {
  const pages = paginateForDialog(text, w, h);
  expect(pages[0]).toMatch(/state=OPEN_FINDINGS_PRESENT/);
});
it("shows counts, commands and log on the first page at 100×30", () => {
  const pages = paginateForDialog(text, 100, 30);
  expect(pages[0]).toMatch(/shown=100 of open=300/);
  expect(pages[0]).toMatch(/commands: \/justice-review/);
  expect(pages[0]).toMatch(/^log: /mu);
  expect(text.match(/^\[(CRITICAL|MAJOR|MINOR)\]/gmu)).toHaveLength(100);
});
it("is deterministic for identical input", ...);  // 同じ Mock で 2 回 render して完全一致（now は固定）
```

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `bun run test tests/runtime/review-digest-view.test.ts`
Expected: FAIL（module not found）

- [ ] **Step 3: `review-digest-view.ts` を実装する**

- `renderReviewDigestText` の流れ:
  1. `const snapshot = await logReader.readAllWithIntegrity()` を 1 回だけ呼ぶ。
  2. `project(snapshot.records, now())` を適用する。
  3. `buildReviewDigest(snapshot.records, state.reviewSummary, target)` を呼ぶ。
  4. `buildDigestHealth(logReader, snapshot)` を呼ぶ。
  5. `formatReviewDigest` で文字列にする。
- 1〜3 の例外はすべて捕捉して `REVIEW_DIGEST_LOG_READ_FAILED_TEXT` を返す。`log` があれば固定文言 `"[Justice] review digest unavailable"` で warn を送る（例外オブジェクトは渡さない）。`log` 自体の失敗は握りつぶす。
- `buildDigestHealth` は getter ごとに try/catch し、取れない値は `UNKNOWN` / `undefined` にする。`getLastReadIntegrity` は呼ばない。

- [ ] **Step 4: テストを実行して成功を確認する**

Run: `bun run test tests/runtime/review-digest-view.test.ts tests/runtime/justice-review-tool.test.ts`
Expected: PASS（`justice-review-tool.test.ts` は無変更のまま通る）

- [ ] **Step 5: Commit**

```bash
git add src/runtime/review-digest-view.ts tests/runtime/review-digest-view.test.ts
git commit -m "feat(review): Review Digest の表示整形と単一スナップショット読取を追加"
```

---

### Task 4: コマンド・RPC・Native TUI・Server への配線と互換性

**Files:**
- Modify: `src/runtime/advisory-rpc.ts`（`ADVISORY_COMMAND_NAMES`）
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryCommandDeps.reviewSummary` の型と `handlerTable`）
- Modify: `src/runtime/advisory-tui.ts`（`COMMANDS`、`NO_TARGET_TEXT`）
- Modify: `src/opencode-v2-plugin.ts`（`registerDailyAdvisory` の `reviewSummary`）
- Test: `tests/runtime/advisory-rpc.test.ts`、`tests/runtime/daily-advisory-commands.test.ts`、`tests/runtime/advisory-tui.test.ts`、`tests/integration/opencode-v2-advisory-wiring.test.ts`、`tests/integration/opencode-v2-daily-advisory.test.ts`

**Interfaces:**
- Consumes: Task 3 の `renderReviewDigestText`
- Produces:
  - `export type ReviewSummaryView = "session" | "project" | "raw";`（`daily-advisory-commands.ts`）
  - `reviewSummary: (sessionId: string, view: ReviewSummaryView) => Promise<string>`
  - `ADVISORY_COMMAND_NAMES = ["justice-on", "justice-off", "justice-status", "justice-report", "justice-review", "justice-review-project", "justice-review-raw"]`

TUI の `COMMANDS` に追加・変更する項目（presentation はすべて `"dialog"`）:

| name | title | description |
| --- | --- | --- |
| `justice-review` | `Justice: Review digest (current session)` | `Show the review digest for observations directly attributed to this session (read-only, advisory only)` |
| `justice-review-project` | `Justice: Review digest (project)` | `Show the review digest for all review observations in this project (read-only, advisory only)` |
| `justice-review-raw` | `Justice: Review raw (Project All, machine JSON, no descriptions)` | `Show the existing aggregate review JSON (read-only, compatibility view)` |

`NO_TARGET_TEXT` に追加する 2 件は、既存の `justice-review` と同じ文言にする。

- [ ] **Step 1: 失敗するテストを書く・既存テストを更新する**

- `advisory-rpc.test.ts`: 新しい 2 名が enum に含まれて受理されること。未知の名前は従来どおり拒否されること。
- `daily-advisory-commands.test.ts`:
  - 既存の `"justice-review shows the review summary"` を `reviewSummary` が `(sessionId, "session")` で呼ばれる検証に更新する。
  - `justice-review-project` が `"project"`、`justice-review-raw` が `"raw"` で呼ばれるテストを追加する。
  - Session/Location の拒否・Busy 制御が新コマンドにも適用されることを、既存の `it.each` に名前を足して確認する。
- `advisory-tui.test.ts`: 既存の `it.each([... "justice-review" ...])` 3 か所に新しい 2 名を追加する。登録コマンド一覧が 7 件で、title が上の表どおりであることを確認する。
- `opencode-v2-advisory-wiring.test.ts:55`: ループ対象に 2 名を追加する。
- `opencode-v2-daily-advisory.test.ts`（Server 経由で Mock 記録を使う）:
  - `justice-review`（Session のテスト）: 応答の 1 行目が Task 3 の固定コピー `Justice review digest — scope=CURRENT_SESSION (observations directly attributed to this session only)` と完全に一致すること。`scope=PROJECT_ALL` を含まないこと。`"ref"` / `sha256` / 現在 Session と他 Session の ID を含まないこと。
  - `justice-review-project`（Project のテスト）: 応答の 1 行目が `Justice review digest — scope=PROJECT_ALL (all review observations in this project)` と完全に一致すること。`scope=CURRENT_SESSION` を含まないこと。`"ref"` / `sha256` / Session ID を含まないこと。
  - 読取失敗時は、両コマンドとも `REVIEW_DIGEST_LOG_READ_FAILED_TEXT` と完全に一致すること（1 行目は `Justice review digest — state=LOG_READ_FAILED`）。
  - `justice-review-raw` の応答が、同じ記録に対する `executeJusticeReviewTool({ args: {} })` の出力と完全に一致すること。
  - Justice が未初期化のときは 3 コマンドとも `ADVISORY_REVIEW_UNAVAILABLE` を返すこと。

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `bun run test tests/runtime/advisory-rpc.test.ts tests/runtime/daily-advisory-commands.test.ts tests/runtime/advisory-tui.test.ts tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`
Expected: FAIL（新コマンドが未定義、`reviewSummary` の引数不一致）

- [ ] **Step 3: 配線を実装する**

- `handlerTable` に 3 つのエントリ（`"session"` / `"project"` / `"raw"`）を置く。
- `opencode-v2-plugin.ts` の `reviewSummary(sessionId, view)`:
  - `"raw"` は既存のコード（`executeJusticeReviewTool({ args: {} })` と `isErrorContent` のフォールバック）をそのまま使う。
  - `"session"` は `renderReviewDigestText({ logReader, target: { kind: "session", sessionId }, log })`。
  - `"project"` は `renderReviewDigestText({ logReader, target: { kind: "project" }, log })`。
  - Justice が `null` なら 3 つとも `ADVISORY_REVIEW_UNAVAILABLE` を返す。
- `daily-advisory-commands.ts:415` の status note 文言は変更しない（既存テストと語彙の互換のため）。

- [ ] **Step 4: テストを実行して成功を確認し、機械向け Tool の回帰を確認する**

Run: `bun run test tests/runtime tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts tests/core/v2`
Expected: PASS（`justice-review-tool.test.ts`、`state-projection-review.test.ts`、cache 関連が無変更のまま通る）

Run（host）: `git diff --exit-code <開始 HEAD> -- src/runtime/justice-tools.ts src/core/v2/review-types.ts src/core/v2/review-aggregator.ts src/runtime/state-projection-cache.ts src/core/v2/observation-model.ts`
Expected: 差分なし（exit 0）。機械向け Tool・型・キャッシュ・ログ Schema が無変更であることの確認。

- [ ] **Step 5: Commit**

```bash
git add src/runtime/advisory-rpc.ts src/runtime/daily-advisory-commands.ts src/runtime/advisory-tui.ts src/opencode-v2-plugin.ts tests/runtime tests/integration
git commit -m "feat(review): /justice-review を Digest 化し project/raw コマンドを追加"
```

---

### Task 5: 利用ガイドの更新、全体検証、隔離 Native TUI での代表検証

**Files:**
- Modify: `docs/usage.md`（`## Review summary` 節と Daily Advisory のコマンド一覧）
- Modify: `docs/usage.ja.md`（同じ節。英語版の後で更新する）
- Modify: `docs/operations.md`（`/justice-review` を参照している箇所がある場合のみ）
- Modify: `SPEC.md`（Daily Advisory のコマンド一覧に 2 名を追加し、Digest が診断であり Gate ではないことを 1 文で書く。該当箇所がある場合のみ）
- Create: `docs/reports/2026-12-15-review-summary-ux-native-verification.md`

**Interfaces:**
- Consumes: Task 4 のコマンド名・title・固定コピー

- [ ] **Step 1: ドキュメントを更新する**

`Review summary` 節に次を記載する。
- 3 コマンドの用途。
- Current Session の意味: 最後に観測した記録の Session に帰属する。Task や親子 Session は網羅しない。0 件は問題なしを意味しない。
- 6 つの state の読み方。
- 上限（100 件・20 Scope・文字数）。
- Raw は説明を含まない互換経路であること。
- これは正式判定・認可ではなく、Finding があっても修正・停止・追加レビューは要求しないこと。

`markdownlint-cli2` に従う。

- [ ] **Step 2: 全体検証を実行する**

Run（devcontainer 内、root）: `bun run test`、`bun run lint`、`bun run build`
Expected: test・lint・build は 0 errors。件数と出力の要約を報告に記録する。

Typecheck（F-005）: 「実行前の準備」と同じ環境・同じ依存関係で実行し、基準と比較する。

```bash
tc_capture after   # 「実行前の準備」で定義した関数
# 比較は base と after の両方の typecheck_run が「使える」場合だけ行う
comm -13 /tmp/issue463-tc-base.norm /tmp/issue463-tc-after.norm   # 新しい診断
comm -23 /tmp/issue463-tc-base.norm /tmp/issue463-tc-after.norm   # 消えた診断
```

- 比較のキーは「ファイル・エラーコード・診断内容」で、行と列は `(L,C)` に正規化している。正規化後に一致するものは、行番号の移動による見かけ上の差分として扱う。`sort` は重複を残し、`comm` は重複を件数込みで比較する。新しい診断が出た場合は、raw 出力の位置で内容を確認する。
- 報告では、実行状態の `typecheck_run`（base と after）と、比較結果の `typecheck_comparison` を別のフィールドに分ける。
- `typecheck_comparison` は、次の順に最初に当たったものとする。
  1. after が「使えない」状態 → `NOT_EVALUATED`。Typecheck の検証は `BLOCKED`（検証失敗）とし、`TYPECHECK_PASS` や `NO_NEW_TYPECHECK_ERRORS` にはしない。
  2. after が `RUN_OK_CLEAN` → `TYPECHECK_PASS`（正常終了かつ診断 0 件の場合だけ）。
  3. base が「使えない」状態 → `BASELINE_UNAVAILABLE`。
  4. `comm -13` が空でない → `NEW_TYPECHECK_ERRORS`（Task の不備として修正する）。
  5. それ以外 → `NO_NEW_TYPECHECK_ERRORS`（有効な base と有効な after を比較できた場合だけ）。
- 総件数（`.count`）は補助指標として併記する。既存エラーの修正はしない。

- [ ] **Step 3: 隔離 Native TUI で代表検証する**

- 優先対象は**隔離した OpenCode 2.5.1** の Native TUI とする（F-004）。2.3.2 は後方互換の確認対象とし、既存の回帰テストで確認する。両バージョンでの全面的な実機検証は必須にしない。
- 隔離起動の手順は既存の手順（auto-memory `justice-opencode-v2-isolated-host`、2.3.2 で確立）を 2.5.1 に適用する。安全な隔離環境を用意できない場合は、該当項目を `NOT_RUN` または `BLOCKED` とする。通常稼働の Host の停止・再起動・設定変更はしない。
- 証拠は次の 4 種に分けて記録する。

  | 区分 | 内容 | 実 LLM Request |
  | --- | --- | --- |
  | E1 合成ログでの表示・操作 | 合成ログ（30 Scope × 10 item、3 Session、他 Session が解決マーカーを書いた item を含む）を隔離環境に置き、下の 1〜6 を確認する | 不要 |
  | E2 実際の Review 観測記録の Session 帰属 | 隔離環境で生成された実際の `review_observed` 記録の `sessionId` が、どの Session か | 必要 |
  | E3 Native Agent によるレビュー実行の観測 | レビュー担当 Agent の実行が観測されること | 必要 |
  | E4 Current Session への帰属の成立 | E2 の記録が現在 Session に帰属し、`/justice-review` に表示されること | 必要 |

  E1 で確認する項目:
  1. `/justice-review` で、要約（state・件数・`shown=`・コマンド案内）が Finding より前に表示され、`Next` で Finding に到達できる。実 Host の画面サイズで要約が何ページにまたがったかを記録する（1 ページに収まることは要件にしない）。
  2. `/justice-review-project` に Scope 別要約が出る。
  3. `/justice-review-raw` が従来の JSON を表示する。
  4. Session 未選択時に No-target 文言が出る。
  5. RPC エラー時に固定文言が出る。
  6. 表示が体感的に遅くない（所要時間を記録する）。
- E2〜E4 は実 LLM Request を伴うため、**Human Owner の別途承認を得てから**行う。承認がなければ `NOT_RUN` とする。
- 合成ログ（E1）だけで、実際の Session 帰属（E2・E4）を PASS にしない。
- E4 の結果による扱い:
  - 実際の記録で帰属が成立しないことを確認した場合（観測された失敗）: 設計 §14 に従い、Current Session 機能だけを HOLD として報告する。Project All と Raw の実装・評価は継続する。
  - 未実施（`NOT_RUN` / `BLOCKED`）の場合: HOLD にはせず、未確認として報告し、Owner の判断に委ねる。

- [ ] **Step 4: 検証報告を書く**

`docs/reports/2026-12-15-review-summary-ux-native-verification.md` に、E1〜E4 の各項目を **実施して成功 / 未実施（NOT_RUN・BLOCKED）/ 未観測 / 観測された失敗** に分けて記録する。Typecheck の判定（F-005 の 4 値）、Host バージョン、手順、ページ数、所要時間を含める。絶対パス・Session ID・資格情報は書かない。

- [ ] **Step 5: Commit**

```bash
git add docs/usage.md docs/usage.ja.md docs/operations.md SPEC.md docs/reports/2026-12-15-review-summary-ux-native-verification.md
git commit -m "docs(review): Review Digest の利用ガイドと Native 検証報告を追加"
```

---

## 設計との対応

| 設計 | Task |
| --- | --- |
| §5 コマンド / Raw 互換 / Scope 個別選択は対象外 | 4 |
| §6 全記録での集約、同一スナップショット（L-1、F-001） | 2, 3 |
| §7 帰属・状態コード（L-2）・健全性の 3 区分（F-001）・最新観測時刻（F-003） | 2, 3 |
| §8 説明取得・安全な表示（L-1、F-002） | 1, 2 |
| §9 表示の優先順位・順序・上限（L-3、F-003） | 2, 3 |
| §11 検証（F-004 の Host と証拠区分、F-005 の Typecheck 判定） | 1〜5、実行前の準備 |
| §12 ドキュメント | 5 |
| §14 機能別の停止条件（L-4、F-004） | 5 |
