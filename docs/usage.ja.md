# 利用ガイド

[English](usage.md) · [README](../README.ja.md)

> [!NOTE]
> この文書は[英語版](usage.md)の日本語訳です。内容に差異がある場合は英語版を正とします。

## V2 development workflow

Justiceを利用する開発は、証拠駆動・人間主権型のAI駆動開発を目指します。以下は推奨する運用方法であり、Justiceの新しい実行モードや必須レビューGateではありません。目的を安全に達成するための最小限の工程を選びます。

### 責務と判断権限

| 主体 | 責務 |
| --- | --- |
| Human Owner | 目的、許可範囲、受入・停止条件の定義。リスク受容、Merge、Release、導入の判断 |
| Superpowers | 作業に適した設計、計画、TDD、委譲、レビュー方法の提供 |
| OpenCode Native Agent・Tool | 作業実行、Session管理、Tool呼出し、Native権限の適用 |
| Justice | Daily Advisoryによる変更・証拠の観測、任意のモデル推薦とモデル固有Contextの提供 |
| CI・Runtime Test | 再現可能なテスト、Build、セキュリティ、実動作の証拠提供 |

Native First / Superpowers Firstを原則とし、Hostの実行機能を重複実装したりSuperpowersのSkillをJusticeで置き換えたりしません。JusticeはAdvisory Onlyであり、認可境界ではありません。専門Agent Libraryは任意であり、Justiceの必須依存ではありません。

### リスクに応じた工程の選択

| 作業規模・リスク | 推奨工程 |
| --- | --- |
| 小規模・限定変更 | 調査、修正、関連回帰テスト、結果提示。独立した設計書・レビューは原則不要 |
| 通常の機能・互換性変更 | 必要な設計・計画の合意、TDDによる実装、関連レビュー、受入検証、Owner判断 |
| 高リスク変更（権限・Credential・データ保全・本番） | 明示的な承認、隔離、復旧、証拠の条件を定義し、対象操作を許可する前に実際の境界を検証 |

これは運用上の分類です。高リスク開発を選んでもStrict Assuranceを有効化する権限や既存の運用制約を解除する権限は得られません。

### Session開始から実装まで

1. Taskの目的、成果物、許可操作、受入条件、停止条件を確認し、既存ユーザー変更を保全します。必要に応じて隔離Worktree（Git linked worktree）を利用できます。構造が検証できれば、S4・Delegation Map・Model Managerは`justice.jsonc`を読めます（[設定](configuration.md)参照）。Workspaceは対応外です。
2. 初回Commitが存在し、ステージ済み変更がない対応Git環境で、作業開始前にDaily Advisoryを有効にします。HomeではONによるSession作成・遷移と結果表示を待ってから最初のPromptを送ります。

```text
/justice-on
/justice-status
```

   READYを確認します。ベースライン失敗は観測成功ではありません。状態不明時はSTATUSを確認し、ONの無意味な反復や既存変更の削除は避けます。Dailyが利用不能でも、それ自体は許可済みNative開発を妨げる理由ではありません。
3. 必要な場合に限り、対象SessionでS4を有効化します。

