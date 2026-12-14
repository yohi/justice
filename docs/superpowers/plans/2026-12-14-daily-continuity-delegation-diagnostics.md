# Daily Advisory 継続性診断 / Delegation 最小診断 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task（Owner 確定: Task 1〜5 は専門 Subagent に委譲、Task 6 は Controller が直接実行してよい）. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **実装は未承認（NOT_AUTHORIZED）。** Human Owner が明示的に実装開始を承認するまで、Task 1 を開始しない。

**Goal:** `/justice-on`・`/justice-status`・`/justice-report` に、instance／Location／Session／Epoch の安全な相関識別子と継続性分類を加える。あわせて `/justice-status` に Delegation の最小診断を加える。

**Architecture:** Plugin instance 内で完結させる（観測状態の共有・永続化・Epoch 継承なし）。鍵・token・digest は新設の `observation-identity.ts` に集約し、Daily の有界な遷移記録と Delegation の検証後 Session 別集計は、完全長 HMAC の内部キーで保持する。追加の処理はすべて既存処理の後に置き、独立した no-throw 境界に入れる。

**Tech Stack:** TypeScript、Bun、Vitest（`bun run test` = `bun run vitest run`、`vitest.config.ts` の `tests/**/*.test.ts`）、`node:crypto`。

**Spec:** `docs/superpowers/specs/2026-12-14-daily-continuity-delegation-diagnostics-design.md`（以下「設計書」）

## Global Constraints

- 作業ブランチ: `feat/issue-467-daily-continuity-diagnostics`。`master` に直接 commit しない。Commit は日本語の Conventional Commits とし、各 Task の最後の Step で 1 回だけ commit する。
- テスト・型検査・lint・build は devcontainer 内で実行する: `bun run test` / `bun run typecheck` / `bun run lint` / `bun run build`。単一ファイルの実行は `bun run vitest run <path>`。Git 操作は host 側で行う。
- 鍵と token（設計書 §4.1）: 一時 HMAC 鍵は `randomBytes(32)` をモジュール内で遅延生成。instance は `randomBytes(8)` の 16 hex。表示 token は `HMAC(key, "<domain>\0"+value)` の先頭 16 hex（domain は `justice-location-v1`／`justice-session-v1`）。内部キーは `HMAC(key, "justice-diag-key-v1\0"+sessionId)` の 64 hex。失敗した場合は `UNKNOWN`／`null` とし、raw 値にフォールバックしない。
- 入力長の上限は sessionId 512、directory 4096。遷移記録は 256 Session（注入値は 1〜256 にクランプ）。Delegation は既定 64（正の整数以外は 64、hard cap 1024）。カウンタは `Number.MAX_SAFE_INTEGER` で飽和させる。
- 出力の許可リスト・行数・文字数は設計書 §6.1 のとおり（Daily 4 行、Delegation 5 行、1 行 320 文字以下、追加分の合計 2,000 文字以下）。
- 既存の STATUS 行、ON 応答の既存 3 行、Report の既存行、`schemaVersion`（v3）、`reason=NOT_ENABLED_OR_NO_EPOCH`、RPC の REJECTED 文言と outcome、`states`／`epochCounters` のキーと寿命、Delegation の注入条件・早期 return の順序・`session.get`／`agent.list` の呼出し回数、`skillRegistered()` は変えない。
- 追加処理は既存処理の後に置き、独立した try に入れる（設計書 §6.2）。例外の message・stack・raw event・raw ID は出力しない。

## Task の依存と実行順

`Task 1 → Task 2 → Task 3`、`Task 1 → Task 4`、`Task 3 + Task 4 → Task 5 → Task 6`。Task 1 が識別子モジュールを提供し、Task 2〜5 がそれを使う。Task 2 と Task 4 は互いに独立しているが、Subagent-driven では順に 1→2→3→4→5→6 と実行する。

## Review Focus

