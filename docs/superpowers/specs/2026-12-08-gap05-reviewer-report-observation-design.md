# GAP-05 Reviewer Report Observation 設計

状態: **D-G5-01–08 採択済み。設計完了。実装は未承認。**
基準: Justice `v6.6.0` / `6950b75c226373eeaab7410a5decc7eeb2585449`、固定 OpenCode 2.3.2 / Superpowers 7.0.2
関連: Issue #413、Daily Advisory report v3、GAP-03/04 設計、Daily Worktree Scope Observation 設計
改訂: 2026-12-08 限定是正 F-001〜F-004（相関状態遷移、購読 Lifecycle、判定優先順位・details 上限・fence 境界、fixture 互換）。D-G5-01〜08 は不変。

## 1. 目的

Superpowers の subagent-driven-development（SDD）は、Task ごとに Task Reviewer を dispatch し、`### Spec Compliance` 節で仕様適合の判定を返させる。Justice はこの **既存レビューの結果を観測証拠として取得** し、Reviewer が仕様不適合を報告した事実を GAP-05 に表示する。

Justice 自身は意味的適合性を判定・証明しない。表示するのは「Daily ON の Session が自ら dispatch した Reviewer から、Host がこの判定を含む報告を配送した」という観測だけである。Reviewer は LLM であり、報告の真正性・妥当性・その後の解決状況は保証しない。

この文書は製品コード・テストコードの変更、ブランチ作成、コミット、push、Issue/PR 作業、リリースを承認しない。

## 2. 採択済みの決定

| 決定 | 内容 |
|---|---|
| D-G5-01 | 案 A（公開 event 観測 + 親 Session 自身の subagent 呼出し相関 + 非対称判定）を採択。案 B（brief ファイル読込みによる derived 関連付け）は DEFERRED、案 C（context hook 経路）は NOT_SELECTED。 |
| D-G5-02 | 取得経路は公開 `context.event.subscribe()` の `session.inbox.enqueued`（`item.type="synthetic"`）。Private API、HTTP Session API、context hook は使わない。 |
| D-G5-03 | 呼出しと結果の相関は、親 Session の `subagent` ツール `execute.after` が返す子 Session ID と、synthetic `metadata.childID` の一致に限定する。子 Session 自体は観測しない（P1/P3 非依存）。 |
| D-G5-04 | 判定: 明確な Spec Compliance 不適合報告 → `OBSERVED_GAP / REVIEWER_REPORTED_GAP`。適合報告のみ・確認不能報告・結果なし・帰属不明・失敗・未完了 → `NOT_EVALUATED`。 |
| D-G5-05 | ✅ を PASS・適合保証・`OBSERVED_CONSISTENT` に昇格しない。`OBSERVED_GAP` も「Reviewer による不適合報告の観測」であり欠陥の独立証明ではないと明示する。 |
| D-G5-06 | Code Quality（`**Task quality:**`、Strengths、Issues 節）は一切読まず、判定に使わない。 |
| D-G5-07 | Task・Plan との関連付けは DECLARED に限定（description と prompt 内 brief パス）。brief ファイルは読まない。 |
| D-G5-08 | 追加 LLM Request、独自 Reviewer、強制 Review Gate、Review 自動再実行、是正・再レビュー循環は導入しない。 |

## 3. 不変条件と対象外

- Native First / Superpowers First / Advisory Only / Default OFF。Daily OFF の Session では何も保持しない。
- 保証境界 `formalVerdict=UNKNOWN / ownerAuthorityStatus=NOT_PROVEN / coverageCompleteness=NOT_ESTABLISHED / trustLevel=OBSERVED / taskBoundary=UNKNOWN` を維持。
- P1/P3 DEFERRED、Strict / Production HOLD。Daily Assurance（Strict）経路は変更しない。
- Report `schemaVersion` は `justice-daily-advisory-report-v3` のまま。`GapEntry` 型、`GapClassification` 語彙、`evidenceStatus` 語彙は変更しない（新しい `reasonCode` 値と `details` 行のみ追加）。
- Session への書込み（prompt、synthetic）、Host 設定変更、追加の永続化は行わない。保持はメモリ内、Epoch 単位。
- 既存 GAP-01〜04、RED/GREEN、ChangeSet、Scope、`gitWorktreeScope`、reasons の意味と値は変更しない。子 Session のツール活動による `FOREIGN_ACTIVITY` も従来どおり（本機能は親 Session の証拠だけを使い、この reason を解消しない）。
- 対象外: 子 Session の RED/GREEN・変更帰属（P1）、re-review（`Re-review Task N fix round R`）や final whole-branch review の判定、brief/report/diff ファイルの読込み、Reviewer 本文の要約表示。

