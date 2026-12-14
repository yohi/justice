# Daily Advisory 継続性診断 / Delegation 最小診断 設計

状態: **Human Owner 採択条件（2026-12-14、方式1: Plugin instance 内で完結）に基づく設計案。実装は別承認。**
基準: Justice `v6.8.0` / master `85b2335a`、OpenCode 2.5.1
関連: Issue #467、#462、#463、#456 / #459、#413 / #438、#357、Delegation Map 設計（2026-12-14）

## 1. 目的

OpenCode V2 の通常開発で、Daily Advisory の観測継続性と Delegation の利用状態を、内部 DB・設定・生の Prompt を調べずに、既存の `/justice-on`・`/justice-status`・`/justice-report` の出力から安全に判断できるようにする。

主目的は Daily Advisory の継続性診断（§4）。Delegation 診断（§5）は独立した補助目的であり、一部が安全に成立しなくても主目的の進行を妨げない。

## 2. 現状と診断ギャップ

- `createAdvisorySessions()` は Plugin instance ごとのメモリ内 `states: Map<sessionId, SessionState>` と `epochCounters: Map<sessionId, number>` を持つ。`turnOff()` は state を削除し、`epochCounters` は残る。
- `/justice-status` は `states.has(sessionId)` が偽のとき一律 `OFF (reason=NOT_ENABLED_OR_NO_EPOCH)` を返す。次の 4 状態を区別できない: 明示 OFF／当該 instance で未 ON／instance 再生成／別 Location の instance への問合せ。
- RPC は `request.directory !== deps.directory` を拒否する。Location ごとに別 instance が応答する構造で、Worktree 移動後は「その Session の state を持たない instance」が応答しうる（Nexus #391 と整合するが、原因としては未確定）。
- ON 応答・STATUS・Report のいずれにも、instance／Location／Session／Epoch を相関させる識別情報がない。
- Delegation Map Plugin は `state()`（設定と登録を 1 つの値に混在）と `skillRegistered()` しか公開しない。Map 注入の回数や抑止理由は記録していない。Subagent／Child の観測は、Daily ON 中の Review 観測（Review 用）に限られる。

## 3. ゴール / 非ゴール / アンチゴール

**ゴール**

- G1: ON 応答・STATUS・Report の 3 出力で、同じ意味・同じ書式の相関識別子（instance／location／session／epoch）を示す。
- G2: STATUS で次の状態を区別する: 明示 OFF（当該 instance 内）、当該 instance に ON 記録なし、baseline UNAVAILABLE、READY、記録の上限による破棄。
- G3: ON 記録がない場合は過去の状態を `UNKNOWN` とし、この Location/Session での明示 ON を案内する。
- G4: Delegation の設定／登録／Policy Skill 登録結果／Map 追加と抑止を区別し、観測できない項目は `NOT_OBSERVED`／`NOT_VERIFIABLE` と明示する。

**非ゴール**

- instance 間の共有台帳、永続化、Epoch の自動継承、別 Location の state 参照。
- Policy Skill の実読込み、Provider 到達、Native Subagent 呼出し・Child 生成／完了／結果受領の新規観測（今回は「観測しない」ことを明示表示するだけ）。
- Report の GAP／Scope／帰属判定、Review Tool 契約、#462/#463 の範囲。

**アンチゴール（技術的に動いても失敗とみなすもの）**

- 記録がないことを「一度も ON していない」証明として表示する。
- Location 変更や instance 再生成を、直接的な証拠なしに原因として断定する。
- 診断の追加によって、既存 state の寿命（OFF での削除、再 ON での新 Epoch）や帰属判定が変わる。
- 識別子から絶対パスや raw Session ID が復元・露出する。

## 4. Daily Advisory 継続性診断

### 4.1 相関識別子

| 識別子 | 生成 | 寿命／意味 |
| --- | --- | --- |
| `instance` | `registerAdvisoryService()` 時に `crypto.randomBytes(4)` から生成する 8 桁 hex（テスト用に注入可） | Plugin instance ごと。instance が異なれば Epoch は比較不能 |
| `instanceStartedAt` | 同時点の時刻（ISO 8601 UTC、秒精度、clock 注入可） | instance 生成時刻。再生成の「事実」ではなく「この instance の開始時刻」 |
| `location` | `sha256("justice-location-v1\0" + directory)` の先頭 8 桁 hex | Location 間の比較用。instance をまたいで安定 |
| `session` | `sha256("justice-session-v1\0" + sessionId)` の先頭 8 桁 hex | raw Session ID の代替 |
| `epoch` | 既存 `epochCounters` の値をそのまま使う | `instance` 内でのみ一意。新 instance では 1 から再開する |