- 同じ Session で ON→OFF→ON→OFF→STATUS を実行した場合: `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE … lastEpoch=2` を表示し、epoch=1 の記録に戻らない（Task 2 `records latest transition across repeated on/off`）。
- 記録の更新に失敗した直後の STATUS: 古い `ON` 記録を最新として表示せず、`OFF_HISTORY_UNAVAILABLE` と `recordFailures=1` を表示する（Task 2 `record failure clears stale records`、Task 3 `status after record failure`）。
- 機密風の値（sessionId `ses_sk-live-XYZ`、directory `/home/user/secret`）を入力した場合: ON／STATUS／Report／Delegation の全出力に原文が出ない（Task 3 `never echoes raw session id or directory`、Task 4 `diagnostics never echo raw values`）。
- Delegation の getter が throw した場合: STATUS の既存行と Daily ブロックはそろい、Delegation 部分は `delegation: UNKNOWN` の 1 行だけになる（Task 5 `status survives delegation getter failure`）。
- Delegation 集計の上限を超えた後に最古の Session を照会した場合: `injected=0` ではなく `map=NOT_OBSERVED_IN_THIS_INSTANCE` を表示する。再観測後は `since=` が更新され、0 から数え直す（Task 4 `evicted session reports not observed`）。

---

### Task 1: 観測識別子と keyed digest

**Files:**
- Create: `src/runtime/observation-identity.ts`
- Test: `tests/runtime/observation-identity.test.ts`

**Interfaces:**
- Produces:
  - `type ObservationIdentity = Readonly<{ instanceToken(): string; displayToken(domain: "location" | "session", value: string): string; internalKey(sessionId: string): string | null; nowIso(): string }>` — すべて never throws。失敗時は `"UNKNOWN"`／`null`
  - `createObservationIdentity(deps?: Readonly<{ randomBytes?: (n: number) => Buffer; hmacKey?: Buffer | null; now?: () => number }>): ObservationIdentity` — `hmacKey` が undefined なら、最初の利用時に `randomBytes(32)` で生成して保持する。`null` なら鍵がない状態とする
  - `defaultObservationIdentity: ObservationIdentity` — モジュールの既定 instance（共有の一時鍵）
  - `type InstanceIdentity = Readonly<{ instance: string; startedAt: string; location: string }>`
  - `describeInstance(identity: ObservationIdentity, directory: string): InstanceIdentity` — never throws
  - `formatObservationLine(identity: ObservationIdentity, inst: InstanceIdentity, sessionId: string, epoch: number | null): string` — never throws。失敗時は全フィールド `UNKNOWN`
  - `OBSERVATION_LINE_PATTERN: RegExp` — 設計書 §6.1 の `observation:` 行の正規表現（Task 3／5 のテストで使う）

- [ ] **Step 1: 失敗するテストを書く**
  - `display token is 16 hex and domain-separated`: 同じ鍵なら `displayToken("session","s")` は決定的で `/^[0-9a-f]{16}$/` に一致し、`displayToken("location","s")` とは異なる。鍵が異なれば値も異なる。
  - `internal key is full 64 hex and not prefixed by display token`: `internalKey("s")` が `/^[0-9a-f]{64}$/` に一致し、`displayToken("session","s")` で始まらない。
  - `instance token is 16 hex and random`: 2 回の生成で値が異なる。
  - `shared default key`: `defaultObservationIdentity` で 2 回作った `describeInstance(…, "/d").location` が一致する。
  - `length caps`: 513 文字の sessionId では `displayToken`=`"UNKNOWN"`、`internalKey`=`null`。4097 文字の directory では `location`=`"UNKNOWN"`。
  - `failure injection`: `randomBytes` が throw → `instanceToken()`=`"UNKNOWN"`。`hmacKey:null` → display は `"UNKNOWN"`、internal は `null`。`now` が throw → `nowIso()`=`"UNKNOWN"`。いずれもテスト関数の外へ例外を出さない。
  - `formatUtc`: `now: () => Date.UTC(2026,11,14,3,0,0,987)` → `nowIso()`=`"2026-12-14T03:00:00Z"`。
  - `observation line`: `formatObservationLine(id, describeInstance(id,"/home/user/secret"), "ses_sk-live-XYZ", null)` が `OBSERVATION_LINE_PATTERN` に一致し、`epoch=NONE` で終わり、`secret`・`sk-live` を含まない。
- [ ] **Step 2:** `bun run vitest run tests/runtime/observation-identity.test.ts` → FAIL（module not found）
- [ ] **Step 3:** Interfaces どおりに実装する（`createHmac("sha256", key)`）。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: 観測識別子とkeyed digestを追加"`

