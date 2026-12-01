# Justice v6 S4 — Capability-Aware AI Orchestration Design

## 現行Checkpoint — 2026-12-01 JST（S4 Advisory MVP・限定成果の受入記録）

この節は後続の歴史的な候補・未承認・BLOCKED記述に対する現行の状態記録であり、旧設計・AC自体を変更しない。[S4 Issue #357](https://github.com/yohi/justice/issues/357) / [PR #430](https://github.com/yohi/justice/pull/430)。

**状態:** `IMPLEMENTATION_ACCEPTED_BOUNDED / TASK_8_PARTIAL_CLOSED / LIMITED_OPT_IN_CANDIDATE / MERGE_RELEASE_HOLD`。Ownerの記録・Git反映指示に基づき開発と専用Pilotの終了方針を記録する。限定利用は採用候補であり、Production導入・Merge・Release・新規LLM実行を認可しない。

- Approach B、D-S4-01/02/05/06/07を維持。D-S4-03/04・Protected Authorityを延期。Superpowers First / OpenCode Native First、Agent/Category分離、既存Resolverによる複数名前付きRequestのAdvisory Guidance。Default OFF、Session単位Opt-in、公開Session/Project/directory照合、明示Workspace付きLocation拒否。Workspace完全隔離は未証明。独自Dispatch、Model Override、Runtime Fallback、権限変更、追加公開Toolなし。Advisoryは実行・課金認可ではない。
- 実装証拠の基点: [25e8951db9a7ff18931156a68f9ba3f37d52f740](https://github.com/yohi/justice/commit/25e8951db9a7ff18931156a68f9ba3f37d52f740)、固定OpenCode v2.3.2 / Superpowers v7.0.2 (22f0b463e7a5e579904dd6211a520321035526f7)。[CI run 46451919213](https://github.com/yohi/justice/actions/runs/46451919213) の justice-dist Plugin JS SHA-256: `b2b1454bb53ad0738c92e1e0bb7dc2985140e4b147905d61fc67b245a57ede00`。
- 実行担当報告: 固定依存CI Typecheck/Build/Test/Lint/Coverage・Quality Gate成功（3,896 passed / 7 skipped、新規26件、new coverage 93.8%）。ローカルdevcontainerは3,911 passed / 7 skipped（公開除外のTask 4の15件を含む）、固定依存欠落でTypecheck/Build失敗。CIはAGENTS.mdの正式devcontainer検証を代替しない。
- 固定Mock Runtime: MR-01/02 PASS、MR-04 PASS_BOUNDED、MR-03/05 PARTIAL。複数GuidanceとSDD Skillの同一親要求での供給、別Session/子Session/OFF後の非伝播、スクリプト化Native委譲による異なるMockモデルを観測。Workspace隔離、Assurance ON時の発見性は未検証。
- Task 8: `PRACTICAL_PILOT_PARTIAL`。S4 ONでは実ControllerがGuidanceにあるAgent/モデルを選択し、ImplementerのConfigured/Recommended/Native Messageが一致、Provider側でも同モデル・Variantを12件観測。実装は成立、テスト18/18。親Tool結果の子Session IDとparentID・Message pagination取得は報告上成立。Provider Request単位の直接相関はUNKNOWN。Reviewerは未起動（予算上限）、SDD遵守は部分的、Assurance発見性は未観測。
- S4 OFF対照は承認外モデルを選択しようとして通信遮断、実装不成立。親のmodel引数を記録しておらず原因不明。Harness不具合と再試行により比較不成立。S4による因果的な改善、Reviewer実分配、品質/速度/費用改善、承認外モデルの強制防止を主張しない。
- 実行管理上の残課題: 認証トークンの会話への露出が報告されたため失効/ローテーションと影響確認が必要（未確認）。認証経路/Endpoint承認の解釈相違、再試行・ケース数制限逸脱、契約/追加課金条件の独立確認不足。40 Request・約597秒との報告は追加料金ゼロの証明ではない。試行別Request内訳に報告上の不整合あり。Credential値、Host固有パス、生ログは記録しない。実行管理問題をS4実装の欠陥と混同しない。対象経路の再利用はOwnerが承認・課金・秘密管理を確認するまでHOLD。
- 既存Strict Assurance E1/E2/E3/Production Opt-inのHOLDは不変。Task 4の延期資産はHost側の未追跡4ファイルとして保全との報告、今回の公開対象外。新規Pilot、レビュー/訂正ループ、Production導入を自動開始しない。

### AC-01〜09 現行評価（§9の定義に基づく限定評価）

根拠は上記の実行担当報告とPR記録。Evidence原本・個別テスト実行は本記録更新で独立再検証していない。元のACの未達部分を免除しない。

| AC | 判定 | 根拠 / 残余 |
| --- | --- | --- |
| AC-01 Native従来委譲 | PARTIAL | 固定Mock Native委譲は成立。実LLM OFF対照は承認外モデル選択で不成立、原因未特定。 |
| AC-02 Category-only / Agent+Category | PARTIAL | 既存Resolver・Plugin接続テストと複数案内、実Implementer観測。全要求形態の実行・権限同等性は未証明。 |
| AC-03 決定的設定 | PASS (bounded core) | Registry/Resolverの既存テストと単一/複数設定の回帰成功との報告。権威源の真正性は対象外。 |
| AC-04 候補順序・利用不能停止 | PARTIAL | 決定的候補解決と拒否のテスト。実利用枠/課金/実行認可の強制は未証明。 |
| AC-05 SDDと異なる実装/Reviewerモデル | PARTIAL | Mock別モデルと同時Guidance、実Implementer成功。実Reviewer未起動、Workflow完走なし。 |
| AC-06 通常利用のCategory/Guidance | PARTIAL | 固定Runtimeの通常親Context供給成立。Superpowersなしの代表実LLM委譲は未実証。 |
| AC-07 OFF/異常時のNative/Assurance保全 | PARTIAL | Session分離、OFF停止、異常系Mock回帰。S4 ONのjustice_review発見性、Workspace完全隔離、Protected Authority未証明。 |
| AC-08 実行Identity観測 | PARTIAL | 実ImplementerのConfigured/Recommended/Observedと親子Session/Native Messageを報告。Provider Request直接相関UNKNOWN、Reviewer未観測。 |
| AC-09 Native-onlyとの差分価値 | NOT_VERIFIED | 比較対照不成立。限定実装成功は観測したが、因果的・比較的な追加価値は未確立。 |

**終了・残余の扱い:** Task 1/4/7/8は限定成果を記録して終了、Task 2/3/5およびD-S4-07実装は限定受入、Task 6は既存Evidenceによる限定完了。追加の専用PoC/Pilot/独立レビューは既定工程としない。残余は#357で追跡。限定Opt-inを日常利用するかはOwnerの別判断。Merge/Release前に正式devcontainer検証の扱いとAssurance非退行の残余、実利用の認可条件を明示する。

---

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

推奨候補は§3.2のBであり採択済みではない。Aで実用目的を満たせる場合はJustice補完を見送る。Nativeで足りる部分は追加しない。独自Orchestratorは選択しない。Q5は論理的な委譲面の選択であり、特定の公開ツール名、SDK呼出し、Native tool内部の再利用可否を決定したものではない。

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

OpenCodeのsubagentはagent/description/promptと任意model/sessionIDを持ち、Agent設定のmodel/variant、権限、親子Session、Background実行を提供する。Nativeのtool descriptionは利用者の特定モデル明示要求なしにmodelを指定しないよう指示する。一方Superpowers SDDは明示モデル指定を要求する。この差への限定的運用候補は§3.2に示し、両指示が文字通り両立すると主張せず、Native説明を無視したmodel書換えを行わない。Owner設定だけで特定APIの権限条件が満たされるとは仮定しない。

Native Agent editorが存在することは、任意のpluginからNative subagentの実行を再利用できること、子Sessionへの同等権限の適用、Fallbackの安全性を証明しない。

### 3.1 Native Capability Matrix — 固定ソース静的調査

状態は**静的ソースの能力評価**であり、このTaskの実Host結果ではない。`NATIVE_SUPPORTED_WITH_CONSTRAINTS`をC、`NATIVE_SUPPORTED`をN、`JUSTICE_EXTENSION_REQUIRED`をJ、`NOT_VERIFIED`をUと略記する。JはQ1–Q6の該当論理能力を求めた場合の不足であり、実装認可や実現可能性を意味しない。`NOT_SUPPORTED`は証明された項目のみで本調査では該当なし。全行で実Host動作は未検証であり、未検証を失敗と扱わない。

根拠: **O1** [Native subagent](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/tool/plugin/subagent.ts); **O2** [Agent schema](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/agent.ts), [Model selection schema](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/model.ts), [Agent config application](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/config/plugin/agent.ts); **O3** [public Agent editor](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/agent.ts), [Tool editor/hooks](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/tool.ts), [Session API/hooks](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/session.ts); **O4** [internal SubagentJob](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/session/subagent-job.ts), [message schema](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/session-message.ts); **S1** [SDD Model Selection](https://github.com/obra/superpowers/blob/v7.0.2/skills/subagent-driven-development/SKILL.md), [implementer](https://github.com/obra/superpowers/blob/v7.0.2/skills/subagent-driven-development/implementer-prompt.md), [task reviewer](https://github.com/obra/superpowers/blob/v7.0.2/skills/subagent-driven-development/task-reviewer-prompt.md), [final review](https://github.com/obra/superpowers/blob/v7.0.2/skills/subagent-driven-development/references/final-review.md); **S2** [V2 plugin and mapping](https://github.com/obra/superpowers/blob/v7.0.2/.opencode/plugins/superpowers.js); **J1** [Justice v6 plugin](https://github.com/yohi/justice/blob/v6.0.0/src/opencode-v2-plugin.ts), [Daily sessions](https://github.com/yohi/justice/blob/v6.0.0/src/runtime/daily-advisory-session.ts), [SPEC §15](https://github.com/yohi/justice/blob/v6.0.0/SPEC.md)。公開Plugin型と内部実装を区別する。Upstreamテストの全網羅・実行結果は確認していない。

| ID | 状態 | 能力 / API・根拠 | 制約・Justice補完・未検証 | AC |
| --- | --- | --- | --- | --- |
| NC-01 | C | Agent model、公開設定 O1/O2 | 新規はoverride→agent→parent。継続は別規則。明示設定なければ親継承 | 01,05 |
| NC-02 | C | model参照のvariant、公開設定 O2 | variantは選択modelと組。catalog一致と実際の適用は別 | 01,04,08 |
| NC-03 | C | 利用者定義追加/変更/無効化 O2 | 設定mergeはOwner権限を証明しない。S4権威分離が必要 | 03,07 |
| NC-04 | C | public `agent.transform/update/reload` O3 | registry単位でありSession単位の安全な変更ではない。衝突・順序に注意 | 03,07 |
| NC-05 | C | Agent permissionsとsubagent呼出しassert O1/O2 | 親・子・Session実効権限の非拡大は別途検証。Categoryは権限付与不可 | 02,07 |
| NC-06 | C | child作成時parentID、継続時親照合 O1; Session API O3 | Location/worktree相関と観測完全性は別問題 | 01,02,08 |
| NC-07 | C | sessionIDで継続 O1、public interrupt O3、内部Job O4 | Native Job通知・取消とplugin APIの同等性は未証明。中断は完了保証ではない | 07,08 |
| NC-08 | C | SDD prompt/role、V2 mappingとskill登録 S1/S2 | Native `model`指示とSDD明示指定が衝突。対応表は実行保証ではない | 05 |
| NC-09 | C | 別Agentに別model設定 O1/O2/S1 | 同じgeneral Agentを使う既存promptは自動分離しない。親が承認済みAgentを選択 | 05,08 |
| NC-10 | J | Native Agent modelはCategory registryではない O1/O2 | 論理Category/bindingには追加の宣言・解決が必要。事前作成Agentの限定運用なら不要 | 02,03,06 |
| NC-11 | J | explicit modelはcatalog/variant検証 O1 | 優先候補チェーンの事前解決はO1にない。Agent設定への安全な反映は別問題 | 04 |
| NC-12 | C | public `session.retry` hook O3 | 同一request retryとcross-model fallbackは別。副作用やtimeout後の安全な再実行は未証明、初期対象外 | 04,07 |
| NC-13 | U | public ToolEditor list/get/execute型 O3、内部Job O4 | executor取得だけでNative invocation context・権限・通知等を満たせると証明できない。内部API使用禁止 | 02,07 |
| NC-14 | C | public Session context hookで情報提供可能 O3; S2 | 内容生成は決定的に可能だが表示・優先度・Session隔離・親の遵守は未実証 | 05,06,07 |
| NC-15 | C | Assistant messageにagent/model ref O4、Session API O3 | configuredとactualを区別。Provider routingの実体、variant伝播・完全相関は未実証 | 08 |
| NC-16 | U | Session hook/API O3、既存Daily session状態 J1 | S4の人間由来ON/OFF・信頼できる権限・隔離はNative APIの存在だけでは未成立 | 07 |

Justice v6.0.0のV2 setupはreview toolを登録し、Daily Assuranceを別条件で登録し、Daily Advisoryを別途登録する。cleanupはAdvisory、Daily、review登録の順にdisposeし、各失敗を捕捉する（J1）。Daily AdvisoryはSession別状態と観測を持つが、S4のON権限や課金Gateではない。公開面は`justice_review`と、明示承認済みDaily例外のみ（AGENTS invariant 5 / SPEC §15.9）。Native証拠収集のS4再利用可能性は未検証。

### 3.2 A/B/C 比較と推奨候補

| 基準 | A: Native設定のみ | B: Native Agent + 最小Profile Adapter | C: 補完委譲Interface |
| --- | --- | --- | --- |
| 目的・分配 | 役割別固定modelで有用、手動管理 | 承認済みbindingと候補の決定的案内で柔軟化 | Bで欠ける実行面を補う可能性のみ |
| Agent/Category | Agentのみ実体、Categoryは運用上の別名 | 論理分離、有限の事前承認済み組合せに限定 | 任意入力の可能性はあるが同等性未証明 |
| SDD・権限 | Native維持、親が役割Agentを選ぶ | 同左、Agent複製時の権限同等性が条件 | Native Permission/Session/Job全契約の証明とOwner承認が必要 |
| 規模・追従 | 最小、設定負担大 | 小〜中、registryと安全な案内面の保守 | 最大、upstream追従・公開面リスク大 |
| 費用・障害 | 利用者が設定/確認。暗黙継承に注意 | 候補管理負担、追加分類LLM不要。未確認は停止 | 二重実行・課金のリスク。実現不能なら停止 |

**提案:** Aを基礎に、Q2/Q3/Q4/Q6が必要な場合だけBの「宣言的Category/Profile/bindingの純粋な解決と決定的ガイダンス」を追加候補とする。Native Agentが実行し、明示Modelを書き換えない。B単独で任意Agent＋Categoryや自動fallbackの実行は保証しない。事前にOwnerが用意した各組合せ用Native Agentへ親が委譲する方式は、権限とmodelの対応が検証できた有限集合に限る。Agent名による選択はSuperpowersの能力Tier選択を変更せず接続する**運用上の解釈**であり、SDDの「常に明示model」とNativeの「利用者が特定modelを明示した時のみ」は文字通り同時には満たせない。Host制約を尊重する限定運用としてOwner判断を要する。

追加コンポーネントなしでもAの役割別分配は可能。Bの解決器は、Categoryの再利用・Owner許可候補順・組合せの一貫した診断を手動設定だけで提供できない場合に限り必要。事前の候補選択を異なるProviderのNative Agentに実際に反映する公開経路は未確定であり、ガイダンスを強制実行や安全なGateと誤認しない。CはBで埋まらない具体的不足、Native全契約の公開APIによる成立、既存規約変更へのOwner明示承認が揃うまで不採択。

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
- Agentのみ: 当該Agentの有効設定と承認済みProfileを照合。実行可能な事前対応AgentがなければS4はUNAVAILABLE。
- Categoryのみ: Categoryの承認済みWorker bindingとチェーンを使用。未設定なら勝手にAgentを選ばずUNAVAILABLE。
- Agent + Category: Agentの専門性/権限を保持し、両者で許可されたCategoryチェーンを使用。Agentの明示制限との不一致は拒否。Agentの既存モデル設定をNative全体で書き換えない。
- 明示Model指定は尊重するがOwner許可条件・Nativeの合法入力を満たす場合のみ。指定されたモデルを別モデルに変更しない。Fallbackの許可は別に確認する。
- 具体的なcandidateのProvider/Model/Variantは実効カタログとの一致を検証する。利用可能表示は残枠・費用・実行成功の証明ではない。未知の課金条件や権限は許可としない。
- 既存Native Agentに対する利用者の独立した操作はS4の解決対象外。S4のPolicyをNative全体の包括的な課金/権限Gateと宣言しない。

例（実装済みSchemaではない）: reviewer + deep はreviewerの制限を保ったまま、Ownerがreviewerに許したdeepのモデルチェーンを解決する。reviewerが書込み禁止ならCategoryの設定で書込みを許可しない。

#### 論理Schemaと権威（候補）

| 論理要素 | 必須の意味 |
| --- | --- |
| Agent Definition | Native agent ID、役割、許容Category、Owner許可に制限された権限。Native実効定義は別途照合 |
| Category Definition | ID、目的、Profile参照、有効状態。権限なし |
| Model Profile | ID、有効状態、順序付きCandidate、Fallback Policy |
| Model Candidate | provider/model/optional variantの完全参照、Ownerの課金条件参照 |
| Allowed Model / Provider / Variant | Ownerが定めた許可集合。指定なしvariantも明示的に区別 |
| Agent-Category Binding | 許可する組合せと、同等以下の権限を持つ事前対応Native Agent |
| Category Worker Binding | Categoryのみの場合のOwner承認済みNative Agent |
| Fallback Policy | 実行前の候補選別のみ、順序と許容条件。実行後自動再試行なし |
| Activation Policy | 人間の有効化権限、Session/Location、期限と失効条件 |

設定の信頼順位は単純な最後勝ちではなく、**Owner許可の上限との積集合**を先に適用する。標準定義は非権威の初期値、Owner管理設定は権威、Native利用者設定は実効状態として照合対象、Project設定とAgent生成設定は非信頼の提案にすぎない。Session入力はOwner許可内の選択・絞込み・OFFのみ。Ownerと利用者が同一でも、Agentが書けるファイルは自動的にOwner承認済みとみなさない。権威ある入力の由来・完全性・Ownerだけが変更できる保護境界は未決定であり、実現できなければS4は有効にしない。Nativeの通常設定merge自体をS4が安全に強制できると主張しない。

| 要求/状態 | S4解決結果 |
| --- | --- |
| Agentのみ | 有効なNative Agent、承認Profile、具体的model/variant、権限が一致する場合にそのAgentを案内。未設定は親継承を避けUNAVAILABLE |
| Categoryのみ | 承認済みCategory Worker Bindingを使用。欠落ならUNAVAILABLE |
| Agent + Category | 許可bindingと事前対応Native Agentを照合。一致しなければUNAVAILABLE、元Agentをグローバル変更しない |
| 明示Model | 利用者の特定model指定のみNative入力に渡せる。Owner許可とCategory/Agent制限の積集合内なら優先、範囲外はS4側で拒否し書換えない |
| 未知Agent/Category、未設定/無効Profile | 理由付きUNAVAILABLE。勝手な既定値なし |
| 未承認Provider、variant不一致 | その候補を拒否。explicit指定なら代替せず停止 |
| 利用不能model | 実行前かつ信頼できる利用可能性が確認できる場合のみ次の承認済み候補。未知ならUNAVAILABLE |
| 全候補不能、設定衝突 | 理由付きUNAVAILABLE。高価な親modelに暗黙移行しない |

候補が解決できても、その候補と一致する事前対応Native Agentがなければdispatch可能とは表示しない。Native catalogは契約残量・追加費用ゼロ・将来の成功を証明しない。独立したNative呼出しはこのS4方針の強制対象外であり、S4側の拒否でHost全体が保護されるわけではない。

### 5.3 Fallback と昇格

優先順位付きチェーンを採択。初期MVPは実行前の利用可能性確認で次の承認済み候補を選べることを第一目標とする。実行後のcross-model自動Fallbackは初期MVP対象外。

実行中のProvider障害、Rate Limit等によるFallbackは、失敗分類、実行/副作用の有無、継続Identity、Retryの重複防止を公開APIで確認できる場合のみ補完する。既に変更した可能性があるTask、Timeoutで状態不明のTask、取消未確認のTaskを別モデルで自動再実行しない。全候補が利用不能なら停止し理由を返す。無制限Retryを行わない。自動Fallbackの実証が成立しない場合は、明示的な再委譲を案内し、未対応を記録する。

Task難易度の再評価、能力不足によるTier昇格、レビュー・修正タイミングはSuperpowers/親Agentの判断。Provider障害によるFallbackと区別し、いずれもOwnerが承認していないモデルや費用条件に拡張しない。

## 6. 委譲面とガイダンス

Nativeのsubagentはそのまま利用可能とする。Categoryまたは複合指定のための補完インターフェース（仮称 justice_delegate）は、Native APIで実現可能であり、かつOwnerが公開面の拡張を採択した場合のみ検討する。概念入力は agent? / category? / description / prompt / session identity（Native契約で合法な場合のみ）で、agent/categoryの少なくとも一方を必要とする。元のTask本文、callerの明示指定を保全し、Native経路と追加経路を二重発火させない。

Native固定ソースでは、新規は`override ?? agent.model ?? parent.model`。既存子の同一Agent継続は明示overrideがなければ子の既存modelを維持し、設定の変化を自動適用しない。別Agentへの切替時は明示override、それがなければ新Agentの設定modelを適用するが、どちらもなければ旧modelが残る。S4案内は親子IDとLocation、現在Agent/model、現行Owner許可とbindingを再照合し、一致しない継続を案内しない。Agent/model切替は明示の利用者意図とNative契約に従い、S4が勝手に別Session生成・モデル切替をしない。状態不明ならUNAVAILABLE。

**既存規約との境界:** baselineのAGENTS.md Non-Negotiable Invariant 5とSPEC.md §15は既存公開ツール境界を制限する。既存V1 OpenCodeAdapter.getTools()はjustice_reviewのみとし、V2追加公開面は別途明示的に規約/仕様を更新する承認が必要。本Design PRはその例外を付与せず、公開ツール追加を実行しない。成立しない場合もNative-only構成を優先する。

Guidanceは有効なAgent/Category、適用条件、モデルProfileとOwner方針を短く決定的に生成する。追加LLM推論は不要。Superpowers有効時は既存Skillの委譲/Tier判断に従うための接続情報だけを提供し、通常利用では適切な使い分けを案内する。ガイダンスは命令的な権限変更や自動発火ではなく、親Agentが明示的に委譲を選ぶ。無効/未設定Profileは利用可能と表示しない。ユーザー指定Promptをsystem authorityに昇格しない。正確な公開Hook、tool visibility、子Sessionへの伝播/抑止は実証対象。

## 7. 有効化と安全境界（設計者提案、Owner承認待ち）

初期既定OFF、Owner明示Opt-in。S4の有効化はDaily Advisory/Strict Assuranceの状態とは独立し、既存 /justice-on /justice-off の意味を変更しない。UIや権威ある有効化手段は未決定。

OFF時は新規S4のガイダンス・解決・委譲を行わず、既存Native動作を保全する。既に実行中の子Sessionを無断で削除/再実行/切替しない。停止後の受付・継続・取消・dispose競合はNative lifecycleに沿って確認する。無効化の確実な境界を実装できない経路は有効にしない。

通常Native利用への影響はFail-open。S4自身が開始する操作は権限・課金・Session相関・状態が確認できない場合にFail-closed。Credential、raw prompt、raw tool出力を新たに永続化しない。観測は最小限にし、親子Sessionを別Worktreeへ誤帰属させない。Pure core / immutable public state / I/O分離を維持する。

### 7.1 Scope / Lifecycle候補

Host単位は設定容易だが無関係なSessionへ波及する。Project単位は分離が粗くAgent可変ファイルを権威と誤認しやすい。**推奨はOwner由来のSession単位Opt-in**で、Host側のOwner許可とLocationを上限にProject/Sessionは絞込みのみ。人間由来であることを識別できないチャットやAgent可変設定は有効化権限を持たない。実装可能な権威源・UIはOwner判断待ち。

- 有効期間は対象親Session・Location・Owner設定revisionに限定し、Host再起動・plugin dispose・Location不一致・権威不明で失効。子への自動ON伝播なし。必要な案内は親に限る。
- 設定変更時は次のS4判断の前に再検証し、変更中・競合・古いsnapshotはUNAVAILABLE。実行中のNative子はそのまま、勝手に切替・削除・再実行しない。
- OFF後は新規S4解決/案内を受付けず、S4を介する既存子への継続も停止。Native独立操作は従来通り。既に実行中のNative子は自動取消しない。
- 取消は利用者がNativeの正規操作で行い、取消要求を完了とみなさない。disposeはS4の状態/登録を破棄し新規受付を止めるがNative Jobの停止を保証しない。
- S4操作が導入される場合、ON/OFFとの競合や取得済みtool snapshotを含め受付時に再確認することが条件。保証できなければその経路は無効。Nativeをブロックする包括的Gateは作らない。
- Credentialの取得・複製・保存は行わずNativeに委ねる。未承認の従量課金候補を選択しない。Timeout・結果不明・取消未確認の作業は別modelで自動再実行しない。

## 8. 実行証拠と状態

設定された候補、選択済みRoute、実際の実行Identityを区別する。証拠が取得できる場合のみ親Session/childSession、call identity、Agent、Category、Model/Provider/Variant、結果、Fallback理由を相関し、無関係な実行を取り込まない。実行前選択・dispatch受理・running・terminal完了・取消・unknownは別状態。モデル名の推定やWorker自己報告を実行Identityとしない。

実装モデルとReviewerのモデルが異なること、コンテキスト独立性、証拠独立性は別々に扱う。単に異種モデルでレビューした事実を品質保証PASSやOwner承認にしない。既存GAP/Assuranceとの接続は読み取り専用・限定的な観測を優先し、既存のformal verdictやGate/HOLDを昇格させない。

## 9. MVP受入候補と技術的停止条件

### Owner decision D-S4-05: Initial MVP

Initial MVPはDefault OFF・Session限定の**Advisory-only**とする。Task 4はPARTIALのままOwner受入・終了し、D-S4-03/D-S4-04のProtected Authority ModeはBacklogへ延期する。Task 5はRegistry/Resolverに基づく決定的Guidanceに限り、Owner Policyは非権威の利用者選択条件、ON/OFFは認証済み承認ではない。Native Permission・Agent設定を変更せず、自動Dispatch、実行時Fallback、`justice_delegate`を追加しない。既存Strict Assuranceとは独立する。

**D-S4-06 B — PUBLIC_API_BOUNDED:** Advisory Locationは公開APIで取得できるSession ID・Project ID・directoryの照合に限定して受け入れる。明示的にWorkspace付きのPlugin LocationではS4を登録せず、子Sessionへの自動ONとOFF後の新規Guidanceを禁止する。Workspace IDを取得できないことはWorkspaceが存在しない証拠ではなく、Workspace隔離はNOT_VERIFIED、正式サポートはHOLD。内部APIや独自Workspace管理は追加しない。

**D-S4-07 B — MULTI_REQUEST_ADVISORY_GUIDANCE:** 利用者が定義する複数の名前付きRequest（Agent-only / Category-only / Agent+Category / Explicit Model）を、同一Session ON時のNative Snapshotに対し既存Resolverで個別に解決し、決定的な順序のGuidanceとして親Agent Contextへ同時供給する。Requestの選択は親Agentが行い、自動分類・独自Routing・自動Dispatch・Model Override・Runtime Fallback・公開Tool追加は行わない。単一Request設定は1件の名前付きRequestへ正規化し、`requests`との併用は設定不正とする。Request IDは利用者定義でProductionコードに役割名を固定しない。上限は16 Request・8192文字。共有設定の構造的不正・Session/Location不一致・Snapshot失敗は全体停止、個別Requestの解決不能はそのRequestのみUNAVAILABLE。推奨モデルとNative Agent設定モデルの整合は参考情報であり、実行認可・モデル上書き許可ではない。

AC-01〜09を削除・PASS扱いしない。AC-01はNative従来動作の観測、AC-02/03/04/06は宣言・候補・案内の部分をAdvisoryで評価し、実dispatch・権限強制・課金境界は未実証のまま残す。AC-05はSDD接続と実モデル観測、AC-07はAdvisoryの分離に加えProtected Authorityの真正性・失効、AC-08は実行Identity観測、AC-09は別途承認された実用評価を引き続き必要とする。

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

AC対応: AC-01/05はNC-01/02/08/09、AC-02/03/06はNC-03/04/05/10/13/14と§5.2、AC-04はNC-11/12と§5.3、AC-07はNC-05/07/16と§7、AC-08はNC-06/15と§8、AC-09は§3.2の比較と別途承認されたPilot。各ACはいずれも未受入。AC-02は有限の事前対応Agent以外を実現済みとしない。AC-04のMock検証は将来の候補であり本Taskでは起動しない。

先に読み取り専用で実効設定/公開API/既存Native能力を調査し、必要な場合のみ固定Host・Mock Providerで最小技術検証を行う（本PRでは未承認・未実行）。公開APIから同等の権限と親子帰属で委譲できない場合、AC-02の追加経路をBLOCKEDとし、Native Agentのモデル分配など独立した安全な範囲は進められる。既に進んだ実行のFallbackが安全に成立しない場合、実行前の候補解決のみを限定受入候補とする。AC-09の実LLM利用・費用・環境変更は別途Owner承認を必要とする。未検証と実際の失敗を区別する。

## 10. 残る判断と完了/停止

- **F-001: PARTIALLY_RESOLVED。** O1/O2/S1/S2によりNativeの優先順位・継続とSDDの矛盾、有限bindingの限定候補を明記。Tier→Agent接続のOwner受容、権限同等性、Session別の安全な候補反映が未確定。任意複合指定の実行とAC-02/05はBLOCKED。Aで十分ならBを見送れる。
- **F-002: PARTIALLY_RESOLVED。** §5.2/§7に権威の積集合、非信頼Project/Agent設定、Session Opt-in、OFFと課金境界を明記。Owner専用権威源・認証された有効化と競合時の実装可能性は未確定。安全境界の実装開始はBLOCKED。文書上の方針は実Hostの強制を証明しない。
- **MVP候補:** OwnerがBを選ぶ場合、純粋な宣言解決と案内、有限の事前承認Agent対応、最低限の観測を検討する。権威源と案内面が成立するまで実装GOではない。実行時cross-model retry、契約残量監視、動的Agent切替はBacklog。独自Scheduler/Session/Task Ledger、分類LLM、疑似委譲、Credential管理は対象外。
- **独立して進められる範囲:** OwnerによるA/B/限定採択判断、Owner管理Native Agentの手動設計と既存証拠の読取。設定変更、実装計画、実装、実証は別途承認が必要。
- Owner: 本Designの採否、Aでの限定受入またはBの必要性、Tier対応とSDD文言差の受容、信頼できる権威源・独立Opt-in、公開面の例外可否（必要な場合）、実証・実装範囲、モデル利用条件。
- Builder: Owner採択後、実効設定の供給方法、公開API、最小Profile、設定Schema、許可モデルチェーン、診断、テストを具体化。新たな実装方式が合意内容を変える場合だけOwnerへ戻す。
- 実装計画は本Taskに含めない。後続のwriting-plansは本Design採択と明示承認後に限り、仕様・用語・型/インターフェース・エラー処理・テスト方針・非機能要件との乖離を確認する。
- 本Taskは文書候補をHuman Ownerに渡して終了する。実装完了、CI成功、実Host成立、設計採択を主張せず、PR更新を行わない。
- 追加Finding/未検証事項だけを理由に無制限レビュー・訂正・再レビューを行わない。安全上のBlockerは当該操作だけを止め、独立作業は限定的に進める。新規Task、実装、外部書込み、Merge/Releaseを自動開始しない。

### 必要時のみ提案する限定実証（未承認・未実施）

```yaml
validation_candidate:
  hypothesis: "Session別案内とOwner承認済み事前対応Agentが、他Sessionを変更せずNative実行に反映される"
  affected_architecture_decision: "BのSession限定案内・有限bindingの採用可否"
  existing_evidence: "O1/O2/O3/S1/S2の静的契約。実Hostでの結合は未確認"
  required_environment: "隔離された固定OpenCode v2.3.2 / Superpowers v7.0.2環境、承認済みテストモデル"
  required_authority: "Human Ownerによる環境変更・実行・必要費用の個別承認"
  expected_success: "対象Sessionのみ指定Agentの許可modelと権限が観測され、OFF後にS4案内が消える"
  expected_failure: "他Sessionへの波及、権威不明、継承、モデル/権限不一致または相関不能"
  design_impact_on_success: "Bの限定経路を候補として維持。採択やAC PASSとは別"
  design_impact_on_failure: "当該経路を無効化しAへの限定またはOwner再判断"
  stop_condition: "未承認課金、権限拡大、Location不一致、予期しない実行または結果不明"
```

これはBを実際に採用する場合の判断にのみ関係し、Aが十分なら要求しない。既存証拠で済む事項のPoCやArchitecture選択に影響しない検証は後続へ送る。
