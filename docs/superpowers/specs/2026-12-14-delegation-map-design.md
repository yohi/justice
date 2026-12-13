# Delegation Map / Delegation Policy Skill 設計

状態: **採択済み（2026-12-14 Human Owner）。限定調整 L-1〜L-5、実装前レビューの限定是正 F-001〜F-005 を反映済み。実装は Human Owner の実装開始承認後、実装計画に従う。**
基準: Justice `v6.7.2` / master `3c6f356c`、OpenCode 2.5.1（互換 2.3.2）、Superpowers 7.0.2、Freedom 0.1.0（任意）
関連: Issue #357（2026-12-14 Checkpoint「Subagent が利用されない」）、Model-aware Prompt Presets 設計（2026-12-07）、S4 Model Configuration

## 1. 目的と背景

Superpowers・Justice・Freedom・OpenCode Native を組み合わせ、適切な規模の Task で役割別の Subagent 委譲が実際に選ばれる状態にする。Justice は品質観測だけでなく、Superpowers の開発方法と Native Agent 実行をつなぐ助言者として振る舞う。

2026-12-14 の調査（Issue #357）で確認した事実:

- 2.4.2/2.5.1 の Root Session 123 件のうち、`writing-plans` を使った 63 件中 61 件が `executing-plans`（Native 実行）を選び、Subagent 駆動を選んだのは 1 件だった。Subagent 呼出しがあった Session は 14 件。
- Owner の Task 指示には「独立レビューの自動開始禁止」が多く含まれる。親 Agent はこれを Task 内の委譲やレビューまで禁じるものと解釈していた。Owner の意図は、Task 完了後の追加レビュー循環の防止である。
- Superpowers の V2 Tool Mapping は `agent: "general"` しか示さず、Freedom の役割別 Agent に接続されていない。
- Justice S4 の Named Request は「役割 → Category → Native Agent → モデル候補」を既に保持しているが、Guidance は S4 の Session ON のときだけ注入される。また、`Native Agent: freedom/kira` と `Status: UNAVAILABLE` を並べて表示するため、委譲不能と誤読されうる。
- Native 委譲（`subagent` ツール → Child Session → 結果受領）は実環境で成立している（`freedom/andrew` の自律選択、`freedom/meyrin` の明示指定）。

## 2. 責務分担（不変条件）

| 主体 | 責務 |
| --- | --- |
| Superpowers | いつ、どの開発方法（SDD / Native 実行）で委譲するか |
| Justice | 役割に対応する Agent の**助言**（Delegation Map、Delegation Policy Skill）。モデル候補の助言は既存の S4 Guidance の責務 |
| Freedom | 任意の専門 Agent Library。存在を前提にしない |
| OpenCode Native | 実際の委譲、実行、Session、権限管理 |
| Human Owner | 承認、採択、リスク受容、終了判断 |

Native First / Superpowers First / Advisory Only を維持する。独自 Scheduler、強制委譲、自動 Dispatch、モデルの上書き、Permission の変更・迂回は導入しない。Justice は `subagent` ツールを呼ばず、Skill を自動起動しない。

## 3. 目標・非目標・反目標

### 目標

- D1: 親 Agent 向けの短い Delegation Map を、設定による opt-in（既定 OFF）で注入する。
- D2: Superpowers を補完する Delegation Policy Skill を Justice から提供する。
- D3: `実行方式: subagent-driven | native | auto` の指示語彙を、Superpowers の既存の実行方式指定契約に接続する。

### 非目標

- S4 のモデル推薦、Session Snapshot、明示的な再 ON の契約の変更。
- S4 OFF 時にモデル推薦を代替すること（L-1）。
- 委譲率の自動計測、Task Ledger、Worker 管理、追加の永続化。
- Freedom の実効権限問題（別課題）。
- 実 LLM 比較実験（効果は通常開発で継続評価する）。

### 反目標（技術的に動いても失敗とみなす状態）

- Delegation Map の有効化によって S4 が暗黙に ON になる。
- 「モデル推薦がない」ことを理由に、親が Native Agent の既定モデルを無条件に使う、または Model/Provider Policy や Permission の迂回を試みる。
- 登録確認だけで「実行可能」「権限あり」と表示する。
- Child Session、Compaction/Title/Generate Request、識別できない経路への注入、重複注入、Context の肥大化。
- 確認できた変更や Location 不一致を無視して古い Map を再利用する。
- 小規模・密結合な作業でも委譲を促し、不要な Child Session やレビュー循環を増やす。
- 利用者が明示したレビュー禁止・回数制限・承認範囲を、Skill の既定方針が上書きする。

## 4. 方式の比較と採択

