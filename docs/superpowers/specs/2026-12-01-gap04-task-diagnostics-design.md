# GAP-04 Task 別診断 / GAP-03 AC 宣言診断 設計

Issue #413（全体 #388）。基準は master `397f3710`、対象 Host は OpenCode V2.3.2。
Daily Advisory の保証境界（`formalVerdict=UNKNOWN` / `ownerAuthorityStatus=NOT_PROVEN` /
`coverageCompleteness=NOT_ESTABLISHED` / `trustLevel=OBSERVED`）は変更しません。

## 1. 目的と範囲

Superpowers 標準の Plan（`### Task N` 見出し、`Files:` 配下の `Create:` / `Modify:` / `Test:`、チェックボックス）から、
追加の記述規約なしで Task 単位の参考情報を Daily Advisory report に出します。

- 主対象: GAP-04（Plan / progress）。Task ごとの宣言と、ChangeSet との文字列一致を並べて表示する。
- 限定対応: GAP-03（AC evidence）。任意の AC-ID が Plan にある場合だけ、AC の宣言と宣言上の関連付けを表示する。
- 延期: GAP-05 全般、テスト対象パスの保持、実行証拠との相関（後述の Backlog）。

## 2. 設計判断

1. 既存の `extractPlanStructure` / `extractPlanScope` と GAP-01 / GAP-02、Plan 特定ゲートの契約は変更しない。
   変更するのは scope 行 1 行の解析を `parseScopeLine` として切り出す内部リファクタだけで、挙動は同一とする。
2. Task 解析は新規の Pure 関数 `extractPlanTasks`（`src/core/daily-advisory/plan-tasks.ts`）とする。
3. GAP エントリは 5 件固定、`GapClassification` と `reasonCode` の既存文字列契約を維持し、新規 Enum は作らない。
   `GapEntry` に任意の `details?: readonly string[]` を 1 つだけ足す。report の `schemaVersion` は変更しない（任意フィールドの追加のみ）。
4. 新規の観測・保持・永続化は行わない。入力は Plan 本文、既存の ChangeSet、既存のセッション観測だけである。

## 3. Plan 解析（`extractPlanTasks`）

- コードフェンス（` ``` ` / `~~~`）の内側は、見出し・scope 行・チェックボックス・AC のいずれも無視する。
- Task 見出しは `##`〜`####` の `Task <数字>` で始まる行。Task の区間は、同じ深さ以下の次の見出しまで。
- 区間内の scope 行を Task に割り当てる。同一 Task 内の同一パスは 1 件として数える。
  不正な scope 行を含む Task は `scope=UNKNOWN`（その Task の宣言は未確定）とし、他の Task には影響させない。
  scope 行が無い Task は `scope=NONE`。
- 区間内のチェックボックスは `DECLARED` の件数（総数 / チェック済み）として数える。AC 区間内の行は数えない。
- AC は、既存と同じ見出し規則で判定した AC 区間内の `AC-<数字>` で始まる項目から ID だけを取る。
  Task 見出し自体は AC 区間の開始とみなさない。AC の所属は、その行を含む Task 区間（無ければ不明）とする。
  同じ ID が複数回現れる場合は全件を `duplicate` とし、推測で解決しない。
- 宣言上の関連付け: AC 行に直接書かれたバッククォート内のパスが、所属 Task の `Test:` 宣言と一致した場合だけ
  `linkedTests` とする。所属不明の AC は関連付けを判定しない。
- 表示用の Task タイトルは安全な文字に制限し、40 文字で切る。AC の本文や Plan 本文は転記しない。

## 4. 診断

### GAP-04（`NOT_EVALUATED` / `TASK_BOUNDARY_UNKNOWN` を維持）

Plan が 1 件に特定でき、Task が 1 つ以上ある場合に `details` を出す。最大 8 Task、超過は `(+N more tasks)`。

```text
Task 2 "title": declared=4 (shared=1) changed=2/3 steps(DECLARED)=2/5
```

- `declared`: Task の宣言パス（重複除外）。`shared`: 他の Task も宣言しているパスの数。
- `changed`: shared を除いた宣言パスのうち、ChangeSet に文字列一致したもの / shared を除いた宣言数。
  ChangeSet の帰属が `UNKNOWN` のときは `changed=UNKNOWN`。帰属が `ATTRIBUTED` で `touched` が空なら、比較可能な変更なしとして `0/N`。
- `scope=UNKNOWN` の Task は `declared=UNKNOWN`、`scope=NONE` は `declared=none`。
- 「変更なし」を未実施、「全変更」を完了、チェックボックスを実際の完了と解釈しない。変更を Task に帰属させない。
  これを fixed の advisory 文で示す。

### GAP-03（限定）

