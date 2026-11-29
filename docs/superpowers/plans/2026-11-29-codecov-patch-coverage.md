# Codecov Patch Coverage Regression-Test Plan

> **For agentic workers:** 既存実装への回帰・coverage テストを追加する。production code、依存関係、coverage threshold は変更しない。

**Goal:** PR #420 の Codecov patch coverage gap を、既存 RPC/TUI 実装に対する焦点を絞ったテストで検証する。

**Architecture:** 既存の Vitest runtime/integration suite にテストのみを追加する。PR #420 の Codecov summary は patch coverage `99.04762%`、`src/runtime/daily-advisory-commands.ts` に partial 1件（missing 0件）と報告している。summary は branch の行番号を示さないため、作業開始時に Codecov の PR line-level report で対象 branch を特定し、その箇所だけをテストする。8箇所の gap があるとは仮定しない。

**Tech Stack:** TypeScript、Bun、Vitest、`@vitest/coverage-v8`。

**Spec:** 実装契約は `src/runtime/advisory-rpc.ts`、`src/runtime/advisory-tui.ts`、`src/runtime/daily-advisory-commands.ts` および `src/opencode-v2-plugin.ts` を参照する。関連設計は `docs/superpowers/specs/2026-11-29-justice-v6-rc3-native-tui-design.md`。

## Global Constraints

- production code、依存関係、coverage threshold を変更しない。
- 既存実装の回帰・coverage テストを追加する。production が契約を満たす場合、テストは追加直後から PASS する。RED を装うために既存コードを一時変更しない。
- raw RPC error、stderr、絶対パス、secret を UI や応答に含めない。
- Codecov の行/branch-level report に記録された対象だけを扱う。既存全体の coverage gap を理由に無関係なテストを追加しない。

## Codecov evidence（PR #420）

