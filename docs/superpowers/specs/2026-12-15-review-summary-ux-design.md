# Review Summary UX & Scope 設計（人間向け Digest）

状態: **採択済み（2026-12-15 Human Owner）。方式 A と §13 の判断 6 件を採択。限定調整 L-1〜L-4 と、計画前の限定訂正 F-001〜F-005 を反映済み。実装は Human Owner の実装開始承認後、実装計画に従う。**
基準: Justice `v6.9.0` / master `4391ea11`、OpenCode V2 Native TUI
関連: Issue #463（本件）、#413（Daily Advisory）、#462（Git 観測、別契約）、#301（旧 Review Gate、別契約）、#388

## 1. 目的

`/justice-review` は現在、全 Scope・全 Session を混在させた機械向け集約 JSON をそのまま Native Dialog に出す（Issue 実測: 37 ページ）。Human Owner が最初に知りたいのは「現在取り組んでいる Task に関係する未解決の指摘があるか」「何を確認・修正すべきか」である。

既存の集約結果（観測ログの診断）を、**読み取り専用の人間向け Digest** として整形し直す。認可・正式 PASS・現在 Task の品質 Gate には昇格させない。

## 2. 現状（コードで確認済み）

- `registerDailyAdvisory` の `reviewSummary` は `executeJusticeReviewTool({ args: {} })` を呼び、結果文字列を返す。Daily コマンド層は `sessionId` を渡しているが、この実装は無視している（`src/opencode-v2-plugin.ts`）。
- `executeJusticeReviewTool` は `logReader.readAll` → `project` → 集約 JSON（critical/major/minor/resolved/open/byScope/health）を返す。
- `ReviewSummaryItem` は `itemKey` / `ref(agentId, sessionId, writerId, sequence, kind, evidenceId)` / `severity` のみで、説明を持たない。
- 説明は保存済み: `ReviewItem.summary` / `location` は `record-builder.ts` で `redactAbsolutePaths` + `redactForPersistence` を通して永続化される。**ログ Schema 変更は不要。**
- `aggregateReviews` の意味論: 状態は Review Scope ごと、`itemKey` 単位。`applyItemUpdates` が item の `ref` を最新の観測記録で上書きする。`resolveItem` は `status` のみ変え `item.ref` は変えない。つまり**解決マーカーを書いた Session は item の帰属にならない**。
- Native Pager（`dialog-pager.ts`）は先頭 2 スペースの行を直前の行の続きとして 1 ブロックにまとめる。ブロックは 1 ページに収まる場合だけ同じページに保たれ、収まらない場合は分割される。1 ページ目から順に `Next` / `Close` で閲覧する。Host の選択 UI は使っておらず、現行の TUI は `alert` と `confirm` のみ。

## 3. ゴール / 非ゴール

ゴール:

- 初期画面で Scope・Open/Resolved 件数・Open の重大度別件数・観測範囲と帰属の制約・ログ健全性・省略の有無・関連コマンドが分かる。
- 後続ページで Open Finding を Critical → Major → Minor の順に、簡潔な説明つきで読める。
- 「Finding なし」と「観測できていない」を区別する。

非ゴール: 新規 Collector／永続化／ログ Schema 変更／独自 Session 相関基盤／LLM による要約・再判定／Review Gate 再設計／自動レビュー・自動是正／機械向け Tool の契約変更／既存 Gate・HOLD の解除。Finding の存在だけで修正・停止・追加レビューを促さない。

## 4. 採択した方式と比較

| 方式 | 内容 | 判断 |
| --- | --- | --- |
| **A. TUI 専用 Digest Projection** | 既存集約の結果に、記録から取り出した説明を重ねる純粋関数と文字列整形を新設。既存型・機械向け出力は無変更 | **採択（Owner、2026-12-15）** |
| B. 対話 Dialog（選択 UI） | Host の選択 UI と新しい RPC 往復が必要。検証範囲が広い | 見送り |
| C. `ReviewSummaryItem` に説明を追加 | 機械向け出力・キャッシュ構造が変わる | 除外 |

Scope 切替の操作はコマンド分離（Owner 採択）に、要約画面でのコマンド案内を併用する。

## 5. コマンド

| コマンド | 内容 |
| --- | --- |
| `/justice-review` | **Current Session** の人間向け要約（既定） |
| `/justice-review-project` | **Project All**（検証済み Project の既存読取境界内の全記録）の人間向け要約 |
| `/justice-review-raw` | 従来の機械向け集約 JSON（互換経路） |

