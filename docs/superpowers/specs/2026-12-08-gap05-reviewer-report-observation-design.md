# GAP-05 Reviewer Report Observation 設計

状態: **D-G5-01–08 採択済み。設計完了。実装は未承認。**
基準: Justice `v6.6.0` / `6950b75c226373eeaab7410a5decc7eeb2585449`、固定 OpenCode 2.3.2 / Superpowers 7.0.2
関連: Issue #413、Daily Advisory report v3、GAP-03/04 設計、Daily Worktree Scope Observation 設計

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
| Pure Core | `src/core/daily-advisory/review.ts`（新規） | prompt 分類、synthetic 本文の Spec Compliance 判定抽出。I/O なし、`@opencode-ai/*` import なし。 |
| Pure Core | `src/core/daily-advisory/gap.ts` | `GapInput.reviews?` を受け、GAP-05 エントリを生成。 |
| Runtime | `src/runtime/daily-advisory-session.ts` | Epoch 状態に subagent 呼出し表・Review 観測・重複防止集合を追加。`observeInbox(event)` を追加。`EpochSnapshot.reviews` を追加。 |
| Runtime | `src/runtime/daily-advisory-commands.ts` | `AdvisoryServiceContext.event?` を任意で受け、`session.inbox.enqueued` を購読して `sessions.observeInbox` に渡す。dispose で `AbortController.abort()`。 |
| Runtime | `src/runtime/daily-advisory-report.ts` | `snapshot.reviews` を `buildGapAnalysis` に渡す。 |
| Entry | `src/opencode-v2-plugin.ts` | `advisoryContextOf` が `event.subscribe` を持つ場合に限り渡す（無ければ従来どおり GAP-05 は常に NOT_EVALUATED）。 |

RPC、TUI、dialog pager は変更しない（GAP の描画は既存の汎用 `details` 行描画を使う）。

## 6. 判定規則

### 6.1 Reviewer 呼出しの分類（`execute.before`、親 Session）

親 Session が Daily ON で、`tool === "subagent"` の `execute.before` を受けたとき、**すべての** subagent 呼出しを呼出し表に `PENDING_AFTER` として登録し、`input` から次だけを抽出して保持する。prompt・description の全文は保持しない。Review 以外の呼出しも登録するのは、実装者などの配送を「帰属不明」と誤計上せず黙って破棄するためである。

- `specReview`: prompt に、トリム後に正確に `## Part 1: Spec Compliance` と一致する行が 1 行以上ある。これが偽なら Review 呼出しとして扱わない（実装者報告、re-review、その他の subagent は対象外）。
- `declaredTask`: description がトリム後に `^Review Task (\d{1,4}) \(spec \+ quality\)$` に一致すればその番号。
- `declaredPlan`: prompt 内の最初の `\.superpowers/sdd/([A-Za-z0-9._-]{1,128})/task-(\d{1,4})-brief\.md` の plan 名とタスク番号。
- description のタスク番号と brief パスのタスク番号が両方あり不一致なら `declaredTask = UNKNOWN`（曖昧）。
- `input.sessionID`（follow-up）が非空文字列の場合は Review 呼出しとして扱わない（新規子への dispatch のみ対象。follow-up のラウンド相関は対象外）。
- prompt が文字列でない、または 262,144 文字を超える場合は `specReview = false`。

### 6.2 呼出しと子 Session の結合（`execute.after`、親 Session）

同じ Epoch に BEFORE を記録した呼出し `id` の AFTER で、payload 最上位の `status === "completed"`（2026-12-08 実機確認）かつ `result.output.sessionID`（文字列）と `result.output.status === "running"` がそろった場合だけ、`id → childID` を `AWAITING` として確定する。

- 同じ childID が既に別の呼出しに結合されている場合、両方を `AMBIGUOUS` にし、以後その childID の配送は採用しない。
- AFTER が欠けた呼出しは結合されない（配送が来ても UNATTRIBUTED）。

### 6.3 配送の採用（`session.inbox.enqueued`）

次をすべて満たす場合だけ、配送を対応する呼出しの Review 観測として採用する。1 つでも欠ければ採用せず、該当カウンタだけを増やす。

