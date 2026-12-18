# linked Worktree での設定読取対応 設計

状態: **Human Owner 全体承認（2026-12-18、方式 A + Project 層 (i)、Q1 = `UNKNOWN`、§10 設計者判断 4 項目採択）。実装計画: `docs/superpowers/plans/2026-12-18-linked-worktree-config-read.md`。実装は別承認（NOT_AUTHORIZED）。**
基準: Justice `v6.10.0` / master `76cec634`、OpenCode 2.5.1、Git 2.53.0
関連: Issue #357（2026-12-18 Checkpoint「linked Worktree 対応」優先改善候補）、Delegation Map 設計（2026-12-14）、Daily 継続性診断設計（2026-12-14）

## 1. 目的

Superpowers の標準的な Git Worktree 利用（`using-git-worktrees` による `.worktrees/<name>` 等）でも、Justice の S4、Delegation Map、Model Manager（observe/preview）が `justice.jsonc` を読めるようにする。

現行の `verifyProjectRoot()`（`src/runtime/s4-model-config/service.ts`）は main worktree だけを許可する。linked Worktree で開いた Session では、Project 層だけでなく Global 層の読取も `ROOT_UNVERIFIED` で止まる。その結果、S4 は ON できず、Delegation Map は `CONFIG_UNAVAILABLE` で抑止される。

本設計は、Global 設定だけを読む回避策を採らない。linked Worktree の構造的整合性を検証したうえで、Global と Project の双方を既存の優先順位で読み取る正式対応とする。

## 2. 現状（調査結果）

### 2.1 Justice 側

- 設定読取 Port `createNodeConfigReadPort()` の利用箇所は 2 つ。`registerS4Plugin()`（S4 と Model Manager が共有）と `registerDelegationMap()`。Daily Advisory と Strict Assurance はこの Port を使わない。
- Port は `read("global" | "project")` のたびに `verifyProjectRoot()` を実行する。失敗すると両 scope とも `unavailable("ROOT_UNVERIFIED")` を返す。
- `loadConfig()` は、どちらかの layer が `unavailable` なら全体を失敗にする。Project が `absent`（検証済みディレクトリ配下での ENOENT）の場合に限り、Global のみで成立する。このため、**Project を検証できない限り Global へ Fallback しない性質は loader が構造的に保証している**。本設計はこの性質を変えない。
- `readUnder()` は経路上の symlink、非ディレクトリ、非通常ファイル、サイズ超過を `unavailable` にする。`readFile` は S1a の bounded no-follow reader（`readArtifact(root, relative, maxBytes)`）で、絶対パスのどの要素に symlink があっても拒否する。
- Model Manager の Save は `NO_SAFE_CONDITIONAL_UPDATE` で UNAVAILABLE。

### 2.2 OpenCode 2.5.1 の Location（隔離 private server の `GET /api/location` で実測）

| 開いた場所 | `project.directory` | `project.canonical` | `id` | `workspaceID` |
| --- | --- | --- | --- | --- |
| 通常 repo のトップ／サブディレクトリ | repo のトップ | repo のトップ | ルートコミット SHA | なし |
| linked Worktree（repo の隣／repo 内 `.worktrees/`／OpenCode 自身の worktree ディレクトリ／`worktree.useRelativePaths=true`）とそのサブディレクトリ | **Worktree のトップ** | **main repo のトップ** | 同じ SHA | なし |
| bare repo 由来の Worktree | Worktree のトップ | `<bare>.git` | 同じ SHA | なし |
| `.git` ファイルを偽造したディレクトリ | そのディレクトリ | **main repo**（受理される） | 同じ SHA | なし |
| Worktree への symlink 経由 | 実体の Worktree トップ | main repo | 同じ SHA | なし |
| Git 管理外のディレクトリ | そのディレクトリ | 同左 | 非 `global` のハッシュ | なし |

実在する justice の Worktree 3 種（`.worktrees/`、隣のディレクトリ、OpenCode の worktree ディレクトリ）でも同じ形だった。

ここから次のことが言える。

- linked Worktree は「`directory` と `canonical` が異なり、`<directory>/.git` がファイル」という形で現れる。現行検証はこの両方を理由に拒否する。
- **OpenCode は `.git` ファイルの戻り参照を検証しない。** Location の値だけを根拠にした受理は、偽造ケースを通す。
- `project.id` はルートコミットから導出されるため、別 clone 間でも一致する。境界の証明には使えない。
- 参考: OpenCode 本体の `.opencode/opencode.jsonc` は祖先ディレクトリを遡ってすべてマージする。そのため、`.worktrees/` 内では main repo の設定が効き、隣のディレクトリでは効かない。Justice はこの探索方式を採らない（§4.3）。

