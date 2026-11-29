# RC4 Native Evidence Observation 設計・Spike 記録

Issue #423。基準は v6.0.0-rc.3、対象 Host は OpenCode V2.3.2 です。Daily Advisory の保証限界
（`advisoryOnly` / `trustLevel=OBSERVED` / `formalVerdict=UNKNOWN` / `ownerAuthorityStatus=NOT_PROVEN` /
`coverageCompleteness=NOT_ESTABLISHED`）は変更しません。

## 1. 目的

RC3 の実利用で、`python3 -m unittest` による TDD が `redGreen=NOT_OBSERVED` になりました。原因を観測事実と仮説に分け、
Native 証拠の範囲でテスト実行・結果・Plan Scope の診断を改善します。

## 2. Spike の方法と範囲

- v2.3.2 タグのソース（`packages/core/src/tool/plugin/shell.ts`、`tool.ts`）を読み、Hook payload と shell 結果の形を確認しました。
- 実 Host（V2.3.2 バイナリ）を、一時 HOME / XDG_*、一時 Git リポジトリ、`--standalone`、Mock Provider（ループバックの
  OpenAI 互換サーバ）で隔離起動しました。通常環境の設定・認証・サービスには触れていません。実 LLM は使っていません。
- 観測用の使い捨て Plugin（リポジトリ外）が、合成 Fixture の Hook payload だけを一時ファイルに記録しました。
  この記録機構は製品には含めていません。
- SQLite（`opencode.db`）は隔離環境で読み取り専用に確認しただけで、製品実装は SQLite に依存しません。
- `session.messages` による保存済み Tool Part の取得は採用しませんでした。`execute.after` が構造化結果を直接渡すため不要です。

## 3. RC3 の `NOT_OBSERVED` の原因

| 区分 | 内容 |
| --- | --- |
| 観測済み事実（ソース） | `classify.ts` の許可リストに `python3 -m unittest` が無く、`kind=OTHER` として扱われる |
| 観測済み事実（ソース） | `observe()` は AFTER の結果を `UNKNOWN` 固定にしていた |
| 観測済み事実（実 Host） | Hook は発火し、`id` / `sessionID` / `input.command` が BEFORE・AFTER の両方に入る |
| 結論 | Hook の故障ではなく、分類漏れと結果の未読が原因 |

## 4. native_evidence_capability（実 Host V2.3.2）

```yaml
native_evidence_capability:
  test_invocation: PROVEN        # shell の BEFORE/AFTER に input.command が入る
  execution_identity: PROVEN     # 同一 callId が BEFORE/AFTER で一致（実 Host で確認）
  session_identity: PROVEN       # payload に sessionID
  location_identity: NOT_PROVEN  # payload に Location は無い。Plugin の setup context.location のみ
  completion: PROVEN             # status=completed / error
  exit_code: PROVEN              # result.output.exitCode と result.metadata.exit（構造化。一致を確認）
  test_result: PROVEN_FOR_LIMITED_RUNNERS  # Host は結果を渡さない。ランナーの結果行をメモリ上で解釈（unittest のみ実 Host 確認）
  execution_error: PROVEN        # 存在しないコマンドは exit 127（completed）。python -m 欠落は exit 1
  timeout: PROVEN                # フォアグラウンド Timeout は失敗でなくバックグラウンド移行（status=running, exitCode=null）
  cancellation: PROVEN           # status=error, error.metadata.interrupted=true
```

実 Host で観測した shell 結果（合成 Fixture、Python 3.15.2、`unittest`）:

| ケース | status | exitCode | 備考 |
| --- | --- | --- | --- |
| assertion 失敗 | completed | 1 | 結果行 `FAILED (failures=N)` |
| import 失敗 / 未実装シンボルの import | completed | 1 | `unittest.loader._FailedTest`（assertion 失敗と終了コードで区別不能） |
| 成功 | completed | 0 | 結果行 `OK` |
| テスト 0 件 | completed | 5 | `NO TESTS RAN` |
| 存在しないコマンド | completed | 127 | |
| `python3 -m <無い module>` | completed | 1 | `No module named` |
| 前景 Timeout | completed | null | `metadata.status=running`、`shellID` あり。後で完了しても Justice は追跡しない |
| 利用者の Cancel | error | なし | `error.metadata.interrupted=true` |

