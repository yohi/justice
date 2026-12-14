# Daily Advisory 継続性診断 / Delegation 最小診断 設計

状態: **Human Owner 採択（2026-12-14、方式1: Plugin instance 内で完結）。独立レビュー F-001〜F-006 と Owner 最終判断を反映済み。実装は別承認（NOT_AUTHORIZED）。**
基準: Justice `v6.8.0` / master `85b2335a`、OpenCode 2.5.1
関連: Issue #467、#462、#463、#456 / #459、#413 / #438、#357、Delegation Map 設計（2026-12-14）

## 1. 目的

OpenCode V2 の通常開発で、Daily Advisory の観測継続性と Delegation の利用状態を、内部 DB・設定・生の Prompt を調べずに、既存の `/justice-on`・`/justice-status`・`/justice-report` の出力から安全に判断できるようにする。

主目的は Daily Advisory の継続性診断（§4）。Delegation 診断（§5）は独立した補助目的であり、その制約や延期によって主目的を HOLD しない。

## 2. 現状と診断ギャップ

- `createAdvisorySessions()` は Plugin instance ごとのメモリ内 `states: Map<sessionId, SessionState>` と `epochCounters: Map<sessionId, number>` を持つ。`turnOff()` は state を削除し、`epochCounters` は残る。
- `/justice-status` は `states.has(sessionId)` が偽のとき一律 `OFF (reason=NOT_ENABLED_OR_NO_EPOCH)` を返す。次の 4 状態を区別できない: 明示 OFF／当該 instance で未 ON／instance 再生成／別 Location の instance への問合せ。
- RPC は `request.directory !== deps.directory` を拒否する。Location ごとに別 instance が応答する構造で、Worktree 移動後は「その Session の state を持たない instance」が応答しうる（Nexus #391 と整合するが、原因としては未確定）。
- ON 応答・STATUS・Report のいずれにも、instance／Location／Session／Epoch を相関させる識別情報がない。
- Delegation Map Plugin は `state()`（設定と登録を 1 つの値に混在）と `skillRegistered()` しか公開しない。Map 注入の回数や抑止理由は記録していない。Subagent／Child の観測は、Daily ON 中の Review 観測（Review 用）に限られる。

## 3. ゴール / 非ゴール / アンチゴール

**ゴール**

- G1: ON 応答・STATUS・Report の 3 出力で、同じ意味・同じ書式の相関識別子（instance／location／session／epoch）を示す。
- G2: STATUS で §4.3 の 5 分類を区別する。
- G3: 履歴がない／失われた場合は過去の状態を `UNKNOWN` とし、この Location での明示 ON（新 Epoch の開始であり、過去の観測の復元ではない）を案内する。
- G4: Delegation の設定／登録／Policy Skill 登録結果／検証済み Root Session での Map 追加と抑止を区別し、観測できない項目は `NOT_OBSERVED`／`NOT_VERIFIABLE` と明示する。

**非ゴール**

- instance 間の観測状態の共有、永続化、Epoch の自動継承、別 Location の state 参照（§4.1 の一時 HMAC 鍵の共有だけが例外）。
- Session 検証前の Delegation 抑止の集計、instance 単位の補助集計。
- Policy Skill の実読込み、Provider 到達、Native Subagent 呼出し・Child 生成／完了／結果受領の新規観測（今回は「観測しない」ことを固定値で表示するだけ）。新規 Hook／Collector は導入しない。
- Report の GAP／Scope／帰属判定、`schemaVersion`（v3 維持）、Review Tool 契約、#462/#463 の範囲。

**アンチゴール（技術的に動いても失敗とみなすもの）**

- 記録がないことを「一度も ON していない」「OFF していない」証明として表示する。
- Location 変更や instance 再生成を、直接的な証拠なしに原因として断定する。
- 診断の追加・失敗によって、既存 state の寿命（OFF での削除、再 ON での新 Epoch）、RPC outcome、帰属・Report 判定、Map 注入が変わる。
- 識別子から絶対パスや raw Session ID が復元・露出する。表示 token を認可・帰属・内部キーに使う。
- 診断の更新に失敗した後で、古い記録を最新状態として表示する。