## 4. 観測済みの Host 事実（2026-12-08 Spike）

隔離 OpenCode 2.3.2 実 Host + Mock Provider、実 LLM なしで確認。ソースは `anomalyco/opencode@v2.3.2`。

| 事実 | 根拠 |
|---|---|
| ツール名は `subagent`（`task` は存在しない）。常に background 実行。 | ソース `packages/core/src/tool/plugin/subagent.ts`、実機 |
| `execute.before/after` の入力: `{tool, sessionID, agent, messageID, id, input}`。呼出し ID は `id`。`input = {agent, description, prompt, model?, sessionID?}`。 | 実機 |
| `execute.after.result.output = {sessionID: <child>, status: "running", output: <定型文>}`。本文は含まれない。 | 実機 |
| 子が idle になると Host が親に synthetic を配送。`session.inbox.enqueued` の `data = {sessionID: <parent>, inboxID, item: {type: "synthetic", payload: {text, description, metadata: {source: "subagent", childID, agent, state}}, delivery}}`。 | 実機、ソース `session/subagent-completion.ts` |
| `text = <subagent sessionID="<child>" state="<s>" description="<d>">\n<body>\n</subagent>`。 | 実機 |
| 子失敗: `metadata.state = "error"`、body はエラー文。 | 実機 |
| キャンセル: `metadata.state = "cancelled"`。 | ソースのみ（未実行） |
| background 作業残存時: text の `state="running"`、body 末尾に `\n\nBackground work still running:\n…`、ただし `metadata.state = "completed"`。 | ソースのみ（未実行） |
| 本文なし: body = `Subagent completed without a text response.` | ソースのみ |
| `sessionID` 指定の follow-up で同じ子に再 prompt でき、ラウンドごとに配送される。 | ソースのみ |
| `session.synthetic` イベントは plugin の購読に流れない。 | 実機 |
| shell 出力に同じ `<subagent …>` 文字列を出しても tool 結果として届き、synthetic ではなく metadata もない。 | 実機 |
| `SubscribeOptions = {types?, signal?, onActivity?}`。 | ソース `packages/client/src/shared-events.ts` |

未検証: 実 Superpowers controller が OpenCode 上でテンプレート通りの description/prompt を書くか（実 LLM 未実行）、Native TUI 上の Daily ON Session での受入。

## 5. 構成

共通 Collector は新設しない。既存 Daily Advisory の 3 層にそれぞれ最小の追加を行う。

| 層 | ファイル | 追加 |
|---|---|---|
| Pure Core | `src/core/daily-advisory/review.ts`（新規） | prompt 分類、synthetic 配送の判定（§6.3 の優先順位）、Spec Compliance 判定抽出。I/O なし、`@opencode-ai/*` / `@opencode/*` import なし。fence 判定は既存 `advancePlanFence`（`src/core/daily-advisory/classify.ts`）を再利用する。 |
| Pure Core | `src/core/daily-advisory/gap.ts` | `ReviewEvidence` 型と空値 `EMPTY_REVIEW_EVIDENCE`、`GapInput.reviews?` を受けて GAP-05 エントリを生成。 |
| Runtime | `src/runtime/daily-advisory-session.ts` | 観測 Lifecycle（§8.1）、Epoch 状態に subagent 呼出し表・子結合表・pending・採用 Review・既読 inboxID・カウンタを追加。`observeInbox(data)` と `setReviewObservation(mode)` を追加。`EpochSnapshot.reviews`（必須）を追加。 |
| Runtime | `src/runtime/daily-advisory-commands.ts` | `AdvisoryServiceContext.event?` を任意で受け、購読開始の成否で Lifecycle を遷移させ、`session.inbox.enqueued` の `data` を `sessions.observeInbox` に渡す。dispose で `AbortController.abort()`。 |
| Runtime | `src/runtime/daily-advisory-report.ts` | LIMITED 経路で `snapshot.reviews` を `buildGapAnalysis` に渡す。 |
| Entry | `src/opencode-v2-plugin.ts` | **説明コメントのみ**。`advisoryContextOf` は既に context 全体を `AdvisoryServiceContext` として渡しているため、`event.subscribe` の有無は commands 側で判定する。context adapter は新設しない。 |

RPC、TUI、dialog pager は変更しない（GAP の描画は既存の汎用 `details` 行描画を使う）。

## 6. 判定規則

以下の規則は観測 Lifecycle が `ACTIVE` のときだけ適用する（§8.1）。`DISABLED` では呼出し表・カウンタを一切更新しない。

### 6.1 subagent 呼出しの分類（`execute.before`、親 Session）