- 共通書式: `observation: instance=<8hex> location=<8hex> session=<8hex> epoch=<n|NONE>`。ON 応答・STATUS・Report の 3 出力でこの 1 行を同じ書式で使う（G1）。
- Location／Session の hash は短縮済みの不可逆 token とする。推測可能なパスに対する辞書照合の余地は残るが、出力範囲（Owner のローカル TUI）と相関の必要性から許容する（設計者判断。より強い保護が必要なら instance 内 salt にできるが、その場合 instance をまたいだ Location 比較を失う）。

### 4.2 状態遷移記録（有界）

`createAdvisorySessions()` に、`states` とは独立した `transitions: Map<sessionId, TransitionRecord>` を追加する。

```ts
type TransitionKind = "ON" | "OFF_EXPLICIT";
type TransitionRecord = Readonly<{ kind: TransitionKind; epoch: number; at: string }>;
```

- `turnOn()` で `{kind:"ON", epoch, at}`、`turnOff()` で `{kind:"OFF_EXPLICIT", epoch:<最後のepoch>, at}` を記録する。state が存在しない Session への `turnOff()` も `OFF_EXPLICIT` として記録する（観測した操作そのものなので）。
- 上限は `TRANSITION_CAP = 256` Session。超過時は挿入順で最古を削除し、`evicted` カウンタを加算する。
- `states` と `epochCounters` の生成・削除・寿命は変えない。`transitions` は表示専用で、帰属・Report 判定には使わない。
- 公開 API: `AdvisorySessions.continuity(sessionId): ContinuitySnapshot`（凍結済み）。

```ts
type ContinuitySnapshot = Readonly<{
  epoch: number | null;            // states にあればその epoch、なければ null
  lastEpoch: number | null;        // epochCounters の値（instance 内で最後に発行した epoch）
  last: TransitionRecord | null;   // transitions の記録
  evicted: number;                 // instance 全体の破棄数
}>;
```

`epochCounters` は既に「この instance で ON 操作があったか」を示す。これを活用し、記録が破棄されていても `lastEpoch !== null` であれば「この instance で ON 済み、詳細は UNKNOWN」と表示できる。

### 4.3 STATUS 出力

既存行（`Daily Advisory: <state> (reason=<reason>)`、`advisoryState=`、`reason=`、Git 診断、`version=` など）は**互換のため一切変更しない**。既存行の後ろに次のブロックを追加する。

```text
observation: instance=1a2b3c4d location=9f8e7d6c session=5a6b7c8d epoch=2
continuity=ACTIVE instanceStartedAt=2026-12-14T03:00:00Z onAt=2026-12-14T03:05:12Z lastEpoch=2 evicted=0
```

`continuity=` 行の分類（`<CODE>`）:

| 条件 | CODE | 追加表示 |
| --- | --- | --- |
| state あり、baseline OK | `ACTIVE` | `onAt=` |
| state あり、baseline UNAVAILABLE | `ACTIVE_BASELINE_UNAVAILABLE` | `onAt=`（理由は既存 `reason=`） |
| state なし、`last.kind=OFF_EXPLICIT` | `OFF_EXPLICIT_IN_THIS_INSTANCE` | `offAt=`、`lastEpoch=` |
| state なし、記録なし、`lastEpoch!==null` | `OFF_HISTORY_EVICTED` | `priorState=UNKNOWN` |
| state なし、記録なし、`lastEpoch===null` | `NO_EPOCH_IN_THIS_INSTANCE` | `priorState=UNKNOWN` と注記 |

`NO_EPOCH_IN_THIS_INSTANCE` と `OFF_HISTORY_EVICTED` には固定文を付ける。

```text
note=No ON record in this instance. Earlier ON in another instance or location cannot be seen here; this is not evidence that ON never happened, nor of a restart or location change.
next=Run /justice-on in this session at this location to start a new epoch. It does not restore earlier observations.
```

### 4.4 ON 応答