### Task 2: 有界な遷移記録と `continuity()`

**Files:**
- Modify: `src/runtime/daily-advisory-session.ts`（`AdvisorySessions` interface 73 行付近、`createAdvisorySessions` 535 行以降の `turnOn`／`turnOff`）
- Test: `tests/runtime/daily-advisory-session.test.ts`

**Interfaces:**
- Consumes: Task 1 の `ObservationIdentity`、`defaultObservationIdentity`。
- Produces（export）:
  - `type TransitionRecord = Readonly<{ kind: "ON" | "OFF_EXPLICIT"; epoch: number | null; at: string }>`
  - `type ContinuitySnapshot = Readonly<{ active: Readonly<{ epoch: number; baselineReady: boolean }> | null; lastEpoch: number | null; last: TransitionRecord | null; evictions: number; recordFailures: number }>`
  - `const TRANSITION_CAP = 256`
  - `AdvisorySessions.continuity(sessionId: string): ContinuitySnapshot` — never throws
  - `createAdvisorySessions(options?: Readonly<{ directory?: string; identity?: ObservationIdentity; transitionCap?: number }>)`
- `baselineReady` は `isGitSnapshot(baseline) && baseline.state === "OK"` と同じ判定にする（STATUS の READY と一致させる）。

- [ ] **Step 1: 失敗するテストを書く**（`identity` には固定鍵・固定 clock の fake を渡す）
  - `continuity of unknown session`: `{active:null,lastEpoch:null,last:null,evictions:0,recordFailures:0}`
  - `records ON`: `turnOn("s", okBaseline)` の後に `active={epoch:1,baselineReady:true}`、`last={kind:"ON",epoch:1,at:<clock>}`
  - `records latest transition across repeated on/off`: on, off, on, off の後に `{active:null,lastEpoch:2,last:{kind:"OFF_EXPLICIT",epoch:2}}`
  - `off without prior on`: `turnOff("x")` の後に `{lastEpoch:null,last:{kind:"OFF_EXPLICIT",epoch:null}}`
  - `cap evicts oldest`: `transitionCap:2` で s1, s2, s3 を ON → `continuity("s1")` が `{last:null,lastEpoch:1,evictions:1}`。`transitionCap:9999` は 256 にクランプされる（257 Session で evictions=1）。
  - `record failure clears stale records`: s1 を ON した後、`internalKey` が throw する状態に切り替えて s2 を ON → `continuity("s1").last===null`、`recordFailures===1`。s2 の `active` は存在する（state は記録された）。
  - `clock failure`: `nowIso` が `"UNKNOWN"` を返す → `last.at==="UNKNOWN"`、記録は残る。
  - `lifecycle unchanged`: OFF 後の `isOn` が false、`snapshot` が null、再 ON の epoch が +1、記録の失敗中も `turnOn`／`turnOff` が throw しない。既存テストは全件 PASS。
  - 返り値は `Object.isFrozen`。
- [ ] **Step 2:** `bun run vitest run tests/runtime/daily-advisory-session.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** 設計書 §4.2 の順序（既存処理 → 独立した try で delete→set → 失敗時は `clear()` と `recordFailures++`）で実装する。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Daily Sessionの有界な状態遷移記録を追加"`

