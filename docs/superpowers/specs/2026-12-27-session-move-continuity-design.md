# Worktree 移動後の安全な自動再有効化 設計

状態: **方式 B' と D-1〜D-7 は採択済み(2026-12-27)。F-001〜003 と、実装前最終レビューの 3 件(§16)を反映済み。早期 Gate G-01〜04 は両形式で PASS し、採択済み。製品実装は NOT_AUTHORIZED。**
関連: #491、#488、#483、#467、#440、PR #489

| 固定 Identity | 値 |
| --- | --- |
| master = origin/master = HEAD | `6074c2369134c87ff686c9504182076b97b88525` |
| Tree | `d72e1677902403621d4b357bf0ca0fd9b74db40f` |
| Version | `6.17.0` |
| 着手時の作業ツリー | clean |
| Host | OpenCode `v2.5.1` / `d98c6c183c72d0f9aa66108721b2a27c04936df2`(公開ソース) |

本書の Host に関する記述は、特記がなければ固定ソースの静的確認である。実 Host で確かめたのは §14 の早期 Gate の範囲だけで、製品の再有効化は実行していない。

## 1. 目的

Owner が Justice を明示的に有効化して始めた開発で、Session が別の Worktree へ移っても、Daily Advisory・S4 Advisory・S4 Subagent Routing の利用が途切れないようにする。

**引き継ぐのは「この Session でこの機能を使う」という Owner の意思だけである。** 状態(Epoch、Baseline、Snapshot)は移動先で新しく作る。

ゴール:

- 許可された移動の後、最初の LLM 要求が作られる前に、移動元で Owner が ON にした機能を再有効化する。
- 間に合わない場合と失敗した場合は、開発を止めず、実際の状態をそのまま示す。

非ゴール: Server 再起動後の復元、永続化、移動を伴わない再有効化、別 Session・別 Project への継続、LLM による ON 操作、Strict Assurance・Permission・Routing 条件の変更。

アンチゴール(動いても失敗とみなすもの):

- Owner が ON にしていない機能、または最後の操作が OFF の機能が、自動で ON になる。
- 別の場所で OFF にした機能が、戻った先に残る以前の ON によって使われ続ける(§10.4 の保証範囲内)。
- 要求を先に進めた後で、自動処理が状態や記録を変える。
- 取り消された許可が、遅れて届いた処理によって復活する。
- 自動処理の失効が、正当な Owner 操作を古い操作として拒否させる。
- 移動先で未確立の状態を「有効」と示す。
- 再有効化の待ち時間が、通常の要求にも毎回かかる。

## 2. 課題と証拠

