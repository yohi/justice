# Worktree 移行後の Lifecycle 診断(B1 + B2)設計

状態: **Human Owner 採択(2026-12-24、B1 + B2 限定実装承認)**
基準: Justice `v6.13.0` / `1efbd423`、OpenCode / SDK 2.5.1
関連: #357、#413、#456、#467

## 1. 原因

OpenCode 2.5.1 は Location ごとに別の Plugin instance を持つ。`session.move`(Host は worktree を作った Agent にこれを勧める)で Session が移ると、移動先の instance はメモリ内状態を持たないため Daily / S4 / Routing は既定の OFF になる。移動元の instance は残り、状態を保持する。OFF 自体は Location 分離の契約どおりである。問題は次の 2 点。

- S4 / Routing の STATUS が、明示 OFF と「この instance に記録がない」を区別しない。
- 移動元へ戻ると、不在期間があっても Daily は同じ epoch の `continuity=ACTIVE` を表示する。

## 2. 非ゴール

自動通知(B3)、状態の再確立・自動 ON(C)、永続化・継承(D)、Epoch の終了・無効化、Baseline の復元、Permission と `/justice-run` の変更、非公開 API。

## 3. 代替案

採択前の比較は A(運用回避)、B1(表示)、B2(中断表示)、B3(通知)、C、D。Owner は B1 + B2 を採択した。

## 4. B1: S4 / Routing STATUS

`/justice-s4-status` と `/justice-s4-routing-status` の既存出力は変えず、末尾に診断行を追加する。RPC 契約と `state=` 行は不変。ON / OFF 応答は不変。

| `record=` | 意味 |
| --- | --- |
| `ON` | この instance で有効 |
| `OFF_EXPLICIT_IN_THIS_INSTANCE` | この instance で明示 OFF |
| `ON_FAILED_IN_THIS_INSTANCE` | この instance の有効化が失敗した |
| `ON_PENDING` | 有効化の処理中 |
| `NO_RECORD_IN_THIS_INSTANCE` | この instance はこの Session の ON / OFF を扱っていない |
| `HISTORY_UNAVAILABLE` | 扱ったが記録が失われた(上限超過など) |

- `NO_RECORD_IN_THIS_INSTANCE` と `HISTORY_UNAVAILABLE` は `priorState=UNKNOWN`。過去の ON / OFF は推測しない。
- `scope=THIS_PLUGIN_INSTANCE instance= location= session=` は Daily の `observation:` と同じ token。instance token は Daily と S4 で共有する。
- `next=` は既存コマンドの明示再実行を案内する。
- 記録は Session ごと・最大 256 件、Advisory と Routing は独立。記録の有無の判定は、削除されない世代 Map で行う。
- Project Root 種別は新たに読まない。ON の STATUS と Daily の `delegation.projectRoot` が既存の表示。

## 5. B2: 移動の記録

Daily Advisory は公開イベント `session.moved` を、inbox とは別の購読で受ける。#467 の「新規 Hook / Collector なし」に対する、この目的に限った例外である。

- 対象は、この instance が active epoch を持つ Session だけ。記録は epoch の状態内に置き、OFF / 新 epoch で消える。
- epoch 開始より前の `created` を持つイベントは無視する。同じ event id は 1 回だけ数える。`durable.seq` が古いイベントは件数には入るが、最後の所在は上書きしない。
- 数える event id は 64 件まで。超えたら `countLimit=REACHED`。
- epoch、baseline、イベント buffer、判定結果は変えない。移動先へは何も送らない。
- 保存はメモリ内のみ。Report の schema は変えず、本文の末尾に行を足す。STATUS と Report は同じ整形を使う。

| 表示 | 条件 |
| --- | --- |
| `movement=OBSERVED ... observationGap=POSSIBLE` | この epoch で移動イベントを受けた |
| `movement=NOT_OBSERVED ... observationGap=NOT_ESTABLISHED` | 購読は有効で、受けていない(完全観測の証明ではない) |
| `movement=UNKNOWN ...` | 購読が未対応・失敗・終了し、受けたイベントがない |

どの場合も `missedOperations=NOT_DETERMINED`。欠けた操作数、イベント数、中断時間は断定しない。

Daily STATUS の追加出力の上限は、#467 設計の 9 行から 11 行になる(`movement=` と `movement.note=` の 2 行)。1 行 320 文字と合計 2000 文字は変えない。

## 6. 安全性

購読・整形の失敗は catch し、Native の移動を妨げない。出力は固定語彙・整数・HMAC token だけで、raw Session ID と絶対パスは出さない。
