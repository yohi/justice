# Daily Git Worktree Scope Observation 実装計画

> **Agent worker 向け:** 実装時は `superpowers:subagent-driven-development` または `superpowers:executing-plans` を使用する。各タスクは checkbox (`- [ ]`) で管理する。

**Goal:** Session 帰属、既存 Scope field、GAP の意味を変えず、Daily Advisory report に任意の Git Worktree Scope Observation を追加する。

**Architecture:** 検証済みパス差分と既に選択された Plan を入力とする Pure 診断を追加する。既存 report builder で Session 帰属とは別に Worktree 比較可能性を判定し、既存 Session/GAP 計算を保ったまま任意 v3 field を付ける。既存テキストの後に bounded な表示を追加し、TUI pager に継続見出しを認識させる。

**Tech Stack:** TypeScript、Vitest、Bun、既存 Git Snapshot port、既存 Plan parser、`compareCandidatePaths`。

**Spec:** `docs/superpowers/specs/2026-12-03-daily-worktree-scope-observation-design.md`

## 全体制約

- 基準は `v6.2.0` / `76a02afb2234471f8ef15da63bbab0191eed1da5`。
- D-WSO-01 は Approach B のみ採択。選択を再検討せず、A/C を実装しない。
- D-WSO-02: 観測単位は `GIT_WORKTREE`。foreign/other-Session activity は Worktree 比較だけを止めないが、Session 帰属は変更しない。
- `formalVerdict=UNKNOWN`、`ownerAuthorityStatus=NOT_PROVEN`、`coverageCompleteness=NOT_ESTABLISHED`、`trustLevel=OBSERVED` を維持する。
- Default OFF、Advisory Only、Daily/S4 の独立 opt-in、Strict/Production HOLD を維持する。
- D-WSO-03: GAP-02 は帰属済み Session ChangeSet を引き続き要求する。Worktree Create 差分は別情報であり、`buildGapAnalysis` に渡さない。
- D-WSO-04: Session Scope、ChangeSet Attribution、GAP-01〜05、`reasons`、GAP 5件を変更しない。`schemaVersion` は `justice-daily-advisory-report-v3` のまま。GAP-06 や schema version 変更を追加しない。
- 既存 Git Snapshot、Plan 選択/parser、安全なパス処理、`compareCandidatePaths` を再利用する。新 Git 観測機構、collector、Native adapter、永続状態、hook、opt-in を追加しない。
- `git rev-parse --show-toplevel` で既に得ている root は内部 `GitSnapshot` identity metadata としてだけ使う。表示せず、Native Workspace identity や完全隔離を主張しない。
- パス差分から Session/人、Task、操作履歴、ファイル存在、実装失敗、承認違反を推論しない。
- 既存 report text を prefix として維持し、bounded な v3 text section を追加する。RPC request/response shape と TUI page budget を維持する。
- D-WSO-05: 以下の test/verification command は計画であり、実行指示ではない。実装は別途未承認。ブランチ、commit、push、Issue/PR、merge、release、環境操作を含まない。
- 実装が別途承認された場合は repository の devcontainer と Bun command を使う。完了を主張する前に、devcontainer 内で `bun run test`、`bun run typecheck`、`bun run lint`、`bun run build` を新規実行する。lint は error 0 件を確認する。

## Review Focus

1. Foreign/重複 Session activity が Session field を unknown のままにしつつ、信頼可能な Worktree 比較を許すこと。Task 2 で検証する。
2. Worktree identity 欠落／不一致、HEAD 変更、Git unavailable/unstable、unsafe path、hash 不可ファイルで肯定比較を返さないこと。Task 2 で検証する。
3. ON 前 dirty file、削除／restore path map を baseline/current 差分としてだけ扱い、著者や操作履歴を示さないこと。Task 2 で検証する。
4. Plan なし／曖昧／不完全／解決不能／Scope なしと Plan-file 除外が既存選択契約を保つこと。Task 1–2 で検証する。
5. Create path に差分がないことを、ファイル不存在、実装失敗、GAP-02 finding にしないこと。Task 1–2 で検証する。

---

### Task 1: Pure Git Worktree Scope 診断

**Files:**
- 作成: `src/core/daily-advisory/worktree-scope.ts`
- Test: `tests/core/daily-advisory/worktree-scope.test.ts`

