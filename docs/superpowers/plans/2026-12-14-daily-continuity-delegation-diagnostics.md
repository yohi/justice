# Daily Advisory 継続性診断 / Delegation 最小診断 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/justice-on`・`/justice-status`・`/justice-report` に、instance／Location／Session／Epoch の安全な相関識別子と継続性分類を加える。あわせて `/justice-status` に Delegation の最小診断を加える。

**Architecture:** Plugin instance 内で完結させる（共有台帳・永続化なし）。`createAdvisorySessions()` に有界な遷移記録を追加し、識別子は新設の小さなモジュールで生成・整形する。Delegation は `DelegationMapPlugin.diagnostics()` で Session 別の有界集計を公開し、Advisory からは遅延 getter で参照する。既存の出力行・判定・state の寿命は変更しない。

**Tech Stack:** TypeScript、Bun（`bun run test` は vitest 互換 API）、`node:crypto`。

**Spec:** `docs/superpowers/specs/2026-12-14-daily-continuity-delegation-diagnostics-design.md`

## Global Constraints

- 作業ブランチ: `feat/issue-467-daily-continuity-diagnostics`（`master` へ直接 commit しない）。Commit は日本語の Conventional Commits とする。
- コマンドはすべて devcontainer 内で実行する（`bun run test` / `bun run typecheck` / `bun run lint` / `bun run build`）。
- 出力に含めてよいもの: 固定キー、固定 enum、整数、8 桁 hex、ISO 8601 UTC 秒精度（`YYYY-MM-DDTHH:MM:SSZ`）のみ。パス、raw Session ID、設定値、Prompt、Tool 引数・本文は出力しない。
- token: `sha256(domain + "\0" + value)` の先頭 8 hex。domain は `justice-location-v1` / `justice-session-v1`。instance token は `randomBytes(4)` の hex。
- 上限: 遷移記録 `TRANSITION_CAP = 256`、Delegation 集計の既定 64（`maxSessions`、正規化は `model-preset-plugin.ts` の `normalizeMaxSessions` と同じ規則）、件数は `Number.MAX_SAFE_INTEGER` で飽和させる。
- 既存の STATUS 行、ON 応答の既存 3 行、Report の既存行、`schemaVersion`、`reason=NOT_ENABLED_OR_NO_EPOCH`、RPC の REJECTED 文言は変えない（追加のみ）。
- `states`／`epochCounters` の生成・削除・寿命と、Delegation の注入判定・順序・`session.get`／`agent.list` 呼出し回数は変えない。
- 新しい処理はすべて fail-open とし、診断の生成に失敗しても既存出力を返す。

## Review Focus

- 同じ Session で ON→OFF→ON→OFF→STATUS を実行した場合: `lastEpoch=2` と `OFF_EXPLICIT_IN_THIS_INSTANCE` を表示し、epoch=1 の記録に戻らない（Task 2 のテスト `records latest transition across repeated on/off`）。
- `turnOff` を一度も ON していない Session に対して実行した場合: `OFF_EXPLICIT` を `lastEpoch=NONE` 付きで表示し、「過去に ON した」とは表示しない（Task 2 `off without prior on`、Task 3 `status after off without on`）。
- 機密風の値（`sk-…` を含む sessionId、`/home/user/secret` を含む directory）を入力した場合: ON／STATUS／Report の全出力に原文が出ない（Task 3 `never echoes raw session id or directory`）。
- Delegation が未登録（getter が undefined を返す、または throw する）場合: STATUS の既存行は欠けず、`delegation: UNKNOWN` の 1 行だけになる（Task 5 `status survives delegation getter failure`）。
- Delegation 集計の上限を超えた後に、最古の Session で STATUS を実行した場合: `injected=0` ではなく `map=NOT_OBSERVED_IN_THIS_INSTANCE` を表示する（Task 4 `evicted session reports not observed`）。

---

### Task 1: 観測識別子モジュール

**Files:**
- Create: `src/runtime/daily-observation-identity.ts`
- Test: `tests/runtime/daily-observation-identity.test.ts`