未確認: Plugin に渡る `context.location` が `/api/location` と同値であることは型からの推定である。実装時に隔離 Native TUI で確認する（§9.3）。

## 3. ゴール / 非ゴール / アンチゴール

### ゴール

- G1: §5 の検証を通る linked Worktree で、Global 層と Project 層（`<Worktree root>/.opencode/justice.jsonc`）を既存の優先順位（Global < Project）で読む。
- G2: 通常 repo の挙動と検証経路を変えない（同じ入力には同じ結果）。
- G3: 検証できない場合は Fail-Closed とする。両 layer を `ROOT_UNVERIFIED` とし、Global への暗黙の Fallback はしない。
- G4: S4 STATUS、S4 ON 応答、Daily STATUS の Delegation ブロック、Model Manager に、Project root の状態を非機密情報として表示する。値の意味は §6.1 で定める。`MAIN`、`LINKED_WORKTREE`、`UNVERIFIED` は「検証を実行した結果」を表す。`UNKNOWN` は「表示している出力に対応する検証結果が無い、または参照できない」ことを表す。検証失敗（`UNVERIFIED`）と未評価（`UNKNOWN`）を混同しない。

### 非ゴール（スコープ外）

- Daily Advisory の Epoch 継続・復元、Worktree 間の観測共有。
- Workspace 全般（`workspaceID` 付き Location）への対応。
- bare repo 由来の Worktree、prunable な Worktree（管理ディレクトリの欠落、戻り参照の不一致）。いずれも `UNVERIFIED` とする。
- 自動委譲、モデル強制、Permission 変更、Availability 設定の変更、Strict Assurance の変更。
- Model Manager Save の解禁。

### アンチゴール（動いても失敗とみなすもの）

- Project 層を検証できないのに Global だけで S4 や Map が成立する。
- main repo の Project 設定を linked Worktree が暗黙に継承する。祖先ディレクトリを探索する。
- OpenCode の `canonical`／`project.id` だけを根拠に Worktree を受理する（偽造 `.git` を通す）。
- 構造的整合性の確認を「真正性の保証」や「認可」として表示・文書化する。
- STATUS や診断に、絶対パス、Worktree 名、ブランチ名、`gitdir` の内容を出す。

## 4. 方式の比較（記録）

### 4.1 Worktree の検証方式

| 方式 | 概要 | 評価 |
| --- | --- | --- |
| **A（採択）** | Git 管理ファイル（`.git` ファイル、`gitdir`、`commondir`）をファイルシステム上で相互照合する | 既存の「公開 root だけでは安全とみなさない」契約と一貫する。subprocess は不要で、偽造 `.git` を戻り参照で拒否できる。Git の管理ファイル形式に依存するが、形式は安定している |
| B | `git rev-parse --git-common-dir --show-toplevel` を実行する | Map は Root リクエストごとに読むため、そのたびにプロセスを起動する。`GIT_DIR` 等の環境変数、`safe.directory`、ユーザーの Git config の影響を受ける。戻り参照を検証しない |
| C | OpenCode の `canonical` を信用し、`canonical/.git` の存在だけを確認する | 最も安価だが、実測した偽造ケースを通す。既存契約と矛盾する |

### 4.2 Project 層の参照元

| 方式 | 評価 |
| --- | --- |
| **(i)（採択）** Worktree root の `.opencode/justice.jsonc` | 2 層構成と優先順位を維持する。追跡ファイルならブランチ版を使い、配置に依存しない |
| (ii) Worktree 側に無ければ main repo を読む | 実質的な Fallback であり、方針に反する |
| (iii) OpenCode と同様に祖先を遡ってマージする | 固定パス境界を崩し、配置で結果が変わる |

### 4.3 (i) の帰結（Owner 確認済み）

main repo で**追跡されていない** `.opencode/justice.jsonc` は linked Worktree に存在しない。この場合、Project 層は「検証済み absent」となり、既存契約どおり Global のみで成立する。これは Fallback ではない（不在が確認されている）。ただし、利用者にとっては「main では効いていた Project 設定が Worktree では効かない」と見える。このため、文書と STATUS（`Project Root: LINKED_WORKTREE` と既存の `Definition Sources: project=0`）で判別できるようにする。

