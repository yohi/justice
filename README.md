# Justice Plugin

> Superpowers と oh-my-openagent を繋ぐ神経系プラグイン。

![Tests](https://img.shields.io/badge/tests-2193%20passing-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-6.x-blue)
![Bun](https://img.shields.io/badge/runtime-Bun-black)

## これは何？

Justice は、以下の2つの間のギャップを埋める **OpenCode プラグイン** です。

- **[Superpowers](https://github.com/oh-my-openagent/superpowers)** — Markdownのプランファイルを通じた宣言的なAIプロジェクト管理
- **[oh-my-openagent](https://github.com/oh-my-openagent)** — `task()` ツールを備えたイベント駆動型のAI実行エンジン

Justice がない環境では、`plan.md` のチェックボックスリストと `task()` への委譲呼び出しの間に自動的な連携はありません。Justice は「神経系」として機能することでこのギャップを埋めます。具体的には、委譲の意図を検出し、プランを解析し、コンテキストをパッケージ化し、結果を処理し、さらに得られた学習内容を今後のタスクにフィードバックします。

## アーキテクチャ

```text
Superpowers (頭脳)               Justice Plugin (神経系)                 oh-my-openagent (手足)
─────────────────────       ────────────────────────────────────    ────────────────────────
plan.md                 →   v1: フック層 (Hook Layer):            →   task()
design.md               →     plan-bridge (Message/PreToolUse)  →   background_output()
role-prompt.md          →     task-feedback (PostToolUse)        ←   compaction イベント
                        →     compaction-protector (Event)        ←   loop-detector イベント
                        →     loop-handler (Event)
                             ↕
                             v2: Quality Control Plane (Observation & Gate):
                               observation-handler (全 tool/message 観測)  ←   tool.execute.*
                               → ObservationLogStore (.justice/events/**.jsonl) ←   message.*
                               → State Projection (.justice/state.json)
                               → Gate Engine (.justice/gate.yaml) → advisory
                               → Review Aggregator → `justice_review` tool
                             ↕
                             コアロジック層 (純粋関数、I/Oなし):
                               PlanParser · TaskPackager · ErrorClassifier
                               DependencyAnalyzer · CategoryClassifier
                               WisdomStore · LearningExtractor · ...
                             ↕
                             ランタイム / ネイティブ境界:
                               NodeFileSystem · Linux Review Artifact Provider
                               (Rust N-API openat2/renameat2 記述子相対 I/O)
```

### 主な設計原則

- **フックファースト (Hook-First)**: 全ての機能は OmO のライフサイクルフックとして実装されます。
- **純粋なコア (Pure Core)**: ビジネスロジックは OmO に一切依存しておらず、完全にユニットテスト可能です。
- **フェイルオープン (Fail-Open)**: I/O エラーによって実行がクラッシュすることはありません。プラグインはグレースフルに縮退します。
- **不変型の利用 (Immutable Types)**: 予期せぬ状態変更を防ぐため、すべてのインターフェースで `readonly` を使用します。

## クイックスタート

### S4 model guidance（OpenCode V2、Advisory-only）

> 開発中の機能です。S4は実行認可、料金・利用枠の強制、Native実行の保証ではありません。Daily AdvisoryおよびStrict Assuranceとは独立しています。Workspace付きのLocationはサポート対象外で、Workspaceの完全隔離は保証されません。

固定OpenCode v2.3.2・Superpowers v7.0.2でのMock Runtimeは限定的に成立しています。Task 8では、実ControllerによるGuidance参照とImplementerの選択、Native Message上のモデル一致、実装および18/18テスト成功が限定的に観測されたと報告されています（[Issue #357](https://github.com/yohi/justice/issues/357)、Evidence原本・テストは独立再検証されていません）。Reviewerは未起動、S4 OFF対照は不成立、Provider Request単位の直接相関はUNKNOWNです。S4による因果的な改善や品質・速度・費用の改善効果は未確立です。Task 8は `PRACTICAL_PILOT_PARTIAL / CLOSED_WITH_LIMITATIONS`、Merge・Release・Production Opt-inはHOLDです。

S4は、利用者が定義した**複数の名前付きRequest**を、Agent・Category・モデル許可条件に照らして決定的に解決し、その結果をON中のSessionの親Agent Contextへまとめて供給します。どのRequestを使うか（例: ImplementerにはどのAgent、Reviewerにはどのモデル）は親Agent（Superpowers等）が現在のTaskに応じて選びます。Justiceは分類・委譲・実行・モデル上書きを行いません。

#### 設定

`opencode.jsonc` のJusticeプラグインの `options.s4` に指定します。下のAgent・provider・model名は説明用で、実在するNative subagentとモデルに置き換えてください。

```jsonc
{
  "plugins": [{
    "package": "@yohi/justice",
    "options": {
      "s4": {
        "registry": {
          "categories": [
            {"id": "implementation", "profile": "impl-profile", "enabled": true},
            {"id": "review", "profile": "review-profile", "enabled": true}
          ],
          "profiles": [
            {"id": "impl-profile", "enabled": true, "candidates": [{"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}]},
            {"id": "review-profile", "enabled": true, "candidates": [{"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}]}
          ],
          "bindings": [
            {"agent": "example-coder", "category": "implementation", "nativeAgent": "example-coder"},
            {"agent": "example-reviewer", "category": "review", "nativeAgent": "example-reviewer"}
          ],
          "workers": [
            {"category": "implementation", "nativeAgent": "example-coder"},
            {"category": "review", "nativeAgent": "example-reviewer"}
          ]
        },
        "agents": [
          {"agent": "example-coder", "profile": "impl-profile", "categories": ["implementation"], "allowed": [{"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}]},
          {"agent": "example-reviewer", "profile": "review-profile", "categories": ["review"], "allowed": [{"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}]}
        ],
        "ownerAllowed": [
          {"provider": "example-a", "model": "model-a", "billingRef": "budget-a"},
          {"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}
        ],
        "allowedAgentCategoryBindings": [
          {"agentId": "example-coder", "categoryId": "implementation", "profileId": "impl-profile"},
          {"agentId": "example-reviewer", "categoryId": "review", "profileId": "review-profile"}
        ],
        "allowedCategoryWorkerBindings": [
          {"categoryId": "implementation", "workerAgentId": "example-coder", "profileId": "impl-profile"},
          {"categoryId": "review", "workerAgentId": "example-reviewer", "profileId": "review-profile"}
        ],
        "availability": [
          {"candidate": {"provider": "example-a", "model": "model-a", "billingRef": "budget-a"}, "state": "AVAILABLE"},
          {"candidate": {"provider": "example-b", "model": "model-b", "billingRef": "budget-b"}, "state": "AVAILABLE"}
        ],
        "requests": {
          "implementer": {"agent": "example-coder", "category": "implementation"},
          "reviewer": {"agent": "example-reviewer", "category": "review"}
        }
      }
    }
  }]
}
```

- `requests` のキー（`implementer`、`reviewer` など）は**利用者が自由に命名**します。Productionコードに役割名は固定されていません。各Requestには `agent` または `category` の少なくとも一方が必須で、両方も指定できます。`explicit` はこれらに追加して候補全体を指定するもので（置換されません）、単独では指定できません。`allowFallback` もRequest単位で指定できます。
- 上限は**16 Request**です。16件を超える設定ではS4は登録されません。親Contextへ供給するGuidanceの上限は**8192文字**で、この文字数制限に収まらないRequestは省略した旨が表示されます。Request IDは英数字で始まる `[A-Za-z0-9._:/-]`（最大256文字）に限られます。IDや設定値は命令文としてContextに入りません。
- 単一Requestの従来形式（トップレベルの `agent` / `category` / `explicit` / `allowFallback`）も使えます。内部では `default` という名前の1件のRequestとして扱います。**`requests` と同時に指定するとS4は登録されません**（優先順位による解釈は行いません）。Requestが1件も無い設定、空の `requests`、`agent` も `category` も無いRequestも登録されません。
- 設定が不正ならS4のGuidanceだけが停止し、通常のOpenCode動作は継続します。`ownerAllowed` 等の共有設定が構造的に不正な場合は全Requestが停止します。1件のRequestだけが解決できない場合（未許可モデル、利用可否不明など）は、そのRequestだけが `UNAVAILABLE`（理由付き）になり、他のRequestはそのまま案内されます。Request間で候補が混ざる・暗黙にFallbackされることはありません。
- `billingRef` は利用者の識別子で、契約や課金を検証しません。`availability` は利用者が与える根拠で、Hostが残量や追加料金を確認した結果ではありません。未確認なら `UNKNOWN` としてください。

#### 新形式: `justice.jsonc`（モデル構成・Alias・Profile）

`options.s4` の代わりに、2層のJSONCファイルでモデル構成を書けます（Advisory-onlyのまま。Native実行モデルへの適用は未実装）。

| 層 | 場所 | 内容 |
| --- | --- | --- |
| Global | `$XDG_CONFIG_HOME/opencode/justice.jsonc`（未設定・空なら `~/.config/opencode/justice.jsonc`。固定OpenCode v2.3.2と同じ規則） | 全項目。`policy` はGlobalだけに書けます |
| Project | 検証済みProject root直下の `.opencode/justice.jsonc` | `policy` 以外。同じIDの定義を**定義単位で置換**します |

Global（下の例は単体テストで実際に読み込み・解決しています。名前は説明用で、実在するNative subagentとモデルに置き換えてください）:

<!-- s4-model-config-example:global -->
```jsonc
{
  "schemaVersion": 1,
  "modelAliases": {
    "coding": { "models": ["example-a/model-a", "example-b/model-b"] },
    "fast": { "model": "example-b/model-b" }
  },
  "agents": {
    "example-coder": { "model": "@coding", "categories": ["implementation"] },
    "example-reviewer": { "model": "@fast", "categories": ["review"] }
  },
  "categories": {
    "implementation": { "model": "@coding", "agent": "example-coder" },
    "review": { "model": "@fast", "agent": "example-reviewer" }
  },
  "requests": {
    "implementer": { "category": "implementation", "allowFallback": true },
    "reviewer": { "category": "review" }
  },
  "profiles": {
    "economy": { "modelAliases": { "coding": { "model": "@fast" } } }
  },
  // 明示Policy: 許可・billingRef・availabilityの唯一の根拠（Globalのみ）
  "policy": {
    "models": {
      "example-a/model-a": { "billingRef": "budget-a", "availability": "AVAILABLE" },
      "example-b/model-b": { "billingRef": "budget-b", "availability": "UNKNOWN" }
    },
    "agents": {
      "example-coder": { "models": ["example-a/model-a", "example-b/model-b"], "categories": ["implementation"] },
      "example-reviewer": { "models": ["example-b/model-b"], "categories": ["review"] }
    }
  }
}
```

Project（このProjectだけ `economy` Profileを選ぶ例）:

<!-- s4-model-config-example:project -->
```jsonc
{ "schemaVersion": 1, "activeProfile": "economy" }
```

- **明示Policy**: 候補になれるのは `policy.models` にあるモデルだけです。`billingRef` / `availability` はPolicyからのみ取得し、Project・Profileで許可の追加、`billingRef` の変更、`UNKNOWN` から `AVAILABLE` への変更はできません。Agentごとの許可モデル・許可Categoryは `policy.agents` で明示し、Agent側の `categories` との積集合だけが有効です。モデル指定だけから許可は生成されません。Globalファイルも真正なOwner認可の証明ではありません（Agentが書き換え得ます）。
- **Alias / Chain / Profile**: `@alias` はモデル候補の列を表し、外側から左→右の順に展開されます。未定義・循環・重複・上限超過は構成全体を拒否します。`activeProfile` はProjectの指定が優先され、選ばれたProfileの差分を一度だけ定義単位で適用します（継承なし、未知のProfileは拒否）。新形式のCategory指定は既存の `categoryAgentProfile: "IGNORE"` 相当です。
- **Native Catalog**: ON時のNativeモデル一覧と照合します。`type` 未指定はchatとして扱い、明示的なchat以外・無効なモデル・Native側に無いVariantは候補から除外されます（肯定的な推薦になりません）。宣言したAgentがNative一覧に無い場合は構成全体が無効です。
- **FallbackとUNKNOWN**: 後続候補へ進むのは、先行候補の `availability` が既知の `UNAVAILABLE` で、かつそのRequestが `allowFallback: true` の場合だけです。`UNKNOWN` は（`allowFallback` があっても）そこで停止し、`UNKNOWN_AVAILABILITY` を表示します。`explicit` は別モデルへFallbackしません。Chainの順序だけで実行時の再試行は起きません。
- **旧形式との関係**: 新形式ファイルが**両方とも存在しないことを確認できた場合だけ**、従来の `options.s4` を従来どおり使います（旧形式のSTATUS・Guidanceは変わりません）。新形式ファイルと `options.s4` が同時にあると混在として `CONFIG_INVALID` になり、旧設定へ暗黙にFallbackしません。どちらも無い場合のONは `CONFIG_INVALID` です（プロジェクトrootを検証できない場合は `CONTEXT_UNAVAILABLE`）。どちらも無い場合のSTATUSは `state=OFF`、OFFは `OK` を返します（従来は3つとも固定の `CONFIG_INVALID` でした。表示の変更です）。
- **読込みとrootの検証**: 設定ファイルは**ONごとに**読み直します（Hostの再起動は不要）。読取りはGlobal/Projectの固定パスだけで、1ファイル256 KiBを超えるものは読む前に拒否します。Projectは、公開Locationの `project.directory` と `project.canonical` が同じ実体で、実際の `.git` ディレクトリを持つ主Worktreeであり、Sessionのディレクトリがその内側にある場合だけ検証済みとします。別Worktree・Workspace・ディレクトリ不一致・root不明・設定パス配下のsymlinkや読取り不能は、ファイルが無いとはみなさず `CONTEXT_UNAVAILABLE` になります（この場合は旧形式の `options.s4` も使われません）。XDG / `~/.config` の基底ディレクトリが無い場合、`justice.jsonc` 自体がsymlinkの場合、Project側の `.opencode` がsymlinkの場合も読取り不能として扱い、`CONTEXT_UNAVAILABLE` になります。これは `options.s4` だけを使っている利用者にも適用されます。
- **再ONで反映**: 有効なSnapshotは**ON時点**の構成（選択Profile・2層のrevision）に固定され、ファイルを変えても既存Sessionには反映されません。別Sessionや同じSessionでの明示的な再ONで新しいrevisionになります。不正な構成でONに失敗した場合は、そのSessionはOFFになり、古いSnapshotは復活しません。
- **STATUSの追加行**（新形式のSnapshotだけ。旧形式の表示は変わりません）: `Profile` / `Profile Source`、`Active Snapshot Revision`（ON時）と `Current File Revision`（STATUS時点のファイルの読み取り観測であり、適用ではありません）、`Revision State`（`CURRENT` / `CHANGED_REQUIRES_REON` / `UNKNOWN`）、出所別の定義数を表示します。現在のファイルが読めなければ `UNKNOWN`、両方無ければ `ABSENT` です。表示は安全なID・digest・件数だけで、`billingRef`・絶対パス・生のエラーは出しません。
- **非実行保証**: 新形式でも推薦だけです。Native Agentの設定変更・モデル上書き・自動委譲・実行時の再試行・新しい公開Toolの追加は行いません。設定解決に成功しても、Native実行に適用されたことを意味しません（Native execution `NOT_VERIFIED`）。

#### 操作

- S4の3コマンド `/justice-s4-on`・`/justice-s4-off`・`/justice-s4-status` は**Native TUIのみ**で提供します（TUI Plugin `@yohi/justice/tui` のslashコマンドとコマンドパレット）。TUIは専用Native RPC `justice-s4-advisory.execute` を1回だけ呼び、Server Pluginが唯一の状態保持者です。prompt・synthetic message・追加のLLM呼び出し・モデル上書きは行いません。
- 対象Sessionで `/justice-s4-on` を実行すると、その時点のNative Agent / Modelの一覧を取得し、次のAgent処理から全Requestの案内が親Agent Contextに入ります。`/justice-s4-off` でそのSessionの以後の案内が止まります（既に履歴へ入った案内は消えません）。ON/OFFが成功した場合だけ成功Toastを表示し、`REJECTED`/`UNAVAILABLE`（後着操作による `SUPERSEDED` を含む）は理由をDialogに表示します。
- `/justice-s4-status` は利用者へ直接Dialogで表示します（Agent Contextへは送りません）。表示は**要求時点のSnapshot**で、以後の状態を保証しません。全Request（最大16件）を省略せず、長い場合は既存のDialogページ送り（Next/Close）で表示します。複数ページを安全に表示できない環境では、途中までの結果ではなく固定の `UNAVAILABLE` を表示します。表示は設定値と推奨値の比較であり、Native実行で使われたモデルの観測ではありません（Native execution `NOT_VERIFIED`）。
- RPCのタイムアウト（45秒）・切断時は結果を `UNKNOWN` とし、自動再試行しません。`/justice-s4-status` で確認してください。同じSessionで実行中のS4コマンドがある間は重複実行せず、Sessionを選択していない画面（home）ではRPCもSession作成も行いません。結果表示の前やページ送りの前後にSession・作業ディレクトリが変わった場合、旧結果は表示しません（別クライアントによる変更や、一時的な離脱・復帰の検知は保証しません）。
- **非TUI環境での互換性変更（Owner承認済み）**: 以前のServer `command.transform` による3コマンドは撤去しました。TUI Pluginが読み込まれない環境（TUIを使わない利用など）では、S4の3コマンドは提供されません。代替CLIや暗黙のfallbackはありません。S4のContext guidance hookは、Serverが `rpc.register` に対応している場合にのみ登録されます。
- Default OFF・Session単位です。子Sessionへ自動でONにはならず、別Sessionへも伝播せず、再起動後はOFFです。ONは人間由来の認証操作ではありません。
- Session ID・Project ID・Directoryが一致しない場合は供給しません。Workspace付きのPlugin LocationではS4は登録されません。
- Snapshotは**ON時点**のものです。後の変更は反映されないため、必要ならOFF後にONし直してください。

#### `/justice-model`（Model Manager、Native TUIのみ）

`/justice-model` は、上記 `justice.jsonc` のモデル構成を**閲覧・Draft編集・Previewする**単一のNative TUIコマンドです（slashコマンドとコマンドパレット。既存のDaily 5コマンド・S4 3コマンドは変わりません）。TUIは専用Native RPC `justice-model-config`（`read` / `preview` / `save`）だけを呼び、Server Pluginが設定管理の唯一の正本です。TUIが持つのは**未保存のDraftだけ**で、独自の設定ストアはありません。prompt・synthetic message・LLM・公開Tool・Session作成は使いません。

> **現在の制約（重要）**: **設定ファイルへの保存（Save）は利用できません**。hash比較とatomic renameだけでは、通常の外部Editorとの競合を排除する原子的なcompare-and-swapにならず、それを排除できる安全な契約が成立していないためです。Serverは書込み能力を持たず、`Save` 操作はメニューに出ません（Saveは `UNAVAILABLE`、理由 `NO_SAFE_CONDITIONAL_UPDATE`）。代わりに **Manual Edit Guidance** が、Previewで検証済みの「どのファイルのどのキーをどう変えるか」を表示します。Native実行モデルへの適用・強制も**未実装**です（Native application `NOT_ENABLED`）。

**使い方**

1. 対象Sessionで `/justice-model` を実行します（Sessionを選択していないhome画面ではRPCもSession作成も行わず、案内のToastだけです）。S4がOFFでも使え、開くだけでS4はONになりません。
2. メニュー: （設定ファイルが無いときだけ）`Quick Setup`・`Status / Effective Configuration`・`Model Aliases`・`Agents`・`Categories`・`Requests`・`Global Policy`・`Profiles`・`Native Model Catalog`・`Save target`・`Preview Changes`・`Manual Edit Guidance`・`Discard Draft`・`Reload`・`Close`。
   - **閲覧専用の画面**（Status / Effective Configuration、定義の詳細、Preview Changes、Manual Edit Guidance、Request、Profile差分、Native Model詳細）は、検索欄・選択カーソルのない**ページ表示**です。端末の幅と高さに合わせて折り返し、複数ページのときは `Next` / `Close`（Escでも閉じます）で送ります。長いProvider/Model ID・差分・JSONCは行を欠落させず全文を確認できます（`confirm` が無いHostでは1つのダイアログに全文を出します）。ページ送りはDaily/S4の既存表示と同じ共通ページャです。
   - **メニュー**（メインメニュー、定義の操作、Variant、Save targetなど）と、Provider・Model・Catalog・多数の候補の一覧は、Native `select` を使います。公開APIの `DialogSelectOptions` には検索欄を隠す指定がなく、`dialog.show` はJSX要素（新しい実行時依存）を要するため、**検索欄なしの操作メニューは提供できません**（検索欄は残ります。この制約は固定Host v2.3.2の公開APIによるものです）。
3. **モデルの選択**: Native Model Catalog（Provider → Model → Variant。各段階で検索でき、400件規模でも使えます。Model行のタイトルはModel IDで、完全な `provider/model` はdescriptionに出ます）、既存のAlias参照（`@alias`）、または手入力（Serverが検証）から選びます。無効なモデル・Native Catalogに無いVariant・Policy未許可・利用可否 `UNKNOWN` は区別して表示します。
4. **Alias / Agent / Category**: 定義ごとに「単一モデルの設定」「候補Chainの編集（追加・上下の並べ替え・削除、最大16）」「定義の削除」ができます。Agentの `categories`（宣言するCategory）とCategoryの `agent`（worker Agent）は、それぞれ「Edit declared Categories」「Set the worker Agent」で編集できます（モデルChainは変わりません。先にモデルを設定してください）。Aliasは他のAlias/Agent/Categoryから参照できます。
5. **Profile**: 選択Profileの切り替え（Draft）、Profile差分（overlay）の閲覧と、overlay内のAlias/Agent/Category定義の編集ができます。Profile選択は**次回の明示S4 ON**から有効です。
6. **保存先（Global / Project）**: Globalは全Projectの既定になり得るため、他Projectへ影響し得ます（全Projectを監査したとは言いません）。Projectはそのプロジェクトだけです。保存先を切り替えると、確認のうえDraftを破棄します。Draftは1つの保存先に対する編集です。
7. **Preview**: ServerがDraftを既存のParser・Schema・Alias Resolverで検証し、Native catalogが利用可能な場合に限ってCompiler検証も行います。PreviewにはCompiler検証の状態（`COMPILED` / `SKIPPED`）が表示され、catalogが利用できない場合もPreview自体は維持されますが、Compiler検証済みとは扱いません。定義の変更、有効構成の変更（変更前後）、Profileの変更、手動編集の手順も返します。ファイルへは書き込みません。無効なDraftは理由付きで拒否します（未定義Alias・循環・Policy不足など）。旧形式の `options.s4` だけがある場合は無断で変換せず、移行案内を表示します。
8. **Global Policy**: モデルを選んでもPolicy・`billingRef`・`availability` は**自動生成されません**。利用者は `Global Policy` メニュー、（表示される場合の）`Quick Setup`、またはPolicy不足で拒否された後の案内から、Policy項目をGlobalのDraftに追加できます（Projectでは不可）。`billingRef` と `availability` は利用者が入力・選択し、各変更は入力後の独立した確認を必要とします。`billingRef` はPreviewにも手順のJSONにも表示されず、手順には「billingRef is not displayed: enter your own value」と示されます。手動で反映するときは、利用者自身の実際の `billingRef` をJSONへ追加してください。
9. **Requests**: 名前付きRequest（ID・`agent`・`category`・`explicit`・`allowFallback`）の作成・閲覧・編集・削除ができます。`agent` か `category` の少なくとも一方が必要で、最大16件、IDは既存の制約（英数字と `. _ : / -`）です。編集は定義単位の置換で、RequestはProfile overlayに含まれません。ProjectのRequestは同じIDのGlobal定義を置換します。`allowFallback` は助言用の値で、再試行や実行の振り分けは行いません。
10. **Global Policy（Global Policy メニュー）**: モデルの許可（`billingRef` と `availability`）と、Agentごとの許可モデル・許可Categoryを、Globalの保存先でだけ編集できます。値は利用者が入力・選択します。`availability` の既定は `UNKNOWN` で、未確認のモデルを `AVAILABLE` とは推定しません。各Policy変更は、入力の**後**に独立した確認ダイアログ（`billingRef` は表示しません）を経てDraftに入ります。Policy変更は設定値の記録であり、真正な承認・契約・利用枠の証明ではありません。ProjectやProfileからPolicyを拡張することはできません。
11. **Quick Setup（設定ファイルが無いときだけ）**: Agent・Category・Alias・Request・Global Policyを、利用者自身が選びながら**未保存のDraft**として組み立てます。Provider・モデル・役割はあらかじめ選ばれません。手順6の `Validate (Preview)` が、既存のParser・Resolver・Compilerで検証し、手動反映の手順を出します。既存の設定は上書きせず、旧形式の `options.s4` は変換しません。
12. **診断**: Previewや読込みが `INVALID_SCHEMA` などで失敗したとき、安全な理由コード・key path（例: `requests`）と次の操作を表示します（Requestが1件も無い、未定義のAlias、Policyに無いモデル、Agent/Categoryの参照不整合など）。Nativeカタログに無いモデル・Variantの不一致・`DISABLED`・利用可否 `UNKNOWN` / `UNAVAILABLE`・Policy無しは、Statusの候補メモで区別して表示します。生の例外・絶対パス・資格情報・`billingRef` は表示しません。Previewの検証は緩めません。
13. **設定ファイルの場所（XDG）**: GlobalはServer Pluginが自分の環境の `XDG_CONFIG_HOME`（未設定・空なら `~/.config`）から `opencode/justice.jsonc` を決めます。V1/V2など別々のLauncherで `XDG_CONFIG_HOME` が異なると、それぞれが別のGlobalファイルを使います。画面は規則と確認用のシェルコマンドを案内し、絶対パスは表示も要求もしません。
14. **手動編集**: `Manual Edit Guidance` の `SET <キー> = <JSON>` / `REMOVE <キー>` を、Global（`$XDG_CONFIG_HOME/opencode/justice.jsonc`、未設定なら `~/.config/opencode/justice.jsonc`）またはProject（`<project root>/.opencode/justice.jsonc`）へ手で反映します。対象ファイルがまだ無い場合は、先にそのファイルを作成し、`{"schemaVersion":1}` を書いてから `SET` を反映してください。既存ファイルではコメントや編集対象以外の内容をそのまま残してください。反映後に `Reload` で保存済み設定を再読込できます。
15. **反映**: 保存済み設定の変更は、**既存のSession Snapshotには適用されません**。次回の明示的な `/justice-s4-on`（OFF後の再ONを含む）で新しいrevisionとして取り込まれます。

**表示の区別**: `Saved Configuration`（ファイルとrevision）、`Draft Configuration`（未保存の編集）、`Effective Configuration`（合成・Profile適用後。出所付き）、`Active Session Snapshot`（ON時点のProfile・revisionと、現在の保存済みrevisionとの関係 `CURRENT` / `DIFFERENT` / `LEGACY`）、`Recommended Model`（`/justice-s4-status` のAdvisory）、`Native Agent Configured Model`、`Observed Execution Model`（観測証拠が無いため常に `NOT_VERIFIED`）を混同しません。設定値を「Native実行に適用された」とは表示しません。

**既知の制約**

- Saveは上記のとおり**無効**です。書込み機能（AC07の保存）は未成立で、外部Editorとの競合を排除できる契約が成立した場合に別途検討します。
- RPCのタイムアウト（45秒）・切断時は結果を `UNKNOWN` とし、自動再試行しません。応答を表示する時点で、選択中のSession IDまたはLocationの作業ディレクトリが呼出し時と異なる場合、その応答は画面へ反映しません。古い応答やdispose後の応答も表示しませんが、別クライアントによる変更や、一時的に離れて応答前に戻った場合まで検知する保証はありません。
- Host画面は公開 `dialog.select` / `prompt` / `confirm` / `alert` だけで構成します。`select` が無いHostでは読み取り専用のテキスト表示に縮退します。一覧の表示は、Hostが提供するスクロール可能な選択リストを使います。固定Hostでの実画面操作は `NOT_VERIFIED` です（Mock Hostの契約テストのみ）。
- Workspace付きのLocationでは使えません（固定の `UNAVAILABLE`）。**Home画面からの利用は未対応（DEFERRED）**です。Server RPCはSession・Project root・Locationを検証して初めて設定を読むため、Sessionの自動作成・偽のSession ID・任意のpath受付なしにはHomeから開けません。Sessionを選んでから実行してください（Homeでは案内のToastだけで、RPCもSession作成も行いません）。
- 設定は新形式（`justice.jsonc`）が対象です。`options.s4` のみの構成は閲覧のみで、編集・移行はしません。Native実行モデルへの適用・Runtime Fallback・利用枠の取得は行いません。

#### Guidanceの内容（例）

```text
Request: implementer
  Category: implementation
  Native Agent: example-coder
  Profile: impl-profile
  Status: CANDIDATE_ONLY
  Recommended Model: example-a/model-a
  Native Agent Model: example-a/model-a
  Native Model Binding: MATCHING

Request: reviewer
  ...
  Recommended Model: example-b/model-b
```

- Requestは名前順に決定的に並びます。`Native Model Binding` は、Native Agentに設定されたモデルと推奨の関係です（`MATCHING` / `DIFFERENT` / `NOT_CONFIGURED`）。`DIFFERENT` の場合は参考候補で、Native Agentは自身の設定モデルを使います。
- 推奨はNativeで実行できること、モデル上書きの許可、利用枠・課金を意味しません。S4のONは任意のモデル指定の承認ではなく、OpenCode Nativeの明示モデル指定条件はそのまま適用されます。S4は自動委譲・モデル変更・Fallbackを行いません。

#### 通常のOpenCodeとSuperpowersでの使い方

- 通常のOpenCode（Native TUI）: 対象Sessionで `/justice-s4-on` を実行し、親Agentに「`researcher` Requestの案内に従ってAgentを選ぶ」のように指示します。
- Superpowers（Implementer / Reviewer）: Skillは変更しません。`requests` に役割に対応するRequest（例: `implementer`、`reviewer`）を定義しておくと、SDDの親Agentが両方の案内を同じContextで参照できます。Tier選択・Task分割・委譲判断はSuperpowers側の責務です。どのRequestを使うかは親Agentの判断です。Task 8の実ControllerによるImplementer選択は限定的な報告であり、一般的なGuidance遵守やReviewerの動作を保証しません。
- 現時点では、Sessionごとに異なる設定へ動的に切り替える機能はありません。

#### ローカルのBuild Artifactを使う場合（OpenCode v2.3.2）

`plugins[].package` に**JSファイルの絶対パスを直接指定してはいけません**。固定v2.3.2は、設定された絶対パスがファイルの場合は警告して無視し、Pluginは読み込まれません（S4のRPCとGuidanceは未登録になります）。次の形のディレクトリを指定します。

```text
justice/
  package.json            # {"name":"justice-local","type":"module","exports":{"./server":"./opencode-v2-plugin.js"}}
  opencode-v2-plugin.js   # dist/opencode-v2-plugin.js のBuild成果物
  node_modules/effect/    # 成果物が import する effect（確認時はここに配置）
```

```jsonc
{ "plugins": [{ "package": "/absolute/path/to/justice", "options": { "s4": { /* 上記 */ } } }] }
```

この形は、隔離した固定OpenCode v2.3.2 + Mock Provider上で読み込みと（当時の）Server側S4コマンド登録を確認済みです。`@yohi/justice` のパッケージ名指定は、この実証では検証していません。現在のS4の3コマンドはTUI Plugin（`./tui`）が提供するため、この例の `./server` だけの構成ではS4コマンドは表示されません。TUI Pluginを含む構成での実Host Native TUI確認（S4コマンドの表示・単一実行・失敗表示）は `NOT_VERIFIED` です。

### For Humans (推奨)

> [!TIP]
> **人間は設定を打ち間違えることがあります。** このプロジェクトのインストールと設定は、AIエージェント（Gemini CLI / Cursor 等）に丸投げすることを強く推奨します。

以下のプロンプトをコピーしてエージェントに渡してください：

```text
Install and configure @yohi/justice by following the instructions at:
https://raw.githubusercontent.com/yohi/justice/refs/heads/master/README.md
```

<details>
<summary><b>For Agents (AIエージェント向け手順)</b></summary>

あなたがターミナル操作可能なAIエージェントであるなら、以下の手順に従って自律的にセットアップを遂行してください：

**Requirements (GitHub Packages 版の場合):**
1. **Setup global .npmrc** (`~/.npmrc`) with `@yohi:registry=https://npm.pkg.github.com` and `_authToken`
2. **Run `opencode plugin @yohi/justice`** to install the package and register it in `opencode.jsonc`

**Requirements (ソースコードビルド版の場合):**
1. **Clone this repository** to a local directory.
2. **Run `bun run build`** to generate `dist/`.
3. **Register hooks** in `opencode.jsonc` pointing to the local `dist/` files.

**Action Plan:**
1.  **[ ] GitHub Packages の認証設定 (Packages版のみ):**
    *   ユーザーのホームディレクトリにある **`~/.npmrc`** を確認し、以下の2行が設定されていない場合は追記してください（401エラー防止のため）。
        ```ini
        @yohi:registry=https://npm.pkg.github.com
        //npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
        ```
    *   環境変数 `GITHUB_TOKEN` が利用可能であることを確認してください。
2.  **[ ] 導入パターンの決定:** ユーザーに確認し（`ask_user` 等のインタラクション手段を使用）、GitHub Packages (安定版) か ソースコードビルド (最新版/開発者用) かを選択してもらってください。
    *   **Fallback:** インタラクションが不可能な場合は、最もクリーンな **GitHub Packages 版** をデフォルトとして選択してください。
3.  **[ ] 設定ファイルの特定:** 設定ファイルの場所が不明な場合は `opencode --help` を実行してパスを確認するか、以下の標準的な場所を探索してください：
    *   グローバル設定: `~/.config/opencode/opencode.jsonc`
    *   プロジェクト設定: `.opencode/opencode.json` または `opencode.jsonc`
4.  **[ ] プラグイン/フックの登録:** ユーザーの選択に応じてインストールを実行してください。
    *   Packages版: **`opencode plugin @yohi/justice`** コマンドを実行してインストールしてください。
    *   ソース版: 上記で特定した設定ファイルの **`plugin` 配列** に、ビルドされた JS ファイル（`dist/opencode-plugin.js`）への絶対パスを登録してください。**※手動での `hooks` 登録は不要です。**
5.  **[ ] 統合の確認:** 起動ログ（または `background_output`）を確認し、`Justice initialized via opencode-adapter` というメッセージが出力されていることをもってセットアップ完了と判定してください。

</details>

### 手動セットアップ (開発者向け)

このプロジェクト自体の開発を行う場合の手順です。

```bash
# 依存関係のインストール
bun install

# 全テストの実行
bun run test
```

## インストール (詳細)

### パターン 1: GitHub Packages 経由 (推奨)

最もクリーンで推奨される方法です。OpenCode の `plugin` コマンドを使用することで、インストールと設定が自動的に行われます。

1.  **認証設定 (`~/.npmrc`)**
    プロジェクトルートの `.npmrc` を汚染せず、誤コミットを防ぐため、ユーザーのホームディレクトリへの設定を推奨します。以下の2行を追記してください。
    ```ini
    @yohi:registry=https://npm.pkg.github.com
    //npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
    ```
2.  **プラグインのインストール**
    ターミナルで以下のコマンドを実行してください。これにより、パッケージがダウンロードされ、設定ファイル（`.opencode/opencode.json` または `opencode.jsonc`）に自動的に追記されます。
    ```bash
    opencode plugin @yohi/justice
    ```
    > [!IMPORTANT]
    > `opencode.jsonc` へ手動で追記するだけでは、パッケージの実体がインストールされない場合があります。必ず上記のコマンドを使用してインストールをトリガーしてください。

### Release Candidate (v6.0.0-rc.x)

RC は GitHub Release 上で Prerelease として公開され、npm dist-tag は `next` になります。`latest` は更新されません。

```bash
# 既存正式版 (latest)
npm install @yohi/justice@latest
# Release Candidate
npm install @yohi/justice@next
# 再現性を重視した固定版
npm install @yohi/justice@6.0.0-rc.1
```

切戻し: `npm install @yohi/justice@latest`（RC 公開中も `latest` は既存正式版のまま）。固定版を使っている場合は正式版のバージョンを明示してください。

RC の既知の制約（正式保証ではありません）:

- Justice v6 の採択済み開発スコープは BOUNDED_COMPLETE。正式 Release の Owner 承認は PENDING、Production Opt-in は HOLD。
- OpenCode V2 の対応バージョンは `@opencode/plugin@2.3.2` に固定。V1 の全機能を V2 へ移植したわけではありません。
- Daily Assurance は Default OFF / Advisory Only。Mock Provider による正常系・異常系の限定実証のみ（AC-D01〜D08: 3 PASS / 4 BOUNDED PASS / 1 NOT_VERIFIED）。
- 実 LLM の自律的指示遵守、日常開発への影響、完全な Credential 保護は未検証。
- S4 Capability-Aware AI Orchestration は延期。
- `formal_verdict: UNKNOWN` / `owner_authority_status: NOT_PROVEN` / `coverage_completeness: NOT_ESTABLISHED`

バージョンは Release PR へのラベル（`release: major|minor|patch|version=X.Y.Z` と `release: alpha|beta|rc|stable`）で選択します。ラベル一覧・手順・PR #360 の扱い・部分失敗時の復旧方法は [docs/release/rc-runbook.md](./docs/release/rc-runbook.md) を参照してください。

### パターン 2: TypeScript 設定経由

`opencode.config.ts` を使用している場合は、プラグインオブジェクトを直接渡します。

```ts
import { OpenCodePlugin } from "@yohi/justice/opencode";

export default { plugins: [OpenCodePlugin] };
```

### パターン 3: ソースコードからビルド (最新版・開発用)

リポジトリをクローンし、ビルドしたファイルをプラグインとして直接参照します。
プラグインとして登録することで、必要なフック（Message, PreToolUse 等）は自動的に登録されます。**手動で `hooks` セクションに記述する必要はありません。**

1.  **ビルド**
    ```bash
    git clone https://github.com/yohi/justice.git
    cd justice && bun install && bun run build
    ```
2.  **プラグインの登録** (`opencode.jsonc`)
    `plugin` 配列にビルドされた JS ファイルへの絶対パスを記述してください。
    ```jsonc
    {
      "plugin": [
        "/path/to/justice/dist/opencode-plugin.js"
      ]
    }
    ```

### OpenCode V2 プラグイン (`@yohi/justice/server`)

OpenCode V2 SDK (`@opencode/plugin@2.3.2`) 向けのエントリは `@yohi/justice/server` です。

- `@opencode/plugin` は optional peerDependency のため自動インストールされません。V2 利用者は `@opencode/plugin@2.3.2` を明示的にインストールしてください。
- NodeNext で型チェック (`skipLibCheck: false`) する場合は `@types/json-schema@7.0.15` も追加してください。SDK の依存 `@ai-sdk/provider@3.0.8` がこの型依存を宣言していないためです (TS7016)。
- V1 利用者 (`@yohi/justice` / `@yohi/justice/opencode`) には影響しません。
- 既知の制限:
  - V2 エントリが公開する **ツール** は `justice_review` のみです (Daily Advisory の 5 つのスラッシュコマンドは Server Plugin ではなく TUI Plugin `@yohi/justice/tui` が提供します。後述)。本 README 中の V1 の機能説明 (`/justice-start`、`/justice-implement`、各種フック、Gate 評価の自動発火など) は V2 には当てはまりません。
  - V2 の Context には承認チャネルがないため、`justice_review` の `resolve` による解決要求は常に拒否されます (fail-closed)。利用できるのはレビュー要約の閲覧のみです。
  - V1 の `/justice-start` / `/justice-implement` と、`task()` 実行前の制御 (implementation arm など) は利用できません。実行前強制は提供していません。
  - 実際の OpenCode ホスト (v2.3.2) で確認済みなのは、隔離環境で `npm pack` の tarball を展開したディレクトリからのロードのみです。GitHub Packages レジストリ経由の導入は未検証です。それ以外の環境でのロード可否や実行時互換性は保証されません。
  - `./server` の型は default export のみを公開します (`createJusticeV2Plugin` は型付けされていません)。

```bash
npm install @yohi/justice @opencode/plugin@2.3.2
npm install --save-dev @types/json-schema@7.0.15
```

#### Daily Advisory (Opt-in)

V2 プラグインは、日常作業向けの助言専用モード Daily Advisory を提供します。既定は OFF で、セッションごとに明示的にオン・オフします。

##### 構成: Server Plugin と TUI Plugin

同一パッケージ `@yohi/justice` が、OpenCode V2 の 2 つのエントリを公開します。Host (2.3.2) はパッケージの `exports` から `./server` と `./tui` を解決してそれぞれロードします (独立した設定は不要です)。

| エントリ | 役割 |
| --- | --- |
| `@yohi/justice/server` | 状態の唯一の保持者。観測フック、Git スナップショット、診断レポート、レビュー要約、Strict Assurance。Native RPC (`justice-daily-advisory`、S4 は別定義の `justice-s4-advisory`) でコマンドを受け付けます |
| `@yohi/justice/tui` | 人間向け画面のみ。スラッシュコマンド、コマンドパレット、Native RPC 呼び出し、Toast / Dialog。観測・診断・ON/OFF 状態は持ちません。S4 の 3 コマンド (`/justice-s4-on`・`/justice-s4-off`・`/justice-s4-status`) と Model Manager (`/justice-model`) も別の layer で提供します (前述の「S4 model guidance」の「操作」と「`/justice-model`」を参照) |

| コマンド | 意味 | 表示 |
| --- | --- | --- |
| `/justice-status` | 現在のセッションの状態・バージョン・理由コードを表示 (Strict Assurance の状態も別掲) | Dialog |
| `/justice-on` | このセッションで観測を開始し、Git 作業ツリーのベースラインを取得 | Toast |
| `/justice-off` | このセッションの観測を停止 | Toast |
| `/justice-review` | レビュー要約を表示 (`justice_review` と同じ情報源) | Dialog |
| `/justice-report` | 診断レポートを生成 (読み取り専用・冪等) | Dialog |

- **LLM を介さない直接表示**: 結果は Server が作った文字列を TUI がそのまま Toast / Dialog に出します。`session.prompt`・`session.synthetic`・Session Inbox は使わず、モデルによる要約や再構成も行いません。Toast / Dialog は Session の transcript に残りません (モデルのコンテキストにも入りません)。
- **コマンドの所有者は TUI のみ**: Server Plugin はスラッシュコマンドを登録しません (Server/TUI で同名登録すると、候補が二重に並ぶことを Host 2.3.2 で確認したため)。同名の利用者定義コマンドを上書きすることもありません。
- **TUI が使えない環境の制約**: TUI Plugin が読み込まれない環境 (TUI を使わない利用や TUI 非対応のクライアントなど) では、5 つのコマンドは提供されません。Synthetic 出力などへの暗黙の代替 (fallback) は行いません。Server 側の観測と `justice_review` ツールはそのまま動作します。
- **Native RPC の境界**: TUI は現在の Session ID と作業ディレクトリを送ります。Server は、入力の厳格な検証 (固定のコマンド名のみ・追加項目なし・長さ制限)、作業ディレクトリが自身のものと一致すること、Host がその Session を認識していること、を毎回確認し、満たさない要求は何も変更せず拒否します。RPC の呼び出しや UI 操作は Human Owner の承認の証明としては扱いません。RPC の失敗・切断・タイムアウトでは固定文言の UNAVAILABLE を Dialog に表示します。
- **Git 取得不能の理由コード**: ベースライン / レポートの Git スナップショットが取れない場合、`/justice-on`・`/justice-status`・`/justice-report` は同じ固定コードを表示します。

| 理由コード | 意味 |
| --- | --- |
| `NOT_GIT_REPOSITORY` | 作業ディレクトリが Git リポジトリではない |
| `UNBORN_HEAD` | 初回 Commit がまだない |
| `STAGED_CHANGES_PRESENT` | ステージ済み (index) の変更がある (観測の対象外としています) |
| `GIT_TIMEOUT` | Git の取得が時間切れになった |
| `SNAPSHOT_UNSTABLE` | 取得中に作業ツリーが変化し、安定した状態が得られなかった |
| `TOO_MANY_CHANGES` | 変更ファイル数が上限を超えた |
| `GIT_UNAVAILABLE` | 上記のいずれにも分類できない (原因を推測しません) |

  生の stderr、絶対パス、秘密値は表示しません。Git は読み取り専用で操作し、自動の Commit / stage / reset / clean や Git 設定の変更はしません。ステージ済み変更や初回 Commit なしのリポジトリを扱えるようにする拡張は、現時点では行っていません。

##### インストール・更新

1. `@yohi/justice` と `@opencode/plugin@2.3.2` を用意します (V2 利用者は SDK を明示的にインストールします。前述)。
2. OpenCode V2 の設定の `plugin` に `@yohi/justice` を登録します。Server と TUI の両方が `exports` から自動的に解決されます。TUI を使わない構成でも Server 側の観測と `justice_review` は機能する設計ですが、Server 単独での実 Host 動作は今回確認していません。
3. 更新は、パッケージを新しいバージョンに置き換えて OpenCode を再起動します。

実機で確認した範囲は、`npm pack` で作成した tarball を展開したディレクトリを `plugin` に指定する方式です (隔離環境・Mock Provider)。レジストリ (GitHub Packages) からの `opencode plugin add` による導入と更新は未検証です。

- 観測 (ON 中のツールフック) と診断は分離されています。診断は `/justice-report` の実行時のみ行い、状態を変更しません。
- 観察対象:
  - Git 作業ツリーの変更を、ON 時点のベースラインと比較します。ON より前の変更は帰属しません。
  - テストコマンドの実行と、その結果を Native の構造化証拠から判定します (後述「テスト実行の判定」)。
  - 計画スコープは、現在の Epoch で「変更された」または「Native `read` で読み取りが完了した」`docs/superpowers/plans/*.md` が、ちょうど 1 件のときのみ、その内容から取得します (後述「Plan Scope」)。
- Strict Assurance との違い: Owner Package / digest / 読み取り専用マウントはありません。信頼レベルは OBSERVED で、`formalVerdict=UNKNOWN`、`ownerAuthorityStatus=NOT_PROVEN`、`coverageCompleteness=NOT_ESTABLISHED` 固定です。両モード間の昇格やフォールバックはありません。

| 項目 | 値 | 意味 |
| --- | --- | --- |
| 状態 | `OFF` / `READY` / `UNAVAILABLE` | 無効 / 有効 / ベースライン取得不可など |
| 観測 | `UNKNOWN` / `NOT_OBSERVED` | 判定不能 / 観測されていない |
| 帰属 | `UNKNOWN` | 他セッションの活動、複数セッションが ON、HEAD の変更、読めない・多すぎるファイル。観測バッファ上限に達してテストイベントが保存されなかった場合は `redGreen=NOT_OBSERVED`、保存済みのテストイベントがある場合は `redGreen=UNKNOWN` になります。いずれもレポートは `LIMITED` です |

##### テスト実行の判定 (RC4)

認識する runner は、コマンドが次のいずれかで始まり、シェルの連結・パイプ・置換・リダイレクト・引用符を含まないものだけです。

| runner | 認識するコマンド |
| --- | --- |
| Python unittest | `python -m unittest ...` / `python3 -m unittest ...` (`discover` を含む) |
| Python pytest | `python -m pytest ...` / `python3 -m pytest ...` / `pytest ...` |
| その他 | `bun test` / `vitest` / `cargo test` / `go test` |

`npm test` / `bun run test` / `pnpm test` / `yarn test` などの package script は、名前だけではテスト実行を保証できないため認識しません。`--help` / `--version` / `--list` / `--collect-only` / `--dry-run` などの非実行オプション、`echo pytest`、`FOO=1 python3 -m unittest`、グロブ (`*`) を含む引数も認識しません。分類のために利用者のコマンドを追加実行することはありません。

結果は、Host が公開する `execute.after` の構造化結果 (`status`、終了コード、`metadata`) と、ランナー自身の最終結果行から判定します。結果行は判定時にメモリ上でのみ使い、コマンド文字列・stdout/stderr は保存しません。

| 判定 | 条件 |
| --- | --- |
| `GREEN` | 終了コード 0 かつ、ランナーの結果行が 1 件以上のテスト成功を示す |
| `RED` | 終了コード非 0 かつ、ランナーの結果行がテスト失敗を示す |
| `EXECUTION_ERROR` | シェルが実行できなかった (終了コード 126/127)、runner モジュールが無い (`No module named ...`)、Tool がエラーで終了した (Cancel を除く) |
| `UNKNOWN` | 上記のいずれにも当たらない。理由コードを併記します |

`UNKNOWN` の理由コード: `TEST_COLLECTION_ERROR` (import 失敗などでテストを収集できない。RED にはしません) / `TEST_NO_TESTS_RAN` (テスト 0 件) / `TEST_RESULT_UNRECOGNIZED` (結果行を解釈できない・終了コードが得られない・矛盾する) / `TEST_NOT_FINISHED` (Timeout・バックグラウンド移行・シグナル終了) / `TEST_CANCELLED` (利用者が中断)。`completed` や非 0 の終了コードだけでは判定しません。

`/justice-report` の表示:

- `testObservation=NOT_OBSERVED` は、テスト実行を観測していない状態です。`red` などの件数は表示しません (0 件とは区別されます)。
- `testObservation=OBSERVED` のとき、`red` / `green` / `executionErrors` / `unknown` を表示します。これは**テストコマンドの実行回数**で、個々のテストケース数ではありません。
- `testSequence` は、テストコマンドを**開始した順**の判定です (直近 16 件まで、超過時は先頭に `..>`)。TDD の先行・期待した失敗理由・実装との因果・REFACTOR の実施は、この表示から証明されません。`RED` は「テスト失敗を示す結果行を観測した」ことを意味し、期待した理由での失敗とは限りません。
- `redGreen=OBSERVED` は、未判定が無く、RED または GREEN が 1 件以上あるときだけです。

GREEN の限界: 終了コード 0 と成功の結果行を確認しますが、そのテストが意味のある検証かどうかは判断しません。unittest は「実行件数 − Skip − expected failures」が 1 件以上のときだけ成功とし、全件 Skip・expected failure のみ・件数や属性が矛盾・結果行が複数のときは `UNKNOWN` (`TEST_NO_TESTS_RAN` / `TEST_RESULT_UNRECOGNIZED`) です。

結果行の扱い: pytest は `=` 付きと quiet (`-q`) の両形式を認識し、出力全体で結果行がちょうど 1 つのときだけ解析します (複数あれば `UNKNOWN`)。実行件数 0 の失敗 (`setUpClass` の失敗など) は RED にしません。Host が出力を切り詰めた場合 (`metadata.truncated`) と約 1 MiB を超える出力は、結果行の完全性を示せないため `UNKNOWN` です。

証明の限界: 終了コードは Native の構造化証拠ですが、ランナーの結果行は Host が保証するテスト結果ではなく、テストの出力に紛れた文字列で偽装され得る派生情報です。両者が整合したときだけ RED/GREEN とし、矛盾・曖昧・解釈不能は `UNKNOWN` に縮退しますが、これは正式なテスト結果の証明ではありません。Location は Hook payload に含まれず、`NOT_PROVEN` のままです。Hook の登録に失敗した場合は警告ログのみで、レポートは `testObservation=NOT_OBSERVED` になります (「問題なし」を意味しません)。`WITHIN_SCOPE` は候補範囲との一致であり、Human Owner による認可の証明ではありません。

##### Plan Scope

計画スコープは、次の「観測された根拠」がある計画ファイルが**ちょうど 1 件**のときだけ取得します。

- 現在の Epoch で変更された `docs/superpowers/plans/<file>.md`
- 現在の Epoch で、Native `read` ツールによる読み取りが完了した `docs/superpowers/plans/<file>.md` (ON 前にコミット済み・未コミットのどちらでも可。パスは Location 内の相対パスまたは絶対パス)

Native `read` のパスは Git worktree root を基準に対応付けます (相対パスは Location 基準で、計画かどうかの判定前に解決します)。root を確認できない、root 外、規定外のパスは対応付けできず `scope=UNKNOWN` です。計画の観測が欠落し得る場合 (読み取り記録の上限 8 件超過、イベントバッファ満杯後の計画 read、レポート生成中の候補変化) も一意性を示せないため `PLAN_OBSERVATION_INCOMPLETE` で `UNKNOWN` です。計画の観測は Native `read` ツールだけが対象で、`glob` / `grep` / シェルの `cat` などで読んだ計画は候補になりません。記録できない長いパスの計画 read (解決後 512 文字超) も `PLAN_OBSERVATION_INCOMPLETE` です。存在するだけの計画、更新日時・ファイル名・最新 Commit による自動選択、自然言語からの推測は行いません。候補が 2 件以上のときは選ばず `scope=UNKNOWN` + `PLAN_SCOPE_AMBIGUOUS`、候補が無い・解釈できないときは `PLAN_SCOPE_UNAVAILABLE` です。ON 前から存在する計画を読んでも、その計画自体は ON 以降の変更として計上しません。Epoch 中に作成された計画ファイル自体は、スコープ判定の対象から除きます (変更数には含まれます)。

計画ファイルは Superpowers writing-plans の形式 (`- Create: \`path\`` / `- Modify: \`path:行範囲\`` / `- Test: \`path\``) だけを解釈します。宣言行の後ろに注釈や複数パスが付いている、パスが不正・曖昧な行が 1 つでもある計画は、全体を `UNKNOWN` にします。計画のスコープは「観測された候補範囲」であり、Human Owner の正式な承認範囲ではありません。計画が無い小規模な開発では `UNKNOWN` のままです。

##### 初回プロンプト前の Opt-in (RC5)

Session がまだ無いホーム画面で `/justice-on` を実行すると、現在の Location に**空の Session を 1 つ作成**し、その Session に対して ON と Git ベースラインの取得を行い、Session 画面へ遷移します。ダミーのプロンプト・LLM 呼び出し・Synthetic Message は使いません (Host の公開クライアント API `session.create` / `session.get` と `router.navigate` のみを使用)。

- ホーム画面で `/justice-on` 以外の 4 コマンドは Session を作成せず、「対象 Session なし」と表示します。既存の記録が無い・問題が無いという意味ではありません。
- 既存の Session 内での動作は従来どおりで、新しい Session は作成しません。
- 状態は区別して表示します: Session 作成失敗 (作成されたかどうかは不明・ON は未実施) / 作成済み・ON 未成立 / 作成済み・遷移失敗・ON 未実施 (遷移に失敗した場合は ON の RPC を呼びません) / RPC 結果不明 (Server が OFF であるとは断定しません)。作成済みの Session を Justice が削除することはありません。
- 返された Session の Location が現在の Location と一致しない場合は ON にしません。処理の順序は「Session 作成 → Session 画面へ遷移 → ON の RPC」です。遷移を ON より前に行うため、その後に入力したプロンプトは対象 Session の入力欄に入り、失われません (遷移前の ON 待ちの間にホーム画面へ入力すると、遷移で破棄されるため)。**利用方法: ON の通知 (`ON` を示す Toast) が表示されてから、最初の開発指示を送信してください。** Session 生成から ON 確定までの観測は保証されません。ON の確定前に送ったプロンプトの操作は、ON 以降のみを帰属する契約により観測の対象になりません (観測済みとは扱いません)。Session の作成を待つ間に別の Session・別の Location へ移動した場合は、作成済みの Session へ遷移せず ON にもしません (Session ID を示す警告を表示し、Session は削除せず残します。必要ならその Session を開いて `/justice-on` を実行してください)。ON の結果は、別の画面へ移っていても Session ID 付きで表示します。遷移に失敗した場合は ON を実施せず「作成済み・遷移失敗・ON 未実施」と表示します。

##### GAP Analysis (RC5)

`/justice-report` は schema `justice-daily-advisory-report-v3` で、RC4 の観測 (テスト実行・ChangeSet・Plan Scope) に加えて、観測された成果と候補 Plan との乖離の診断 (GAP Analysis) を表示します。追加の LLM 推論は使いません。

判定の分類:

| 分類 | 意味 |
| --- | --- |
| `OBSERVED_GAP` | 乖離を実際に観測した (例: 候補 Plan の範囲外の変更) |
| `EVIDENCE_MISSING` | 期待される証拠を観測していない。不具合・未実装の断定ではない |
| `OBSERVED_CONSISTENT` | 観測上の一致。正式な PASS ではない |
| `NOT_EVALUATED` | 評価していない (理由を併記) |
| `UNKNOWN` | 帰属不能・Plan 曖昧などで判定できない |

| ID | 内容 | 判定の条件 |
| --- | --- | --- |
| GAP-01 | Scope 逸脱 | RC4 の Plan Scope 比較を再利用。範囲外の変更は `OBSERVED_GAP` (最大 5 件を列挙)。Human Owner の認可違反とは断定しない |
| GAP-02 | 必須成果物の候補 | Plan の `Create:` に明記されたパスだけが対象 (`Modify:` / `Test:` は対象外)。Plan が一意で ChangeSet が帰属済みなのに変更が観測されなければ `EVIDENCE_MISSING`。既存成果物・作業途中の可能性があり、存在確認はしない |
| GAP-03 | Acceptance Criteria の証拠 | Acceptance / AC / 受入 の節にある AC の存在を数えるだけ。判定は下表のとおり (Plan が一意に選ばれている場合)。コマンド全体の GREEN・`Expected: PASS`・チェック済みを AC の充足とは扱わない |
| GAP-04 | Plan / 進捗 | Task 境界・完了主張を取得できないため常に `NOT_EVALUATED`。未変更の Plan パス件数は参考情報 |
| GAP-05 | 意味的な要求・設計との乖離 | 常に `NOT_EVALUATED` (決定論的な証拠では評価不能) |

GAP-03 の判定:

| AC | `Test:` 宣言 | テスト観測 | 分類 (理由コード) |
| --- | --- | --- | --- |
| なし | 任意 | 任意 | `NOT_EVALUATED` (`NO_ACCEPTANCE_CRITERIA_IDENTIFIED`) |
| あり | なし | なし | `NOT_EVALUATED` (`NO_TEST_REQUIREMENT_DECLARED`) |
| あり | あり | なし | `EVIDENCE_MISSING` (`NO_TEST_COMMAND_OBSERVED`) |
| あり | 任意 | あり | `NOT_EVALUATED` (`AC_TEST_LINK_NOT_ESTABLISHED`) |

`NO_TEST_REQUIREMENT_DECLARED` は、Plan がテストを要求していない AC を、テスト未観測だけで証拠不足とは扱わないための縮退です。`AC_TEST_LINK_NOT_ESTABLISHED` は、テストコマンドが観測されても個別 AC への証拠の関連付けが成立せず、どの AC も充足とは判定しないことを示します。

- Plan が無い・RED が観測されていない・レビューや Subagent が無い、といった工程の欠落だけでは GAP にしません。
- 「GAP なし」は「問題なし」ではありません。帰属不能・Plan 不明・Plan 複数のときは `UNKNOWN` / `NOT_EVALUATED` に縮退し、既知の GAP は他の診断の証拠不足で打ち消されません。
- 次に確認すべきこと (Correction Advisory) は固定文言で示します。Justice がコード変更・テスト追加・Review 開始・Gate 強制を自動で行うことはありません。
- 実 Host (2.3.2、隔離環境・Mock Provider) で確認した範囲: ホームからの `/justice-on` による空 Session 作成・ON・ベースライン・遷移、他 4 コマンドで Session が増えないこと、既存 Session 内で新規作成がないこと、管理コマンドによるモデル要求・Synthetic Message が 0 件であること、Scope 外変更 (GAP-01)・`Create:` 成果物の証拠不足 (GAP-02)・AC と `Test:` を宣言した Plan でのテスト観測なし (GAP-03 `EVIDENCE_MISSING`) の表示、Plan なし・Plan 複数・ベースライン不成立での縮退。実 LLM は使っていません。
- 実 Host での入力保持の確認: `/justice-on` の送信から 0.3 秒後 (3 回) と 0.1 秒後 (2 回) に最初のプロンプトを送り、いずれも消失せず対象 Session に 1 回だけ届き、二重送信・別 Session への送信は観測されませんでした (遷移前に送った場合の消失は、遷移の順序を変更する前の実装で 0.3 秒の条件で 3/3 回確認されたもので、現行の実装では再現していません。Session の作成から遷移までの時間より短い遅延で入力が失われる可能性は排除できていません)。実 Host で未確認の範囲: ON 前に実行された tool call が観測済みと扱われないことの実測、Session 作成失敗・RPC Timeout・遷移競合・dispose (単体テストのみ)、初回プロンプト内容の観測 (Justice は本文を観測しません)。
- 利用上の注意: 未追跡の生成物 (例: Python の `__pycache__/*.pyc`) は ChangeSet に含まれ、Plan 範囲外として GAP-01 になります。`.gitignore` で除外してください。`/justice-report` などの長い表示は、Dialog がスクロールできないため複数ページに分けて表示します (Enter で次のページ、Esc で終了)。24 行と 40 行の画面で、GAP-01〜05 と末尾の観測行まで Enter で辿れることを実 Host で確認しました。
- 保証限界: Intent (初回要求・設計・Plan・AC) の取得は、Native `read` で読まれた Plan に限ります。Plan が存在する、または読まれたことは、現在の Task との関連や Owner の承認を証明しません。AC の解釈は上記の節・行形式に限られます。`formalVerdict=UNKNOWN` などの固定値は変わりません。

手動確認の手順 (TUI):

1. `/justice-on` を実行し、ON になったことを確認します。
2. 小さなファイル変更を行い、必要ならテストを実行します。
3. `/justice-report` を実行します。変更ファイルが帰属され、テスト実行の有無が示され、保証値が上記の固定値であることを確認します。
4. `/justice-off` を実行します。

保証の限界 / 未検証事項:

- 実 Host (OpenCode 2.3.2) での確認は、隔離環境と Mock Provider による次の範囲に限ります: `./server` / `./tui` のロード、5 コマンドの登録 (候補の重複なし)、Native RPC、Toast / Dialog への直接表示、ON/OFF の遷移、`UNBORN_HEAD` と `baseline=OK` の表示、終了時の登録解除。この間、Mock Provider への新規リクエスト、Session の message 追加、Session Inbox への投入、synthetic イベントは増えませんでした (Host の SQLite と Mock のアクセスログで確認)。`tool.hook` による観測の実 Host 動作 (RED/GREEN の観測など) と、実 LLM を使った利用は未検証です。
- Toast の表示領域が足りない場合に全文が切れる可能性があります。理由コードは `/justice-status` (Dialog) で確認できます。
- Server が停止している、または Native RPC が利用できない場合、コマンドは固定文言の UNAVAILABLE を表示するだけで、代替の出力経路はありません。
- 終了コードは `execute.after` の構造化結果から取得できますが、終了コードだけでは RED/GREEN を判定しません。ランナー自身の結果行も必要です (後述)。結果行を解釈できない runner (`bun test` / `vitest` / `cargo test` / `go test`) は、実行は観測しても RED/GREEN は `UNKNOWN` のままです。
- フォアグラウンドの Timeout でバックグラウンドへ移ったテストは、その後に完了しても結果を追跡しません (`TEST_NOT_FINISHED`)。
- Cancel の実 Host 確認は、`status=error` + `metadata.interrupted=true` を確認した範囲です。
- `python3 -m pytest` の成功・失敗の結果行解釈は、単体テストで検証しています。実 Host では pytest 未導入環境 (実行エラー) のみ確認しました。
- 書き込みツールはフックから分類しないため、変更は Git からのみ得られます。`.gitignore` 対象のファイルは見えません。
- S1-d は使用していません。
- `JUSTICE_PLUGIN_VERSION` は Release Please の `extra-files` / `x-release-please-version` で更新され、package.json との一致をテストで検証します。
- 実 LLM を用いたパイロットは未実施です。

### ライブラリとして利用する場合（v3.0.0 以降）

`@yohi/justice` の root specifier は v3.0.0 で **OpenCode プラグイン専用エントリ** に変更されました。ライブラリとして named export を利用する場合は `@yohi/justice/core` から import してください。

```ts
// Before (2.x)
import { PlanParser, TaskPackager } from "@yohi/justice";

// After (3.0)
import { PlanParser, TaskPackager } from "@yohi/justice/core";
```

| 用途                         | specifier                                                    | 破壊的変更                       |
| ---------------------------- | ------------------------------------------------------------ | -------------------------------- |
| OpenCode プラグイン          | `@yohi/justice`（3.0.0 以降）または `@yohi/justice/opencode` | なし（3.0.0 で修正済み）         |
| ライブラリ（core）           | `@yohi/justice/core`                                         | **あり**（2.x の root から移動） |
| ランタイム（NodeFileSystem） | `@yohi/justice/runtime`                                      | なし                             |

## 使い方

インストール後、AI エージェントがメッセージ内でプランファイルを参照し、かつ委譲を表すキーワード（例: "plan.md から次のタスクを委譲して"）を含めた場合に、Justice は自動的にアクティブになります。

**委譲のキーワード (英語/日本語):** `delegate`, `next task`, `execute task`, `次のタスク`, `タスクを委譲`, `タスクを実行`, `タスクを開始`

## 開発フロー

Justice を使った開発は、**設計・計画 → 人間承認 → 実装委譲 → 人間承認** という2段階承認モデルで進みます。各コマンド・機能の詳細は後続セクションを参照してください。

```text
   [ 人間 / 開発者 ]                  [ Justice ]                    [ AI エージェント ]
         │                                │                               │
         │                                │                               │
  (1) /justice-start 実行 ───────────────>│                               │
         │                          state チェック                        │
         │                          (design / plan)                       │
         │                                │                               │
         │                          不足あり ────────────────────────────>│
         │                                │                         設計・計画を作成
         │                                │<──────── (再実行) ─────────────┤
         │                                │                               │
         │                          準備完了 ────────────────────────────>│
         │                                │                         PR作成 + AIレビュー依頼
         │                                │                               │
         │                                │                               │
  (2) PR を確認・承認・マージ <──────────────────────────────────────────────┤
         ⚠️ Justice はこの承認・マージを検証できない                          │
         │                                │                               │
         │                                │                               │
  (3) /justice-implement --approved ─────>│                               │
         │                          承認済み Plan に含まれる task() を      │
         │                          継続して許可                           │
         │                                │─────────────────────────────>│
         │                                │                         task() で実装
         │                                │<──────── 完了 / 失敗を観測 ────┤
         │                          学習・エスカレーション                  │
         │                          フィードバックを注入                    │
         │                                │─────────────────────────────>│
         │                                │                         PR作成 + AIレビュー依頼
         │                                │                               │
         │──── justice_review で確認 ─────>│                               │
         │                          Gate 評価                              │
         │                          (test / build / review)               │
         │                                │                               │
  (4) 実装 PR を確認・承認・マージ <────────────────────────────────────────────┤
         │                                │                               │
         └─ plan.md 完了 → 同じ承認で次タスクへ / 全完了なら終了 ────────────┘
```

| # | フェーズ | 主体 | 詳細 |
|---|---------|------|------|
| (1) | 設計・計画の準備 | 人間 + エージェント | 「`/justice-start` コマンド」セクション参照 |
| (2) | 設計・計画の承認 | **人間のみ** | Justice は PR 作成・承認・マージを検証できない |
| (3) | 実装委譲とフィードバック | エージェント + Justice | 「`/justice-implement` コマンド」セクション参照 |
| (4) | 実装の承認 | **人間のみ** | 「Quality Control Plane (v2.0)」セクションの `justice_review` ツール参照 |

> [!NOTE]
> Justice は PR の作成・承認・マージのいずれも代行しません。(2)(4) は既存の権限内で利用可能な機能を使い、常に人間が最終判断します。

## `/justice-start` コマンド

ワークフロー・ブートストラップを明示的に開始するコマンドです。設計・計画ファイルの状態を検査し、設計・計画の準備、設計・計画 PR の自動レビュー、人間による承認・マージ、実装タスクの委譲という段階別の synthetic 指示を自動注入します。利用者が入力するのは目標と成果物パスだけで、PR 作成やレビュー依頼の定型プロンプトをコピーしたり入力したりする必要はありません。

### 有効化（OpenCode側の設定）

`/justice-start` と `/justice-implement` は、Justice プラグインの OpenCode v1 `config` hook により自動登録されます。同名の利用者定義がある場合は内容を変更せず優先します。

この衝突優先の保証は、`config.command` に含まれる利用者定義を対象とします。`.opencode/commands/*.md` で定義したコマンドは OpenCode が別経路で読み込む可能性があり、`config` hook からその定義を確認できません。Markdown 定義との優先順位はサポート対象ホストでの opt-in E2E による確認が必要です。

> [!NOTE]
> 自動登録される template は `$ARGUMENTS` です。`$ARGUMENTS` は、コマンド名の後に入力した文字列全体がそのまま渡されるプレースホルダーです（`/justice-start ship the feature --plan plan.md` なら `ship the feature --plan plan.md`）。
> Justice のフックは同じ引数文字列を独自にパースするため、**template の内容自体は Justice の動作に影響しません**。template が決めるのは「LLM に送られるプロンプト」だけで、Justice のガイダンス注入は `output.parts` への追記という別経路で行われます。そのため、最も単純で安全な template は `"$ARGUMENTS"`（入力をそのままプロンプトにする）です。
> `agent` / `model` の指定は **省略可能** です。省略した場合は、現在の会話のエージェント・モデルがそのまま使われます。

### 基本的な使い方

```bash
/justice-start <goal words...> [--design <path>] [--plan <path>]
```

**例:**

```
/justice-start ship the feature --plan docs/plans/feature.md
/justice-start --design docs/design.md --plan docs/plans/feature.md implement the API
justice-start add retry logic --plan plan.md
```

### 引数文法

- **`<goal words...>`** (必須): 非フラグトークンの空白区切り結合。最低1語以上必要。
- **`--design <path>`** (任意): 設計ファイルの相対パス。スペース区切り形式のみ対応（`--design=path` 形式は非対応）。
- **`--plan <path>`** (任意): 計画ファイルの相対パス。スペース区切り形式のみ対応。
- **フラグの位置**: `--design` / `--plan` は goal の前後どちらに置いても可。

**パス制約:**

- 絶対パス（`/` で始まる）は拒否される。
- バックスラッシュ（`\`）を含むパスは拒否される。
- パストラバーサル（`..`）を含むパスは拒否される。
- 安全でないパスが指定された場合、コマンドは `null` を返し、エラーメッセージなしで処理を続行する（fail-open）。

### Artifact 状態表

コマンド実行後、以下のいずれかの状態に遷移します。

| 状態 | 条件 | 次のアクション | 備考 |
|------|------|----------------|------|
| `design_required` | `--design` で指定されたファイルが読めない | `brainstorming` スキルで設計を作成 | 計画ファイルが読める場合でも、設計が優先される |
| `plan_required` | 設計は OK だが、計画ファイルが読めない | `writing-plans` スキルで計画を作成 | 計画ファイルが指定されていない場合も含む |
| `plan_ready` | 計画ファイルが読める | 設計・計画だけの PR を準備して自動レビューを依頼し、人間による明示的な承認・マージを待つ | `activePlanPath` は後続の `task()` 用コンテキストを準備するだけで、実装の認可を意味しない |

### Directive と委譲の接続

Justice は stage ごとに純粋な `WorkflowDirective` を解決します。directive は
`stage`、固定 allowlist の `requiredSkills`、`nextAction`、`authority` を持ち、
自然言語の表示文だけに依存しません。`plan_ready` は
`[JUSTICE: PLAN REVIEW REQUIRED]` を注入し、外部の承認・マージを確認できない
ことを明示します。

`plan_ready` は active plan を設定するだけで、実装 enrichment をアームしません。
後続の `task()` に plan context を渡すには、人間による承認・マージを確認した後、
`/justice-implement --plan <planPath> --approved` を実行する必要があります。

承認済み Plan の実装委譲では、Justice は既存の `skills`、
`loadSkills`、互換入力の `load_skills` を、呼び出し元の順序を保って重複なく内部の
`loadSkills` へ正規化します。そのうえで `test-driven-development` と
`verification-before-completion` を追加し、OMO wire payload の `load_skills` と
`[JUSTICE: IMPLEMENTATION]`、plan context を渡します。Justice 自身はスキルや
`task()` を起動しません。

Adapter は全ての `task()` 呼び出しで、実装委譲がinjectされない場合やAdapterがno-opへ
早期returnする場合も、元の `output.args` objectを差し替えずにsanitize・canonicalize
します。`taskId`、`loadSkills`、`runInBackground` はそれぞれ `task_id`、
`load_skills`、`run_in_background` へ変換され、禁止された routing field は除去されます。

未アーム、または active plan と異なる plan 用の stale arm で `task()` が呼ばれた
場合、Justice は `[JUSTICE: IMPLEMENTATION UNAUTHORIZED]` advisory だけを返します。
plan context、delegation metadata、`task_id`、追加スキルは注入しません。Adapterの
共通wire正規化と禁止field除去は適用されます。advisory は実行を物理的に停止するものでは
ありません。

### フォールバックマーカー

OpenCode のチャットメッセージ内で以下のマーカーを行頭に記述することで、コマンド形式と同じ引数をパースできます。

```
Justice: start workflow ship the feature --plan docs/plans/feature.md
```

**重要な制限:**

- マーカーは **完全一致・大文字小文字を区別** します（`justice: start workflow` や `Justice: Start Workflow` は認識されません）。
- 現在、このマーカーは **OpenCode のチャットメッセージフック内では接続されていません**。つまり、チャットに入力しても起動しません。
- このマーカーは、将来のクロスハーネス統合（他ツールが `parseWorkflowStartFallbackMarker` を直接利用する場合）のための予約された形式です。

### 期待される通知・ログ信号

コマンド実行時、以下のイベントが v2 Observation Log (`.justice/events/**`) に記録されます。

1. **`workflow_started`** — ワークフロー開始イベント（常に記録）
2. **`design_requested`** / **`plan_requested`** / **`plan_activated`** — 状態に応じた遷移イベント（いずれか1件）

これらはすべて **L0 Advisory（監査専用、Gate 判定に影響しない）** です。

**ユーザーへの可視フィードバック:**

コマンド実行後、`output.parts` に synthetic なテキストパートが追記されます。内容は状態に応じて異なります。

- **`design_required`**: `brainstorming` を使って要件、境界、テスト方針、未確定事項を設計するよう自動指示する。
- **`plan_required`**: `writing-plans` を使って設計を検証可能なタスク、依存関係、完了条件へ分解するよう自動指示する。
- **`plan_ready`**: 設計・計画だけの PR を利用可能な連携で準備して AI レビューを依頼し、指摘の修正と同じレビューの再実行を経て、人間による明示的な承認・マージを待つよう自動指示する。確認されるまで `task()` は呼び出さない。

これらの指示はレビュー製品やベンダーを指定しません。エージェントは既存の権限の範囲で利用可能な PR・レビュー機能を実行します。Justice 自身は PR を作成せず、レビューを承認せず、PR をマージせず、PR の作成・承認・マージ状態を推測しません。承認とマージの判断は人間が保持します。

レビュー出力で指摘を観測すると `[JUSTICE: REVIEW REMEDIATION]` を、信頼済みの
完全スナップショットで指摘がない場合は `[JUSTICE: REVIEW CLEAR]` を注入します。
同じレビュー結果の再配送は session・call・結果 hash・完全性フラグで抑止し、
結果が変わった再レビューは新しい観測として扱います。いずれの directive も
人間承認やマージの証拠にはなりません。

### 実行後の `justice_review` 使用法

ワークフロー開始後、作業が進むにつれて `justice_review` ツールでレビュー要約を確認できます。詳細は「Quality Control Plane (v2.0)」セクションの「`justice_review` ツール」を参照してください。

典型的なフローの全体像は「開発フロー」セクションの図を参照してください。`justice_review` 自体は実装委譲サイクルの間や実装 PR 作成後など、任意のタイミングで呼び出せます。人間が承認した指摘だけを、必要に応じて `resolve` パラメータで解決済みにしてください。

## `/justice-implement` コマンド

アクティブな計画に対して、次の 1 回の `task()` で実装委譲を開始することを明示的に許可するコマンドです。

```bash
/justice-implement --plan <planPath> --approved
```

**例:**

```bash
/justice-implement --plan docs/plans/feature.md --approved
```

### 引数文法

- **`--plan <path>`** (必須): 計画ファイルの相対パス。
- **`--approved`** (アーム成立には必須): 人間による承認・マージが確認済みであることを宣言します。省略時も引数は解析されますが、実装はアームされません。Justice 自身は外部状態を検証できません。

### 動作

- コマンドは `task()` やスキルを起動しません。次の `task()` 呼び出しに対して、Justice が計画コンテキストと実装 directive を注入する権利を 1 回だけ付与します。
- 未アーム状態で active plan に対して `task()` が呼ばれた場合、または plan.md 言及による委譲が発生した場合、`[JUSTICE: IMPLEMENTATION UNAUTHORIZED]` advisory だけが注入されます。plan context、delegation metadata、`taskId`、追加スキルは渡されません。`task()` 呼び出しの場合、advisory は prompt に注入されますが、それ以外の引数は変更されません。
- 許可は 1 回の `task()` 呼び出しで消費されます。追加のタスクを委譲する場合は、再度 `/justice-implement --plan <planPath> --approved` を実行してください。
- active plan が別のパスへ変更またはクリアされると、未消費の許可も失効します。`/justice-start` を再実行した場合は、同じ plan パスでも再アームが必要です。

> [!IMPORTANT]
> これは、過去の文書にあった `plan_ready` 到達時の暗黙的な実装 enrichment からの動作変更です。現在は active plan の存在だけでは `task()` を強化しません。

### 有効化（OpenCode側の設定）

`/justice-implement` も `/justice-start` と同様、Justice プラグインの OpenCode v1 `config` hook により自動登録されます。同名の利用者定義がある場合は内容を変更せず優先されます。
詳細な挙動（`$ARGUMENTS`、template、衝突時の優先）は `/justice-start` の有効化節を参照してください。

## 推奨 Worker モデルプロファイル

以下は `sp-*` custom category 向けの非規範的な推奨です。実際に利用可能な
モデルの解決と選択は、利用者の `omo.jsonc` に委ねられます。

| Category | Primary | Reasoning | 復旧候補 | 用途 |
| --- | --- | --- | --- | --- |
| `sp-mechanical` | DeepSeek V4 Flash | `low` | Qwen 3.8 Flash `low` → GPT-5.6 Luna `low` | 定型的な単一変更 |
| `sp-implementation` | GLM-5.3 Flash | `high` | DeepSeek V4 Pro `high` → GPT-5.6 Luna `max` | 通常のTDD実装 |
| `sp-review` | Qwen 3.8 Flash | `medium` | DeepSeek V4 Flash `max` → GPT-5.6 Luna `max` | task単位のreview |
| `sp-integration` | DeepSeek V4 Pro | `max` | GLM-5.3 `max` → Grok 4.6 `high` | 複数ファイル、統合、複雑なdebugging |
| `sp-final-review` | GPT-5.6 Sol | `max` | GLM-5.3 `max` → Grok 4.6 `xhigh` | planまたはbranch全体の最終review |

`Reasoning` 列は provider 非依存の論理レベルです。実際の provider 値への mapping は
次のとおりです。DeepSeek は `low` / `high` / `max` に対応し、論理 `medium` と
`xhigh` は `high` へ変換します。Grok 4.6 は `low` / `medium` / `high` / `xhigh`
をそのまま扱います。

| Provider / model | `low` | `medium` | `high` | `xhigh` | `max` | 対応能力の確認 |
| --- | --- | --- | --- | --- | --- | --- |
| DeepSeek | `low` | `high` | `high` | `high` | `max` | 選択モデルの `models` catalog の reasoning capability と provider 仕様を確認 |
| Grok 4.6 | `low` | `medium` | `high` | `xhigh` | 拒否 | 選択モデルの `models` catalog の reasoning capability と provider 仕様を確認 |

表にない値、または選択モデルの対応能力を確認できない値は、プロファイル上は拒否します。
上記の明示した変換以外の暗黙的な downgrade、別モデルへの自動切替、category escalation は行いません。
対応能力は調査時点の `models` catalog の capability metadata または reasoning enum と
provider 公式仕様を照合して確認し、確認日・catalog revision・対象モデルを記録します。

高頻度の機械的変更、通常実装、task単位のreviewには効率重視のモデルを使い、
低頻度の統合・最終reviewでより高い推論予算を使います。標準の `sp-*` chain には
Claude と Kimi K3 を含めません。確認日: 2026-09-02。

> [!NOTE]
> この表は強制設定ではありません。設定時には各モデルを利用可能なモデル名または
> `models` catalog のaliasへ対応付けてください。`models[]` は選択・実行時復旧の順序であり、
> 能力不足を検出して上位categoryへ自動昇格させる機構ではありません。
> `sp-implementation` を `sp-integration` として再実行する場合は、計画を更新して
> 明示的に再委譲してください。

## Quality Control Plane (v2.0)

Justice は v1 のタスク委譲支援に加えて、**Observation Log + Gate Engine** による品質管理基盤（Quality Control Plane）を並走稼働させています。これは v1 の挙動を変更しない「加算シャドウ」レイヤーであり、**L0 Advisory（非ブロッキング）** としてのみ動作します — Gate が FAIL を返してもツール実行やタスク完了は妨げません。
> [!NOTE]
> Quality Control Plane (v2.0) は v3.0.0 以降、L0 Advisory（非ブロッキング）として標準稼働しています。詳細な実証結果および既知の動作仕様は [SPEC.md §15.12](./SPEC.md#1512-既知の未解決事項ガバナンス状況重要) を参照してください。

### 診断（`justice doctor`）

プラグインのロードに失敗すると Justice 自身は実行されないため、ロード状態はプラグイン外部の診断 CLI で確認します。

```bash
bunx @yohi/justice doctor
# ローカルビルドの場合
./dist/runtime/doctor-cli.js doctor
```

診断対象は、global / project / `OPENCODE_CONFIG` / `OPENCODE_CONFIG_DIR` の設定ソースにある Justice エントリ、specifier の解決、OpenCode ローダ契約、OpenCode ログの `failed to load plugin` / Justice 初期化記録、`.justice/` の観測データ、`.justice/gate.yaml` です。検査失敗時は非ゼロ終了します。これはセッションを停止させない CLI に限った fail-open の例外です。

Justice エントリは部分文字列では判定しません。パッケージ specifier は version / subpath を除いた base name が `justice` または `justice-` で始まる場合だけ、絶対パス entry はパス segment が `justice` または `justice-` で始まる場合だけ検出します。したがって `injustice-report` や `no-justice-helper` は検出対象外です。

v3.0.0 未満では root specifier の配布エントリがプラグイン契約に適合せずロードに失敗する問題がありました。root specifier を利用する場合は v3.0.0 以降へ更新してください。

**controller configuration 診断（v4.0.0）**: サポート対象ホスト（OpenCode `1.18.29`）では `opencode debug config` で解決した実効設定（host-resolved snapshot）を authority として、必須 `sp-*` category の有無に加えて、4つの pinned command（`justice-implement-brainstorming` / `justice-implement-writing-plans` / `justice-implement-subagent-driven-development` / `justice-implement-executing-plans`）の `agent` が desired controller（`sisyphus` / `atlas`）と exact 一致するかを診断します。結果はコマンド単位で `configured` / `missing` / `misconfigured` / `unsupported` として表示され、未設定・不一致時には4件すべての修復テンプレート（`command.<name>.agent`）を出力します。

- **`configured != applied`**: doctor の `configured` は設定上の exact 一致を示すだけで、実行時にその controller への委譲が適用・観測されたことを意味しません。
- **`local source scan != configured authority`**: 設定ファイルのローカル走査（`SOURCE_PRIORITY` スキャン）は非 authority の修復ヒントとしてのみ表示されます。controller 設定の authority は常に host-resolved snapshot であり、ホスト検証や resolved config 取得が unavailable / failed / timeout / unparseable / context-unverified の場合は `unsupported` となり、ローカル設定に完全な4件があっても `configured` にはなりません。
- **advisory**: controller 設定の findings（missing / misconfigured）は L0 advisory であり終了コードに影響しません。host-resolved config の `unsupported` は従来どおり非ゼロ終了となります。
- **redaction**: 診断には pinned command 名・診断状態・（`agent_invalid` / `agent_mismatch` 時の）設定済み agent 名・desired controller 以外の設定値（コマンド本文、provider option、認証情報、無関係の設定値）は含まれず、secret は最終出力時に redact されます。`opencode debug config` の生の stdout/stderr は決して出力されません。

- **全ツール・メッセージ観測**: `tool.execute.*` / `message.*` イベントを `.justice/events/<agentId>/<sessionId>/<writerId>.jsonl` へ追記専用（append-only）で記録します。テスト実行結果・lint/build 出力・レビュー指摘などが対象です（コード本文やチャット全文は保持しません）。
- **品質ゲート (`.justice/gate.yaml`)**: タスク完了時（`task_complete`）およびツール実行観測時（`tool_observed`）に、テスト・ビルド・未解決レビュー指摘を判定します。既定は3種の gate（`required-tests` / `build-green` / `review-clean`）で、それぞれテスト合格・ビルド合格・未解決レビュー指摘の不存在を判定し、すべて `warn`（advisory）始まりです。lint は既定 gate には含まれず、プロジェクトの `.justice/gate.yaml` でカスタム gate を追加した場合のみ対象となります。カスタム gate の記述時、タスクゲートの `trigger.scope` は省略可能（自動で `task` が補完されます。計画ゲートは `plan` の明示が必須）です。また、ゲート評価はツール呼び出し識別子（`callId`）に厳格に拘束され、並行実行時のタスク混同や無関係なセッションの誤判定を構造的に遮断します。既定 gate を上書き・無効化（`enabled: false`）することもできます。
- **`justice_review` ツール**: エージェントが呼び出せる唯一の公開カスタムツールです。`scope` 未指定で全体のレビュー要約（critical/major/minor、open/resolved）を表示し、`resolve: { itemKeys, artifactRef }` を渡すと人間承認（`context.ask`）を経て該当指摘を解決済みにできます。
- **Provenance（証拠の出自）**: 「テストが通った」というエージェントの自己申告（`declared`）だけでは Gate は PASS しません。Justice が実際にツール実行を観測した（`observed`/`derived`）場合のみ PASS 算入されます。
- **Fail-Open**: Observation Log の書込・読込・投影（projection）のいずれかが失敗しても、セッションを停止せず必要に応じてログを記録したうえで `PROCEED` に縮退します。

## コアコンポーネント

| コンポーネント | 層 | 目的 |
|-----------|-------|---------|
| `PlanParser` | Core | `plan.md` を解析して `PlanTask[]` を生成、チェックボックスの更新 |
| `AgentRouter` | Core | ワークフロー名からControllerを解決する。Workerのrole/category判定は`ExecutionRoleClassifier`とrouting factoryが担う |
| `TaskPackager` | Core | `PlanTask` から構造化された `DelegationRequest` に変換し、`AGENT` ヘッダを埋め込む |
| `TriggerDetector` | Core | プランの参照と委譲の意図を検出、および `/justice-start` ワークフロー起動リクエストのパース |
| `ErrorClassifier` | Core | エラーを分類し、リトライの可否を判定 |
| `FeedbackFormatter` | Core | `task()` の生の出力を解析して `TaskFeedback` に変換 |
| `DependencyAnalyzer` | Core | `(depends: task-N)` マーカーの解析、トポロジカルソート |
| `CategoryClassifier` | Core | キーワードに基づいて OmO のタスクカテゴリを自動選択 |
| `ProgressReporter` | Core | タスクリストから進捗レポートを生成 |
| `SmartRetryPolicy` | Core | 指数バックオフとコンテキスト削減を実施 |
| `TaskSplitter` | Core | 失敗時にサブタスクへの分割提案を生成 |
| `WisdomStore` | Core | LRU キャッシュ削除機構付きのインメモリ学習ストア |
| `LearningExtractor` | Core | `TaskFeedback` から学習内容を抽出 |
| `WisdomPersistence` | Core | `WisdomStore` と `.justice/wisdom.json` 間の永続化・復元 |
| `AtomicPersistence` | Core | version ベース楽観ロック + owner-verified atomic claim による並行書込安全な JSON 永続化プリミティブ（SPEC §5.23） |
| `WisdomMetrics` / `WisdomArchive` | Core | hit 等メタデータの copy-on-write 更新（SSoT）と LRU eviction エントリのアーカイブ（SPEC §5.24） |
| `TelemetryStore` | Core | プラン単位のテレメトリ集計（`failureRate` / `wisdomHitRate` / `errorDistribution`、SPEC §5.25） |
| `RetryPolicyCalculator` | Core | category/stepCount からの動的リトライ閾値算出（SPEC §5.26） |
| `StatusCommand` | Core | プログラムから利用可能なプランステータス API |
| `JusticePlugin` | Core | オーケストレーター — イベントをルーティングし、`WisdomStore` を共有 |
| `PlanBridge` | Hook | `Message`/`PreToolUse` 時の委譲ブリッジおよびエージェント状態の同期、`/justice-start` ワークフロー・ブートストラップ状態の管理 |
| `TaskFeedbackHandler` | Hook | `PostToolUse` 時のフィードバックループ |
| `CompactionProtector` | Hook | コンパクション発生時にプランの状態をスナップショット化 |
| `LoopDetectionHandler` | Hook | ループ検出時に強制中断、試行履歴の追跡、および `sisyphus` 等へのエスカレーションを行う |
| `OpenCodeAdapter` | Runtime | OpenCode `Plugin` ↔ `HookEvent` の双方向変換と Fail-Open 境界 |
| `NodeFileSystem` | Runtime | `Bun.file` を基盤とした `FileReader`/`FileWriter` 実装 |
| `TieredWisdomStore` | Core | プロジェクトローカルとユーザーグローバルの2層 Wisdom ストア |
| `SecretPatternDetector` | Core | 秘密情報の自動検出（API キー、パスワード等） |
| `ObservationHandler` | Hook | 全 tool/message 観測を Observation Log へ記録し、Gate 評価を発火 |
| `ObservationLogStore` | Runtime | per-writer segment JSONL への直列化 atomic append + shard 横断 readAll |
| `rule-evaluation-engine` (`evaluate`) | Core | Gate ルール（evidence_present/evidence_outcome/review_open_items）の判定 |
| `GateLoader` | Runtime | `.justice/gate.yaml` の読込・検証・既定 gate へのマージ／フォールバック |
| `review-aggregator` | Core | レビュー指摘（`review_observed`）を scope 別に集約し open/resolved を判定 |
| `SessionStateProvider` | Core | `sessionId → AgentId` マッピングと `callId` 単位の task 窓管理 |
| `justice_review` | Tool | レビュー要約の表示・（承認を経た）指摘解決を行う唯一の公開カスタムツール |

## Cross-Project Wisdom Store

Justice stores learnings in two places:

| Scope | Default path | Default categories (auto-routed) |
|-------|-------------|----------------------------------|
| Project-local | `.justice/wisdom.json` | `failure_gotcha`, `design_decision` |
| User-global | `~/.justice/wisdom.json` (or `$JUSTICE_GLOBAL_WISDOM_PATH`) | `environment_quirk`, `success_pattern` |

Routing is overridable per call:

```ts
plugin.getTieredWisdomStore().add(
  { taskId, category: "environment_quirk", content: "…" },
  { scope: "local" }, // override — stay project-local
);
```

Reads combine both stores with **local-priority**: if the local store already
has `maxEntries` relevant matches, those are returned; otherwise the remainder
is filled from the global store (newest-first within each store).

### Invisible Advisor flows

Justice now also acts as an invisible advisor for SDD-oriented agent workflows:

- **Atlas guidance**: when `writing-plans` completes, PostToolUse injects an Atlas Guidance Directive that tells Atlas to delegate the next plan step instead of implementing it directly.
- **Persona-scoped wisdom**: stored learnings are namespaced by persona (`atlas`, `hephaestus`, `sisyphus`, `prometheus`) and task delegation injects only the matching namespace.
- **Prometheus pivot**: repeated review rejections from Prometheus trigger a Hephaestus architecture-pivot directive after the configured threshold.
- **Sisyphus debugging wisdom**: `systematic-debugging` root-cause output is saved into the Sisyphus namespace for future debugging sessions.
- **Toast-equivalent notifications**: injected guidance starts with a visible banner and is also sent through the OpenCode app log notifier.

### Secret detection

Entries promoted to the global store are scanned for common secret-like
patterns (API keys, home-directory paths, `sk-…` / `sk-ant-…` shapes, etc.).
Matches **trigger a warning log and the promotion is cancelled**; the entry 
is saved to the **project-local** store instead to prevent secret leakage. 
Review the content and redact any secrets if you intended to share it globally.

### Environment variable

- `JUSTICE_GLOBAL_WISDOM_PATH` — **absolute path** to the global wisdom file.
  Relative paths are rejected with a warning and disable the global store.
  When unset, defaults to `~/.justice/wisdom.json`. When `HOME` cannot be
  determined and this variable is unset, the global store is disabled
  (local-only) and a warning is logged.

### 多層エラーハンドリング

Justice は 3層構造のエラー戦略を実装しています：

| 層 | 対象エラー | アクション |
| :--- | :--- | :--- |
| **第1層** (自動修正) | `syntax_error`, `type_error` (最大 3 リトライ) | エージェントに通知せず進行（OmO が自動修正を実施） |
| **第2層** (エスカレーション) | `test_failure`, `design_error` | `plan.md` にエラーの注記を追記; systematic-debugging のガイダンスを注入 |
| **プロバイダ層 (一時的)** | `provider_transient` (Rate Limit等) | 一時的な失敗として OmO の基盤再試行に委ねる |
| **プロバイダ層 (設定)** | `provider_config` (API Key等) | 設定/認証エラーとしてユーザーに介入と修正を要求する |
| **中断 (Abort)** | `timeout`, `loop_detected` | タスク分割の指示をコンテキストに注入 |

## Future

以下は構想段階のロードマップです。個別の実装計画、API、完了条件にはまだ分解していません。Justice は `plan.md` を計画の唯一の真実源として尊重し、既存の Superpowers と oh-my-openagent の責務を置き換えずに品質保証を拡張します。

### Feature 品質の検証

現在の Gate は観測したツール実行とタスク完了を対象とする L0 Advisory です。将来は、設計・計画・実装・レビュー・E2E データフロー・回帰を横断して確認する Feature-level Final Verification を追加し、Task 成功と Feature 成功の差異を早期に可視化します。

### トレーサビリティと要求カバレッジ

要求そのものは Superpowers 側の成果物として管理し、Justice は要求 ID と設計、計画、Task、PR、コミット、テストの対応関係をリンクします。これにより、コードカバレッジだけでは分からない要求・設計・計画・テストの未対応箇所を検出できるようにします。

### 学習可能な品質保証

既存の Wisdom とレビュー却下・失敗の学習基盤を発展させ、繰り返される不具合、設計上の匂い、セキュリティ指摘、Gate の見逃しを次回のレビューと検証に活用します。プロジェクト横断の知見共有は、秘密情報の保護と利用者による統制を前提に検討します。

### Gate とリリース判断の拡張

認証、データベース、決済など変更の性質に応じた Gate は、AI が候補を提案し、人間が承認した静的ルールとして適用する方針です。Gate、証跡、レビュー、回帰結果を集約した Release Readiness Score も検討します。

### 将来の強制モデル

現行の OpenCode Plugin API と Fail-Open 原則の下で、Justice は判定と強い誘導を担う Quality Coordinator として動作します。Feature 単位の実行停止やポリシー強制は現時点のプラグイン境界では実現できないため、OpenCode API または oh-my-openagent の実行層に適切な制御点が提供された場合にのみ、将来の Policy Engine として検討します。

### 設計時に解決する前提

将来機能を実装する前に、観測可能な境界と手動証跡の扱い、並列エージェントによる書き込み安全性、データスキーマのバージョニング、ログの保持期間と容量上限、証跡に含まれる秘密情報の保護を定義します。

## 開発用コマンド

```bash
bun run test            # 全テストの実行
bun run test:watch      # 監視モード
bun run test:coverage   # カバレッジ・レポートの出力
bun run typecheck       # tsc --noEmit
bun run lint            # ESLint
bun run format          # Prettier によるフォーマット
bun run build           # dist/ ディレクトリへのコンパイル
bun run build:native:review-artifact # Linux native N-API アドオンのビルド
```

## 開発環境

完全に独立し、再現性のある開発環境として Devcontainer の設定が含まれています。
VS Code の **Remote Containers** 拡張機能を使用してリポジトリを開いてください。

## プロジェクト・ステータス

| フェーズ | 説明 | 状態 |
|-------|-------------|--------|
| 1 | 基盤の構築 (型、パーサー、足場作り) | ✅ 完了 |
| 2 | タスク委譲ブリッジ (Task Delegation Bridge) | ✅ 完了 |
| 3 | フィードバックループ (Feedback Loop) | ✅ 完了 |
| 4 | 高度なエラーハンドリング (Advanced Error Handling) | ✅ 完了 |
| 5 | 学習の統合 (Wisdom Integration) | ✅ 完了 |
| 6 | マルチエージェント協調 (Multi-Agent Coordination) | ✅ 完了 |
| 7 | プラグインオーケストレーターとランタイム | ✅ 完了 |
| 8 | OpenCode Plugin 統合 (`@yohi/justice/opencode` エントリ) | ✅ 完了 (v1.2.0) |
| 9 | 不可視の参謀 (Invisible Advisor) の実装 | ✅ 完了 |
| 10 | v2.0 Quality Control Plane 基盤 (Observation Log / Gate Engine / Review Aggregator) | ✅ 完了 (v3.0.0) |

※1: v2.0 Quality Control Plane は L0 Advisory として実装完了し、2026-08-04 の実機実証・レイテンシ再計測・ADR ratification により出荷完了条件が充足されました。ただし `enableAdvisoryOutputAppend`（`output.output` への banner 追記）はオプトインの best-effort 機能として既定 `false` のまま維持され、headless `opencode run` 経路では `.justice/events` への ObservationRecord 書き込みが観測されなかった限界があります。詳細は [SPEC.md §15.12](./SPEC.md#1512-既知の未解決事項ガバナンス状況重要) を参照してください。

## ドキュメント

- **[SPEC.md](./SPEC.md)** — 完全な仕様書 (アーキテクチャ、データモデル、コンポーネント仕様、API)
- **[AGENTS.md](./AGENTS.md)** — このプロジェクト向けの AI エージェントのコーディングガイドライン
- **[upstream-drift.md](./docs/agents/upstream-drift.md)** — upstream compatibility audit と再検証手順
- **[review-artifact-linux-provider.md](./docs/agents/review-artifact-linux-provider.md)** — Linux Review Artifact Provider の検証条件と監査証跡
