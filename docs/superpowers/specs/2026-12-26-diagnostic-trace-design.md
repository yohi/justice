# Worktree・Location 移動の事後検証(診断トレース)設計

状態: **Human Owner 採択済み(2026-12-26、限定補足 A〜D と F-001〜003 を反映)。実装方式は Native。実装開始は NOT_AUTHORIZED。**
関連: #488、#467、#483、#440、#413、PR #484、PR #486

| 固定 Identity | 値 |
| --- | --- |
| master = origin/master = HEAD | `c61e0e4153d7732be68cadb0d27e1c8e6f9c31ec` |
| Tree | `9e1e6cc93b7d7be1b8582bd927afd60478fb6498` |
| Version / tag | `6.16.0` / `v6.16.0` |
| 着手時の作業ツリー | clean |
| Host | OpenCode `v2.5.1` / `d98c6c183c72d0f9aa66108721b2a27c04936df2`(公開ソース) |

## 1. 目的

通常利用の後で、Justice の状態が「なぜそうなったか」を Owner が安全な記録からたどれるようにする。Worktree 移動が不具合の原因だとは仮定しない。

**共有するのは証拠であり、状態ではない。** ジャーナル(共有する記録)は表示専用とし、製品の判定からは決して読まない。

アンチゴール(動いても失敗とみなすもの):

- 過去の ON を現在の ON と読ませる。記録がないことを「起きなかった」証拠として示す。
- Context の追加を、Provider 到達や LLM の認識の証拠として示す。
- 診断の失敗で、状態・Epoch・Context・RPC の結果が変わる。

## 2. 現状と不足

| 対象 | 現状 | 不足 |
| --- | --- | --- |
| Daily / S4 / Routing | instance 内に最後の 1 件だけ | 順序と経緯。移動先からは見えない |
| Session 移動 | Daily の有効な Epoch 中だけ数える | S4 だけが ON の場合。移動先からは見えない |
| Session State Context | 記録なし。省略時も黙って戻る | 追加・省略の実績と理由 |
| Instance | 自分の `instanceStartedAt` だけ | 破棄と、他 instance の存在 |
| Worktree 作成 | 記録なし | 観測できた範囲の記録 |

## 3. Instance 間共有の成立性

### 3.1 静的調査で確認した事項(2.5.1 ソース)

| 事項 | 根拠 |
| --- | --- |
| Plugin は Location ごとに 1 回 setup される。Location は 1 つの server プロセス内の cache 項目 | `core/src/location-service-map.ts`、`core/src/plugin/supervisor.ts` |
| Plugin は同じ realm の通常の `import()` で読む。Worker や VM の別 context ではない | `util/src/runtime/import.bun.ts`、`import.node.ts` |
| **ローカルディレクトリ形式の Plugin は、Location ごとに `require.cache` を消して再評価する**。モジュール変数は共有されない | `plugin/src/source.ts`、`source.bun.ts`。出荷バイナリにも同じ処理がある |
| package 形式は、同じ版なら同じ entrypoint を `import()` する。版の更新では別のパスになる | `core/src/plugin/module.ts` |
| 60 分間使われない Location は既定で破棄される。記録も instance と一緒に消える | `core/src/location-activity.ts` |
| 設定や Plugin ファイルの変更では、Plugin を破棄してから再 setup する | `core/src/plugin.ts` |
| `session.moved` は移動元と移動先の両方へ配送される | `core/src/bus.ts` |
| 同じ Location に private instance が並存しうる | `core/src/location-service-map.ts` |

**帰結 1**: 既存の HMAC 鍵のようなモジュール変数は、ローカル形式では共有できない。モジュールスコープの配列を使う素朴な B 案は不成立である。

**帰結 2**: 移動元の記録は、移動元 Location の破棄でも失われる。「必要なら移動元へ戻って見る」という A 案は、最大でも約 60 分しか保証されない。

### 3.2 採用する共有手段

`globalThis` のプロパティ(キーは `Symbol.for("@yohi/justice/diagnostic-journal/1")`)に、凍結したジャーナルを 1 つだけ置く。標準の JavaScript 機能で、Host の非公開 API、ファイル、外部ストレージは使わない。どちらの Plugin 形式でも、Location の再 setup 後でも、同じプロセスなら同じものに届く。