## 5. 検証アルゴリズム

### 5.1 入力と前提

入力は `context.location`（未知型）のみ。前段の条件は現行と同じで、`workspaceID` なし、`project.id` が非空かつ `global` でない、`project.directory`・`project.canonical`・`location.directory` が正規化済みの絶対パス。

```text
P = realpath(project.directory)
C = realpath(project.canonical)
S = realpath(location.directory)
```

`P` または `C` がファイルシステムのルートなら `UNVERIFIED`。

### 5.2 分岐

- `P === C` の場合: **既存の main worktree 経路をそのまま使う**。`S` が `P` 自身または配下であること、`lstat(P/.git)` が symlink でない実ディレクトリであることを確認し、`MAIN` とする。判定・順序・失敗条件は変更しない。
- `P !== C` の場合: §5.3 の linked 経路で判定する。

### 5.3 linked 経路（すべて満たせば `LINKED_WORKTREE`、root = `P`）

1. **Session 包含**: `S === P` または `S` が `P + sep` で始まる。
2. **main worktree の確認**: `lstat(C/.git)` が symlink でない実ディレクトリ。`G = C/.git` とする（`realpath(G) === G` も確認）。bare repo では `C` が `<bare>.git` 自体になり、この条件を満たさないため `UNVERIFIED` となる。
3. **Worktree 側 gitfile**: `lstat(P/.git)` が symlink でない通常ファイルで、サイズが上限 `GITFILE_MAX_BYTES` 以下。S1a reader で `readArtifact(P, ".git", GITFILE_MAX_BYTES)` を読む。内容が §5.4 の gitfile 文法に一致すること。得たパスを `P` 基準で解決し、`realpath` を取って `A` とする。
4. **管理ディレクトリの位置**: `lstat(A)` が実ディレクトリ。`dirname(A) === G + sep + "worktrees"`、かつ `basename(A)` が空でない単一要素であること。名前から Worktree を推定せず、ポインタだけをたどる。
5. **commondir**: `readArtifact(A, "commondir", ADMIN_MAX_BYTES)` が単一パス行。`A` 基準で解決した `realpath` が `G` と一致すること。
6. **戻り参照**: `readArtifact(A, "gitdir", ADMIN_MAX_BYTES)` が単一パス行。`A` 基準で解決したパス（`realpath` は取らない）が `P/.git` と文字列で一致すること。`realpath` を通すと、symlink の付け替えで一致を作れてしまうため取らない。Git は絶対パスまたは `useRelativePaths` の相対パスで書き込む。Git 2.53.0 では、symlink を経由したパスで `worktree add` しても、どちらの形式でも実パス基準で記録することを実測済みである。ここが不一致の Worktree（偽造 `.git`、移動・prunable な Worktree）は `UNVERIFIED` とする。
7. **入れ子の排除**: `P` が `G` 自身でも `G` の配下でもない（`P` が `C` の配下であること自体は許可する。`.worktrees/` がこれに当たる）。

いずれかの I/O 例外、上限超過、文法不一致、比較不一致は `UNVERIFIED` とする。§5.3 は読取 1 回ごとに再評価する（現行と同じく、ON 間の変化を拾う）。

### 5.4 文法

- gitfile (`.git`): UTF-8 で `gitdir: <path>`。末尾の `\n` は 1 つだけ許可し、`\r`、NUL、追加行は拒否する。`<path>` は空でない。
- 管理ファイル (`commondir`, `gitdir`): 1 行のパス。末尾の `\n` は 1 つだけ許可し、`\r`、NUL、追加行は拒否する。
- パスに `..` が含まれることは許可する（Git の相対形式が使う）。解決後の絶対パスだけを比較する。
- 上限値（`GITFILE_MAX_BYTES`、`ADMIN_MAX_BYTES`）は実装者が決める。目安は 4 KiB。

### 5.5 保証の範囲（明記事項）

§5.3 が確認するのは、**Git の管理ファイル同士が互いを指し合っているという構造的整合性**だけである。真正性の完全な保証ではない。

- 同じユーザー権限でファイルを書ける主体は、整合した管理ファイル一式を作れる。
- 検証と読取の間の TOCTOU は残る（S1a reader と同水準）。
- 本検証は認可でも、Agent の実作業ディレクトリの証明でもない。

目的は、OpenCode の公開値だけに依存せず、誤った root（偽造された `.git`、切り離された Worktree、無関係なディレクトリ）から Project 設定を読まないことにある。S4 と Map は Advisory Only であり、この保証水準で足りると判断した。文書と STATUS の注記でもこの位置づけを維持する。