- 追加するのは `ADVISORY_COMMAND_NAMES` の 2 名（`justice-review-project`、`justice-review-raw`）と、`COMMANDS` テーブル、サーバ側ハンドラ、RPC enum。Session/Location 検証・Busy 制御・No-session 文言は既存の `justice-review` と同じ経路を使う。
- Raw は `executeJusticeReviewTool` の既存出力を**無加工**で返す（JSON を壊さない）。Scope（Project All）と観測範囲は Dialog タイトルで明示する（例: `Justice: Review raw (Project All, machine JSON, no descriptions)`）。Raw は従来の集約 JSON の互換経路であり、Digest で省略された Finding の説明まで取得できるとは保証しない（L-3）。Observation Log・Prompt・Credential・未加工イベントの取得機能は追加しない。
- **Review Scope の個別選択は今回は実装しない（主要機能は HOLD しない）。** 理由: RPC 入力は `command / sessionID / directory` のみで引数を運べず、Host の選択 UI は未使用であり、安全に追加するには RPC 契約と TUI 検証範囲の拡大が必要。代替として Project All の要約は Finding を **Review Scope ごとに表示**し、Scope 別の件数を出す。個別選択は、Owner が必要と判断した場合の別 Issue とする。

## 6. 集約と表示対象の分離（解決意味論の保全）

1. 検証済み Project の既存読取境界内にある**全記録**を、既存の `readAllWithIntegrity()` で 1 回だけ読む（L-1、F-001）。返った `records` と `integrity` を同一スナップショットの証拠として扱う。Review 集約・説明取得・Session 帰属・Open/Resolved 件数・観測状態・最新 Review 観測時刻は、すべてこの `records` から導出する。Digest 経路では `readAll()` も `executeJusticeReviewTool` も呼ばず、共有の可変状態である `getLastReadIntegrity()` を Digest の Integrity の証拠に使わない。
2. 全記録に既存の `project` / `aggregateReviews` を適用し、`byScope` ごとの状態（Open/Resolved、重大度）を確定する。記録は Session で先に絞らない。
3. 確定後に表示対象を絞る。Current Session は「確定済み item のうち `ref.sessionId` が現在 Session の ID と一致するもの」。Project All は全 item。
4. 既存の Scope / Finding Identity の相関規則は変更しない。Finding の同一性は `(reviewScope, itemKey)`。
5. 解決マーカーを書いた Session は帰属判定に使わない（`resolveItem` は `ref` を保つため自然に満たされる）。

帰属の定義（制約として画面にも表示）: 「現在 Session に直接帰属」とは、その item を**最後に観測した記録**の `sessionId` が現在 Session であること。item が他 Session の後続スナップショットで再観測されると、帰属はその Session に移る（既存 `applyItemUpdates` の意味論どおり）。

## 7. Current Session の意味と制約表示

- Current Session は「現在 Session に直接帰属できる観測記録」を対象とする。Current Task や親子 Session 全体を網羅するとは保証しない。子 Session の帰属は推測しない。
- レビュー担当 Agent が子 Session で記録を書く場合、Current Session の件数は 0 になりうる（**未検証**。実 Host での代表検証で確認する）。0 件は「現在 Task に問題がない」を意味せず、画面に明記する。
- 暗黙の Project All への Fallback はしない。Current Session の要約では、Project 全体の Open 件数のうち現在 Session に帰属しない分を **件数のみ**開示し（「他 Session 帰属または帰属不明: Open N 件。`/justice-review-project` で確認」）、Finding の本文は出さない。
- 観測状態（L-2）。Digest は次の状態コードのいずれか 1 つを要約の先頭（優先順位 1）に表示する。いずれも現在 Task の正式 PASS・品質保証には昇格させない。

  | 状態コード | 条件 | 表示の要旨 |
  | --- | --- | --- |
  | `LOG_READ_FAILED` | `readAllWithIntegrity` または `project` が例外 | 「Review ログを取得できませんでした。Finding の有無は不明」。詳細・パスは出さない |
  | `NO_PROJECT_REVIEW_RECORDS` | スナップショット内に `review_observed` 記録が 0 件 | 「Project に Review 観測記録なし。Finding の有無は不明」 |
  | `NO_SESSION_ATTRIBUTED_OBSERVATION` | （Current Session のみ）Project に記録はあるが、現在 Session に直接帰属する item が 0 件、かつ envelope `sessionId` が現在 Session の `review_observed` 記録も 0 件 | 「現在 Session に直接帰属する Review 観測なし。帰属不明・観測範囲限定」＋他 Session 帰属 Open 件数 |
  | `SESSION_OBSERVED_NO_OPEN` | （Current Session のみ）帰属 item または現在 Session の `review_observed` 記録はあるが、帰属 Open が 0 件 | 「現在 Session の観測範囲で Open Finding なし。問題なしの判定ではない」 |
  | `OPEN_FINDINGS_PRESENT` | 表示対象に Open が 1 件以上 | 件数と一覧 |
  | `PROJECT_OBSERVED_NO_OPEN` | （Project All のみ）記録はあるが Open が 0 件 | 「観測済み記録で Open Finding なし。問題なしの判定ではない」 |