| 方式 | 評価 |
| --- | --- |
| A: 利用者の Agent Instructions のみ | 個人環境に閉じ、Agent 構成や S4 設定との不整合を検知できない。暫定運用の手段にはなる |
| B: Skill のみ | 必要なときだけ読み込めるが、実際の委譲先（Freedom の有無）を示せない |
| C: S4 Guidance の限定改善のみ | S4 が既定 OFF でセッションごとの ON が必要なため、効果が限られる |
| **D: D1 + D2 + D3** | **採択**（2026-12-14）。いつ委譲するか（Superpowers + Skill）と誰に渡すか（Justice Map）を分担する |

採択時の Owner 判断（2026-12-14）: `roles` は Plugin options に置く。Root 判定に失敗したら注入しない。Skill 登録は `delegation.enabled` に連動させる。

## 5. 推奨 Architecture

```text
Owner 指示（任意: 実行方式: subagent-driven|native|auto）
        │
Superpowers（brainstorming → writing-plans → SDD / executing-plans）
        │ 実行方式を選ぶとき・dispatch するとき
        ├─ Skill: justice-delegation-policy（D2: いつ・どの程度委譲するか）
        ├─ System: Justice Delegation Map（D1: 役割 → Native Agent、登録・適格性）
        └─ System: Justice S4 Guidance（既存・S4 ON のときだけ: モデル候補）
        │
OpenCode Native `subagent` ツール（実行・Session・Permission）
        │
Freedom Agent（任意）または Host 標準 Agent
```

D1 と D2 は同じ opt-in で有効化する（§7）。S4（Session ON/OFF）とは独立して動作する。

## 6. 既存機能の再利用範囲

| 再利用するもの | 用途 |
| --- | --- |
| S4 設定ローダー（`createNodeConfigReadPort`、`loadConfig`、`resolveConfig`） | `justice.jsonc` の `requests`（Request ID → Agent、Category）と、Category → Agent の対応だけを読む。Verified Root、Global/Project 境界、Profile 選択、Workspace 制約は現行のまま適用する。Request 全体の検証を迂回しない |
| `nativeSnapshotFromLists`（`agent.list`） | Native Agent の登録状況と Mode（Location 一致の検証を含む） |
| Presets の注入方式（`context` hook、marker による重複検出、上限付き Session 状態、Workspace では非対応） | 注入・重複防止・Context 上限 |
| Superpowers と同じ Child Session 判定（`session.get` の `parentID`） | Child Session への注入を防ぐ |
| V2 `skill.transform`（Superpowers が使っている API） | D2 の Skill 登録 |
| Superpowers `writing-plans` の「事前に指定された実行方式を維持する」契約 | D3 |

**L-1 の帰結:** Map はモデル推薦を扱わないため、S4 のモデル解決処理（`describe`、`resolveRequest`、`validateRequestBase`、Availability、Catalog）は再利用しない。`s4-guidance.ts` は変更しない。`resolveConfig` が Request 全体を検証して失敗した場合（S4 と同じ `CONFIG_INVALID` 相当）は、Map も注入しない。設定の一部だけを独自に読むことで検証を迂回することはしない。

S4 の RPC、TUI、Model Manager、Session Snapshot、Guidance 文面には手を入れない。

## 7. 設定と有効化の契約

Presets と同じく Server Plugin options に置く（`opencode.json` の `plugins[].options`）。

```jsonc
{
  "package": "@yohi/justice",
  "options": {
    "delegation": {
      "enabled": true,                        // 既定 false。未指定なら完全に無効
      "roles": {                              // 任意。未指定の役割は「同名の Request ID」に対応付ける
        "task-reviewer": "reviewer",
        "final-reviewer": "architect",
        "implementer": ["implementer", "mechanical", "complex-implementer"]
      }
    }
  }
}
```

- **役割の語彙**（Justice が固定、Superpowers 7.0.2 の役割に対応）: `explorer`、`implementer`、`task-reviewer`、`final-reviewer`。
  - `task-reviewer` は SDD の Task Review を担う共通の役割名である。Spec Compliance Review と Code Quality Review はそれぞれ別の目的と判定を持ち、一つの判定に統合しない（L-5）。Map は委譲先 Agent を示すだけで、レビューの構成は Superpowers の手順に従う。