既存 3 行の後ろに `observation:` 行を追加する（`epoch` は ON で開始した値）。`ADVISORY_SUPERSEDED_TEXT` を返す分岐は変更しない。

### 4.5 Report

`formatAdvisoryReport()` の出力に、2 行目（`state=…`）の直後へ `observation:` 行を追加する。Epoch がない場合は `epoch=NONE`。

- `buildAdvisoryReport()` の判定・`schemaVersion` は変更しない（追加は表示行のみ。設計者判断: 構造化 Report の型に入れず、`formatAdvisoryReport(report, observation?)` の任意引数として渡す）。
- 識別子は Report 生成時点の値。epoch の再検証（既存の `initialSnapshot` と `latestSnapshot` の一致確認）はそのまま維持する。

### 4.6 Location 不一致

- RPC の Location 拒否（`REJECTED`）の文言と判定は変更しない。拒否側の instance は要求者の Session と結びつけられず、要求側 directory の情報を返すことも漏えいにつながるため。
- Worktree 移動後に STATUS を実行した場合は、新 Location の instance が `NO_EPOCH_IN_THIS_INSTANCE` と異なる `location=` token を返す。Owner は移動前の ON 応答や Report の `location=` と見比べて、Location 差を**自分で**確認できる。製品側はこの差を原因として断定しない。

## 5. Delegation 最小診断

### 5.1 表示場所

`/justice-status` の出力末尾に `delegation:` ブロックを追加する（設計者判断: 新コマンドや TUI 登録を増やさない）。Daily の ON/OFF とは独立に、常に表示する。Daily の state・Epoch・帰属判定には一切影響させない。

### 5.2 取得経路

- `DelegationMapPlugin` に `diagnostics(sessionId): DelegationDiagnostics` を追加する。既存の `state()`・`skillRegistered()` は互換のため残す。
- `opencode-v2-plugin.ts` では Advisory の登録が Delegation より先なので、`registerAdvisoryService` の deps に遅延 getter `delegationDiagnostics?: (sessionId: string) => DelegationDiagnostics | undefined` を渡す。getter は後から代入される `delegation` 変数を参照する。未登録・例外の場合は `UNKNOWN` を表示する（fail-open）。

### 5.3 区別する項目

```text
delegation: config=ENABLED registration=REGISTERED
delegation.policySkill: registration=ADDED load=NOT_OBSERVED
delegation.map: session injected=3 suppressed=MARKER_PRESENT:1,NOT_VERIFIED_ROOT:0,... (context additions observed in this instance; not provider delivery)
delegation.provider=NOT_VERIFIABLE
delegation.subagent=NOT_OBSERVED (no general subagent collector; Daily review observation is review-scoped and is not a delegation ledger)
```

| 項目 | 値 | 取得元 |
| --- | --- | --- |
| 設定上の有効化 `config` | `ENABLED` / `DISABLED` / `CONFIG_INVALID` | `parseDelegationOptions` の結果（既存 `pluginState` を設定と登録に分割） |
| Plugin/Hook 登録 `registration` | `REGISTERED` / `NOT_ATTEMPTED` / `UNSUPPORTED_PATH` / `CONTEXT_UNAVAILABLE` / `ERROR` | 既存分岐 |
| Policy Skill 登録処理 | `ADDED` / `UNSUPPORTED` / `SOURCE_UNAVAILABLE` / `FAILED` / `NOT_ATTEMPTED` | `registerPolicySkill` の結果を enum 化 |
| Policy Skill 実読込み | 常に `NOT_OBSERVED` | 今回は対象外（Daily Hook への相乗りは Daily との独立性を損なうため行わない） |
| Map の Context 追加 | Session 別 `injected` 件数 | `system.push` の直後に加算 |
| Map の抑止理由 | 固定 enum 別の件数 | `handle()` の各早期 return 地点 |
| Provider 到達 | 常に `NOT_VERIFIABLE` | — |
| Native Subagent／Child | 常に `NOT_OBSERVED` | 今回は対象外 |

抑止理由 enum（`handle()` の早期 return 順）: `DISPOSED`、`SYSTEM_UNAVAILABLE`、`NO_SUBAGENT_TOOL`、`MARKER_PRESENT`、`NOT_VERIFIED_ROOT`、`CONFIG_UNAVAILABLE`、`MODEL_CONFIG_INVALID`、`AGENT_LIST_UNAVAILABLE`、`MAP_BUILD_FAILED`、`MARKER_RACE`、`ERROR`（catch 節）。

