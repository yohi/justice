# Justice v6 RC3 Native TUI Integration 設計（Issue #418）

## 目的

Daily Advisory の 5 コマンド（`/justice-on|off|status|review|report`）の結果を、LLM を介さず TUI の Toast/Dialog に直接表示する。観測・診断機構（Session State、Epoch、Git Snapshot、Report、Strict Assurance）は再設計しない。

## Spike 結果（実 Host v2.3.2、隔離環境 + Mock Provider）

| 項目 | 結果 | 根拠 |
| --- | --- | --- |
| 同一 npm パッケージからの Server/TUI ロード | 成立 | Host は `exports` の `./server`・`./tui` を解決する（`@opencode/plugin` `host.js`）。実機で両方の `setup` が呼ばれた |
| TUI の slash 登録 | 成立。ただし `keymap.layer` に `mode: "global"` が必須 | `mode` 省略時は候補に出なかった（実機） |
| Session ID | `ui.router.current()`（`type: "session"` の `sessionID`） | 実機 |
| Location | TUI `context.location.directory`、Server `context.location.directory` | 実機 |
| Server `rpc.register` と TUI `client.rpc(def)` | 成立 | 実機。Server は `session.get` で Session 存在を検証できた |
| Dialog/Toast の直接表示 | 成立 | 実機。Mock Provider への要求は表示前後で増えなかった |
| Server/TUI 同名コマンド | 衝突。slash 候補に両方が並ぶ | 実機。所有者が一意にならないため Server 側の登録を撤去する |
| 再ロード・終了時の解除 | 成立 | 再ロード時と終了時に TUI/Server の cleanup が呼ばれた |
| 実行時 import | 隔離ディレクトリ配置のプラグインでは `@opencode/plugin` を解決できなかった | RPC 契約は実行時 import なしのプレーンオブジェクトで定義する |

## アーキテクチャ

- Server Plugin（既存）: Daily Advisory 状態の唯一の保持者。`command.transform` による 5 コマンド登録と `session.synthetic` 表示を撤去し、RPC ID `justice-daily-advisory` のメソッド `execute` を `rpc.register` で公開する。
- TUI Plugin（新規 `./tui`）: slash 5 つ・Command Palette・RPC 呼び出し・Toast/Dialog のみ。状態・診断ロジックを持たない。
- RPC 契約（内部モジュール `src/runtime/advisory-rpc.ts`）: 入力 `{ command, sessionID, directory }`、出力 `{ outcome: OK|REJECTED|UNAVAILABLE, text }`。契約モジュールは Server/TUI の各バンドルに含め、`./rpc` サブパス export は追加しない。

## RPC 検証（Server 側、省略不可）

1. 入力 Schema（command は固定 5 種、追加プロパティ禁止）。`sessionID` は1〜128文字で `/^[A-Za-z0-9_-]+$/u` に一致すること。`directory` は1〜4096文字で NUL (`\0`) を含まないこと。境界を含む文字数は JavaScript string の `length` で判定する。
2. `directory` が Server の `location.directory` と一致すること（不一致は REJECTED）
3. `session.get(sessionID)` が成功すること（存在しない Session は REJECTED）
4. 失敗・例外は固定文言の UNAVAILABLE。生のエラー・パス・証拠は返さない

UI 操作や RPC 呼び出しは Human Owner 権限の証明として扱わない。

## 表示

| コマンド | 表示 |
| --- | --- |
| on / off の RPC `OK` 応答 | Toast（`info`、10秒）。baseline が UNAVAILABLE の結果と supersede 通知も Server から RPC `OK` の text として返るため Toast に表示される。Toast は全文表示を保証しない |
| status / review / report | Dialog（全文） |

セッション未選択・実行中などのローカル警告は `warning` Toast。場所情報の欠落、非 `OK` 応答（`REJECTED` / `UNAVAILABLE` を含む）、RPC 失敗・切断・タイムアウト時は Dialog に表示する。RPC 失敗・タイムアウト時は固定文言を使い、生のエラーは表示しない。

`/justice-on` が Git baseline を確定できない場合、Server は `outcome: "OK"` と `baseline=UNAVAILABLE (reason=...)` を返すため、通常の OK Toast に表示される。Toast 領域が足りないと理由表示が切れる可能性がある。理由コードは `/justice-status` の Dialog で確認できる。世代が新しい ON/OFF 要求に supersede された場合も、`ADVISORY_SUPERSEDED_TEXT` が RPC `OK` の text として返り、ON/OFF の Toast に表示される。これは RPC transport/Server failure とは異なる。

TUI は RPC 呼び出しを `45_000` ms で timeout し、timeout 時は固定文言の Dialog を表示する。Server の `/justice-on` は Git snapshot を最大2回実行し、各 snapshot の timeout は `15_000` ms（最大 `2 × 15_000` ms）。TUI の予算には RPC/Host 処理の余裕を含める。Synthetic/prompt への fallback はしない。

## Git 理由コード

`GitSnapshot` の UNAVAILABLE に固定 `reason` を追加する: `NOT_GIT_REPOSITORY`、`UNBORN_HEAD`、`STAGED_CHANGES_PRESENT`、`GIT_TIMEOUT`、`SNAPSHOT_UNSTABLE`、`TOO_MANY_CHANGES`。分類不能は reason なし（= `GIT_UNAVAILABLE`）。分類は `LC_ALL=C` 固定の git stderr を内部で照合して行い、stderr は返さない。status/on/report は同じコードを表示する。Read-only 契約と帰属判定は変更しない。

## 非目標

Strict Assurance・V1・`justice_review` の変更、RED/GREEN 観測の拡張、TUI 非対応環境への Synthetic fallback（TUI がなければ 5 コマンドは提供されない。README に明記）。
