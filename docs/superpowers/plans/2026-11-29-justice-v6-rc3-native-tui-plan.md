# RC3 Native TUI 実装計画

> **For agentic workers:** この計画をタスク単位で実行し、各タスクのテストを通してから次へ進む。

**Goal:** Daily Advisory の5コマンドを Native RPC 経由で TUI の Toast/Dialog に表示し、RPC/TUI 境界、Git 理由コード、パッケージ公開内容を検証する。

**Architecture:** Server Plugin が Daily Advisory の状態と処理の唯一の所有者となり、`justice-daily-advisory` RPC の `execute` を公開する。TUI Plugin はコマンド登録、RPC 呼び出し、Toast/Dialog 表示だけを担い、状態や診断ロジックを持たない。RPC 契約は Server/TUI バンドルに含め、公開サブパスにはしない。

**Tech Stack:** TypeScript、Bun、Vitest、OpenCode Plugin API v2、Native RPC。

**Spec:** [`docs/superpowers/specs/2026-11-29-justice-v6-rc3-native-tui-design.md`](../specs/2026-11-29-justice-v6-rc3-native-tui-design.md)

## Global Constraints

- Strict Assurance、V1、`justice_review`、Daily Advisory の既存状態・診断契約を再設計しない。
- TUI は `client.rpc` 以外の client API を使わず、Synthetic/prompt fallback を行わない。
- RPC は固定コマンドと `{ command, sessionID, directory }` のみを受け付け、追加プロパティを拒否する。
- `src/runtime/advisory-rpc.ts` は内部モジュールのままにし、`./rpc` export を追加しない。公開 TUI export は `./tui` のみ。
- ファイル範囲は各タスクの `Create:` / `Modify:` / `Test:` に記した正確なリポジトリ相対パスに限定する。

## Review Focus

- 不正な RPC 入力、directory/session 不一致、RPC 例外が拒否または固定文言の UNAVAILABLE となり、生のエラーやパスを返さないこと。
- Git snapshot 不可・不安定・supersede が誤って確定結果として扱われず、固定 reason または UNKNOWN を保つこと。
- 同一 session の TUI コマンド重複実行が抑止され、timeout・非 OK 応答・表示失敗が安全に処理されること。
- TUI が Synthetic/prompt を呼ばず、Server/TUI cleanup が登録を解除すること。
- パッケージに `./tui` が含まれ、内部 RPC モジュールが独立 export されないこと。

---

### Task 1: Git 理由コードと実ファイル検証

**Files:**
- Modify: `src/runtime/daily-advisory-report.ts`
- Modify: `src/runtime/daily-advisory-session.ts`
- Test: `tests/runtime/daily-advisory-report.test.ts`
- Test: `tests/runtime/daily-advisory-session.test.ts`
- Test: `tests/real-fs/daily-advisory-git-reasons.test.ts`

**Interfaces:**
- Consumes: `AdvisoryGitPort.snapshot(signal)` と既存 `AdvisorySessions`。
- Produces: `GitSnapshot` の UNAVAILABLE reason と、同じ reason を status/on/report に表示する契約。

- [ ] **Step 1: reason 分類の失敗ケースをテストする** — timeout、unstable、分類不能では誤った reason を付けず、分類不能は `GIT_UNAVAILABLE` とする。
- [ ] **Step 2: 実ファイルテストを追加・確認する** — 一時 Git リポジトリで正常、管理外、初回 commit なし、ステージ済み、変更ありを検証する。
- [ ] **Step 3: タスクのテストを実行する**

Run: `bun run vitest run tests/runtime/daily-advisory-report.test.ts tests/runtime/daily-advisory-session.test.ts tests/real-fs/daily-advisory-git-reasons.test.ts`

Expected: 全テストが PASS。分類不能は `GIT_UNAVAILABLE`、該当する既知原因だけが固定 reason となり、stderr や絶対パスは表示されない。

### Task 2: RPC 契約と Server ハンドラ

**Files:**
- Modify: `src/runtime/advisory-rpc.ts`
- Modify: `src/runtime/daily-advisory-commands.ts`
- Modify: `src/opencode-v2-plugin.ts`
- Test: `tests/runtime/advisory-rpc.test.ts`
- Test: `tests/runtime/daily-advisory-commands.test.ts`
- Test: `tests/integration/opencode-v2-advisory-wiring.test.ts`
- Test: `tests/integration/opencode-v2-daily-advisory.test.ts`

**Interfaces:**
- Consumes: `AdvisoryRpcRequest = { command: AdvisoryCommandName; sessionID: string; directory: string }` と `AdvisoryRpcResponse = { outcome: "OK" | "REJECTED" | "UNAVAILABLE"; text: string }`。
- Produces: `AdvisoryServiceContext` と `registerAdvisoryService(context, deps)`。`src/opencode-v2-plugin.ts` の `registerDailyAdvisory` が `directory` と `sessionExists` を渡して接続する。`ADVISORY_RPC_ID = "justice-daily-advisory"`、method は `"execute"`。
- 入力境界: session ID は1〜128文字かつ `/^[A-Za-z0-9_-]+$/u` に一致、directory は1〜4096文字かつ NUL (`\0`) を含まない。正確なキー3個以外は拒否する。

