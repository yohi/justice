# Justice v6 S4 — Capability-Aware AI Orchestration Design

- Date: 2026-11-30 JST
- Status: DESIGN_CANDIDATE / OWNER_DESIGN_APPROVAL_PENDING / IMPLEMENTATION_NOT_AUTHORIZED
- Baseline: master / v6.0.0, df223ead8b4ae8b0237094bce4414367d9bfae23
- Decision: [#357](https://github.com/yohi/justice/issues/357), [#388](https://github.com/yohi/justice/issues/388)
- Target host for initial compatibility evaluation: OpenCode v2.3.2; Superpowers v7.0.2.
- Release version: undecided.

本書は2026-11-30のBrainstormingで採択された方向性を設計候補にまとめる。PRの作成は本書の公開のみを許可し、設計全体の採択、実装、Host変更、実LLM実行、Merge/Releaseを認可しない。

## 1. 目的と成功の定義

現在の課題は、Subagentと複数LLM契約を十分に活用できず、親Agentのモデルに作業が集中すること。S4では、調査・小規模変更・通常実装・複雑な統合・レビュー等に適したモデルを利用者の承認済み条件で委譲できるようにする。Superpowersが作るTaskの意味、明示的な利用者の意図、Native権限を保全する。

S4はSuperpowers専用ではなく、通常のOpenCode利用にも適用できる。方法論を再実装するのではなく、Native実行能力に不足する接続を補う。追加価値は実際のモデル分配で判断し、費用・品質・速度の改善は実測前に保証しない。

### Non-goals / Anti-goals

- SuperpowersのTask分割・Plan/Brief生成・進捗Ledger・レビュー/修正ループ・並列判断・モデル能力Tier判断を複製しない。
- OmOの全面再実装、旧OmO wire変換の移植、OmO依存の復活、独自Session/Job/Provider実行基盤を目的としない。
- 動的利用枠監視、独自Benchmark、Scheduler/Workpool、追加分類LLM、無条件の多重レビューは初期対象外。
- モデル名・Providerをソースに固定しない。権限の暗黙拡張、未承認課金、無制限Retry、未知結果の成功扱いは禁止。
- v6.0.0のDaily Advisory、Strict、V1、justice_review、既存HOLDを変更しない。S4の利用とAssuranceの正式保証を同一視しない。

## 2. Brainstorming決定と比較したApproaches

以下の選択は会話で確認されたもの。詳細設計と技術的成立性は本書の承認と後続の限定検証を必要とする。

| ID | 採択 | 検討した代替と理由 |
| --- | --- | --- |
| Q1 | B: 汎用Orchestration + Superpowers連携 | A: Superpowers専用は小さいが通常利用で価値が不足 |
| Q2 | C: Agentのみ、Categoryのみ、両方 | A: XORは単純だが専門性と仕事特性を組み合わせられない。B: 組合せ必須は単純委譲に過剰 |
| Q3 | B: 標準定義 + 利用者拡張・上書き | A: 利用者定義のみは導入負担。C: Pack分離は初期実装過剰。宣言的データとして将来の分離を妨げない |
| Q4 | B: 優先順位付きモデルチェーン | A: 固定モデルは障害時の手動変更が必要。C: 動的最適化は計測/Provider依存が大きい |
| Q5 | C: Native subagent維持 + 必要時Justice拡張 | A: Native Agent展開のみは複合指定・Fallbackの表現が限られる。B: 全面専用ツールはNative互換性を損なう |
| Q6 | B: 決定的な委譲ガイダンス | A: 提供だけでは利用されない可能性。C: 自動委譲・強制Routingは責務重複と費用増 |

全体の実装方針はNative Agent設定を基礎に、不足するCategory Adapterを最小限補完する。Nativeで足りる部分は追加しない。独自Orchestratorは選択しない。Q5は論理的な委譲面の選択であり、特定の公開ツール名、SDK呼出し、Native tool内部の再利用可否を決定したものではない。

## 3. Historical knowledge と現行能力

| 参照 | 継承する知見 | 継承しないもの |
| --- | --- | --- |
| v4.3.1 | 役割別Category、Controller/Workerの区別、設定によるモデル解決 | キーワードのみの強制分類、OmO固有Routing、固定Controller |
| v5 | Semantic Fidelity、caller-owned routing、意味分類と実行解決の分離、実行Identity相関 | 複雑な独自ProvenanceやSDD進行の重複。v5は完成実装ではない |
| OmO v4.19.4 | 名前付き専門Agent、Category、モデルチェーン、設定の柔軟性 | OmO Runtime全面移植 |
| Superpowers v7.0.2 | Brainstorming、Plan、Task Brief、SDD、Review/Fix、Ledger、能力Tier判断 | Justiceによる同等機能の再実装 |

固定ソースの静的確認:

- [v4.3.1 README](https://github.com/yohi/justice/blob/v4.3.1/README.md)、[Category mapper](https://github.com/yohi/justice/blob/v4.3.1/src/core/omo-category-mapper.ts)、[v4 Knowledge #345](https://github.com/yohi/justice/issues/345)
- [v5 Design §21](https://github.com/yohi/justice/blob/08e9dbe3bee87c1e7f16307f302760f1f7161b19/docs/superpowers/specs/2026-09-27-justice-v5-semantic-control-plane-design.md)、[v5 Knowledge #348](https://github.com/yohi/justice/issues/348)、[Purpose #349](https://github.com/yohi/justice/issues/349)
- [OmO Category Schema](https://github.com/code-yeongyu/oh-my-openagent/blob/v4.19.4/packages/omo-config-core/src/schema/category.ts)、[OmO Agent Model Requirements](https://github.com/code-yeongyu/oh-my-openagent/blob/v4.19.4/packages/model-core/src/agent-model-requirements.ts)。OmO PR #10439はV2 Load対応であり旧Agent/Tool/Hookの実行は対象外だった。現在のOmO全機能の網羅評価ではない。
- [Superpowers v7.0.2 Release](https://github.com/obra/superpowers/releases/tag/v7.0.2)、[SDD](https://github.com/obra/superpowers/blob/v7.0.2/skills/subagent-driven-development/SKILL.md)、[OpenCode tool mapping](https://github.com/obra/superpowers/blob/v7.0.2/.opencode/INSTALL.md#tool-mapping)
- [OpenCode Native subagent](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/tool/plugin/subagent.ts)、[Agent config](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/agent.ts)、[Agent editor](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/agent.ts)、[Agent config application](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/config/plugin/agent.ts)

OpenCodeのsubagentはagent/description/promptと任意model/sessionIDを持ち、Agent設定のmodel/variant、権限、親子Session、Background実行を提供する。Nativeのtool descriptionは利用者の特定モデル明示要求なしにmodelを指定しないよう指示する。一方Superpowers SDDは明示モデル指定を推奨する。この差はOwner設定済みのAgent/Profileを利用して解消する候補とし、Native説明を無視したmodel書換えを行わない。Owner設定だけで特定APIの権限条件が満たされるとは仮定しない。

Native Agent editorが存在することは、任意のpluginからNative subagentの実行を再利用できること、子Sessionへの同等権限の適用、Fallbackの安全性を証明しない。

## 4. 責務と論理アーキテクチャ

| コンポーネント | 所有する責務 |
| --- | --- |
| Superpowers / 親Agent | Task意味、委譲判断、能力Tier選択、Workflow進行、レビュー・修正、Ledger |
| Justice S4 | Registry、決定的解決/ガイダンス、Nativeで不足する委譲接続、観測と相関 |
| OpenCode V2 | Agent、Session/Subagent、実行、Provider、権限、Background、NativeのRetry等 |
| Human Owner | 有効化、モデル候補・Variant・課金・Fallback・権限方針 |
| Agent Compass (optional) | 根拠付き候補の参照。自動選択の正本や実行時必須依存にしない |

```mermaid
flowchart TD
  P["Superpowers / 親Agent"] --> D["明示Agent / Category / 両方"]
  D --> R["Justice S4: 必要な解決のみ"]
  O["Owner設定"] --> R
  R --> N["OpenCode V2 Native Runtime"]
  D -->|"既存Native経路"| N
  N --> E["観測可能な実行Identity"]
  E --> A["Justice Assurance / Advisory"]
```

Native経路は変更しない。S4の追加委譲はNativeと同等の権限・親子帰属・完了通知・継続・取消境界を確認できる公開APIでのみ成立させる。満たせなければその経路をUNAVAILABLEとし、Native Agent設定による利用可能な範囲に縮退する。内部APIへの依存、独自HTTP/Synthetic Messageによる疑似委譲、暗黙のSession再生成で穴を埋めない。

## 5. Agent / Category / Model の設計候補

### 5.1 意味と標準定義

Agentは役割・専門Prompt・利用Tools・Permissionを表す。Categoryは仕事の性質・必要能力・モデルProfileを表す。Model Profileは具体的なProvider/Model/Variantの優先順である。組合せ可能とするがCategoryでAgent権限を拡大しない。

標準Agent候補: Controller、Worker、Explore、Librarian、Oracle/Architect、Reviewer。既存Native Agentで満たせるものは重複登録しない。初期実装の正確な個数・名前は未固定。専門Agentの標準定義自体は新規LLMを要求しない。

標準Category候補:

| Category | 意味 |
| --- | --- |
| mechanical / quick | 定型・低難度の作業 |
| implementation | 通常実装/TDD |
| integration | 複数モジュール・境界をまたぐ統合 |
| deep | 深い調査・原因分析 |
| architecture | 設計判断・責務境界 |
| review | Task/差分のレビュー |
| final-review | 全体レビュー |
| writing | 文書作成 |
| visual-engineering | UI実装 |

旧sp-*の7分類は参考であり、固定名称や互換Aliasを必須化しない。利用者独自Categoryの追加・上書き・無効化を認める。標準モデルのハードコードはしない。

### 5.2 設定解決（設計者提案、Owner承認待ち）

論理的な宣言データとして標準定義と利用者定義を分離し、Native実効Agent設定を参照する。設定ファイルの物理位置、JSON Schema、merge粒度、reload APIは実Host確認後に具体化する。次の契約を設計候補とする。

- 利用者の明示定義が標準データに優先。重複名・不正値・存在しない参照は理由付き診断。無断で既存Native Agentの定義を書き換えない。
- Agentのみ: 当該Agentの有効設定と承認済みモデルチェーンを使用。
- Categoryのみ: Categoryの承認済みWorker bindingとチェーンを使用。未設定なら勝手にAgentを選ばずUNAVAILABLE。
- Agent + Category: Agentの専門性/権限を保持し、両者で許可されたCategoryチェーンを使用。Agentの明示制限との不一致は拒否。Agentの既存モデル設定をNative全体で書き換えない。
- 明示Model指定は尊重するがOwner許可条件・Nativeの合法入力を満たす場合のみ。指定されたモデルを別モデルに変更しない。Fallbackの許可は別に確認する。
- 具体的なcandidateのProvider/Model/Variantは実効カタログとの一致を検証する。利用可能表示は残枠・費用・実行成功の証明ではない。未知の課金条件や権限は許可としない。
- 既存Native Agentに対する利用者の独立した操作はS4の解決対象外。S4のPolicyをNative全体の包括的な課金/権限Gateと宣言しない。

例（実装済みSchemaではない）: reviewer + deep はreviewerの制限を保ったまま、Ownerがreviewerに許したdeepのモデルチェーンを解決する。reviewerが書込み禁止ならCategoryの設定で書込みを許可しない。

### 5.3 Fallback と昇格

優先順位付きチェーンを採択。初期MVPは実行前の利用可能性確認で次の承認済み候補を選べることを第一目標とする。Nativeが同等の実行時Fallbackを安全に提供するならそれを利用する。

実行中のProvider障害、Rate Limit等によるFallbackは、失敗分類、実行/副作用の有無、継続Identity、Retryの重複防止を公開APIで確認できる場合のみ補完する。既に変更した可能性があるTask、Timeoutで状態不明のTask、取消未確認のTaskを別モデルで自動再実行しない。全候補が利用不能なら停止し理由を返す。無制限Retryを行わない。自動Fallbackの実証が成立しない場合は、明示的な再委譲を案内し、未対応を記録する。

Task難易度の再評価、能力不足によるTier昇格、レビュー・修正タイミングはSuperpowers/親Agentの判断。Provider障害によるFallbackと区別し、いずれもOwnerが承認していないモデルや費用条件に拡張しない。

## 6. 委譲面とガイダンス

Nativeのsubagentはそのまま利用可能とする。Categoryまたは複合指定のための補完インターフェース（仮称 justice_delegate）は、Native APIで実現可能であり、かつOwnerが公開面の拡張を採択した場合のみ提供する。概念入力は agent? / category? / description / prompt / session identity（Native契約で合法な場合のみ）で、agent/categoryの少なくとも一方を必要とする。継続時のモデル変更はNativeの契約とOwner方針を確認し、別Sessionを勝手に生成しない。元のTask本文、callerの明示指定を保全する。Native経路と追加経路を二重発火させない。

**既存規約との境界:** baselineのAGENTS.md Non-Negotiable Invariant 5とSPEC.md §15は既存公開ツール境界を制限する。既存V1 OpenCodeAdapter.getTools()はjustice_reviewのみとし、V2追加公開面は別途明示的に規約/仕様を更新する承認が必要。本Design PRはその例外を付与せず、公開ツール追加を実行しない。成立しない場合もNative-only構成を優先する。

Guidanceは有効なAgent/Category、適用条件、モデルProfileとOwner方針を短く決定的に生成する。追加LLM推論は不要。Superpowers有効時は既存Skillの委譲/Tier判断に従うための接続情報だけを提供し、通常利用では適切な使い分けを案内する。ガイダンスは命令的な権限変更や自動発火ではなく、親Agentが明示的に委譲を選ぶ。無効/未設定Profileは利用可能と表示しない。ユーザー指定Promptをsystem authorityに昇格しない。正確な公開Hook、tool visibility、子Sessionへの伝播/抑止は実証対象。

## 7. 有効化と安全境界（設計者提案、Owner承認待ち）

初期既定OFF、Owner明示Opt-in。S4の有効化はDaily Advisory/Strict Assuranceの状態とは独立し、既存 /justice-on /justice-off の意味を変更しない。具体的なUI/設定とScope（Host/Session）はNative API確認後に決定する。Sessionをまたぐ権限伝播は明示契約を必要とする。

OFF時は新規S4のガイダンス・解決・委譲を行わず、既存Native動作を保全する。既に実行中の子Sessionを無断で削除/再実行/切替しない。停止後の受付・継続・取消・dispose競合はNative lifecycleに沿って確認する。無効化の確実な境界を実装できない経路は有効にしない。

通常Native利用への影響はFail-open。S4自身が開始する操作は権限・課金・Session相関・状態が確認できない場合にFail-closed。Credential、raw prompt、raw tool出力を新たに永続化しない。観測は最小限にし、親子Sessionを別Worktreeへ誤帰属させない。Pure core / immutable public state / I/O分離を維持する。

## 8. 実行証拠と状態

設定された候補、選択済みRoute、実際の実行Identityを区別する。証拠が取得できる場合のみ親Session/childSession、call identity、Agent、Category、Model/Provider/Variant、結果、Fallback理由を相関し、無関係な実行を取り込まない。実行前選択・dispatch受理・running・terminal完了・取消・unknownは別状態。モデル名の推定やWorker自己報告を実行Identityとしない。

実装モデルとReviewerのモデルが異なること、コンテキスト独立性、証拠独立性は別々に扱う。単に異種モデルでレビューした事実を品質保証PASSやOwner承認にしない。既存GAP/Assuranceとの接続は読み取り専用・限定的な観測を優先し、既存のformal verdictやGate/HOLDを昇格させない。

## 9. MVP受入候補と技術的停止条件

受入は初期目的に限定する。以下は未実行の期待値であり、現時点でPASSとしない。

| ID | 受入候補 | 確認する証拠 |
| --- | --- | --- |
| AC-01 | Native Agentのみの委譲が従来通り機能 | 固定HostのNative baseline、子Sessionとモデル観測 |
| AC-02 | Owner設定のCategoryのみ/Agent+Categoryが機能 | 設定解決と親子Sessionの実モデルの一致。権限保持 |
| AC-03 | 標準定義・追加・上書き・無効化が決定的 | 設定の正常/不正/衝突/未知参照ケース |
| AC-04 | 承認済み候補の順序で解決。未知/全候補不能は理由付き停止 | Mockの候補失敗、Variant不一致、未承認Provider、実行状態不明で二重実行なし |
| AC-05 | SDDの既存Task/Review進行を変更せず、実装とReviewerの異なるモデル利用が可能 | 代表Planの実行・子Session観測、余分なレビュー/LLM分類なし |
| AC-06 | 通常利用でCategoryとガイダンスが使える | Superpowers無しの代表委譲、親Agentの明示判断 |
| AC-07 | OFF/異常時に既存Native/Assurance動作を保全 | 独立ON/OFF、異常入力、拒否、衝突、取消、Session/Location不一致、disposeの回帰 |
| AC-08 | 実行Identityを観測可能範囲で報告 | desired/configured/actualの区別、UNKNOWNの維持、Secret/raw内容なし |
| AC-09 | Native-onlyに対し実用上の分配価値がある | Owner承認済みの限定実開発Pilot。モデル分配・費用・速度・品質・Owner負荷を観測 |

先に読み取り専用で実効設定/公開API/既存Native能力を調査し、必要な場合のみ固定Host・Mock Providerで最小技術検証を行う（本PRでは未承認・未実行）。公開APIから同等の権限と親子帰属で委譲できない場合、AC-02の追加経路をBLOCKEDとし、Native Agentのモデル分配など独立した安全な範囲は進められる。既に進んだ実行のFallbackが安全に成立しない場合、実行前の候補解決のみを限定受入候補とする。AC-09の実LLM利用・費用・環境変更は別途Owner承認を必要とする。未検証と実際の失敗を区別する。

## 10. 残る判断と完了/停止

- Owner: 本Designの採否、独立Opt-inの方針、公開面の例外可否（必要な場合）、実証・実装範囲、モデル利用条件。
- Builder: Owner採択後、実効設定の供給方法、公開API、最小Profile、設定Schema、許可モデルチェーン、診断、テストを具体化。新たな実装方式が合意内容を変える場合だけOwnerへ戻す。
- 実装計画は本PRに含めない。後続のwriting-plansは本Designの採択後に開始する。
- 本Taskの完了条件: Brainstorming決定を本書へ保存し、文書のみのDraft PRを作成してOwner判断に渡す。実装の完了、CI成功、実Host成立、設計採択を主張しない。
- 追加Finding/未検証事項だけを理由に無制限レビュー・訂正・再レビューを行わない。安全上のBlockerは当該操作だけを止め、独立作業は限定的に進める。新規Task、実装、外部書込み、Merge/Releaseを自動開始しない。