**Interfaces:**
- 使用: `src/core/daily-advisory/classify.ts` の `PlanStructure`、`src/core/s1c/path-rules.ts` の `compareCandidatePaths`。
- 提供:

```ts
export type WorktreeObservationReasonCode =
  | "PLAN_UNAVAILABLE" | "PLAN_AMBIGUOUS" | "PLAN_INCOMPLETE" | "PLAN_UNRESOLVED"
  | "PLAN_SCOPE_UNAVAILABLE" | "PLAN_STRUCTURE_UNAVAILABLE" | "NO_CREATE_DECLARATIONS"
  | "BASELINE_UNAVAILABLE" | "GIT_UNAVAILABLE" | "HEAD_CHANGED"
  | "UNSAFE_PATH_DROPPED" | "UNHASHABLE_PATH" | "CHANGESET_INVALID"
  | "WORKTREE_IDENTITY_UNAVAILABLE" | "WORKTREE_MISMATCH";

export type WorktreePlanStatus =
  | "SINGLE" | "NONE" | "AMBIGUOUS" | "INCOMPLETE" | "UNRESOLVED";

export type WorktreeGitDelta =
  | Readonly<{ state: "AVAILABLE"; touchedPaths: readonly string[] }>
  | Readonly<{ state: "UNKNOWN"; reasonCode: WorktreeObservationReasonCode }>;

export type WorktreeScopeResult =
  | Readonly<{
      state: "EVALUATED";
      comparison: "WITHIN_SCOPE" | "OUTSIDE_SCOPE" | "NO_DELTA_OBSERVED";
      changedPathCount: number;
      outsidePaths?: readonly string[];
      outsidePathsOmitted?: number;
    }>
  | Readonly<{
      state: "UNKNOWN" | "NOT_EVALUATED";
      comparison: "UNKNOWN";
      reasonCode: WorktreeObservationReasonCode;
    }>;

export type WorktreeCreateEvidence =
  | Readonly<{
      state: "EVALUATED";
      deltaObservedPaths: readonly string[];
      deltaObservedPathsOmitted: number;
      noDeltaObservedPaths: readonly string[];
      noDeltaObservedPathsOmitted: number;
    }>
  | Readonly<{
      state: "UNKNOWN" | "NOT_EVALUATED";
      reasonCode: WorktreeObservationReasonCode;
    }>;

export type GitWorktreeScopeObservation = Readonly<{
  observationUnit: "GIT_WORKTREE";
  scope: WorktreeScopeResult;
  createEvidence: WorktreeCreateEvidence;
}>;

export function buildGitWorktreeScopeObservation(input: Readonly<{
  planStatus: WorktreePlanStatus;
  planPath?: string;
  planScope: readonly string[] | null;
  planStructure: PlanStructure | null;
  git: WorktreeGitDelta;
}>): GitWorktreeScopeObservation;
```

- [ ] **Step 1: 失敗する Pure-core test を書く**
  - `compares a non-empty safe delta with the selected Plan Scope`: Scope 内 path は `EVALUATED/WITHIN_SCOPE`、Scope 外 path は `EVALUATED/OUTSIDE_SCOPE` と bounded な相対パスになる。
  - `excludes the selected Plan document from the Scope delta`: Plan path は件数にも Scope 外出力にも含まれない。
  - `reports an empty delta without claiming within-scope work`: 空差分は `EVALUATED/NO_DELTA_OBSERVED` となり `WITHIN_SCOPE` にしない。
  - `partitions Create paths into delta observed and no delta observed`: 評価時に2つの path list は重複せず、宣言を網羅する。
  - `does not describe a Create path with no delta as absent or incomplete`: 出力に不存在／失敗の判定がない。
  - `does not evaluate a missing or unusable Plan`: `NONE` は `NOT_EVALUATED`。曖昧／不完全／解決不能状態は肯定結果にならず、固定 reason を使う。
  - `does not evaluate Scope without a usable Plan Scope or Create evidence without a parsed structure`: 別々の固定 reason を使う。
  - `bounds path samples and reports omitted counts`: 各 bounded list は最大5件で、省略数が正確。
- [ ] **Step 2: 対象 test を実行して失敗を確認**