v6.17.0 の通常利用(`/justice-run ...`)の診断トレースで、移動元は Daily READY / S4 ON / Routing ON、移動後は 3 機能とも OFF だった。移動後の要求 52 回は、すべて OFF の Context で追加された。再有効化の案内は最終報告に現れなかった(#488 の完了記録)。

ここから言えるのは次の 2 点である。

- 状態が Location ごとの instance に閉じる現行契約どおりの挙動で、不具合ではない。
- Session State Context で OFF を知らせるだけ(現行の案内)では、継続につながらなかった。Agent が案内しなかった理由は未確定である。

Context の追加件数は、Provider 到達、LLM の認識、Routing の適用回数の証明ではない。

## 3. 現行実装の調査結果

| 対象 | 事実 | 設計への影響 |
| --- | --- | --- |
| `/justice-run` | TUI が Daily ON と S4 ON の既存 RPC を送った後、prompt を 1 回送る。Routing には触れない | Server からは `/justice-on` と区別できない。区別せずに済む設計にする |
| Daily ON | Git snapshot → `turnOn` → 確認の snapshot。各 15 秒の signal。`generations` で後発の ON/OFF が優先 | 処理本体を再利用できる。ただし Session は**存在だけを確認し、現在地・Project・Child・Workspace を検査しない**。また `turnOn` は確認の snapshot より先に行われ、その間は READY に見える。自動実行と継続許可の発行では、どちらもそのまま使えない |
| S4 ON | 設定・Agent・Model の読取り → Session 再検証 → 同期区間で commit。`activeGeneration` で後発が優先 | `activate` をそのまま再利用できる。読取りに時間上限はない |
| Routing ON | 検証後に同期で opt-in を立てる。適用時は lease で全条件を再検査 | opt-in を立てるだけでよい。適用条件には触れない |
| 「この instance で操作済みか」 | `generations` / `activeGeneration` / `routingGeneration` が保持し、破棄されない | 移動先の既存 ON・明示 OFF・ON 失敗を、表示用の記録に頼らず判別できる |
| 表示用の記録 | `transitions`、`activationRecords`、診断ジャーナルは「製品判定で読まない」契約 | 今回も読まない |
| Hook の登録順 | Preset → S4 Guidance → Delegation Map → Session State | S4 の直前に 1 つ登録すれば、Guidance と状態表示の両方に先行する |
| Worktree の検証 | `verifyProjectRoot` が、本体の `.git` と linked worktree の相互参照を構造検査する | そのまま再利用する |
| Workspace 判定 | 既存の Session 検査はトップレベルの `workspaceID` だけを見る。公開型では `location.workspaceID` にある | 新しい経路では両方を検査する。既存検査は変えない |

既存の `continuity=` は Daily の Epoch 継続を示す別の診断行である。混同を避けるため、本機能の名前に continuity は使わない。

## 4. OpenCode 2.5.1 での成立性

### 4.1 移動から最初の要求まで

根拠は `packages/core/src` の `session/move.ts`、`session/execution.ts`、`session/runner/llm.ts`、`session/model-request.ts`、`plugin/hooks.ts`、`plugin/supervisor.ts`、`plugin.ts` と、`packages/plugin/src/promise/adapter.ts`。

1. `session.move` は、移動を確定する前に移動先 Location を起動する(起動できなければ移動は失敗する)。Plugin の setup は裏で進むので、この時点で終わっているとは限らない。
2. ターン実行中の移動は inbox に入り、**次のステップ境界**で確定する。直前のステップの前景 Tool は終わっている。待機中の Session なら、その場で確定する。
3. 確定後、runner は `Moved` を返して抜ける。Host は Session を読み直し、移動先の runner を始める。
4. 移動先の runner は、Session の選択より前に `plugins.awaitActivation` を待つ。Plugin の setup はここまでに終わっている。
5. 要求の組立ての最後に `context` Hook を登録順に実行し、**各 callback の Promise 完了を待ってから**次へ進む。Host 側の時間上限は見当たらない。
6. すべての Hook が終わってから、LLM へ要求を送る。Tool の Hook はその応答の後に動く。

**帰結 1**: S4 Guidance の Hook より先に登録した Hook の中で待てば、最初の要求に間に合う。この順序は早期 Gate で実 Host でも確認した。製品の再有効化そのものは未検証である。

**帰結 2**: 実行中の Session の移動はステップ境界でしか確定しないので、Hook が待っている間は、同じ Session の通常の移動は確定しない。Hook が時間切れで先に戻った後は、この前提は使えない。

**帰結 3**: Host に時間上限がないので、Justice 側で必ず上限を設ける。

### 4.2 移動イベントは要らない

`session.moved` は移動元と移動先に配送される。しかし、移動先の Plugin がまだ購読を始めていなければ届かず、購読側の処理が最初の要求より先に終わる保証もない。

一方、移動先の Hook が呼ばれた時点で、`session.get` は確定済みの現在地を返す。「Owner が ON にした Worktree」と「Host が返す現在の Worktree」が違えば、移動は起きている。**通知ではなく Host の現在状態で判定する**ので、イベントの重複・遅延・欠落・順序は結果に影響しない。

### 4.3 instance 間の共有

移動元と移動先は別の instance である。ローカル形式の Plugin は Location ごとに再評価されるため、モジュール変数は共有されない。`globalThis` + `Symbol.for` の共有は、#488 の早期確認 G-01〜04 で、package 形式とローカル形式の両方とも PASS している。これは共有手段の証拠であり、本機能の安全性の証拠ではない。

### 4.4 Project ID だけでは足りない

Project ID は remote または root commit から作られ、**同じ repository の別 clone でも同じ値になる**。このため「同じ Project」は、Project ID に加えて本体ディレクトリ(`location.project.canonical`)の一致で確認する。`canonical` は `.git` の内容から導かれるので、`verifyProjectRoot` による構造検査も併せて行う。

### 4.5 静的確認と実 Host 確認の区分

| 事項 | 静的 | 実 Host |
| --- | --- | --- |
| Hook の順次実行と完了待ち | 確認済み | 確認済み(G-01、G-02) |
| 移動先 runner が Plugin の setup を待つ | 確認済み | 確認済み(G-01、G-04 の直後送信) |
| Hook 内の `session.get` が移動先を返す | 確認済み | 確認済み(G-03) |
| Hook 内の `agent.list` / `model.list` / Git が停止しない | 停止する要因は見当たらない | 両形式各 10 回で停止なし(G-04) |
| 再有効化の所要時間 | 判断できない | **未確認**。G-04 は簡易 fixture の値で、製品の処理を含まない |
| 実際の Workspace にある Session の形 | `location.workspaceID` にある | 未確認(NOT_RUN) |
| プロセス内の共有 | 確認済み | #488 で確認済み |

## 5. Approaches

| 方式 | 内容 |
| --- | --- |
| A | `session.moved` を受けた時点で移動先を ON にする |
| B | 許可と、イベントで検証した移動情報を台帳に置き、移動先の最初の要求で再有効化する(Issue の推奨候補) |
| **B'** | 台帳には Owner の意思と最後の Worktree だけを置く。移動は Host の現在地で判定し、最初の要求の Hook で再有効化する |
| C | 自動化せず、Owner への案内を強める |
| D | 先に Worktree を作って移動し、その後で Justice を ON にする |
| E | TUI Plugin が移動を検知し、移動先へ ON の RPC を送る |

| 観点 | A | B | **B'** | C | D | E |
| --- | --- | --- | --- | --- | --- | --- |
| 実現可能性 | 低い。移動先が受信できない場合がある | 静的に成立 | 静的に成立 | 成立 | 今すぐ可能 | 部分的 |
| 最初の要求 | 保証なし | 間に合う見込み | 間に合う見込み | 間に合わない | 対象外 | 保証なし。TUI がなければ動かない |
| 安全性 | イベントの順序・重複に依存 | 移動記録の相関と失効が必要 | Host の現在地が正本 | 最も高い | 最も高い | 複数の TUI で重複しうる |
| 開発継続性 | 不安定 | 高い | 高い | 今回の事例で不足 | Owner が毎回準備。途中の移動には効かない | 中 |
| 実装規模 | 中 | 大 | 中 | 小 | なし | 中 |
| 既存契約への影響 | 購読が判定に入る | 購読が判定に入る | 移動先は常に OFF、の例外を opt-in で追加 | なし | なし | TUI が状態変更を自動で行う |
| 追加処理と遅延 | 移動ごと | 移動ごと | 移動ごと。通常の要求では台帳を 1 回見るだけ | なし | なし | 移動ごと |
| Host 版への依存 | 配送規則 | 配送規則と Hook 順序 | Hook 順序と `session.get` | なし | なし | TUI の event API |
| 保守性 | 低い | 中 | 高い | 高い | 高い | 低い |
| 実 Host 確認 | 配送と順序 | 配送、順序、時間 | 順序と時間 | 不要 | 不要 | 配送と時間 |

**推奨は B'。** B から移動イベントの管理を除いた形で、部品が少なく、Issue が挙げたイベント競合の多くが生じない。

- **C は縮退先として使う。** 再有効化できなかったときは、既存の Session State Context と STATUS が OFF・理由・手動 ON の方法を示す。
- **D は当面の回避策として有効である。** 移動先の Worktree を開いてから `/justice-run` を使えば、本機能がなくても途切れない。ただし、今回の事例のように Agent が途中で Worktree を作って移る流れは救えない。
- Session の `metadata`(公開 API)に許可を保存する案は不採択。永続化されて再起動後も残り、他からも書き換えられる。

## 6. 設定

```jsonc
{ "options": { "followSessionMove": { "enabled": true } } }
```

- 既存の `sessionState` / `diagnostics` と同じ strict object。登録時に 1 回読み、**既定 OFF**。
- 設定例にあった `continuity.enabled` と `followSessionMove` の 2 段は、片方だけ true の意味が曖昧になるため、1 つにまとめる。
- 機能ごとの設定は設けない。機能単位の許可は、Owner が ON にしたかどうかで決まる(§7.1)。
- **設定だけでは何も ON にならない。** 移動元と移動先の両方の instance で有効なときだけ、再有効化する。
- 未指定または `false` なら、Hook・台帳・共有プロパティを作らず、許可も発行しない。出力は v6.17.0 と同じ。
- **例外は 1 つだけ。** 無効な instance も、Owner の明示 OFF を受けたときは、**既に存在する**台帳の該当項目を取り消す(§7.4)。台帳がなければ何もしない。
- 不正な値、Workspace の Location、検証できない Worktree、共有できない環境では機能を無効にし、`/justice-status` に理由を 1 行だけ示す(§11)。

## 7. 継続許可

### 7.1 発行方式

| 方式 | 評価 |
| --- | --- |
| **opt-in が有効なとき、Owner の明示 ON を許可とみなす** | **推奨。** 新しい操作が不要で、`/justice-run` もそのまま使える。機能ごとの ON が、そのまま機能ごとの許可になる |
| 専用の操作で Session ごとに発行 | 意思は最も明確。ただし忘れると今回と同じ結果になり、コマンドと RPC が増える |
| `/justice-run` の明示オプション | 個別の ON で始めた開発に効かない。Server に伝えるための RPC 契約変更が必要 |

推奨方式では、「移動後も続けてよい」という Owner の同意は設定の opt-in が、「どの Session のどの機能か」は明示 ON が表す。`/justice-run` は Daily と S4 だけを ON にするので、Routing は Owner が `/justice-s4-routing-on` を実行した場合だけ対象になる。

### 7.2 台帳

`globalThis` の `Symbol.for("@yohi/justice/follow-session-move/1")` に、専用の台帳を 1 つ置く。診断ジャーナルとは別のオブジェクトで、互いに参照しない。

| 項目 | 内容 |
| --- | --- |
| キー | Project ID と Session ID の組(台帳内の鍵による HMAC) |
| `repository` | 本体ディレクトリの HMAC |
| `place` | Justice が最後に Session を確認した Worktree(`location.project.directory` の HMAC) |
| 機能ごとの意思 | `ON` / `OFF` / `NONE` と、台帳全体で単調に増える番号 `rev` |
| `touched` | 最後に使った時刻 |

Epoch、Baseline、Snapshot、設定、モデル名は持たない。raw ID とパスも保持しない。

各 instance は別に、機能ごとの `mark` を持つ。これは、ローカルの ON/OFF を受理した時点の `rev` の最大値で、「その後に別の場所で OFF にされたか」を比べるためだけに使う。共有しない。

### 7.3 帰属の確認

継続許可に関わる操作は、次をすべて満たす Session の読取り結果があるときだけ「帰属を確認できた」とする。発行・取消と、移動先での判定(§8)は、同じ関数を使う。

- `id` と `projectID` が、操作の対象とこの instance に一致する。
- `parentID` がない(Root Session)。
- `location.directory` が、この instance の directory と一致する。
- `location.workspaceID` とトップレベルの `workspaceID` の値が、どちらも `undefined`(Plugin の `context.location` は、Workspace でなくてもキー自体を持つ)。

Repository と Worktree は、instance の起動時に `verifyProjectRoot` で検証した自分の値を使う。検証できない instance は発行できず、無効な instance と同じく取消だけを行う。

**追加の `session.get` は 0 回である。** Daily も S4 / Routing も、操作を受理する前に既に 1 回読んでいる。現行の Daily はその結果の有無だけを見て捨てているので、結果を渡すようにする。

**既存の ON/OFF の受理条件と応答は変えない。** 帰属を確認できない Daily ON は、これまでどおりローカルでは有効になるが、許可は発行しない。

### 7.4 発行・更新・取消・消費

台帳を書き換えるのは次の操作だけである。**自動再有効化は、意思を発行も更新もしない。**

| 契機 | 帰属を確認できた | 確認できない(取得失敗・不正な形・不一致) |
| --- | --- | --- |
| Owner の ON を受理した | 項目を作り、その機能を `NONE` にして `rev` を得る | 何も書かない |
| その ON が確立した | 機能の `rev` が受理時と同じときだけ `ON` にする | 何も書かない |
| その ON が失敗した | `NONE` のまま。失敗した ON を許可として残さない | 何も書かない |
| Owner の OFF(下記) | `OFF` にする | 項目があれば、`ON` と `NONE` を**新しい `rev` の `NONE`** にする。`OFF` は変えない |
| 移動先で Session を確認した(到着) | `place` を今の Worktree に進める。意思は変えない | 何も書かない |

- **受理時に `NONE`、確立時に `rev` を比較してから `ON`** とするので、ON の処理中に別の OFF や ON があれば、遅れて届いた確立は許可を復活させない。帰属を確認できない OFF も、確立待ちの `NONE` の `rev` を進めるので同じである。
- この取消で失われるのは許可だけである。処理中の Owner の ON は、既存の規則どおりローカルでは成立しうる。その後の新しい Owner の ON は、通常どおり許可を発行する。
- **OFF は取り消す側なので、確認できなくても許可は残さない。** ただし `OFF` ではなく `NONE` にとどめる。`OFF` にすると、実際には別の場所にいる Session の有効な機能まで止めてしまう(§10.1)。
- 形式と directory の検査を通った OFF は、既存処理が受理しなかった場合(Session 不一致、読取り失敗)でも右列に従う。後発の操作に負けた OFF は何も書かない。
- 有効な instance の OFF は、項目がなければ作る。発行に失敗した以前の ON にも、OFF を優先させるためである。無効な instance の OFF は、帰属を確認できてもできなくても、既存の項目だけを変える。
- OFF は 1 機能だけを変える。他の機能、別の Session・Project の項目には触れない。
- 最初の書込みで `place` を決める。以後は Owner の操作では動かさず、到着だけが進める。こうすると、移動先で最初の要求より先に Daily だけを手動で ON にしても、S4 の継続が失われない。
- **消費するのは 1 回分の移動であり、許可ではない。** 到着は `place` の比較と更新を同期で行うので、同じ移動で動くのは 1 回だけである。許可が残るため、A→B→C でも続く。
- 別の本体ディレクトリ(別 clone)で Owner の ON を受理した場合は、項目を作り直す。

| 寿命と上限 | 規則 |
| --- | --- |
| 有効期限 | 最後の要求または Owner 操作から **24 時間**。時計が戻った場合も期限切れとする |
| 保持上限 | 128 Session(既存の Routing の上限と同じ)。超えたら最も長く使われていない項目を捨てる |
| 移動元 instance の終了 | 許可は残る。移動元が先に破棄されても継続できる |
| 移動先 instance の終了 | 処理中の再有効化を無効にする。許可は残るが、同じ Worktree での再生成は移動ではないので再有効化しない |
| Server 再起動 | 台帳ごと消える。復元しない |
| 台帳を作れない・形が合わない | 機能を無効にする。instance 内だけの代替は作らない |

項目がないことは「許可がない」ことを意味する。期限切れ・破棄・障害は、どれも新しく ON にしない側へ倒れる。

### 7.5 信頼境界

同じプロセスの他 Plugin は `globalThis` に触れられるので、台帳を偽造できる。ただし、他 Plugin は元から同じプロセス権限を持つ。偽造で起こせるのは、Advisory の有効化と、Owner の設定範囲内での Routing opt-in までである。Permission、Strict Assurance、モデルの許可範囲は変わらない。**台帳は認可の境界ではなく、改変への耐性も保証しない。** プロセス内で共有できることと、有効化してよいことは別であり、後者は §8 の検査で判断する。

## 8. 適格性

移動先の Hook で、次をすべて満たすときだけ再有効化する。

1. 台帳に期限内の項目があり、`place` が今の Worktree と違う。
2. `session.get` の結果で、§7.3 の帰属を確認できる。
3. `location.project.canonical` が台帳の `repository` と一致する。
4. `verifyProjectRoot` が `MAIN` か `LINKED_WORKTREE` を返す。
5. 機能ごとに、意思が `ON` で、**この instance でまだ一度も ON/OFF 操作が処理されていない**。

条件 5 により、移動先の既存 ON は再初期化されず、明示 OFF と ON 失敗も上書きされない。各 instance での自動実行は、Session・機能ごとに最大 1 回になる。

Worktree を作っただけでは `place` は変わらないので、何も起きない。同じ Worktree 内のサブディレクトリへの移動は Worktree 移動ではないので、対象外とする。

## 9. 最初の要求での処理

### 9.1 順序

専用の `context` Hook を 1 つ、S4 の直前に登録する(opt-in 時だけ)。

```text
context Hook (移動先)
 0 [同期] 別の場所で OFF にされた機能が残っていれば、ローカルでも OFF にする(§10.1)
 1 [同期] 台帳を見る ─ 項目なし / 期限切れ / 同じ Worktree ─→ 即終了(I/O なし)
 2 session.get → 適格性 2          ┐
 3 verifyProjectRoot → 適格性 4    │
 4 [同期] 到着: 適格性 3 を確認し、   │ 全体で最大 5 秒。
   place を進め、対象の機能を決める  │ 超えたら 7 へ
 5 [同期] Routing の opt-in         │
 6 Daily と S4 を並行に実行          ┘
 7 [同期] 処理を閉じる。以後は何も確定できない
S4 Guidance Hook   → 新しい Snapshot の Guidance
Session State Hook → その時点の実際の状態
Provider へ要求
```

- **Daily の自動実行は、確立の順序だけを Owner の ON と変える。** Git snapshot を 2 回読んで一致を確かめ、`session.get` で現在地を確かめてから、同期で `turnOn` する。確認前の Epoch が READY に見える時間を作らないためである。2 回が食い違えば、最初から `UNAVAILABLE`(`SNAPSHOT_UNSTABLE`)の Baseline で始める。Owner の `/justice-on` の順序は変えない。
- S4 は既存の `activate` を使う。設定・Policy・Catalog の検証は変わらない。commit 前の Session 再検証は、自動実行では §7.3 の帰属確認に置き換える(読取りは同じ 1 回)。
- Routing の opt-in は S4 の成否と独立に立てる。S4 が有効でなければ、既存の lease 検査により適用されない。
- 状態表示は後の Hook が毎回読み直す。有効になる前に ON と示すことはない。

### 9.2 待機と確定の期限

**Hook が待つ時間と、自動処理が確定できる時間は同じである。** 5 秒(5,000 ms)とし、手順 2 の開始から数える。

- 手順 7 で処理を閉じると、以後の確定はすべて拒否される。閉じるのは、すべて終わったとき・期限に達したとき・instance の終了のいずれか早い時点である。
- 閉じてから Hook が戻るので、**S4 Guidance より後に自動処理が状態を変えることはない。** S4 Guidance、Session State Context、Tool 実行時の Routing は同じ状態を見る。
- 期限前に確立した機能は、そのまま残す。未完了の機能だけを、閉じる側が整理する(§9.4)。Daily は OFF のまま、S4 は既存の `ON_FAILED_IN_THIS_INSTANCE` になる。
- Git の読取りには中断の signal を渡し、閉じた時点で子プロセスを終わらせる。Host の `agent.list` などは中断できないので、返ってきた結果を捨てるだけにする。これは資源の解放であり、確定の期限ではない。
- 期限の判定には、時計の変更に影響されない単調時計を使う。timer の callback がまだ動いていなくても、時刻が期限に達していれば確定を拒否する。

**同じ Session の並行要求は、進行中の処理が閉じるまで一緒に待つ。** 期限も共有するので、待ち時間は 5 秒を超えない。先に進めると、その要求の途中で状態が変わりうるためである。

### 9.3 失敗と再試行

| 状況 | 結果 | 再試行 |
| --- | --- | --- |
| 到着前に `session.get` が失敗・不一致 | 何も変えない | 次の要求で試す。instance・Session ごとに**合計 3 回まで** |
| 到着前に期限切れ(`session.get` や検証が返らない) | 何も変えない | なし。以後の要求は待たない。Owner 操作 |
| Worktree を検証できない、別 clone | 再有効化しない。別 clone なら項目を消す | なし。Owner 操作 |
| Daily の Git 読取り失敗 | 既存どおり `UNAVAILABLE` の Epoch | なし。Owner の `/justice-on` |
| S4 の設定不正・読取り失敗 | 既存どおり OFF(`ON_FAILED_IN_THIS_INSTANCE`) | なし。Owner の `/justice-s4-on` |
| Routing の上限超過・Hook 不可 | 既存どおり OFF / `UNAVAILABLE` | なし |
| 到着後に期限切れ | 未完了の機能は OFF | その Run が始めた機能はなし(Owner の ON)。往復再訪は下記 |

片方の失敗は、もう片方に影響しない。

**5,000 ms は、再有効化の Run 1 回ごとの待機と確定の上限である。instance・Session ごとの累計の上限ではない。**

- 到着前に期限切れになった instance は、その Session の再有効化を以後試さず、要求も待たせない。
- 到着後に期限切れになった場合、Session が別の Worktree を経由して同じ instance へ戻ると、新しい Run が始まる。帰属と到着の確認、または未処理の機能(その後に許可された機能など)の再有効化が返らなければ、要求は最大 5 秒もう一度待つ(F-492-02、`CONFIRMED` / `ACCEPTED_RESIDUAL_RISK`、§15)。
- この場合も、閉じた後の確定禁止、Owner OFF の優先、帰属確認、処理済み機能を再初期化しないことは変わらない。

### 9.4 失敗と失効の区別

既存の `failOff()` は応答を作るだけでなく、S4 を OFF にし、Activation Record と診断トレースも書く。失効した自動処理がこれを呼ぶと、後の状態や記録を壊す。このため、**自動処理は非同期の待ちから戻るたびに、結果の種類を見るより先に有効性を同期で確認する。** 有効とは、処理トークン(§10.1)が現在のもので、かつ §10.1 規則 2 を満たすことである。

| 自動処理の結果 | 扱い |
| --- | --- |
| 有効なまま成功 | 確定する |
| 有効なまま失敗(Git 失敗、設定不正、例外、不正な値) | §9.3 の既存の失敗処理を行う |
| `session.get` で現在地を確認できない | 適格性を失ったとみなし、失効として扱う |
| 失効後の成功・失敗・例外・不正な値 | 何もせずに捨てる |

- 捨てる処理は、状態、Epoch、Baseline、Snapshot、Activation Record、診断トレース、台帳のどれにも触れない。自動処理が出した `session.get` の結果を診断の帰属に渡すのも、閉じる前だけとする。
- 未完了の機能の整理は、**閉じる側だけが 1 回行う**。処理トークンを無効にし、S4 なら `ON_FAILED` を 1 回記録する。既に確立・失敗処理が済んだ機能と、Owner 操作が引き継いだ機能には何もしない。重ねて呼んでも変わらない。
- `rev` の失効などで期限前に捨てた機能も、すべての処理が終わって閉じるときに同じ整理を受ける。S4 が `ON_PENDING` のまま残ることはない。
- Owner の手動 ON/OFF の失敗時処理は変えない。

## 10. 競合と状態遷移

### 10.1 規則

1. **Owner 操作の順序と、処理の失効は別々に管理する。**

   | 管理要素 | 責務 |
   | --- | --- |
   | Owner の操作番号(既存) | Owner 操作どうしの順序。到着時に発行し、検証後の昇格で比較する |
   | 処理トークン | 処理中の ON が今も有効か。Daily と S4 が、機能・Session ごとに 1 つ持つ |
   | 台帳の `rev` | 許可の取消と、instance 間の意思の変化 |
   | 期限 | 自動処理が確定できる時間 |

   - Owner 操作の昇格と自動処理の開始は、処理トークンを新しいものに置き換える。失効はトークンを取り除くだけである。
   - **失効は操作番号を発行も変更もしない。** 何度失効しても、検証中の Owner 操作も、その後の Owner 操作も、既存の比較だけで受け付けられる。
   - 自動処理は操作番号 0 を置く。Owner の番号は 1 から始まるので、自動処理より先に届いて検証中の操作も、後から届く操作も必ず勝つ。
   - Routing の ON/OFF は検証後に同期で終わり、処理中の状態がない。処理トークンは持たず、適用中の lease は既存の opt-in 世代で失効する。
2. **commit の直前に、同期で確認する。** 次のすべてを満たさなければ commit しない: 処理が閉じられていない、期限内、その機能の意思が `ON` で `rev` が開始時と同じ、`place` が今の Worktree。
3. Daily と S4 は、規則 2 の前に `session.get` で現在地を確かめる。
4. 自動処理は台帳の意思を書き換えない。古い自動処理が、新しい OFF や失効を取り消す経路はない。
5. **最新の明示 OFF を、以前の場所に残る ON より優先する。** 台帳の意思が `OFF` で、その `rev` がローカルの `mark` より新しければ、その instance の機能を OFF にする。同期で済み、I/O はない。
   - 行う時点は 2 つ: 各要求の専用 Hook の最初と、STATUS・`/justice-report` の応答を作る直前。
   - 既存の OFF と同じ状態変更を使うが、記録は `OFF_BY_OWNER_ELSEWHERE` とし、この instance での明示 OFF と区別する。
   - その instance で処理中の古い ON も、処理トークンを取り除いて失効させる。受付済みで検証中の Owner 操作は妨げない。
   - 既に OFF で処理中のものもなければ、状態も記録も変えない。別の場所の OFF が何度あっても、操作番号は変わらない。
   - 意思が `ON` や `NONE` なら何もしない。この規則が ON にすることはない。

### 10.2 古い ON の扱いの比較

| 方式 | STATUS・Guidance・Routing の整合 | 規模 |
| --- | --- | --- |
| **実際に OFF へ遷移させる(採用)** | 正本が 1 つなので、すべて自然に OFF になる | 小。既存の OFF を呼ぶ |
| 利用だけを抑止する | Guidance、Routing の lease、Daily の観測、3 つの STATUS、Context にそれぞれ判定が要る。1 か所漏れると食い違う | 中 |

### 10.3 遷移表

| 経過 | 結果 |
| --- | --- |
| ON → 移動 | 移動先の最初の要求で再有効化 |
| ON → 移動 → OFF | 移動先で OFF。意思も `OFF` になり、次の移動先でも有効にしない |
| OFF → 移動 | 有効にしない |
| ON → 移動 → 手動の再 ON | 手動が優先。新しい `rev` になり、進行中の自動処理は無効 |
| ON → 失敗 → 手動の再 ON | 手動が成立すれば、次の移動でも続く |
| A→B→A(A が残っている) | A の既存状態をそのまま使う(v6.17.0 と同じ)。再初期化しない |
| A→B→A(A が破棄済み) | A を新しい instance として再有効化 |
| **A→B(OFF)→A(A が残っている)** | **A の以前の ON を OFF にしてから Guidance を作る。OFF にした機能だけが対象** |
| A→B(OFF)→A、A で最初の要求より先に STATUS | STATUS も OFF を示す |
| A→B(OFF)→A → A で手動 ON | ON。`mark` が新しくなるので、以前の OFF では止まらない |
| A→B(OFF)→C(ON)→A | A の以前の ON をそのまま使う。最新の意思が ON だからである |
| **A→B(opt-in 無効、OFF)→ A または C** | **B の OFF が既存の許可を取り消す。A では OFF になり、C でも有効にしない** |
| A→B(opt-in 無効、OFF)で台帳に項目がない | B は何も作らない |
| A→B→C | C でも再有効化。B の処理が残っていれば commit しない |
| B で要求が始まる前に C へ | C で判定。B は何もしない |
| B の処理中に C へ移り、B へ戻る | B は「操作済み」なので再試行しない。OFF なら Owner 操作 |
| 移動通知の重複・遅延・欠落 | 影響なし。通知を使わない |
| 処理中に Owner が OFF | OFF が残る。自動処理は無効 |
| 処理中に instance が終了 | commit しない |
| ON の確立待ちに、帰属を確認できない OFF が届く | 許可は `NONE` のまま新しい `rev` になる。遅れた確立は許可を作らない |
| 期限切れの後に Owner が ON、その後に古い自動処理が成功・失敗 | Owner の結果が残る。古い結果は捨てる |
| 検証中の Owner の ON/OFF があるときに、自動処理が失効(反復を含む) | Owner の操作は拒否されず、その結果になる |
| 移動先が既に ON / 明示 OFF / ON 失敗 | その機能は変えない |
| 移動先で明示 OFF → 別の場所で ON → 戻る | 移動先の明示 OFF を優先し、有効にしない |
| Session が既に B にいるとき、A の instance に ON が届く | A では既存どおり。許可は発行しない |
| Session が既に B にいるとき、A の instance に OFF が届く | A では既存どおり。許可は `NONE` に下げる。B の有効な機能は止めない |
| 同じ Session の要求が並行 | 到着は 1 回だけ成立。後の要求も同じ期限まで待つ |
| 子 Session の起動・同時移動 | 子には許可を発行せず、判定でも `parentID` で除外 |
| fork した Session | 別の Session ID なので許可はない |
| 別 Project へ移動 → 元の Project の Worktree へ | 別 Project では何もしない。戻った先は元の許可の範囲として扱う |
| Workspace へ移動 | 何もしない |
| Server 再起動 / 期限切れ / 上限超過 | 許可なし。新しく ON にはしない |

### 10.4 残る競合

- Daily の `session.get` と commit の間に Session が移ると、移動元になった側に Daily が ON のまま残りうる。これは現在の `/justice-on` にもある性質で、移動先には影響しない。

**明示 OFF の優先(規則 5)の保証範囲(Owner 受容済みの残余リスク)**

保証するのは、帰属を確認できた明示 OFF が台帳に記録され、その項目が残っていて、以前の ON を持つ instance の opt-in が有効な場合である。次の場合は保証しない。

- 24 時間の無操作、128 Session の上限による追い出し、別 clone での ON による作り直しで、OFF の記録が失われた後に、破棄されていない A へ戻った場合。A の以前の ON を OFF にする証拠がないので、そのまま残る。
- Server の再起動では台帳が失われるが、同じプロセスの instance の状態も一緒に消える。
- A の instance で opt-in が無効な場合。A の既存状態は v6.17.0 のまま残る。

どの場合も、証拠がないことを理由に新しく ON にはしない。逆に、項目がないことだけを理由に、正常に動いている機能を止めることもしない。永続化や、取消履歴の無制限の保持は行わない。

## 11. 表示と診断

`/justice-status` には、option を指定した場合だけ 1 行を加える。

```text
followSessionMove=ENABLED (owner opt-in; not the current state of any feature)
followSessionMove=UNAVAILABLE (CONFIG_INVALID)
```

理由は `CONFIG_INVALID`、`CONTEXT_UNAVAILABLE`、`ROOT_UNVERIFIED`、`SHARING_UNAVAILABLE`、`HOOK_FAILED` の 5 つに固定する。

診断トレースが有効なときは、種類 `FOLLOW` を 1 つ加える。診断が無効でも、再有効化は同じように働く。

| 行 | 意味 |
| --- | --- |
| `FOLLOW ARRIVED daily=… s4=… routing=…` | 移動先で判定した。各値は `REACTIVATE`(試みる)、`LOCAL_STATE`(この instance で操作済み)、`OWNER_OFF`、`NOT_PERMITTED` |
| `FOLLOW WAIT_LIMIT` | 期限内に終わらず、未完了の機能を失効させて要求を先に進めた |
| `FOLLOW REFUSED reason=…` | `OTHER_REPOSITORY`、`ROOT_UNVERIFIED`、`SUPERSEDED`(期限以外の理由で、処理が失効した) |

- 成功と失敗は、既存の `DAILY ON`、`S4 ON`、`S4 ON_FAILED`、`ROUTING ON` の行がそのまま示す。§10.1 の規則 5 による OFF だけは、`DAILY` / `S4` / `ROUTING` の新しいコード `OFF_BY_OWNER_ELSEWHERE` で示す。
- STATUS と Session State Context の理由にも、同じ名前の `OFF_BY_OWNER_ELSEWHERE` を加える。opt-in が無効なら現れない。
- `WAIT_LIMIT` と `SUPERSEDED` は、処理を閉じるときに合わせて最大 1 行だけ記録する。
- 許可の成立は既存の ON の行で分かるので、別の行にしない。`ON` の行を許可の証拠とは説明しない。
- 期限切れと、対象外の Session・Project・Workspace は記録しない。Session の帰属を確認できず、#488 の規則では件数にしかならないためである。
- 語彙が変わるので、#488 §6.3 の規則に従い、ジャーナルの共有キーの末尾を `/2` に上げる。保持上限、Scope 分離、機密性の規則は変えない。
- 台帳はジャーナルを読まず、ジャーナルも台帳を読まない。

## 12. 既存契約への影響

| 契約 | 扱い |
| --- | --- |
| 移動先は OFF で始まり、何も引き継がない(SPEC) | 既定では維持。opt-in 時の例外を追記する |
| Epoch・Baseline・Snapshot・opt-in 状態の共有禁止 | 維持。共有するのは Owner の意思と場所の HMAC だけ |
| 診断ジャーナルと表示用の記録を判定に使わない | 維持 |
| Session State Context は状態を変えない | 維持。別の Hook に分ける |
| Owner の ON/OFF の受理条件・応答・順序 | 維持。許可の発行・取消は、その後に別に行う |
| STATUS は状態を変えない | opt-in が有効で、別の場所の新しい明示 OFF があるときだけ、応答の前に OFF を反映する |
| 既定 OFF の instance は台帳に触れない | 作らず、発行せず、再有効化に使わない。明示 OFF による既存項目の取消だけを例外とする |
| RPC、コマンド、Tool、イベント購読 | 追加・変更なし |
| Routing の適用条件とモデルの優先順位 | 維持 |
| Strict Assurance、Native Permission、V1、既存 HOLD | 変更なし |

## 13. 変更規模と追加処理

| ファイル | 変更 | 規模の目安 |
| --- | --- | --- |
| 新規 `src/core/follow-session-move/options.ts` | option の解析 | 20 行 |
| 新規 `src/runtime/follow-ledger.ts` | 台帳、共有、取消専用の経路 | 180 行 |
| 新規 `src/runtime/follow-session-move.ts` | 帰属、適格性、到着、期限、commit 条件、別の場所の OFF の反映、Hook | 260 行 |
| `src/runtime/daily-advisory-commands.ts` | 自動実行の入口、Owner 操作の通知、読取り結果の受渡し、別の場所の OFF、処理トークン、STATUS の 1 行 | 105 行 |
| `src/runtime/s4-rpc.ts`、`s4-plugin.ts` | 自動実行の入口、処理トークンと失効、Owner 操作の通知、別の場所の OFF | 105 行 |
| `src/core/diagnostic-trace/events.ts`、`format.ts`、`src/runtime/diagnostic-journal.ts` | `FOLLOW` と OFF の語彙、表示、キーの版 | 50 行 |
| `src/runtime/daily-advisory-session.ts`、`s4-activation-record.ts`、`src/core/session-state/format.ts` | 理由コード `OFF_BY_OWNER_ELSEWHERE` | 30 行 |
| `src/opencode-v2-plugin.ts` | 配線 | 50 行 |
| `SPEC.md`、`docs/configuration.md`、`usage.md`、`usage.ja.md`、`operations.md` | 契約と使い方 | 80 行 |

製品コードは約 800 行、文書は約 80 行、テストは約 1,250 行の見込み。当初の見積り(文書を含めて 560 行、テスト 800 行)からの増加は、主に明示 OFF の優先、発行時の帰属確認、失効と順序の回帰テストによる。

| 追加処理 | 通常の要求 | 移動 1 回につき |
| --- | --- | --- |
| Hook | opt-in 時に `context` を 1 つ | 同左 |
| RPC・コマンド・購読 | 0 | 0 |
| `session.get` | 0 | 最大 3(到着、Daily の commit 前、S4 の commit 前)。到着前の失敗を再試行した場合は +2 |
| `session.get`(ON/OFF 1 回につき) | — | 追加 0。既存の読取り結果を使う |
| Git snapshot | 0 | 2(既存の Daily ON と同じ) |
| 設定読取り・`agent.list`・`model.list` | 0 | 各 1(既存の S4 ON と同じ)と `verifyProjectRoot` 1 |
| LLM 要求 | 0 | 0 |
| 待ち時間 | Map の参照だけ | 最大 5 秒 |

ほかに、instance の起動時に `verifyProjectRoot` を 1 回行う。

## 14. 受入条件

証拠の種類: U = 単体、I = 統合(2 つの instance を持つ偽 Host)、H = 隔離実 Host、P = 通常利用。偽 Host の結果で H を代替しない。

| AC | 条件 | 証拠 |
| --- | --- | --- |
| AC-01 | 未指定・`false` で、STATUS・Context・Hook 数が v6.17.0 と同じ。共有プロパティを作らない | I、H |
| AC-02 | 3 機能を ON → Worktree へ移動 → 移動先の最初の LLM 要求に READY / ON / ON と S4 Guidance が入る。ターン中の移動と待機中の移動の両方 | I、H |
| AC-03 | 移動先の Daily は `epoch=1` で、Baseline は移動先の HEAD。移動元の観測は現れない | I、H |
| AC-04 | 移動先の S4 は移動先の設定から作られ、設定が不正なら OFF になる | I、H |
| AC-05 | Routing は移動元で明示 ON のときだけ ON になる。`/justice-run` だけでは ON にならない。S4 が OFF ならモデルを補完しない | U、I、H |
| AC-06 | 最後の Owner 操作が OFF の機能、移動先で明示 OFF の機能、一度も ON にしていない機能は ON にならない。A→B(OFF)→A で、以前の ON が STATUS・Guidance・Routing のどれにも現れない(§10.4 の保証範囲内)。1 機能の OFF は他の機能を変えない。帰属を確認できない OFF の後に、確立待ちの許可が復活しない | U、I。A→B(OFF)→A は H でも確認 |
| AC-07 | 別 Session、別 Project、別 clone、Child、Workspace で有効にならず、許可も発行されない。Session がいない場所の instance に届いた ON、取得失敗、不正な形でも発行されない。他の Session・Project の状態を変えない | U、I。別 clone と Child は H でも確認 |
| AC-08 | Guidance・状態表示・Routing の適用が、同じ要求の中で食い違わない。並行要求と期限切れの場合も含む | I、H |
| AC-09 | §10.3 の遷移がすべて表どおり。失効を繰り返しても、検証中と後発の Owner 操作が拒否されず、Owner どうしの順序は v6.17.0 と同じ。`session.moved` が一切届かなくても AC-02 が成立する | U、I。A→B→A と A→B→C は H でも確認 |
| AC-10 | 期限を超えたら要求が進む。その後に S4 Snapshot や Daily Epoch が確立せず、遅い成功・失敗・例外・不正な値は、状態、記録、トレース、台帳を変えない。timer が未実行でも期限後は確定しない。未完了の機能の整理は 1 回だけ。期限前に確立した機能は残る。処理が永久に返らなくても、要求は期限で進み、同じ Worktree にいる以後の要求は待たない。別の Worktree を経由した再訪は §9.3 | U、I |
| AC-11 | opt-in 無効の場所での明示 OFF は既存の許可を取り消し、新しい項目は作らない。移動元の破棄後も続く。同じ Worktree での再生成と Server 再起動では再有効化しない | I、H |
| AC-12 | Worktree を作っただけでは何も変わらない | I、H |
| AC-13 | 診断なしでも同じ結果。台帳・STATUS・トレースに raw ID・パス・設定内容がない。既存の保持上限を維持 | U、I |
| AC-14 | 再有効化の前後で、Provider への要求数が増えない | H |
| AC-15 | 通常の `/justice-run` で、Worktree 作成 → 移動 → 実装まで手動の再 ON なしに続き、待ち時間が支障にならない | P(Owner が判断) |

AC-02、AC-08、AC-11 は、package 形式とローカル形式の両方で確認する。

### 早期 Gate(製品実装の前)

リポジトリ外の確認用 Plugin で、固定 2.5.1・合成リポジトリ・Mock Provider を使い、両形式で行う。

| ID | 条件 |
| --- | --- |
| G-01 | ターン中の移動後、移動先の最初の LLM 要求に、先行 Hook が 1 秒待ってから作った印が入る。後続の Hook からもその結果が見える |
| G-02 | 待機中の Session を移動した後の最初の prompt でも、G-01 と同じ |
| G-03 | その Hook 内の `session.get` が移動先を返す。`projectID` と `project.canonical` は移動元と一致し、別 clone では `canonical` が違う |
| G-04 | その Hook 内で `agent.list`・`model.list`・Git 読取り 2 回が停止せずに終わる。10 回の最大が 5 秒未満 |

G-01〜03 のどれかが不成立なら B' を中止し、C への縮退を Owner に諮る。G-04 だけが超過した場合は、実測値を示して上限の見直しを諮る。

**結果(2026-12-27、固定 2.5.1、外部ネットワークなし)**

| ID | ローカル形式 | package 形式 |
| --- | --- | --- |
| G-01 | PASS | PASS |
| G-02 | PASS | PASS |
| G-03 | PASS | PASS |
| G-04 | PASS | PASS |

fixture の setup は意図的に 1.5 秒遅らせた。移動直後に要求を送っても、最初の Hook は必ず setup の完了後に動いた。G-04 は、10 個の新しい Worktree へ移した直後の最初の要求で測った(単位 ms)。

| 項目 | ローカル 最小 / 中央 / 最大 | package 最小 / 中央 / 最大 |
| --- | --- | --- |
| Hook 全体(1 秒の待機を含む) | 1016.8 / 1020.9 / 1026.0 | 1015.5 / 1022.0 / 1030.6 |
| Hook 全体(待機を除く) | 14.1 / 19.8 / 25.7 | 15.4 / 19.7 / 25.7 |
| `session.get` | 0.1 / 0.4 / 0.7 | 0.2 / 0.4 / 0.6 |
| `verifyProjectRoot`(現行コード) | 2.7 / 6.0 / 11.9 | 3.5 / 5.9 / 11.8 |
| `agent.list` | 0.1 / 0.3 / 0.4 | 0.2 / 0.4 / 0.4 |
| `model.list` | 1.0 / 2.5 / 2.9 | 1.2 / 2.6 / 3.1 |
| Git 1 回目(`rev-parse` と `status`) | 5.8 / 6.0 / 6.7 | 5.7 / 6.0 / 7.0 |
| Git 2 回目 | 4.0 / 4.1 / 4.4 | 4.0 / 4.1 / 4.7 |

- 測ったのは、約 300 ファイルの合成 repository、モデル 2 個、MCP なしの環境である。製品の snapshot(内容の hash)、S4 の設定解析と Policy 検証は含まない。**製品が 5 秒以内に終わる証明ではない。**
- **5 秒を維持する。** 約 200 倍の余裕があるので延ばす根拠はない。短くする判断は、製品の処理を含む最終受入の実測(計画 Task 6)まで行わない。
- 実際の Workspace にある Session は作っていない(NOT_RUN)。Root と Child の形は実測した。

## 15. 未確認事項と残余リスク

- **製品による最初の要求での再有効化は、実 Host では未検証である。** Gate が示したのは、Host の順序と現在地の識別が前提どおりであることだけである。
- 実際の Workspace での Session の形は未確認である。検査は公開型に基づく。
- 5 秒は製品での実測に基づかない。大きな repository で超過すると、間に合わなかった機能は**その場所では OFF のまま**で、Owner の ON が必要になる。遅れて有効にするより、要求内の整合を優先した結果である。
- **F-492-02(`CONFIRMED` / `ACCEPTED_RESIDUAL_RISK`、解消していない)**: 到着後に期限切れになった instance へ、別の Worktree を経由して戻ると、要求が最大 5 秒もう一度待つことがある(§9.3)。合成 fixture で再現した。台帳の到着を止めると後続の移動への継続が壊れるので、コードは変えない。
- 別の場所の OFF の優先は、§10.4 の保証範囲に限られる。台帳の項目が失われると、残っている instance の以前の ON を止められない(Owner 受容済み)。
- 移動先の設定(`.opencode`)が移動元と違えば、option が無効だったり S4 が別の結果になったりする。設定を尊重する仕様とする。
- 60 分の無操作や設定変更による同じ場所での再生成は対象外で、これまでどおり OFF になる(D-4)。
- `verifyProjectRoot` が認めない構成(bare repository の Worktree、submodule など)では働かない。STATUS に `ROOT_UNVERIFIED` と出る。
- Hook の順次実行と、移動先 runner の起動順は、将来の OpenCode で変わりうる。Host の版を上げるときは G-01〜03 を再確認する。変わった場合は、Hook が動かないか適格性で外れて OFF になる。
- Daily の RPC は Session の現在地を検査しないので、Session がいない場所の instance に届いた ON は、そこでは今後もローカルに有効になる。許可は発行しない(§7.3)。
- 有効化が続いても、LLM が Guidance に従うこと、Routing が適用されること、Provider に届くことは保証しない。
- 台帳は、同じプロセスの他 Plugin による改変を防げない(§7.5)。

## 16. Human Owner の判断と是正の記録

| ID | 採択内容(2026-12-27) |
| --- | --- |
| D-1 | 方式 B'。Host の現在地を使い、移動イベントを判定に使わない |
| D-2 | `options.followSessionMove.enabled` が true のときの、適格な Owner の明示 ON を許可とする |
| D-3 | **変更**。機能ごとの最新の明示 OFF を優先し、以前の場所の ON へ戻さない(§10.1 規則 5)。保証範囲は §10.4 に限り、台帳消失後の残余リスクを受容する |
| D-4 | 移動を伴わない instance 再生成は対象外 |
| D-5 | 待機と確定の期限は同じで、5,000 ms。24 時間、128 Session |
| D-6 | 早期 Gate を製品実装の前に行う。G-01〜04 の PASS を採択済み |
| D-7 | Native |

| Finding | 評価 | 是正 |
| --- | --- | --- |
| F-001 明示 OFF の優先 | 妥当。A の instance は状態を保持し、B の OFF を知る手段がない。opt-in 無効の B の OFF は台帳に届かない | §7.4 の取消、§10.1 規則 5、§10.2 の比較 |
| F-002 期限後の遅延有効化 | 妥当。5〜30 秒の間の commit は Guidance の後に起こりうる。並行要求が待たない規則と、Daily が確認前に READY に見える順序も同じ問題を起こす | §9.1、§9.2。30 秒の期限は廃止 |
| F-003 発行時の帰属 | 妥当。Daily は Session の存在しか見ない。使用時の検査で実害は限られるが、いない場所への ON が、以前の OFF を許可に変えうる | §7.3、§7.4。追加の読取りは不要 |

実装前最終レビュー(基準 `f53acb3a6b8505927979bbac85a69038917c9fbb`)。いずれも設計上の危険性で、v6.17.0 で起きている不具合ではない。ID は上の表と別に数える。

| Finding | 評価 | 是正 |
| --- | --- | --- |
| 最終 F-001-A 確立待ちの許可の取消漏れ | 妥当。取消が `ON` だけを対象にしていたので、確立待ちの `NONE` は `rev` が変わらず、遅れた確立で許可が戻りえた | §7.4 |
| 最終 F-001-B 台帳消失後の保証範囲 | 妥当。アンチゴールと D-3 が無条件に読めた | §1、§10.4、AC-06、D-3 |
| 最終 F-002 失効後の状態・記録変更 | 妥当。`failOff()` は状態・記録・トレースを書く。成功の直前だけの確認では、失効後の失敗と例外を防げず、確認で止めた処理自身も `failOff()` を呼ぶ計画だった | §9.4 |
| 最終 F-004 操作番号と失効の混同 | 妥当。操作番号に 0.5 を足す失効を重ねると、発行済みの番号を追い越す。Daily の番号は Session ごとに 1 ずつ進むので、その後に届く Owner 操作まで拒否されうる | §10.1 規則 1 |

PR #492 のレビュー指摘(基準 `4899816ffb1dcdf4d2336e870bb3ba64a7c666c8`)。

| Finding | 評価 | 対応 |
| --- | --- | --- |
| F-492-01 失効した `session.get` 結果が診断帰属を更新する | 妥当。`confirm()` が Run の閉鎖しか見ていなかった(§9.4 に反する) | コードを是正 |
| F-492-02 到着後の期限切れの後、往復再訪で再び待つ | 妥当。「期限いっぱいの待機は instance・Session ごとに最大 1 回」は過剰な保証だった | **Owner が残余リスクとして受容**。§9.3、§15、AC-10 の文言を修正。コードは変えない |

実装者に委ねるもの: 内部ヘルパーの分割、テスト fixture の具体値。
