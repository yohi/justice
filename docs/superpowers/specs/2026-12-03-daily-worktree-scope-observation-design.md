# Daily Git Worktree Scope Observation 設計

状態: **D-WSO-01–05 採択済み。設計完了。実装は未承認。**
基準: Justice `v6.2.0` / `76a02afb2234471f8ef15da63bbab0191eed1da5`
関連: Issue #413、現行 Daily Advisory report v3、GAP-03/04 設計

## 1. 目的

Daily Advisory の実行中に観測した Git パス差分を、特定された Plan Scope と比較する。差分を要求元 Session に帰属できない場合も、Git Worktree 上で観測された範囲の情報として独立して提示する。

新しい信号は **Git Worktree Scope Observation** とする。同じ観測対象 Worktree 内のパス情報を記述するだけであり、変更を行った Session、Task、Agent、人、または承認を特定しない。

この文書は採択済みの方針と実装設計を記録する。製品コード・テストコードの変更、ブランチ作成、コミット、push、Issue/PR 作業、ランタイム変更、リリースを承認するものではない。

## 2. 採択済みの決定

| 決定 | 制約 |
|---|---|
| D-WSO-01 | Approach B — Separate Workspace Signal を採択。A/C は採択しない。 |
| D-WSO-02 | 観測単位は `GIT_WORKTREE`。既存の Session Scope と Session 帰属の意味は変更しない。 |
| D-WSO-03 | GAP-02 は引き続き Session ChangeSet の帰属を必要とする。Create パスの差分観測は別の助言情報とし、GAP-02 に渡さない。 |
| D-WSO-04 | report schema v3 に任意フィールドを追加する方式を優先する。GAP は既存の5件を維持し、GAP-06 や未承認の schema-version 変更を追加しない。 |
| D-WSO-05 | 今回の作業範囲は Design と Implementation Plan の作成まで。製品・テストソースの変更は未承認。 |

## 3. 不変条件と対象外

- `formalVerdict=UNKNOWN`、`ownerAuthorityStatus=NOT_PROVEN`、`coverageCompleteness=NOT_ESTABLISHED`、`trustLevel=OBSERVED` を維持する。
- Default OFF、Advisory Only を維持する。信号は既存の明示的な Daily ON epoch 内だけで利用し、追加 opt-in、常時観測、hook、collector、永続化、polling、新しい Native API は導入しない。
- Daily Advisory と S4 の opt-in は独立したままにする。Strict E1/E2/E3 と Production は HOLD のまま。
- Session Scope、ChangeSet Attribution、GAP-01/02/03/04/05 の既存フィールド、分類、reason code、意味を変更しない。
- Worktree のパス差分は著者情報でも操作履歴でもない。どの Session／人が変更したか、作成・変更・削除のどれか、個別の書込み時刻を推論しない。
- Plan Scope 外という観測は Owner 承認への違反を意味しない。差分がないことは、実行・実装がなかったことや Task 完了を意味しない。
- Native Workspace Location、Workspace の完全な隔離、完全なファイル／Workspace coverage を主張しない。既存 Git Snapshot が安全に扱えるパスだけが対象である。
- 絶対パスの root、Git hash、ファイル内容、raw error、新たな Session／Workspace identity 情報を report に保存・表示しない。

## 4. 既存フローと分離点

`/justice-on` は Git Snapshot を取得・確認し、要求元 Session の epoch baseline とする。`/justice-report` は現在の Snapshot を取得し、report 作成中に epoch が変わっていないことを確認し、一意な候補 Plan を選択・読込みした後、`buildAdvisoryReport` を呼ぶ。

現行 report は baseline と現在のパス map から `touched` を求める。`foreignActivity`、`otherOnSessions`、baseline/Git の失敗、HEAD 変更、安全でないパス、hash 不可ファイル、または ChangeSet 不正により Session 帰属が `UNKNOWN` になり得る。Session Scope は Session 帰属が有効な場合だけ比較する。GAP-02 はさらに帰属済み ChangeSet を必要とし、Plan の `Create:` 宣言パスだけを確認する。

新しい評価は Session 帰属と独立した Git 比較可能性ゲートを持つ。