実行: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/worktree-scope.test.ts`
期待値: module／diagnostic がまだないため FAIL。

- [ ] **Step 3: `buildGitWorktreeScopeObservation` を実装**

`src/core/daily-advisory/worktree-scope.ts` に contract を実装する。`compareCandidatePaths` を再利用し、Scope 比較からだけ `planPath` を除外する。Create evidence は宣言パスと `touchedPaths` の一致を調べ、パス差分への所属だけを記述する。表示上限は各 list 5件とし、省略数を返す。runtime/Native API や GAP-02 builder を import しない。

- [ ] **Step 4: 対象と隣接 Pure-core test を実行**

実行: `devcontainer exec --workspace-folder . bunx vitest run tests/core/daily-advisory/worktree-scope.test.ts tests/core/daily-advisory/gap.test.ts`
期待値: PASS。既存の GAP 5件の動作は不変。

---

### Task 2: 独立 Git 比較可能性と report field

**Files:**
- 変更: `src/runtime/daily-advisory-report.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`
- Test: `tests/real-fs/daily-advisory-git-reasons.test.ts`（既観測 root metadata の実ファイル assertion が必要な場合のみ）

**Interfaces:**
- 使用: Task 1 の `buildGitWorktreeScopeObservation`、`WorktreePlanStatus`、`WorktreeGitDelta`、`GitWorktreeScopeObservation`。
- 提供: `AdvisoryReport.gitWorktreeScope?: GitWorktreeScopeObservation`。成功した `GitSnapshot` に内部用 optional `worktreeRoot?: string` を追加。

- [ ] **Step 1: 失敗する report test を書く**
  - `evaluates Worktree Scope when Session attribution is unknown but Git is comparable`: `foreignActivity` と `otherOnSessions` を発生させ、Worktree は評価される一方 `report.scope` と `changeSet.attribution` は `UNKNOWN` のまま。
  - 同じテスト群で通常帰属済みの Plan 内差分、および `foreignActivity`／`otherOnSessions` を個別に発生させた場合も確認し、W01/W04/W05 を網羅する。
  - `keeps existing Session Scope, ChangeSet, GAP entries, reasons and boundary fields unchanged`: 既存期待値に対して `scope`、`changeSet`、`reasons`、固定4値、schemaVersion v3、`gap.length === 5` を確認。
  - `reports an outside Worktree path without turning it into an authorization claim`: bounded path と advisory-only の意味を assertion。
  - `returns Worktree UNKNOWN for unavailable baseline/current Snapshot, changed HEAD, unsafe dropped path, unhashable path and invalid delta`。
  - `returns Worktree UNKNOWN for missing or mismatched worktree root identity`: observation に絶対 root を含めない。
  - `keeps pre-ON dirty paths and deletion/rename-like/restore paths as deltas only`: ON 前から変わらない内容は差分なし。hash 変化／消失や既存 path-map の変化は差分になり得るが、著者・時刻・操作種別を意味しない。
  - `keeps GAP-02 UNKNOWN when Session attribution is unknown while reporting separate Create-path deltas`: 新 Create 結果が GAP 分析へ渡らないことを確認。
  - `omits gitWorktreeScope when there is no active epoch`。
  - 既存 command/integration lifecycle test で OFF、再 ON、Session 終了、superseded report 後に古い Worktree 結果を再利用しないことを確認する。
- [ ] **Step 2: 対象 test を実行して失敗を確認**

実行: `devcontainer exec --workspace-folder . bunx vitest run tests/runtime/daily-advisory-report.test.ts`
期待値: optional field と独立 comparator がないため FAIL。

- [ ] **Step 3: 成功 Git Snapshot に内部 Worktree identity を追加**

`createAdvisoryGitPort.snapshot` で既に解決済みの `top` を `OK` Snapshot の `worktreeRoot` に含める。Git command や filesystem probe は追加しない。`narrowBaseline` で有効な絶対 root string のみ保持する。既存 mock/legacy Snapshot 向けに field は optional のままとし、どちらかの identity がない場合は Worktree 診断を `WORKTREE_IDENTITY_UNAVAILABLE` にする。`sameGitSnapshot` と既存 Session 帰属計算は変更しない。

- [ ] **Step 4: 独立比較可能性を導出し optional field を設定**

`buildAdvisoryReport` では既存 Session `attributable` 計算をそのまま保つ。narrowed baseline と現在 Snapshot から別の Worktree delta gate を導く。両方 `OK`、HEAD 一致、unsafe-dropped path なし、hash 不可 path marker なし、検証済み path delta、妥当な Worktree root の一致を要求する。`foreignActivity`／`otherOnSessions` をこの gate に含めない。検証済み path set と既選択 Plan 情報を Task 1 builder に渡す。`buildGapAnalysis` の入力や既存 report field は変更しない。

- [ ] **Step 5: 対象と隣接 report/commands test を実行**

実行: `devcontainer exec --workspace-folder . bunx vitest run tests/runtime/daily-advisory-report.test.ts tests/runtime/daily-advisory-commands.test.ts tests/real-fs/daily-advisory-git-reasons.test.ts`
期待値: PASS。既存 attribution、Plan 選択、Snapshot failure reason、lifecycle test は不変。

---

### Task 3: 互換性を保った report text 追加と TUI paging

**Files:**
- 変更: `src/runtime/daily-advisory-report.ts`
- 変更: `src/runtime/advisory-tui.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`
- Test: `tests/runtime/advisory-tui.test.ts`
- Test: `tests/integration/opencode-v2-daily-advisory.test.ts`

**Interfaces:**
- 使用: Task 2 の `AdvisoryReport.gitWorktreeScope`。
- 提供: 末尾に追加する `[GIT-WORKTREE-SCOPE]` セクション。RPC `{outcome, text}` response と既存 TUI command 動作は不変。

- [ ] **Step 1: format、pagination、RPC 経路の失敗 test を書く**
  - `appends the Worktree section after the existing report text`: `reasons=` を含む従来出力が正確な prefix である。
  - `formats observed delta, no delta, and unknown comparison as distinct states`: 固定文言がファイル不存在、Task 失敗、承認違反を主張しない。
  - `does not attribute observed paths to a Session, Task, Agent or person`: 表示に変更主体の推定・帰属がない。
  - `does not render absolute worktree roots`: 出力は bounded な相対パスだけ。
  - `paginates Worktree continuation lines without loss`: 長い path list が複数ページに分かれ、継続見出し `[GIT-WORKTREE-SCOPE] (cont.)` が付き、全 entry と省略数が既存 page budget 内で表示される。
  - `returns the appended section through the existing justice-report RPC text`: RPC shape、prompt、synthetic message を変えない。
- [ ] **Step 2: 対象 test を実行して失敗を確認**

実行: `devcontainer exec --workspace-folder . bunx vitest run tests/runtime/daily-advisory-report.test.ts tests/runtime/advisory-tui.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`
期待値: 実装前のため新しい format/pager assertion が FAIL。

- [ ] **Step 3: bounded section を追加**

`formatAdvisoryReport` で既存 `reasons=` 行の後に optional section を追加し、従来 report text をそのまま prefix として保つ。固定 state/comparison 値、件数、各 list 最大5件の安全な相対パスと省略数を表示する。`worktreeRoot` は表示しない。

- [ ] **Step 4: pager の継続見出し認識を拡張**

`paginateForDialog` で既存 GAP heading に加え `[GIT-WORKTREE-SCOPE]` を継続見出し対象とする。推定行数 6–30 の既存予算、長行分割、既存 report block の paging を維持する。

- [ ] **Step 5: 対象 test と全体 verification を実行**

実行:

```bash
devcontainer exec --workspace-folder . bunx vitest run tests/runtime/daily-advisory-report.test.ts tests/runtime/advisory-tui.test.ts tests/integration/opencode-v2-daily-advisory.test.ts
devcontainer exec --workspace-folder . bun run test
devcontainer exec --workspace-folder . bun run typecheck
devcontainer exec --workspace-folder . bun run lint
devcontainer exec --workspace-folder . bun run build
```

期待値: 対象 test と全体 check が pass し、lint error は 0 件。4つの保証値、schema v3、GAP 5件、RPC shape、OFF/re-ON 動作が不変であることも確認する。

---

## 完了境界

この計画は設計資料であり、実装承認ではない。Human Owner が実装を別途承認するまで source/test の手順を実行しない。commit、branch、Issue/PR 操作、merge、release、環境変更は計画に含まない。
