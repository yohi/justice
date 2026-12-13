# Justice

[English](README.md)

> [!NOTE]
> この文書は[英語版](README.md)の日本語訳です。内容に差異がある場合は英語版を正とします。

[![CI](https://github.com/yohi/justice/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/yohi/justice/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yohi/justice)](https://github.com/yohi/justice/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-blue)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/github/license/yohi/justice)](LICENSE)

OpenCode上のAI支援開発を対象とする品質管理・モデル選択支援プラグインです。

JusticeはSuperpowers等の計画駆動開発と実行・証拠を接続し、Agentの完了申告と観測結果を区別します。実行を代行せず、開発状況の把握とモデル候補の選択を支援します。

> [!IMPORTANT]
> OpenCode V1とV2の統合契約は異なります。V2の確立済み対象はOpenCode 2.3.2です。OpenCode 2.5.1はJustice v6.7.2でServer・Native TUIの限定受入実証が成立していますが、一般的なProduction互換性を保証するものではありません。Daily AdvisoryとS4はSession単位のOpt-inで助言専用です。Model Managerは変更案をPreviewできますが、設定保存やNative実行モデルへの適用はできません。

## Quick Start

確立済みのOpenCode V2対象では、読取り権限のある認証情報でGitHub Packagesからパッケージを取得します。[インストール](docs/installation.md)に従いOpenCode 2.3.2と対応SDKを用意してください。OpenCode 2.5.1では対応SDKを利用し、v6.7.2の限定実証と残存制約を[インストール](docs/installation.md)で確認してください。HostのV2パッケージ指定形式で登録し、Hostを再起動してSessionを選択し、以下の3コマンドを実行します。

```jsonc
{
  "plugins": [{ "package": "@yohi/justice" }]
}
```

```text
/justice-status
/justice-on
/justice-report
```

Nativeコマンドが利用でき、状態・レポートのDialogにServerの結果が表示されれば基本操作の成功です。有効なGitベースラインには初回Commitがあり、ステージ済み変更がないことが必要です。ベースライン取得不能は観測成功ではありません。[Daily Advisory](docs/usage.ja.md#daily-advisory)を参照してください。

入手済みの実Host証拠は固定HostとMock Providerによるローカル展開パッケージを対象とします。レジストリ経由のHost導入や一般的なProduction互換性の証明ではありません。

## Features

| 機能 | OpenCode V1 | OpenCode V2 |
| --- | --- | --- |
| Plan連携・Task補強・フィードバック | V1 Hook | 未移植 |
| Quality Control Plane観測・自動Gate助言 | V1 Hook | V1 Hookの包括的移植ではない |
| レビュー要約（justice_review） | 利用可能 | 利用可能、解決要求は拒否 |
| Daily Advisory | — | Native TUI、Opt-in |
| Strict Assurance | — | 独立したOpt-in、限定Task診断 |
| S4 Model Guidance | — | Native TUI、Opt-in |
| Model Manager | — | 閲覧・Draft・Preview・手動編集案内 |
| Model Presets | — | 独立したOpt-inのモデル固有Context |

## How It Works

Superpowersが期待結果と計画を提供し、OpenCode Agentが実行します。Justiceは観測・証拠・助言の層を提供します。V2ではServerが状態を保持し、Native TUIはRPCを呼び出してLLMを介さず結果を表示します。[アーキテクチャ](docs/architecture.md)と[技術仕様](SPEC.md)を参照してください。

Human Ownerの判断Checkpoint、任意の専門Agent、実動作の自動受入を組み合わせた証拠駆動の開発方法は [V2 development workflow](docs/usage.ja.md#v2-development-workflow) を参照してください。

## Usage

| 目的 | 参照先 |
| --- | --- |
| 日常開発の観測 | [Daily Advisory](docs/usage.ja.md#daily-advisory) |
| モデル推薦の設定 | [S4設定](docs/configuration.md#s4-model-configuration) |
| モデル設定の閲覧・Draft編集 | [Model Manager](docs/usage.ja.md#model-manager) |
| 従来のPlan・委譲ワークフロー | [V1 Workflow](docs/usage.ja.md#v1-workflow) |
| ロード・観測の診断 | [運用](docs/operations.md) |
| AI AgentでJusticeを開発 | [AGENTS.md](AGENTS.md) |

## Configuration

S4はServerのGlobal OpenCode設定ディレクトリと検証済みProjectの.opencode内のjustice.jsoncを読みます。PolicyはGlobalのみです。設定変更にはSessionでの明示的な再有効化が必要です。[設定](docs/configuration.md)に設定例、優先順位、旧形式をまとめています。

## Documentation

- [インストール](docs/installation.md)
- [利用ガイド](docs/usage.ja.md) · [English](docs/usage.md)
- [設定リファレンス](docs/configuration.md)
- [モデル選択ガイド（英語）](docs/model-selection.md)
- [アーキテクチャと互換性](docs/architecture.md)
- [運用・トラブルシューティング](docs/operations.md)
- [技術仕様](SPEC.md)
- [Agent向け指示](AGENTS.md)
- [リリース履歴](CHANGELOG.md)・[Release Runbook](docs/release/rc-runbook.md)

## Development

DevcontainerとBunを使用します。[AGENTS.md](AGENTS.md)の開発コマンドと検証要件に従ってください。

## License

[LICENSE](LICENSE)を参照してください。