親 Session が Daily ON で、`tool === "subagent"` の `execute.before` を受けたとき、その呼出し `id` を呼出し表に `PENDING_AFTER` として登録し、`input` から次だけを抽出して保持する。prompt・description の全文は保持しない。Review 以外の呼出しも登録するのは、実装者などの配送を「帰属不明」と誤計上せず黙って破棄するためである。

- `followUp`: `input.sessionID` が非空文字列。follow-up は Review 判定の採用対象にしない（`specReview = false`）。
- `specReview`: `followUp` が偽で、prompt に、トリム後に正確に `## Part 1: Spec Compliance` と一致する行が 1 行以上ある。偽なら Review 呼出しとして扱わない（実装者報告、re-review、その他の subagent は対象外）。
- `declaredTask`: description がトリム後に `^Review Task (\d{1,4}) \(spec \+ quality\)$` に一致すればその番号。
- `declaredPlan`: prompt 内の最初の `\.superpowers/sdd/([A-Za-z0-9._-]{1,128})/task-(\d{1,4})-brief\.md` の plan 名とタスク番号。
- description のタスク番号と brief パスのタスク番号が両方あり不一致なら `declaredTask = UNKNOWN`（曖昧）。
- prompt が文字列でない、または 262,144 文字を超える場合は `specReview = false`。
- **重複 BEFORE**: 同じ Epoch で既に登録済みの `id` への BEFORE は無視し、確定済み情報を上書きしない。
- **follow-up BEFORE の影響**: `followUp` の BEFORE で、`input.sessionID` の子結合が `AWAITING`（初回配送が未採用）なら、配送ラウンドを一意に特定できないためその子結合を `AMBIGUOUS` にする（Review 呼出しなら `ambiguous` +1）。子結合が `ADOPTED` / `CLOSED` なら変更しない（採用済み Review は取り消さない）。未結合なら何もしない。

### 6.2 呼出しと子 Session の結合（`execute.after`、親 Session）

`PENDING_AFTER` の呼出しに対する **最初の** AFTER だけを処理する。AFTER が BEFORE なし、または既に処理済みの呼出しに来た場合は無視する（重複 AFTER は確定済み情報を上書きしない）。

AFTER で、payload 最上位の `status === "completed"`（2026-12-08 実機確認）かつ `result.output.sessionID`（文字列）と `result.output.status === "running"` がそろった場合だけ子 ID を得る。そろわなければ呼出しを `CLOSED` にする（結合なし）。

子 ID を得た後の扱い:

| 呼出し | 子結合の現状 | 結果 |
|---|---|---|
| 初回（`followUp` 偽） | 未結合 | 子結合を作成し `AWAITING`、所有呼出し = この呼出し。pending に同じ子 ID があれば §6.4 で解消。 |
| 初回 | 既に別呼出しが所有（状態問わず） | Host 契約上は起きない（`sessionID` なしの `subagent` は必ず新しい子を作る）。子結合を `AMBIGUOUS` にし、以後その子の配送を採用しない。子結合が `ADOPTED` 以外の場合、`ambiguous` はこの衝突につき最大 1 回だけ、衝突で Review 呼出しが失われるときに限り +1 する（既存結合が `AWAITING` で所有呼出しが Review、または今回の呼出しが Review のとき。計上済みの `CLOSED` / `AMBIGUOUS` の Review 子は再計上しない。不完全原因は記録しない）。子結合が `ADOPTED` の場合に限り、**採用済み Review は取り消さず保持し**、不完全原因 `CORRELATION_CONFLICT` を記録する（`ambiguous` は増やさない）。 |
| follow-up | 子 ID が `input.sessionID` と一致 | 子結合は BEFORE 時の規則（§6.1）以外で変更しない。 |
| follow-up | 子 ID が `input.sessionID` と不一致 | 異常として呼出しを `CLOSED`。子結合は変更しない。 |

### 6.3 配送の処理（`session.inbox.enqueued`）

Runtime（`observeInbox`）は次の順で処理する。前段で除外された配送は後段に進まない。

1. `data` が object、`data.sessionID` と `data.inboxID` が文字列、`data.item` が object。満たさなければ黙って無視。
2. Lifecycle が `ACTIVE`、かつ `data.sessionID` が Daily ON で現在の Epoch 状態がある。満たさなければ黙って無視。
3. `parseSubagentDelivery(data.item)`（Pure、下記）が `null`（subagent synthetic ではない）なら黙って無視。
4. `data.inboxID` が既読なら黙って無視（再送の二重採用防止、カウントしない）。既読集合が上限に達していれば、不完全原因 `LIMIT` を記録して無視。それ以外は既読に追加。
5. 子 ID で子結合を引き、§6.3.1 の相関処理へ。