**Interfaces:**
- Produces:
  - `shortToken(domain: "justice-location-v1" | "justice-session-v1", value: string): string` — 8 桁小文字 hex
  - `formatUtcSeconds(ms: number): string` — `new Date(ms).toISOString()` からミリ秒を除いた値
  - `type InstanceIdentity = Readonly<{ instance: string; startedAt: string; location: string }>`
  - `createInstanceIdentity(directory: string, opts?: Readonly<{ instanceToken?: string; now?: () => number }>): InstanceIdentity`（`instanceToken` は省略時に `randomBytes(4).toString("hex")`）
  - `formatObservationLine(id: InstanceIdentity, sessionId: string, epoch: number | null): string` → `observation: instance=<i> location=<l> session=<shortToken(session)> epoch=<n|NONE>`

- [ ] **Step 1: 失敗するテストを書く**
  - `shortToken` は決定的で `/^[0-9a-f]{8}$/` に一致し、domain が異なれば同じ値でも異なる token になる。
  - `formatUtcSeconds(Date.UTC(2026,11,14,3,0,0,987))` === `"2026-12-14T03:00:00Z"`。
  - `formatObservationLine(createInstanceIdentity("/home/user/secret", {instanceToken:"1a2b3c4d", now:()=>0}), "ses_sk-live-XYZ", null)` が `/^observation: instance=1a2b3c4d location=[0-9a-f]{8} session=[0-9a-f]{8} epoch=NONE$/` に一致し、`secret`・`sk-live` を含まない。
  - `instanceToken` を省略した場合、2 回の生成で異なる 8 hex になる。
- [ ] **Step 2:** `bun run test tests/runtime/daily-observation-identity.test.ts` → FAIL（module not found）
- [ ] **Step 3:** 上記 Interfaces どおりに実装する（`node:crypto` の `createHash`／`randomBytes`）。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Daily観測の相関識別子を追加"`

### Task 2: 有界な遷移記録と `continuity()`

**Files:**
- Modify: `src/runtime/daily-advisory-session.ts`（`AdvisorySessions` interface 73 行付近、`createAdvisorySessions` 535 行以降の `turnOn`／`turnOff`）
- Test: `tests/runtime/daily-advisory-session.test.ts`

**Interfaces:**
- Produces（`daily-advisory-session.ts` から export）:
  - `type TransitionRecord = Readonly<{ kind: "ON" | "OFF_EXPLICIT"; epoch: number | null; at: string }>`
  - `type ContinuitySnapshot = Readonly<{ epoch: number | null; lastEpoch: number | null; last: TransitionRecord | null; evicted: number }>`
  - `AdvisorySessions.continuity(sessionId: string): ContinuitySnapshot`
  - `createAdvisorySessions(options: Readonly<{ directory?: string; now?: () => number; transitionCap?: number }>)`（`transitionCap` は既定 256。テスト用）
  - `export const TRANSITION_CAP = 256`

- [ ] **Step 1: 失敗するテストを書く**（`now` は固定 clock を注入）
  - `continuity of unknown session`: `{epoch:null,lastEpoch:null,last:null,evicted:0}`
  - `records ON`: `turnOn("s","b")` の後に `{epoch:1,lastEpoch:1,last:{kind:"ON",epoch:1,at:<clock>}}`
  - `records latest transition across repeated on/off`: on, off, on, off の後に `{epoch:null,lastEpoch:2,last:{kind:"OFF_EXPLICIT",epoch:2}}`
  - `off without prior on`: `turnOff("x")` の後に `{lastEpoch:null,last:{kind:"OFF_EXPLICIT",epoch:null}}`
  - `cap evicts oldest`: `transitionCap:2` で s1, s2, s3 を ON した後、`continuity("s1")` が `{last:null,lastEpoch:1,evicted:1}`（`epochCounters` は残る）
  - `lifecycle unchanged`: OFF 後の `isOn` が false、`snapshot` が null、再 ON の epoch が +1（既存テストも全件 PASS）
  - 返り値は `Object.isFrozen`
- [ ] **Step 2:** `bun run test tests/runtime/daily-advisory-session.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** `transitions: Map<string, TransitionRecord>` を追加する。記録は `delete` の後に `set` して挿入順を更新し、上限を超えたら先頭のキーを削除して `evicted++` する。`at` は `formatUtcSeconds(now())`。`turnOff` は `states.get(id)?.epoch ?? epochCounters.get(id) ?? null` を記録してから既存の `states.delete` を行う。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Daily Sessionの有界な状態遷移記録を追加"`