- **対応付け:** `roles` の値は既存の Request ID（1 件、または 1〜4 件の配列）。配列は SDD の作業難易度に応じて親が選ぶ候補として並べる。Request ID の改名は不要。`roles` も同名 Request もない役割は `NO_MAPPING` と表示する。
- **設定値の誤り:** 未知の役割名、存在しない Request ID、型・長さの違反は `CONFIG_INVALID` として注入しない（fail-open、Session には影響しない）。
- **justice.jsonc を変えない理由:** `justice.jsonc` は Global/Project の 2 層構造で、Revision 計算と Model Manager の対象になっている。役割の対応を加えると Schema・Revision・Manager 表示に波及するため、ID を参照するだけの `roles` を Plugin options に分ける。Agent やモデルの二重管理は生じない。
- **justice.jsonc がない環境:** Request がないため、すべての役割が `NO_MAPPING` になる。Map は「`subagent` ツールに表示されている、登録済みで Subagent として使える Agent から、Native の権限の範囲で選ぶ」とだけ案内する。`general` / `explore` への Fallback は保証しない。
- **S4 との独立:** Delegation Map は S4 の Service に ON を書き込まず、S4 の状態を読まない。S4 が ON の Session では S4 Guidance（モデル候補）も従来どおり注入される。両者は別の marker を使う。S4 OFF のとき、Map はモデル候補を表示しない（L-1）。

## 8. D1 — Delegation Map の挙動

### 注入条件（すべてを満たす場合だけ注入する）

1. `delegation.enabled === true`、かつ Plugin の Location が §8「Session / Location の検証」の登録時条件を満たす。
2. 経路が、§8「Runtime 契約の成立条件」で PASS と判定された primary の通常ターンとして識別できる `context` hook である。`compaction` / `title` / `generate`、Child Session、識別できない経路には注入しない（L-4）。
3. Session / Location の検証（下記）がすべて成立する。
4. その Request の `tools` が object で、`subagent` キーを持つ。Native が親に委譲手段を公開していない Request では、何も注入しない。
5. その Request の `system` に Map の marker がまだない（同じ Request 内の重複注入を防ぐ）。

**重複防止と後続 Request への供給の区別（L-4）:** `system` は Request ごとに組み立て直されるため、条件 5 は同じ Request 内の二重注入だけを防ぐ。後続の Request でも条件 1〜4 を満たせば Map を再び供給する。Session をまたいで「注入済み」を理由に供給を止めることはしない。

### Session / Location の検証（F-004）

既存 S4 の Session 検証契約（`src/runtime/s4-rpc.ts` の `checkSession`: Session 記録の存在、`id` 一致、`projectID` 一致、`workspaceID` 非存在、`location.directory` 一致）と同じ条件を、Delegation Map 側に独立して実装する。S4 本体の改修や共通化はしない。

**登録時（Plugin 単位）:** 次のいずれかに当たる場合は Hook も Skill も登録しない（状態 `UNSUPPORTED_PATH` または `CONTEXT_UNAVAILABLE`）。

- Plugin の `location.workspaceID` が存在する（Workspace スコープ）。
- `location.directory` が空でない文字列でない。
- `location.project.id` が空でない文字列でない。

**Request ごと:** `session.get({ sessionID })` の結果が次をすべて満たす場合だけ注入する。

| 検証項目 | 条件 |
| --- | --- |
| 記録 | object（配列・null は不可） |
| Session ID | `session.id === event.sessionID`（`event.sessionID` は空でない文字列） |
| Project ID | `session.projectID === location.project.id` |
| Workspace | `session.workspaceID` が存在しない |
| Directory | `session.location` が object で、`session.location.directory === location.directory` |
| Root | `parentID` が存在しない。存在して空でない文字列なら Child（非注入）。存在して不正な形式なら非注入 |

`session.get` の例外、不正形式、識別情報の欠落、いずれかの不一致はすべて非注入とする。判定に失敗した Request では既存 Snapshot も使わない（次の Request で改めて検証する）。Root 判定の結果はキャッシュしない（Location は Session 中に切り替わりうるため、毎 Request 検証する）。

### Runtime 契約の成立条件（F-001）

D1 の注入経路と D2 の Skill 登録は、OpenCode 2.5.1 の実効 Runtime 契約に依存する。計画 Task 1 で、経路ごとに次の判定を記録する。

| 判定 | 意味 |
| --- | --- |
| PASS | 実機で観測した、または固定版（2.5.1）のソースで根拠（ファイル・行）を示せた |
| FAIL | 想定に反する挙動を観測した（例: 識別できない形で `context` が非通常ターンに発火する） |
| INCONCLUSIVE | 観測もソース根拠も得られない。**未観測は PASS として扱わない** |

確認する経路と、PASS の条件:

| 経路 | PASS の条件 |
| --- | --- |
| Root の通常ターン | `context` が発火し、`session.get` で Root と判定でき、`tools` に `subagent` が含まれる |
| Child Session のターン | `context` が発火しても `parentID` で Child と判定できる、または発火しない |
| Compaction / Title / Generate | 当該経路で `context` が発火しないことを観測したか、固定版のソースで別 Hook（`compaction` / `title` / `generate`）だけに dispatch される根拠を示せた。発火する場合は、イベント内の識別子で確実に除外できる |
| Skill 登録（D2） | `skill.transform` で追加した Skill が `skill` ツールの一覧に現れ、読み込むと内容が返る |