`parseSubagentDelivery`（Pure）の優先順位:

1. 構造: `item.type === "synthetic"`、`item.payload` が object、`payload.metadata` が配列でない object、`metadata.source === "subagent"`、`metadata.childID` が非空文字列。満たさなければ `null`。
2. `metadata.state !== "completed"`（`error` / `cancelled` / その他）→ `FAILED_OR_INCOMPLETE`。
3. `payload.text` が文字列でない → `UNPARSEABLE`。65,536 文字超 → `OBSERVATION_LIMIT`。
4. wrapper: `\r\n` を `\n` とみなして行分割し、1 行目が `^<subagent sessionID="([^"]*)" state="([^"]*)" description=".*">$`、最終行が `</subagent>`。満たさなければ `UNPARSEABLE`。
5. wrapper の sessionID が `metadata.childID` と不一致 → `UNPARSEABLE`。
6. wrapper の state が `running` → `FAILED_OR_INCOMPLETE`（既知の background work 形式。`metadata.state` は `completed` のまま届く）。`completed` 以外のその他 → `UNPARSEABLE`。
7. body に `\n\nBackground work still running:\n` を含む → `FAILED_OR_INCOMPLETE`（防御的判定）。
8. body が `Subagent completed without a text response.` → `NO_TEXT`。
9. `extractSpecVerdict(body)`（§6.5）→ `VERDICT`。

#### 6.3.1 相関処理

| 子結合 | 処理 | カウンタ |
|---|---|---|
| なし | pending へ（§6.4） | — |
| 所有呼出しが Review でない | 子結合を `CLOSED`（以後の配送も黙って破棄） | なし |
| `AWAITING`（Review） | 判定を適用し、子結合を `ADOPTED` または `CLOSED` にする（下表） | 下表 |
| `ADOPTED` / `CLOSED`（Review） | 採用しない（follow-up ラウンドの配送もここに来る） | `lateOrDuplicate` +1 |
| `AMBIGUOUS` | 採用しない | なし（`AMBIGUOUS` 化の時点、すなわち §6.1 / §6.2 の衝突イベントで最大 1 回だけ計上済み） |

判定の適用:

| 判定 | 子結合 | カウンタ |
|---|---|---|
| `VERDICT` で `ISSUES_REPORTED` / `COMPLIANT_REPORTED` / `CANNOT_VERIFY_REPORTED` | `ADOPTED`（採用 Review に追加。採用上限到達時は `CLOSED` と不完全原因 `LIMIT`） | — |
| `VERDICT` で `AMBIGUOUS` | `CLOSED` | `ambiguous` +1 |
| `VERDICT` で `NO_SECTION` / `NO_VERDICT`、または `NO_TEXT` | `CLOSED` | `noVerdict` +1 |
| `FAILED_OR_INCOMPLETE` | `CLOSED` | `failedOrIncomplete` +1 |
| `UNPARSEABLE` | `CLOSED` | `ambiguous` +1 |
| `OBSERVATION_LIMIT` | `CLOSED` | `limit` +1 |

1 つの初回 Review 呼出しにつき採用は最大 1 判定。

### 6.4 pending（配送が AFTER より先に届いた場合）

配送が AFTER より先に届く可能性は実機で観測されていないが排除されていない。

- 未結合の子 ID への配送は、Pure 判定結果だけ（本文は保持しない）を子 ID をキーに pending へ置く。
- 同じ子 ID の pending が既にある場合（異なる inboxID の配送）は **上書きしない**。その pending を `conflict` とし、どちらも採用しない。
- pending が上限に達している場合は保持せず、`unattributed` +1、不完全原因 `LIMIT`。
- 後続 AFTER がその子 ID を結合したら pending から削除し、所有呼出しが Review でなければ黙って破棄、`conflict` なら子結合を `AMBIGUOUS` にして `ambiguous` +1、それ以外は §6.3.1 の `AWAITING` として判定を適用する。
- Snapshot 時に残っている pending は件数を `unattributed` に加算して見せる（状態は変えない）。
- Lifecycle が `STOPPED` になった時点で残っている pending は解消不能として件数を `unattributed` に確定加算し、削除する。
- OFF / 再 ON で Epoch 状態ごと破棄する。

### 6.5 Spec Compliance 判定の抽出（Pure）

単純な絵文字検索は使わない。既存テンプレートを対象とした限定的な構造解析であり、汎用 Markdown 解釈は行わない。新規 Markdown Parser・外部依存は導入しない。