## 4. Daily Advisory 継続性診断

### 4.1 識別子と鍵（Owner 確定）

新設モジュール `src/runtime/observation-identity.ts` が、鍵・token・digest をすべて扱う。

| 値 | 生成 | 用途と範囲 |
| --- | --- | --- |
| 一時 HMAC 鍵 | 最初の利用時に `randomBytes(32)` で 1 回だけ生成し、モジュールのスコープに保持する | 同じモジュール instance を共有する Plugin instance 間で、token を比較可能にする。これが instance 間で共有する唯一のもの。別プロセス、再起動後、別のモジュール instance では比較可能性を保証しない |
| `instance` | `registerAdvisoryService()` で `randomBytes(8)` → 16 hex | Plugin instance の識別。Epoch は instance と Session の組の中でのみ一意 |
| `instanceStartedAt` | 同時点の時刻（ISO 8601 UTC 秒精度） | この instance の開始時刻。再生成の「証拠」ではない |
| `location` | `HMAC(key, "justice-location-v1\0" + directory)` の先頭 16 hex | 表示専用 |
| `session` | `HMAC(key, "justice-session-v1\0" + sessionId)` の先頭 16 hex | 表示専用。raw Session ID の代替 |
| 内部キー | `HMAC(key, "justice-diag-key-v1\0" + sessionId)` の完全長 64 hex | **新設した**診断 Map（Daily の遷移記録、Delegation 集計）のキー専用。表示 token とは domain を分ける |
| `epoch` | 既存 `epochCounters` の値 | 変更しない |

- 表示 token は認可・帰属判定・内部 Map のキーには使わない。既存の `states`／`epochCounters` のキー（raw sessionId）は変更しない。
- 入力長の上限は sessionId 512 文字、directory 4096 文字。超過した場合と、鍵・乱数・HMAC の生成に失敗した場合は、token を `UNKNOWN`、内部キーを `null`（記録しない）とする。raw 値へのフォールバックはしない。
- 共通書式（ON 応答・STATUS・Report で完全一致させる）:

```text
observation: instance=<16hex|UNKNOWN> location=<16hex|UNKNOWN> session=<16hex|UNKNOWN> epoch=<n|NONE>
```

### 4.2 状態遷移記録（有界）

`createAdvisorySessions()` に、`states` とは独立した `transitions: Map<internalKey, TransitionRecord>` を追加する。

```ts
type TransitionRecord = Readonly<{ kind: "ON" | "OFF_EXPLICIT"; epoch: number | null; at: string /* ISO | "UNKNOWN" */ }>;
```

- 既存の処理を先に行い、記録は後に回す。`turnOn` は state を set した後、`turnOff` は `states.delete` の後に、独立した try で記録する。診断の失敗で state を rollback しない。
- `turnOff` の記録の epoch は、削除前に読んだ `states.get(id)?.epoch ?? epochCounters.get(id) ?? null`。ON していない Session の OFF は `epoch: null`。
- 記録の更新は「既存エントリの delete → set」の順で行い、挿入順を最新にする。内部キーを計算できない、または更新が例外になった場合は、`transitions.clear()` を実行して `recordFailures` を加算する。こうすれば古い記録が最新として残ることはない。時刻の取得だけが失敗した場合は `at: "UNKNOWN"` で記録する。
- 上限は 256 Session（`TRANSITION_CAP`）。テスト用の注入値は 1〜256 にクランプする。超過したら挿入順で最古を削除し、`evictions` を加算する。`evictions` は instance 全体の件数であり、個別 Session の記録を破棄した証明にはならない。
- `states`／`epochCounters`／baseline／Report の判定は変えない。`transitions` は表示専用。

`AdvisorySessions.continuity(sessionId): ContinuitySnapshot`（never throws、凍結済み）:

```ts
type ContinuitySnapshot = Readonly<{
  active: Readonly<{ epoch: number; baselineReady: boolean }> | null; // states 由来
  lastEpoch: number | null;          // epochCounters 由来（この instance で最後に「発行」した epoch。baseline 確定とは別）
  last: TransitionRecord | null;     // 有効な遷移記録（キー計算不能・不整合なら null）
  evictions: number;                 // instance 全体
  recordFailures: number;            // instance 全体
}>;
```

`continuity()` 自体が失敗した場合、呼び出し側は `continuity=UNKNOWN` を表示する（§4.3）。

### 4.3 STATUS 出力

既存行（`Daily Advisory: <state> (reason=<reason>)` から `strictAssurance=…` まで）は**互換のため一切変更しない**。既存の最終行の後に、次の Daily ブロックを追加する。

```text
observation: instance=… location=… session=… epoch=<n|NONE>
continuity=<CODE> instanceStartedAt=<iso|UNKNOWN> [onAt=<iso|UNKNOWN>] [offAt=<iso|UNKNOWN>] lastEpoch=<n|NONE> [priorState=UNKNOWN] transitionEvictions=<n> recordFailures=<n>
[note=<固定文>]
[next=<固定文>]
```

| 条件（判定順） | CODE | 追加フィールド |
| --- | --- | --- |
| `active` あり、baseline READY | `ACTIVE` | `onAt=`（`last` が `ON` で `epoch` が一致する場合はその時刻、それ以外は `UNKNOWN`） |
| `active` あり、baseline UNAVAILABLE | `ACTIVE_BASELINE_UNAVAILABLE` | 同上。理由は既存の `reason=` で示す |
| `active` なし、`last.kind = OFF_EXPLICIT` かつ `last.epoch === lastEpoch`（両方 null の場合を含む） | `OFF_EXPLICIT_IN_THIS_INSTANCE` | `offAt=` |
| `active` なし、`lastEpoch` あり、有効な記録なし | `OFF_HISTORY_UNAVAILABLE` | `priorState=UNKNOWN` |
| `active` なし、`lastEpoch` なし、有効な記録なし | `NO_EPOCH_IN_THIS_INSTANCE` | `priorState=UNKNOWN` |
| `continuity()` または整形が失敗 | `UNKNOWN` | 他のフィールドは省略 |

固定文（下の 2 分類で別の文を使う）:

- `OFF_HISTORY_UNAVAILABLE`:
  - `note=This instance issued epoch <lastEpoch> for this session, but its transition record is unavailable (evicted or not recorded). Whether it was turned off explicitly is UNKNOWN.`
  - `next=Run /justice-on in this session at this location to start a new epoch. It does not restore earlier observations.`
- `NO_EPOCH_IN_THIS_INSTANCE`:
  - `note=No epoch was issued for this session in this instance. Earlier ON or OFF in another instance or location, or a lost OFF record, cannot be seen here; this is not evidence that ON never happened, nor of a restart or location change.`
  - `next=`（上と同じ文）

`lastEpoch` は Epoch を発行した事実を示すだけで、baseline の確定は示さない。baseline の状態は既存の `reason=` で示す。

### 4.4 ON 応答

既存の 3 行の後に、`observation:` 行を追加する（`epoch` は ON で開始した値）。`ADVISORY_SUPERSEDED_TEXT`／`undefined` を返す分岐は変えない。

### 4.5 Report

`formatAdvisoryReport(report, observationLine?)` の任意の第 2 引数として渡し、2 行目（`state=…`）の直後に挿入する。`buildAdvisoryReport()`、`schemaVersion`（v3）、epoch の再検証（`initialSnapshot` と `latestSnapshot` の比較）、GAP／Scope の判定は変えない。行の epoch には、再検証を通過した `currentSnapshot?.epoch ?? null` を使う。

### 4.6 Location 不一致

RPC の Location 拒否（`REJECTED`）の文言と判定は変えない。Worktree を移動した後の STATUS では、新しい Location の instance が `NO_EPOCH_IN_THIS_INSTANCE` と異なる `location=` を返す。Owner は移動前の ON 応答や Report の `location=` と見比べて、差を**自分で**確認できる（ただし比較可能なのは §4.1 の鍵を共有する範囲だけ）。製品はこの差を原因として断定しない。