**停止条件:**

- Root 通常ターンと Child の判定、または Compaction / Title / Generate のいずれかが PASS でない場合、D1 の Runtime 実装（Hook 登録、配線、有効化）を HOLD とし、Human Owner の判断を求める。
- Skill 登録が PASS でない場合、D2 の登録処理を HOLD とする。
- HOLD は該当する機能境界に限る。独立して成立する純粋コア（役割の対応付け・描画）、Skill 本文とその解析、利用者文書の下書きは進めてよい。ただし HOLD 中の機能を「利用可能」と記述しない。
- 計画 Task 7 で、PASS とした経路を隔離 Host で受入確認する（AC-07、AC-10）。

### Snapshot の意味と有効範囲（L-4）

- Snapshot は「ある時点で読んだ `delegation` 設定、`justice.jsonc` の有効層（Profile を含む）、`agent.list` の結果と、その時の Location」の組である。実行可能性・権限・モデルを意味しない。
- Session ごとに保持し、上限付き（Presets と同じ 64 Session）とする。
- 再利用は、その Request の Session / Location の検証が成立し、Location（directory、project id）が Snapshot 作成時と一致し、`justice.jsonc` の Revision（既存の 2 層 Revision）が変わっていない場合に限る。Revision が変わった場合や Location が一致しない場合は作り直す。作り直しに失敗した場合は、古い Map を使わず注入しない。
- `agent.list` を Request ごとに読み直すかどうかは、Task 1 で測った取得コストで決める（計画 Task 1 の判断 (b)）。少なくとも、Revision の変化を検出したときと Session 開始時には読み直す。登録の変化を検出できない区間があることは残余リスクとして扱う（§13 R-7）。

### 読取り失敗時の契約（L-3）

| 状況 | 扱い |
| --- | --- |
| `agent.list` は正常に取得できたが、対象 Agent が含まれない | `NOT_REGISTERED` と表示する |
| `agent.list` の取得失敗、Location 不一致 | Map を注入しない |
| Session / Location の検証失敗（Root 判定失敗を含む） | Map を注入しない |
| 設定読取りの失敗、`CONFIG_INVALID`、Verified Root の拒否 | Map を注入しない |

いずれの場合も Host Session の実行は妨げない（例外を Host に伝えない）。

### 独立して扱う軸

| 軸 | 値 | 根拠 |
| --- | --- | --- |
| 登録 | `REGISTERED` / `NOT_REGISTERED` | 正常に取得した `agent.list`（取得失敗時は Map 自体を注入しない） |
| Subagent 適格性 | `ELIGIBLE`（mode subagent/all）/ `PRIMARY_ONLY` | `agent.list` の mode |
| 実効 Permission | 常に `NOT_EVALUATED` | Native が実行時に判断する。Justice は評価も保証もしない |
| モデル | Map では扱わない | 既存 S4 Guidance の責務（S4 ON のときだけ） |
| 実行結果 | Map には出さない | 実際の結果は Native の Child Session として現れる（Daily の GAP-05 で観測可能） |

### Agent の利用可能性とモデル指定の区別（L-2、F-003）

二つの問いを分けて扱う。

1. **委譲先として使えるか**（Map の責務）: 登録・適格性の表示。モデル推薦がない、または S4 が UNAVAILABLE を示すことは、この問いへの「否」を意味しない。
2. **どのモデルで dispatch するか**（実行方法の契約）: Superpowers の SDD は dispatch のたびにモデルを明示するよう要求する（Superpowers 7.0.2 `skills/subagent-driven-development/SKILL.md` L160-162）。OpenCode V2 の `subagent` ツールは `model` を `providerID/modelID` または `providerID/modelID#variant` 形式で受け付ける（2026-12-14 の実環境記録で、形式違反の値が `Invalid model` で拒否されたことを観測）。

モデル選択の優先順位（Skill に明記する）:

1. Owner の明示指示（モデル、または「モデル指定の省略可」の許可）。
2. 既存の Model/Provider Policy に適合するモデル（例: S4 ON のときの CANDIDATE）。
3. いずれも決められない場合: 推測せず、`model` を黙って省略もしない。Owner に確認するか、Owner が既に許可している場合はその Task を Native（inline）で実行する。

S4 OFF や UNAVAILABLE を理由に、SDD の明示モデル指定の契約や Policy・Permission を迂回しない。Native Agent のモデル設定は上書きしない。