### Task 3: ON／STATUS／Report の Daily 診断表示

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryCommandDeps` 38 行付近、`registerAdvisoryService` 237 行以降の `justice-on`／`justice-status`／`justice-report`）
- Modify: `src/runtime/daily-advisory-report.ts`（`formatAdvisoryReport` 752 行）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: Task 1 の `describeInstance`、`formatObservationLine`、`OBSERVATION_LINE_PATTERN`。Task 2 の `continuity`、`ContinuitySnapshot`。
- Produces:
  - `AdvisoryCommandDeps.identity?: ObservationIdentity`（省略時は `defaultObservationIdentity`）。`registerAdvisoryService` の冒頭で `describeInstance(identity, deps.directory)` を 1 回だけ実行する。
  - `formatContinuityBlock(inst: InstanceIdentity, c: ContinuitySnapshot): readonly string[]`（export。`continuity=` 行と、必要なら `note=`／`next=`。設計書 §4.3 の判定順と固定文に従う）
  - `CONTINUITY_LINE_PATTERN: RegExp`（設計書 §6.1）
  - `formatAdvisoryReport(report: AdvisoryReport, observationLine?: string): string`
- テストの harness（既存の `setup()`）に `identity` を渡す引数を追加する。sessions も同じ fake identity で生成する。

- [ ] **Step 1: 失敗するテストを書く**
  - `on/status/report share observation line`: ON 応答、STATUS、Report の `observation:` 行が完全一致し、`epoch=1` で、`OBSERVATION_LINE_PATTERN` に一致する。
  - `re-on starts new epoch`: 2 回目の ON の後の STATUS が `epoch=2`、`lastEpoch=2`。
  - `status after explicit off`: `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE`、`offAt=<clock>`、`lastEpoch=1`、`epoch=NONE`、`note=` を含まない。
  - `status with no epoch`: `continuity=NO_EPOCH_IN_THIS_INSTANCE … priorState=UNKNOWN`、設計書 §4.3 の `NO_EPOCH_IN_THIS_INSTANCE` の `note=`／`next=` と完全一致。
  - `status after record failure`: ON → 記録失敗を注入して OFF → `continuity=OFF_HISTORY_UNAVAILABLE … lastEpoch=1 priorState=UNKNOWN … recordFailures=1`、その分類用の `note=` と完全一致。
  - `status after off without on`: `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE … lastEpoch=NONE`。
  - `active with missing history`: ON → 記録失敗を注入して別 Session を ON → 最初の Session の STATUS が `continuity=ACTIVE … onAt=UNKNOWN`。
  - `baseline unavailable`: git が UNAVAILABLE の場合に `continuity=ACTIVE_BASELINE_UNAVAILABLE`、既存の `reason=` は従来どおり。
  - `different directory instance`: directory が異なる 2 つの harness で `location=` が異なり、2 つ目の STATUS が `NO_EPOCH_IN_THIS_INSTANCE`。
  - `existing lines unchanged`: STATUS の先頭から `strictAssurance=…` 行までと、ON 応答の先頭 3 行が、変更前の期待値と完全一致する（既存テストが全件 PASS）。
  - `identity failure keeps rpc`: `randomBytes` と `hmacKey` が失敗する identity でも RPC が登録され、ON の outcome が `OK` のまま、`observation: instance=UNKNOWN location=UNKNOWN session=UNKNOWN epoch=1`。
  - `diagnostic formatter failure`: `continuity` が不正な値を返す sessions の fake で、STATUS が既存行に続けて `continuity=UNKNOWN` を出力し、outcome は `OK`。
  - `never echoes raw session id or directory`: sessionId `ses_sk-live-XYZ`、directory `/home/user/secret` の場合、ON／STATUS／Report の全文が `sk-live` と `/home/user` を含まない。
  - `output allowlist and size`: 追加された各行が §6.1 の許可リストのいずれかに一致し、Daily ブロックは 4 行以下、各行 320 文字以下。
  - report 単体: `formatAdvisoryReport(r, "observation: x")` の 3 行目が `observation: x`。引数を省略した場合の出力は従来と完全一致する。
- [ ] **Step 2:** `bun run vitest run tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** 設計書 §6.2 の順序と try 境界に従って実装する。Report の行は、epoch の再検証を通過した後の `currentSnapshot?.epoch ?? null` から作る。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Daily ON/STATUS/Reportに継続性診断を追加"`

### Task 4: Delegation の最小診断 API

**Files:**
- Modify: `src/runtime/delegation-map-plugin.ts`
- Test: `tests/runtime/delegation-map-plugin.test.ts`