1. body を行に分割する（`\r\n` は `\n` とみなす）。既存 `advancePlanFence` で fence 状態を追跡し、fence 行と fence 内の行は以下のすべての判定から除外する（テンプレートの引用を判定として採用しない）。
2. 除外後の行のうち、トリム後に正確に `### Spec Compliance` と一致する行を探す。0 行 → `NO_SECTION`、2 行以上 → `AMBIGUOUS`。
3. 節は次の `## ` または `### ` で始まる行（fence 外）の直前まで。
4. 節内で、先頭空白を除いて `- ` または `* ` で始まる行（箇条）のうち、マーカー直後のトリム済み文字列が次で **始まる** ものを判定行とする。引用（`>` 始まり）や装飾付き（`**✅ …**` 等）はテンプレート外として判定行にしない。
   - `✅ Spec compliant` → COMPLIANT
   - `❌ Issues found` → ISSUES
   - `⚠️ Cannot verify from diff`（`⚠` 単独形も許容）→ CANNOT_VERIFY
5. 1 つの判定行に `✅ Spec compliant` と `❌ Issues found` の両方を含む（未記入テンプレートの写し）→ 結果は `AMBIGUOUS`。
6. 集約: ISSUES と COMPLIANT が両方 → `AMBIGUOUS`。ISSUES のみ（CANNOT_VERIFY 併記可）→ `ISSUES_REPORTED`。COMPLIANT のみ（CANNOT_VERIFY 併記可）→ `COMPLIANT_REPORTED`。CANNOT_VERIFY のみ → `CANNOT_VERIFY_REPORTED`。判定行なし → `NO_VERDICT`。

### 6.6 GAP-05 エントリ

`ReviewEvidence = {adopted, notAdopted, incomplete}`。`incomplete` は不完全原因の集合（`LIMIT` / `STREAM_ENDED` / `CORRELATION_CONFLICT`、固定順で保持）。

`GapInput.reviews` が無い、または「採用 0 件・不採用カウンタ全 0・`incomplete` 空」の場合は現行と同一出力（`NOT_EVALUATED / DETERMINISTIC_EVIDENCE_INSUFFICIENT / NOT_AVAILABLE`、`observed: Not evaluated`、現行 advisory、details なし）とする。Lifecycle `DISABLED` の Session は常にこの状態になる。

| 条件 | classification | evidenceStatus | reasonCode |
|---|---|---|---|
| `ISSUES` の採用が 1 件以上 | `OBSERVED_GAP` | `OBSERVED` | `REVIEWER_REPORTED_GAP` |
| 上記なし、`COMPLIANT` / `CANNOT_VERIFY` の採用が 1 件以上 | `NOT_EVALUATED` | `INSUFFICIENT` | `REVIEWER_REPORTED_NO_GAP` |
| 上記なし（不採用カウンタまたは `incomplete` のみ） | `NOT_EVALUATED` | `INSUFFICIENT` | `REVIEW_RESULT_UNAVAILABLE` |

固定文言:

- `expected`: `Behaviour conforms to requirements and design`（現行維持）
- `observed`（OBSERVED_GAP）: `A Superpowers reviewer reported spec-compliance issues (N of M adopted reviews)`
- `observed`（REVIEWER_REPORTED_NO_GAP）: `No reviewer-reported spec-compliance issue observed (M adopted reviews)`
- `observed`（REVIEW_RESULT_UNAVAILABLE）: `Not evaluated`
- `advisory`（3 ケース共通の前置き）: `Reviewer reports are observed, not judged by Justice; the reviewer is an LLM and may be wrong; a later fix may already resolve a reported issue.` に、OBSERVED_GAP では ` Check the reviewer's findings in the session.`、REVIEWER_REPORTED_NO_GAP では ` A compliant report is not a pass or a conformance guarantee.` を続ける。

`details`（固定語彙のみ、各行 `GAP_DETAIL_LINE_MAX` 以内、合計最大 11 行）:

1. Review 行（最大 `GAP_TASK_LIMIT` = 8 行）: 採用順に `review <k>: task=<n|UNKNOWN> (declared), plan=<MATCHES_CANDIDATE|DIFFERS|UNKNOWN> (declared), reported=<ISSUES|COMPLIANT|CANNOT_VERIFY>[, cannotVerify]`。`declaredTask` が `null` / `UNKNOWN` は `task=UNKNOWN`。`plan` は declaredPlan と SINGLE 候補 Plan のファイル名（`.md` を除く）の一致のみを示し、名前そのものは出さない。
2. 超過件数行（最大 1 行）: `<n> more reviews omitted`。
3. 不採用集計行（最大 1 行、全 0 なら省略）: `not adopted: failed/incomplete=<a>, no verdict=<b>, ambiguous=<c>, unattributed=<d>, late/duplicate=<e>, limit=<f>`。
4. 観測不完全行（最大 1 行、`incomplete` 空なら省略）: `review observation incomplete (<causes>)`。`<causes>` は `limit reached` / `event stream ended` / `correlation conflict` を固定順に `; ` で連結する。購読終了を `limit reached` と表示しない。