- [ ] **Step 1: RED — RPC 入力テストを作る** — 有効入力を受理し、未知コマンド、余分なキー、空/上限超過 session ID、許可外 session ID 文字、空/上限超過 directory、NUL directory を拒否することを検証する。
- [ ] **Step 2: RED — Server handler テストを作る** — directory 不一致、存在しない session、登録失敗、handler 例外を検証し、拒否または固定文言の UNAVAILABLE となることを確認する。入力値・生エラー・絶対パスを応答に含めない。
- [ ] **Step 3: GREEN — RPC parser と `registerAdvisoryService` を実装する** — `AdvisoryServiceContext`、session 存在確認、登録/解除、既存状態・hook 維持を含める。
- [ ] **Step 4: テストを実行する**

Run: `bun run vitest run tests/runtime/advisory-rpc.test.ts tests/runtime/daily-advisory-commands.test.ts tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`

Expected: 全テストが PASS。拒否は `REJECTED`、例外は固定文言の `UNAVAILABLE` となり、Synthetic/prompt 出力は発生しない。

### Task 3: Native TUI Plugin

**Files:**
- Modify: `src/runtime/advisory-tui.ts`
- Modify: `src/opencode-v2-tui.ts`
- Test: `tests/runtime/advisory-tui.test.ts`
- Test: `tests/integration/opencode-v2-advisory-wiring.test.ts`
- Test: `tests/integration/opencode-v2-daily-advisory.test.ts`

**Interfaces:**
- Consumes: `AdvisoryTuiContext` と `AdvisoryRpcRequest`/`AdvisoryRpcResponse`。
- Produces: `createAdvisoryTuiPlugin()` と `ADVISORY_TUI_PLUGIN_ID = "justice-daily-advisory-tui"`。
- 境界: `RPC_TIMEOUT_MS = 45_000`、`TOAST_MS = 10_000`。session ごとの `inFlight` lock を設け、実行中の同 session コマンドは warning Toast で拒否する。
- 世代 supersede は Server 側の per-session ON/OFF 世代管理で行う。古い `/justice-on` の結果は `ADVISORY_SUPERSEDED_TEXT` とし、状態を古い要求で上書きしない。

- [ ] **Step 1: RED — TUI 表示と失敗テストを作る** — 5コマンド登録、`mode: "global"`、ON/OFF の OK は info Toast、非 OK と RPC timeout/失敗は Dialog、session/location 欠落は固定表示、raw error 非表示を検証する。
- [ ] **Step 2: RED — concurrency/cleanup テストを作る** — 同一 session の in-flight 抑止、別 session は独立実行、dispose 後の表示抑止、および `session.prompt`/`synthetic` を呼ばないことを検証する。
- [ ] **Step 3: GREEN — `AdvisoryTuiContext` と TUI entry を実装する** — 診断・状態を持たず、Native RPC と Toast/Dialog に限定する。
- [ ] **Step 4: テストを実行する**

Run: `bun run vitest run tests/runtime/advisory-tui.test.ts tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`

Expected: 全テストが PASS。各表示先・timeout・in-flight 制御が契約どおりで、Synthetic/prompt 呼び出しは0件。

### Task 4: パッケージ公開内容

**Files:**
- Modify: `package.json`
- Modify: `scripts/verify-package-contents.mjs`
- Test: `tests/release/verify-package-contents.test.mjs`
- Build entry: `src/opencode-v2-tui.ts`

**Interfaces:**
- Produces: 公開 `./tui` → `dist/opencode-v2-tui.js` / `dist/opencode-v2-tui.d.ts`。`src/runtime/advisory-rpc.ts` は Server/TUI バンドル内に含め、`./rpc` は公開しない。

- [ ] **Step 1: パッケージ内容のテストを実行する**

Run: `bun run vitest run tests/release/verify-package-contents.test.mjs`

Expected: `./tui` と必要な dist ファイルが検証され、`./rpc` は export に含まれない。

- [ ] **Step 2: 型検査と build を実行する**

Run: `bun run typecheck`

Expected: exit code 0。

Run: `bun run build`

Expected: exit code 0。Server/TUI の dist entry が生成される。

### Task 5: README と実 Host smoke test

**Files:**
- Modify: `README.md`
- Manual verification: OpenCode 2.3.2 の隔離環境と Mock Provider

- [ ] **Step 1: README に TUI 対応範囲と制約を記載する** — TUI がない環境ではコマンドを提供しないこと、Synthetic fallback がないこと、Toast の全文表示を保証しないことと `/justice-status` による reason 確認を明記する。
- [ ] **Step 2: 隔離環境で実 Host smoke test を実行する** — `./server`/`./tui` load、5コマンド、Toast/Dialog、ON/OFF、cleanup を確認し、Mock Provider への要求増加と Synthetic/session message 追加がないことを確認する。
- [ ] **Step 3: smoke test 結果を記録する**

Expected: コマンドが直接 TUI に表示され、LLM要求・Synthetic出力・session message の追加は0件。

### 最終検証

- [ ] `bun run test` — 全テスト成功（意図した skip を除き失敗0）。
- [ ] `bun run typecheck` — exit code 0。
- [ ] `bun run lint` — exit code 0。
- [ ] `bun run build` — exit code 0。
