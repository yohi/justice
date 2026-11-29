# RC3 Native TUI 実装計画

各タスクは TDD（RED → GREEN）で進め、最後に `bun run test|typecheck|lint|build` を実行する。

1. **Git 理由コード**（`src/runtime/daily-advisory-report.ts`, `daily-advisory-session.ts`）
   - 一時リポジトリ実ファイルテスト（`tests/real-fs/`）: 正常 / 管理外 / 初回 Commit なし / ステージ済み / 変更あり。
   - Runner 注入の単体テスト: timeout / unstable / 分類不能は reason なし。
   - Report/Status/On の表示で同一コードを出す。
2. **RPC 契約と Server ハンドラ**（`src/runtime/advisory-rpc.ts`）
   - 入力検証、directory/Session 不一致の拒否、例外の固定化。
   - `registerAdvisoryCommands` から `command.transform` と `show` を撤去し、RPC 登録に置換。Session 状態・フックは維持。
3. **TUI Plugin**（`src/opencode-v2-tui.ts`）
   - 5 コマンドの登録、Toast/Dialog 振り分け、RPC 失敗時の固定表示、`mode: "global"`。
   - `session.prompt`/`synthetic` を呼ばないことをテストで保証。
4. **パッケージ**（`package.json` の `exports` と `build`）: `./tui`、`./rpc` を追加。`dist` 検証・Version Identity を確認。
5. **文書**（README）と **実 Host Smoke**（隔離環境 + Mock Provider）。
