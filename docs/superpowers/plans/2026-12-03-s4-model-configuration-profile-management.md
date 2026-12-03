# Justice v6 — S4 Model Configuration & Profile Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> 本計画は実装承認待ち。上記Skillの選択・実行はOwner承認後のみ。Taskごとの独立レビューを必須化せず、PR単位の初回レビューと必要な限定是正の後にOwner Checkpointを置く。既存のOwner指示を優先する。

**Goal:** OmOに近いAgent/Categoryモデル設定をGlobal/Project JSONC・Alias・構成Profileで一元管理し、成立する公開Native契約の範囲で実行に反映し、TUIから操作できるようにする。

**Architecture:** 新形式をPure Coreで正規化して既存S4 Registry/Resolverへ入力し、ServerがSession Snapshotと設定I/Oを所有する。Native実行への接続は独立した条件付きAdapterとし、TUIは既存Native RPCを用いて閲覧・編集・確認を行う。既存Advisoryはそのまま残す。

**Tech Stack:** TypeScript、Zod v4、Bun、Vitest、OpenCode Plugin/TUI 2.3.2、JSONC `jsonc-parser` 3.x候補（新規runtime直接依存、Owner採否待ち。独自Parserなし）、既存Node/native安全I/O。

**Spec:** `docs/superpowers/specs/2026-12-03-s4-model-configuration-profile-management-design.md`（[Issue #440](https://github.com/yohi/justice/issues/440)）

- Owner承認済み設計原本 SHA-256: `60cee19a82a0120c62da7ca95a6fd65696846824541c0543626be769cc217bca`（32,754 bytes）。旧設計Blob `b8bb26ada0e4dbd773d6cb4dc3efbb063c94ab74`。旧計画 SHA-256 `4d9fa0160b21d3aa9fa4f3650356eada037e698f9950bcbf5194e337b1f65a10` / Blob `40251cf07e92d6c32fb569b84dbd988642c161a2`（44,538 bytes）。両原本はHEAD `5606416c912f61a71e359af012f85229568c957d` に保持。今回のF-001〜005限定是正後文書は別IdentityでOwner受入待ち。是正版Identityは実測とGit履歴で管理し旧hashを流用しない。設計・計画作成承認は製品変更承認ではない。
- 基準: Justice v6.3.0 / `2e7b0b7d676df2c0482a886b3d54c8a07c3d8ffc`、OpenCode V2.3.2。以降のPRは直前の承認済みmerge HEADにrebase/派生し、実行前に差分を確認する。未知の変更を巻き戻さない。
- 計画配置候補: `docs/superpowers/plans/2026-12-03-s4-model-configuration-profile-management.md`。今回の是正後文書のcommit・pushは別途明示承認範囲内。

## Global Constraints

- 採択 D-MCP-01〜07。実行前Fallbackのみ。Runtime Fallback、自動Retry/Dispatch、Quota自動取得・推定・自動Profile切替、Protected Authority新規実装、P1/P3、B1再実証、Daily GAP-05、Strict E1/E2/E3、Production Opt-in、Private API/SQLite依存、追加LLM呼出しは対象外。
- Native First / Superpowers First / Default OFF / Daily・S4独立 / Advisory Only（PR 1と既存経路）。PR 2の接続は公開契約・認可・隔離の証拠と別途承認が必要。設定、Dialog、ON、hash、tokenは真正なOwner認可の証拠でない。
- Pure Core、immutable public state、JSON-only persistence、通常Nativeのfail-open、Justice解決・適用・保存は該当境界でfail-closed。原則公開Toolはjustice_reviewのみ。既存Daily例外以外の公開Tool追加は未承認。
- `schemaVersion: 1`、各ファイル256 KiB、JSON深度32、IDは既存s4IdSchema以下、Alias/Agent/Category/Profile各64、展開後Chain最大16、展開総数1024、Request最大16、Guidance最大8192文字。値は設計提案を本計画で維持。緩和は根拠とOwner判断が必要。
- Global `~/.config/opencode/justice.jsonc`（上流のXDG等の規則は検証）、Project root `.opencode/justice.jsonc`。両方欠落時のみ旧 `options.s4`。混在・読込み失敗・不正設定で旧形式にFallbackしない。
- 定義全体置換、Profileは一度のみ、Global Policy限定、モデル指定から許可/billingRef/AVAILABLEを生成しない。Category優先（新形式IGNORE）、旧RESTRICT維持。Policyは真正認可ではない。
- 設定保存後は次の明示ONから適用。旧Session Snapshot維持、他Session/子Sessionへ暗黙伝播なし。新規Native適用は失効やPolicy変更を直前検証できる場合のみ。
- `formalVerdict=UNKNOWN` / `ownerAuthorityStatus=NOT_PROVEN` / `coverageCompleteness=NOT_ESTABLISHED` / `trustLevel=OBSERVED`。P1/P3 DEFERRED、B1 CLOSED_WITH_LIMITATIONS、Strict/Production HOLD。OTEL Tokenの失効・ローテーション・影響確認が未確認の経路は新規利用停止。絶対Path・秘密値・billingRefをSTATUS/ログ/Guidanceに出さない（明示的なGlobal設定編集画面の非秘密識別子は必要な範囲のみ）。
- `.devcontainer/` 内のBunで実施。既存依存・環境・認証を無断変更しない。テスト失敗・未実行・既存障害・未知を区別。既存成功CIを新HEADの証拠にしない。

- F-001〜005の是正範囲: Parser/公開Model分解契約、拒否単位、Suite配置、metadata所有型、Activation Result。D-MCP-01〜07・AC01〜08は不変。Parser新規依存とPR 1着手はOwner承認待ち。T5の限定実証/T6の実装、PR 3の保存成立は後続の別判断。

### Suite契約（F-003）

固定base `vitest.config.ts`: `tests/**/*.test.ts` を収集し `tests/dist/**`, `tests/real-fs/**`, `**/node_modules/**` を除外。Pure/注入I/O/Mock Hostは `tests/unit/` に置く。`vitest.integration.config.ts`: `tests/real-fs/**/*.test.ts` のみ（実FS・実モジュール、`test:integration` はbuild前提）。`vitest.dist.config.ts`: `tests/dist/**/*.test.ts` のみ（`test:dist` はbuild前提）。実FSのRED/GREENは `bun run build && bun run vitest run --config vitest.integration.config.ts <正確な対象ファイル>`。buildエラーや未収集はREDではない。Mock Hostは通常Suiteであり固定Host実観測とは別。固定Host起動/観測は別途Owner承認の限定手順のみ。各コマンドの対象ファイル名・収集件数・実行件数・結果を確認し、suite成功のみで対象テスト実行済みとは主張しない。新規Suite/CI変更なし。

## Review Focus

| 入力・事象 | 期待結果 | Test担当 |
| --- | --- | --- |
| Globalの存在判定に失敗、Projectが別Worktreeまたはsymlinkで境界外 | 欠落と誤認せず新規S4解決停止、Native/Daily継続 | T1 `does_not_treat_unreadable_as_absent` / T4 `rejects_unverified_project_root` |
| Profile差分に別のAlias Chain、重複候補、Policy追加が混入 | 定義全体置換、重複/Policy拡張拒否、順序固定 | T2 `profile_replaces_chain_and_rejects_policy` |
| 第1候補のAvailability UNKNOWN、同一モデルのVariant/Billing違い | UNKNOWN停止、完全一致のみ、暗黙の承認なし | T3 `unknown_stops_even_with_fallback` / `variant_and_billing_are_exact` |
| ONの読込み中にOFF、同一Agentの別Categoryを並行利用 | 古いSnapshotを公開しない、共有Agentを変更しない | T4 `late_on_cannot_publish_after_off` / T5-T6 Native隔離実証 |
| Preview後に外部Editorが更新、Save timeout、token再利用 | 原本保全、保証不能ならread-only、二重Saveなし | T8 `stale_revision_and_replay_never_write` / `unknown_commit_never_retries` |

## 実行境界・PR構成

| PR | Task | 受入条件 | 独立した利用成果 |
| --- | --- | --- | --- |
| PR 1 Model Configuration Engine | T1〜T4 | AC01〜05, AC08 | JSONC設定、Alias、Profile、既存S4推薦への反映。Native実行は従来どおり。 |
| PR 2 Native Integration | T5、条件成立かつ別承認後のみT6 | AC06, AC08 | 安全に成立したNative実行適用。成立しない場合はBLOCKED/NOT_AUTHORIZEDを報告して終了可能。 |
| PR 3 TUI Model Manager | T7〜T9 | AC07, AC08 | Native TUIの閲覧/Preview/編集/保存。未成立の書込みはread-onlyに限定。 |

PR 2/3はいずれもPR 1に依存するが互いに依存しない。PR 2を待つことでPR 3の安全な機能を止めない。PR 1のみを最初の実装承認候補とする。各PRの完了はOwner Checkpoint。後続PRを自動開始しない。独立した設計文書PR・再レビューPRは必須でない。PR 2の根拠が成立しなければ無理に空の製品PRを作成しない。

## ファイル構成（予定、既存パスは固定基準で確認）

| パス | 責務 / Task |
| --- | --- |
| `src/core/s4-model-config/schema.ts` | 新形式の型・厳密な検証・ConfigReason / T1 |
| `src/runtime/s4-model-config/model-ref.ts` | 公開Model.Ref.parse adapter・互換規則 / T1 |
| `package.json`, `bun.lock` | JSONC runtime直接依存追加（Owner承認後のみ） / T1 |
| `src/core/s4-model-config/resolve-config.ts` | Merge・Profile・Alias展開 / T2 |
| `src/core/s4-model-config/compile.ts` | 既存Registry・Request・Policyへの変換 / T3 |
| `src/runtime/s4-model-config/loader.ts` | JSONC読取・root/identity・revision・source選択 / T1 |
| `src/core/s4-guidance.ts` | ModelConfigMeta / S4MultiInput.configMeta型追加のみ / T4 |
| `src/runtime/s4-model-config/service.ts` | Native Catalog取得結果と正規化を統合、Session入力生成 / T4 |
| `src/runtime/s4-plugin.ts`, `s4-advisory.ts`, `s4-rpc.ts` | 既存ON時入力・snapshot/statusの拡張（既存wire契約保持） / T4 |
| `src/runtime/s4-model-native.ts` | 条件付きNative接続（実装承認・公開接続点確定後のみ作成） / T6 |
| `src/runtime/s4-model-config/manager-rpc.ts` | 専用read/preview/save契約・Server token/Location / T7, T8 |
| `src/runtime/s4-model-config/store.ts` | JSONC差分編集・安全な保存能力・readback / T8 |
| `src/runtime/s4-model-tui.ts` | 統合TUI入口・Draft・選択・Preview / T9 |
| `src/opencode-v2-plugin.ts`, `src/opencode-v2-tui.ts` | Model Manager登録・dispose、既存登録維持 / T7, T9 |
| `tests/unit/s4-model-config-*.test.ts` | 純粋関数・注入I/O・RPC/TUIのunit test（新規予定、既存命名規約に必要なら合わせる） |
| `tests/real-fs/s4-model-config-{activation,save}.test.ts` | 実FS・実モジュール / T4,T8（専用integration Suite） |
| `tests/unit/s4-model-native-contract.test.ts` | 注入Mock Host / T5,T6（条件成立時） |
| `tests/unit/s4-model-config-tui-rpc.test.ts` | Mock TUI/Server RPC連携 / T9 |
| 固定Host観測（別承認、T5/T6/T9） | 既存隔離fixtureで限定観測。Mockや実FSのPASSで代替しない |
| `README.md` | 各PRでその時点の実装済み能力・設定例・未検証境界を更新 |

上記の新規名・型は実装計画者の提案。既存型は再exportまたはimportし重複定義しない。`src/core/s4-registry.ts` / `s4-resolution.ts` / `s4-guidance.ts` の意味は変更しない。必要な変更が発覚した場合は互換性差分を示し、権限・Fallback意味の変更は承認までHOLD。ファイル名を変更する必要があれば同一PRの対応表を更新する。

---

## PR 1 — Model Configuration Engine

### Task 1: 新形式Schema・JSONC読取・互換選択（Phase 1）

**Files:** Create `src/core/s4-model-config/schema.ts`, `src/runtime/s4-model-config/loader.ts`, `src/runtime/s4-model-config/model-ref.ts`; Modify `package.json`, `bun.lock`（JSONC依存のOwner承認後のみ）; Test `tests/unit/s4-model-config-loader.test.ts`, `tests/unit/s4-model-config-schema.test.ts`, `tests/unit/s4-model-config-model-ref.test.ts`.

**Interfaces（本計画の新規契約）:**

```ts
type ConfigResult<T> = Readonly<{ ok: true; value: T }> |
  Readonly<{ ok: false; reason: ConfigReason; at?: string }>;
type ConfigReason = 'INVALID_UTF8' | 'JSONC_SYNTAX' | 'DUPLICATE_KEY' |
  'RESERVED_KEY' | 'LIMIT_EXCEEDED' | 'INVALID_SCHEMA' | 'MIXED_FORMAT' |
  'UNKNOWN_PROFILE' | 'UNKNOWN_ALIAS' | 'ALIAS_CYCLE' | 'INVALID_MODEL_REF' |
  'DUPLICATE_CANDIDATE' | 'POLICY_REFERENCE_MISSING' | 'STRUCTURE_INVALID' |
  'BASE_INVALID' | 'ROOT_UNVERIFIED' | 'READ_UNAVAILABLE';
// ConfigReasonは設計§7.1/8.1の固定理由語彙。atは安全な設定キーのみ、raw path/messageなし。
type ModelRef = string | Readonly<{ model: string; variant?: string }>;
type ModelSpec = Readonly<{ model: string; variant?: string }> |
  Readonly<{ models: readonly ModelRef[] }>;
// RawLayer: 設計§6のschemaVersion=1、activeProfile?、各optional map、policy?。
// ProfileOverlay: modelAliases/agents/categoriesのみ。Policy: 設計例のmodels/agents。
function parseLayer(input: unknown, scope: 'global' | 'project'): ConfigResult<RawLayer>;
type ReadResult = { kind: 'absent' } | { kind: 'present'; bytes: Uint8Array } |
  { kind: 'unavailable'; reason: ConfigReason };
interface ConfigReadPort { read(scope: 'global' | 'project'): Promise<ReadResult> }
// ConfigReadPortは検証済みlocationから構築。任意パスを引数にしない。
type LoadedConfig = { kind: 'legacy' } | {
  kind: 'modern'; global?: RawLayer; project?: RawLayer; revision: string;
  globalRevision: string; projectRevision: string;
};
function loadConfig(port: ConfigReadPort, legacySpecified: boolean): Promise<ConfigResult<LoadedConfig>>;
// Runtime model-ref.ts: parseConcreteRef: ParseConcrete（T2のPure Core型をtype-only import）。
```

- [ ] Step 1 — failing tests。`parseLayer`でunknown field/version、Project policy、Profile内policy/requests、modelとmodelsの同時指定、空Chain、予約キー、深度32超過を拒否。JSONCはコメント/末尾カンマを受け入れ、duplicate keyをobject変換前に検出する。

```ts
expect(parseLayer({ schemaVersion: 2 }, 'global').ok).toBe(false);
expect(parseLayer({ schemaVersion: 1, policy: {} }, 'project').ok).toBe(false);
// does_not_treat_unreadable_as_absent
expect((await loadConfig(unreadableGlobalPort, true)).ok).toBe(false);
expect(await loadConfig(absentBothPort, true)).toEqual({ok:true,value:{kind:'legacy'}});
expect((await loadConfig(validGlobalPort, true)).ok).toBe(false);
```

`unreadableGlobalPort`, `absentBothPort`, `validGlobalPort` はテスト内の固定注入fixture（それぞれunavailable/両方absent/有効Global+Project absent）。legacy無し両欠落もlegacy経路へ委ね従来のCONFIG_INVALID等を保持。256 KiB超過、UTF-8不正、duplicate key（escape同値key、ネストしたobject、別objectでは許可）、予約key、absentとemptyを区別。設計§6.1のroot深度32/33、コメント/末尾カンマ、空白のみ、BOM一つをfixture化。各層requestsの省略/空Mapは許容し、合成後のT2で拒否。revisionは対象層の存在/バイト列と順序を含め、二層の連結曖昧性を排除する。

`model-ref.test.ts` は設計§6.3の固定例（`p/org/model#high`のmodel内`/`保持、`p/m#`、`p/m#v#x`、`p#/m`、`/m`、`p/`、`p`拒否）、variant同値/競合を固定する。公開 `Model.Ref.parse` とadapterの対応を確認し、公開経路が利用不能の場合のbounded adapterも同一期待値を用いる。

- [ ] Step 2 — `bun run test tests/unit/s4-model-config-schema.test.ts tests/unit/s4-model-config-loader.test.ts tests/unit/s4-model-config-model-ref.test.ts`。新規関数未実装またはassertion failureをREDとして記録（環境エラーはREDでない）。
- [ ] Step 3 — Zod strict schemaと設計§6.1のJSONC Parser契約を実装する。固定baseのpackage.json/bun.lockを静的確認済み（`jsonc-parser`なし）。第一候補 `jsonc-parser` 3.xのruntime直接依存追加はOwnerが採否と具体版を承認した場合のみ `package.json` / `bun.lock` を変更。未承認時は依存変更・installを行わずJSONC実装をHOLD。`visit`（onError、objectごとのonObjectProperty、object/array開始終了で深度）でObject変換前検査、コメント・末尾カンマ可、空入力不可。同じoptionsの`parseTree`診断と`getNodeValue`は前段成功後のみ。範囲編集用`findNodeAtLocation`/`offset,length`/`modify`/`applyEdits`をT8で再利用する。独自Parserなし。loaderのOS I/Oは注入port、Native/Nodeでroot/pathを検証してからreadする。ENOENTのみ安全な欠落（parent/locationが検証済みの場合）、アクセス拒否・symlink等はunavailable。予約keyは`__proto__`/`constructor`/`prototype`、map own keys。ファイル上限は読込前後で検証。layer構文診断を安全なreason/キー位置に変換。`model-ref.ts` は公開 `import { Model } from "@opencode/plugin"` の `Model.Ref.parse` を用い、既存s4IdSchema境界も検査して `ConcreteModel` に変換。公開exportsの静的根拠は設計§6.3。実installで利用不能が確認された場合のみ同節の固定版規則に準拠したbounded adapterへ縮退。Private API・間接依存の直接import禁止。Pure CoreにはParseConcreteを注入する。
- [ ] Step 4 — Step 2のコマンドを再実行し全対象ファイルが収集・実行されPASS。`bun run typecheck` PASS。Owner承認された依存差分以外のLockfile変更なし。
- [ ] Step 5 — 承認範囲内で対象ファイルのみcommit `feat: add S4 model config schema and loader`。

### Task 2: Profile・Alias・候補Chain正規化（Phase 2/3 pure）

**Files:** Create `src/core/s4-model-config/resolve-config.ts`; Test `tests/unit/s4-model-config-resolve.test.ts`.

**Interfaces:**

```ts
type ConcreteModel = Readonly<{provider: string; model: string; variant?: string}>;
type ParseConcrete = (ref: string) => ConfigResult<ConcreteModel>;
type EffectiveConfig = Readonly<{
  profile: string; revision: string; policy: Policy;
  aliases: ReadonlyMap<string, readonly ConcreteModel[]>;
  agents: ReadonlyMap<string, ExpandedAgent>;
  categories: ReadonlyMap<string, ExpandedCategory>;
  requests: ReadonlyMap<string, ExpandedRequest>;
  // ExpandedAgent/Category = 元の関係宣言と展開済みcandidates;
  // ExpandedRequest = agent/category/allowFallback/explicit具体候補。
  // sourceは各定義の層・選択profile・alias由来を保持。
  source: SourceProjection;
}>;
function resolveConfig(input: Extract<LoadedConfig,{kind:'modern'}>,
  parseConcrete: ParseConcrete): ConfigResult<EffectiveConfig>;
```

- [ ] Step 1 — RED fixture（設計§6.2をテストfixture化）。Globalのcoding chain=[a,b]、Projectがcoding=[b]なら[b]のみ、economyでcoding=@fastなら[b]のみ。`standard`省略時の空Profile、明示standard定義、未知Profile拒否。Global/Project合成後requests省略/空Map→INVALID_SCHEMA、1/16件→成功、17件→LIMIT_EXCEEDED（自動Request生成/切捨てなし）。Profile map自体も定義全体置換。Project/Profile policy拒否。

```ts
// profile_replaces_chain_and_rejects_policy
expect(resolveConfig(economyFixture, parseFixtureRef)).toMatchObject({ok:true,value:{profile:'economy'}});
// 成功値のaliases.get('coding')を[b]と完全比較、aを含まない。
expect(resolveConfig(cyclicAliasFixture, parseFixtureRef).ok).toBe(false);
expect(resolveConfig(duplicateExpandedCandidateFixture, parseFixtureRef).ok).toBe(false);
```

fixtureのa/bはprovider-a/model-a, provider-b/model-b。`parseFixtureRef`は固定テスト用Concrete parser（実Native実装の代替証明に使わない）。ネスト `[ @chain, c ]` を `[a,b,c]` に展開、未使用Aliasも循環/未定義なら拒否、16/17・1024/1025境界、各64/65、model/Variant二重指定同値と競合、単一AliasのVariant上書き、複数候補Aliasへの上書き拒否、直接ModelRefとAliasの同一候補重複拒否。`provider/model#variant`の分解をportに委譲し、parse失敗を別モデルとして推測しない。入力を変更しない・結果をimmutableとして公開することを検証。
- [ ] Step 2 — `bun run test tests/unit/s4-model-config-resolve.test.ts` RED。
- [ ] Step 3 — merge→Profile→DFS→構造/参照検証。Mapの同一IDを値全体で置換、配列連結/null削除なし。`standard`暗黙定義は存在しない場合だけ。DFS visiting/visitedと総展開カウンタ（memoized結果の再利用でも出力件数を計上）。宣言レベルのAgent/Category/Policy参照、明示worker、非空Chain、Candidate identity重複、合成後requests 1〜16件を設計§7.1で検査。Requestの存在しないagent/category IDは共通定義が正常なら保持し、T3の既存Resolverへ委ねる。explicitの構造（具体候補1件）を検査。SourceProjectionは内部構造・安全なID、Policyは変更不可。Profileでrequests/activeProfile/policyを変更しない。Native parserはT1のRuntime adapterを利用（公開入口または固定版bounded adapter）。Pure CoreはNative importなし。
- [ ] Step 4 — Step 2 PASS、T1回帰PASS、typecheck PASS。
- [ ] Step 5 — `feat: resolve model aliases and configuration profiles` commit。

### Task 3: 既存Registry/Resolverへのコンパイル（Phase 2）

**Files:** Create `src/core/s4-model-config/compile.ts`; Test `tests/unit/s4-model-config-compile.test.ts`.

**Interfaces:**

```ts
type NativeSnapshot = Readonly<{
  nativeAgents: ReadonlySet<string>;
  catalog: readonly ConcreteModel[]; // Native enabled chat models・有効Variant
  nativeModels: ReadonlyMap<string,S4NativeModel>;
}>;
function compileConfig(config: EffectiveConfig, native: NativeSnapshot): ConfigResult<S4MultiInput>;
```

既存 `Candidate`, `RegistryInput`, `RequestInput`, `S4MultiInput`, `S4NamedRequest`, `S4NativeModel` を使用する。構成Profileと既存候補Profileは別namespace。生成候補Profile IDは型付きの決定的ID `a:`/`c:` + ID、256上限を超える場合は`STRUCTURE_INVALID`、衝突も同reasonで拒否。設計§7.1の決定表（CONFIG_WIDE_INVALID / REQUEST_UNAVAILABLE / CANDIDATE_EXCLUDED）を唯一の拒否単位契約とし、全Global Policy具体参照検証→既存共通base検証→既存Resolverの順。

- [ ] Step 1 — failing tests。設計§6.2の`standard`例（a=provider-a/model-a, ah=provider-a/model-a#high, b=provider-b/model-b。全3件をGlobal Policy/Native Catalogに登録、利用可否AVAILABLE）をそのままfixture化。元Request 3件にテスト用の明示的な追加Requestを入力し、以下の期待値を`formatS4MultiGuidance(compiled)`で完全一致させる。製品によるRequest自動生成ではない。

| Request fixture | 期待状態 / 具体候補（billingRefも一致） | Native Agent |
| --- | --- | --- |
| `agentOnly: {agent:"worker"}` | CANDIDATE_ONLY: provider-a/model-a、variantなし、subscription-a | worker |
| `implementer: {category:"implementation",allowFallback:true}` | CANDIDATE_ONLY: provider-a/model-a、variantなし、subscription-a | worker |
| `architect: {agent:"worker",category:"architecture"}` | CANDIDATE_ONLY: provider-a/model-a#high、variant=high、subscription-a | worker |
| `reviewer: {category:"review"}` | CANDIDATE_ONLY: provider-b/model-b、variantなし、subscription-b | reviewer |
| `pinned: {agent:"worker",category:"implementation",explicit:"provider-b/model-b"}` | CANDIDATE_ONLY: provider-b/model-b、variantなし、subscription-b | worker |
| `pinWrongVariant: {agent:"worker",category:"implementation",explicit:"provider-a/model-a#high"}` | UNAVAILABLE / UNAPPROVED（Global Policyには存在、implementation Chainにない） | worker |
| `unknownAgent: {agent:"unknown"}` | UNAVAILABLE / UNKNOWN_REFERENCE | unknown（要求ID、Native実在を意味しない） |
| `forbiddenCategory: {agent:"reviewer",category:"architecture"}` | UNAVAILABLE / UNAPPROVED | reviewer |

共有Category fixture: reviewerのAgent宣言・Global Policyのcategoriesに`implementation`を明示追加し、許可モデルはbのみ。`{agent:"worker",category:"implementation"}`→a、`{agent:"reviewer",category:"implementation"}`→b（aの候補除外、allowFallback未指定でも可）、`{agent:"reviewer",category:"implementation",explicit:"provider-a/model-a"}`→UNAVAILABLE/UNAPPROVED。同一compiled snapshotの正常Requestを維持し、別Agentへ切替しない。Global Policyからbの定義だけを削除するfixtureは`POLICY_REFERENCE_MISSING`で共通拒否し、偽のbillingRef/availabilityを作らない。共通定義不整合・未登録Native Agentで既存base検証が拒否すれば`BASE_INVALID`。各行を設計§7.1の決定表に対応付け、既存Resolver理由と結果をassertする。legacyのRESTRICTを変更しない。

```ts
// unknown_stops_even_with_fallback
expect(resolveRequest(unknownFirstInput)).toEqual({state:'UNAVAILABLE',reason:'UNKNOWN_AVAILABILITY'});
expect(resolveRequest(unavailableFirstAllowedFallbackInput)).toMatchObject({state:'CANDIDATE_ONLY',candidate:{model:'model-b'}});
expect(resolveRequest(unavailableFirstNoFallbackInput)).toEqual({state:'UNAVAILABLE',reason:'FALLBACK_DISABLED'});
// variant_and_billing_are_exact: 明示pinのvariantまたはbillingRefを変更→UNAVAILABLE。
```

fixtureはcompile済みのagent/category/chain/ownerAllowed/catalog/availabilityから構築し、第1候補は有効Native Catalog・許可済みでAvailabilityのみ切り替える。Catalog外・disabled・許可外の除外と、既知UNAVAILABLE時だけのFallbackを区別。Global Policyに存在しない具体参照（explicit含む）は`POLICY_REFERENCE_MISSING`。Global Policyに存在するが特定Agentに許可されない候補は候補除外、explicitの選択不成立は当該RequestのUNAPPROVED。設計§7.1の各条件を固定fixtureにし、既存Resolverの意味を変えない。UNKNOWNの次にbがあっても選ばない。明示pinではFallbackしない。
- [ ] Step 2 — `bun run test tests/unit/s4-model-config-compile.test.ts` RED。
- [ ] Step 3 — Policy.modelsの具体IDを完全照合してbillingRef/availabilityを取得。ownerAllowedとAgent.allowedを明示Policyからのみ生成。Agent宣言とPolicyのcategories積集合、worker/Bindingの明示関係のみ正規化。Native catalogはPolicyとの完全一致、enabled、`(type ?? "chat") === "chat"`、variant完全一致を確認。未指定typeを拒否せず、明示非chatは除外。新形式のみcategoryAgentProfile=IGNORE。`validateRegistry`、`validateRequestBase`、`formatS4MultiGuidance` の共通失敗は`BASE_INVALID`。正常baseの個別Request失敗は既存reasonのUNAVAILABLE、許可済み集合外は候補除外（§7.1）。RequestのexplicitはPolicy由来の完全Candidateに正規化、任意参照が複数候補なら拒否。既存の `allowFallback` を保持。診断は固定reason・安全なIDのみ。
- [ ] Step 4 — Step 2 PASS、T1/T2と既存S4 registry/resolution/guidanceの全回帰PASS（実行前に`git ls-files tests | grep 's4-'`で対象確認）。typecheck PASS。
- [ ] Step 5 — `feat: compile model configuration into S4 resolver input` commit。

### Task 4: Runtime ON・Session Snapshot・STATUS・利用案内（Phase 1〜3統合）

**Files:** Create `src/runtime/s4-model-config/service.ts`; Modify `src/core/s4-guidance.ts`（型追加のみ）, `src/runtime/s4-plugin.ts`, `src/runtime/s4-advisory.ts`, `src/runtime/s4-rpc.ts`, `README.md`; Test `tests/unit/s4-model-config-runtime.test.ts`, `tests/real-fs/s4-model-config-activation.test.ts`.

**Interfaces:**

```ts
// src/core/s4-guidance.ts 所有。SourceProjectionはPure Core resolve-config.tsからtype-only import。
type ModelConfigMeta = Readonly<{profile: string; revision: string; source: SourceProjection}>;
// 既存S4MultiInputへ readonly configMeta?: ModelConfigMeta を追加。
// s4-advisory.tsのON S4StatusSnapshotにもoptional configMetaを追加（既存immutable copy）。
// 旧入力でconfigMetaなしの場合、従来のSTATUS/Guidanceを不変にする。
// src/runtime/s4-rpc.ts 所有（既存S4UnavailableReasonの部分集合）。
type ActivationFailure = 'CONFIG_INVALID' | 'CONTEXT_UNAVAILABLE' |
  'NATIVE_READ_FAILED' | 'ACTIVATION_FAILED';
type ActivationResult = Readonly<{ok:true;value:S4MultiInput}> |
  Readonly<{ok:false;reason:ActivationFailure}>;
function loadActivationInput(deps: ActivationDeps): Promise<ActivationResult>;
// S4CommandDeps.loadInput(): Promise<ActivationResult> に統一。
// ActivationDeps: ConfigReadPort、legacy input builder、NativeSnapshot取得、ParseConcrete、
// verified project/directory identity。Host詳細をPure Coreへ渡さない。
```

- [ ] Step 1 — RED。`rejects_unverified_project_root`（別Worktree、workspace、directory mismatch、root未証明）。Global/Project pathは固定・Native公開root契約の検証。legacy-onlyは従来schema/requests/RESTRICT/STATUS、両欠落+legacy無しは従来挙動。新形式をONごとに再読込し、有効Global/Projectを変更してもSession Aは旧revision、Session B/明示再ONは新revision。S4 OFF時はGuidanceなし、Daily state不変、runtime failureはNative動作継続。`late_on_cannot_publish_after_off`、後着ON、Location mismatch、dispose、ON失敗で旧epochを復活させない。構成revisionと現在のファイルrevision、configured/recommendedを区別。Native Catalogのread location mismatch、利用不可モデル、Variant、明示非chatに肯定結果なし。type未指定はchatとして有効Catalogへ。全ログ/Guidance/STATUSの秘密値・絶対Path・billingRef非表示。

```ts
// 既存controller/service fixtureを拡張、テスト用deferredで到着順を制御。
// ON(A, rev1) → config変更rev2 → ON(B) → STATUS(A/B)
expect(snapshotA.configMeta?.revision).toBe(rev1);
expect(snapshotB.configMeta?.revision).toBe(rev2);
// late_on_cannot_publish_after_off: await late ON, then guidance undefined
expect(await controller.contextGuidance(sessionA)).toBeUndefined();
```

追加RED: 設計§8.1のActivation変換表全行をfixture化。`CONFIG_WIDE_INVALID`→CONFIG_INVALID、ROOT_UNVERIFIED/READ_UNAVAILABLE→CONTEXT_UNAVAILABLE、Native一覧例外→NATIVE_READ_FAILED、一覧Location不一致/legacy undefined→ACTIVATION_FAILED、legacy schema不正→CONFIG_INVALID、legacy例外→NATIVE_READ_FAILED。currentな失敗はUNAVAILABLE＋confirmed OFF、後着ON/OFF/disposeで古い成功・失敗とも新Snapshotを変更しない。最終Session再検証、onMulti=false、snapshot不正、既存wire keysをassert。既存`loadInput` mockを`ActivationResult`へ移行して従来結果を回帰確認。実FS testは専用temp dirの2層JSONCを実loaderで読み、改変前後revisionと既存Snapshot、境界外root拒否を確認する。Native一覧は注入mock（固定Host観測ではない）。

- [ ] Step 2 — `bun run test tests/unit/s4-model-config-runtime.test.ts` と `bun run build && bun run vitest run --config vitest.integration.config.ts tests/real-fs/s4-model-config-activation.test.ts` を別々に実行してRED。未収集/build失敗はREDではない。
- [ ] Step 3 — 旧configの既存解析/組立てをlegacy builderとして維持。登録時に不正新形式を確定させて永続的にfixed responderへ閉じ込めない（同一Hostの次回ONで修正設定が読めること）。location/workspace検証の固定拒否は維持。`loadActivationInput` / `S4CommandDeps.loadInput` をActivationResultへ統一し、T1〜T3のConfigReasonを設計§8.1の表どおり変換する。current generation確認→失敗なら既存failOff→成功なら既存最終Session検証→同期onMulti。旧undefined/例外の意味を保持し、旧結果による新ONのOFF化を防止。固定版Location.Info.project.directory/canonicalは存在するが安全なroot選択・Worktree隔離の証明ではない。新形式に必要なProject rootの公開根拠と境界検証が成立しなければROOT_UNVERIFIEDで停止（未知をabsentにしない）。上流XDG探索規則も固定版確認。Native Snapshotを既存context.agent.list/model.listで取得、公開Model.Infoに従い `(type ?? "chat") === "chat"` とenabled/Variant一致を使用。設定revisionは二層digest、選択Profile・出所をCore所有のModelConfigMetaとしてS4MultiInputとON StatusSnapshotへ追加。Pure CoreからRuntimeへのimportは禁止。既存Guidance生成・推薦・Fallbackロジックを変更しない。既存S4 RPCの `{outcome,text}` / command / sessionID / directory schemaは変更しない。STATUSの既存ON/OFF・candidate数・並び・上限を維持し、modernのみ追加行。現在のrevision読取不能はUNKNOWN表示、active snapshotは再計算しない。ON/OFF generationの既存同期区間を守る。read-only current file revision表示は再読込結果の観測であり適用ではない。`README.md`に動作する設計例、明示Policy、旧形式、再ON、FallbackとUNKNOWN、非実行保証を記載。
- [ ] Step 4 — Step 2 PASS。T1〜T4および既存S4/Daily関連test、`bun run test`、`bun run typecheck`、`bun run lint`、`bun run build`、`bun run test:dist`、`bun run test:integration`、`git diff --check`をfresh実行。固定版SDK/Hostのread-only確認（許可済みのローカル・mock環境のみ）、実環境の検証は別承認。未実行をPASSにしない。
- [ ] Step 5 — `feat: activate S4 model configuration snapshots` commit。是正後文書をOwnerが受け入れた版のIdentityで配置し、旧承認原本のhashを新Identityとして流用しない。PR 1の成果・AC01〜05/08・Native非適用を報告。

**PR 1停止条件:** 完全な新形式の設定解決と既存S4推薦を提供し、旧形式回帰が成立すれば終了。実行モデル適用の欠如はPR 2の既知残余。Phase 4/5の未成立だけでPR 1を不合格扱いしない。重大な設定許可拡張、path境界破壊、旧形式回帰があれば該当機能を閉じる。PRのPush/Create/Merge/Releaseは各承認範囲に従う。

---

## PR 2 — Native Integration（Phase 4、条件付き）

### Task 5: 固定Host公開契約の限定実証と接続方式判定

**Files:** Test `tests/unit/s4-model-native-contract.test.ts`（注入Mock Host、既存fixture再利用可能な場合のみ）。固定Host限定観測は別承認の既存fixture/起動手順で行い、Mock Suiteとは別に証拠を記録する。必要な結果は同じPR本文または短い証拠記録へ。新規文書だけのPRは必須にしない。

**Interfaces:**

```ts
type NativeContractResult = Readonly<{
  mode: 'EXISTING_AGENT' | 'TRANSFORM' | 'INVOCATION_LOCAL' | 'NONE';
  evidence: 'VERIFIED' | 'NOT_VERIFIED' | 'OBSERVED_FAILURE';
  authority: 'NOT_PROVEN' | 'VERIFIED_FOR_OPERATION';
  reason: string; // 固定診断語彙、秘密値や生エラーなし
}>;
```

これは判断・証拠の契約であって、新規Runtime APIの存在や認可を主張しない。既存Native経路の選択、Agent Transform、Category単位のInvocation-local接続の順に比較。

- [ ] Step 1 — 事前にHost 2.3.2、公開SDK型、既存mock fixture、起動方法、許可済み実証範囲を確認。`AgentDomain.transform/reload` は存在、AgentEditorにaddなし。Session局所性、公開Invocation-local接続、認可は未成立。Native `subagent.model` はuser明示要求条件。既存のR01/R02/R06 dispositionと矛盾する操作は実行しない。
- [ ] Step 2 — Owner承認された隔離Mock Hostのみで、同一Agent・Category A/B・異なるモデル/Variant、Session A/Bの並行、Agent-only、明示モデル要求と非要求、Permission deny、親子Session、継続、取消、Background、失敗・二重実行を検査できるfixtureを用意。モデルの証拠は公開Session/Invocation/Provider観測の由来を区別する。実LLM・課金・共有Agent書換え・本番接続なし。接続点未確立ならfixtureで推測を代用しない。
- [ ] Step 3 — 承認済みMock fixtureがある場合 `bun run test tests/unit/s4-model-native-contract.test.ts` を対象収集・実行。固定Host観測は別承認の既存手順で行い、未承認/未成立時はNOT_VERIFIED。上記各条件にVERIFIED / NOT_VERIFIED / OBSERVED_FAILUREを付ける。Provider Request相関がなければ実Provider実行モデルはUNKNOWN。静的ソース確認、mock test、実Host観測を区別する。
- [ ] Step 4 — 既存Native Agentで十分な範囲はそのまま採用。Transformは固定構成・安全な適用境界が実証できた場合に限り候補。Invocation-localの公開接続点・明示指定条件・権限・Scope・revocationが成立しない場合は `BLOCKED_NATIVE_CONTRACT` または `NOT_AUTHORIZED` としてT6を実施しない。単なる設定申告を明示user要求へ読み替えない。
- [ ] Step 5 — 実装すべき最小接続点が見つかった場合のみ、正確な公開APIの署名、影響Scope、許可が必要な操作、テスト結果を一度のOwner Checkpointで提示。成立しない場合は該当Native経路をHOLD、既存Advisoryを維持してPR 2を終了可能。追加レビューや新規Issueを自動発生させない。

### Task 6: Native Adapter接続（T5で成立し別承認された場合のみ）

**Files:** 条件成立後 Create `src/runtime/s4-model-native.ts`; Modify `src/runtime/s4-plugin.ts` またはT5で証明した公開登録点; Test `tests/unit/s4-model-native.test.ts` および `tests/unit/s4-model-native-contract.test.ts`（T5のMock回帰）; README.md。固定Host観測は別途承認済みの既存手順。

**Interfaces:** 以下はJustice内部の予定境界。公開Native APIを偽造せず、T5の実署名と照合して最小変更を確定する。

```ts
type NativeApplyResult = Readonly<{state:'APPLIED'; model:S4NativeModel; evidence:'NATIVE_ACCEPTED'}> |
 Readonly<{state:'NOT_APPLIED'; reason:'BLOCKED_NATIVE_CONTRACT'|'NOT_AUTHORIZED'|'SUPERSEDED'|'UNAVAILABLE'}>;
interface NativeApplyPort { apply(input: VerifiedInvocation): Promise<NativeApplyResult> }
// VerifiedInvocationはT5で証明された公開invocation identity、親/子、location、
// generation、policy revision、具体candidate、適用に必要な真正Authorityを結合する。
// これらの入手方法が未成立なら、このinterfaceの実装自体を行わない。
```

- [ ] Step 1 — RED。同一Agent A/Bのモデル・Variantが各Invocationで異なっても他Sessionへの影響なし。明示pinは有効候補と承認が一致する場合のみ。Permission denyを緩和しない。OFF/失効/Policy revision変化/Location変更/後着generationでNOT_APPLIED、継続中モデルを黙って変更しない、失敗時にNative再実行なし。`APPLIED`はNative受付を示すのみ、Provider Request未観測ならobserved=NOT_VERIFIED。Mock契約のREDをT5 fixtureに追加し、固定HostでのAC06観測は別承認の証拠として扱う。
- [ ] Step 2 — `bun run test tests/unit/s4-model-native.test.ts tests/unit/s4-model-native-contract.test.ts` RED（対象ファイルの収集確認）。
- [ ] Step 3 — T5で確認した最小公開接続点を一つだけ採用。NativeのPermission・Session・Background・取消・実行を再実装しない。`s4-authority-boundary.ts` の未接続portをmock成功だけで有効化しない。既存Agent設定変換の承認済み固定構成以外のグローバル変更なし。新Tool・内部サービス・model hook無断注入なし。Default OFF、明示opt-in、直前のauthority/policy/location/generation照合、失効/競合時の停止。証拠が成立しない側の経路は非適用。
- [ ] Step 4 — Step 2 PASS、固定Host AC06の公開証拠、PR 1と既存S4/Daily回帰、全体4コマンド・dist/integration・diff check。Native適用とProvider実モデルを別に報告。
- [ ] Step 5 — `feat: apply resolved S4 models through verified native contract` commit。公開能力・非適用条件をREADMEに記載。Owner Checkpointで終了。

**PR 2停止条件:** 具体公開APIや真正な認可が不足、Session隔離不成立、Permission/継続/取消の保証不足の場合は該当操作を非適用にする。T5は未検証を成功にするためのTaskではない。T6の実行可能な実署名は現時点で確定できないため条件付き計画であり、この制約を隠さない。Native-onlyの通常動作は継続。OmO相当の実モデル適用を完成と宣言できるのはAC06が成立した場合のみ。

---

## PR 3 — TUI Model Manager（Phase 5）

### Task 7: 専用RPC・read/preview・Location境界

**Files:** Create `src/runtime/s4-model-config/manager-rpc.ts`; Modify `src/opencode-v2-plugin.ts`（実際のregister経路をT4との整合で選択）; Test `tests/unit/s4-model-config-manager-rpc.test.ts`.

**Interfaces（予定）:**

```ts
type ConfigScope = 'global' | 'project';
type ModelConfigDraft = Readonly<{scope: ConfigScope; edits: readonly ConfigEdit[]}>;
// ConfigEditは固定discriminated union: alias/agent/category/profileの定義全体put/remove、
// activeProfileの設定、Globalのみ明示Policy編集。任意Path/任意ファイル内容/commandは不可。
type ManagerRequest = Readonly<{sessionID:string; directory:string}> & (
  {op:'read'} | {op:'preview'; draft:ModelConfigDraft; baseRevision:string} |
  {op:'save'; token:string});
// homeは安全なLocation契約が確認された場合だけ、別明示schemaで対応。
type ManagerResponse = Readonly<{outcome:'OK'|'REJECTED'|'UNAVAILABLE'|'UNKNOWN'; data?: ManagerProjection; reason?: ManagerReason}>;
function parseManagerRequest(value: unknown): ManagerRequest | null;
function createModelConfigManager(deps: ManagerDeps): {
  handle(input: unknown): Promise<ManagerResponse>; dispose():void;
};
```

`ManagerProjection`はread/preview/saveに応じた厳密なdiscriminated union、boundedな設定値・出所・有効/active revision・Profile・candidate診断・Native Catalog・保存能力とPreview差分。既存S4/Daily RPCは一切変更しない。`ManagerDeps`はT4 serviceと同じ検証済みlocation、getSession、read/preview port、注入clock/token source、T8で追加するsave port。T7のsaveは常にUNAVAILABLEで副作用なし。

- [ ] Step 1 — RED。正しいread/preview（S4 OFFのまま）、schema余分key/任意Path/未知op、Session/project/directory mismatch、workspace未対応、dispose、古いrequest順、過大draft、Catalog不整合、secret redaction、Global/Project revisionとactive snapshotの区別。Previewの無効参照・Policy拡張拒否、Global Policy編集は別確認を要求する能力表示。未成立saveは副作用なし。

```ts
expect(parseManagerRequest({...validRead, path:'/arbitrary'})).toBeNull();
expect(await manager.handle(validPreview)).toMatchObject({outcome:'OK'});
expect(await manager.handle(validSave)).toMatchObject({outcome:'UNAVAILABLE'});
expect(writeSpy).not.toHaveBeenCalled();
```

fixtureのvalidRead/Preview/Saveは同じ検証済みSession・directory、最新baseRevisionを持つ。Previewは有効なAlias変更のみ。旧設定しかない時は旧設定を無断変換せず移行案内。新規作成Previewには両欠落と旧形式未指定を証明。
- [ ] Step 2 — `bun run test tests/unit/s4-model-config-manager-rpc.test.ts` RED。
- [ ] Step 3 — 専用RPC `justice-model-config`（method `execute`）を既存Native RPC方式で登録。Server側でT1〜T4を再利用し、read/previewで現在と提案の有効構成を検証・比較。tokenは対象scope、Session/project/directory、二層revision、canonical draft digest、request order、expiry（提案60秒）に束縛し、一度だけ使用。Serverにbounded数保持し、superseded/dispose/期限で破棄。T7は保存capability=false。Clientの「検証済み」主張、任意pathは受け取らない。既存S4 ONの状態を変更しない。Global変更は他Projectへの影響可能性を表示、全Project監査済みとは言わない。
- [ ] Step 4 — Step 2 PASS、T1〜T4回帰・既存RPC回帰PASS、typecheck PASS。
- [ ] Step 5 — `feat: expose read-only S4 model manager RPC and preview` commit。

### Task 8: JSONC保存・競合・原本保全（条件付き書込み）

**Files:** Create `src/runtime/s4-model-config/store.ts`; Modify `manager-rpc.ts`; Test `tests/unit/s4-model-config-store.test.ts`, `tests/real-fs/s4-model-config-save.test.ts`.

**Interfaces:**

```ts
type SaveResult = Readonly<{state:'SAVED'; revision:string}> |
 Readonly<{state:'REJECTED'|'UNAVAILABLE'|'UNKNOWN'; reason:SaveReason}>;
interface ModelConfigStore {
  preview(draft:ModelConfigDraft, baseRevision:string):Promise<ConfigResult<SavePreview>>;
  save(preview:SavePreview):Promise<SaveResult>;
}
// SavePreviewはServer所有のscope・二層revision・対象元bytes・編集後bytes・
// canonical draft digest・検証結果。RPCにはraw bytesを返さない。
```

`SavePreview`をClientから直接受け付けない。安全なread/write/条件付き更新の能力判定をRuntimeに集約。既存native安全I/Oは適合性を確認し、適用できないplatform/pathは書込み不可。

- [ ] Step 1 — RED。JSONCのコメント、末尾カンマ、BOM一つの許容・有無の保全（設計§6.1）、対象外byte範囲の保全。既存mode保全、新規作成時の安全mode、symlink/特殊file/Hardlink、root identity変化、未存在parent、rename直前外部更新、二層の片方だけ変更、token期限/再利用/別Session/Location、Cancel、Server内同一対象の直列化、rename前失敗、rename成功後readback/fsync不明、timeoutの自動再送なし。Global Policy編集は明示確認対象、Model追加から自動許可なし。

```ts
// stale_revision_and_replay_never_write
expect((await store.save(stalePreview)).state).toBe('REJECTED');
expect(await readCurrentBytes()).toEqual(externalEditorBytes);
// unknown_commit_never_retries
expect((await store.save(uncertainCommitPreview)).state).toBe('UNKNOWN');
expect(renameSpy).toHaveBeenCalledTimes(1);
```

fixtureは専用temp dirまたは注入I/O。外部Editor競合テストはhash再確認とrenameの間も故意に変更。これを検出できない実装で「原子的CAS」を主張しない。適合した条件付き更新/排他契約が存在しない通常の非協調Editor環境はread-only/手動編集案内を期待値にする。成功テストは実際に成立した書込み能力でのみ実行し、fake portだけで実FS能力を証明しない。
- [ ] Step 2 — `bun run test tests/unit/s4-model-config-store.test.ts` と `bun run build && bun run vitest run --config vitest.integration.config.ts tests/real-fs/s4-model-config-save.test.ts` を別々に実行してRED。未収集/build失敗はREDではない。
- [ ] Step 3 — T1と同じ承認済みParserで `visit`→`parseTree` の前段検証、`findNodeAtLocation`・nodeのoffset/length・`modify`・`applyEdits`による範囲編集。対象定義全体の置換、UTF-16 offsetとbyte範囲/BOM/改行を照合し、対象外コメント・byteを保全。全体整形不可。Serverで再解析/compile/preview結果照合。元byte digest比較、同一対象の直列化、固定root/pathの再検証、安全なtemp mode、write/fsync/atomic rename/directory sync/readback。原本破壊・競合を排除できる公開/OS契約が成立した経路だけwrite能力を有効にする。hash+rename単独では外部EditorとのCASではない。非協調外部Editorとの競合を排除できない経路は常にread-onlyにする（hash比較とatomic renameだけではCAS不可）。tokenはcommit開始前にconsumeし、UNKNOWN時は再読込のみ。成功でもSession Snapshotを更新しない。認証済み人間専用書込みの保証が必要な環境で証拠なしならwrite不可。
- [ ] Step 4 — Step 2 PASS（安全な縮退のtestもPASSとして別に報告）。T7回帰、実FS fixtureでsymlink/Hardlink/競合/原本比較。書込み成立した場合だけSAVEDの成功証拠を収集。read-onlyの場合AC07の保存をNOT_IMPLEMENTED/BLOCKEDとして記録。
- [ ] Step 5 — `feat: add bounded model configuration persistence` commit（read-onlyのみの場合は実際の変更に即したmessage）。

### Task 9: `/justice-model` TUIとドキュメント・統合

**Files:** Create `src/runtime/s4-model-tui.ts`; Modify `src/opencode-v2-tui.ts`, `README.md`; Test `tests/unit/s4-model-config-tui.test.ts`, `tests/unit/s4-model-config-tui-rpc.test.ts`.

**Interfaces:**

```ts
// Narrow Native TUI context: keymap.layer, ui.router, ui.dialog, ui.toast,
// verified public selector/input component, client.rpc(MODEL_CONFIG_RPC_DEFINITION).
function createModelConfigTuiPlugin(): ModelConfigTuiPlugin;
// ModelConfigTuiPlugin.setup(context: ModelConfigTuiContext): () => void;
```

既存 `advisory-tui.ts` のTUI登録とRPC timeout/route検証パターンを再利用し、既存entryのdisposeと合成。公開selector/input APIはHost2.3.2の型と実装を確認してからnarrow interfaceへ反映し、未確認API名をコードに捏造しない。

- [ ] Step 1 — RED。`justice-model`がpalette/slashに一度登録され、既存Daily5/S4 3コマンド不変。Session routeでread→Aliases/Agents/Categories/Profiles→Native Model/Variant選択→Chain順序→保存先→Preview→明示Save。Cancel/closeでwrite RPCなし、S4 OFF維持。Global/Project/active revisionを区別、Profile切替は次回明示ON。未利用モデル/UNKNOWN/許可外を区別。read-only capabilityならSaveを提供しない。Native selector未対応なら閲覧+手動編集案内。home/location未証明時はSessionを作らない。timeout/古い応答/再送禁止/終了後の画面更新なし。

```ts
expect(registeredSlashNames.filter(n=>n==='justice-model')).toHaveLength(1);
expect(saveCallsAfterCancel).toHaveLength(0);
expect(promptCalls).toHaveLength(0);
expect(sessionCreateCalls).toHaveLength(0);
```

既存8コマンドの集合比較とRPC payloadのschema検査も追加。UI fixtureとTUI/Server RPC連携fixtureは公開API相当の注入mockで通常Suiteに配置。実Hostのレンダリング成功と同一視しない。
- [ ] Step 2 — `bun run test tests/unit/s4-model-config-tui.test.ts tests/unit/s4-model-config-tui-rpc.test.ts` RED。
- [ ] Step 3 — Native TUI command+dialog/selectorを利用、Serverを唯一の設定管理者としDraft以外を永続化しない。read/preview/saveを厳密にparse。Save前に差分・target・Policy編集内容・既存Session非適用を確認。45秒の既存RPC timeout方針に従いUNKNOWNなら再読込を案内し、自動再試行なし。Public APIで不足する編集機能はread-only/手動案内に縮退、prompt/synthetic/LLM/toolへの代替呼出しは禁止。READMEに実装された操作・保存制約・手動編集例・次回ON反映・Native実行非適用範囲を記載。
- [ ] Step 4 — Step 2 PASS、T1〜T9の対象回帰（PR 2未実装の場合は該当testを未実行扱い）、全体4コマンド、dist/integration、diff check。許可済み固定Hostで公開TUI表示を限定検証、未確認画面操作はNOT_VERIFIED。read-onlyを編集・保存完成と報告しない。
- [ ] Step 5 — `feat: add unified S4 model manager TUI` commit。Owner Checkpointで終了。

---

## 受入条件トレーサビリティ

| Spec AC | Task | 完了時の証拠 |
| --- | --- | --- |
| AC01 | T1,T2,T4 | Schema/merge/互換経路/Location/不正時縮退 |
| AC02 | T2,T3 | Alias/Chain/Variant/DFS/制限/重複 |
| AC03 | T3,T4 | 4解決形態、Policy/Binding/Catalog/IGNORE vs RESTRICT |
| AC04 | T3 | UNKNOWN/UNAVAILABLE/明示pin/Fallback/許可外の区別 |
| AC05 | T4,T7,T9 | Profile/revision、Session境界、OFF、後着/終了 |
| AC06 | T5,T6 | 公開Native接続・実行適用証拠。未成立なら非適用を記録 |
| AC07 | T7,T8,T9 | TUI、Preview、設定保存の原本保全。未成立な保存はBLOCKED |
| AC08 | 各PRの回帰 | 既存8コマンド、Default OFF、保証値、秘密値・追加LLMなし |

## PR完了時の共通手順（毎Taskの独立レビューではない）

1. 承認された範囲・base/final HEAD・差分・clean状態を記録。`git diff --check` と `.devcontainer` 内 `bun run test` / `bun run typecheck` / `bun run lint` / `bun run build` / 関連 `bun run test:dist` / `bun run test:integration` を新HEADに対して実行。承認範囲内のCIを確認。Suite契約に従い新規各ファイルの収集/実行件数・実行結果を出力で照合。T4/T8の実FSは専用integration、T5/T6/T7/T9のMockは通常Suite。固定Host観測は別承認の実観測と区別。実行不能・未収集なら具体原因と未実行範囲を記録。
2. 対応ACの達成/未成立/観測失敗を分離し、影響のある危険操作を停止。初回レビューをPR単位で実施する場合は、実害と証拠に基づく限定是正のみ。レビュー結果がREVISION_REQUIREDでも自動再レビューを起動しない。既存の無関係Findingを理由に全面停止しない。
3. Ownerに成果、残余リスク、未承認操作、次の選択肢を報告しSTOP。Merge/Release/Issue更新・次PR・追加Taskは別途明示承認。安全に利用できる増分が完成した段階で終了可能とする。

## 計画の完成と未承認事項

本計画は旧承認済み設計のAC01〜08を維持し、F-001〜005限定是正後のインターフェースと検証を上記Taskに対応付けた。PR 1はParser依存の採否・文書是正受入・実装GOのOwner判断後に着手可能。PR 2の公開Native接続点、PR 3の公開TUI入力機構・外部Editorとの競合を安全に防げる書込み能力は未証明のため、条件付きTaskとして明記した。T5の具体接続APIを先に決めつけず、T6が必要になった時だけ最小のOwner判断を求める。T7〜T9のread-only成果はPR 2に依存しない。

本計画で具体化した内部ファイル名・型・固定reason・token TTL 60秒・PR分割は設計者提案。実装時に既存命名/公開契約に合わせる範囲の調整は可能だが、安全境界や受入条件の変更は無断で行わない。新規JSONC依存、実Host起動・環境変更、GitHub書込み、ブランチ、実装、PR、Merge、Releaseは今回未承認。全テストコマンドは後続作業の指示であり、今回実行していない。

**Owner Checkpoint:** Parser新規依存の採否、是正後文書の受入、Commit/Push、PR 1の範囲と実行方法を明示判断するか、ここで終了する。推奨は既存インターフェースを順に接続するNative/inline実行とPR単位の限定確認（コストと再レビュー回避）。外部AIエージェント実行を選ぶ場合も本設計・計画をそのまま渡し、T1〜T4以外を自動開始しない。