## 5. Delegation 最小診断

### 5.1 表示場所と取得経路

- `/justice-status` の末尾（Daily ブロックの後）に、Delegation ブロックを常に表示する。新しいコマンドは作らない。Daily の state・Epoch・判定には影響させない。
- `DelegationMapPlugin.diagnostics(sessionId): DelegationDiagnostics`（never throws、凍結済み）を追加する。既存の `state()`・`skillRegistered()`・`skillAdded` の動作は変えない。
- `opencode-v2-plugin.ts` では Advisory の登録が Delegation より先なので、遅延 getter `delegationDiagnostics?: (sessionId) => DelegationDiagnostics | undefined` を渡す。getter が未設定・例外・undefined の場合は `delegation: UNKNOWN` の 1 行だけを表示する。

### 5.2 設定・登録

| フィールド | 値 | 由来 |
| --- | --- | --- |
| `config` | `ENABLED` / `DISABLED` / `CONFIG_INVALID` / `UNKNOWN` | `parseDelegationOptions` の結果（parse 中の例外は `UNKNOWN`） |
| `registration` | `REGISTERED` / `NOT_ATTEMPTED` / `UNSUPPORTED_PATH` / `CONTEXT_UNAVAILABLE` / `ERROR` | 既存の分岐（`config` が ENABLED でなければ `NOT_ATTEMPTED`） |

### 5.3 Policy Skill 登録結果（F-004）

結果を 2 つのフィールドに分ける。

| フィールド | 値 |
| --- | --- |
| `skillAdd` | `NOT_ATTEMPTED`（登録処理に到達していない）/ `UNSUPPORTED`（`skill.transform` が関数でない）/ `SOURCE_UNAVAILABLE`（`load()` が undefined または例外）/ `CALLBACK_NOT_OBSERVED`（transform を呼んだが callback が未実行）/ `ADDED`（`draft.add` の成功を直接観測した）/ `ADD_FAILED`（`draft.add` が例外） |
| `skillTransform` | `NOT_CALLED` / `COMPLETED` / `FAILED`（外側の transform の Promise が reject または例外） |

- `transform` を呼ぶ直前に `skillAdd=CALLBACK_NOT_OBSERVED` にする。callback 内の `draft.add` → `onAdded()` が成功したら、別の try で `ADDED` にする。外側が後から失敗しても `ADDED` は残す（`skillTransform=FAILED` を併記）。
- `ADDED` は登録の成功だけを示し、Skill を実際に読み込んだ証明にはならない。読込みは常に `policySkillLoad=NOT_OBSERVED` と表示する。

### 5.4 Map 追加・抑止の Session 別集計（F-003）

`isVerifiedRoot()` が true を返した後の観測だけを集計する。検証前の分岐（`DISPOSED`、`system` が配列でない、`subagent` ツールがない、marker あり、Root 検証失敗・例外）は集計しない。Child／別 Project／別 Location／Workspace の Session は `isVerifiedRoot` が false を返すため、集計には入らない。診断のための `session.get`／`agent.list` の追加呼出しはしない。

検証後の `handle()` の分岐と固定 enum の対応（判定順は既存のまま）:

| 既存の分岐 | 集計 |
| --- | --- |
| `!loaded.ok` | `CONFIG_UNAVAILABLE` |
| `!effective.ok` | `MODEL_CONFIG_INVALID` |
| `agents === undefined` | `AGENT_LIST_UNAVAILABLE` |
| `!built.ok` | `MAP_BUILD_FAILED` |
| render 後の `disposed` | `DISPOSED_BEFORE_ADD` |
| render 後の `hasDelegationMarker(system)` | `MARKER_RACE` |
| `system.push` が例外なく戻った | `injected` |
| 検証後の製品処理の例外（`agent.list` の reject 等） | `ERROR`（集計の後、例外は従来どおり外側の catch へ再送出する） |