| 条件 | 既存 Session 帰属 | Git Worktree 観測 |
|---|---|---|
| `foreignActivity` | `UNKNOWN` のまま | これだけでは比較を止めない |
| `otherOnSessions` | 他 Session が OFF になった後も含め `UNKNOWN` のまま | これだけでは比較を止めない |
| Git baseline／現在 Snapshot が利用不可、または baseline を絞り込めない | 既存動作を維持 | `UNKNOWN` |
| baseline と現在の HEAD が異なる | 既存動作（`UNKNOWN`）を維持 | `UNKNOWN` |
| 安全でないパスの破棄、hash 不可パス、ChangeSet 検証失敗 | 既存動作（`UNKNOWN`）を維持 | 部分パス集合を比較せず `UNKNOWN` |
| baseline／現在の Worktree identity が欠落または不一致 | Session フィールドの既存意味を維持 | 新信号は `UNKNOWN` |
| Snapshot が安定し、パス集合が安全・完全で identity も一致 | 既存 Session ゲートは別途適用 | Session 帰属に関係なく比較可能 |
| Plan がない／曖昧／不完全／解決不能／利用可能な Scope がない | 既存 Plan/GAP 動作を維持 | Scope 比較は `NOT_EVALUATED` または `UNKNOWN`。代替 Plan を選ばない |

既存の `attributable` ゲートを無効化・緩和してはならない。Worktree 比較可能性を独立して判定し、独立に検証済みの Git 差分だけを新しい Pure 診断に渡す。

### 4.1 Git Worktree identity

`createAdvisoryGitPort.snapshot()` は既に `git rev-parse --show-toplevel` を実行し、その root を Snapshot に使っている。この既観測の絶対パスを、内部の `GitSnapshot.worktreeRoot` metadata として保持し、freeze 済み epoch baseline を narrow する際にも維持する。表示はしない。

新 evaluator は両方の root が有効な絶対パスで、完全一致することを要求する。欠落・不正なら `WORKTREE_IDENTITY_UNAVAILABLE`、不一致なら `WORKTREE_MISMATCH` とする。通常の別 Worktree root を区別するための限定的なパス同一性確認であり、Native Workspace identity や完全隔離の証明ではない。新しい Git コマンドや filesystem identity probe は追加しない。

`sameGitSnapshot` と既存 Session 帰属計算は変更しない。`computeTouchedPaths` は引き続き既存の差分関数とし、独立した比較可能性チェックを通過した場合だけ新診断に渡す。

## 5. 追加する report contract

`AdvisoryReport` に任意の `gitWorktreeScope` フィールドを追加する。active epoch がない場合（`snapshot === null`）はフィールドを省略する。active epoch がある場合は、片方または両方の結果が評価不能でもフィールドを返し、比較不能と機能未提供を混同させない。

```ts
export type WorktreeObservationReasonCode =
  | "PLAN_UNAVAILABLE"
  | "PLAN_AMBIGUOUS"
  | "PLAN_INCOMPLETE"
  | "PLAN_UNRESOLVED"
  | "PLAN_SCOPE_UNAVAILABLE"
  | "PLAN_STRUCTURE_UNAVAILABLE"
  | "NO_CREATE_DECLARATIONS"
  | "BASELINE_UNAVAILABLE"
  | "GIT_UNAVAILABLE"
  | "HEAD_CHANGED"
  | "UNSAFE_PATH_DROPPED"
  | "UNHASHABLE_PATH"
  | "CHANGESET_INVALID"
  | "WORKTREE_IDENTITY_UNAVAILABLE"
  | "WORKTREE_MISMATCH";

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

// AdvisoryReport に追加するフィールドのみ:
gitWorktreeScope?: GitWorktreeScopeObservation;
```

実装前に内部名を調整する場合も、この contract と Owner 採択済みの意味は維持する。新しい `GapClassification`、`AdvisoryReason`、GAP エントリは追加しない。

### 5.1 Scope 結果の規則

1. 既存の一意に選択された Plan とその解析済み Scope だけを使用する。新しい情報源から Plan を推測・選択しない。`compareCandidatePaths` を再利用する。
2. Scope との比較から、選択された Plan 文書自体を除外する。現行 Session Scope と同じ扱いにする。
3. 比較可能な非空差分がすべて Scope 内なら `EVALUATED / WITHIN_SCOPE`、Scope 外パスがあれば `EVALUATED / OUTSIDE_SCOPE`。
4. 安定した比較可能な差分ゼロは `WITHIN_SCOPE` ではなく `EVALUATED / NO_DELTA_OBSERVED` とする。空集合を作業実施や完了の証拠にしない。
5. Plan がない場合は `NOT_EVALUATED / PLAN_UNAVAILABLE`。曖昧・不完全・解決不能な Plan は固有 reason 付き `UNKNOWN`。一意な Plan に利用可能な Scope がない場合は `NOT_EVALUATED / PLAN_SCOPE_UNAVAILABLE`。
6. Git 比較可能性の失敗は固定 reason 付き `UNKNOWN` とする。部分パス集合から肯定結果を返さない。