- 健全性の 3 区分（F-001）。互いに置き換えない:
  - **部分読取**: スナップショットの `integrity.hasIntegrityViolation === true`。`PARTIAL` 警告を付け、確認できた範囲だけを表示する。完全な観測として表示しない。
  - **Integrity**: スナップショットに付いた `integrity` だけを根拠に `OK` / `VIOLATION` を表示する。
  - **参考情報**: `getRotationHealth()`（`OK` / `DEGRADED`）と `getLastSuccessfulWriteAt()`（時刻）は、スナップショットとは独立した参考情報として表示する。メソッドがない、例外を投げる、値が不正な場合は `UNKNOWN` とし、`OK` に置き換えない。
- 健全性はこの Digest 専用の小さな関数で組み立て、既存の `collectHealth()` は使わない（`collectHealth` は `getLastReadIntegrity()` を読み、取得できない値を `OK` 相当に補うため）。`collectHealth` と `executeJusticeReviewTool` は変更しない。
- ログ健全性と観測範囲の完全性は別の行として表示する。健全性が良好でも、範囲が限定されていることは打ち消さない。
- 最新 Review 観測時刻（F-003）: Current Session では「現在 Session の envelope `sessionId` を持つ `review_observed` 記録の最新時刻」と「Project 全体の最新時刻」を、ラベルを分けて両方表示する。Project All では Project 全体の最新時刻だけを表示する。時刻が解析できない記録は無視する。該当がなければ `UNKNOWN` と表示する。

## 8. Finding 説明の取得

- 説明取得のキーは、Finding Identity（`reviewScope`, `itemKey`）と確定済み Evidence Ref（`agentId` / `sessionId` / `writerId` / `sequence`）の**完全一致**とする（L-1）。同一スナップショットの `review_observed` 記録を 1 回走査して索引を作る（追加 I/O なし）。索引キーは区切り文字の連結ではなく、`JSON.stringify([agentId, sessionId, writerId, sequence])` のような衝突しない符号化を使う。これにより、異なる記録が同じキーで誤って対応することを防ぐ（F-002）。
- 次のいずれかに当たる場合は推測せず `SUMMARY_UNAVAILABLE` とする: 一致する記録が 0 件／一致する記録が複数／一致記録内で同じ `itemKey` の item が 0 件または複数／`ref.kind !== "full"` または `ref.evidenceId !== itemKey`／`summary` が文字列でない・サニタイズ後に空。`location` だけが欠損した場合は `location=UNAVAILABLE` とし、`summary` は表示する。
- 表示前サニタイズ（共通関数 1 つ、L-1・F-002）は次の順序で行う。制御文字で分断された機密値や絶対パスが、除去後に再構成されたまま redaction をすり抜けないよう、**除去と正規化を redaction より先に**行う。
  1. 入力型を検証する。文字列でなければ不可。
  2. 制御文字を除去する。対象は C0/C1、DEL、ESC、Bidi 制御（U+202A–U+202E、U+2066–U+2069）、ゼロ幅（U+200B–U+200F、U+FEFF）、不対サロゲート。`\t\n\r` は空白として扱う。
  3. 空白を 1 個に正規化し、前後を trim する。
  4. 既存の `redactForPersistence` を適用する（内部で `redactAbsolutePaths` も適用される）。
  5. `sliceCodeUnitsSafe` で上限 −1 の長さに切り、超過時は `…` を付ける（不正な UTF-16 を生成しない）。
  6. 最終出力を確認する。空、または制御文字・不対サロゲートが残っている場合は不可。
