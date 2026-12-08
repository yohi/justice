# 利用ガイド

[English](usage.md) · [README](../README.ja.md)

> [!NOTE]
> この文書は[英語版](usage.md)の日本語訳です。内容に差異がある場合は英語版を正とします。

## Daily Advisory

OpenCode V2 Native TUIで観測したい作業の前にOpt-inします。Serverが状態とGitスナップショットを扱い、TUIはRPC結果を直接表示します。

| コマンド | 役割 |
| --- | --- |
| /justice-on | 観測Epoch開始・ベースライン取得 |
| /justice-off | 観測停止 |
| /justice-status | Session、ベースライン、独立したStrict Assurance状態 |
| /justice-review | レビュー要約の閲覧 |
| /justice-report | 読取り専用診断レポート |

HomeではDaily ONのみ空Sessionの作成と遷移を行ってから有効化できます。最初のプロンプトは遷移・結果表示を待ってください。他のDailyコマンドはSessionが必要で、S4・Model ManagerはSessionを作成しません。

Epoch中は通常どおり作業します。レポートはGitスナップショットを比較し、対応するテストコマンドを識別し、一意なPlan候補を診断します。候補はEpoch中に変更された、またはNative readが完了した`docs/superpowers/plans/<file>.md`です。候補なし・曖昧な場合は利用不能であり、最新ファイルを勝手に選びません。

| 診断 | 意味 |
| --- | --- |
| GAP-01 | 候補Scopeからの逸脱 |
| GAP-02 | 宣言されたCreate成果物の変更観測不足 |
| GAP-03 | 受入条件の証拠・限定的なテスト宣言との関連 |
| GAP-04 | Task・Stepの宣言情報。Task境界の判定はNOT_EVALUATEDのまま |
| GAP-05 | Superpowers Task Reviewerが報告したSpec Compliance不適合の観測（`OBSERVED_GAP / REVIEWER_REPORTED_GAP`）。適合報告はNOT_EVALUATEDのまま |

GAP-05はReviewerの報告の観測であり、Justiceの判定ではありません。残存リスクは次のとおりです。

- 他のPluginが、Subagentの配送に見せかけた合成メタデータを偽装できます。
- Reviewer自身が誤る可能性があり、Justiceは報告内容を検証しません。
- 報告とTaskの対応は、観測ではなくレビュー依頼によるDECLAREDです。
- 抽出はSuperpowersのレビューテンプレート形式に依存します。
- Reviewerがbackground作業を残すと、途中経過の配送（wrapper `state="running"`）で子の結合が閉じられます。後から届く最終報告はlate/duplicateとして扱われ採用されません。誤採用ではなく取りこぼしです。
- Host契約上起きないはずのchildID相関競合が起きても、採用済みのReviewは取り消されず、Reportは`correlation conflict`として不完全と表示します。
- Event Streamが終了すると観測は止まり、Reportは不完全と表示します。
- 実運用での検証は行っていません。

独立したGit Worktree比較はWorktreeの変更であり、Agentの帰属を示しません。UNKNOWN、NOT_EVALUATED、EVIDENCE_MISSINGは制約・証拠不足であって失敗の証明ではありません。観測上の一致も正式PASSではありません。[技術仕様](../SPEC.md#daily-advisory)と[運用](operations.md)を参照してください。

## S4 guidance

[モデル設定](configuration.md#s4-model-configuration)を用意するかModel ManagerでDraftを作ります。対象Sessionで/justice-s4-on、/justice-s4-statusを実行し、親Agentに該当する名前付きRequestを参照するよう指示します。Request名は利用者定義です。SuperpowersのSkillを変更せずImplementer・Reviewerに別Requestを利用できます。

/justice-s4-offで以後のGuidanceを停止します。既に供給されたContextは消えません。設定編集後は明示的にONし直します。Active Snapshotは自動更新されず、再有効化失敗時も以前のSnapshotは復活しません。

S4はAgent起動・Native Model上書き・Provider失敗時の再試行・利用枠取得を行いません。推薦に従うかは親Agentが判断します。Workspace・別Worktreeは新形式の対応範囲外です。

## Model Manager

既存Session内で/justice-modelを実行します。S4がOFFでも利用でき、開くだけでONにはなりません。

1. Status / Effective Configurationで状態を確認します。新形式の両ファイルが無い場合、Quick Setupで既存設定を上書き・自動移行せず新規Draftを作れます。
2. GlobalまたはProjectのSave targetを選びます。切替時は確認後にDraftが破棄されます。Globalは他Projectにも影響し得ます。PolicyはGlobalのみです。
3. Model Aliases、Agents、Categories、Requests、Profiles、Global Policyで変更案を作ります。Native Provider/Model/Variant、Alias、検証付き手入力を使え、候補Chainを並べ替えられます。RequestはProfile差分とは別です。
4. Preview Changesで生の変更、有効構成、Profile、Compiler状態（COMPILED、Catalog利用不能ならSKIPPED）を確認します。Previewは書き込みません。
5. Manual Edit Guidanceを手動反映します。SET/REMOVE、パス、非表示billingRefは[設定](configuration.md#manual-editing-and-revisions)を参照してください。
6. Reloadで保存済みrevisionを確認し、必要ならS4を明示的にONします。

直接Saveは利用できません（NO_SAFE_CONDITIONAL_UPDATE）。Native Modelへの適用もありません。閲覧画面はNext/Closeでページ送りし、選択メニューにはHostの検索欄が残ります。反映しない場合はDiscard DraftまたはCloseを使います。SessionのないHomeでは案内のみです。

## Strict Assurance

固定Owner Packageと検証済み読取り専用境界を必要とする独立した単一Task向けOpt-in診断です。既定OFFで、Daily Advisoryから昇格しません。[契約](../SPEC.md#strict-assurance-and-offline-diagnostics)を参照してください。架空の承認Digestや書込み可能な入力Mountを使用しないでください。

## V1 workflow

以下はV1専用でV2には提供されません。

```text
/justice-start ship the feature --design docs/design.md --plan docs/plans/feature.md
/justice-implement --plan docs/plans/feature.md --approved
```

最初のコマンドで設計・計画準備のGuidanceを受けます。人間の承認・マージを別途確認後、2つ目を実行します。対象委譲1回分のArmであり、Taskを起動しません。後続の対象委譲も明示的にArmします。予約済みチャットFallback Markerは動作するコマンドではありません。

V1はTask補強、フィードバック、再試行・ループ助言、Wisdomも提供します。JusticeはPR作成やマージを直接行いません。パス・認可規則は[SPEC](../SPEC.md#v1-workflow-integration)を参照してください。

## Review summary

公開Tool justice_reviewはレビュー情報を読み取ります。V1は承認境界を通じたScope付き解決要求に対応しますが、V2には互換承認チャネルがなく拒否します。V2の/justice-reviewは読取り専用です。