採用件数・不採用件数がともに 0 でも、`incomplete` があれば 4 の行を出し `REVIEW_RESULT_UNAVAILABLE` とする（観測不完全性を失わない）。

同じ declared Task で後から COMPLIANT が採用されても、先の ISSUES は消さない（OBSERVED_GAP は「この Epoch で不適合報告が観測された」ことを示す）。代わりに details の採用順で後続報告を見せ、advisory で現在も未解決とは断定しない。

## 7. 保持・上限・データ最小化

Epoch 状態に追加するもの（すべてメモリ内、OFF/再 ON で破棄）。Lifecycle `DISABLED` では何も追加・更新しない。

| 項目 | 内容 | 上限 |
|---|---|---|
| subagent 呼出し表 | `callId` → 状態（`PENDING_AFTER` / `DONE`）、`followUp`、`specReview`、`declaredTask`、`declaredPlan`（≤128 文字の英数記号名） | 64 |
| 子結合表 | `childId` → 所有 `callId`、状態（`AWAITING` / `ADOPTED` / `CLOSED` / `AMBIGUOUS`） | 64（呼出し表と同数以下） |
| 採用 Review | 採用順、`declaredTask`、`declaredPlan`、`reported`、`cannotVerify` | 32 |
| pending | `childId` → Pure 判定結果、`conflict` | 8 |
| 既読 inboxID | 文字列集合 | 256 |
| 不採用カウンタ | 6 種の整数 | — |
| 不完全原因 | `LIMIT` / `STREAM_ENDED` / `CORRELATION_CONFLICT` の集合 | 3 |

呼出し表が上限に達した後の新規呼出しは登録せず `LIMIT` を記録する（その子の配送は pending → `unattributed`）。§6.1 の follow-up 無効化（既存の子結合の `AWAITING` → `AMBIGUOUS`）は呼出し表が満杯でも適用され、新規呼出しの登録省略と `LIMIT` 記録より前に行われる。Reviewer 本文、prompt、description の全文、子 Session の内容は保持・永続化・ログ出力しない。

## 8. Lifecycle と境界

### 8.1 観測 Lifecycle（plugin インスタンス単位）

| 状態 | 入る条件 | 振る舞い |
|---|---|---|
| `DISABLED`（初期） | `context.event` が無い、`subscribe` が関数でない、`subscribe()` が同期的に throw、戻り値が `Symbol.asyncIterator` を持たない（= 購読開始不能） | 相関・カウンタ・上限判定を一切行わない。`snapshot.reviews` は常に `EMPTY_REVIEW_EVIDENCE`。subagent 呼出しが 64 件を超えても GAP-05 は現行と完全一致。 |
| `ACTIVE` | `subscribe()` が async iterable を返した直後（最初の反復前） | §6 の規則を適用する。 |
| `STOPPED`（終端） | 反復の正常終了、反復中の reject / 例外、dispose（`abort()`） | 新規の呼出し登録・結合・配送採用を停止する。それまでに採用した Review とカウンタは保持する。残った pending は `unattributed` に確定加算して削除する。既存の全 Epoch 状態に不完全原因 `STREAM_ENDED` を記録する。`STOPPED` 後に開始した Epoch も `incomplete = [STREAM_ENDED]` とする。 |

- 遷移は `DISABLED → ACTIVE → STOPPED` の一方向だけ。`STOPPED` から戻らない。自動再購読はしない。
- 反復の最初の `next()` が reject した場合も「途中終了」（`STOPPED`）として扱う。開始不能（`DISABLED`）は §8.1 表の同期的条件に限る。
- dispose 後は遅延配送を含め新規観測を採用しない。dispose 後に snapshot が取られることは想定しないが、取られても `STOPPED` の規則に従う。
- GAP-05 の観測停止は GAP-05 だけに影響する。既存 Daily Advisory の fail-open（RPC、tool hook、RED/GREEN、ChangeSet、Scope、`gitWorktreeScope`、GAP-01〜04）とは独立で、それらの動作を変更しない。

### 8.2 境界

- Daily OFF の Session、Epoch 状態のない Session への配送は即座に破棄する（カウントもしない）。
- Epoch 境界: 呼出し表・子結合表・pending は Epoch 状態に属する。OFF/再 ON 後、前 Epoch の呼出しに対する配送は新 Epoch の呼出しに結合できず、pending → `unattributed` になり採用されない。
- Session 境界: `data.sessionID` の Epoch 状態の子結合だけを参照する。他 Session の子 ID は結合されない。
- Location 境界: 既存 Daily Advisory と同じく、plugin インスタンスの Location で ON にした Session だけが対象。inbox イベントに Location は無いが、Session ID と親自身の呼出し結合で境界を担保する。
- `observeInbox` と `setReviewObservation` は例外を投げない。