**Interfaces:**
- Consumes: Task 1 の `ObservationIdentity`、`defaultObservationIdentity`。
- Produces（export）:
  - `type DelegationConfigState = "ENABLED" | "DISABLED" | "CONFIG_INVALID" | "UNKNOWN"`
  - `type DelegationRegistrationState = "REGISTERED" | "NOT_ATTEMPTED" | "UNSUPPORTED_PATH" | "CONTEXT_UNAVAILABLE" | "ERROR"`
  - `type PolicySkillAdd = "NOT_ATTEMPTED" | "UNSUPPORTED" | "SOURCE_UNAVAILABLE" | "CALLBACK_NOT_OBSERVED" | "ADDED" | "ADD_FAILED"`
  - `type PolicySkillTransform = "NOT_CALLED" | "COMPLETED" | "FAILED"`
  - `type MapSuppression = "CONFIG_UNAVAILABLE" | "MODEL_CONFIG_INVALID" | "AGENT_LIST_UNAVAILABLE" | "MAP_BUILD_FAILED" | "DISPOSED_BEFORE_ADD" | "MARKER_RACE" | "ERROR"`（この宣言順で表示する）
  - `type DelegationMapCounts = Readonly<{ since: string; injected: number; suppressed: Readonly<Partial<Record<MapSuppression, number>>> }>`
  - `type DelegationDiagnostics = Readonly<{ config: DelegationConfigState; registration: DelegationRegistrationState; skillAdd: PolicySkillAdd; skillTransform: PolicySkillTransform; aggregation: "OK" | "NOT_VERIFIABLE"; map: DelegationMapCounts | null; evictedSessions: number }>`
  - `DelegationMapPlugin.diagnostics(sessionId: string): DelegationDiagnostics` — never throws、凍結済み
  - `DelegationPluginOptions.identity?: ObservationIdentity`。既存の `maxSessions` を設計書 §5.4 のとおり正規化して使う。
  - `formatDelegationDiagnostics(d: DelegationDiagnostics | undefined): readonly string[]` — 設計書 §5.5 の 5 行。`undefined` または不正な値の場合は `["delegation: UNKNOWN"]`。never throws
  - `DELEGATION_LINE_PATTERNS: readonly RegExp[]`（設計書 §6.1。Task 5 のテストで使う）
- 分岐と enum の対応、Skill の 2 フィールドの遷移は、設計書 §5.3／§5.4 の表のとおり。検証後の部分は `handle()` 内の try で囲み、`ERROR` を集計した後に例外を再送出する（外側の catch の動作は変えない）。

- [ ] **Step 1: 失敗するテストを書く**（既存の harness を使い、`identity` には fake を渡す）
  - 登録: OFF → `config=DISABLED registration=NOT_ATTEMPTED skillAdd=NOT_ATTEMPTED skillTransform=NOT_CALLED`。不正な options → `CONFIG_INVALID`。workspace → `config=ENABLED registration=UNSUPPORTED_PATH`。有効 → `REGISTERED`。
  - Skill: `skill.transform` なし → `UNSUPPORTED`。`policySkill:()=>undefined` と `()=>{throw}` → `SOURCE_UNAVAILABLE`。callback を呼ばずに resolve する transform → `CALLBACK_NOT_OBSERVED`/`COMPLETED`。`add` が throw → `ADD_FAILED`。成功 → `ADDED`/`COMPLETED`。`add` が成功した後に transform が reject → `ADDED`/`FAILED`。いずれのケースでも `skillRegistered()` は従来どおり。
  - 集計（検証済みの Root）: 注入 2 回 → `injected=2`。不正な config → `CONFIG_UNAVAILABLE:1`。`agent.list` が location 不一致 → `AGENT_LIST_UNAVAILABLE:1`。`agent.list` が throw → `ERROR:1`（`agentListCalls` は従来と同じ回数）。
  - `pre-validation not counted`: tools に subagent がない／marker あり／Child Session／session.get が throw の各場合で `diagnostics("s1").map===null`。
  - `evicted session reports not observed`: `maxSessions:2` で s1, s2, s3 を注入 → `diagnostics("s1").map===null`、`evictedSessions===1`。その後 s1 を再注入 → `injected=1`、`since` が更新される。`maxSessions:5000` は 1024 にクランプされる。
  - `aggregation failure does not block injection`: `internalKey` が throw する identity で、Map は従来どおり注入され、`aggregation=NOT_VERIFIABLE`。
  - `formatDelegationDiagnostics`: `undefined` と未知の enum → `["delegation: UNKNOWN"]`。`map===null` → `map=NOT_OBSERVED_IN_THIS_INSTANCE`。観測済みで 0 件 → `injected=0 suppressed=NONE`。各行が `DELEGATION_LINE_PATTERNS` に一致し、5 行以下・各行 320 文字以下。
  - `diagnostics never echo raw values`: 出力に `/fixture`、`project`、sessionId の原文を含まない。
  - 既存の注入テスト（`agentListCalls` の回数を含む）が全件 PASS。