**未証明の事実:** OpenCode 2.5.1 で `model` を省略したときに実際にどのモデルが使われるか（Agent 設定のモデルか、親 Session のモデルか）は確認していない。2026-12-14 の実環境記録では、`model` を省略した `subagent` 呼出しが完了したことだけを観測している。したがって、既定モデルを無条件に使えるとは保証しない。

### Context 上限（F-002）

Map 全体（marker、固定見出し文、各行、省略件数の行、末尾の案内行を含む）を常に 1,200 文字以内に収める。Request ID と Agent ID はそれぞれ最大 256 文字（`s4IdSchema`、`src/core/s4-registry.ts:3`）になりうるため、次の決定的な規則で行を省略する。

1. 固定部分（marker、見出し文、末尾の案内行、省略件数の行）は常に出す。固定部分の合計は 900 文字以下とし、テストで固定する。見出し文中の Permission 未評価・Owner 優先・Model/Provider Policy の注意文は省略しない。
2. 候補行は、役割の順（`explorer`、`implementer`、`task-reviewer`、`final-reviewer`）に、各役割の主候補、代替候補の順で並べる。
3. 上限を超える場合は、まず代替候補の行を、最後の役割の最後の候補から逆順に 1 行ずつ省略する。
4. それでも超える場合は、主候補の行全体を、最後の役割から逆順に省略する。
5. Agent ID や Request ID を途中で切ったり、短縮・改名したりしない。行は全体を出すか、全体を省略するかのどちらかとする。
6. 省略した場合は `(N line(s) omitted: output limit; see the subagent tool's agent list)` を出す。

### Guidance の例（実設定・Freedom 導入済みの場合）

```text
[justice-delegation-map rev=1]
Justice Delegation Map (advisory; not authorization)
Use the native `subagent` tool when the work fits a role. Registration below does not prove the
agent can run or is permitted; the host decides permissions at run time (NOT_EVALUATED here).
No model recommendation here does not mean delegation is impossible. Choose the subagent model
by owner instructions, then model/provider policy, as your workflow requires; never bypass
policy or native permissions. If no compliant model is known, ask the owner.
Owner instructions take precedence.
For when and whether to delegate, load skill `justice-delegation-policy`.

explorer       -> freedom/meyrin [registered, subagent-eligible] (request: explorer)
implementer    -> freedom/kira [registered, subagent-eligible] (request: implementer)
  alt -> freedom/kira [registered, subagent-eligible] (request: mechanical)
task-reviewer  -> freedom/andrew [registered, subagent-eligible] (request: reviewer)
final-reviewer -> freedom/andrew [registered, subagent-eligible] (request: architect)
```

Skill の行は、Skill の登録に成功したときだけ出す（§9）。

### Freedom 未導入時の例

```text
implementer    -> freedom/kira [NOT registered] (request: implementer)
For unmapped or NOT registered roles, choose from the subagent tool's listed agents within
native permissions and policy, or work inline.
```

## 9. D2 — Delegation Policy Skill

Justice の `dist` に同梱し、`delegation.enabled` のときだけ `skill.transform` で登録する（id: `justice-delegation-policy`）。Superpowers の Skill は改変・複製しない。Superpowers の実行方式選択を補助するものであり、実行を強制する機構ではない（L-5）。

### 発見と読込みの経路（Skill を登録しただけで使われるとは仮定しない）

1. 登録: V2 の `skill` ツールの一覧に表示される。
2. 誘導: Delegation Map の本文で Skill 名を示す（上の例）。
3. 接続: Skill の本文で、`writing-plans` の実行方式ハンドオフと SDD の dispatch の時点で参照するよう記述する。

### Skill 本文の骨子（英語。抜粋）