`changedPathCount` は、Plan 文書自体を除外した後に Scope 比較へ渡したパス数。`outsidePaths` は相対パス最大5件とし、残りは省略数で示す。絶対 root、hash、ファイル内容は表示しない。

### 5.2 Create パスに関する独立した差分助言

一意な Plan に解析済み `Create:` リストがあり、Git 比較が信頼可能な場合、既存の `touched` パス集合に対する一致で宣言パスを分類する。

- `deltaObservedPaths`: baseline と現在 Snapshot の間で、その宣言パスにパス差分が観測された。
- `noDeltaObservedPaths`: その宣言パスについてパス差分が観測されなかった。
- 比較不能ならパス分類を返さず、固定 reason 付き `UNKNOWN` または `NOT_EVALUATED` とする。
- `Create:` 宣言がない場合は `NOT_EVALUATED / NO_CREATE_DECLARATIONS`。

各リストは相対パス最大5件とし、リストごとに省略数を返す。差分はパス単位のみである。Snapshot のパス/hash 比較から、ファイル作成、現在の存在、変更操作、実行者、時刻は証明できない。差分なしはファイルが以前から変更なしで存在した、観測対象集合に含まれなかった等を含み得るため、欠陥を意味しない。

この情報は `gitWorktreeScope.createEvidence` にだけ属する。`buildGapAnalysis` に渡さず、GAP-02 を変更しない。`EVIDENCE_MISSING`、`CREATE_EVIDENCE_NOT_OBSERVED` 等の既存 GAP-02 分類も使わない。

## 6. Report、RPC、TUI、schema 互換性

- `schemaVersion` は `justice-daily-advisory-report-v3` のまま。GAP 5件と全値を維持し、GAP-06 を追加しない。
- 新フィールドは任意かつ加算的とする。現行リポジトリ内の経路では report を作成後テキストに整形し、Daily RPC は `{outcome, text}` を返し、TUI は report object を解析せずテキストをページ分割する。この経路内で report の完全一致 shape validator は見つかっていないが、全外部 consumer との互換性を保証するものではない。
- 既存の整形済みテキストを byte-for-byte の prefix として維持し、現在の `reasons=` 行の後に `[GIT-WORKTREE-SCOPE]` セクションを1つ追加する。Git パス差分の観測であり、Session/Task/Agent の著者情報、ファイル存在、承認、verdict ではないことを明示する。
- 固定 state/comparison 値と安全な相対パスだけを出す。任意 error や絶対 Worktree root を表示しない。
- `paginateForDialog` の継続見出し判定に `[GIT-WORKTREE-SCOPE]` を追加する。既存の推定行数 6–30 のページ予算とテキスト分割を維持する。継続ページを含む長文をテストする。
- RPC request/response shape を変えない。tool/command、prompt/synthetic message、TUI の実行動作を追加・変更しない。
- schema version 変更は未承認。実装時にリポジトリ内で具体的な完全一致 shape 互換性の問題が見つかったら停止し、影響と最小案を Owner に提示する。外部 consumer 全体の監査に広げない。

## 7. Lifecycle、パス安全性、観測限界

- 既存の active Daily epoch がある場合のみ、その epoch の baseline を使って信号を計算する。OFF で epoch は破棄され、再 ON は新しい baseline/epoch を作る。既存の epoch 確認後に古い・stale な結果を提示しない。
- `otherOnSessions` と `foreignActivity` は現状どおり Session 帰属に sticky に影響する。独立比較はそれらを解除・書換えしない。
- 既存 `GitSnapshot`、`computeTouchedPaths`／パス map 差分、Plan の選択・読込み、Plan parser、安全な相対パス、`compareCandidatePaths` を再利用する。Git watcher、collector、永続化、Native adapter は追加しない。
- 既存 Git の上限と失敗動作を維持する。Snapshot unavailable/unstable/timeout、HEAD 変更、安全でないパスの破棄、hash 不可パス、ChangeSet 不正、Worktree root 不一致の場合は肯定的な Worktree 比較を返さない。
- 対象集合は2時点の Git 可視パスに限られる。ON 前 dirty path が baseline/current で同じ hash なら差分ではない。hash の変化や消失はパス差分だが、操作がいつ・誰によって起きたかは示さない。
- Add/Delete/Modify/Rename/restore の操作履歴は再構成しない。現行 path-map 差分は削除済みパスを含む変更パスを示せるが、操作の種類は証明できない。Rename を確認済み Rename として扱わない。
- Worktree root は内部比較 metadata のみ。root path の完全一致は Workspace isolation や Native Workspace Location を主張しない。

## 8. W01–W15 ケース表