| 対象ファイル | PR patch report の記載 | この計画での扱い |
| --- | --- | --- |
| `src/runtime/advisory-rpc.ts` | PR summary の missing/partial file 一覧に記載なし | Codecov line-level report に gap が示されない限り追加しない |
| `src/runtime/advisory-tui.ts` | PR summary の missing/partial file 一覧に記載なし | Codecov line-level report に gap が示されない限り追加しない |
| `src/opencode-v2-tui.ts` | PR summary の missing/partial file 一覧に記載なし | Codecov line-level report に gap が示されない限り追加しない |
| `src/opencode-v2-plugin.ts` | PR summary の missing/partial file 一覧に記載なし | local full-suite の uncovered line を patch gap と混同しない |
| `src/runtime/daily-advisory-commands.ts` | `0 Missing / 1 partial`。summary に行番号・branch 詳細なし | 作業時に [PR #420 Codecov line-level report](https://app.codecov.io/gh/yohi/justice/pull/420?dropdown=coverage&src=pr&el=tree) で partial branch を特定し、その source line/branch と対応テスト名を記録してから着手する。取得できなければ推測でテストを追加せず、未特定として報告する |

この summary だけでは exact line/branch を確定できない。`bun run test:coverage` は現在の全体 coverage を検証するコマンドであり、PR patch の historical target を代替しない。

## Review Focus

- RPC request の固定キー、許可コマンド、session ID の長さ/文字、directory の長さ/NUL 境界。
- RPC response の不正 shape/outcome/text と Server の拒否・例外固定化。
- TUI の missing session/location、RPC timeout/失敗、Toast/Dialog 振り分け、raw error 非表示。
- Server/TUI wiring の拒否・登録失敗・dispose と Synthetic/prompt 非呼び出し。
- 上記のうち Codecov が指摘した changed line/branch だけを対象にし、無関係な gap は扱わない。

---

### Task 1: RPC 契約の regression tests

**Files:**
- Modify: `tests/runtime/advisory-rpc.test.ts`
- Test: `src/runtime/advisory-rpc.ts`

**Interfaces:**
- Consumes: `parseAdvisoryRpcRequest(value: unknown)`、`parseAdvisoryRpcResponse(value: unknown)`。
- Produces: 現行 parser 契約に対する回帰テスト。PR #420 Codecov line-level report にこのファイルの gap がない場合、このタスクはテスト追加せず記録のみとする。

- [ ] **Step 1: 対象 branch を確認する** — Codecov line-level report と現在の source/test を照合し、未カバーの changed branch がある場合だけテスト名と期待値をこの計画に記録する。
- [ ] **Step 2: 既存実装に対する回帰テストを追加する** — 既存契約に合う入力を受理し、対象の不正入力クラスを拒否する assertion を追加する。これは既存 production code を変えない regression/coverage test であり、実装が契約どおりなら追加後に PASS する。
- [ ] **Step 3: focused test を実行する**

Run: `bun run vitest run tests/runtime/advisory-rpc.test.ts`

Expected: 全 RPC tests が PASS。新しい assertion が Codecov 対象 branch を実行することを coverage report で確認する。

### Task 2: TUI fallback と表示の regression tests

**Files:**
- Modify: `tests/runtime/advisory-tui.test.ts`
- Test: `src/runtime/advisory-tui.ts`

**Interfaces:**
- Consumes: `createAdvisoryTuiPlugin()` と既存 TUI test context。
- Produces: Codecov line-level report に対象 branch が示された場合のみ、その branch の回帰 assertion。

- [ ] **Step 1: 対象 branch を確認する** — Codecov report がこのファイルの changed line/branch を gap として示す場合、該当行・branch と既存 assertion の欠落を特定する。
- [ ] **Step 2: 既存実装に対する回帰テストを追加する** — missing session/location、invalid/throwing RPC、OK Toast、non-OK Dialog、raw error 非表示、dispose などから、実際に報告された branch のみを追加する。production code は変更しない。契約を満たす既存実装に対して追加後のテストは PASS する。
- [ ] **Step 3: focused test と coverage を実行する**

Run: `bun run vitest run tests/runtime/advisory-tui.test.ts`

Expected: focused tests が全て PASS。Codecov 対象の changed branch が実行され、無関係な branch 用テストは追加されていない。

### Task 3: Entry と Server wiring の regression tests

**Files:**
- Modify: `tests/integration/opencode-v2-advisory-wiring.test.ts`
- Modify: `tests/integration/opencode-v2-daily-advisory.test.ts`
- Test: `src/opencode-v2-tui.ts`
- Test: `src/opencode-v2-plugin.ts`
- Test: `src/runtime/daily-advisory-commands.ts`

`tests/integration/opencode-v2-daily-advisory.test.ts` は、Codecov 対象 branch がこの fixture に属する場合のみ変更する。

**Interfaces:**
- Consumes: 既存 Server plugin setup harness、RPC installer、TUI entry。
- Produces: Codecov line-level report が示す changed wiring branch の回帰 assertion。既存コードを変更しない。

- [ ] **Step 1: 対象 branch を確認する** — PR #420 report が指定する source line/branch を integration fixture と対応付ける。report が `daily-advisory-commands.ts` の partial 1件だけを示す場合、その branch を優先し、他のファイルにテストを追加しない。
- [ ] **Step 2: 既存実装に対する regression test を追加する** — 対象 branch に対し、拒否/固定応答、登録 failure/disposal、TUI entry 登録などの期待値を assertion する。既存コードが満たす場合、追加直後から PASS する。
- [ ] **Step 3: integration tests を実行する**

Run: `bun run vitest run tests/integration/opencode-v2-advisory-wiring.test.ts tests/integration/opencode-v2-daily-advisory.test.ts`

Expected: 両 test file が PASS。session synthetic/prompt output は発生せず、Codecov 対象の changed branch の実行が確認できる。

### Task 4: Patch coverage と全体 suite の検証

**Files:**
- No production/configuration changes expected.
- Regression tests only in the test files listed above.

- [ ] **Step 1: Codecov line-level report と test assertions を照合する** — PR #420 の対象 line/branch と追加した assertion の対応表を作り、対象外の変更がないことを確認する。line-level detail が取得できない項目は未確認と報告する。
- [ ] **Step 2: 全体 suite を実行する**

Run: `bun run test`

Expected: 全テスト成功（意図した skip を除き失敗0）。

- [ ] **Step 3: coverage suite を実行する**

Run: `bun run test:coverage`

Expected: 全テスト成功。生成された coverage report で対象行/branch が実行されたことを確認する。PR #420 の Codecov patch status と同一視しない。

- [ ] **Step 4: 残る Codecov gap を報告する** — partial branch が残る場合はファイル・行/branch・report の根拠を示す。threshold を下げたり bypass したりしない。