- 既存の `if (disposed || hasDelegationMarker(system)) return;` は、判定結果を変えずに 2 つの enum へ振り分けるだけにする（`disposed` を先に評価する）。
- 集計の更新は独立した try で行う。集計に失敗しても注入は妨げず、注入の失敗としても扱わない。失敗した場合は集計 Map を `clear()` し、`aggregation=NOT_VERIFIABLE` に移行する（instance の残りの期間はこの状態を維持する）。
- キーは §4.1 の内部キー（完全長 HMAC）。キーを計算できない Session は集計しない（表示は `map=NOT_OBSERVED_IN_THIS_INSTANCE`）。
- 上限: `maxSessions` を正規化する（正の整数以外は既定 64、hard cap 1024）。超過したら挿入順で最古を削除し、`evictedSessions` を加算する。Eviction 後に再観測した Session は新しいエントリとして 0 から数え直し、`since=` を更新する。各カウンタは `Number.MAX_SAFE_INTEGER` で飽和させる。
- 表示する件数は「保持中のエントリが観測を開始した時点（`since=`）以降」の値であり、instance 開始時からの累計ではない。エントリがない（`map=NOT_OBSERVED_IN_THIS_INSTANCE`）と、観測済みで 0 件（`injected=0`）は区別して表示する。

### 5.5 Delegation ブロックの書式

```text
delegation: config=<..> registration=<..>
delegation.policySkill: add=<..> transform=<..> load=NOT_OBSERVED
delegation.map: <aggregation=NOT_VERIFIABLE | map=NOT_OBSERVED_IN_THIS_INSTANCE | since=<iso|UNKNOWN> injected=<n> suppressed=<KEY:n,...|NONE>> evictedSessions=<n>
delegation.note=Counts cover only verified root requests while this session's record is retained; not cumulative since instance start; a context addition is not provider delivery.
delegation.provider=NOT_VERIFIABLE subagent=NOT_OBSERVED
```

`suppressed` は件数が 1 以上のものだけを §5.4 の表の順に並べ、すべて 0 件なら `NONE` とする。`evictedSessions` は instance 全体の件数である。

## 6. 安全性とFail-Open（F-002）

### 6.1 出力の許可リスト

追加する行は、次の正規表現のいずれかに完全一致しなければならない（テストで検証する）。

- `observation:` 行: `^observation: instance=([0-9a-f]{16}|UNKNOWN) location=([0-9a-f]{16}|UNKNOWN) session=([0-9a-f]{16}|UNKNOWN) epoch=(\d+|NONE)$`
- `continuity=` 行: `^continuity=(ACTIVE|ACTIVE_BASELINE_UNAVAILABLE|OFF_EXPLICIT_IN_THIS_INSTANCE|OFF_HISTORY_UNAVAILABLE|NO_EPOCH_IN_THIS_INSTANCE|UNKNOWN)( [a-zA-Z]+=(\d+|NONE|UNKNOWN|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ))*$`
- `note=`／`next=`／`delegation.note=` 行: §4.3 と §5.5 の固定文に完全一致すること（`<lastEpoch>` だけは整数）
- `delegation` 系の行: §5.2〜§5.5 の固定キーと enum、整数、ISO 時刻だけで構成すること

上限: Daily ブロックは最大 4 行、Delegation ブロックは最大 5 行、1 行は最大 320 文字、追加分の合計は 2,000 文字以下。

### 6.2 no-throw 境界と処理順序

| 箇所 | 順序と境界 |
| --- | --- |
| モジュールの鍵 | 遅延生成し、失敗したら `null` を保持して token は `UNKNOWN` にする。モジュール読込み時には例外を出さない |
| `registerAdvisoryService` | identity の生成は独立した try で行い、失敗時は `UNKNOWN` の identity にする。RPC と Hook の登録は従来どおり続ける |
| `turnOn`／`turnOff` | 既存の state 操作 → 独立した try で遷移記録（rollback しない） |
| ON 応答 | 既存の 3 行を確定 → 独立した try で `observation:` 行（失敗時は全フィールド `UNKNOWN`）。RPC outcome は変えない |
| STATUS | 既存の行を確定 → Daily ブロックの try（失敗時は `observation:` を全フィールド `UNKNOWN`、`continuity=UNKNOWN`） → Delegation の getter と整形の try（失敗時は `delegation: UNKNOWN`） |
| Report | 既存の epoch 再検証と `buildAdvisoryReport` → `observation:` 行の try → `formatAdvisoryReport` |
| Delegation 集計 | `system.push` の後、独立した try（§5.4） |
| Policy Skill の診断 | `draft.add`／`onAdded` の後、独立した try（§5.3） |