### Task 3: ON／STATUS／Report への識別行と継続性分類

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryCommandDeps` 38 行付近、`registerAdvisoryService` 237 行以降の `justice-on`／`justice-status`／`justice-report`）
- Modify: `src/runtime/daily-advisory-report.ts`（`formatAdvisoryReport` 752 行）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/runtime/daily-advisory-report.test.ts`

**Interfaces:**
- Consumes: Task 1 の `createInstanceIdentity`、`formatObservationLine`。Task 2 の `continuity`、`TransitionRecord`。
- Produces:
  - `AdvisoryCommandDeps` に任意項目 `instanceToken?: string; now?: () => number` を追加する（identity は `registerAdvisoryService` 内で `deps.directory` から 1 回だけ生成する）。
  - `formatAdvisoryReport(report: AdvisoryReport, observationLine?: string): string` — 2 行目の直後に挿入する。
  - `export function formatContinuity(id: InstanceIdentity, c: ContinuitySnapshot, baselineOk: boolean): readonly string[]`（`daily-advisory-commands.ts` 内）

STATUS の追加ブロック（既存の最終行 `strictAssurance=…` の後に置く）:

```text
observation: instance=… location=… session=… epoch=<n|NONE>
continuity=<CODE> instanceStartedAt=<iso> [onAt=<iso>|offAt=<iso>] lastEpoch=<n|NONE> evicted=<n>
```

CODE の判定は設計書 §4.3 の表のとおり（`ACTIVE` / `ACTIVE_BASELINE_UNAVAILABLE` / `OFF_EXPLICIT_IN_THIS_INSTANCE` / `OFF_HISTORY_EVICTED` / `NO_EPOCH_IN_THIS_INSTANCE`）。後の 2 つには、設計書 §4.3 の `note=` と `next=` の固定文をそのまま続ける。

- [ ] **Step 1: 失敗するテストを書く**（harness に `instanceToken:"1a2b3c4d"` と固定 `now` を渡す）
  - `on/status/report share observation line`: ON 応答、STATUS、Report に含まれる `observation:` 行が完全一致し、`epoch=1` である。
  - `re-on starts new epoch`: 2 回目の ON の後の STATUS が `epoch=2`。
  - `status after explicit off`: `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE`、`lastEpoch=1`、`observation: … epoch=NONE`、`note=` を含まない。
  - `status with no epoch`: `continuity=NO_EPOCH_IN_THIS_INSTANCE`、設計書の `note=`／`next=` の固定文を完全一致で含む。
  - `status after off without on`: `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE lastEpoch=NONE`。
  - `baseline unavailable`: git が UNAVAILABLE の場合に `continuity=ACTIVE_BASELINE_UNAVAILABLE`。
  - `different directory instance`: `directory` が異なる 2 つの harness で、`location=` が異なり、2 つ目の STATUS が `NO_EPOCH_IN_THIS_INSTANCE`。
  - `existing lines unchanged`: STATUS の先頭から既存の最終行（`strictAssurance=…`）までが、変更前の期待値と完全一致する（既存テストの文字列 assertion が全件 PASS）。
  - `never echoes raw session id or directory`: sessionId `ses_sk-live-XYZ`、directory `/home/user/secret` の場合に、ON／STATUS／Report の全文が `sk-live` と `/home/user` を含まない。
  - report 単体: `formatAdvisoryReport(r, "observation: x")` の 3 行目が `observation: x`。引数を省略した場合の出力は従来と完全一致する。
- [ ] **Step 2:** `bun run test tests/runtime/daily-advisory-commands.test.ts tests/runtime/daily-advisory-report.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** 実装する。identity は `registerAdvisoryService` の冒頭で生成する。STATUS／ON／Report の行生成は `try` で包み、失敗した場合は `observation: UNKNOWN` を出力する。Report では、epoch を再検証した後の `currentSnapshot?.epoch ?? null` を使う。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Daily STATUS/ON/Reportに継続性診断を追加"`

### Task 4: Delegation の診断 API

**Files:**
- Modify: `src/runtime/delegation-map-plugin.ts`
- Test: `tests/runtime/delegation-map-plugin.test.ts`