- [ ] **Step 2:** `bun run vitest run tests/runtime/delegation-map-plugin.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** 実装する。既存の `pluginState`／`state()`／`skillAdded` は維持し、`config`／`registration`／`skillAdd`／`skillTransform` は別の変数で追跡する。集計は `Map<internalKey, mutable counts>` とする。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Delegation Mapの最小診断を追加"`

### Task 5: STATUS と Plugin の結線

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryCommandDeps`、`justice-status`）
- Modify: `src/opencode-v2-plugin.ts`（`registerDailyAdvisory` 260 行、setup 内の Delegation 変数の宣言位置）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/integration/opencode-v2-advisory-wiring.test.ts`

**Interfaces:**
- Consumes: Task 3 の STATUS の Daily ブロック。Task 4 の `DelegationDiagnostics`、`formatDelegationDiagnostics`、`DELEGATION_LINE_PATTERNS`。
- Produces: `AdvisoryCommandDeps.delegationDiagnostics?: (sessionId: string) => DelegationDiagnostics | undefined`。`registerDailyAdvisory(context, adapter, strictState, delegationDiagnostics)`。
- setup では `let delegation: DelegationMapPlugin | undefined` を Advisory の登録より前で宣言し、`(id) => delegation?.diagnostics(id)` を渡す。登録順と dispose 順は変えない。
- Integration の fixture 補足（`opencode-v2-advisory-wiring.test.ts` の `harness()`）: `location: { directory: DIR, project: { id: "proj-fixture" } }`、`session.get` は `{ id, projectID: "proj-fixture", location: { directory: DIR } }` を返す、`session.hook: async () => ({ dispose: async () => undefined })`、`agent.list: async () => ({ location: { directory: DIR }, data: [] })`、`options: { delegation: { enabled: true } }`（有効化するケースだけ）、`createJusticeV2Plugin({ s4ConfigReadPort: <in-memory port> })`。in-memory port は `tests/runtime/delegation-map-plugin.test.ts` の `MemPort` と同じ形で、そのテストファイル内に置く。

- [ ] **Step 1: 失敗するテストを書く**
  - commands: getter が値を返す場合、STATUS の末尾 5 行が `formatDelegationDiagnostics(...)` と一致し、Daily ブロックの後に来る。getter が未指定の場合は `delegation: UNKNOWN`。
  - `status survives delegation getter failure`: getter が throw した場合も、既存行と Daily ブロックがそろい、Delegation 部分は `delegation: UNKNOWN` の 1 行だけ。outcome は `OK`。
  - `independence`: Daily が OFF の Session でも Delegation ブロックを表示する。Daily の ON／OFF の前後で Delegation の値は変わらない。getter の失敗が Daily の `continuity=` に影響しない。
  - `total size`: 追加分（Daily と Delegation）が 9 行以下、合計 2,000 文字以下。
  - wiring（integration）: Delegation を有効にした Plugin の `/justice-status` に `delegation: config=ENABLED registration=REGISTERED` が含まれる。無効の場合は `config=DISABLED registration=NOT_ATTEMPTED`。S4 の status の既存の assertion は全件 PASS。
- [ ] **Step 2:** `bun run vitest run tests/runtime/daily-advisory-commands.test.ts tests/integration/opencode-v2-advisory-wiring.test.ts` → FAIL
- [ ] **Step 3:** Interfaces どおりに実装する。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: STATUSにDelegation診断を結線"`

### Task 6: 利用ガイド、隔離 Host 確認、最終検証（Controller が直接実行してよい）

**Files:**
- Modify: `docs/usage.md`（`## Daily Advisory` 節）、`docs/usage.ja.md`（対応する節。英語を先に更新する）