例外の message、stack、raw event、raw ID は診断出力に含めない。既存製品処理の Fail-Closed 契約（Location／Session の拒否、Verified Root 検証、epoch の再検証）は緩めない。

### 6.3 例外注入の seam

- `observation-identity.ts`: `createObservationIdentity(deps?: { randomBytes?: (n:number)=>Buffer; hmacKey?: Buffer | null; now?: () => number })`。テストは個別の instance を作り、本番はモジュールの既定 instance（共有鍵）を使う。
- `createAdvisorySessions({ directory?, identity?, transitionCap? })`、`AdvisoryCommandDeps` の `identity?`、`DelegationPluginOptions` の `identity?`。これらを使って乱数・鍵・時刻・HMAC の例外を注入する。遷移記録と集計の更新失敗は、`identity.internalKey` が throw する fake（キー計算の失敗）と、`nowIso` が throw する fake（記録の途中での失敗）で注入する。getter と formatter の失敗は、throw する getter と、不正な値（凍結されていない／未知の enum）を返す fake diagnostics で注入する。グローバルな prototype の spy は使わない。

## 7. 検証

- 単体・結合（`bun run test` = `vitest run`、`vitest.config.ts` の `tests/**/*.test.ts`、devcontainer 内）: 5 分類、OFF without ON、記録の欠落と clear、上限、ON/STATUS/Report の行の一致、別 Session・別 directory、既存の行の完全一致、許可リストの regex、行数・文字数の上限、機密風の入力が出力に流入しないこと、§6.3 の各例外注入、Delegation の検証後のみの集計、Skill の 2 フィールド、注入動作の不変（既存テストが全件 PASS）、Daily／S4／Delegation の独立性。
- `bun run typecheck` / `bun run lint` / `bun run build`。
- 隔離 Host（OpenCode 2.5.1）: 実装計画 Task 6 の自己完結手順に従う。成立しない経路は `NOT_RUN`、安全な隔離条件が成立しない場合は `BLOCKED` とし、PASS にはしない。

## 8. 方式の比較（記録）

| 方式 | 内容 | 判断 |
| --- | --- | --- |
| 1. instance 内で完結 | 識別 token と有界な遷移記録で、自 instance の状態だけを答える | **採択**（2026-12-14 Owner） |
| 2. 同一プロセス内の instance 間相関 | モジュール共有の台帳で、別 Location での ON を示す | 不採択（誤帰属のリスク、Owner 判断事項） |
| 3. 永続化 | 再起動をまたいで履歴を保持する | 不採択 |
| token: 固定 domain 付き SHA-256 の 8 hex | 鍵なし | 不採択（辞書照合の余地。Owner 最終判断で HMAC 16 hex に変更） |

## 9. 確定事項と実装者に委ねる事項

**Owner 確定**: 方式1、instance 間の状態共有・永続化・Epoch 継承の禁止、instance token は `randomBytes(8)`、表示 token は domain 分離 HMAC-SHA256 の先頭 16 hex、内部キーは完全長 HMAC、遷移記録 256、Delegation 64（既定）、検証前の抑止と instance 単位の集計は対象外、`OFF_HISTORY_UNAVAILABLE`、STATUS の末尾に表示、`schemaVersion` v3、新規 Hook／Collector なし、将来の実装は Subagent-driven Development。

**設計者判断**: 入力長の上限（512／4096）、Delegation の hard cap 1024、1 行 320 文字・合計 2,000 文字、集計失敗後の `aggregation=NOT_VERIFIABLE` の固定、`continuity()` の型の形。

**実装者に委ねる事項**: 内部ヘルパーの分割、テストの fixture の具体値（ただし実装計画に記した名前と assertion は守る）。