```markdown
---
name: justice-delegation-policy
description: Use when choosing a plan execution method (subagent-driven vs native) or deciding whether to delegate exploration, implementation, or review to a subagent
---
## Owner instructions come first
- Explicit owner instructions (review bans, round limits, approval scope, execution method)
  always override this skill. This skill only fills in where the owner said nothing.
- "実行方式: subagent-driven" / "native" → that is the explicitly supplied execution
  method for superpowers:writing-plans; keep it.
- "実行方式: auto" or nothing → recommend one in the writing-plans handoff using the criteria below.

## Prefer subagent-driven when most of these hold
- Tasks can be separated with clear interfaces and limited shared state.
- A specialist agent adds value (focused exploration, isolated implementation, independent review).
- A fresh context or an independent review is likely to catch what the controller would miss.
- The extra contexts are worth their cost for this plan's size and risk.
## Prefer native (inline) when
- The work is small, tightly coupled, or strictly sequential (runbooks, operations, step-by-step investigation).

## Reviews belong to the approved task
- Spec compliance review and code quality review keep their separate purposes and verdicts.
- Unless the owner said otherwise, "no automatic independent review" means no NEW review after
  the task is reported complete. It does not forbid delegation, spec compliance review, code
  quality review, the needed final review, or bounded fixes required to meet acceptance criteria.
- Do not repeat review just because a new finding appeared. Decide by real impact, evidence
  certainty, and effect on the next step: bounded fix, backlog, or stop and report.
- Do not escalate to a higher-tier model, spend extra LLM calls beyond the plan, or widen the task
  without owner approval. Ask instead.

## Models and permissions
- Whether an agent can be delegated to (Justice Delegation Map) and which model to dispatch
  with are separate questions. No model recommendation does not mean delegation is impossible.
- Keep the workflow's model rule: superpowers:subagent-driven-development asks for an explicit
  model on every dispatch. In OpenCode V2 the `subagent` tool takes `model` as
  "providerID/modelID" or "providerID/modelID#variant".
- Pick the model in this order: explicit owner instruction; then a model that complies with the
  existing model/provider policy (for example an S4 candidate when S4 is ON).
- S4 OFF or UNAVAILABLE does not lift that rule. If no compliant model is known, do not guess and
  do not silently omit `model`: ask the owner, or run that task inline if the owner already
  allowed it. Omit `model` only when the owner allowed it; which model is then used on this host
  is not verified.
- Never bypass model/provider policy or native permissions, and never override a model the owner
  or the agent configuration set.

## Subagents
- Avoid re-delegation from a subagent (operating guideline, not an enforced permission).
- Use the Justice Delegation Map for which agent fits a role.
```

### Superpowers の修正ループとの関係

SDD の fix-loop は 4〜5 回目に上位モデルへ上げる規定を持つ。本 Skill はこの手順を書き換えない。Owner の方針（無承認の昇格・追加消費の禁止）を、「Owner 指示が優先する」という Superpowers 自身の優先順位に沿って補足するだけである。4〜5 回の修正・レビュー循環を既定の完了手順とはしない。利用者が明示したレビュー禁止・回数制限・承認範囲がある場合は、それに従う。

## 10. D3 — 実行方式の指定

- 語彙: `実行方式: subagent-driven | native | auto`（Owner の Task 指示に 1 行書く）。
- 明示値は `writing-plans` の「事前に指定された実行方式」として保持され、ハンドオフでは確認だけが行われる（Superpowers の既存契約）。Owner の明示選択を優先する。
- `auto` または未指定: 親が D2 の基準で推奨し、`writing-plans` の既存ハンドオフで提示する。
- Parser、Hook による文字列解釈、Scheduler、実行エンジンは追加しない。
- 責務の分担（F-005）: 語彙とその意味は D2 の Skill 本文と利用者文書（`docs/usage.md` / `docs/usage.ja.md`）に置く。Map は語彙を載せず、Skill への誘導（Skill 登録成功時の 1 行）だけを担う。検証は Skill 本文のテストと文書で行う（AC-11）。

## 11. 追加・変更するコンポーネント

| 区分 | 対象 | 内容 |
| --- | --- | --- |
| 追加（純粋コア） | `src/core/delegation-map/` | 役割語彙、`delegation` options の検証、Entry 生成（登録・適格性・Permission 未評価）、文字数上限付きの描画、marker。`@opencode-ai/*` を import しない |
| 追加（Runtime） | `src/runtime/delegation-map-plugin.ts` | opt-in の解析、Skill 登録、`context` hook、Session / Location 検証（Root 判定を含む）、`tools.subagent` 判定、Snapshot の保持と無効化。すべて fail-open |
| 変更（配線） | `src/opencode-v2-plugin.ts` | Presets と同様に登録する。失敗しても他の機能に影響しない |
| 追加（資産） | Skill の Markdown 1 件 | `dist` に同梱し、`package.json` の `files` に含める |
| 文書 | `docs/configuration.md`、`docs/usage.md`（英語を先に更新し、既存の日本語版にも反映） | opt-in、`roles`、語彙、Map と S4 の違い |

`s4-guidance.ts` と S4 の解決処理は変更しない。追加しないもの: 永続化、RPC、TUI コマンド、公開ツール、Task Ledger、Scheduler。公開ツールが `justice_review` だけである不変条件は維持する。

## 12. 受入条件

Mock・単体テストで経路の成立を確認する。実 LLM の自律的な委譲判断は、通常開発で継続評価する（両者を混同しない）。