- AC-ID が無い Plan は、現行の出力を一切変えない。
- AC-ID がある Plan では、既存の判定結果（classification / reasonCode）を維持したまま、`details` に AC ごとの宣言情報を足す。
  既存の判定が `NOT_EVALUATED` / `AC_TEST_LINK_NOT_ESTABLISHED` の場合に限り、reasonCode を次の優先順で置き換える。
  1. `AC_ID_AMBIGUOUS`: ID の重複、または所属 Task が不明な AC がある。
  2. `AC_TEST_LINK_UNKNOWN`: 宣言上の関連付けが無い AC がある。
  3. 変更なし（全 AC に宣言上の関連付けがある場合）。
- `details` の例（最大 8 AC、超過は `(+N more ACs)`。曖昧、関連付けなし、関連付けありの順）:
- 宣言済み Test の `testFileChanged` は ChangeSet の帰属が `UNKNOWN` なら `UNKNOWN`、帰属済みで `touched` が空なら `NO`。

```text
AC-2 (Task 2): link=DECLARED tests/a.test.ts testFileChanged=YES
AC-3 (Task 2): link=NONE candidates=tests/a.test.ts, tests/b.test.ts
AC-4 (Task unknown): ambiguous=TASK_UNKNOWN
```

- `AC_EVIDENCE_OBSERVED` は発行しない。実行証拠の欠落も確定しない。
  Test ファイルの変更は実行の証明ではなく、関連付けは Test 内容が AC を検証している証明ではない。

## 5. データフロー

```text
Plan text ─► extractPlanTasks (Pure) ─► readScope(runtime) ─► PlanSelection.tasks
                                                          └► buildAdvisoryReport(planTasks)
ChangeSet(touched, attribution) ─────────────────────────────┘      └► buildGapAnalysis(tasks)
                                                                         └► formatAdvisoryReport(details)
```

Plan 特定ゲート（単一の Plan と、既存の scope 解析の成立）が成立しない場合は、従来どおり診断不能である。
Pure Core が不正な Task だけを `UNKNOWN` にできることと、Runtime で他 Task を表示できることは別である。

## 6. Acceptance Criteria

| ID | 内容 | 検証 |
| --- | --- | --- |
| A1 | 標準形式の Plan で Task 別の宣言数・変更数・DECLARED の Step 数が出る | core |
| A2 | 不正な Task だけが `declared=UNKNOWN` になり、他 Task は解析される（Pure Core） | core |
| A2r | scope を認識できない Plan では、従来どおり GAP-04 に Task 別情報が出ない（Runtime ゲート維持） | report |
| A3 | 未変更・一部変更・全変更のいずれも、未実施・完了の語で判定しない | core |
| A4 | 9 件以上の Task で先頭 8 件と超過件数が出る | core |
| A5 | チェックボックスは常に `DECLARED` 表示で、変更の有無と突き合わせて判定しない | core |
| A6 | shared パスは Task の変更証拠に数えず、同一 Task 内の重複パスは 1 件 | core |
| A7 | コードフェンス内の見出し・scope 行・AC を無視する | core |
| A8 | Task 見出しの無い Plan は、現行の GAP-04 出力と同一 | core |
| B1 | AC-ID の無い Plan の GAP-03 は現行と同一 | core / 既存テスト |
| B2 | 関連付けの無い AC は `AC_TEST_LINK_UNKNOWN`、同一 Task の Test は候補表示のみ | core |
| B3 | ID の重複・所属不明は `AC_ID_AMBIGUOUS` で、推測しない | core |
| B4 | 宣言上の関連付けは表示するが、`AC_EVIDENCE_OBSERVED` や実行証拠の語を出さない | core |
| C1 | 既存の GAP-01 / GAP-02 のテストが無変更で通る | 既存テスト |
| C2 | 保証境界の 4 値が変わらない。新規 Enum を追加しない | report |
| C3 | タイトル・details は長さ・件数・文字種が制限される | core |

## 7. 今回実装しないこと（Backlog は Issue #413 に記録）

- GAP-03: テスト対象 Identity、cwd、個別の実行証拠との相関、必要性が確認された場合のテスト対象パス保持。
- GAP-04: インライン `**Files:**` 形式、Plan 特定と scope 解析の結合、Task の開始・終了・完了主張の観測。
- GAP-05: 要求・Design・Plan・実装の意味的乖離、承認済み変更の識別、Superpowers Review の再利用。

## 8. Approaches（要約）

- A（既存情報のみ）: 新規情報が増えず、GAP-04 が `NOT_EVALUATED` のまま。見送り。
- B（最小相関、採択）: Plan の Task 構造と ChangeSet の文字列一致を並べる。LLM・新規保持・永続化なし。
- C（任意の意味評価）: 費用と承認が必要。B の結果を見てから判断する。

採択: B（Owner 決定）。cwd と実行対象 Identity が確定できないため、テスト実行との確定的な相関は成立しない。