### 5.4 Session 別集計の境界

- キーは `event.sessionID`（文字列の場合のみ）。検証前の抑止にも raw キーを使うが、出力しない。STATUS は RPC で検証済みの sessionId でのみ参照する。
- 上限は既存 `DelegationPluginOptions.maxSessions`（現在は未使用）を `model-preset-plugin` と同じ方式で正規化して使う（既定 64）。超過時は挿入順で最古を削除し、`evictedSessions` を表示する。件数は `Number.MAX_SAFE_INTEGER` で飽和させる。
- 記録がない Session は `injected=0` ではなく `map=NOT_OBSERVED_IN_THIS_INSTANCE` と表示する（0 件と未観測を混同しない）。
- 集計の追加によって注入の判定・順序・回数・`session.get` 呼出しを変えない。

## 6. 安全性

- 出力は許可リスト方式の固定キーと、固定 enum・整数・8 桁 hex・ISO 時刻のみ。自由形式文字列、パス、raw ID、設定値、Prompt、Tool 引数・出力本文は含めない。
- Hash 対象（directory、sessionId）はメモリ内で処理し、原文を保持・出力しない。
- 追加メモリは `transitions ≤ 256`、Delegation 集計 ≤ `maxSessions` で上限を設ける。STATUS の追加行数は固定（最大 9 行）。
- すべての追加処理は既存の try/catch 境界の内側に置く。診断の生成に失敗した場合は該当行を `UNKNOWN` とし、既存出力を必ず返す（fail-open）。

## 7. 検証

- 単体（mock、合成 fixture）:
  - session: ON→OFF→再 ON の記録と epoch、上限による破棄、`states`／`epochCounters` の寿命不変。
  - commands: STATUS 5 分類、ON／STATUS／Report の `observation:` 行の一致、別 Session・別 directory、既存行の完全一致（回帰）、機密を含む合成 sessionId／directory が出力に現れないこと。
  - delegation: 設定／登録／Skill 登録結果、各抑止理由、上限、注入動作の不変（既存テスト全通過）。
  - plugin wiring: 遅延 getter（Delegation 未登録・例外時は `UNKNOWN`）、Daily／S4／Delegation の独立性。
- 隔離 Host（OpenCode 2.5.1、合成 Repository）: 同一 Session の ON/STATUS/REPORT、OFF/再 ON、baseline 失敗、別 Session、instance 再生成（Host 再起動ではなく隔離環境での再読込みで成立する範囲）、Host で実際に成立する場合のみ同一 Session の Location 変更。成立しない経路は `NOT_RUN` と記録し、PASS にしない。
- `bun run test` / `typecheck` / `lint` / `build`（devcontainer 内）、代表的な Native TUI 表示の確認、`docs/usage.md` への最小限の追記（英語。既存の日本語訳があれば追随）。

## 8. 方式の比較（記録）

| 方式 | 内容 | 判断 |
| --- | --- | --- |
| 1. instance 内で完結 | 識別 token と有界な遷移記録で、自 instance の状態だけを答える | **採択**（2026-12-14 Owner） |
| 2. 同一プロセス内の instance 間相関 | モジュール共有の台帳で、別 Location での ON を示す | 不採択（別 instance 間の相関は Owner 判断事項。誤帰属のリスクがある） |
| 3. 永続化 | 再起動をまたいで履歴を保持する | 不採択（永続化基盤・データ境界の追加） |

## 9. 設計者判断（Owner 確認対象）

1. Location／Session token は固定 domain 付き sha256 の 8 桁 hex（instance 間で比較可能。弱い辞書照合の余地あり）。
2. STATUS の既存行は変更せず、`reason=NOT_ENABLED_OR_NO_EPOCH` も維持する。新しい区別は追加の `continuity=` で表す。
3. Report の識別行は表示専用とし、`schemaVersion` は v3 のまま据え置く。
4. Delegation 診断は `/justice-status` 末尾に常時表示する（新コマンドは作らない）。
5. Policy Skill 実読込み・Subagent／Child・Provider 到達は今回観測せず、固定の `NOT_OBSERVED`／`NOT_VERIFIABLE` を表示する。
6. 上限値: 遷移記録 256 Session、Delegation 集計 64 Session（既定）。