| # | 条件 |
| --- | --- |
| AC-01 | `delegation` が未指定または `enabled: false` のとき、Hook・Skill を登録せず、既存の出力に差分がない |
| AC-02 | S4 が OFF でも opt-in で Map が注入され、S4 の状態（ON/OFF、Snapshot、Generation）は変わらない。Map はモデル候補を表示しない |
| AC-03 | S4 が ON の Session では、S4 Guidance と Map が独立した marker で注入され、S4 Guidance の文面は現行と一致する |
| AC-04 | Freedom 導入時（登録済み・Subagent 適格）と未導入時（NOT_REGISTERED、Fallback は保証しない文面）の両方で正しく表示される |
| AC-05 | 正常な `agent.list` で、登録済み・未登録（NOT_REGISTERED）・Primary 専用がそれぞれ独立した軸で正しく表示され、Permission は常に NOT_EVALUATED と表示される。`agent.list` の取得失敗と Location 不一致では Map を注入しない |
| AC-06 | Map と Skill に「モデル推薦がないことは委譲不能を意味しない」が含まれ、Skill には §8 のモデル選択の優先順位（Owner 指示 → Policy 適合モデル → 推測せず Owner に確認、省略は Owner 許可時のみ）と SDD の明示モデル指定の維持が含まれる。Map はモデルを推薦しない |
| AC-07 | Child Session、`tools` に `subagent` がない Request、Compaction/Title/Generate Request、識別できない経路、Workspace スコープの Location、§8 の Session / Location 検証のいずれかの失敗時には注入しない。Runtime 経路は §8「Runtime 契約の成立条件」で PASS とした経路だけを対象とする |
| AC-08 | 同じ Request 内で重複注入しない。後続 Request には条件を満たす限り再び供給する。最大長（256 文字）の ID を含むすべての許容入力で Map は 1,200 文字以内に収まり、§8 の省略規則に従い、ID を途中で切らない |
| AC-09 | `CONFIG_INVALID`、設定読取り失敗、Verified Root の拒否、`agent.list` 取得失敗、Location 不一致、Session / Location 検証の失敗（Root 判定失敗を含む）はすべて注入なしに縮退し、既存 Snapshot も使わず、Host Session も他の Justice 機能も止めない |
| AC-10 | Skill が opt-in 時だけ登録され、Host の `skill` 一覧に出て読み込める（隔離 Host の Mock Provider で、Skill 一覧と読込み結果を確認する） |
| AC-11 | Skill 本文と利用者文書が実行方式の語彙（`実行方式: subagent-driven \| native \| auto`）を `writing-plans` の実行方式指定契約と矛盾なく説明し、Owner の明示指示（レビュー禁止・回数制限・承認範囲・実行方式）を上書きしない。Map は Skill への誘導だけを含む |
| AC-12 | Verified Root、Global/Project 境界、Profile、Workspace の既存の拒否経路が、Map の設定読取りでも維持される |
| AC-13 | `justice.jsonc` の Revision 変更、または Location 不一致を検出したとき、古い Snapshot を再利用しない（作り直すか、作り直せなければ注入しない） |
| AC-14 | Skill が Spec Compliance Review と Code Quality Review を別の目的・判定として扱う |
| AC-15 | test / typecheck / lint / build がすべて通る |

## 13. 残余リスク

- **R-1:** 登録とガイダンスは、親 LLM が実際に委譲を選ぶことを保証しない。効果は通常開発で観測し、委譲件数は DB の `session_part` で確認できる。
- **R-2:** `agent.list` は実行可能性や権限を保証しない。Freedom の実効権限問題は別課題として残り、この設計で権限が保証されたとは扱わない。
- **R-3:** Skill と Superpowers の fix-loop の規定が LLM 上で競合する可能性がある。Owner 指示の優先で緩和するが、完全な抑止にはならない。
- **R-4:** `context` hook の `tools`・`agent`・経路識別が 2.5.1 実機で想定どおりかは未証明である。計画 Task 1 で §8 の PASS / FAIL / INCONCLUSIVE 判定を記録し、PASS でない経路に関わる機能は HOLD とする。
- **R-5:** Map を S4 と同時に注入すると、合計の Context 量が増える（Map の上限 1,200 文字 + S4 の上限 8,192 文字）。
- **R-6:** 役割の語彙は Superpowers 7.0.2 に依存する。Superpowers の改版で役割が変わった場合は語彙の更新が必要になる。
- **R-7:** Session 内で Agent 登録が変わっても、`agent.list` を読み直すまでは反映されない区間がありうる（§8 Snapshot）。
- **R-8:** OpenCode 2.5.1 で `subagent` の `model` を省略したときの実効モデルは未確認である。Skill は省略を Owner 許可時に限るが、LLM がそれに従う保証はない。
- **R-9:** 長い ID を使う設定では、§8 の省略規則により一部の役割が Map に表示されない場合がある（省略件数は表示する）。

## 14. 実装者に委ねる事項

- Skill 本文の最終的な文言（本書 §9 の要件を満たす範囲で）。
- `roles` の長さ上限など、境界値の具体的な数値。
- `agent.list` を読み直す頻度（§8、実機確認の結果に基づく）。

