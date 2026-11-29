# RC3 Native TUI 実装計画

各タスクは TDD（RED → GREEN）で進め、最後に `bun run test|typecheck|lint|build` を実行する。

1. **Git 理由コード**（`src/runtime/daily-advisory-report.ts`, `daily-advisory-session.ts`）
   - 一時リポジトリ実ファイルテスト（`tests/real-fs/`）: 正常 / 管理外 / 初回 Commit なし / ステージ済み / 変更あり。
   - Runner 注入の単体テスト: timeout / unstable / 分類不能は reason なし。
   - Report/Status/On の表示で同一コードを出す。
2. **RPC 契約と Server ハンドラ**（`src/runtime/advisory-rpc.ts` の `ADVISORY_RPC_ID` / `ADVISORY_RPC_METHOD` / 検証関数、`src/runtime/daily-advisory-commands.ts` の `registerAdvisoryService`、`src/opencode-v2-plugin.ts` の `registerDailyAdvisory`）
   - RPC ID `justice-daily-advisory` / method `execute`、入力検証、directory/Session 不一致の拒否、例外の固定化。
   - Server のコマンド登録・表示を RPC 登録に置換。Session 状態・フックは維持。
   - 単体テスト: `tests/runtime/advisory-rpc.test.ts`、`tests/runtime/daily-advisory-commands.test.ts`。接続テスト: `tests/integration/opencode-v2-advisory-wiring.test.ts`、`tests/integration/opencode-v2-daily-advisory.test.ts`。
3. **TUI Plugin**（`src/runtime/advisory-tui.ts` の `createAdvisoryTuiPlugin`、`src/opencode-v2-tui.ts` のエントリ）
   - 5 コマンドの登録、成功時Toast/失敗時Dialogの振り分け、RPC 失敗時の固定表示、`mode: "global"`。
   - `session.prompt`/`synthetic` を呼ばないことを `tests/runtime/advisory-tui.test.ts`、`tests/integration/opencode-v2-advisory-wiring.test.ts`、`tests/integration/opencode-v2-daily-advisory.test.ts` で保証。
4. **パッケージ**（`package.json` の `exports` と `build`、`scripts/verify-package-contents.mjs` の `REQUIRED_EXPORTS` / `REQUIRED_PACKAGE_FILES`、`tests/release/verify-package-contents.test.mjs`）: 公開するのは `./tui`（`dist/opencode-v2-tui.js` / `dist/opencode-v2-tui.d.ts`）。`src/runtime/advisory-rpc.ts` は Server/TUI バンドル内の内部モジュールとし、`./rpc` export は追加しない。`dist` 検証・Version Identity を確認。
5. **文書**（README）と **実 Host Smoke**（隔離環境 + Mock Provider）。