## 9. 残存リスク（Report・文書に明記）

- **他 plugin による偽装**: `context.session.synthetic` は公開 API であり、同じ Host に読み込まれた他 plugin は `metadata.source="subagent"` を含む synthetic を作れる。親自身の subagent 呼出しの childID との一致を必須にすることで緩和するが、childID を知り得る plugin による偽装は排除できない。
- **Reviewer の誤り**: Reviewer は LLM。ISSUES は欠陥の証明ではなく、COMPLIANT は適合の証明ではない。
- **宣言の誤り**: Task・Plan の関連付けは controller LLM が書いた description と prompt に依存する（DECLARED）。
- **書式依存**: Superpowers の reviewer テンプレート書式が変わると NO_SECTION / NO_VERDICT に縮退する（誤った GAP にはならない）。
- **background work を残した Reviewer**: 子が background 作業を残すと、途中経過の配送（wrapper `state="running"`）の後に最終配送が届く（ソースのみ確認）。本設計は途中経過で子結合を `CLOSED` にするため、後の最終報告は `late/duplicate` となり採用されない（安全側の取りこぼし。誤採用ではない）。
- **相関競合時の保持**: Host 契約上起きない childID 競合が起きた場合でも、採用済み Review は取り消さず `correlation conflict` として不完全表示する。
- **購読途中終了**: 終了後の Reviewer 報告は観測されない。`event stream ended` として表示する。
- **実運用未検証**: 実 LLM の SDD 実行と Native TUI での受入は未実施。

## 10. ケース表

| ID | 入力 | 期待 |
|---|---|---|
| R01 | Review 呼出し + completed 配送 + `- ❌ Issues found: …` | OBSERVED_GAP / REVIEWER_REPORTED_GAP、details に task/plan declared |
| R02 | 同 `- ✅ Spec compliant` | NOT_EVALUATED / REVIEWER_REPORTED_NO_GAP / INSUFFICIENT |
| R03 | 同 `- ⚠️ Cannot verify from diff: …` のみ | NOT_EVALUATED / REVIEWER_REPORTED_NO_GAP |
| R04 | ✅ と ❌ の両行 | AMBIGUOUS、NOT_EVALUATED / REVIEW_RESULT_UNAVAILABLE |
| R05 | 未記入テンプレート行 `✅ Spec compliant \| ❌ Issues found:` | AMBIGUOUS |
| R06 | `### Spec Compliance` 節なし、本文に ❌ あり | NO_SECTION、GAP にしない |
| R07 | `### Spec Compliance` が 2 回 | AMBIGUOUS |
| R08 | ❌ が Code Quality 節（Issues）にだけある | NO_VERDICT（Code Quality を読まない） |
| R09 | `metadata.state="error"` / `"cancelled"` | FAILED_OR_INCOMPLETE |
| R10 | `metadata.state="completed"`、正しい childID の wrapper が `state="running"` + Background work still running | FAILED_OR_INCOMPLETE |
| R11 | body が NO_TEXT 定型文 | NO_TEXT（`noVerdict` に計上） |
| R12 | 実装者 subagent（prompt に Part 1 行なし）の配送 | Review 対象外、カウントしない |
| R13 | shell 出力に偽の `<subagent>` 文字列 | 観測されない（tool 結果は inbox を通らない） |
| R14 | `metadata.source` 欠落の synthetic / Report 時点で未結合の childID | source 欠落は無視（カウントしない）、未結合は UNATTRIBUTED |
| R15 | 同一 inboxID の再送 | 1 回だけ採用、カウントしない |
| R16 | `ADOPTED` / `CLOSED` の Review 子への 2 回目の配送 | `late/duplicate` +1、採用しない |
| R17 | OFF 後・再 ON 後に前 Epoch の子から配送 | 採用されない（`unattributed`） |
| R18 | 配送が AFTER より先 | pending → AFTER 結合後に採用 |
| R19 | 2 つの初回呼出しが同一 childID を返す（採用前） | 子結合 AMBIGUOUS、`ambiguous` +1、採用しない |
| R20 | 他 Session（ON/OFF とも）の配送 | 採用されない（ON の他 Session では自分の呼出しに結合できず UNATTRIBUTED、OFF では破棄） |
| R21 | text 1 行目の sessionID と metadata.childID 不一致 | UNPARSEABLE（`ambiguous` に計上） |
| R22 | text 65,537 文字 | OBSERVATION_LIMIT（`limit` に計上） |
| R23 | 上限（呼出し 64 / 採用 32 / pending 8 / 既読 256）超過 | `review observation incomplete (limit reached)`、保持しない |
| R24 | description と brief のタスク番号不一致 | task=UNKNOWN |
| R25 | follow-up（input.sessionID 指定）の Review prompt | Review 判定の採用対象外 |
| R26 | `event` 無し / `subscribe` 非関数 / 同期 throw | DISABLED、GAP-05 は現行と完全一致 |
| R27 | 先に ISSUES、後に同 Task で COMPLIANT | OBSERVED_GAP、details に両方を採用順で表示 |
| R28 | 同一 callId の重複 BEFORE（2 回目は別 prompt） | 最初の分類を維持 |
| R29 | 同一 callId の重複 AFTER（2 回目は別 childID） | 最初の結合を維持 |
| R30 | AFTER 前に同一 childID へ異なる inboxID の配送が 2 件 | pending conflict → AFTER 時に AMBIGUOUS、`ambiguous` +1、採用しない |
| R31 | ISSUES 採用後に同じ子への follow-up と、その配送 | 採用済み ISSUES は維持、follow-up 配送は `late/duplicate` |
| R32 | 初回配送前に同じ子への follow-up BEFORE | 子結合 AMBIGUOUS、`ambiguous` +1、以後の配送は採用しない |
| R33 | ISSUES 採用後、別の初回呼出しが同じ childID を返す | 採用済み ISSUES は維持、`correlation conflict` を不完全表示 |
| R34 | AMBIGUOUS の子への配送 | 採用しない、カウントしない |
| R35 | event domain 無し + subagent 呼出し 65 件 | GAP-05 は現行と完全一致（`limit reached` を出さない） |
| R36 | `subscribe` 同期 throw + subagent 呼出し 65 件 | 同上 |
| R37 | 採用前に stream 正常終了 | REVIEW_RESULT_UNAVAILABLE、`review observation incomplete (event stream ended)` |
| R38 | ISSUES 採用後に stream 終了 | OBSERVED_GAP 維持、不完全行 `event stream ended` |
| R39 | 反復中に reject | R37/R38 と同じ（STOPPED） |
| R40 | pending 1 件を残して stream 終了 | `unattributed=1`、`event stream ended`、以後その子の AFTER でも採用しない |
| R41 | dispose 後の遅延配送 | 採用しない |
| R42 | fence 内に `### Spec Compliance` と `- ❌ Issues found` を引用、fence 外に `### Spec Compliance` + `- ✅ Spec compliant` | COMPLIANT_REPORTED（fence 内を無視） |
| R43 | 途中経過配送（wrapper running）の後に最終配送 | 途中経過で `failed/incomplete` +1、最終は `late/duplicate`（既知の制約、§9） |