1. `data.sessionID` が Daily ON の Session で、現在の Epoch 状態が存在する。
2. `data.inboxID` が文字列で、この Epoch でまだ見ていない（重複・再送防止）。
3. `item.type === "synthetic"`、`payload.metadata.source === "subagent"`、`payload.metadata.childID` が文字列。
4. その childID が現在の Epoch で `AWAITING` の呼出しに結合されている。結合先が `specReview = false` の呼出しなら、その呼出しを `CLOSED` にして配送を黙って破棄する（カウントしない）。未結合なら pending へ（§6.4）。
5. `payload.metadata.state === "completed"`。`error` / `cancelled` / その他は `FAILED_OR_INCOMPLETE` として呼出しを `CLOSED` にする。
6. `payload.text` が 1 行目 `<subagent sessionID="<childID>" state="completed" description="…">` と最終行 `</subagent>` を持ち、1 行目の sessionID が metadata.childID と一致する。不一致・形式外は `UNPARSEABLE`。
7. body に `\n\nBackground work still running:\n` を含まない（含めば `FAILED_OR_INCOMPLETE`）。body が `Subagent completed without a text response.` なら `NO_VERDICT`。
8. `payload.text` が 65,536 文字以下。超過は `OBSERVATION_LIMIT`（判定しない）。

採用した呼出しは `CLOSED` にし、同じ childID への後続配送は `LATE_OR_DUPLICATE` として採用しない（1 呼出し = 最大 1 判定）。

### 6.4 順序不明への縮退

配送が AFTER より先に届く可能性は実機で観測されていないが排除されていない。未結合の childID を持つ配送は、§6.3 の 5〜8 を適用して得た判定だけ（本文は保持しない）を pending に置き、同じ Epoch の後続 AFTER がその childID を結合したときに採用する（結合先が Review でなければ黙って破棄）。pending は Epoch 終了（OFF/再 ON）で破棄し、Report 時点で残っていれば `UNATTRIBUTED` と数える。

### 6.5 Spec Compliance 判定の抽出（Pure）

単純な絵文字検索は使わない。次の構造規則だけで判定する。

1. body を行に分割し、トリム後に正確に `### Spec Compliance` と一致する行を探す。0 行 → `NO_SECTION`、2 行以上 → `AMBIGUOUS`。
2. 節は次の `## ` または `### ` で始まる行の直前まで。
3. 節内の `- ` または `* ` で始まる行（箇条）のうち、マーカー直後のトリム済み文字列が次で始まるものを判定行とする。
   - `✅ Spec compliant` → COMPLIANT
   - `❌ Issues found` → ISSUES
   - `⚠️ Cannot verify from diff`（`⚠` 単独形も許容）→ CANNOT_VERIFY
4. 1 つの判定行に `✅ Spec compliant` と `❌ Issues found` の両方を含む（未記入テンプレートの写し）→ その行は無効、結果は `AMBIGUOUS`。
5. 集約: ISSUES と COMPLIANT が両方 → `AMBIGUOUS`。ISSUES のみ（CANNOT_VERIFY 併記可）→ `ISSUES_REPORTED`。COMPLIANT のみ（CANNOT_VERIFY 併記可）→ `COMPLIANT_REPORTED`。CANNOT_VERIFY のみ → `CANNOT_VERIFY_REPORTED`。判定行なし → `NO_VERDICT`。

### 6.6 GAP-05 エントリ

`GapInput.reviews` が無い、または採用判定 0 件かつ不採用カウンタも 0 の場合は現行と同一出力（`NOT_EVALUATED / DETERMINISTIC_EVIDENCE_INSUFFICIENT / NOT_AVAILABLE`）とする。

| 条件 | classification | evidenceStatus | reasonCode |
|---|---|---|---|
| `ISSUES_REPORTED` が 1 件以上 | `OBSERVED_GAP` | `OBSERVED` | `REVIEWER_REPORTED_GAP` |
| 上記なし、COMPLIANT / CANNOT_VERIFY が 1 件以上 | `NOT_EVALUATED` | `INSUFFICIENT` | `REVIEWER_REPORTED_NO_GAP` |
| 上記なし、不採用・失敗・未完了・曖昧・帰属不明のみ | `NOT_EVALUATED` | `INSUFFICIENT` | `REVIEW_RESULT_UNAVAILABLE` |