- 「不可」の場合は元の値を一切出さず、固定の表示にする（`summary` は `SUMMARY_UNAVAILABLE`、それ以外は `UNAVAILABLE`）。上限は `summary` 200 文字、`location` 120 文字、`reviewScope` 80 文字。
- 同じ安全性契約を、`summary` / `location` に限らず**ログ由来のすべての表示値**（`reviewScope` など）に適用する。時刻は記録の文字列をそのまま出さず、解析した上で `Date.prototype.toISOString()` で再生成した値だけを出す。
- 既存の redaction はパターン検出に基づく。任意の機密情報を完全に除去することは保証しない（残余リスク）。
- 出力 Digest は、raw Session ID・writer ID・itemKey・Evidence Ref・SHA-256・未加工ログを保持しない。入力用の `ReviewDigestTarget`（Session ID を含む）と、出力用の Scope 表示値（`CURRENT_SESSION` / `PROJECT_ALL`）は別の型にする。新しく追加する診断出力に、生の例外・Credential・設定値・Prompt・未加工ログを含めない。
- 推測・LLM 生成・重大度の再判定は行わない。内部 ID・Evidence Ref・SHA-256・生 JSON は Digest に出さない（Raw でのみ閲覧）。

## 9. 表示仕様

表示文言は、既存の Daily Advisory の TUI 表示に合わせて英語の固定語彙とする（下の例は内容を示すための日本語の説明。正確な文言は実装計画で固定する）。

表示の優先順位（F-003）。要約は次の順に並べる。

1. Scope、観測状態、Open/Resolved 件数（重大度別を含む）
2. 観測範囲・帰属の制約、`PARTIAL` 警告
3. 表示件数・省略件数、複数 Scope にまたがる itemKey の件数注記、関連コマンド、診断であることの注記
4. ログ健全性、最新 Review 観測時刻
5. Scope 別詳細（Project All のみ）
6. Open Finding 一覧

既存の Pager を変更せずに使う。1〜4 は必ず 5・6 より前の文字列位置に出す。ただし、どの画面サイズでも要約（1〜4）全体が 1 ページ目に収まることは保証しない。小さい画面では、要約が複数ページにまたがってもよい。

要約の例（Current Session）:

```text
Justice review — Scope: Current Session（現在 Session に直接帰属した観測のみ）
状態: OPEN_FINDINGS_PRESENT
Open 3 / Resolved 5 | Open: Critical 1, Major 0, Minor 2
観測範囲: Current Task・親子 Session 全体は網羅しない。0 件は「問題なし」を意味しない
他 Session 帰属または帰属不明: Open 4 件（/justice-review-project で確認）
表示: Open 3 件を全件表示（省略なし）
関連: /justice-review-project  /justice-review-raw
これは観測ログの診断であり、正式な品質判定・認可ではありません。
ログ: records=… shards=… / 整合性=OK / ローテーション=OK / 最終書込=…
最新 Review 観測: session=… project=…
```

後続ページ（Open Finding、Critical → Major → Minor。Finding ごとに 1 ブロック）:

```text
[CRITICAL] <summary or SUMMARY_UNAVAILABLE>
  location=<location> scope=<reviewScope> observed=<timestamp>
```

- Finding は「見出し行 + 先頭 2 スペースの継続行」の 1 ブロックとして出力する。既存 Pager（`dialog-pager.ts` の `paginateForDialog`）は、ブロック全体が 1 ページの予算に収まる場合に限り、そのブロックを同じページに保つ。収まらない場合は行の間で分割し、1 行がページより大きい場合は文字単位で分割する。したがって Finding が分割されないことは保証しない。既存 Native Pager をそのまま使い、新規検索 UI・独自 Pager・対話 Dialog は導入しない（L-3）。
- 表示順（決定的、L-3）: 重大度（critical → major → minor）→ `reviewScope`（サニタイズ前の文字列のコードポイント昇順）→ 観測記録の `timestamp` 降順（新しいものが先）→ `itemKey` 昇順。
- Finding の表示上限は 100 件。上の順序で先頭 100 件を表示する。要約部分（優先順位 3）には「Open 総数（省略前）」と「表示件数」を別の数値として示し、超過時は `表示省略: N 件（/justice-review-raw は集約 JSON のみで、説明は含まない）` を明記する。
- Project All の Scope 別要約は上限 20 Scope。Open 件数降順 → `reviewScope` 昇順で表示し、超過時は `他 N Scope 省略` を付ける。Scope 別要約の件数は省略前の値。
- 同一 `itemKey` が複数 Scope に現れる場合は Scope ごとに別 Finding として扱い、要約部分（優先順位 3。Scope 別詳細より前）に「同一 itemKey が複数 Scope に出現: N 件（独立 Finding とは限らない）」を表示する。重大度配列の件数を Open 件数と読み替えない（Open は状態から数える）。
- Resolved 件数は件数のみ表示し、Resolved 本文は出さない。