## 6. 型と Port の変更

### 6.1 表示値の語彙と帰属

`ProjectRootStatus = "MAIN" | "LINKED_WORKTREE" | "UNVERIFIED" | "UNKNOWN"`

| 値 | 意味 |
| --- | --- |
| `MAIN` | 対応する読取で §5.2 の main 経路の検証が成立した |
| `LINKED_WORKTREE` | 対応する読取で §5.3 の linked 経路の検証が成立した |
| `UNVERIFIED` | 対応する読取で検証を実行し、成立しなかった（`ROOT_UNVERIFIED`） |
| `UNKNOWN` | 対応する検証結果が無い、または参照できない（読取の例外、記録なし、集計不能、検証結果を伴わない Port、旧 Snapshot、不正値） |

**帰属の原則**: 表示する値は、その出力が根拠にしている読取 1 回分（Global 読取と Project 読取の組）の検証結果だけである。**STATUS 表示のためだけの追加検証はしない**。「直近の検証」を Port から後で取り出す方式は採らない。S4 の Port は有効化、STATUS、Model Manager で共有され、並行する読取の結果が混ざるためである。

1 回の読取の組の値は、次の規則で決める。

- 片方でも `UNVERIFIED` なら `UNVERIFIED`。
- 両方に同じ種別が付いていれば、その種別。
- それ以外（種別が無い、または両者で異なる）は `UNKNOWN`。

### 6.2 型と Port

- `RootVerification` を拡張する: `{ ok: true; root: string; kind: "MAIN" | "LINKED_WORKTREE" } | { ok: false }`。`root` はプロセス内だけで使い、表示や永続化はしない。
- `ConfigReadPort.read()` の契約は変えない。返す `ReadResult` の各 variant に、省略可能な `root?: "MAIN" | "LINKED_WORKTREE" | "UNVERIFIED"` を付ける。Node Port は、自分が実行した検証の結果を毎回付ける。Mock や snapshot Port は付けなくてよい（その場合は `UNKNOWN` になる）。
- loader に、検証結果を同じ読取から返す関数を追加する。`loadConfigWithRoot()` と `readConfigRevisionWithRoot()` で、既存の `loadConfig()` と `readConfigRevision()` はこれらの薄い wrapper として互換を保つ。
- `ConfigReason` に新しい値は追加しない。検証失敗は従来どおり `ROOT_UNVERIFIED`。失敗の内訳（gitfile 不正、戻り参照不一致など）は STATUS に出さない。テストでは内部 seam で区別してよい。
- `verifyProjectRoot` と Port は `src/runtime/` に留める（Node fs を使うため）。gitfile の文法判定など純粋な部分は `src/core/` に置いてよいが、`@opencode-ai/*` は import しない。

## 7. 利用箇所への影響

| 利用箇所 | 変更 | 振る舞い |
| --- | --- | --- |
| S4（`/justice-s4-on` 等） | 変更なし（Port 経由） | linked Worktree で ON・推薦が成立し得る。セッション、プロジェクト、ディレクトリの一致条件は現行どおり |
| S4 STATUS（`renderConfigMeta`、新形式 Snapshot の ON 時のみ） | 2 行追加 | 有効化時と現在を分けて表示する。`Snapshot Project Root: <値>`（2 桁インデント） は、その Snapshot を作った有効化読取の検証結果で、Snapshot と一緒に保存し、STATUS では再評価しない。`Current Project Root: <値>`（2 桁インデント） は、同じ STATUS 応答の `Current File Revision` を求めた読取の検証結果で、`Current File Revision` の直後に出す。その読取が行われなかった、または例外のときは `UNKNOWN`。両者が異なっても Snapshot は変えない（既存の `Revision State` と同じ扱い）。OFF、UNAVAILABLE、legacy Snapshot の STATUS 出力は変えない |
| S4 ON 応答（失敗時） | 付記 | 有効化読取に由来する失敗の応答に `projectRoot=<値>` を付ける（直前に空白 1 つ）（例: `UNAVAILABLE reason=CONTEXT_UNAVAILABLE state=OFF projectRoot=UNVERIFIED`）。値はその有効化読取の検証結果。OFF になった Session の STATUS には根拠となる読取が無いため、Project Root を表示しない。ON 成功時の応答は既存どおり STATUS 本文を含み、`Snapshot Project Root` がそこに出る |
| Delegation Map | 変更なし（Port 経由） | linked Worktree で `CONFIG_UNAVAILABLE` 抑止が解消し得る。Advisory Only、強制委譲なしは不変 |
| Daily STATUS の Delegation ブロック（`formatDelegationDiagnostics`） | 1 行追加 | `delegation.projectRoot: <値>`。当該 Session で設定読込みまで到達した直近の Map 処理の検証結果を、Session 別集計と同じ記録に保持する。記録が無い、集計が `NOT_VERIFIABLE`、記録を参照できない、値が不正のいずれかなら `UNKNOWN`。STATUS 表示時に検証はしない。Daily の Epoch、Report schema（v3）、観測は変更しない |
| Model Manager（observe/preview） | 表示 1 行追加 | Status 画面の `Global file / Project file` 行の直後に `Project Root: <値>`（2 桁インデント）を出す。値は、その画面の根拠となった observe 読取の検証結果。`ROOT_UNVERIFIED` のメッセージは現行のまま。**Save は UNAVAILABLE を維持** |
| Daily Advisory / Strict Assurance | なし | Port を使わない |