固定文言:

- `expected`: `Behaviour conforms to requirements and design`（現行維持）
- `observed`（OBSERVED_GAP）: `A Superpowers reviewer reported spec-compliance issues (N of M adopted reviews)`
- `observed`（その他）: `No reviewer-reported spec-compliance issue observed (M adopted reviews)` / `Not evaluated`
- `advisory`（全ケース共通の前置き）: `Reviewer reports are observed, not judged by Justice; the reviewer is an LLM and may be wrong; a later fix may already resolve a reported issue.` に、OBSERVED_GAP では ` Check the reviewer's findings in the session.`、REVIEWER_REPORTED_NO_GAP では ` A compliant report is not a pass or a conformance guarantee.` を続ける。

`details`（固定語彙のみ、最大 `GAP_TASK_LIMIT`=8 行 + 超過件数行、各行 `GAP_DETAIL_LINE_MAX` 以内）:

- 採用順の Review 1 件ごとに `review <k>: task=<n|UNKNOWN> (declared), plan=<MATCHES_CANDIDATE|DIFFERS|UNKNOWN> (declared), reported=<ISSUES|COMPLIANT|CANNOT_VERIFY>[, cannotVerify]`。`plan` は declaredPlan の名前と SINGLE 候補 Plan のファイル名（拡張子 `.md` を除く）の一致のみを示し、名前そのものは出さない。
- 最後に 1 行 `not adopted: failed/incomplete=<a>, no verdict=<b>, ambiguous=<c>, unattributed=<d>, late/duplicate=<e>, limit=<f>`（すべて 0 なら省略）。
- 観測上限に達した場合 `review observation incomplete (limit reached)`。

同じ declared Task で後から COMPLIANT が採用されても、先の ISSUES は消さない（OBSERVED_GAP は「この Epoch で不適合報告が観測された」ことを示す）。代わりに details の採用順で後続報告を見せ、advisory で現在も未解決とは断定しない。

## 7. 保持・上限・データ最小化

Epoch 状態に追加するもの（すべてメモリ内、OFF/再 ON で破棄）:

| 項目 | 内容 | 上限 |
|---|---|---|
| subagent 呼出し表 | `callId`、`childId`、状態（`PENDING_AFTER`/`AWAITING`/`CLOSED`/`AMBIGUOUS`）、`specReview`、`declaredTask`、`declaredPlan`（≤128 文字の英数記号名） | 64 |
| 採用 Review | 呼出し順号、`declaredTask`、`declaredPlan`、判定 enum、`cannotVerify` | 32 |
| pending 判定 | childId、判定 enum | 8 |
| 既読 inboxID | 文字列集合 | 256 |
| 不採用カウンタ | 6 種の整数 | — |

上限超過時は新規分を保持せず `reviewObservationIncomplete = true`。既読 inboxID 集合の上限超過時は以後の配送をすべて不採用にする（重複判定ができないため）。Reviewer 本文、prompt、description の全文、子 Session の内容は保持・永続化・ログ出力しない。

## 8. Lifecycle と境界

- 購読は `registerAdvisoryService` で 1 回だけ開始し、`types: ["session.inbox.enqueued"]` と `signal` を指定する。購読の失敗・例外・終了は fail-open（GAP-05 は NOT_EVALUATED のまま、他機能は無影響）。再購読はしない。
- Daily OFF の Session、Epoch 状態のない Session への配送は即座に破棄する（カウントもしない）。
- Epoch 境界: 呼出し表と pending は Epoch 状態に属するため、OFF/再 ON で前 Epoch の呼出しに対する後着配送は結合できず採用されない。
- Session 境界: `data.sessionID` と呼出し表の所有 Session が一致する場合だけ採用する。他 Session の子 ID は結合されない。
- Location 境界: 既存 Daily Advisory と同じく、plugin インスタンスの Location で ON にした Session だけが対象。inbox イベントに Location は無いが、Session ID と親自身の呼出し結合で境界を担保する。
- `observeInbox` は例外を投げない。

## 9. 残存リスク（Report・文書に明記）