## 15. 2.5.1 実機確認結果

隔離 Host（OpenCode 2.5.1、Mock Provider、隔離した HOME / XDG、`OPENCODE_DISABLE_PROJECT_CONFIG=1`、`--standalone`）に Probe Plugin を載せて観測した（実施日 2026-12-14）。以下は観測事実のみで、Host のパスや認証情報は含めない。

### 観測した事実

- `context` イベントのフィールド: `sessionID`, `model`, `system`, `messages`, `options`, `agent`, `tools`。
- Root（agent `build`）の `tools` に `subagent` が含まれる。Child（agent `general`）の `tools` には含まれない。
- `session.get` の戻り値は Root で `parentID` を持たず、Child で `parentID` を持つ。どちらも `id`, `projectID`, `location.directory` を持つ。
- Title Request では `title` hook だけが発火し、`context` は発火しない（`context` の回数は Title 以外の Model Request の回数と一致した）。
- Probe が `session.compact`（`delivery: "queue"`）を呼ぶと `compaction` hook だけが発火し、`context` は発火しない。
- Probe が `session.generate` を呼ぶと `generate` hook だけが発火し、`context` は発火しない。
- `compaction` / `generate` のイベントも `agent` と `tools` を持つが、`context` とは別 hook である。
- `agent.list()` の中央値（20 回）は 0.05 ms で、件数は 2（`build` 以外に定義した `general` を含む）。
- `skill.transform` で追加した Skill は、Root と Child の Request の system 内 Skill 一覧に現れた。`skill` ツールを `id` で呼ぶと `<skill_content …>` が返った。
- 固定版 2.5.1 のソース（ファイル・行）は入手できなかった（手元のソースは 2.3.2）。以下の判定はすべて実機観測による。

### 判定

| 経路 | 判定 | 根拠 |
| --- | --- | --- |
| Root の通常ターン | PASS | 実機観測。`context` 発火、`parentID` なし、`tools.subagent` あり |
| Child Session のターン | PASS | 実機観測。`context` は発火するが `parentID` で判定でき、`tools.subagent` もない |
| Compaction | PASS | 実機観測。`compaction` hook のみ発火し `context` は発火しない |
| Title | PASS | 実機観測。`title` hook のみ発火し `context` は発火しない |
| Generate | PASS | 実機観測。`generate` hook のみ発火し `context` は発火しない |
| Skill 登録（D2） | PASS | 実機観測。一覧への掲載と読み込みを確認 |

### 決定

- 決定 (a): Root 通常ターンの識別は、`context` hook と §8 の Session / Location 検証（Root は `parentID` なし）で行う。追加の識別子は不要。
- 決定 (b): `agent.list` の中央値が 20 ms 以下のため、注入する Request ごとに再取得する。R-7 は残余リスクとして維持する。

### ゲート

全経路が PASS のため、D1 の Runtime 実装と D2 の Skill 登録は HOLD にしない。ただし、これは 1 つの隔離環境と Mock Provider での観測であり、製品実装後の受入確認は Task 7 で行う。

### 製品実装後の隔離 Host 受入結果

ビルド済みの製品（`dist/`、`skills/`、`jsonc-parser`）を隔離 Host（2.5.1、Mock Provider、隔離 HOME / XDG）に配置し、`delegation.enabled: true` と `roles: { "task-reviewer": "reviewer" }`、`justice.jsonc`（`explorer` → `probe-explorer`、`implementer` → `probe-implementer`、`reviewer` → 未登録の `freedom/andrew`）で観測した。

| 観測 | 結果 |
| --- | --- |
| Root の各 Request で Map が 1 回だけ注入される | 合格（4 Request すべてで 1 回） |
| Map の登録状態表示 | 合格（Probe は `[registered, subagent-eligible]`、`freedom/andrew` は `[NOT registered]`、`final-reviewer` は `(no mapping)`） |
| Child の Request に Map が入らない | 合格 |
| Title Request に Map が入らない | 合格 |
| `justice-delegation-policy` が Skill 一覧に現れ、`skill` 呼び出しで本文が返る | 合格（返却本文に `Owner instructions come first` を確認） |
| `delegation` なしでは Map も Skill も現れない（AC-01） | 合格 |

- `agent.list` の戻り値の形（`{ location, data }`）の解釈と、`skill.transform` に渡す Skill 情報の形は、この観測で実機に受理された。
- 観測は 1 つの隔離環境と Mock Provider によるもので、実 LLM の振る舞いは確認していない。`model` を省略したときの実効モデルも未検証のままである。
- Compaction / Generate 経路は、製品実装後の再観測はしていない（§15 の実機確認結果を維持）。