- 診断が ENABLED のときだけ作る。既定 OFF ではプロパティ自体を作らない。
- 書換え不可・削除不可・列挙不可で定義する。取得時は `rev === 1` と必要な関数の有無を検査する。
- 定義や検査に失敗したら、その instance 専用のジャーナルを使い、`sharing=INSTANCE_ONLY` と表示する。

### 3.3 寿命

寿命は server プロセスと同じである。共有 service 方式では TUI を閉じても残り、standalone 方式では TUI と一緒に消える。別プロセス(service と standalone の併用など)とは共有しない。

### 3.4 実 Host 検証が必要な事項

- 固定した 2.5.1 で、package 形式とローカル形式の両方で共有が実際に成立すること。
- `opencode_worktree_create` が `execute.after` にその名前で届くこと。code mode の `execute` 経由で、内側の Tool 名が届くかどうか。
- Location の破棄時に Plugin の dispose が最後まで実行され、終了を記録できること。

未検証のまま「共有は成立する」と保証しない。共有の成立は、ジャーナルの実装直後、統合実装の前に §12.1 の早期確認で確かめる。成立しなければ後続の実装に進まず、Owner の判断を求める。

### 3.5 opt-in と共有記録の寿命

opt-in は instance ごとの設定で、ジャーナルの存在とは別のものである。**診断が OFF の instance は、共有プロパティの有無の確認も含めてジャーナルに一切触れない。** 記録の追加・取得・表示をせず、`trace` 行も出さない。設定が不正な instance と帰属情報が不足する instance も、固定の 1 行を出す以外は同じ扱いにする。

| ケース | 動作 |
| --- | --- |
| 起動時から全 instance が OFF | ジャーナルを作らない。出力は v6.16.0 と同じ |
| ON の後、再生成で OFF | 以後は記録も表示もしない。以前の記録は**直ちには消えず**、プロセス終了か件数上限による破棄までメモリに残る |
| ON と OFF の instance が並存 | ON の instance だけが記録・表示する。OFF 側の出来事は欠落し、ON 側からは不明としか分からない |
| ON → OFF → ON | 残っていれば同じジャーナルを再び使い、以前の記録を過去の時刻のまま表示する。OFF の間は記録がなく、推測もしない。instance token は新しくなる |
| server プロセスの再起動 | 新しいジャーナルになり、以前の記録は失われる。`journalSince` より前は UNKNOWN |

再び ON にしても、機能の状態や Epoch は復元しない。記録を消すコマンドや API は設けない。すぐに消したい場合は server プロセスを終了する。

## 4. 既存設計との整合性

2026-12-14 の設計は方式 2(モジュール共有の台帳)を「誤帰属のリスク、Owner 判断事項」として不採択にした。今回は**表示専用の診断イベントに限り**見直す。