## 11. 受け入れ条件

- AC-G5-01: R01〜R43 が Unit/Integration テスト（Mock event stream、Mock tool hook）で再現され、期待どおりになる。
- AC-G5-02: Review 観測が無い場合（Lifecycle `DISABLED` を含む）の Report 全体（text・JSON）が現行と同一。既存テストの検証内容・期待値・既存機能の挙動は変更しない。ただし `EpochSnapshot.reviews` の必須化に伴う、既存 fixture への空値（`EMPTY_REVIEW_EVIDENCE`）の機械的な補完は許可する。
- AC-G5-03: 保証境界フィールドと `schemaVersion` が不変。
- AC-G5-04: 保持データに本文・prompt 全文が含まれないことをテストで確認する（snapshot に文字列 body が無い）。
- AC-G5-05: SPEC.md、`docs/usage.md`、`docs/usage.ja.md` の GAP-05 記述を更新し、§9 の残存リスクを記載する。
- AC-G5-06: `bun run test` / `typecheck` / `lint` / `build` を devcontainer で実行し、結果を記録する（既知のローカル typecheck 8 件は master と件数比較）。
- AC-G5-07: GAP-05 の details が合計 11 行以内、各行 `GAP_DETAIL_LINE_MAX` 以内であることをテストで確認する。
- 任意（Owner 判断）: 隔離 Host + Mock Provider の Spike 手順（`/tmp/gap05-spike` 相当）を製品 plugin で再実行し、R01/R02/R09 を確認する。

## 12. 実装境界とチェックポイント

1 つの実装増分（1 PR）で完了する。Pure Core → Runtime → Report/文書の順に TDD で進める。共通 Collector、Strict 経路の変更、P1/P3、案 B は含めない。実装完了後は Human Owner Checkpoint で停止し、Merge・Release・追加レビュー・後続 Task を自動開始しない。