重要: 非 0 の終了コードも `completed` で返ります。`completed` も非 0 の終了コードも、単独ではテストの成否を意味しません。

## 5. 設計判断

1. **RED/GREEN は「終了コード + ランナーの結果行」の両方で判定する。** 終了コードだけでは、assertion 失敗・import 失敗・
   runner 欠落（いずれも exit 1）を区別できません。結果行は判定時にメモリ上でのみ使い、保存しません。
2. **結果行を解釈するのは unittest と pytest のみ。** `bun test` / `vitest` / `cargo test` / `go test` は実行を観測するが
   RED/GREEN は `UNKNOWN`（`TEST_RESULT_UNRECOGNIZED`）。範囲を広げる場合は runner ごとに結果行の形を実 Host で確認する。
3. **import 失敗は RED にしない**（`TEST_COLLECTION_ERROR`）。TDD で未実装シンボルを import すると、この経路になる。
4. **EXECUTION_ERROR** は exit 126/127、runner モジュール欠落、Cancel 以外の Tool error。Timeout・Cancel・シグナル終了は
   `UNKNOWN` + 固定理由コード。
5. **相関**: 最初の AFTER だけが確定する。重複 AFTER・確定後の BEFORE は無視する（二重計上防止）。BEFORE の無い AFTER、
   前 Epoch の callId は無視する。runner は BEFORE 時の識別結果を保持し、AFTER の `input` が欠けても解決できる。
6. **package script（`npm test` 等）は認識しない。** 名前だけでテスト実行を保証できない。
7. **Plan Scope**: 現在 Epoch で「変更された」または「Native `read` が完了した」計画が 1 件のときだけ採用する。複数は選ばない
   （`PLAN_SCOPE_AMBIGUOUS`）。存在・更新日時・ファイル名・最新 Commit では選ばない。計画ファイル自体はスコープ比較から除く。
8. **計画のパーサは緩めない。** 宣言行に注釈・複数パスが付く計画は全体が `UNKNOWN`（既存の方針。実際の Superpowers 計画にも
   注釈付きの行が多く、この場合は Plan Scope が成立しない）。
9. **unittest の GREEN** は「実行件数 − Skip − expected failures ≥ 1」かつ結果行がちょうど 1 つで属性が既知・非矛盾のときだけ。
10. **Plan の一意性**: read パスは Git worktree root 基準へ対応付け（相対は Location 基準）、対応付け不能・観測欠落（上限超過、バッファ満杯、
    レポート生成中の変化）は `UNKNOWN`。Runner 情報はイベントと同じ添字で保持し、バッファ上限を超えて増えない。
11. **Report Schema v2**: `testObservation`、`redGreen.{executionErrors,unknown,sequence}` を追加。未観測のときは件数を表示しない。

## 6. 検証状況

- 単体・結合テスト、型検査、lint、build は `bun run` で実行（結果は最終報告）。
- 実 Host（Mock Provider）で確認: Hook 発火、payload、RED/GREEN/import 失敗/runner 欠落/Timeout/Cancel、計画の作成後 ON・
  ON 前コミット済み計画の読み取りによる `WITHIN_SCOPE`、`/justice-status` → `/justice-on` → `/justice-report` → `/justice-off`
  → `/justice-status`、コマンド実行によるモデル要求の増加が 0 件であること。
- 実 Host で未確認: `python3 -m pytest` の成功・失敗の結果行、`bun test` 等、ON 前の未コミット計画、複数 Location、
  Hook 登録の部分失敗。これらは単体テストのみ。

## 7. 既知の限界

- GREEN は「意味のあるテストか」を判断しない。
- RED は「テスト失敗を示す結果行を観測した」であり、期待した理由での失敗（TDD の正しい RED）ではない。
- 件数はテストコマンドの実行回数。順序は開始順で、完了順ではない。
- バックグラウンドへ移った後に完了したテストは追跡しない。
- Epoch 中に Commit すると `HEAD_CHANGED` で ChangeSet の帰属が `UNKNOWN` になる（RC3 から変更なし）。