文書の更新（英語を先に、既存の日本語訳を後に）:

- `SPEC.md` の S4 節: linked Worktree の検証条件、Project 層 = Worktree root、bare/prunable は対象外、構造的整合性であって真正性ではないこと。
- `docs/usage.md` と `docs/usage.ja.md`: 「linked worktree は対象外」の記述を改め、§4.3 の帰結と STATUS での確認方法を追記する。
- `docs/configuration.md`: Project パスの行（`<verified-project-root>`）に、linked Worktree の root の定義を追記する。S4 example の marker は保全する。

## 8. 安全性と不変条件

- **Pure core**: `src/core/**` は `@opencode-ai/*` を import しない。
- **Fail-open（Plugin）／Fail-closed（設定）**: 検証中の例外はすべて `UNVERIFIED` として捕捉し、Session を壊さない。設定としては「読めない」に倒す。
- **出力の許可リスト**: 表示は §6.1 の 4 値の列挙だけ。パス、名前、ブランチ、ファイル内容は出さない。
- **読取のみ**: Git の管理ファイルを含め、書込み・ロック・Git の実行はしない。
- **既存経路の不変**: `P === C` の判定は、現行のコード経路の判定結果と一致する（回帰テストで固定する）。

## 9. 検証計画

### 9.1 Unit（Mock `ConfigFsOps`、実ディスク不使用）

- 正常系: 絶対パス形式／相対パス形式（`useRelativePaths`）、repo の隣／repo 内 `.worktrees/`、Session がサブディレクトリ。
- 異常系（すべて `UNVERIFIED`、Global も読まないこと）: 偽造 gitfile（戻り参照不一致）、gitfile が symlink／ディレクトリ／上限超過／文法不正（`\r`、NUL、複数行、接頭辞違い）、`A` が `G/worktrees` の外、`commondir` 不一致、管理ディレクトリ欠落（prunable）、`C/.git` 欠落／symlink／ファイル（bare 相当を含む）、Session が `P` の外、`P` が `G` 配下、`workspaceID` あり、I/O 例外。
- 通常 repo: 現行テストを無変更で通す。加えて、種別が `MAIN` であることを確認する。
- Fallback 禁止: linked で Project が `unavailable` のとき `loadConfig` が失敗し、Global だけでは成立しないこと。Project が `absent` のときは Global のみで成立すること。
- 表示: S4 STATUS（Snapshot と Current の分離、両者が異なるケース）、S4 ON 失敗応答、Daily の Delegation ブロック、Model Manager。4 値の帰属が §6.1 どおりであること。特に、未評価や記録なしが `UNVERIFIED` にならず、検証失敗が `UNKNOWN` にならないこと。STATUS 表示で追加の読取や検証が起きないこと。パスが出力に含まれないこと（禁止パターンの検査）。

### 9.2 real-fs（指定例外スイート: `tests/real-fs/`）

- **実際の `git worktree add` で生成した Worktree** を使う: 通常の絶対パス形式、`-c worktree.useRelativePaths=true`、repo 内 `.worktrees/<name>`、repo の隣、detached HEAD。Project 設定の present／absent それぞれで S4 の activation と Map の設定読取が成立すること。
- `git worktree move` 後の旧パス、手動削除による prunable、`.git` ファイルの手書き偽造、bare repo 由来の Worktree が `UNVERIFIED` になること。
- 手作りの異常系 fixture（管理ファイルの改変）も併用する。
- real-fs スイートは `bun run test:integration`（`vitest.integration.config.ts`）で実行し、既定の `bun run test` には含まれない。devcontainer には `git` がある。実 Git を使うテストは、`git` が見つからない場合に skip せず失敗させる（黙って skip しない）。