## 10. 構成

| 層 | 追加・変更 |
| --- | --- |
| `src/core/v2/review-digest.ts`（新規・純粋） | 入力: 全記録、`ReviewSummary`、対象（session / project）。出力: 読み取り専用の構造化 Digest。表示文字列のサニタイズと説明取得もここで行い、Digest にはサニタイズ済みの文字列だけを載せる。`@opencode-ai/*` を import しない |
| `src/runtime/review-digest-view.ts`（新規） | 1 回の `readAllWithIntegrity` → `project` → Digest 専用の健全性の組み立て → `buildReviewDigest` → 文字列整形（Pager 向けブロック）。失敗時は `LOG_READ_FAILED` の固定文言 |
| `src/runtime/justice-tools.ts` | 変更しない（`collectHealth`・`executeJusticeReviewTool` とも無変更） |
| `src/opencode-v2-plugin.ts` | `reviewSummary` に対象を渡し、Digest 経路と Raw 経路を分岐。fail-open（失敗時は固定の unavailable 文言） |
| `advisory-rpc.ts` / `daily-advisory-commands.ts` / `advisory-tui.ts` | コマンド名 2 件の追加と配線（Presentation は dialog） |

既存の `ReviewSummary` 型、projection cache、ログ Schema、V1 経路は変更しない。Session/Location/Project 境界と Permission は既存のまま（読み取り専用、承認は `denyApproval`）。

## 11. 検証計画

- 単体（Mock I/O）: 他 Session による解決履歴の保全／解決マーカー Session が帰属にならない／同一 `itemKey` 複数 Scope／Current Session 0 件／記録 0 件／説明欠損 → `SUMMARY_UNAVAILABLE`／制御文字・過大文字列／省略件数／重大度順／Open 件数 ≠ 重大度配列件数。Digest 構築が Session 事前絞り込みと**異なる**結果を返す回帰ケース（誤実装の検出用）。
- 契約: `justice_review` の機械向け出力・解決拒否・`ReviewSummary` キャッシュ検証が無変更であること。`/justice-review-raw` の出力が従来と一致すること。RPC enum 追加の整合（Server/TUI 両エントリ）。
- 安全性（F-002）: 制御文字で分断された Credential 風の合成値・絶対パス、ANSI・Bidi・ゼロ幅文字、redaction の冪等性、サロゲートを壊さない切り詰め、Evidence Ref の不一致・重複・曖昧、Scope をまたぐ誤対応、出力 Digest に内部識別子が含まれないこと。Fixture はすべて合成値とし、実際の Credential や実利用ログは使わない。
- スナップショット（F-001）: `readAllWithIntegrity` が 1 回だけ呼ばれ、`readAll` は呼ばれないこと。別の読取で共有の Integrity が変わっても Digest の判定に影響しないこと。部分読取を完全な観測として表示しないこと。健全性が取れないときは `UNKNOWN` を表示すること。
- 表示（F-003）: 大量の Finding と Scope を含む合成ログで、代表的な複数のページ予算において 1〜4 が 5・6 より前に出ること。上限、省略前件数と表示件数の整合、最新観測時刻と `UNKNOWN`、同一入力に対して表示順が変わらないこと。
- 代表検証（F-004）: 優先対象は**隔離した OpenCode 2.5.1** の Native TUI とする。2.3.2 は後方互換の確認対象とし、既存の回帰テストで確認する。両バージョンでの全面的な実機検証は必須にしない。次の 4 種の証拠を分けて記録する。
  1. 合成ログによる Digest の表示・操作の検証
  2. 実際の Review 観測記録の Session 帰属の確認
  3. Native Agent によるレビュー実行の観測
  4. Current Session への帰属の成立

  合成ログだけで実際の Session 帰属を PASS にしない。安全な隔離環境が使えない場合は `NOT_RUN` または `BLOCKED` とする。通常稼働の Host の停止・再起動・設定変更はしない。実 LLM Request が必要な検証（2・3・4）は、別途 Human Owner の承認を得てから行う。