- **他 plugin による偽装**: `context.session.synthetic` は公開 API であり、同じ Host に読み込まれた他 plugin は `metadata.source="subagent"` を含む synthetic を作れる。親自身の subagent 呼出しの childID との一致を必須にすることで緩和するが、childID を知り得る plugin による偽装は排除できない。
- **Reviewer の誤り**: Reviewer は LLM。ISSUES は欠陥の証明ではなく、COMPLIANT は適合の証明ではない。
- **宣言の誤り**: Task・Plan の関連付けは controller LLM が書いた description と prompt に依存する（DECLARED）。
- **書式依存**: Superpowers の reviewer テンプレート書式が変わると NO_SECTION / NO_VERDICT に縮退する（誤った GAP にはならない）。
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
| R10 | text state=running + Background work still running | FAILED_OR_INCOMPLETE |
| R11 | body が NO_TEXT 定型文 | NO_VERDICT |
| R12 | 実装者 subagent（prompt に Part 1 行なし）の配送 | Review 対象外、カウントしない |
| R13 | shell 出力に偽の `<subagent>` 文字列 | 観測されない（tool 結果は inbox を通らない） |
| R14 | `metadata.source` 欠落の synthetic / Report 時点で未結合の childID | source 欠落は無視（カウントしない）、未結合は UNATTRIBUTED |
| R15 | 同一 inboxID の再送 | 1 回だけ採用 |
| R16 | 同一 childID への 2 回目の配送 | LATE_OR_DUPLICATE |
| R17 | OFF 後・再 ON 後に前 Epoch の子から配送 | 採用されない |
| R18 | 配送が AFTER より先 | pending → AFTER 結合後に採用 |
| R19 | 2 つの呼出しが同一 childID を返す | 両方 AMBIGUOUS、採用しない |
| R20 | 他 Session（ON/OFF とも）の配送 | 採用されない（ON の他 Session では自分の呼出しに結合できず UNATTRIBUTED、OFF では破棄） |
| R21 | text 1 行目の sessionID と metadata.childID 不一致 | UNPARSEABLE（not adopted の `ambiguous` に計上） |
| R22 | text 65,537 文字 | OBSERVATION_LIMIT |
| R23 | 上限（呼出し 64 / 採用 32 / pending 8 / 既読 256）超過 | `review observation incomplete`、保持しない |
| R24 | description と brief のタスク番号不一致 | task=UNKNOWN |
| R25 | follow-up（input.sessionID 指定）の Review | 対象外 |
| R26 | `event.subscribe` 無し / 例外 | 従来どおり NOT_EVALUATED / DETERMINISTIC_EVIDENCE_INSUFFICIENT |
| R27 | 先に ISSUES、後に同 Task で COMPLIANT | OBSERVED_GAP、details に両方を採用順で表示 |

## 11. 受け入れ条件

- AC-G5-01: R01〜R27 が Unit/Integration テスト（Mock event stream、Mock tool hook）で再現され、期待どおりになる。
- AC-G5-02: Review 観測が無い場合の Report 全体（text・JSON）が現行と同一。GAP-01〜04 の既存テストが無変更で通る。
- AC-G5-03: 保証境界フィールドと `schemaVersion` が不変。
- AC-G5-04: 保持データに本文・prompt 全文が含まれないことをテストで確認する（snapshot に文字列 body が無い）。
- AC-G5-05: SPEC.md、`docs/usage.md`、`docs/usage.ja.md` の GAP-05 記述を更新し、§9 の残存リスクを記載する。
- AC-G5-06: `bun run test` / `typecheck` / `lint` / `build` を devcontainer で実行し、結果を記録する（既知のローカル typecheck 8 件は master と件数比較）。
- 任意（Owner 判断）: 隔離 Host + Mock Provider の Spike 手順（`/tmp/gap05-spike` 相当）を製品 plugin で再実行し、R01/R02/R09 を確認する。

## 12. 実装境界とチェックポイント

1 つの実装増分（1 PR）で完了する。Pure Core → Runtime → Report/文書の順に TDD で進める。共通 Collector、Strict 経路の変更、P1/P3、案 B は含めない。実装完了後は Human Owner Checkpoint で停止し、Merge・Release・追加レビュー・後続 Task を自動開始しない。