### 9.3 隔離 Native TUI（実装時の検証項目）

- 固定 OpenCode 2.5.1 を、隔離した HOME/XDG、`--standalone`、外部ネットワーク遮断で起動する。
- 確認項目:
  - linked Worktree で開いた Session の Plugin `context.location` が §2.2 と同形であること（値は記録せず、形と比較結果だけを記録する）。
  - `/justice-s4-on` と `/justice-s4-status` で `Project Root: LINKED_WORKTREE` と推薦が成立すること。
  - 偽造 gitfile のディレクトリで `UNVERIFIED` かつ ON が失敗すること。
  - 通常 repo で `MAIN` になること。
- Map の注入確認は Mock Provider で行い、実 LLM・実 Provider は使わない。
- 実際の利用環境（dotfiles-ai 管理の Host）での確認は、Owner の別判断とする。
- 隔離 Native TUI を実行できない場合（Host binary が無い、隔離起動に失敗する等）は、該当項目を `BLOCKED` または `NOT_RUN` として理由とともに記録する。未実施の項目を PASS としない。Unit や real-fs の成功で代替しない。

### 9.4 完了条件

`bun run test` / `test:integration` / `typecheck` / `lint` / `build` を devcontainer 内で新たに実行し、すべて通過すること。加えて §9.3 の各項目の結果（PASS / FAIL / BLOCKED / NOT_RUN）を記録すること。

## 10. 確定事項と実装者に委ねる事項

### Owner 確定事項

- 方式 A（Git 管理ファイルの相互照合）と、Project 層 (i)（Worktree root）。
- 通常 repo の既存検証経路を維持する。
- bare repo 由来、prunable な Worktree は対象外（`UNVERIFIED`）。
- Fail-Closed。Global への暗黙の Fallback、main repo 設定の継承、祖先の探索はいずれも禁止。
- Worktree 側で Project 設定の不在を確認した場合は、Global のみ（既存契約）。
- Model Manager の Save 制限を維持する。
- STATUS に `MAIN` / `LINKED_WORKTREE` / `UNVERIFIED` を非機密情報として表示する。
- 構造的整合性の確認であり、真正性の保証ではないことを明記する。
- 実際の `git worktree add` による Worktree をテストに含める。隔離 Native TUI で `context.location` を確認する。
- 戻り参照は `realpath` を取らずに文字列比較する（§5.3-6）。
- 管理ディレクトリの位置を `G/worktrees/` 直下に限定する（§5.3-4）。
- 失敗の内訳は STATUS に出さない（§6）。
- 検証は読取ごとに再評価し、キャッシュしない（現行踏襲）。
- Q1: Daily STATUS では、Map 処理の検証記録が無い、または参照できない場合に `UNKNOWN` を表示する。STATUS 表示のためだけの追加検証はしない。
- MD013（行長）の残存違反を許容する。

### 計画時の設計具体化（2026-12-18、Owner 指示「表示値がどの検証結果に対応するかを明確に」への対応）

- 表示値の帰属を §6.1 として明文化した（読取結果に付けて運び、後から取り出す観測面は設けない）。
- S4 STATUS を `Snapshot Project Root` と `Current Project Root` に分離した（§7）。
- 初版 §7 の「ON 失敗時も STATUS に `UNVERIFIED` を示す」は、ON 失敗後の Session が OFF になり、STATUS に根拠となる読取が無いため、追加検証なしでは成立しなかった。そこで、失敗した ON の応答に `projectRoot=` を付ける形に改めた（§7）。

### 実装者に委ねる事項

- 上限値（§5.4）、純粋な文法判定を core に置くかどうか。
- STATUS 行の配置の細部（§7 の行名、値の語彙、非機密性の制約の範囲内で）。

## 11. Owner 判断 Checkpoint

設計は全体承認済み（Q1 は `UNKNOWN` で解決）。次工程は実装計画 `docs/superpowers/plans/2026-12-18-linked-worktree-config-read.md` に対する HUMAN_OWNER_IMPLEMENTATION_DECISION である。実装、テスト実行、Commit、Push、Issue 更新、独立レビュー、後続 Task の開始は、いずれも別承認とする。
