# Review Summary UX（Issue #463）Native 検証報告

**日付**: 2026-12-15
**対象**: `/justice-review`（CURRENT_SESSION）、`/justice-review-project`（PROJECT_ALL）、`/justice-review-raw`（既存の集計 JSON）
**Host**: OpenCode 2.5.1（隔離起動、`--standalone`）。2.3.2 は既存の回帰テストでの確認対象で、実機検証は行っていない。

## 分類の凡例

各項目は、実施して成功 / 未実施（NOT_RUN・BLOCKED）/ 未観測 / 観測された失敗のいずれかで記録する。

## 検証コマンド（devcontainer 内、root）

| 項目 | 結果 | 分類 |
| --- | --- | --- |
| `bun run test` | 初回: 5110 成功、2 失敗（下記）。期待値を更新後の再実行: 257 ファイル成功、2 スキップ。テスト 5112 成功、7 スキップ（5119 件）、失敗 0 | 初回は観測された失敗、再実行で成功 |
| `bun run lint` | 0 errors、904 warnings（既存の `security/detect-object-injection` 等） | 実施して成功 |
| `bun run build` | 終了コード 0（`opencode-v2-plugin.js`、`opencode-v2-tui.js` を含む） | 実施して成功 |
| `git diff --check`（host） | 問題なし | 実施して成功 |

テストの 2 失敗は `tests/unit/s4-model-config-tui.test.ts` の登録コマンド数の想定（8 件）に対し、実際は 10 件（`/justice-review-project` と `/justice-review-raw` の追加）である点による。Task 4 のコマンド追加に起因する回帰テストの期待値の古さであり、その後、コントローラが同ファイルの期待値 2 か所を 8 から 10 に更新した（コマンド追加に伴う正当な更新で、検証の緩和ではない）。

## Typecheck（F-005）

| フィールド | 値 |
| --- | --- |
| `typecheck_run`（base） | `RUN_OK_CLEAN`（終了 0、診断行 0、抽出成功、件数 0） |
| `typecheck_run`（after） | `RUN_OK_CLEAN`（同じ環境で再実行。終了 0、grep 0 件（終了 1）、抽出成功、件数 0） |
| `typecheck_comparison` | `TYPECHECK_PASS`（after が正常終了かつ診断 0 件） |
| 総件数（補助） | base 0、after 0 |

## 隔離 Native TUI（E1 合成ログ）

環境は、別 HOME・XDG ディレクトリ、一時 Project（`git init` と空コミット 1 件）、`dist/` と最小 `package.json` のみの Plugin ディレクトリ、`OPENCODE_DISABLE_PROJECT_CONFIG=1`、Provider 未設定、`env -i` で構成した。実 LLM Request・実資格情報は使っていない（検証後の Session メッセージ数 0）。通常稼働の Host・設定・データには触れていない。

合成ログは 30 Scope × 10 item、3 Session で、1 つの Session は Host が `/justice-on` で作った空 Session、他 2 つは合成 ID である。別 Session が 5 item に解決マーカーを書いた記録を含む。

| 項目 | 結果 | 分類 |
| --- | --- | --- |
| E1-1 `/justice-review` の要約が Finding より前に表示され、Next で Finding に到達する | state・件数・`shown=`・コマンド案内・免責が 1 ページ目の先頭にあり、要約は 1 ページに収まった（全 10 ページ）。Next で 2 ページ目の Finding に到達した | 実施して成功 |
| E1-2 `/justice-review-project` に Scope 別要約が出る | 1 ページ目に `shown=100 of open=295`・`omitted=195`、2 ページ目に Scope 別の open/resolved 一覧が出た（全 12 ページ） | 実施して成功 |
| E1-3 `/justice-review-raw` が従来 JSON を表示する | 従来の集計 JSON が表示された（全 671 ページ） | 実施して成功 |
| E1-4 Session 未選択時の No-target 文言 | 固定文言が表示された | 実施して成功 |
| E1-5 RPC エラー時の固定文言 | ログディレクトリの権限を外す操作では固定文言（LOG_READ_FAILED）には到達しなかった。Store が読取り不能を空として扱い、`NO_PROJECT_REVIEW_RECORDS`・`records=0`・`integrity=OK` を表示した（当時の表示。現在は `records_returned=0 (none returned; ...)`・`integrity=NO_VIOLATION_OBSERVED`・`completeness=UNKNOWN` に是正済み） | 未観測（固定文言の経路は発火せず） |
| E1-6 表示が遅くない | Enter から表示まで約 1.5 秒以内（tmux 操作の待機時間を含む上限値。厳密な計測ではない） | 実施して成功 |

補足の観測として、読取り不能なシャードがあっても `integrity=OK` と表示されるため、健全性表示は「読取り不能」を検出できない可能性がある。Owner の判断に委ねる懸念事項として記録する（Owner 承認の限定是正で、表示を `NO_VIOLATION_OBSERVED` と `completeness=UNKNOWN` に改め、読取り完全性を断定しないようにした。Store の挙動は変更していない）。

## 実 LLM Request を伴う証拠

| 区分 | 結果 | 分類 |
| --- | --- | --- |
| E2 実際の Review 観測記録の Session 帰属 | 実 LLM Request は Human Owner の別途承認が必要で、承認がないため実施していない | 未実施（NOT_RUN） |
| E3 Native Agent によるレビュー実行の観測 | 同上 | 未実施（NOT_RUN） |
| E4 Current Session への帰属の成立 | 同上。合成ログ（E1）は実際の Session 帰属の証拠ではない | 未実施（NOT_RUN） |

E4 は未実施のため、設計 §14 の HOLD にはせず、未確認として Owner の判断に委ねる。