| 項目 | 扱い |
| --- | --- |
| instance 間で共有するのは HMAC 鍵だけ | **変更**: 表示専用の診断イベントを加える |
| 新規 Hook / Collector なし | 維持。既存の Hook と購読に記録の呼出しを足すだけ |
| 状態・Epoch・Baseline・Snapshot・opt-in の共有禁止 | 維持 |
| 永続化の禁止、token による認可・帰属判定の禁止 | 維持 |
| `continuity=` / `record=` / `movement=` / `observation:` の意味と書式 | 維持 |
| 既存の追加行の上限(1 行 320 文字、合計 2,000 文字) | 既存行は維持。**変更**: opt-in のトレースには別の上限(1 行 400 文字、40 イベント)を使う |
| 状態 Context の文面、対象 Session、追加条件(#483) | 維持 |
| Delegation 診断との責務分離 | 維持。Map の注入件数はトレースに混ぜない |

誤帰属のリスクには次で対処する。帰属を確認できた Session だけを記録する(§6.4)。Project と Session の組をキーにする。全行に instance と相対 Location を付ける。現在状態は既存の STATUS 行だけが示す。

## 5. Approaches

| 方式 | 内容 | 判断 |
| --- | --- | --- |
| A | instance 内の記録を増やす | 不採択。移動先から見えず、移動元の破棄で消える |
| **B** | プロセス内で診断イベントだけを共有 | **採択(Owner)** |
| B-1 | 共有手段: モジュール変数 | 不採択。ローカル形式で成立しない(§3.1) |
| **B-2** | 共有手段: `globalThis` + `Symbol.for` | **採択(Owner)**。両形式で成立する見込み |
| C | 既定 OFF の短期ファイル | 今回は対象外 |

表示方式の比較:

| 方式 | 利用者の負担 | 規模 | 判断 |
| --- | --- | --- | --- |
| **`/justice-status` の末尾** | 既存コマンド 1 回。Daily が OFF でも使える | 最小 | **採択(Owner)** |
| `/justice-report` | Git 読取りが必要。観測レポートと役割が混ざる | 中 | 不採択 |
| 専用コマンド | 覚えるコマンドが増える。RPC 契約も変わる | 大 | 不採択。必要性を示せない |

## 6. イベント定義

記録の呼出しは、すべて既存処理が終わった後に置く。

| 種類 | code | 記録する時点と情報源 | 追加属性 |
| --- | --- | --- | --- |
| `DAILY` | `ON` / `ON_FAILED` / `OFF_EXPLICIT` | 既存 RPC handler の完了時 | `epoch`、`baseline=OK` か既存の理由コード |
| `S4` | `ON` / `ON_FAILED` / `OFF_EXPLICIT` | 既存 `activationRecords.set` と同じ箇所 | 失敗時は既存の `S4UnavailableReason` |
| `ROUTING` | `ON` / `ON_FAILED` / `OFF_EXPLICIT` | 既存 `routingRecords.set` と同じ箇所 | 失敗時は `SESSION_CAPACITY` |
| `WORKTREE_CREATE` | `COMPLETED` / `FAILED` / `UNKNOWN` | 既存 `execute.after`。Tool 名が `opencode_worktree_create` と完全一致したときだけ。`status` 以外は読まない | なし |
| `MOVED` | `AWAY` | 既存の `session.moved` 購読 | 移動先の相対 Location(または `OTHER_PROJECT` / `WORKSPACE`)、durable `seq` |
| `CONTEXT` | `ADDED` / `OMITTED` | 既存の状態 Context Hook | §6.2 |

instance の開始・終了は Session のイベントではなく、instance 表(§7)で持つ。

- `ON_REQUESTED` や、後続の要求に置き換わった(superseded)要求は記録しない。後続の要求が記録を残す。
- Daily の Epoch 変更は、`ON` の `epoch` の増加で示す。
- `/justice-run` の開始は Server から見えない。Server に届くのは通常の ON コマンドだけで、`/justice-on` と区別できない。このため `launch=NOT_OBSERVED` と固定表示し、有効化の結果を `DAILY` / `S4` の行で示す。区別には RPC 契約の変更が必要なので採らない。
- shell の `git worktree add` は調べない。`worktree.updated` は削除や再走査でも発行され、Session の情報もないため使わない。

### 6.1 移動の重複防止

両方の Location に届くので、**移動先が自分の Location(同じ directory で Workspace なし)でない instance だけ**が記録する。同じ Session で同じ `seq` の `MOVED` が既にあれば捨てる。移動元への復帰は、そのとき Session がいた側の instance が記録し、移動元から見ると `to=HERE` になる。

`MOVED` を記録するのは、`evt_` で始まる string の `id` と有限な number の `created` を持つイベントだけである(既存の Daily の移動観測と同じ)。欠けるイベントは観測した移動として扱わない。これは記録だけの条件で、帰属確認の失効(§6.4)は変えない。`id` と `created` は保存しない。

別 Project への移動は `to=OTHER_PROJECT`、Workspace への移動は `to=WORKSPACE` とだけ記録し、移動先の記録とはつなげない。directory が同じでも Workspace が付けば `WORKSPACE` とし、`HERE` や `OTHER_n` にはしない。

**移動や所在の推定はしない。** 観測したイベントだけを、ジャーナルに届いた順に表示する。

- 各行の Location は**記録元 instance の場所**であり、Session の所在ではない。移動後に、移動元で始まった処理の結果(`S4 ON_FAILED` など)が遅れて届くことがある。その行は隠さず、復帰の証拠ともしない。
- 移動を示すのは `MOVED` 行だけである。3 機能の状態を出した `CONTEXT ADDED` は、確認した時点にその場所にいたことだけを示し、その後の所在は示さない。
- `MOVED` なしで Location の違う行が並んでも、移動や欠落を示す行は加えない。欠落の可能性は `trace.note` で常に示す。`MOVED` が後から届いた場合も、並べ替えない。

### 6.2 Context

| code | 値 |
| --- | --- |
| `ADDED` | その要求で実際に出した 3 機能の状態と理由、または `LOCATION_MISMATCH` |
| `OMITTED` | `DUPLICATE_MARKER`、`DISPOSED`、`BUILD_FAILED`、`ADD_FAILED`(どれも Root と帰属を確認した後の省略) |

- `ADDED` は `system.push` が例外なく戻ったことだけを示す。文面の生成だけでは記録しない。
- 登録されなかった場合は要求ごとの記録がないので、instance 表の `context=` で `DISABLED` / `CONFIG_INVALID` / `CONTEXT_UNAVAILABLE` / `HOOK_FAILED` を示す。
- Child Session(`parentID` あり)は対象外なので記録しない。
- 同じ instance・同じ内容が続く間は新しい行を作らず、`count` と最終時刻を更新する。要求数に比例して増えない。
- 帰属を確認できない要求は Session の行にせず、§6.4 の件数にだけ加える。
- 既存の追加条件は変えないため、帰属を確認できない Session にも既存処理が Context を追加する場合がある。その追加は `EVENT` の件数にだけ現れる。
- `DISPOSED` は、instance の終了記録より前に省略が確定した場合だけ残る。終了後の追加は受け付けない。

### 6.3 固定語彙

記録できる値は、下表の列挙に完全一致するものだけとする。正規表現は表示行の書式の補助検査にだけ使い、語彙の判定には使わない。

| 項目 | 許可する値の由来 |
| --- | --- |
| Daily の `baseline` | `OK`、`GIT_UNAVAILABLE`、既存の `GIT_UNAVAILABLE_REASONS` |
| Daily の失敗理由 | `INTERNAL_ERROR` |
| S4 の失敗理由 | 既存の `S4UnavailableReason` |
| Routing の失敗理由 | `SESSION_CAPACITY` |
| `CONTEXT ADDED` の Daily の理由 | 既存の `continuity` の OFF 3 分類、上の Git の理由、`BASELINE_UNAVAILABLE`、`DISPOSED`、`NOT_REGISTERED`、`READ_FAILED`、`STATE_INVALID` |
| `CONTEXT ADDED` の S4 / Routing の理由 | 既存の `ActivationRecordCode`(`ON` を除く)、`S4StatusReason`、`HOOK_UNAVAILABLE`、`NOT_REGISTERED`、`READ_FAILED`、`STATE_INVALID` |

- 語彙は `src/core/diagnostic-trace/events.ts` の定数配列で持つ。core は runtime を import しないため、既存の列挙との一致は型検査とテストで保証する。既存側に値が増えれば検査が失敗する。
- 列挙にない**理由**は、元の文字列を捨てて固定値 `UNKNOWN_REASON` に置き換える。種類・code・その他の項目が不正なら記録を拒否し、`recordFailures` を加算する。どちらの場合も元の値を残さない。
- 語彙を変える版では、共有プロパティのキー末尾の版番号も上げる。異なる語彙の版どうしは記録を共有しない。

### 6.4 Session・Project の帰属確認

既存の処理が取得した `session.get` の結果だけを使って確認する。追加の呼出しはしない。使う箇所は、Daily の Session 存在確認、S4 の Session 検証、状態 Context の Root 確認の 3 つ。

| 確認結果 | 条件 | 扱い |
| --- | --- | --- |
| 確認済み | 下の条件をすべて満たす | Session のイベントとして記録する |
| 対象外(Child) | `parentID` があり、他の条件は満たす | 確認を失効させる。件数にも加えない |
| 帰属不明 | それ以外の結果、または取得失敗 | 確認を失効させ、instance の件数にだけ加える |

**確認の条件**(OpenCode 2.5.1 の公開型 `Session.Info` に基づく。Workspace 情報はトップレベルではなく `location.workspaceID` にある):

- `id` と `projectID` が、対象 Session と自 instance の Project に一致する。
- `parentID` がない。
- `location` がオブジェクトで、`location.directory` が空でない絶対パスである。
- `location.workspaceID` がない。公開型にはないトップレベルの `workspaceID` も、もしあれば拒否する。値の型は問わず、`undefined` 以外はすべて「ある」とみなす。

既存 Justice のトップレベルだけの Workspace 判定は流用しない。この条件は診断専用で、既存処理の判定には使わない。

**通知と失効:**

- 上の 3 箇所は、`session.get` の開始時に recorder から受付票を受け取り、終了時に結果か失敗を 1 回だけ返す。例外は従来どおり呼出し元へ渡す。Daily で Session が見つからない場合や、戻り値が `null` の場合も通知する。
- 確認を失効させるもの: 取得失敗、`null`・形式不正、ID・Project の不一致、Child、Workspace あり、別 Project か Workspace への `session.moved`、Session は読めるが移動先が不正な `session.moved`。どの経路で受けても、いつ始まった取得の結果でも、否定的な結果は必ず失効させる。
- **遅延した結果で復活させない**: 受付と失効に、recorder 内の同じ通し番号を振る。肯定的な結果は、その Session の最後の失効より**後に始まった**取得の場合だけ採用し、それ以外は捨てる。
- 失効後はイベントを追加せず、STATUS にも過去のイベントを出さない。記録そのものは消さない。次の既存の取得で確認できれば、再び表示する。
- 確認結果と失効番号は recorder 内(共有しない)に、digest でそれぞれ 32 Session まで保持する。失効番号を上限で捨てるときは、その番号を recorder 全体の下限に引き上げ、それ以前に始まった取得はどの Session でも採用しない。

**適用範囲:**

- `DAILY`、`S4`、`ROUTING`、`WORKTREE_CREATE`、`MOVED`、`CONTEXT` のすべてに同じ門を適用する。既存の Daily RPC は Session の存在しか見ないので、その成功だけでは確認済みとしない。
- Location の不一致は帰属の問題ではない。確認済みなら `ADDED LOCATION_MISMATCH` として記録する。各行の Location は「記録した instance の場所」であり、Session の現在地の証明ではない。
- 件数は `SCOPE_MISMATCH`(条件を満たさない結果)、`SESSION_READ_FAILED`(取得失敗)、`EVENT`(未確認の Session のイベント)の 3 つの整数だけ。Session の digest も持たない。STATUS を実行した instance の行にだけ `instanceUnattributed=` として出し、対象 Session 固有の値ではないことを名前と注記で示す。
- STATUS も同じ門を通す。確認できない Session には記録を見せず、`trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)` と出す。
- Context の追加条件、RPC の受理条件、既存の応答は変えない。Child Session が作成した Worktree は記録されない。

## 7. 相関・保持・破棄

```ts
type Loc = string; // ジャーナル内 HMAC。表示しない
type Entry = Readonly<{ seq: number; at: string; lastAt: string; count: number; instance: string; loc: Loc; event: TraceEvent }>;
```

| 対象 | 上限 | 超過時 |
| --- | --- | --- |
| Session(Project との組) | 32 | 最も長く更新のない Session を破棄し、`evictedSessions` を加算 |
| 1 Session のイベント | 40 | 最古を破棄し、その Session の `dropped` を加算 |
| instance | 64 | 終了済みの最古、なければ最古を破棄。参照元の行は残り、開始・終了は `UNKNOWN` |

- 最大 1,280 イベント。各イベントは固定語彙・整数・16〜64 文字の digest だけなので、目標は 1 MB 未満(1 件 800 byte 以内の見積り)。実測値ではない。
- 時間による失効は設けない。件数の上限とプロセス終了だけで破棄する。opt-in の変更では破棄しない(§3.5)。
- Daily の OFF や Epoch の更新、instance の dispose ではトレースを消さない。
- Session キーは、用途名・Project・Session ID を区切り付きで連結した値の HMAC-SHA256(完全長)。鍵はジャーナルのクロージャ内にあり、外へ出さない。Project が違えば別の記録になる。
- **STATUS が読む instance は、(1) 確認済みの対象 Session の保持中のイベントが参照するものと、(2) STATUS を実行した現在の instance だけとする。** 他の instance は、同じ Project のものでも token、時刻、Location、Context 登録状態、件数、存在のどれも返さない。絞り込みはジャーナルの読取り時に行い、整形側も範囲外の行があれば全体を `trace: UNKNOWN` にする。
- 帰属を確認できない Session の STATUS では (2) だけを返す。
- `projectID` か directory がない、または `workspaceID` がある instance では記録しない(`trace: UNAVAILABLE (CONTEXT_UNAVAILABLE)`)。
- 表示する `instance` は既存の `observation:` 行と同じ乱数 token。過去に見た STATUS 出力と照合できる。
- Location は token ではなく `HERE` / `OTHER_1` / `OTHER_2` と表示する。`HERE` は STATUS を実行した Location。番号はその出力の中だけで有効とする。既存の `location=` は、ローカル形式では instance 間で比較できない(§3.1)。

## 8. 設定と表示

```jsonc
{ "options": { "diagnostics": { "enabled": true } } }
```

strict object、登録時に 1 回だけ読み、**既定 OFF**。他の option とは独立。未指定または `false` なら、すべての出力が v6.16.0 と同一になる(以前の記録が残っている場合も同じ)。不正な値は OFF として扱い、STATUS に `trace: UNAVAILABLE (CONFIG_INVALID)` の 1 行だけを出す。

`/justice-status` の末尾の例(実ログではない。token は例):

```text
trace: past events of this session, not current state. sharing=PROCESS events=6 dropped=0
trace.process: all sessions in this server process, not this session. journalSince=2026-12-26T13:05:10Z evictedSessions=0 recordFailures=0
trace.instance: 1f0c9a77e2b14d05 loc=OTHER_1 started=2026-12-26T13:05:10Z ended=NOT_OBSERVED context=REGISTERED
trace.instance: 8ab2d6430c9e71f8 loc=HERE started=2026-12-26T13:11:45Z ended=NOT_OBSERVED context=REGISTERED instanceUnattributed=SESSION_READ_FAILED:1
trace.1: 2026-12-26T13:08:53Z 1f0c9a77e2b14d05 OTHER_1 DAILY ON epoch=1 baseline=OK
trace.2: 2026-12-26T13:08:54Z 1f0c9a77e2b14d05 OTHER_1 S4 ON
trace.3: 2026-12-26T13:08:55Z 1f0c9a77e2b14d05 OTHER_1 CONTEXT ADDED daily=READY s4=ON routing=OFF:NO_RECORD_IN_THIS_INSTANCE count=9 last=2026-12-26T13:11:40Z
trace.4: 2026-12-26T13:11:43Z 1f0c9a77e2b14d05 OTHER_1 WORKTREE_CREATE COMPLETED
trace.5: 2026-12-26T13:11:44Z 1f0c9a77e2b14d05 OTHER_1 MOVED AWAY to=HERE
trace.6: 2026-12-26T13:11:47Z 8ab2d6430c9e71f8 HERE CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE s4=OFF:NO_RECORD_IN_THIS_INSTANCE routing=OFF:NO_RECORD_IN_THIS_INSTANCE count=37 last=2026-12-26T13:19:01Z
trace.coverage: launch=NOT_OBSERVED worktreeCreate=NATIVE_TOOL_ONLY moves=ACTIVE provider=NOT_OBSERVED llm=NOT_OBSERVED nativeExecution=NOT_OBSERVED
trace.note=Missing events are not proof that nothing happened. Events before journalSince, in another process, in an instance with diagnostics off, not attributed to a session, or dropped are unknown.
trace.location=Each location is where the record was made, not where the session is now. Only MOVED lines show an observed move. Lines are in arrival order. instanceUnattributed is not specific to this session.
```

欠落の表示:

| 状況 | 表示 |
| --- | --- |
| この Session の記録がない | `trace.events: NOT_OBSERVED (no retained record)` |
| 帰属を確認できない Session で STATUS を実行 | `trace.events: UNAVAILABLE (SESSION_NOT_ATTRIBUTED)`。先頭行は `events=UNAVAILABLE dropped=UNAVAILABLE`、instance 行は現在の instance だけ |
| 帰属不明の要求・イベント | 現在の instance の行の `instanceUnattributed=理由:件数`。この Session のものとは示さない |
| 上限で古い行を破棄 | `dropped=n` |
| 他の Session を破棄 | `trace.process` の `evictedSessions=n`(プロセス全体)。この Session の記録が過去に消えた可能性もある |
| 記録の失敗 | `trace.process` の `recordFailures=n`(プロセス全体) |
| `MOVED` がないまま Location の違う行が並ぶ | 行をそのまま表示する。移動や欠落を推定する行は加えない |
| 再起動後 | 新しい `journalSince`。以前については UNKNOWN |
| トレースの整形に失敗 | `trace: UNKNOWN` の 1 行。既存の STATUS は残る |

`ended=NOT_OBSERVED` は稼働中という意味ではない。`moves=` は、STATUS を実行した instance の購読状態だけを示す。

## 9. 安全性境界

- 保存しない: raw Session / Project ID、絶対パス、Credential、設定内容、Prompt、会話、ソース、reasoning、Tool の入出力、例外の message。
- Session ID、Project ID、directory は HMAC の計算中だけ引数として扱い、保持しない。
- 保存前に固定語彙との完全一致を検査し(§6.3)、表示前にも各行を許可パターン(最大 400 文字)と照合する。合わなければ `trace: UNKNOWN` とする。
- 記録・取得・整形は例外を外へ出さず、ジャーナルを待つ処理もない。追加の `session.get`、Git、Tool、LLM の呼出しもない。
- STATUS の RPC 検査(directory の一致、Session の存在)は変えない。トレースは、帰属を確認したその Session と自分の Project だけを読み(§6.4)、instance は §7 の範囲だけを読む。
- 同じプロセスの他 Plugin は `globalThis` を参照できる。ただし他 Plugin は元から同じプロセス権限を持ち、ジャーナルには秘密も raw ID もない。改変への耐性は保証せず、認可や完了判定には使わない。
- Native First、Advisory Only、独立 opt-in、Permission、Strict Assurance、V1、Routing の条件と優先順、Delegation、`/justice-run` は変えない。

## 10. C 案との関係

責務は、記録する側(`record` を呼ぶ既存の各所)、保持(journal)、表示(format)の 3 つに分ける。将来ファイル保存が必要になれば、保持の部分だけを検討できる。保存先の抽象化、プラグイン可能な sink、シリアライズは今は作らない。

## 11. 変更対象と規模

| ファイル | 変更 |
| --- | --- |
| 新規 `src/core/diagnostic-trace/events.ts` | 語彙、型、検査、option の解析 |
| 新規 `src/core/diagnostic-trace/format.ts` | 表示と許可パターン |
| 新規 `src/runtime/diagnostic-journal.ts` | 有界の保持、`globalThis` での共有、recorder |
| `src/runtime/session-state-plugin.ts` | 追加・省略と、既存の Session 取得の結果・失敗の通知。追加条件と文面は不変 |
| `src/runtime/daily-advisory-commands.ts` | ON/OFF、移動、Worktree の通知と STATUS への追記 |
| `src/runtime/s4-rpc.ts`、`src/runtime/s4-plugin.ts` | S4 / Routing と、既存の Session 取得の結果・失敗の通知 |
| `src/opencode-v2-plugin.ts` | option の解析と配線、Daily の Session 取得の結果・失敗の通知、終了の記録 |
| `SPEC.md`、`docs/configuration.md`、`docs/usage.md`、`docs/usage.ja.md`、`docs/operations.md` | 契約と案内 |

見積り: 製品コード 500〜680 行、テスト 850〜1,050 行、文書 80〜120 行。新規依存、Tool、RPC、コマンド、Hook、イベント購読はなし。

## 12. 実 Host 受入条件

### 12.1 共有の早期確認(統合実装の前)

ジャーナルだけを組み込んだ確認用 fixture plugin を、リポジトリ外の一時ディレクトリに置く。製品への配線はせず、fixture もコミットしない。package 形式とローカル形式の両方で行い、別途承認が必要。

| ID | 条件 |
| --- | --- |
| G-01 | 同じ server プロセスで、Location A の記録を Location B の instance から読める(`sharing=PROCESS`) |
| G-02 | instance の再生成後も以前の記録が残り、instance token が変わる |
| G-03 | 別 Session と別 Project からは、イベントも、無関係な instance の token やメタデータも読めない |
| G-04 | 同じ Host で動く現行 Justice(6.16.0)の Daily は、A で ON にしても B では `NO_EPOCH_IN_THIS_INSTANCE` のまま。fixture の instance 内変数も B に現れない |

両形式で G-01〜04 がすべて PASS した場合だけ、統合実装へ進む。`FAIL` か `NOT_RUN` が 1 つでもあれば止めて、証拠と選択肢を Owner に報告する。ファイル、非公開 API、外部ストレージへは切り替えない。

### 12.2 最終受入

固定した OpenCode 2.5.1、隔離した HOME/XDG、合成リポジトリ、Mock Provider で行う。別途承認が必要。PR #486 の AC-01〜10 は再実行しない。

| ID | 条件 |
| --- | --- |
| AC-01 | option なしの STATUS に `trace` 行がなく、`globalThis` にジャーナルがない。既存の行に差がない。ON の後に OFF で再生成した instance も `trace` 行を出さず、記録を増やさない |
| AC-02 | Worktree の作成だけでは 3 機能の状態、Epoch、Location が変わらない。Native Tool なら `WORKTREE_CREATE` が出る |
| AC-03 | 移動先の STATUS に移動前の ON、`MOVED`、移動後の `CONTEXT` が順に出る。**package 形式とローカル形式の両方**で確認する |
| AC-04 | AC-03 の時点で移動先の Daily / S4 / Routing は OFF のまま。Epoch も Snapshot も現れない |
| AC-05 | 移動元へ戻ると `to=HERE` の行が出て、同じ instance と再生成後の instance を区別できる。`MOVED` が観測されない限り、移動や復帰を示す行は出ない |
| AC-06 | 同時に動かした 2 Session と 2 Project の記録が混ざらない。帰属を確認できない要求は件数にだけ現れる。同じ Project 内を含め、無関係な instance の行が出ない |
| AC-07 | Mock Provider が受けた状態ブロックの有無と、`ADDED` / `OMITTED`(または `context=DISABLED`)が代表ケースで一致する |
| AC-08 | 上限を超えると `dropped` が増え、残った行の順序は正しい |
| AC-09 | server の再起動後は新しい `journalSince` と `NOT_OBSERVED` になり、「以前は OFF だった」とは表示しない |
| AC-10 | STATUS 全文とジャーナルに、合成した目印(Session ID、パス、Prompt、Credential)がない |
| AC-11 | STATUS の前後で Mock Provider への要求数が変わらない |

## 13. 未確認事項と残余リスク

- §3.4 の 3 項目。code mode や shell での Worktree 作成は `NOT_OBSERVED` のままになりうる。
- 移動元に Justice が読み込まれていないか診断が OFF なら `MOVED` は残らない。Location の違う行から移動を推定することもしない。
- 帰属確認は最後に取得した時点の事実である。移動の通知が届くまでの短い間は、以前の確認が残る。
- 並行する取得と失効が重なると、本来は有効な確認を捨てることがある。次の既存の取得で回復する。
- Workspace の扱いは固定ソースの公開型に基づく。実 Host での Workspace 移動は受入対象に含めない。
- 既存の Session State Context と S4 は、トップレベルの `workspaceID` だけを見ており、Workspace の Session を区別できない可能性がある。本機能とは別の問題で、今回は変更しない。
- `ADDED` の後で他の Plugin が内容を取り除いても、Justice からは分からない。
- 診断が OFF の instance や帰属不明の要求は、Session の経緯としては欠落する。安全側の仕様である。
- OFF にしても、以前の記録はプロセス終了か上限到達までメモリに残る(§3.5)。
- 記録が多い Session では STATUS の表示が複数ページになる。
- 実利用での初回の誤認(#483)の原因は、この機能だけでは確定しない。
- #488 の過去の事例は復元できない。有効化した後の事象だけが対象になる。
- 実環境で使うには、別リポジトリでの option の有効化が必要。今回は対象外。

## 14. Owner の採択事項(2026-12-26)

1. server プロセス内に限定した診断イベントの共有(B 案)と、`globalThis` + `Symbol.for` による有界ジャーナル。
2. `/justice-run` の開始は `NOT_OBSERVED` とし、有効化の結果だけを記録する。
3. 表示は、opt-in 時の `/justice-status` 末尾だけとする。
4. 独立した `options.diagnostics.enabled`、既定 OFF、ファイル永続化なし、新規の Tool・RPC・コマンド・Hook・購読なし。
5. 限定補足: 固定語彙(§6.3)、帰属確認(§6.4)、opt-in と寿命(§3.5)、共有の早期確認(§12.1)。
6. 限定是正: Workspace の形状と確認の失効(F-001、§6.4)、表示する instance の限定(F-002、§7)、所在推定の廃止(F-003、§6.1)。
7. 実装方式は Native。Task ごとの Subagent 委譲と独立レビューは必須としない。

実装開始、早期確認、最終受入、Commit 以降の操作は、それぞれ別途承認が必要。

実装者に委ねるもの: 内部ヘルパーの分割、テスト fixture の具体値。