```text
/justice-s4-on
/justice-s4-status
```

   親Agentに設定済みの名前付きRequestを参照するよう指示します。`/justice-model` で有効構成を確認できますが、Draftや推薦はNative設定への適用ではありません。
   `/justice-run` は任意の起動補助であり、他の手順にあるOwnerの判断と確認の代替ではありません。Daily Advisory ON、続いてS4 ONを試み、どちらかが成立しなくても結果を示して続行します。その後、slash command callbackが受け取った検証済みテキストを変更せず最大1回送ります。Skillの添付や工程の指定はしません。作業に合う工程・Skill・委譲は、導入済みの機能を使ってNative Agentが選びます。Superpowersは必須ではありません。設計の対話から始めたい場合は、対象の文にそう書いてください。DailyがREADYかは確認しないため、必要な場合は `/justice-status` で確認してください。名前付きRequestの選択や承認も行いません。S4 Subagent Routingの状態は変更しません。有効化の方法は[後述](#s4-subagent-routing)します。

```text
/justice-run <対象>
```

   callbackが受け取る対象は複数行とTabを含められます。空白のみではない10,000 Unicodeコードポイント以内のテキストとし、それ以外の制御文字はSession作成や送信の前に拒否されます。この上限は元のclipboard textではなくcallbackに届いた文字列に適用されます。

   OpenCode 2.5.1はcallbackの前に貼付け本文からANSI sequenceを除去し、CRLFをLFに正規化します。標準のpaste modeでは3行以上またはHostの文字列長が150を超える貼付けはchip経路を通る場合があり、その経路ではchip本文の前後空白が除去され、末尾に区切りの空白が追加されます。`prompt.paste`を`full`にするとchip経路は使いませんが、ANSI除去と改行正規化は残ります。そのため元のclipboard textとcallback textの完全一致は保証されません。例として、10,000 code pointのclipboard pasteが上限超過のcallback文字列になり拒否される場合があります。

   旧単一行版はOpenCode 2.5.1で限定的なHost受入実績があります。この複数行版は実TUI経由の受入をまだ行っていません。既存のcallback/unit testはpasteからslash commandまでの実動作を証明しません。OpenCode 2.3.2での動作も未検証です。HomeではSessionが開くまで待ちます。既存Sessionでは新しいDaily Epochが始まります。成立しなかった手順は結果に表示され、コマンドは続行します。送信結果が「不明」の場合は再送されません。再実行する前にSessionを確認してください。結果は助言であり、承認や完了判定ではありません。Worktree確認が送信を止めるのは、TUIが画面またはWorktreeの変化を観測した場合に限ります。TUIが観測していないHost側のSession移動に対する保護としては期待しないでください。
4. 適切なSuperpowers Skillを利用します。計画を用いる場合は `docs/superpowers/plans/<file>.md` に配置し、必要に応じてEpoch中にNative Agentで読み取ります。Reportを正常表示させるためだけに計画・観測を捏造しません。実装・テストはNative Toolと委譲を利用します。
5. Owner判断前に変更と証拠を確認します。

```text
/justice-report
/justice-review
```

   読取り専用Reportと実際のGit差分、テスト出力、CI、Runtime観測、ReviewerのFindingを照合します。TUI表示だけでReport内容がAgentのContextに自動注入されるわけではありません。証拠取得後は観測を終了し、Guidanceが不要になったらS4も停止します。

```text
/justice-off
/justice-s4-off
```

### 役割別の委譲とモデル選択

Request名は利用者定義であり、組込みのAgent起動コマンドではありません。例えば `implementer`、`reviewer`、`architect`、`explorer` に異なるモデル候補を設定できます。親Agentは必要性がある場合だけ専門Agentへ委譲します。任意のNative Agent Libraryとして [Freedom](https://github.com/yohi/freedom) を導入・承認している場合は、Kira（実装）、Andrew（読取り専用の設計・レビュー）、Meyrin（読取り専用の探索）を利用できます。専門Agentに権限がない外部調査、テスト実行、特権操作は親Agentが担当します。Primary Agent切替はChild Sessionの隔離ではなく、@ mentionのみで委譲が成立するわけでもありません。Hostの実効権限とAgent Libraryの制約に従います。Read-onlyはOS Sandboxではありません。JusticeはFreedomを必須とせず、Agent登録や実効権限の証明も行いません。

S4は設定済み候補、Policy、Native CatalogからGuidanceを選択します。すべてのTaskに最も高価なモデルを使うのではなく、役割に十分な能力を選びます。Availabilityは利用者設定であり利用枠の実測ではありません。UNKNOWNは推薦・Fallbackを停止するため、根拠なしに昇格させません。S4が利用不能なら、承認済みNative Model/Provider Policyの範囲内でのみ進め、許可経路がなければ対象Taskを停止します。S4は権限付与、Subagent起動、Provider失敗時のRetry、利用枠の強制を行いません。実行モデルを適用するのは、個別に有効化した[S4 Subagent Routing](#s4-subagent-routing)だけです。Model Managerは閲覧・Draft・Previewまでです。任意の [Model Presets](configuration.md#model-preset-configuration) はDaily・S4と独立したモデル固有Guidanceです。Contextへの追加成功だけで効果が確立したとは判断しません。

### レビュー・証拠・完了

レビューは重大なリスクを減らす手段であり、承認を集めること自体が目的ではありません。Findingの実害、証拠の確実性、対象範囲、緊急性を判断します。実証された障害は限定修正と回帰検証を行い、進行を妨げないリスクは記録またはBacklog化し、Owner判断に委ねます。権限、安全性、データ保全を確立できない操作はFail-Closedとしますが、無関係な作業まで機械的に停止しません。新規FindingやRevisionを理由に次の独立レビューを自動開始しません。初回レビューと必要な限定是正の後はHuman Owner Checkpointで停止し、具体的な必要性と承認がある場合のみ追加実施します。

Agentの完了申告、PlanのCheckbox、Reviewer報告、コマンド成功、実測された受入証拠は別物です。Daily Reportは正式判定ではありません。UNKNOWN、NOT_EVALUATED、EVIDENCE_MISSINGは観測された失敗ではなく、観測上の一致も完了・帰属・認可を証明しません。GAP-05はReviewer報告の観測であり、Justice自身の仕様適合判定ではありません。制約は [Daily Advisory](#daily-advisory) を参照してください。

### 実動作受入の自動化

Host・Plugin連携の変更では、承認されたOpenCode Agentが別の検証対象OpenCodeをPTY経由で操作できます。固定Hostと特定済みArtifact、隔離HOME/XDG/データ/Cache、専用Loopback Service、使い捨てGit Fixtureを用います。実Provider Credentialを継承させず、検証担当AgentのServiceを停止しません。Model Requestが必要ならMock Providerを利用し、Version、Revision、Artifact Identity、実際の画面状態、関連出力を記録します。必要に応じ独立Session・Project・Standaloneの境界を確認します。実TUI操作、直接RPC、Mock/Testの結果を区別し、Terminal Logの単純な文字列一致だけで成功判定しません。証拠不足はNOT_RUNまたはBLOCKEDであり、PASSやFAILに読み替えません。

これは検証手法であり、Justice組込みの自動検証Serviceではありません。[#456](https://github.com/yohi/justice/issues/456) のv6.7.2限定実機受入報告ではOpenCode 2.5.1上のDaily Advisoryで成立していますが、すべてのHost・Plugin組合せの保証ではありません。

### Human Owner Checkpointで終了

実際の成果物とIdentity、実行した検証と結果、観測された失敗、未確認事項、残余リスク、承認を要する判断を報告します。最小限の報告例は以下です。

```yaml
result: COMPLETED | PARTIAL | BLOCKED
deliverables: []
verification: []
observed_failures: []
not_verified: []
remaining_risks: []
unapproved_actions: []
checkpoint: HUMAN_OWNER_DECISION
stop_here: true
```

後続Task、追加レビュー、Merge、Release、環境変更を自動開始しません。承認された目的を達成し、進行を妨げるリスクが残らなければ終了します。別のHandoffや追加文書作成を既定の完了要件にはしません。

## Delegation

任意の [Delegation Map](configuration.md#delegation-map) は、Root Sessionに対して、`explorer`、`implementer`、`task-reviewer`、`final-reviewer` の各役割に合う登録済みNative Agentを示します。同梱の `justice-delegation-policy` Skillは、親が委譲の要否と推奨する実行方式を判断する助けになります。どちらもGuidanceのみで、認可・強制・起動は行わず、登録されていることは実行が許可されていることを意味しません。

### 実行方式

`superpowers:writing-plans` のハンドオフに対する実行方式は、Taskの指示に次の1行で書きます。

```text
実行方式: subagent-driven | native | auto
```

- `subagent-driven` または `native`: 利用者の明示選択です。Workflowは事前指定された実行方式として保持し、ハンドオフでは確認だけを行います。
- `auto`、または行なし: 親がSkillの基準で推奨し、通常のハンドオフで提示します。
- 利用者の明示指示（レビュー禁止、回数制限、承認範囲、実行方式）は常にSkillより優先されます。Skillは、指示がない部分を補うだけです。
- この行を解釈するParser、Hook、Schedulerはなく、親が読む運用上の取り決めです。

### 委譲先のモデル

Agentへ委譲できるかと、どのモデルでdispatchするかは別の問いです。Mapはモデルを推薦せず、モデルが表示されないことは委譲不能を意味しません。Skillは次の順でモデルを選びます。利用者の明示指示、次に既存のModel/Provider Policyに適合するモデル（例: S4がONのときのS4候補）です。どちらでも決まらない場合、親は推測や `model` の黙っての省略をせず、利用者に確認します。`model` の省略は利用者が許可した場合に限り（[S4 Subagent Routing](#s4-subagent-routing)のONは、Request markerを付けた呼び出しについて省略を許可します）、その場合の実効モデルは未確認です。

SkillはDelegation Mapが有効なときだけ登録され、MapにはDelegation Guidanceのための Skill への案内行だけが含まれます（Owner優先とモデル選択順序の短いヘッダー文を除く）。上記の語彙は、このページとSkillで説明し、Mapには載せません。

## Daily Advisory

OpenCode V2 Native TUIで観測したい作業の前にOpt-inします。Serverが状態とGitスナップショットを扱い、TUIはRPC結果を直接表示します。

| コマンド | 役割 |
| --- | --- |
| /justice-on | 観測Epoch開始・ベースライン取得 |
| /justice-off | 観測停止 |
| /justice-status | Session、ベースライン、独立したStrict Assurance状態 |
| /justice-review | 現在Sessionに帰属する観測のレビューDigest |
| /justice-review-project | Project全体のレビュー観測のDigest |
| /justice-review-raw | 既存の集計JSON（互換表示） |
| /justice-report | 読取り専用診断レポート |

HomeではDaily ONのみ空Sessionの作成と遷移を行ってから有効化できます。最初のプロンプトは遷移・結果表示を待ってください。他のDailyコマンドはSessionが必要で、S4・Model ManagerはSessionを作成しません。

Epoch中は通常どおり作業します。レポートはGitスナップショットを比較し、対応するテストコマンドを識別し、一意なPlan候補を診断します。候補はEpoch中に変更された、またはNative readが完了した`docs/superpowers/plans/<file>.md`です。候補なし・曖昧な場合は利用不能であり、最新ファイルを勝手に選びません。

Git取得では`--untracked-files=all`を使うため、未追跡Directoryは個々のPathに展開されます。Snapshotは最大2,000 Path、Hash計算は1 Fileあたり最大8 MiBです。上限や読取不能・通常File以外のPathにより完全なSnapshotを取得できない場合、STATUS/Reportは上限付きの件数や部分変更を表示することがありますが、全体を網羅した観測ではありません。件数を正確値として示すのは、Status一覧を最後まで解析できた場合だけです。出力の打切りやTimeoutを完全な一覧とは扱いません。部分観測から全体の変更ゼロ、帰属、Scope一致、受入判定を確立することはなく、証拠が不完全ならUNKNOWN/UNAVAILABLEのままです。都合のよいReportを得るために上限を引き上げたり、Fileを移動・削除したり、除外や`.gitignore`変更を加えたりしないでください。

| 診断 | 意味 |
| --- | --- |
| GAP-01 | 候補Scopeからの逸脱 |
| GAP-02 | 宣言されたCreate成果物の変更観測不足 |
| GAP-03 | 受入条件の証拠・限定的なテスト宣言との関連 |
| GAP-04 | Task・Stepの宣言情報。Task境界の判定はNOT_EVALUATEDのまま |
| GAP-05 | Superpowers Task Reviewerが報告したSpec Compliance不適合の観測（`OBSERVED_GAP / REVIEWER_REPORTED_GAP`）。適合報告はNOT_EVALUATEDのまま |

GAP-05はReviewerの報告の観測であり、Justiceの判定ではありません。残存リスクは次のとおりです。

- 他のPluginが、Subagentの配送に見せかけた合成メタデータを偽装できます。
- Reviewer自身が誤る可能性があり、Justiceは報告内容を検証しません。
- 報告とTaskの対応は、観測ではなくレビュー依頼によるDECLAREDです。
- 抽出はSuperpowersのレビューテンプレート形式に依存します。
- Reviewerがbackground作業を残すと、途中経過の配送（wrapper `state="running"`）で子の結合が閉じられます。後から届く最終報告はlate/duplicateとして扱われ採用されません。誤採用ではなく取りこぼしです。
- Host契約上起きないはずのchildID相関競合が起きても、採用済みのReviewは取り消されず、Reportは`correlation conflict`として不完全と表示します。
- Event Streamが終了すると観測は止まり、Reportは不完全と表示します。
- 実運用での検証は行っていません。

### 観測Contextと継続性の読み方

`/justice-on`、`/justice-status`、`/justice-report`は同じ`observation:`行を表示します。`/justice-status`は既存行の後に`continuity=`ブロックと`delegation`ブロックを追加します。

| 行 | 読み方 |
| --- | --- |
| `observation: instance= location= session= epoch=` | PathやSession IDではない短い相関Tokenです。ON・STATUS・Reportで比較します。`epoch=NONE`は有効なEpochがないことを示します |
| `continuity=ACTIVE` | このinstanceが有効なEpochを持ち、BaselineがREADYです |
| `continuity=ACTIVE_BASELINE_UNAVAILABLE` | 有効なEpochですがBaselineがREADYではありません。理由は既存の`reason=`行で示されます |
| `continuity=OFF_EXPLICIT_IN_THIS_INSTANCE` | このinstanceが明示的な`/justice-off`を記録しています（`offAt=`） |
| `continuity=OFF_HISTORY_UNAVAILABLE` | このinstanceはEpochを発行しました（`lastEpoch=`）が、遷移記録が利用できません（破棄または未記録）。OFFにしたかどうかはUNKNOWNです |
| `continuity=NO_EPOCH_IN_THIS_INSTANCE` | このinstanceはそのSessionのEpochを発行していません。ONが行われなかった証拠でも、再起動や場所変更の証拠でもありません |
| `continuity=UNKNOWN` | 診断自体が失敗しました。既存のSTATUS行は有効です |

- 記録がないことは、ONまたはOFFにしていない証明ではありません。
- `lastEpoch`はEpochを発行した事実であり、Baselineの確定ではありません。
- 別のWorktreeへ移動したら、以前の出力と`location=`を比較してください。[Session移動への追従](#session移動への追従)で移動先のEpochが開始されていなければ、移動先で`/justice-on`を実行してください。新しいEpochで過去の観測は復元されません。
- Tokenは同じProcessの同じModule instanceの中でのみ比較できます（メモリ上の一時鍵を使用）。永続化やinstance間の共有はありません。
- `delegation:`行は、設定・登録・Policy Skillの追加・Map注入件数を区別します。件数は、Sessionの記録を保持している間の検証済みRoot要求だけが対象で、累計ではありません。`delegation.provider=NOT_VERIFIABLE`と`subagent=NOT_OBSERVED`は、ProviderへのDelivery、Policy Skillの読込み、Native Subagentの利用をJusticeが観測しないことを示します。Contextへの追加はProviderへの配送ではありません。

独立したGit Worktree比較はWorktreeの変更であり、Agentの帰属を示しません。UNKNOWN、NOT_EVALUATED、EVIDENCE_MISSINGは制約・証拠不足であって失敗の証明ではありません。観測上の一致も正式PASSではありません。[技術仕様](../SPEC.md#daily-advisory)と[運用](operations.md)を参照してください。

### Sessionが別のWorktreeへ移動した後

OpenCodeはLocationごとに別のJustice instanceを持ちます。Sessionが移動すると（AgentがWorktreeを作成して`session.move`を呼ぶ場合など）、移動先のinstanceではDaily・S4 Advisory・S4 Subagent RoutingがすべてOFFで始まります。状態は引き継がれません。移動先で機能を再び有効にできるのは、有効にした[Session移動への追従](#session移動への追従)だけです。移動元のinstanceは状態を保持するため、戻ると再び表示されます。

Session移動への追従が無効の場合や、機能が再び有効にならなかった場合は、移動先で必要なものを明示的に再有効化してください。

```text
/justice-on
/justice-s4-on
/justice-s4-routing-on
```

`/justice-on`は移動先で新しいEpochを開始します。[Session移動への追従](#session移動への追従)ですでに開始されていた場合も同じです。それ以前の変更は帰属しません。再有効化するまで、`model`を省略したSubagent呼び出しをS4 Routingは補完しません。

`/justice-s4-status`と`/justice-s4-routing-status`は、`record=`、`scope=`と、必要に応じて`note=`、`next=`の行を末尾に追加します。

| `record=` | 読み方 |
| --- | --- |
| `ON` | このinstanceで有効です |
| `OFF_EXPLICIT_IN_THIS_INSTANCE` | このinstanceが明示的なOFFを記録しています |
| `ON_FAILED_IN_THIS_INSTANCE` | ここで最後に実行したONは有効になりませんでした |
| `ON_PENDING` | ONの処理中です |
| `NO_RECORD_IN_THIS_INSTANCE priorState=UNKNOWN` | このinstanceはそのSessionのON・OFFを扱っていません。他のinstanceについては何も示しません |
| `HISTORY_UNAVAILABLE priorState=UNKNOWN` | ここで扱いましたが記録が破棄されました（保持は最大256 Session） |

Dailyの有効なEpochがあるとき、`/justice-status`と`/justice-report`は`movement=`と`movement.note=`も表示します。

| `movement=` | 読み方 |
| --- | --- |
| `OBSERVED`（`observationGap=POSSIBLE`） | このEpoch中に`session.moved`イベントを受けました。戻った後の`continuity=ACTIVE`は、観測が途切れなかったことを意味しません。イベント受信後にストリームが終了した場合も`OBSERVED`のままで、`eventStream=ENDED`と表示されます。終了後の移動は数えません |
| `NOT_OBSERVED`（`observationGap=NOT_ESTABLISHED`） | 移動イベントを受けていません。完全な観測の証明ではありません |
| `UNKNOWN` | 移動イベントを1件も受けておらず、購読できないかストリームが終了しています。`eventStream=`がない場合は、移動情報の読取り自体に失敗しています |

`missedOperations=NOT_DETERMINED`は常に表示されます。何を、どれだけ、どの期間観測できなかったかをJusticeは判断しません。EpochとBaselineは変更しません。途切れのない記録が必要な場合は、先にWorktreeへ移動してから`/justice-run`を実行するか、`/justice-on`で新しいEpochを開始してください。

### Session移動への追従

[`options.followSessionMove`](configuration.md#follow-session-move)を、機能をONにした場所と移動先の両方で有効にすると、Sessionが同じRepositoryの別のWorktreeへ移動したとき、ONにしていた機能を移動先の最初の要求より前に再び有効にします。

| 引き継ぐ | 引き継がない |
| --- | --- |
| このSessionで**利用者が**ONにしたDaily Advisory、S4 Advisory、S4 Subagent Routing | 最後にOFFにした機能、一度もONにしていない機能。`/justice-run`がONにするのはDailyとS4だけなので、Routingは`/justice-s4-routing-on`を実行した場合だけ引き継ぎます |
| A→B→Cの移動と、元の場所への復帰 | 別のSession（子Sessionやforkを含む）、別のProjectやclone、Workspace |
| 利用者の意思だけ | Epoch、Baseline、Snapshot、観測内容。Dailyは移動先のHEADで`epoch=1`から始まり、S4は移動先の設定を読みます |

- 移動先で自分がONまたはOFFにした機能は、そのまま変えません。
- ある場所で行ったOFFは、別の場所に残っている以前のONも止めます（`OFF_BY_OWNER_ELSEWHERE`）。これはJusticeがそのOFFを覚えている間だけです。24時間の無操作、システム時計の巻き戻り、128 Sessionの超過、別cloneでのONがあると、破棄されていないInstanceは以前のONを保持し続ける可能性があります。
- 待つのは最大5秒です。間に合わなかった機能はその場所ではOFFのままで、後から有効になることはありません。`/justice-on`、`/justice-s4-on`、`/justice-s4-routing-on`を実行し直してください。機能の起動に失敗した場合（S4設定の不正など）、Server再起動後、同じ場所でPluginが作り直された場合も同じです。
- `/justice-status`には`followSessionMove=ENABLED`または`UNAVAILABLE (CONFIG_INVALID | CONTEXT_UNAVAILABLE | ROOT_UNVERIFIED | SHARING_UNAVAILABLE | HOOK_FAILED)`が表示されます。`ENABLED`は各機能の状態ではありません。状態はDaily、S4、RoutingのSTATUS行で確認してください。
- [診断トレース](#診断トレース)が有効なら、`FOLLOW`行で判定内容を確認できます。`FOLLOW ARRIVED daily=… s4=… routing=…`（`REACTIVATE`は再有効化を試行、`LOCAL_STATE`はこの場所で操作済み、`OWNER_OFF`、`NOT_PERMITTED`）、`FOLLOW WAIT_LIMIT`（5秒を超過）、`FOLLOW REFUSED reason=…`（`OTHER_REPOSITORY`、`ROOT_UNVERIFIED`、`SUPERSEDED`）です。各機能の成否は、通常の`DAILY ON`、`S4 ON`、`S4 ON_FAILED`、`ROUTING ON`行に表示されます。
- 再び有効になっても、AgentがGuidanceに従うこと、Routingが適用されること、Providerに届くことは保証しません。

### Agentへの状態表示

[`options.sessionState`](configuration.md#session-state-context)を有効にすると、Root Sessionの要求ごとに、現在のLocationでのDaily Advisory、S4 Advisory、S4 Subagent Routingの状態を示す短いブロックが付きます。状態と理由コードは`/justice-status`、`/justice-s4-status`、`/justice-s4-routing-status`と同じです。移動後は移動先の状態を示すため、[Session移動への追従](#session移動への追従)で再び有効になった場合を除き、通常は`NO_EPOCH_IN_THIS_INSTANCE`または`NO_RECORD_IN_THIS_INSTANCE`付きのOFFになります。

- ONでない機能がTaskに必要な場合、ブロックはAgentに、対応するコマンドを一度だけ伝えるよう求めます。実行するのは利用者だけで、自動では有効になりません。Agentがこの文面に従うことは保証できません。
- 明示的にOFFにした機能と、記録の喪失が分かっている機能（`OFF_HISTORY_UNAVAILABLE`、`HISTORY_UNAVAILABLE`）のコマンドは案内しません。対象は、このInstanceが観測できる範囲に限られます。別のLocationで行ったOFFは、[Session移動への追従](#session移動への追従)を通じてのみ反映されます。ここでONだった機能は`OFF_BY_OWNER_ELSEWHERE`として停止し、コマンドは案内しません。ここでONでなかった機能は再有効化を見送るだけなので、記録なしと表示され、コマンドが案内されることがあります。追従が無効の場合や、OFFを記憶していない場合は、別の場所のOFFは確認できません。また、一度もONにせずに行ったDailyのOFFは、記録が失われると記録なしと区別できません。
- `UNKNOWN (LOCATION_MISMATCH)`は、このInstanceが担当するLocationにSessionがいないことを示します。ONを意味することはありません。
- Routingの`ON`は利用者のopt-inだけを示します。S4 AdvisoryがONでない間は効果がなく、モデルが補完された証拠にもなりません。
- Sessionを移動せずに別のWorktreeで作業しても、ブロックは変わりません。

### 診断トレース

[`options.diagnostics`](configuration.md#diagnostic-trace)を有効にすると、`/justice-status`の末尾に`trace`で始まる行が追加されます。これは過去の観測記録です。認可、現在の状態、完了判定、Providerへ届いた証拠のいずれでもありません。次はSessionが別のWorktreeへ移動した後を想定した合成例です。

```text
trace: past events of this session, not current state. sharing=PROCESS events=4 dropped=0
trace.instance: 1111111111111111 loc=OTHER_1 started=2026-12-26T10:00:00Z ended=NOT_OBSERVED context=REGISTERED
trace.instance: 2222222222222222 loc=HERE started=2026-12-26T10:05:00Z ended=NOT_OBSERVED context=REGISTERED instanceUnattributed=NONE
trace.1: 2026-12-26T10:01:00Z 1111111111111111 OTHER_1 DAILY ON epoch=1 baseline=OK
trace.2: 2026-12-26T10:02:00Z 1111111111111111 OTHER_1 S4 ON
trace.3: 2026-12-26T10:05:00Z 1111111111111111 OTHER_1 MOVED AWAY to=HERE
trace.4: 2026-12-26T10:06:00Z 2222222222222222 HERE CONTEXT ADDED daily=OFF:NO_EPOCH_IN_THIS_INSTANCE s4=OFF:NO_RECORD_IN_THIS_INSTANCE routing=OFF:NO_RECORD_IN_THIS_INSTANCE
```

このほかに`trace.process`、`trace.coverage`、`trace.note`、`trace.location`の行が出力されます。

| 行 | 意味 |
| --- | --- |
| `trace` | このSessionで保持しているイベント数と、破棄した古いイベント数。`sharing=INSTANCE_ONLY`はこのInstanceの記録だけを参照できることを示します。 |
| `trace.process` | Server Process内の全Sessionに関する値。記録開始時刻、追い出されたSession数、記録失敗数です。 |
| `trace.instance` | 表示するイベントに関係するInstance。Locationのラベル、開始時刻、観測できた場合の終了時刻、Session State ContextのHook登録状況です。`instanceUnattributed`はこのInstanceでSessionに帰属できなかった観測数です。 |
| `trace.N` | 到着順の1イベント。時刻、Instance、記録したLocation、イベントです。`count=`は繰り返しを示します。 |
| `trace.coverage` | 観測しない項目。起動、Native Tool以外でのWorktree作成、Providerへの到達、LLMの振る舞い、Native実行です。 |

- `HERE`や`OTHER_1`は記録した場所のラベルであり、Sessionの現在地ではありません。観測した移動を示すのは`MOVED`行だけです。
- イベントがないことは、何も起きなかった証拠になりません。
- `CONTEXT ADDED`は要求にブロックを追加したことだけを示します。Providerへ届いたことや、Agentが従ったことは示しません。
- 記録はOpenCode Server Processのメモリ上にあり、最大32 Session、Sessionごとに40イベントです。ディスクには保存しません。TUIを終了しても残る場合があり、Serverを再起動すると消えます。
- 設定をOFFにすると、そのInstanceでは記録と表示を停止しますが、過去の記録は消去しません。再びONにしても状態は復元しません。
- 事後診断で分かるのは、その時点で記録された内容だけです。記録していない出来事は後から再構成できません。

## S4 guidance

[モデル設定](configuration.md#s4-model-configuration)を用意するかModel ManagerでDraftを作ります。対象Sessionで/justice-s4-on、/justice-s4-statusを実行し、親Agentに該当する名前付きRequestを参照するよう指示します。Request名は利用者定義です。SuperpowersのSkillを変更せずImplementer・Reviewerに別Requestを利用できます。

/justice-s4-offで以後のGuidanceを停止します。既に供給されたContextは消えません。設定編集後は明示的にONし直します。Active Snapshotは自動更新されず、再有効化失敗時も以前のSnapshotは復活しません。

S4 AdvisoryはAgent起動・Native Model上書き・Provider失敗時の再試行・利用枠取得を行いません。推薦に従うかは親Agentが判断します。Git linked worktreeでは、Gitの管理ファイルの構造検査に通った場合に限り、S4・Delegation Map・Model ManagerがGlobalとProjectの`justice.jsonc`を読みます。この検査が示すのは構造的整合性（structural consistency）であり、真正性（authenticity）や認可（authorization）ではありません。Project層はWorktree自身の`.opencode/justice.jsonc`で、メインリポジトリからの継承も上位ディレクトリの探索もありません。bare repository由来・prunable・移動済み（`git worktree move`後の旧パス）のWorktreeは利用不可で、それ以外も安全側（fail closed）で停止します。Workspaceは対応外で、Model ManagerのSaveも引き続き利用できません。

各値の根拠となるroot検証は`MAIN`・`LINKED_WORKTREE`・`UNVERIFIED`・`UNKNOWN`で表示されます。表示箇所はS4の`Snapshot Project Root`と`Current Project Root`（STATUS）行、ON失敗時の`projectRoot=`、Model Managerの`Project Root`行、Dailyの`delegation.projectRoot`です。`UNKNOWN`はその出力に対応する検証結果が無いことを意味します。`projectRoot=MAIN`または`LINKED_WORKTREE`を伴う`CONTEXT_UNAVAILABLE`に限り、rootは検証済みですがGlobalまたはProject設定の場所を特定できない、または設定ファイルを読めないことを示します。それ以外の失敗では、タグはroot検証結果だけを示します。

### S4 Subagent Routing

Routingは独立した同意設定で、すべてのSessionで既定はOFFです。S4をONにしても有効にならず、RoutingをONにしてもS4は有効化されません。

- `/justice-s4-routing-on` — 選択中のSessionで有効化します。
- `/justice-s4-routing-off` — 無効化します。
- `/justice-s4-routing-status` — 有効化状態とmarkerの書式を表示します。

利用するには、S4を有効化してRoutingをONにします。両方がONの間は、リクエストごとに渡されるS4 GuidanceがRoutingのONを親Agentに知らせるため、利用者が伝える必要はありません。Guidanceの上限8,192文字を超える場合、この通知は省略されます。その場合は利用者がAgentに伝えてください。通知は同意設定がONであることだけを示し、呼び出しにRoutingが適用された証明ではありません。会話でRoutingを使わないよう伝えた場合、通知はその指示に従うようAgentに求めますが、Justiceは会話の内容を読まず、同意設定はONのままです。確実に停止するには `/justice-s4-routing-off` を実行してください。Agentは `model` を指定せずに `subagent` を呼び、`description` を `[justice:<Request ID>]` と半角スペース1つで始めます。JusticeがS4候補のモデルを補完し、markerを取り除きます。

次のいずれかに当てはまる場合、Justiceは呼び出しをAgentが書いたまま変更しません。既存の子 `sessionID`、明示 `model`、Agentに設定されたモデル、markerの欠落・不正・未知、Agentの不一致、S4 Snapshotの利用不可、確認中の同意設定・S4有効化・Sessionの変化です。この場合の子のモデルはNative OpenCodeの選択に従い、Justiceは確認しません。

Homeから `/justice-run` を実行すると、Sessionの作成直後に対象が送られるため、最初のリクエストの時点でRoutingをONにはできません。後からONにするか（以降のリクエストに通知が付きます）、先にSessionを開いてRoutingをONにしてから `/justice-run` を実行してください。

ONまたはSTATUSの `reason=HOOK_UNAVAILABLE` は、このHostではRoutingを実行できず、何も有効化していないことを示します。Justiceより後に別のPluginが呼び出しを変更する可能性があり、実モデルがmarkerを付ける保証もありません。

## Model Manager

既存Session内で/justice-modelを実行します。S4がOFFでも利用でき、開くだけでONにはなりません。

1. Status / Effective Configurationで状態を確認します。新形式の両ファイルが無い場合、Quick Setupで既存設定を上書き・自動移行せず新規Draftを作れます。
2. GlobalまたはProjectのSave targetを選びます。切替時は確認後にDraftが破棄されます。Globalは他Projectにも影響し得ます。PolicyはGlobalのみです。
3. Model Aliases、Agents、Categories、Requests、Profiles、Global Policyで変更案を作ります。Native Provider/Model/Variant、Alias、検証付き手入力を使え、候補Chainを並べ替えられます。RequestはProfile差分とは別です。
4. Preview Changesで生の変更、有効構成、Profile、Compiler状態（COMPILED、Catalog利用不能ならSKIPPED）を確認します。Previewは書き込みません。
5. Manual Edit Guidanceを手動反映します。SET/REMOVE、パス、非表示billingRefは[設定](configuration.md#manual-editing-and-revisions)を参照してください。
6. Reloadで保存済みrevisionを確認し、必要ならS4を明示的にONします。

直接Saveは利用できません（NO_SAFE_CONDITIONAL_UPDATE）。Native Modelへの適用もありません。閲覧画面はNext/Closeでページ送りし、選択メニューにはHostの検索欄が残ります。反映しない場合はDiscard DraftまたはCloseを使います。SessionのないHomeでは案内のみです。

## Strict Assurance

固定Owner Packageと検証済み読取り専用境界を必要とする独立した単一Task向けOpt-in診断です。既定OFFで、Daily Advisoryから昇格しません。[契約](../SPEC.md#strict-assurance-and-offline-diagnostics)を参照してください。架空の承認Digestや書込み可能な入力Mountを使用しないでください。

## V1 workflow

以下はV1専用でV2には提供されません。

```text
/justice-start ship the feature --design docs/design.md --plan docs/plans/feature.md
/justice-implement --plan docs/plans/feature.md --approved
```

最初のコマンドで設計・計画準備のGuidanceを受けます。人間の承認・マージを別途確認後、2つ目を実行します。対象委譲1回分のArmであり、Taskを起動しません。後続の対象委譲も明示的にArmします。予約済みチャットFallback Markerは動作するコマンドではありません。

V1はTask補強、フィードバック、再試行・ループ助言、Wisdomも提供します。JusticeはPR作成やマージを直接行いません。パス・認可規則は[SPEC](../SPEC.md#v1-workflow-integration)を参照してください。

## Review summary

公開Tool justice_reviewはレビュー情報を読み取ります。V1は承認境界を通じたScope付き解決要求に対応しますが、V2には互換承認チャネルがなく拒否します。V2 TUIのレビューコマンドは読取り専用です。

| コマンド | 役割 |
| --- | --- |
| /justice-review | 現在Sessionに直接帰属する観測のDigest（CURRENT_SESSION） |
| /justice-review-project | Project全体のレビュー観測のDigest（PROJECT_ALL）。Scope別のopen/resolved件数付き |
| /justice-review-raw | 既存の集計JSON（Project All・機械可読）。Findingの説明は含みません |

Digestは、state・open/resolved件数・`shown=`・コマンド案内をFindingより前に表示します。FindingにはダイアログのNextで到達します。要約は複数ページにまたがる場合があります。

Digestの読み方:

- Current Sessionへの帰属は、レビュー項目を最後に観測した記録のSessionです。現在のTaskや親子Sessionは網羅しません。Findingが0件でも問題がないことを意味しません。
- `state`は次のいずれかです。
  - NO_PROJECT_REVIEW_RECORDS: Projectにレビュー観測がなく、Findingの有無は不明です。
  - NO_SESSION_ATTRIBUTED_OBSERVATION: このSessionに直接帰属する観測がなく、帰属は不明で観測範囲は限定的です。
  - SESSION_OBSERVED_NO_OPEN: このSessionに帰属する観測にopenなFindingはありません。
  - PROJECT_OBSERVED_NO_OPEN: 観測されたProjectのレビュー記録にopenなFindingはありません。
  - OPEN_FINDINGS_PRESENT: openなFindingを重大度順に列挙します。
- ログ読取りに失敗した場合は固定文言のLOG_READ_FAILEDを表示し、Findingの有無は不明です。ログ行にはrecords_returned、integrity（VIOLATION_OBSERVED／NO_VIOLATION_OBSERVED／UNKNOWN）、completeness（PARTIAL／UNKNOWN）を表示し、読取りの完全性は確認済みとしません。返却件数が0でも記録が存在しないとは限りません。ログスナップショットで整合性違反を観測した場合はPARTIALと表示します。
- 上限: Findingは100件、Scopeは20件まで表示し、残りは`omitted=`で示します。説明・場所の文字列は200・120文字で切り詰めます。Scopeは内部のSession・Call・Task IDを出さないため、digestごとの不透明なラベル（`Scope 1`、`Scope 2`…）で表示します。ラベルは同一digest内でのみ対応し、digest間で安定せず、識別子ではありません。
- /justice-review-rawは互換経路で、説明を含みません。

Digestは観測したレビューログの診断であり、正式な判定・認可ではありません。Findingがあっても、それだけで修正・停止・追加レビューは要求されません。