- [ ] **Step 1: 利用ガイドに追記する。** `observation:`／`continuity=`／`delegation:` の読み方を、表で最小限まとめる。必ず含める内容: 5 分類の意味、記録がないことは「ON していない」証明ではないこと、`lastEpoch` は Epoch の発行であって baseline の確定ではないこと、Worktree を移動したら `location=` を比較し、移動先で `/justice-on` を実行すること（新しい Epoch の開始であり、過去の観測は復元されない）、token は同じプロセスの同じモジュール instance の中でのみ比較可能なこと、`delegation.provider=NOT_VERIFIABLE`／`subagent=NOT_OBSERVED` の意味。
- [ ] **Step 2: 最終検証。** devcontainer 内で `bun run test && bun run typecheck && bun run lint && bun run build` を実行し、すべて 0 errors であることを確認する。`git diff --check` も通す。
- [ ] **Step 3: 隔離 Host での確認。** 手順の根拠は `docs/usage.md`「Automate actual-operation acceptance when useful」と `docs/installation.md`「OpenCode 2.5.1 evidence boundary」。次の条件が 1 つでも成立しない場合は `BLOCKED` とし、実行しない。
  - **Host の固定**: Owner が提供する OpenCode 2.5.1 の install を、環境変数 `OPENCODE_V2_HOST` で指定する。`"$OPENCODE_V2_HOST" --version` が `2.5.1` であることを記録する。管理用ラッパーと既存サービスのポートは使わない。
  - **Build の identity**: `git rev-parse HEAD` と、`dist/opencode-v2-plugin.js`／`dist/opencode-v2-tui.js` の `sha256sum` を記録する。
  - **Plugin の配置**: 一時ディレクトリに `dist/`、`exports` を `./server`／`./tui` だけにした最小の `package.json`、`node_modules/jsonc-parser` をコピーする。
  - **合成 Repository**: 一時ディレクトリで `git init` を実行し、合成ファイル 1 つで 1 commit する。実際の Repository やデータは使わない。
  - **隔離**: `env -i` で `PATH` と、一時ディレクトリを指す `HOME`／`XDG_CONFIG_HOME`／`XDG_DATA_HOME`／`XDG_CACHE_HOME`／`XDG_STATE_HOME`、`OPENCODE_DISABLE_PROJECT_CONFIG=1` だけを渡し、`--standalone` で起動する。設定は `<XDG_CONFIG_HOME>/opencode/opencode.json` の `plugin` だけに書く。Provider の Credential は渡さず、LLM 要求は行わない（Home で `/justice-on` を実行すると空の Session ができる）。通常の Host は変更も再起動もしない。
  - **操作**: 専用の名前の tmux session で Native TUI を操作する。
  - **記録**: `tmux capture-pane` の出力のうち、Justice のダイアログやトーストに表示された `observation:`／`continuity=`／`note=`／`next=`／`delegation` で始まる行と、既存の `Daily Advisory:` 行だけを抽出して保存する。DB・設定・ログの全文は記録しない。
  - **確認する経路**: (a) 同じ Session で ON→STATUS→REPORT を実行し、observation 行が一致すること、(b) OFF→STATUS、(c) 再 ON（epoch+1）、(d) baseline の失敗（合成 Repository で ON 前に staged 変更を作る等、Host で成立する方法）、(e) 別 Session（token が異なり、`NO_EPOCH_IN_THIS_INSTANCE`）、(f) instance の再生成（隔離 Host の終了と再起動で成立する範囲。instance token が変わり、`NO_EPOCH_IN_THIS_INSTANCE`）、(g) 同じ Session の Location 変更（Host で実際に成立する場合だけ）、(h) Delegation の無効／有効（合成の `options.delegation`）。
  - **判定**: `PASS` = 期待どおりの表示を TUI 上で確認した。`FAIL` = 表示が期待と異なる。`NOT_RUN` = Host がその経路をサポートしない、または実行していない。`BLOCKED` = 安全な隔離条件が成立しない。`NOT_RUN`／`BLOCKED` を PASS として扱わない。
  - **後処理**: tmux session を名前で終了し（パターンによる kill は使わない）、一時ディレクトリを削除する。
- [ ] **Step 4:** `git commit -m "docs: Daily継続性とDelegation診断の読み方を追記"`
- [ ] **Step 5: Human Owner Checkpoint で停止する。** 実施結果、経路ごとの判定、残存する制約を報告する。残存する制約とは、Policy Skill の実読込み・Subagent・Provider は観測していないこと、token の比較可能範囲に限りがあること、検証前の抑止は集計していないこと。Push、PR の作成、追加レビュー、後続 Task は自動で開始しない。
