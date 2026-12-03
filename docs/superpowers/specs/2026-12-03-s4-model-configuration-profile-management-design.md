# Justice v6 — S4 Model Configuration & Profile Management 全体設計

- 対象: [Issue #440](https://github.com/yohi/justice/issues/440)
- 基準: v6.3.0 / `2e7b0b7d676df2c0482a886b3d54c8a07c3d8ffc`、OpenCode V2.3.2
- 状態: D-MCP-01〜07および旧設計原本はOwner採択済み。F-001〜005限定是正版はOwner受入待ち。実装・実行制御・Commit/Pushは未承認。
- 旧承認済み設計原本: SHA-256 `60cee19a82a0120c62da7ca95a6fd65696846824541c0543626be769cc217bca` / Blob `b8bb26ada0e4dbd773d6cb4dc3efbb063c94ab74`（32,754 bytes）。固定基準HEAD `5606416c912f61a71e359af012f85229568c957d`。今回の版は別Identity。新Identityは配布時の実測と将来のGit履歴で管理し、旧ハッシュを新Identityに流用しない。
- リポジトリ配置候補: `docs/superpowers/specs/2026-12-03-s4-model-configuration-profile-management-design.md`

## 1. 目的と完成像

OmOに近い宣言的なAgent/Category別モデル管理を、JusticeとOpenCode V2のNative機構の組合せで実現する。利用者はモデルを一箇所で定義し、役割やCategoryから参照し、利用枠や仕事の性質に応じて構成を手動変更できる。実際の委譲でも、その解決結果が反映されることを目標とする。単なる推薦の設定短縮で最終目標を達成したとは扱わない。

SuperpowersはTask分割、Tier判断、委譲の選択を担当し、OpenCodeはAgent、Permission、Session、モデル実行、継続、取消、Background実行を担当する。Justiceは設定・モデル解決・表示と、安全に成立する最小限のNative接続を担当する。OmO全体の再実装は行わない。

### 対象外

Runtime Fallback、自動Retry/Dispatch、Quota自動取得・推定・自動Profile切替、Protected Authorityの新規実装、P1/P3、B1再実証、Daily GAP-05、Strict E1/E2/E3、Production Opt-in、Private API/SQLite依存、追加LLM呼出しは対象外。今回のOwner判断は要求と設計作成の承認であり、現行のAdvisory Onlyを超える実行制御や真正なOwner認可を承認したものではない。

## 2. 採択済み判断と設計者の補足

| ID | Owner採択内容 |
| --- | --- |
| D-MCP-01 | Agentは専門性・Prompt・Tool・Permissionと既定モデル、Categoryは作業特性と優先するモデル構成。両方指定時はCategory優先。 |
| D-MCP-02 | `justice.jsonc` のGlobal/Project設定。ProjectがGlobalを定義単位で上書き。従来設定の互換経路を残す。 |
| D-MCP-03 | 単一モデルと優先順位付き候補、実行前Fallback。実行中の再試行は別Scope。 |
| D-MCP-04 | Model AliasとAlias内の候補Chain。Agent/Categoryから参照できる。 |
| D-MCP-05 | 共通設定＋Profile差分上書き、手動切替。 |
| D-MCP-06 | Native First、Categoryモデル適用に不足する部分のみJusticeが補完。接続方式の成立は未検証。 |
| D-MCP-07 | `/justice-model` にモデル選択、Alias、Profile、設定編集・保存を集約。 |

旧設計原本で具体化・承認されたSchema名、`@alias` 構文、制限値、競合規則、適用時点、保存トランザクション、Phase境界を維持する。今回追加するParser選択、拒否単位、型/Activation契約、テスト配置・固定版根拠はF-001〜005の是正であり、是正後文書のOwner受入および依存採否は未決定。

## 3. 現行コードと技術制約

- `src/runtime/s4-plugin.ts`: `context.options.s4` をstrict Zod schemaでPlugin登録時に解析し、ON時にNative Agent/Model一覧を取得。`ownerAllowed` と有効なNative Catalog（Variant含む）の積集合を作り、S4MultiInputを組み立てる。登録時の設定はclosureに保持される。
- `src/core/s4-registry.ts`: Candidateはprovider/model/variant/billingRef/enabled。Registryの参照・重複を検査し、既存の定義単位置換を提供。
- `src/core/s4-resolution.ts`: Agent/Category/Binding/Owner Allowed/Catalog/Availabilityを検査。`categoryAgentProfile=RESTRICT` が従来既定、`IGNORE` でCategory候補をAgent Profileとの積集合にしないがAgent.allowed等は維持する。Fallbackは既知UNAVAILABLEかつallowFallback=trueの場合のみ。UNKNOWNは停止。明示候補は完全一致し、Fallbackしない。Catalog外の候補は既存の許可済み集合に残らない。
- `src/runtime/s4-advisory.ts` / `s4-rpc.ts`: Session/Location単位のON時Snapshot、設定モデル/推薦モデルの区別、旧結果の復活防止。S4はAdvisory Only。
- `src/runtime/advisory-tui.ts` / `src/opencode-v2-tui.ts`: TUIは人間向け表示とRPC。Serverが状態を所有し、prompt/synthetic/LLMを使わない。
- `AGENTS.md`: Pure Core、Fail-open、immutable state、atomic JSON persistence、公開Tool制約（原則justice_reviewのみ）、秘密値の保護。現行SPECと併せて維持。
- 固定OpenCode V2.3.2の公開 `AgentDomain` は `transform` と `reload` を提供するが、`AgentEditor` はlist/get/default/update/removeのみでaddを提供しない。Session局所のAgent変更・安全なreloadは静的確認のみでは証明できない。
- Native Subagentの引数にCategoryはない。新規子Sessionは明示model > Agent.model > 親model。継続時は明示modelまたはAgent切替時のmodelが使われる。明示modelは利用者が特定モデル/Variantを明示要求した場合だけというNative指示がある。`justice.jsonc` の一般設定を、その要求や認証済み実行認可と自動的にみなさない。

- 固定V2.3.2の [公開Plugin入口](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/index.ts) / [package exports](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/package.json) / [Model.Ref.parse・Model.Info](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/model.ts) を確認。Model.Info.type未指定はchat、明示chat以外は除外（[Native Model.available](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/model.ts)）。`enabled`とVariant完全一致を維持。
- [Location.Info](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/location.ts) は `project.directory` と `project.canonical` を公開するが、その存在だけではWorktree root・隔離・安全なroot選択を証明しない。検証済みLocationと安全なProject rootの対応が不明なら読取り停止。固定版ソースの静的確認のみであり実Host観測ではない。

根拠（固定参照）: [README](https://github.com/yohi/justice/blob/v6.3.0/README.md#L55-L164)、[Registry](https://github.com/yohi/justice/blob/v6.3.0/src/core/s4-registry.ts)、[Resolver](https://github.com/yohi/justice/blob/v6.3.0/src/core/s4-resolution.ts)、[Plugin](https://github.com/yohi/justice/blob/v6.3.0/src/runtime/s4-plugin.ts)、[Advisory](https://github.com/yohi/justice/blob/v6.3.0/src/runtime/s4-advisory.ts)、[TUI](https://github.com/yohi/justice/blob/v6.3.0/src/runtime/advisory-tui.ts)、[AGENTS](https://github.com/yohi/justice/blob/v6.3.0/AGENTS.md)、[SPEC](https://github.com/yohi/justice/blob/v6.3.0/SPEC.md)、[AgentDomain](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/agent.ts)、[Native Subagent](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/tool/plugin/subagent.ts)、[Native Agent config](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/config/agent.ts)。実Hostでの新規検証は未実施。

## 4. 方式の比較と採択方向

| 方式 | 利点 | 制約 | 判断 |
| --- | --- | --- | --- |
| A: Native Agent設定・Transformのみ | 既存実行機構を最大限利用 | 同一AgentのCategory別選択、Session隔離、reloadの意味が未証明 | 基本として採用する方向 |
| B: Category解決と最小Native接続 | OmOに近いAgent/Category軸、Alias/候補/構成Profileを一元化 | 公開接続点・権限・隔離が必要。新規公開Tool等は未承認 | Aで不足する範囲のみ補完する方向（D-MCP-06） |
| C: Guidanceのみ | 既存境界を保った設定改善が可能 | 実行への反映は保証しない | 段階的成果・縮退経路として維持。最終目標の代替ではない |

A+Bを目指すが、Native接続が成立しない段階で既存Agentを委譲ごとにグローバル変更したり、独自実行Toolを実装したりしない。Phase 1〜3の設定改善を先行可能とし、Phase 4は証拠と承認に基づく独立した適用境界とする。

## 5. 構成

```text
Global justice.jsonc ─┐
                      ├─ Loader / Layer Merge / Profile selection
Project justice.jsonc ┘                 │
                                       ▼
                         Alias expansion / Config validation
                                       │
                         Explicit policy + Native Catalog
                                       ▼
                         Existing S4 Registry / Resolver
                                       │
                      ┌────────────────┴────────────────┐
                      ▼                                 ▼
             Session S4 Guidance / Status       Native application (gated)
                      │                                 │
                      └── Superpowers chooses delegation ─┘
                                       │
                               OpenCode Native

/justice-model → TUI draft → Server RPC → validate/preview/save
                                         → justice.jsonc
```

Pure Coreで層合成、Alias展開、Profile選択、Candidate/Binding生成と検査を行う。RuntimeにファイルI/O、Native一覧取得、Snapshot、RPC、保存を配置。TUIは入力・差分・確認・結果表示のみ。生成したRegistryはメモリ内の派生データであり、もう一つの正本ファイルとして永続化しない。

## 6. 設定契約（提案）

### 6.1 配置・互換性

- Global: `~/.config/opencode/justice.jsonc`。XDG_CONFIG_HOME等の上流設定探索規則は公開仕様を確認して整合させる。未確認の探索を断定しない。
- Project: 検証済みProject root直下の `.opencode/justice.jsonc`。現在ディレクトリから任意に親へ探索しない。複数Worktree/別Projectの境界を混同しない。
- どちらも存在しない場合のみ、従来の `options.s4` を従来どおり処理する。新形式が一つでも存在し、旧 `options.s4` も指定される場合は曖昧な混在として新規S4解決を停止し、明示的移行案内を返す。新形式の読込み失敗を旧設定への黙示的Fallbackにしない。通常Native動作とDaily Advisoryは継続。
- 新形式は `schemaVersion: 1`。未知のVersion/field、重複JSON key、予約キー（prototype汚染に関係するキー）、不正型、過大入力は拒否。JSONCコメント・末尾カンマを許容するが任意コード/環境変数展開/外部includeを導入しない。
- 提案上限: 各ファイル256 KiB、JSON深度32、IDは既存s4IdSchema以下、Alias/Agent/Category/Profile各64、候補展開後1 Chain最大16、展開総数1024、Request最大16・既存Guidance 8192文字。上限超過で切捨て肯定しない。実装者は既存Host制約に合わせて根拠のある範囲で調整できる。

**JSONC Parser契約（F-001、採否はOwner判断）:** 固定baseの`package.json`はruntime直接依存がeffect/yaml/zod、`bun.lock`にも`jsonc-parser`なし。既存JSONC専用Parserを再利用できる根拠はないため第一候補を `jsonc-parser` 3.x（runtime直接依存、具体版は承認時に固定）とする。同等の既存直接依存が確認できる場合だけ再利用し、独自JSONC Parserは採用しない。依存追加は別途Owner承認後のT1で `package.json` と `bun.lock` のみ必要な差分を変更する。本是正で依存追加・install・Lockfile更新はしない。

- `visit(text, visitor, { disallowComments: false, allowTrailingComma: true, allowEmptyContent: false })` の `onError` を収集。`onObjectBegin/onObjectProperty/onObjectEnd` のobjectごとのkey集合でdecode済みkeyの重複・予約keyを、`onObjectBegin/onArrayBegin` と対応するEndでcontainer深度（root=1、object/array共通、32以下）をObject変換前に検証する。`onError`、重複、深度/サイズ違反が一つでもあれば復元された部分ASTを採用しない。
- 検査成功後に同じoptionsで `parseTree(text, errors, options)` と `getNodeValue(root)` を用いて厳密Schemaへ渡す。`errors` 非空、rootなしを拒否。`parse`による先行Object化はしない。UTF-8不正を拒否、先頭BOMは一つのみ許容し除去したtextを一貫して解析、保存時はBOM有無とoffset基準を保持。空白のみの入力は不正。
- 将来T8では同Parserの `findNodeAtLocation(root, path)` / nodeの`offset,length` / `modify(text,path,value,options)` / `applyEdits(text,edits)` を範囲編集候補にする。変更範囲外のbyteとコメントを比較し、不要な全体整形や原本書換えは不可。UTF-16 offset→byte境界、BOM/改行の保全と再解析を確認。安全な保存契約が成立しない場合はread-only。

### 6.2 使用例（新形式の設計案。v6.3.0でそのまま動作しない）

`~/.config/opencode/justice.jsonc`

```jsonc
{
  "schemaVersion": 1,
  "activeProfile": "standard",
  "modelAliases": {
    "coding": { "models": ["provider-a/model-a", "provider-b/model-b"] },
    "fast": { "model": "provider-b/model-b" },
    "reasoning": { "model": "provider-a/model-a", "variant": "high" }
  },
  "agents": {
    "worker": { "model": "@coding", "categories": ["implementation", "architecture"] },
    "reviewer": { "model": "@fast", "categories": ["review"] }
  },
  "categories": {
    "implementation": { "model": "@coding", "agent": "worker" },
    "architecture": { "model": "@reasoning", "agent": "worker" },
    "review": { "model": "@fast", "agent": "reviewer" }
  },
  "requests": {
    "implementer": { "category": "implementation", "allowFallback": true },
    "architect": { "agent": "worker", "category": "architecture" },
    "reviewer": { "category": "review" }
  },
  "profiles": {
    "standard": {},
    "economy": { "modelAliases": { "coding": { "model": "@fast" }, "reasoning": { "model": "@fast" } } }
  },
  "policy": {
    "models": {
      "provider-a/model-a": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-a/model-a#high": { "billingRef": "subscription-a", "availability": "AVAILABLE" },
      "provider-b/model-b": { "billingRef": "subscription-b", "availability": "AVAILABLE" }
    },
    "agents": {
      "worker": { "models": ["provider-a/model-a", "provider-a/model-a#high", "provider-b/model-b"], "categories": ["implementation", "architecture"] },
      "reviewer": { "models": ["provider-b/model-b"], "categories": ["review"] }
    }
  }
}
```

`policy` はモデル構成と独立した明示的なS4設定上の許可・利用可否の根拠。例のAVAILABLEは利用者の申告であり、Native CatalogやQuotaの観測から自動生成しない。billingRefは秘密情報でない識別子のみ。Policyの詳細は既存S4の制約を正規化するための設計案である。Native Agent `worker`/`reviewer` は実在し、権限・専門性をOpenCode側で定義済みである必要がある。モデル設定の一元化はPrompt/Tool/PermissionまでJusticeに移すことを意味しない。

### 6.3 型・参照

`ModelRef`: `provider/model`（Nativeと同じ形式、Variantを `#variant` で付記可能）または `@alias`。文字列または `{ "model": "...", "variant": "..." }` の形。明示Variantの二重指定は同値のみ許容、競合は拒否。Nativeの識別子分解規則を使用し、末尾分割など独自推測をしない。

具体モデル分解は、固定V2.3.2の`@opencode/plugin`公開ルート（`packages/plugin/package.json` の `exports["."]` → `src/promise/index.ts` の `export { Model } from "@opencode/schema/model"`）から `Model.Ref.parse` を使うRuntime adapterを第一経路とする。既存直接/peer依存2.3.2で静的export連鎖を確認済み（実際のinstall環境でのimport/typecheckは未実行）。`@opencode/schema`はlock上の間接依存であり直接importしない。公開ルートが実装時に利用不能と確認された場合のみ、固定版 `packages/schema/src/model.ts` に準拠したbounded adapterを用い、公開APIのない内部パスへ依存しない。最初の `/` をprovider境界、以後最初の `#` をVariant境界とする。providerが空/`#`を含む、modelが空、Variantが空/追加`#`を含む、`/`がない場合は拒否。model内の追加 `/` は保持する。既存s4IdSchemaの制限も満たすこと。例 `p/org/model#high`→`{provider:"p",model:"org/model",variant:"high"}`、`p/m#`、`p/m#v#x`、`p#/m`、`/m`、`p/`、`p` は拒否。Pure Coreは注入された`ParseConcrete`のみ使用しNative importなし。互換fixtureをT1/T2で固定し、公開経路が利用可能なら同じfixtureで照合する。

`ModelSpec`: `model` または `models` のどちらか一方。`models` は順序付きModelRef配列（非空）。単一`model` がAlias Chainを参照した場合もChain全体をその位置に展開する。単一参照にVariant上書きを付ける場合は、展開後の具体候補が1件のときのみ許容し、Chain全体に同じVariantを暗黙適用しない。Aliasはモデル選択を表し、Permission/Prompt/利用認可を含まない。

Agent定義にはモデル設定と利用可能Category宣言、Categoryにはモデル設定・Category-only時のNative worker Agent、Requestにはagent/category/explicit/allowFallbackを持つ。既存の任意Request IDを維持する。Agent+Categoryは指定Agentを維持する。Category-onlyは明示workerが必要。自動Agent生成や権限コピーは行わない。宣言レベルの不整合と個別Requestの解決不能は§7.1で区別する。

PolicyはGlobalのみから明示的に定義する（初期設計）。Project/Profileで許可集合の追加、billingRefの変更、UNKNOWNをAVAILABLEへ変更する操作を許さない。Project/Profileは許可済み候補の選択・並べ替え・参照の変更に限定し、Policyの編集が必要ならGlobalを明示編集する。Global fileも真正なOwner認可源ではなく、Agentが書き得る点を明示する。新形式では従来の詳細設定に相当する許可を簡潔に一箇所に集約し、単なるモデル指定から許可を生成しない。

### 6.4 MergeとProfile

1. Globalの形を検査。Projectを同様に検査。
2. Globalの各Map（modelAliases/agents/categories/requests/profiles）へProjectの同一IDを**定義全体で置換**。他IDは維持。配列連結・暗黙deep merge・null削除は行わない。`activeProfile` はProject指定を優先する。Policyは前節のGlobal専用。
3. 選択Profile（設定で指定、または予約された空の `standard` 既定）を一度だけ適用。Profile差分はmodelAliases/agents/categoriesのMapで同一IDを全体置換する。Profile内のProfileやactiveProfile、policy、requestsの変更は初期対象外。Profile間継承なし。未知Profileは拒否。`standard` の明示定義は許容する。
4. 全AliasをDFSで検査・展開し、未定義・循環・制限超過を拒否。候補順は外側から左→右、内側Chainも左→右。重複provider/model/variantは既存Registry互換のため競合として拒否（暗黙dedupeやbillingRef変更なし）。
5. Agent/Categoryの宣言参照、最終requestsの形・件数、Global Policyの具体参照を§7.1に従い検証。Request固有のagent/category解決は既存Resolverに委ねる。生成したProfile名は決定的かつ衝突を検査する。既存Registry/Resolverの型へ変換。
6. Native Catalogと照合し、既存Resolverで解決する。設定由来・Policy由来・Native由来の情報を区別し、immutable Snapshotを生成。

Profile差分は共通設定を継承するが、同じ定義のフィールドが暗黙に残ることはない。TUIでモデル候補だけ編集する場合は、編集先の完全な定義を生成し差分で確認する。

## 7. モデル解決・Fallback・既存S4への統合

新形式はCategory指定時に既存 `categoryAgentProfile=IGNORE` 相当を明示的に用いる。これは候補の供給元の変更であり、Agentの許可モデル、許可Category、Owner Allowed、Binding、Native Permissionを緩和しない。旧設定のRESTRICT既定は不変。

- Agent-only: AgentのModelSpecから候補。
- Category-only: CategoryのModelSpecと明示worker。許可された組合せのみ。
- Agent+Category: 指定Agentの専門性・権限を保ちCategory ModelSpecから候補。
- 明示Model/Variant: 利用者の明示指定を優先するが、有効候補とPolicyの完全一致・Nativeの明示指定条件が必要。失敗時に別モデルに変更しない。
- 解決不能: S4 UNAVAILABLE/UNKNOWNと理由を表示。誤って別Agent/Category/高価モデルを選択しない。既存Native-only動作は継続し得るが、Justiceがモデル適用に成功したとは扱わない。

既存Resolverの候補選択規則をそのまま利用する。既存実装はdisabled/許可外/Catalog外の候補を選択集合から除外し、許可済み候補の明示UNAVAILABLEに対してRequestのallowFallback=trueなら後続候補を評価する。UNKNOWNの候補は停止し、明示モデルはFallbackしない。この差をTUIで説明し、カタログ欠落をQuota枯渇と同一視しない。新形式の許可範囲外参照は§7.1で共通不正・Request失敗・候補除外を一意に分類し、選択可能な候補を広げない。Chainの順序設定だけで実行中の再試行を許可しない。

### 7.1 拒否単位・固定Reason（F-002）

処理順は構文・共通構造検証 → 選択Profile/Alias展開 → Global Policy参照検証 → 既存共通base検証 → Requestごとの既存Resolverとする。最初の共通失敗でS4全体を停止する。個別Request失敗は他Requestを無効化しない。候補除外はResolverの既存意味を維持する。下表のConfigReasonは内部の文書契約、Resolution.reasonは既存型であり、公開RPCには§8の固定理由へ変換する。

| 拒否単位 | 入力条件 | 固定Reason / 結果 |
| --- | --- | --- |
| CONFIG_WIDE_INVALID | UTF-8不正、JSONC構文エラー、重複key、予約key、サイズ/深度/件数上限 | `INVALID_UTF8` / `JSONC_SYNTAX` / `DUPLICATE_KEY` / `RESERVED_KEY` / `LIMIT_EXCEEDED` |
| CONFIG_WIDE_INVALID | Schema不正（未知field/version、model/models競合、Requestにagent/categoryなし、Profile内policy等） | `INVALID_SCHEMA` |
| CONFIG_WIDE_INVALID | 新旧形式混在 | `MIXED_FORMAT` |
| CONFIG_WIDE_INVALID | 未定義Profile、未定義Alias、循環Alias | `UNKNOWN_PROFILE` / `UNKNOWN_ALIAS` / `ALIAS_CYCLE` |
| CONFIG_WIDE_INVALID | 具体モデル分解失敗、Variant指定競合、単一候補必須の参照が複数候補へ展開（explicitを含む） | `INVALID_MODEL_REF` |
| CONFIG_WIDE_INVALID | 展開した同一provider/model/variantがChain内で重複 | `DUPLICATE_CANDIDATE` |
| CONFIG_WIDE_INVALID | 有効構成のAlias/Agent/Category/Request.explicitまたはPolicy.agents.modelsの具体参照がGlobal policy.modelsに存在しない（billingRef/availabilityを作れない） | `POLICY_REFERENCE_MISSING` |
| CONFIG_WIDE_INVALID | 宣言レベルの参照不整合（Agent/PolicyのCategory参照、Category workerが未宣言等）、生成Profile IDの衝突 | `STRUCTURE_INVALID` |
| CONFIG_WIDE_INVALID | `validateRegistry` / `validateRequestBase` / `formatS4MultiGuidance` の共通検証がINVALID/CONFLICT/UNKNOWN_REFERENCE等を返す（宣言済みAgentがNative一覧にない場合を含む） | `BASE_INVALID`（既存の共通reasonは安全な内部診断に保持可能、公開はCONFIG_INVALID） |
| CONFIG_WIDE_INVALID | 合成後requests省略・空Map・17件以上 | `INVALID_SCHEMA`（省略/空） / `LIMIT_EXCEEDED`（17件以上） |
| REQUEST_UNAVAILABLE | 有効構成のRequestが存在しないAgent/Category IDを指定 | 既存 `UNKNOWN_REFERENCE`（共通定義自体が正常である場合） |
| REQUEST_UNAVAILABLE | Agentの宣言CategoryとPolicy許可Categoryの積集合に指定Categoryがない | 既存 `UNAPPROVED` |
| REQUEST_UNAVAILABLE | 個別のworker/Bindingなし、許可Bindingなし、無効Category/Binding/Profile | 既存 `UNKNOWN_BINDING` / `UNAPPROVED_BINDING` / `DISABLED` / `AGENT_PROFILE_DISABLED`（Resolverの判定順のまま） |
| REQUEST_UNAVAILABLE | Global Policyに存在するexplicitが選択Chainにない、Agent.allowed/Catalog等により選択集合から外れる、または明示pinのVariant/billingRefが一致しない | 既存 `UNAPPROVED`。別候補へFallbackしない |
| CANDIDATE_EXCLUDED | Global Policyに存在する候補だが当該Agentの許可外、disabled、Native Catalog外（Variant未対応を含む） | 既存の許可済み集合から除外。全候補が除外されれば当該Request `UNAPPROVED`。Catalog欠落を明示UNAVAILABLEに変換しない |
| REQUEST_UNAVAILABLE | 選択集合中の先行候補のAvailabilityがUNKNOWN/欠落 | 既存 `UNKNOWN_AVAILABILITY`（allowFallback=trueでも停止） |
| REQUEST_UNAVAILABLE | 選択集合中の先行候補が既知UNAVAILABLEで後続許可済み候補があるがallowFallback≠true | 既存 `FALLBACK_DISABLED` |
| REQUEST_UNAVAILABLE | 既知UNAVAILABLEの明示pin、又は後続許可済み候補なし | 既存 `NO_CANDIDATE` |

`CANDIDATE_EXCLUDED`は新しいResolution.reasonではない。候補が除外され、既存Resolverが残りの選択集合を評価することと、既知UNAVAILABLEからのFallbackを区別する。許可外候補を含むCategoryを複数Agentで共有しても、Global Policyに参照が存在する限り構成全体を拒否しない。候補はGlobal Policyから正規化し、Agentごとのallowedとcategoriesで絞る。許可Categoryの積集合にないBindingは生成しない。正常なAgent/Category RequestはCANDIDATE_ONLY、別のAgentの許可が成立しないRequestはUNAVAILABLEのみ。Category-onlyは明示workerのみを使う。別Agent/Requestから候補を借りない。

明示pinはGlobal Policy上の完全なCandidateに変換できることが構造契約である。未定義AliasやGlobal Policyにない具体IDをexplicitに置いた場合は共通不正（偽のbillingRefやpin省略で個別診断を作らない）。変換済みpinの個別選択条件の不成立はREQUEST_UNAVAILABLE。通常のRequestのagent/category IDは共有定義の参照妥当性検査と分け、存在しないIDもそのRequestに保持して既存Resolverに診断させる。新規のGuidance生成ロジックは導入しない。

`requests`の件数はGlobal/Projectの定義単位合成後に検査する。各層で省略/空Mapを許容しても、最終省略/空Mapは`INVALID_SCHEMA`。1件・16件は他条件が正常なら有効（既存Guidance文字数上限を維持し、STATUSでは全件）。17件は`LIMIT_EXCEEDED`。未指定Requestの自動生成、暗黙default、切捨ては新形式で行わない。従来単一Request→defaultの正規化はlegacyのみ従来どおり。

### 正規化時の権限境界

RegistryのAgent/Category Binding、Category worker、S4 AgentPolicy.allowed、ownerAllowed、availabilityを明示Policyと設定された関係から機械的に正規化する。Categoryの `agent` はCategory-onlyの委譲先宣言であり、他AgentとのBindingの許可は `policy.agents.<id>.categories` とAgentのcategoriesの双方から確認する。候補のbillingRefはPolicyからのみ取得する。PolicyとNativeの照合結果が異なる場合は肯定的に補完しない。生成されたS4設定は既存validateRegistry/validateRequestBase/resolveRequestを通す。

## 8. Profile適用・Session境界

設定ファイル上の `activeProfile` はその層での既定選択。TUIからの保存で既定を変更可能だが、保存は実行中のSessionへの即時適用と同義でない。

- S4 ON時に新形式の有効設定・Native Catalog・選択Profile・設定revisionを読み取り、既存Session/Project/Directory identityとepoch/generationに束縛したimmutable Snapshotを作る。従来のSnapshot契約に整合させる。
- Profile切替・設定保存後の既定は次回の明示ONから有効とする。初期版は既存ONを暗黙refreshしない。既存Sessionは旧Snapshotを参照することをSTATUSで表示し、再ONの案内を行う。既に履歴へ入ったGuidanceは消せない。
- 既存ON中にPolicyが狭まった場合、旧Snapshotから新しい実行許可を作らない（Phase 1〜3は推薦のみ）。Phase 4で実行を接続する場合は直前再検証、revocation、generation、適用範囲を別の安全ゲートとして必須にする。真正なOwner Authorityが必要な操作は未成立のまま停止。
- OFF/再ON/終了/dispose、後着操作、古いDialog/RPC応答、Location変更を既存境界で扱う。他Sessionや子Sessionに暗黙伝播しない。S4とDailyは独立。Host再起動でS4 OFFを維持。
- configured/recommended、設定ファイルrevision、active Session revision、Profile、Alias由来、Native application状態を分ける。実モデル観測は未証明なら `NOT_VERIFIED`。Statusの表示値はboundedなIDのみとし、秘密値・billingRef・絶対パス・raw errorを出さない。

### 8.1 Activation Result・既存RPCへの変換（F-004/F-005）

`src/core/s4-guidance.ts` が `ModelConfigMeta = Readonly<{profile: string; revision: string; source: SourceProjection}>` と `S4MultiInput.configMeta?: ModelConfigMeta` を所有する。`SourceProjection`はPure Coreの`src/core/s4-model-config/resolve-config.ts`の型をtype-only import（逆Runtime依存なし）。`s4-advisory.ts` のON型 `S4StatusSnapshot` のみoptional `configMeta` を追加し、既存Sessionコピーを利用する。公開STATUSの追加行は安全なID・digest・層/出所のbounded projectionのみ。旧入力にmetadataなし、既存推薦・Fallback・Guidance生成ロジックは不変。

内部ServiceとControllerの境界は同じ `ActivationResult` に統一する。`src/runtime/s4-rpc.ts` が `type ActivationResult = Readonly<{ok:true;value:S4MultiInput}> | Readonly<{ok:false;reason:ActivationFailure}>` を所有し、`ActivationFailure = 'CONFIG_INVALID' | 'CONTEXT_UNAVAILABLE' | 'NATIVE_READ_FAILED' | 'ACTIVATION_FAILED'` とする（既存S4UnavailableReasonの部分集合）。Serviceは`ConfigResult`を下表で変換し、`S4CommandDeps.loadInput(): Promise<ActivationResult>` に接続する。ConfigReasonを公開RPCへ漏らさない。

| 入力・失敗 | ActivationFailure / 処理 |
| --- | --- |
| §7.1 CONFIG_WIDE_INVALIDの全ConfigReason | `CONFIG_INVALID` |
| `ROOT_UNVERIFIED`（root/Location/Worktreeの安全性不明）、`READ_UNAVAILABLE`（設定ファイルI/O失敗・欠落未証明） | `CONTEXT_UNAVAILABLE` |
| Native Agent/Model一覧取得の例外・失敗 | `NATIVE_READ_FAILED` |
| Native一覧Location不一致（既存loadInputのundefined相当） | `ACTIVATION_FAILED` |
| legacy schema不正/未指定 | `CONFIG_INVALID`（従来fixed responder相当） |
| legacy builderのundefined / 例外 | `ACTIVATION_FAILED` / `NATIVE_READ_FAILED`（従来の意味） |
| 既存Session検証失敗・workspace・dispose・SUPERSEDED | 既存Controllerの判定を変更しない。新Serviceに移さない |
| service.onMulti=false / status projection不正 | 既存 `ACTIVATION_FAILED` / `SNAPSHOT_INVALID` |

有効化前に旧ONをOFFにする既存昇格処理、後着ON/OFF・dispose時のgeneration確認、await後の最終Session確認と同期commitを維持する。loadInputの例外は従来どおり`NATIVE_READ_FAILED`に縮退。待機後はcurrent generationを先に検査し、古い失敗結果で新しいONをOFFにしない。currentな失敗のみ既存failOff（UNAVAILABLE、confirmed OFF）、成功時だけ最終Session再検証してonMulti。旧来の初期不正schemaのfixed responderは、両ファイル欠落が検証済みで再読込不要と断定できない場合には永続化しない。次のONで再読込し、legacy無効時のCONFIG_INVALID意味は維持。公開RPCの `{outcome,text}`、commands/request shape、既存SESSION_MISMATCH/LOCATION_MISMATCH/WORKSPACE_UNSUPPORTED/SUPERSEDED、DISPOSEDを変更しない。

## 9. Native Integration（Phase 4 条件付き設計）

D-MCP-06は目標・アーキテクチャ方向の採択で、既存の権限・公開Tool制約の解除ではない。以下を順に評価する。既存APIの静的確認だけで実機成功を宣言しない。

1. **既存Native Agent選択:** Categoryごとに、既に同じ具体model/variantを設定されたNative Agentが存在し、必要な専門性・Permission・Bindingを満たす場合、親Agentが通常のNative委譲を選ぶ。現在のGuidanceを再利用する。別Agentの権限が異なる場合に代替として使わない。この方式だけでは同一Agent×複数Categoryのモデル適用を一般化できない。
2. **Native Agent Transform:** 固定構成としてモデル設定だけを更新できる可能性があるが、共有Agent状態、reload、他Session/Project/Pluginとの競合、既存Sessionへの影響、復元、OFFの意味を実証するまで有効にしない。委譲ごとのグローバル書換えは禁止。Native Agentの追加APIが存在するとは仮定しない。永続Native Agent設定を書き換える移行は今回の標準経路にしない。
3. **Category単位のNative委譲接続:** 同一Agentのモデル差し替えが必要なら公開APIでSession/Invocation局所性、Native Permission、親子関係、継続・Background・取消・失敗時の単回実行、明示モデル指定条件を保てる接続点を確認する。Native Subagentの明示modelパラメータを無条件に注入しない。独自Tool（例 justice_delegate）、tool hookでの無断モデル上書き、内部サービス直接呼出しは未承認。必要な仕様変更や真正なAuthorityがあればOwnerへ具体的な最小案を提示する。

Phase 4の完了条件は、代表的Agent-onlyと同一Agent×異なるCategoryの2通りで、既定・Category優先・Variant・明示モデルの競合条件を含め、Native側で実際に適用されたモデルを公開証拠で区別し、並行Sessionや権限に影響しないことを確認すること。Provider Request直接相関がなければその証拠はUNKNOWN。P3の全面実装を前提にしない。隔離されたMock Hostで接続の実証が可能ならそれを優先するが、実行は別承認された範囲内のみ。

公開契約不足なら該当Native適用を `BLOCKED_NATIVE_CONTRACT` または `NOT_AUTHORIZED` とし、旧Advisoryを維持する。設定解決の成立と実行適用の成立を別々に報告する。未成立のPhase 4を隠してOmO相当の機能完成と宣言しない。無関係なPhase 1〜3や設定管理UIの安全な部分まで停止しない。

## 10. TUI Model Manager（Phase 5）

`/justice-model` をTUI専用の単一入口とし、既存S4 ON/OFF/STATUSおよびDaily 5コマンドを維持する。Nativeのcommand paletteと既存RPC方式を優先する。Server側はモデル設定の唯一の管理者、TUI側には未保存Draftだけを持たせる。S4 OFFでも設定の閲覧・編集は可能とする案だが、それだけでS4 ONやNative適用を行わない。Home画面対応はLocation検証が成立する場合のみとし、Sessionを勝手に作らない。

### 操作フロー

1. 有効設定と出所（Global/Project/Profile）、保存先、現在のSession Snapshot、Native Catalog（有効モデル/Variant）を表示。
2. Aliases / Agents / Categories / Profilesの表示・編集。単一モデル/Chain/Variant、Alias選択・作成・順序変更、Profile差分、Profile選択。具体モデルを追加する際は明示Policyの許可とAvailability状態を区別して示す。PolicyのGlobal編集は別途明示確認し、モデル選択から利用許可を自動追加しない。
3. Serverの検証・Previewで変更前後の構成、未解決候補、影響範囲、保存先、既存Sessionに自動反映しないことを表示。Globalの変更は複数Projectの既定に影響し得るが、全Projectを監査したとは主張しない。
4. 利用者の明示Save操作で、選択した一つのファイルだけを安全に更新。Cancelは書込みなし。既存ONへの反映は明示再ON、又は将来別承認された適用方式に従う。

公開TUI APIで一覧選択、編集、確認、ページングを成立させる。詳細コンポーネントや入力APIは未確認。実装で確認できない場合は安全な段階（read-only表示・ファイル手動編集案内）までとし、書込み機能が完成したと報告しない。

### RPCの契約案

専用Model Manager RPC（名称案 `justice-model-config`）を追加し、既存S4/Daily RPCのshapeを変更しない。`read`/`preview`/`save` 操作を構造化する。saveはServerが発行した対象・revision・draft内容に結び付く短寿命のpreview token、一回限り、Locationとrequest orderを再検証する。任意Path/任意ファイル内容/権限変更/実行コマンドを受け付けない。Serverでsave直前に再解析し、Clientの「検証済み」主張を信用しない。tokenや確認Dialogは認証済みHuman Ownerであることの証明ではない。真正な人間専用書込み保証が必要な運用では、その保証がない経路を有効にしない。既存Native Permissionとユーザーの明示操作条件を尊重し、LLM toolへ公開しない。

### ファイル保全・競合

Serverで既知Global/Project pathのみを解決。安全なparent/root、symlink/特殊ファイル/予期しないHardlink・権限、サイズを確認し、任意Path入力や秘匿値の読み書きを拒否する。新規作成・既存更新とも既存の安全なI/O境界を優先。サポートできないPlatform/pathで書込みはUNAVAILABLE。

JSONCは§6.1の承認済みParser契約を再利用し、構文木・範囲を利用した編集で変更対象以外のコメント/内容を保全する。依存の採否が未承認の間は追加しない。元バイト列からrevisionを計算し、読込時・preview時・保存直前の一致を要求。Server内で同一対象のwriteを直列化、同一ディレクトリの一時ファイルへ書込み、検証・fsync・atomic rename（安全な既存mode維持、必要なdirectory sync）を用いる。rename成功後のdurability不明はUNKNOWNとして再読込を促す。Save結果は新revisionのreadbackで照合し、二重送信/timeoutで自動再試行しない。

一般の外部Editorが同時に書く状況で、hash確認とrenameだけでは原子的compare-and-swapを保証できない。外部編集競合を完全排除すると主張しない。非協調外部Editorとの競合を排除できる安全な排他/条件付き更新の契約が成立しない場合、検出可能な競合で停止し、その保存経路を常にread-only/手動編集に制限する。競合時に無断merge・強制上書き・他ファイルの復元をしない。秘密値・原本全体・絶対Pathをログへ出さない。部分成功時は実際の保存状態と適用状態を分けて報告。

## 11. Phaseと増分の境界（設計者提案）

| Phase | 内容 | 実用成果 / 依存 |
| --- | --- | --- |
| 1 | Configuration Foundation | JSONC、Global/Project、旧設定互換、安全な検証。Phase 2と一体で初めて役割別設定として実用化。 |
| 2 | Model Resolution | Alias、Agent/Category、明示Policy、候補Chain、既存S4統合。Phase 1に依存。 |
| 3 | Profile Management | 差分構成、選択Profile・revision、再ON時反映、STATUS。Phase 1/2に依存。 |
| 4 | Native Integration | 実行への安全な適用。公開契約・隔離・権限・承認が成立する部分だけ。Phase 1〜3に依存。 |
| 5 | TUI Model Manager | 統合入口、選択/編集/Preview/保存。Phase 1〜3に依存し、Phase 4の成立を閲覧・設定管理の前提にしない。 |

Phase 1〜3を一つの実用的な設定管理PR候補とする。Phase 4とPhase 5は責務・リスクが異なるため別PR候補（順序はPhase 4の実現性と利用価値次第）。PR数は最大3を目安とし、文書専用PRやPhaseごとの独立レビューTaskを必須にしない。実際の粒度と実装承認はwriting-plans時/Owner判断で確定する。本書は実行計画ではない。

## 12. 受入条件と検証

| ID | 受入条件 | 検証の主対象 |
| --- | --- | --- |
| AC01 | Global/Projectの定義単位合成、Profile適用、旧形式単独の互換、混在・不正設定時の安全縮退 | Loader/merge/runtime test |
| AC02 | 直接モデル、Alias、Alias Chain、ネスト、Variant、順序、未定義/循環/重複/上限を決定的に扱う | Pure unit test |
| AC03 | Agent-only/Category-only/Agent+Category/明示モデル、Category優先と既存RESTRICT互換、Policy/Binding/Native Catalog制約を維持 | Compiler/Resolver回帰 |
| AC04 | 既知UNAVAILABLEとallowFallback、UNKNOWN停止、明示pin、許可外・無効Variantを区別。Runtime Retryなし | Resolver/Guidance test |
| AC05 | 選択Profile・revision・設定/推薦を区別し、OFF/再ON、並行Session、Location変化、dispose、古い応答で旧Snapshotを誤適用しない | Runtime/RPC test |
| AC06 | Native実行に適用する場合、同一Agent×複数Categoryの実モデル差、権限維持、並行Session隔離、継続・取消、重複実行なしを確認。未成立時は明示的に非適用 | 固定Hostの限定実証・Native回帰（Phase 4のみ） |
| AC07 | TUIの単一入口、Nativeモデル/Variant選択、Alias/Chain/Profile編集、保存先とPreview、Cancel、古いrevision、timeout、設定原本の保全 | TUI/RPC/Real-FS test（Phase 5のみ） |
| AC08 | Default OFF、Daily/S4独立、既存8コマンド、Advisory境界、No new LLM、秘密値なし、既存保証値とStrict/Production HOLD | 既存回帰＋必要な統合test |

試験配置は固定baseの既存Suite契約に従う。`vitest.config.ts` は `tests/**/*.test.ts`（`tests/dist/**`、`tests/real-fs/**`、node_modules除外）でPure/注入I/O/Mock Hostを収集、`vitest.integration.config.ts` は `tests/real-fs/**/*.test.ts` で実FS・実モジュール（build前提）、`vitest.dist.config.ts` は `tests/dist/**/*.test.ts`（build前提）。固定Host観測は別承認下の限定証拠でありmock/実FSの成功を代用しない。各対象ファイル名とtest件数/実行結果を確認し、suite成功だけで収集を証明したとしない。

試験は既存 `.devcontainer` 内Bunで `bun run test` / `bun run typecheck` / `bun run lint` / `bun run build`、関連dist/integration、`git diff --check` を実施する。これは後続実装時の要件であって、今回実行した結果ではない。既存障害・今回回帰・未実行・環境不整合を区別し、既存成功CIを新HEADの検証に流用しない。WBS・テスト名・変更ファイルの確定は実装計画で行う。

## 13. 保証・互換性・停止条件

- `formalVerdict=UNKNOWN` / `ownerAuthorityStatus=NOT_PROVEN` / `coverageCompleteness=NOT_ESTABLISHED` / `trustLevel=OBSERVED` を維持。Configured/Recommended/Applied/Observedを混同しない。適用状態は公開Native結果が成立したときのみ表示し、実際のProvider Requestまで証明したとはみなさない。
- Default OFF、Advisory Only（Phase 1〜3、現行経路）、Daily/S4独立、既存Native Permission、P1/P3 DEFERRED、B1 CLOSED_WITH_LIMITATIONS、Strict/Production HOLD。既存OTEL Tokenの失効・ローテーション・影響確認が未確認なら該当経路の新規利用停止。新たな秘密値やProvider認証情報は保存しない。
- 旧設定の意味や公開契約を壊さず、新設定の曖昧・不正入力はS4だけ拒否。通常Native動作のfail-openを、Justiceの肯定的な適用判定や実行制御へ読み替えない。
- 新規公開Tool、グローバルAgentの無断変換、Policy緩和、真正な認可を要する操作、安全な書込みが証明できない経路、未承認の依存/環境変更は該当操作を停止。独立した作業は前進可能。
- 初回レビューと必要な限定是正でOwner Checkpointへ。未検証を理由にレビュー循環・全面再設計・別Taskを自動開始しない。

## 14. 今回の成果物とOwner Checkpoint

D-MCP-01〜07とAC01〜08を維持し、F-001〜005の限定是正を行った。残る条件は (a) Phase 4の公開Native接続点と認可・隔離の実現性、(b) Phase 5の公開TUI入力/保存APIと非協調Editor競合を排除できる保存契約、(c) JSONC Parser依存のOwner採否と是正後文書のOwner受入・PR 1開始判断。a/bは未検証であり、観測済み失敗ではない。PR 1に無関係な条件はPR 1の完了条件にしない。

旧原本に対応する実装計画書は作成済み。今回の完了条件はF-001〜005の文書限定是正と対応計画の静的整合性確認。製品コード・テスト・依存・Lockfile・CI・実行環境・Issue/PR・Releaseは変更しない。是正後文書のCommit/Pushと実装は別途Owner承認。独立再レビュー・追加是正・後続Taskを自動開始しない。