以下は必要な振る舞いの coverage であり、15個の独立テストを要求しない。複数ケースを1つの焦点の明確なテストで証明してよい。

| ID | 必要な振る舞い | 検証案 |
|---|---|---|
| W01 | 単一 Session の Plan 内差分では Worktree 比較が評価され、既存 Session 診断は変わらない。 | 両方の結果を確認する report builder test。 |
| W02 | Session 帰属が `UNKNOWN` でも Plan 内差分で Worktree 結果は評価可能。Session 帰属は unknown のまま。 | 信頼可能な Git Snapshot と強制 unknown 帰属を使う report test。 |
| W03 | Session 帰属 `UNKNOWN` の Plan 外差分を Worktree が示す。承認違反とは主張しない。 | report と整形テキストの test。 |
| W04 | `FOREIGN_ACTIVITY` は Session 帰属を unknown に保つが、それだけでは Worktree 比較を止めない。 | W02 と同じ report test 群。 |
| W05 | `OTHER_SESSION_ON` は Session 帰属を unknown に保つが、それだけでは Worktree 比較を止めない。 | W02 と同じ report test 群。sticky state の既存回帰テストも維持。 |
| W06 | 複数 Session または人の変更が安定した Worktree 差分に含まれ得る。パスのみを出し変更者 identity は出さない。 | report text と no-actor contract の assertion。 |
| W07 | Plan なし／曖昧／不完全／解決不能、または Scope 利用不可で肯定的 Scope 比較を出さない。 | Core Plan state test と既存 Plan 選択回帰テスト。 |
| W08 | Git baseline 欠落・不正時に Worktree は `UNKNOWN`。 | report builder の baseline failure test。 |
| W09 | 現在 Snapshot の失敗・不安定・timeout 時に Worktree は `UNKNOWN`。 | 既存 Git failure seam と report test。 |
| W10 | ON 前 dirty path が変更なしなら ON epoch 差分に含めない。hash 変更は baseline/current 差分に限り、変更者・時刻を示さない。 | 既存 pre-ON dirty report test を拡張。 |
| W11 | Create 宣言を差分観測／差分未観測／比較不能に分け、欠如・省略・失敗・承認に関する主張をしない。 | Pure-core/report test。GAP-02 不変も確認。 |
| W12 | 選択された Plan 文書を Scope 比較から除外し、既存 Plan 選択・読込み契約を維持する。 | Plan path 除外 report test と既存 command Plan 選択 test。 |
| W13 | 削除、Rename 風の path 変化、restore が baseline/current path map の差分として現れた場合、path 差分としてだけ示し操作を推論しない。 | 既存 Git/path-delta test と report assertion。 |
| W14 | baseline/current の Worktree identity 不一致・欠落は比較できない。 | root identity が異なる／ない report builder test。 |
| W15 | OFF、再 ON、Session 終了、stale report で epoch 境界を維持し、過去の信号を再利用しない。 | 既存 turn-off/re-on/superseded-report test。snapshot null 時にフィールドがないことも確認。 |

## 9. 受け入れ条件

1. active Daily report は Session 帰属に依存しない任意の `gitWorktreeScope` を返し、epoch が null なら省略する。
2. Git 比較可能かつ一意な Plan があれば、Session 帰属が `UNKNOWN` でも within-scope、outside-scope、no-delta-observed を返せる。
3. Session Scope、ChangeSet Attribution、`reasons`、GAP-01〜05、固定保証値、GAP 5件を変更しない。
4. Session 帰属が unknown の場合、GAP-02 は引き続き `UNKNOWN`。独立 Create 差分を GAP 分析に渡さない。
5. W07–W09/W14 の比較失敗はすべて `UNKNOWN` または `NOT_EVALUATED` に fail-closed し、肯定結果を返さない。
6. Create パス出力は差分観測・差分未観測・比較不能を区別するが、ファイル存在、作成成功、実装失敗、Task 失敗、承認に関する主張をしない。
7. report schema v3、GAP-06 なし、既存テキストの prefix、RPC shape、TUI の有界 pagination を維持する。
8. Native Workspace、完全 coverage、Workspace isolation、著者情報、権限に関する主張を追加しない。

## 10. 実装境界とチェックポイント

Implementation Plan は Pure 診断、既存 Git Snapshot metadata/report builder/formatter、TUI pager、焦点を絞ったテストの変更を計画できるが、その実行を承認しない。

作業は Design と Implementation Plan の作成、および静的な整合性確認で終了する。この Design は実装、テスト実行、ブランチ、コミット、push、Issue/PR 更新、環境変更、追加 Native capability spike、レビュー手順、merge、release を承認しない。