**Interfaces:**
- Produces（export）:
  - `type DelegationConfigState = "ENABLED" | "DISABLED" | "CONFIG_INVALID"`
  - `type DelegationRegistrationState = "REGISTERED" | "NOT_ATTEMPTED" | "UNSUPPORTED_PATH" | "CONTEXT_UNAVAILABLE" | "ERROR"`
  - `type PolicySkillRegistration = "ADDED" | "UNSUPPORTED" | "SOURCE_UNAVAILABLE" | "FAILED" | "NOT_ATTEMPTED"`
  - `type MapSuppression = "DISPOSED" | "SYSTEM_UNAVAILABLE" | "NO_SUBAGENT_TOOL" | "MARKER_PRESENT" | "NOT_VERIFIED_ROOT" | "CONFIG_UNAVAILABLE" | "MODEL_CONFIG_INVALID" | "AGENT_LIST_UNAVAILABLE" | "MAP_BUILD_FAILED" | "MARKER_RACE" | "ERROR"`
  - `type DelegationDiagnostics = Readonly<{ config: DelegationConfigState; registration: DelegationRegistrationState; policySkill: PolicySkillRegistration; map: Readonly<{ injected: number; suppressed: Readonly<Partial<Record<MapSuppression, number>>> }> | null; evictedSessions: number }>`
  - `DelegationMapPlugin.diagnostics(sessionId: string): DelegationDiagnostics`（凍結済み。`map` は記録がなければ null）
  - `export function formatDelegationDiagnostics(d: DelegationDiagnostics | undefined): readonly string[]` — 設計書 §5.3 の 5 行。`undefined` の場合は `["delegation: UNKNOWN"]`。`map===null` の場合は `delegation.map: map=NOT_OBSERVED_IN_THIS_INSTANCE`。抑止理由は 0 件のものを省き、enum の宣言順に `KEY:n` を `,` で連結し、すべて 0 件なら `NONE`。

抑止理由と `handle()` の早期 return の対応は、設計書 §5.3 の enum の順に `handle()` の各 return と 1 対 1 で対応させる（catch 節は `ERROR`）。Policy Skill の値は、`transform` が関数でない場合 `UNSUPPORTED`、`load()` が undefined の場合 `SOURCE_UNAVAILABLE`、`draft.add` または外側が throw した場合 `FAILED`、成功した場合 `ADDED`、設定が ENABLED でない／登録前に return した場合 `NOT_ATTEMPTED`。

- [ ] **Step 1: 失敗するテストを書く**（既存 harness を使う）
  - `OFF → config=DISABLED registration=NOT_ATTEMPTED policySkill=NOT_ATTEMPTED`、`invalid → CONFIG_INVALID`、`workspace → config=ENABLED registration=UNSUPPORTED_PATH`、`valid → REGISTERED`。
  - Skill: `skill.transform` なし → `UNSUPPORTED`、`policySkill:()=>undefined` → `SOURCE_UNAVAILABLE`、`add` が throw → `FAILED`、成功 → `ADDED`（`skillRegistered()` は従来どおり）。
  - 集計: 注入 2 回 → `injected=2`。tools に subagent がない場合 → `NO_SUBAGENT_TOOL:1`。marker あり → `MARKER_PRESENT:1`。Child Session → `NOT_VERIFIED_ROOT:1`。agent.list が throw → `ERROR:1`。
  - `evicted session reports not observed`: `maxSessions:2` で s1, s2, s3 にイベントを送った後、`diagnostics("s1").map===null` かつ `evictedSessions===1`。`formatDelegationDiagnostics` が `map=NOT_OBSERVED_IN_THIS_INSTANCE` を含む。
  - `formatDelegationDiagnostics(undefined)` は `["delegation: UNKNOWN"]`。出力に `/fixture`、sessionId の原文を含まない。
  - 既存の注入テスト（`agentListCalls` の回数を含む）が全件 PASS。
- [ ] **Step 2:** `bun run test tests/runtime/delegation-map-plugin.test.ts` → 新規テストが FAIL
- [ ] **Step 3:** 実装する。既存の `pluginState` と `state()` はそのまま維持し、`config`／`registration` は別の変数で追跡する。`registerPolicySkill` は結果の enum を返すように変更する。集計は `Map<string, {injected, suppressed}>` とし、挿入順で最古を削除する。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: Delegation Mapの最小診断を追加"`