- ゲート: `bun run test` / `typecheck` / `lint` / `build` を devcontainer 内で実行する。
- Typecheck の判定（F-005）: 実装開始前の HEAD と実装後の診断を、同じ環境・同じ依存関係で比較する。比較するのは TypeScript エラーコード・ファイル・診断内容（必要に応じて位置）で、総件数は補助指標とする。行番号の移動による見かけ上の差分は、新しい診断と区別する。
  - 実行状態（`typecheck_run`）と比較結果（`typecheck_comparison`）は別のフィールドで報告する。
  - 実行状態は、base と after のそれぞれについて、終了コードと診断抽出の成否から判定する。前回の一時ファイルは再利用しない。区別する状態は次のとおり（詳細な条件と実行コマンドは実装計画の「実行前の準備」）。
    - 正常終了で診断 0 件
    - TypeScript 診断を伴う非ゼロ終了
    - 起動不能
    - 非ゼロ終了だが診断を抽出できない
    - 抽出処理そのものの失敗
    - 未実行
  - 比較結果は次のいずれか。
    - `TYPECHECK_PASS`: after が正常終了かつ診断 0 件の場合だけ
    - `NO_NEW_TYPECHECK_ERRORS`: 有効な base と有効な after を比較でき、新しい診断がない場合だけ
    - `NEW_TYPECHECK_ERRORS`: 新しい診断がある
    - `BASELINE_UNAVAILABLE`: base が無効または未取得
  - after の実行が不成立の場合は比較せず（`NOT_EVALUATED`）、Typecheck の検証は `BLOCKED` とする。PASS や `NO_NEW_TYPECHECK_ERRORS` とは報告しない。

  既存の無関係なエラーの修正は本 Issue の対象外とする。

## 12. ドキュメント

英語 → 既存の日本語版の順で `docs/usage.md`（コマンド 3 件・Scope の意味・読み方・制約）と `docs/operations.md` を更新する。SPEC は必要な契約変更（コマンド名追加、Digest が診断であること）のみ整合させる。

## 13. 設計者の判断（2026-12-15 Owner 採択済み）

1. 帰属は「item を最後に観測した記録の Session」とした（既存 `ref` をそのまま使うため）。
2. 同一 `itemKey` は Scope ごとに別 Finding とし、複数 Scope 出現を注記した。
3. 表示上限 100 件、`summary` 200 文字、`location` 120 文字は暫定値（実測で調整可）。
4. Current Session では他 Session 帰属の Open を**件数のみ**開示した（Fallback ではなく制約の可視化として）。
5. Resolved は件数のみ表示。
6. Review Scope 個別選択は §5 の理由で今回対象外とし、Project All の Scope 別表示で代替した。

## 14. 停止条件

実装開始・独立レビュー・Merge・Release は Human Owner の別途承認が必要。

機能境界ごとの停止条件（L-4）:

| 機能 | 前提が崩れた場合 | 他機能への影響 |
| --- | --- | --- |
| Current Session 要約（`/justice-review`） | 実 Host で現在 Session への正確な帰属が成立しない（例: レビュー記録が常に子 Session に書かれ、帰属が常に 0 件） | 帰属の推測・Project All への暗黙 Fallback はしない。この機能のみ HOLD し、`NO_SESSION_ATTRIBUTED_OBSERVATION` の表示と案内を維持したまま Owner 判断に戻す |
| Project All 要約（`/justice-review-project`） | 独立して成立する | Current Session の HOLD で止めない |
| Raw 互換経路（`/justice-review-raw`） | 独立して成立する | 同上 |

報告では **未実施**（実行していない検証）、**未観測**（実行したが該当事象が起きなかった）、**観測された失敗**（実行して失敗を確認した）を区別して記載する。

Current Session への帰属を実際の観測記録で確認できなかった場合（実 LLM Request が未承認、または隔離環境が使えない）、HOLD にはしない。帰属確認を `NOT_RUN` または `BLOCKED` として報告し、Current Session 機能の扱いは Human Owner が判断する。HOLD にするのは、実際の観測記録で帰属が成立しないことを確認した場合（観測された失敗）だけとする（F-004）。