### Task 5: STATUS への Delegation 表示と Plugin 結線

**Files:**
- Modify: `src/runtime/daily-advisory-commands.ts`（`AdvisoryCommandDeps`、`justice-status`）
- Modify: `src/opencode-v2-plugin.ts`（`registerDailyAdvisory` 260 行、setup 内の `delegation` 宣言を Advisory 登録より前に移す）
- Test: `tests/runtime/daily-advisory-commands.test.ts`、`tests/integration/opencode-v2-advisory-wiring.test.ts`

**Interfaces:**
- Consumes: Task 4 の `DelegationDiagnostics`、`formatDelegationDiagnostics`。
- Produces: `AdvisoryCommandDeps.delegationDiagnostics?: (sessionId: string) => DelegationDiagnostics | undefined`。`registerDailyAdvisory(context, adapter, strictState, delegationDiagnostics)`。

- [ ] **Step 1: 失敗するテストを書く**
  - commands: getter が値を返す場合、STATUS の末尾が `formatDelegationDiagnostics(...)` の行と一致する。getter が未指定の場合 `delegation: UNKNOWN`。
  - `status survives delegation getter failure`: getter が throw した場合も STATUS の既存行と continuity 行がそろい、Delegation 部分は `delegation: UNKNOWN` の 1 行だけになる。
  - Daily OFF の Session でも Delegation ブロックを表示する。Delegation の値は Daily の ON/OFF の前後で変化しない（独立性）。
  - wiring（integration）: `options.delegation` を有効にした Plugin で `/justice-status` に `delegation: config=ENABLED registration=REGISTERED` が含まれる。無効の場合は `config=DISABLED`。S4 の status 出力は変化しない。
- [ ] **Step 2:** `bun run test tests/runtime/daily-advisory-commands.test.ts tests/integration/opencode-v2-advisory-wiring.test.ts` → FAIL
- [ ] **Step 3:** setup で `let delegation: DelegationMapPlugin | undefined` を Advisory 登録より前に宣言し、`(id) => delegation?.diagnostics(id)` を渡す。登録順と dispose 順は変えない。
- [ ] **Step 4:** 同じコマンドを実行 → PASS
- [ ] **Step 5:** `git commit -m "feat: STATUSにDelegation診断を結線"`

### Task 6: 利用ガイド、隔離 Host 確認、最終検証

**Files:**
- Modify: `docs/usage.md`（`## Daily Advisory` 節に、`observation:`／`continuity=`／`delegation:` の読み方を表で最小限追記する。英語）
- Modify: 既存の日本語訳があれば追随する（`docs/` 配下の `*.ja.md` を確認する）

- [ ] **Step 1:** 追記内容を確定する。各 CODE の意味、「`NO_EPOCH_IN_THIS_INSTANCE` は ON していない証明ではない」、「Worktree を移動したら `location=` を比較し、移動先で `/justice-on` を実行する（過去の観測は復元されない）」、`delegation.provider=NOT_VERIFIABLE`／`subagent=NOT_OBSERVED` の意味。
- [ ] **Step 2:** devcontainer 内で `bun run test && bun run typecheck && bun run lint && bun run build` → すべて 0 errors
- [ ] **Step 3:** 隔離 OpenCode 2.5.1（合成 Repository。手順はメモリ「OpenCode V2 isolated host」に従う）で、次を Native TUI から実行し、出力を記録する: 同一 Session の ON→STATUS→REPORT（observation 行の一致）、OFF→STATUS、再 ON（epoch+1）、baseline 失敗、別 Session、instance 再生成（隔離環境内で成立する範囲）、同一 Session の Location 変更（Host で成立する場合のみ）。成立しない経路は `NOT_RUN` と記録する。
- [ ] **Step 4:** `git commit -m "docs: Daily継続性とDelegation診断の読み方を追記"`
- [ ] **Step 5: Human Owner Checkpoint で停止する。** 実施結果、`NOT_RUN` の経路、残存する制約（Policy Skill の実読込み・Subagent・Provider は未観測）を報告する。PR 作成、追加レビュー、後続 Task は自動で開始しない。
