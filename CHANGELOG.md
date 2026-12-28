# Changelog

## Unreleased

## [6.19.0](https://github.com/yohi/justice/compare/v6.18.0...v6.19.0) (2026-12-28)


### Features

* /justice-runで複数行プロンプトを受け付ける ([fe99a31](https://github.com/yohi/justice/commit/fe99a31fccf2d39402e6f594dc5d5f990136f0e7))
* /justice-runで複数行プロンプトを受け付ける ([3f10abe](https://github.com/yohi/justice/commit/3f10abe4ebb4b016620e6c53dd123fe523e9f79b))

## [6.18.0](https://github.com/yohi/justice/compare/v6.17.0...v6.18.0) (2026-12-27)


### Features

* support Justice continuity across verified worktree moves ([7fc61b6](https://github.com/yohi/justice/commit/7fc61b696935bb7f6c3e0dc1917cb448dac3f321))
* Worktree 移動の判定と再有効化の制御を追加 ([4735c76](https://github.com/yohi/justice/commit/4735c769bb13e544410e8d5fc6f9748e96823ca4))
* Worktree 移動後の自動再有効化を opt-in で配線 ([016aff7](https://github.com/yohi/justice/commit/016aff765b30283f31eac46a25e21adaa9719142))
* 既存の ON 処理に自動再有効化の入口を追加 ([2661faa](https://github.com/yohi/justice/commit/2661faae98ce969f96b0f5ca64cb6be95cd44ffa))
* 移動後の再有効化に使う Owner 意思の台帳を追加 ([d46ec34](https://github.com/yohi/justice/commit/d46ec34cb630d2af1f4cfca5aac9628ed2510c5e))
* 診断トレースに再有効化の固定語彙を追加 ([0eaddbb](https://github.com/yohi/justice/commit/0eaddbb913efa873914dc01132bef36749f5d1a1))


### Bug Fixes

* 別の場所の OFF を読取り後にも反映し、失効した許可を復活させない ([0d11afc](https://github.com/yohi/justice/commit/0d11afc7ff11cfa76add799ae46978054c28083f))
* 失効した再有効化の Session 読取りを診断へ渡さない ([3350002](https://github.com/yohi/justice/commit/3350002ad5b35eb1b97e7eaec1fe580eabb37c0c)), closes [#491](https://github.com/yohi/justice/issues/491)
* 登録中に終了した追従フックを解除する ([64790e3](https://github.com/yohi/justice/commit/64790e356b663e5f0eaab462b8ebd271a5680e7f))

## [6.17.0](https://github.com/yohi/justice/compare/v6.16.0...v6.17.0) (2026-12-26)


### Features

* add opt-in diagnostic tracing across session locations ([7e35a6e](https://github.com/yohi/justice/commit/7e35a6eece968ff4a43eec9cd08f2583ae1a6425))
* S4 と Routing の遷移を通知 ([6ae11e9](https://github.com/yohi/justice/commit/6ae11e9a102675f7ad6d70878b123419fad2bb58))
* STATUS に診断トレースを追加 ([c8a93aa](https://github.com/yohi/justice/commit/c8a93aa4843f18fb13489c73eb7d32a54bc905d9))
* プロセス内の有界診断ジャーナルを追加 ([d9791b0](https://github.com/yohi/justice/commit/d9791b0022a6d449f6fd3825e9e84677dcf7af59))
* 状態 Context の追加・省略を通知 ([53f8cff](https://github.com/yohi/justice/commit/53f8cff67226d763e388c09999d2414767d02ab7))
* 診断トレースの語彙と表示を追加 ([1cf3102](https://github.com/yohi/justice/commit/1cf3102cb7395df66121dddd9f5db65f7beac215))
* 診断トレースを opt-in で配線 ([3f13d9d](https://github.com/yohi/justice/commit/3f13d9d8c04b4b928388e839547cf475f8271cbd))


### Bug Fixes

* 不完全な session.moved を観測済み移動として記録しない ([525e402](https://github.com/yohi/justice/commit/525e402710e87dee41d54b44c770fb7d48e4728c))
* 移動の記録に失敗しても帰属を取り消し、診断トレースの空振りテストを解消 ([7aee57f](https://github.com/yohi/justice/commit/7aee57f088710d03c2a2933e086f68b17a665e57))

## [6.16.0](https://github.com/yohi/justice/compare/v6.15.0...v6.16.0) (2026-12-26)


### Features

* add opt-in Session State Context for root agents ([9b391bd](https://github.com/yohi/justice/commit/9b391bd0b9fc40c29989f7e9e7dd666afa44e1a8))
* expose current Justice session state to root agents ([2290812](https://github.com/yohi/justice/commit/229081206e104cbcdf95a628ae33650407850d4f)), closes [#483](https://github.com/yohi/justice/issues/483)


### Bug Fixes

* stop offering re-activation when Justice OFF history is lost ([c0f5f57](https://github.com/yohi/justice/commit/c0f5f5779ed383c2eaa24bdad2a554f86b6d898b)), closes [#483](https://github.com/yohi/justice/issues/483)

## [6.15.0](https://github.com/yohi/justice/compare/v6.14.0...v6.15.0) (2026-12-26)


### Features

* enable Build-led orchestration through /justice-run ([fc69c1c](https://github.com/yohi/justice/commit/fc69c1c11cbf511e7fd7596c918c5c0a3e9cef9e))
* **workflow:** enable Build-led orchestration through justice-run ([56c650f](https://github.com/yohi/justice/commit/56c650f487b815a5ead85b1ad9a167ad8b57d029)), closes [#413](https://github.com/yohi/justice/issues/413)


### Bug Fixes

* **s4:** let an owner OFF statement win over the Routing ON notice ([5c1dde1](https://github.com/yohi/justice/commit/5c1dde1c3f308f5f1cd6ef09c55c26600d7661a8)), closes [#413](https://github.com/yohi/justice/issues/413)

## [6.14.0](https://github.com/yohi/justice/compare/v6.13.0...v6.14.0) (2026-12-24)


### Features

* expose lifecycle state and worktree movement diagnostics ([767aef4](https://github.com/yohi/justice/commit/767aef44ef0a4ecd9aa35fb32a1c8e4f8b7dbf68)), closes [#357](https://github.com/yohi/justice/issues/357) [#413](https://github.com/yohi/justice/issues/413) [#456](https://github.com/yohi/justice/issues/456)
* expose lifecycle state and worktree movement diagnostics ([f27d4e5](https://github.com/yohi/justice/commit/f27d4e549958a80163da61b3b8404c015649391c)), closes [#357](https://github.com/yohi/justice/issues/357) [#413](https://github.com/yohi/justice/issues/413) [#456](https://github.com/yohi/justice/issues/456)
* improve Justice lifecycle diagnostics across worktree moves ([8d1c53c](https://github.com/yohi/justice/commit/8d1c53c6f880b49224bbadf1639708a1e288c7a9))
* improve Justice lifecycle diagnostics across worktree moves (independent review) ([aebd744](https://github.com/yohi/justice/commit/aebd74422966f9f83336c1254072bf11837b48b7))


### Bug Fixes

* **daily:** 不完全な session.moved イベントを移動観測に数えない ([08f5011](https://github.com/yohi/justice/commit/08f5011f86c776ee8b2732bad7fb432938148855))
* 移動観測と S4 STATUS の失敗時表示を是正 ([fe94fed](https://github.com/yohi/justice/commit/fe94fedd6810de58abdc0b5ba37e4ef041ccc3bc))


### Reverts

* restore pre-PR-479 state for independent review ([9b8ebc9](https://github.com/yohi/justice/commit/9b8ebc97108bf943e5c360de679f7bc00a6d248e))

## [6.13.0](https://github.com/yohi/justice/compare/v6.12.0...v6.13.0) (2026-12-22)


### Features

* **s4:** enable native subagent model routing ([4be3f40](https://github.com/yohi/justice/commit/4be3f40e4f853bed3d1ee2f064250af1a5881b00))
* S4サブエージェントのモデルルーティングを追加 ([88ffbf7](https://github.com/yohi/justice/commit/88ffbf7bc773050218a88df79faf5cff13ff3ba2))


### Bug Fixes

* **s4:** complete native subagent model routing acceptance ([aef72d6](https://github.com/yohi/justice/commit/aef72d639641ba5664a34f85b972c649dbb9fdf3))
* **s4:** routingのSTATUS表示・案内先とprojection検証を是正 ([a50550d](https://github.com/yohi/justice/commit/a50550dc6d2e0e60f539c3e4ca69116064f17962))
* **s4:** routing適用直前のAgent model再確認とE2E・テストの不備を是正 ([6a89e95](https://github.com/yohi/justice/commit/6a89e952f42d7503c49da6e5d0dd4d7b263f2379))
* **s4:** routing適用直前のAgent model再読をSession確認の後に行う ([13436d7](https://github.com/yohi/justice/commit/13436d7ed6ed4192ae3c23d2c8d2390d9588608b))
* **s4:** サブエージェントルーティングの世代境界と利用可否を是正 ([72734c7](https://github.com/yohi/justice/commit/72734c780c762aeb23e1c8cf8dad84765aad6ce0))

## [6.12.0](https://github.com/yohi/justice/compare/v6.11.0...v6.12.0) (2026-12-21)


### Features

* /justice-run の対象検証と結果表示の語彙を追加 ([31c9931](https://github.com/yohi/justice/commit/31c993119e48539a5b6f888cf4b0f883468de953))
* Homeから/justice-runでセッション作成後にbrainstormingを1回起動 ([401aedd](https://github.com/yohi/justice/commit/401aedd1f6a985e3602293b7c0f68750badd2984))
* Workflow Launcher G1（/justice-run）を追加 ([61459d1](https://github.com/yohi/justice/commit/61459d1aa8aa760c3e08b17344698d715206fbf4))
* セッション内から/justice-runでbrainstormingを1回起動 ([e7bfa0e](https://github.com/yohi/justice/commit/e7bfa0e90dc8be15c217319e2483acd3166d3165))


### Bug Fixes

* /justice-run のlint指摘と登録テストの期待値を修正 ([bd2a28d](https://github.com/yohi/justice/commit/bd2a28d3be01be57261a5425b66caa5c4a689a45))
* ランチャーS4開始時に古い状態表示を無効化 ([01e2cfc](https://github.com/yohi/justice/commit/01e2cfc65d1072ee27ac8c73b76f1c5e15809d90))
* 起動対象末尾の空白を一度だけ走査 ([93555ae](https://github.com/yohi/justice/commit/93555aeb00670979d4f4f83499f92b878a1ed1c9))

## [6.11.0](https://github.com/yohi/justice/compare/v6.10.0...v6.11.0) (2026-12-19)


### Features

* **delegation:** Map 処理の Project root 検証結果を STATUS に表示 ([bf6ded5](https://github.com/yohi/justice/commit/bf6ded5824e308e2df096305ab0759c4ebf89213))
* **model-manager:** 読取に対応する Project root を表示 ([9da21e9](https://github.com/yohi/justice/commit/9da21e9938ac40b657f02e16b0c2ee0b284db333))
* **s4:** linked Worktree からの設定読取と Project root 表示 ([8939143](https://github.com/yohi/justice/commit/8939143880f52d53669f337f870e12bfd7695fc8))
* **s4:** linked Worktree を Git 管理ファイルの相互照合で検証 ([d48bd16](https://github.com/yohi/justice/commit/d48bd16149b17adb2833ae9cfdedf2ded28472d0))
* **s4:** Project root 状態の語彙と gitdir 文法を追加 ([ed32b22](https://github.com/yohi/justice/commit/ed32b22a2926a0fd6522e8727db7ff8398fc9c78))
* **s4:** STATUS に有効化時と現在の Project root を分けて表示 ([fe8d4f6](https://github.com/yohi/justice/commit/fe8d4f61df41b6f99eab485048d26784e18e27fe))
* **s4:** 設定読込と同じ読取の Project root 状態を返す ([a7a99fa](https://github.com/yohi/justice/commit/a7a99fa40787b1ae082b4fb32cbb615ca3f1176c))


### Bug Fixes

* **delegation:** 追い出し済み集計の復活を防止 ([9d9f66d](https://github.com/yohi/justice/commit/9d9f66d422e46921bd9b6796505ab1dcf4710471))
* gitfileのBOM検証と読取タグ順序を修正 ([fb034ed](https://github.com/yohi/justice/commit/fb034ed5152229074014b9558e4226e36f7a300b))
* Gitポインタの先頭BOMを保持 ([1057603](https://github.com/yohi/justice/commit/1057603ca8ebc7c049b43d2eac88d4715f368ccc))
* **s4:** 不正な loadInput 結果の ON 失敗にも projectRoot を付記 ([2b30781](https://github.com/yohi/justice/commit/2b307814608e4b1c1905f1ed5e1c44e4ec4d93b0))
* **s4:** 最終レビュー指摘を反映（文書の CONTEXT_UNAVAILABLE 説明と pair rule の判定順） ([35839c7](https://github.com/yohi/justice/commit/35839c7a8bf716d295e552f546f0464096162f9c))

## [6.10.0](https://github.com/yohi/justice/compare/v6.9.0...v6.10.0) (2026-12-15)


### Features

* **review:** /justice-review を Digest 化し project/raw コマンドを追加 ([2e9ded3](https://github.com/yohi/justice/commit/2e9ded357b79712017794178f27ba87b724afd17))
* **review:** Current Session/Project の Review Digest Projection を追加 ([0eac8f9](https://github.com/yohi/justice/commit/0eac8f995a73a0cb2fc08e8f6c5b4a342f444d90))
* **review:** Review Digest の表示サニタイズと説明取得を追加 ([0a99acd](https://github.com/yohi/justice/commit/0a99acdbacc3629e85d47034524d5b7a0613662c))
* **review:** Review Digest の表示整形と単一スナップショット読取を追加 ([0f52b35](https://github.com/yohi/justice/commit/0f52b3502dbd9ede938b7cbccf13c608acf5acdf))
* **review:** Review Digest（Current Session / Project All / Raw）を追加 ([297963d](https://github.com/yohi/justice/commit/297963db5f7854bfdb76a70db201bdd459cbdfe8))


### Bug Fixes

* **review:** Digest の健全性を取得不能時に OK としない ([9589be3](https://github.com/yohi/justice/commit/9589be3c185dce92d7b395c685d7366c93322fa9))
* **review:** Finding 0件の Scope を Project 要約に含め、Session 対象の検証を強化 ([1d125e3](https://github.com/yohi/justice/commit/1d125e35f8fbae3a8589640db88694286fbef327))
* **review:** prevent raw identifiers in digest scope labels ([0c3b824](https://github.com/yohi/justice/commit/0c3b824f0d8708d73a40869298e536e97ad0f3da))

## [6.9.0](https://github.com/yohi/justice/compare/v6.8.0...v6.9.0) (2026-12-14)


### Features

* add safe partial Git observation diagnostics ([85b2335](https://github.com/yohi/justice/commit/85b2335a10e5454eca8ce740e4575bbdf82be20f))
* Daily ON/STATUS/Reportに継続性診断を追加 ([0c000f2](https://github.com/yohi/justice/commit/0c000f25a123449cb942adb4f9d1d9049bd0ef58))
* Daily Sessionの有界な状態遷移記録を追加 ([3871482](https://github.com/yohi/justice/commit/3871482a9969045fb98c7e2500cdf1f0a6c56620))
* Daily継続性診断とDelegation最小診断を追加 ([#467](https://github.com/yohi/justice/issues/467)) ([4e2145f](https://github.com/yohi/justice/commit/4e2145f62e42a1823218e4812ed470bfd242715c))
* Delegation Mapの最小診断を追加 ([dbe8683](https://github.com/yohi/justice/commit/dbe8683758a4fd4819ef90843a9c80cdb33863b3))
* Git部分観測の診断集計を追加 ([b0cdd9a](https://github.com/yohi/justice/commit/b0cdd9a1b3a2393a0a47fe5480b593c9ce68f189))
* STATUSにDelegation診断を結線 ([526d3b9](https://github.com/yohi/justice/commit/526d3b9b526de7844a5c4f78129a21275fcebfc4))
* 観測識別子とkeyed digestを追加 ([ff4fb7e](https://github.com/yohi/justice/commit/ff4fb7eb976a79ebc7f948f1b8e2ce10a5c70e3c))


### Bug Fixes

* isolate observation instance identity per advisory registration ([3f254c4](https://github.com/yohi/justice/commit/3f254c4f4b435b2c7cac44969386438a8248a374))
* 部分Git観測の診断を保持 ([c93a35c](https://github.com/yohi/justice/commit/c93a35c714fc361218f20abb54274cd90fd9d588))

## [6.8.0](https://github.com/yohi/justice/compare/v6.7.2...v6.8.0) (2026-12-13)


### Features

* **delegation:** Delegation Map と Delegation Policy Skill を追加 ([#357](https://github.com/yohi/justice/issues/357)) ([46eac7f](https://github.com/yohi/justice/commit/46eac7f86ba7d7e3216dde44f00bf5938f6e15b0))
* **delegation:** Delegation Policy Skill を同梱し opt-in 時に登録 ([7844444](https://github.com/yohi/justice/commit/78444442269e0f91405ecab22e3c11af080a0074))
* **delegation:** Root Session に Delegation Map を注入する context hook を追加 ([b2999f6](https://github.com/yohi/justice/commit/b2999f6e4c227c9a7336abc49bf423452acb5623))
* **delegation:** V2 Server Plugin に Delegation Map を配線 ([11fa0f8](https://github.com/yohi/justice/commit/11fa0f86401f29add7d7335629a6d8e1a6007833))
* **delegation:** 役割と Native Agent の対応を描画する純粋コアを追加 ([98fc305](https://github.com/yohi/justice/commit/98fc305104579c14d4cfddff26b2a42c7fc98b9b))

## [6.7.2](https://github.com/yohi/justice/compare/v6.7.1...v6.7.2) (2026-12-13)


### Bug Fixes

* Daily Advisory RPCにLocationを指定 ([a686ca5](https://github.com/yohi/justice/commit/a686ca599697336a154c6672bc01eed2306a7414))
* Daily Advisory RPCに正しいLocationを渡す ([7330c23](https://github.com/yohi/justice/commit/7330c236ca50150861e5f9e4ba618146eab2b52e))
* 品質ゲート失敗を修正 ([2a2ec9f](https://github.com/yohi/justice/commit/2a2ec9fcc1cc006f09a11f11bb318a97d8ab1fc1))

## [6.7.1](https://github.com/yohi/justice/compare/v6.7.0...v6.7.1) (2026-12-13)


### Bug Fixes

* OpenCode 2.5.1の部分互換性を記録 ([83a50a8](https://github.com/yohi/justice/commit/83a50a866685e3c3a74372453cea1e96e8445e4e))
* OpenCode 2.5.1部分互換性の依存と記録を整備 ([bed1db2](https://github.com/yohi/justice/commit/bed1db2a37bf53463b177ae910b7b021cc2113f1))

## [6.7.0](https://github.com/yohi/justice/compare/v6.6.0...v6.7.0) (2026-12-08)


### Features

* Daily Advisory の Epoch に Reviewer 配送の相関と観測 Lifecycle を追加 ([5cb9028](https://github.com/yohi/justice/commit/5cb9028b9374dc5231031a40f3e0e76c573505e4))
* GAP-05 に Reviewer 不適合報告の観測を非対称に反映 ([0913e62](https://github.com/yohi/justice/commit/0913e621b243c78c9e4b652b512ed6d2f66ac83c))
* GAP-05 に Superpowers Reviewer の Spec Compliance 報告観測を追加 ([ca6be1a](https://github.com/yohi/justice/commit/ca6be1a4342a9498de75756b579249bcafa2a096))
* inbox 購読 Lifecycle で GAP-05 の Reviewer 報告観測を Report に配線し文書を更新 ([3b0d706](https://github.com/yohi/justice/commit/3b0d7062b7796187442d86c22892beae651d38ce))
* Superpowers Reviewer 報告の Spec Compliance 判定を抽出する Pure Core を追加 ([34a161a](https://github.com/yohi/justice/commit/34a161a96d0c09939ccf32466dcd7b6687c9bb85))


### Bug Fixes

* 判定行に適合と不適合の両マークがある場合は順序を問わず AMBIGUOUS にする ([e0e8d0f](https://github.com/yohi/justice/commit/e0e8d0f718cca2bd63bedd1f4e51623fd7af12aa))
* 子 ID 衝突時の ambiguous 計上を衝突ごとに最大 1 回へ限定 ([92ec7fb](https://github.com/yohi/justice/commit/92ec7fbf96cbaa02e1cb3cf69ae7630f6a7cb907))
* 未購読時の STOPPED 遷移を無効化し DISABLED の互換を保証 ([3b97aca](https://github.com/yohi/justice/commit/3b97aca2461ab4f32bdd8ec88961709bb74c5696))
* 警告行の矛盾した判定を検出 ([08dac45](https://github.com/yohi/justice/commit/08dac4505299bb864069355fc3ed8f4f4c401242))

## [6.6.0](https://github.com/yohi/justice/compare/v6.5.0...v6.6.0) (2026-12-08)


### Features

* add model-aware prompt presets for OpenCode V2 ([d666b4c](https://github.com/yohi/justice/commit/d666b4c91ad78143b1c97926d31afa4e6469dfb8))
* Host 確認済み Identity の Model Preset を登録し、model replacement の観測を記録 ([9b707e1](https://github.com/yohi/justice/commit/9b707e122ef8e650b51e2d6134976fa19439a8b4))
* Model Manager に Model Preset の read-only 表示を追加 ([c6e90c3](https://github.com/yohi/justice/commit/c6e90c3ff537f485f6730e7509b2a7bb3dd863c7))
* Model Preset の Marker 判定と追加量計測を追加 ([f7dc5cf](https://github.com/yohi/justice/commit/f7dc5cfd9e4b80d241f6313332724fc3d8adc502))
* Model Preset の plugin option 解析を追加 ([a01d997](https://github.com/yohi/justice/commit/a01d997f9a5430ffba6b0cd504c08e4f4e526aac))
* Model Preset の一致条件から Provider ID を除外し Registry を 5 件に更新 ([e6ba277](https://github.com/yohi/justice/commit/e6ba277601387e175e2a4972c33afc2be202e736))
* Model Preset の型と Registry 検証を追加 ([f6ce3f4](https://github.com/yohi/justice/commit/f6ce3f4f81676888a0a6d7cc36d19db51e733aea))
* Model Preset の決定論的 Resolver を追加 ([fda665e](https://github.com/yohi/justice/commit/fda665e73deaae5ed00d4fce763a9024e4967ba3))
* V2 plugin に Model Preset を配線 ([1bcbb5d](https://github.com/yohi/justice/commit/1bcbb5d832a57d009c342b6b0eb3b2854f8af6c6))
* モデル別の Preset 本文を作成し、Phase 1 Permission を LIMITED_NO_WORKSPACE に更新 ([8ee15e4](https://github.com/yohi/justice/commit/8ee15e488d61a64d0734e0defd3e90a3b0f37f8d))
* 独立 context hook による Model Preset 適用を追加 ([186fb81](https://github.com/yohi/justice/commit/186fb815109212bf391363f816000127885c5500))
* 組み込み Model Preset Registry を追加 ([7d6fd6a](https://github.com/yohi/justice/commit/7d6fd6a01acfc52c0c3cc8df7bb208af1d7eec9a))


### Bug Fixes

* expose unknown disabled model preset IDs ([4bd8d7b](https://github.com/yohi/justice/commit/4bd8d7b260c50cb844236054846664f70c0aca41))

## [6.5.0](https://github.com/yohi/justice/compare/v6.4.1...v6.5.0) (2026-12-06)


### Features

* **s4:** improve model manager usability and configuration workflow ([#446](https://github.com/yohi/justice/issues/446)) ([3e00aa5](https://github.com/yohi/justice/commit/3e00aa5e32d05625c042214043adef9a6e87cfe0))
* **s4:** Model Managerの表示・初期設定・Requests/Policy管理・診断を改善 ([#446](https://github.com/yohi/justice/issues/446)) ([b77262d](https://github.com/yohi/justice/commit/b77262df08af62394fc7f87946565d42031221d3)), closes [#440](https://github.com/yohi/justice/issues/440)
* **s4:** RequestとAgent PolicyのDraft語彙と診断のkey pathを追加 ([#446](https://github.com/yohi/justice/issues/446)) ([5da63a1](https://github.com/yohi/justice/commit/5da63a13a30129ca15836c5d9a50e7b62952522e)), closes [#440](https://github.com/yohi/justice/issues/440)


### Bug Fixes

* draftの非JSON値を拒否 ([a58831a](https://github.com/yohi/justice/commit/a58831aa06f45e90eacb75d53fa0806361990fa0))
* PR [#447](https://github.com/yohi/justice/issues/447) のレビュー指摘に対応 ([7eee93e](https://github.com/yohi/justice/commit/7eee93ed57442645ebfafc618872f6767397e38b))
* PR [#447](https://github.com/yohi/justice/issues/447)のレビュー指摘に対応 ([952adbe](https://github.com/yohi/justice/commit/952adbe1a55f83138b94f84c0a04953d52e15f80))
* Request件数をDraft適用後の合成結果に一致 ([9cd8e91](https://github.com/yohi/justice/commit/9cd8e91fde363d5f6afd2a62067a65a32c6e3da1))
* S4 Model Managerレビュー指摘を修正 ([719864e](https://github.com/yohi/justice/commit/719864e5743fb184416c19207f7bffdcfb48cb61))
* **s4:** Policy確認とLink編集の境界を保持する ([f65b3f8](https://github.com/yohi/justice/commit/f65b3f8502e2bdaedf8a461fbd34f67ed47fc732))

## [6.4.1](https://github.com/yohi/justice/compare/v6.4.0...v6.4.1) (2026-12-06)


### Bug Fixes

* JSONCパーサーのバンドル依存解決を修正 ([46d547c](https://github.com/yohi/justice/commit/46d547c524d74005cb33874dbae554e56f157cb9))
* Justice V2プラグインのJSONCパーサー読み込みを修正 ([8c876ce](https://github.com/yohi/justice/commit/8c876cef537ce33f567bcae80cf9066b63a0f565))

## [6.4.0](https://github.com/yohi/justice/compare/v6.3.0...v6.4.0) (2026-12-04)


### Features

* activate S4 model configuration snapshots ([96e423a](https://github.com/yohi/justice/commit/96e423a969f7c6324b62c26405f3d11dc82f5645))
* add S4 model config schema and loader ([1d1849b](https://github.com/yohi/justice/commit/1d1849b025ee8206cd781dced0cb6fea880f3cb0))
* compile model configuration into S4 resolver input ([d7d1d5f](https://github.com/yohi/justice/commit/d7d1d5f8c0e2adc07f41d9172355c3c25f11fed9))
* resolve model aliases and configuration profiles ([741c213](https://github.com/yohi/justice/commit/741c213e9649d009eeee7f19024260934f924470))
* **s4:** add bounded configuration preview and persistence capability ([48a80ff](https://github.com/yohi/justice/commit/48a80ffc850858b35f8085693c5ef0c202578d46))
* **s4:** add model configuration, aliases and profile management ([#440](https://github.com/yohi/justice/issues/440)) ([e600b25](https://github.com/yohi/justice/commit/e600b2522596918c9eded117050b40060302a715))
* **s4:** add native TUI model manager with configuration preview ([#440](https://github.com/yohi/justice/issues/440)) ([efbfa66](https://github.com/yohi/justice/commit/efbfa66780617a2d107bb799898585625dbe435c))
* **s4:** add unified native model manager TUI ([34c1c70](https://github.com/yohi/justice/commit/34c1c700112c35b2d0699e4a2dd3fcbeb73360bc))
* **s4:** expose model manager read and preview RPC ([f0a3253](https://github.com/yohi/justice/commit/f0a325303325b652d9324a8998069da0bc0fcd24))


### Bug Fixes

* address unresolved OpenCodeReview findings ([5e2b9b6](https://github.com/yohi/justice/commit/5e2b9b6769fe86cf2f68f3087e1cfb272ab6a29b))
* Compiler検証状態をPreviewに表示 ([3d55388](https://github.com/yohi/justice/commit/3d55388bd151cb681c613503471ce85b1d13cb15))
* exclude non-catalog policy models without rejecting config ([446dc9d](https://github.com/yohi/justice/commit/446dc9dbaf5ccf8a93d8fd287fcc73521bee12e8))
* JSONCコメント後の挿入位置を検証 ([da7d10b](https://github.com/yohi/justice/commit/da7d10b6cea75e551f3b9786f5524bd806870d55))
* Model Manager RPCの応答上限とrequest順序を修正 ([8286c56](https://github.com/yohi/justice/commit/8286c567adfbbac2ca1cd400f66fe300e7117d84))
* Model Managerのfixed context判定を独立 ([8d8d1f2](https://github.com/yohi/justice/commit/8d8d1f28b6356e2f182b8c32b364c00e5b4e9c70))
* Model Managerのprofile draft表示と入力検証を修正 ([145e207](https://github.com/yohi/justice/commit/145e20774b711f9362a04dfbbc238f484a9e16ef))
* PR443のCodecovとSonarCloud失敗を修正 ([06a6930](https://github.com/yohi/justice/commit/06a6930dfe8b48ad4a4d61964adc5313ba56536b))
* RPCの旧リクエスト再登録を防止 ([c82baa7](https://github.com/yohi/justice/commit/c82baa73187c8eff4ae3e592edc37ea818ba9475))
* S4 Model ConfigのドラフトとJSONC編集を堅牢化 ([7c34af2](https://github.com/yohi/justice/commit/7c34af2891b5913b6e9f5627302cd2946b1a277a))
* **s4:** correct model manager edit-layer attributes, stale preview reuse and manual guidance paths ([d758877](https://github.com/yohi/justice/commit/d7588778331ebeed9fb705a8aadb1e6d636e698a))
* **s4:** Native カタログ照合をフィールド単位にして model ID 内の # を variant 区切りと誤認しない ([a11e66b](https://github.com/yohi/justice/commit/a11e66bfe448ef5aa1b7037dbdbe9b39c97430c9))
* **s4:** reject dangling global config directory symlinks ([b13b459](https://github.com/yohi/justice/commit/b13b459d459ba0feff504a4528496350fb7b3522))
* **s4:** supersede earlier preview tokens when a newer preview arrives ([8f08f51](https://github.com/yohi/justice/commit/8f08f51a426ac36defa65567c3e12f1732c6ed29))
* S4モデル設定のレビュー指摘を修正 ([cace26b](https://github.com/yohi/justice/commit/cace26be8645eff980863c11bfbca5cd3f86f5b1))
* **s4:** 設定ファイルの深すぎるネストを LIMIT_EXCEEDED として即時中断 ([71d81ef](https://github.com/yohi/justice/commit/71d81effc2084b1937c47bedd64d58f5d3460276))
* S4設定レイヤーのRevisionをfail-closed化 ([4ce7b57](https://github.com/yohi/justice/commit/4ce7b571e100b7b8325c6a6ac3eab4f80c811b66))
* SonarCloudの残存S2871指摘を修正 ([2691c5c](https://github.com/yohi/justice/commit/2691c5c389271da673ca848c95877ae757d64023))
* stale revision案内とAlias選択を修正 ([83cb3c9](https://github.com/yohi/justice/commit/83cb3c961dc90260e81dc3e74cf77f0b6a6848bd))
* プロファイル編集時の未定義チェーンを空で開始 ([c80390a](https://github.com/yohi/justice/commit/c80390a0a617ccd5e93a659347b095eb3a621290))

## [6.3.0](https://github.com/yohi/justice/compare/v6.2.0...v6.3.0) (2026-12-02)


### Features

* Daily Worktree Scope観測を追加 ([0467366](https://github.com/yohi/justice/commit/046736620391c0615d52d3ba00ae22c592986cef))
* Daily Worktree Scope観測を追加 ([7788468](https://github.com/yohi/justice/commit/7788468c44f53301eeacad769d79d155f1ed726b))

## [6.2.0](https://github.com/yohi/justice/compare/v6.1.0...v6.2.0) (2026-12-02)


### Features

* add native S4 advisory TUI commands ([0b30536](https://github.com/yohi/justice/commit/0b3053631d8ca5d0c2b0171cecee5a9547e932ba))
* expose S4 advisory RPC and status snapshot ([e8492c0](https://github.com/yohi/justice/commit/e8492c01574e95e765f33cc8619b78519599efa9))
* show S4 advisory commands in native TUI ([3dce790](https://github.com/yohi/justice/commit/3dce79000289e4e87add5807c07a24d88fa67d74))


### Bug Fixes

* **s4:** make context guidance publication generation-safe ([ca62fdc](https://github.com/yohi/justice/commit/ca62fdcc7f74242d51cfb3bf781a6b87d15339cb))
* **s4:** mutation採番をコントローラー共通の単調連番に変更 ([2ee7ffc](https://github.com/yohi/justice/commit/2ee7ffcee7e5427f6e127462d78fd939198df237))
* **s4:** STATUS共通文言で状態とモデル設定の時点を区別 ([ca7e3c2](https://github.com/yohi/justice/commit/ca7e3c275f17af297bbea4e8960d856c7590eac3))

## [6.1.0](https://github.com/yohi/justice/compare/v6.0.0...v6.1.0) (2026-12-01)


### Features

* **daily-advisory:** GAP-04 Task別診断とGAP-03 AC宣言診断（限定実装） ([d00ab65](https://github.com/yohi/justice/commit/d00ab6598016555948f160a2b6d9f941842a9736))
* **daily-advisory:** GAP-04にTask別の宣言情報を追加しGAP-03にAC宣言を表示する ([485b1e9](https://github.com/yohi/justice/commit/485b1e9a8b7862fa2c87b2ccf1f570a98d0a1fe2))
* **s4:** OpenCode V2へモデル案内を統合 ([d9cd8d8](https://github.com/yohi/justice/commit/d9cd8d8ecf39fcd290ec419e09ab5496bb521301))
* **s4:** R01 Protected Authority境界に期限・失効・費用条件を追加する ([dc2da35](https://github.com/yohi/justice/commit/dc2da35707a163245e0a5ba3ec877526eecee991))
* **s4:** R03手動再委譲プランとR06実行Identity相関を純粋コアで追加する ([4f59a77](https://github.com/yohi/justice/commit/4f59a77e2866fb21d73bc299cbafd4ebcf25d42b))
* **s4:** R04 Category要求でのAgent Profile責務を再整理する ([b7d5495](https://github.com/yohi/justice/commit/b7d54952d09234f24de28439c8140fe5c00f2650))
* **s4:** カテゴリ登録と決定的モデル解決を実装 ([bff930a](https://github.com/yohi/justice/commit/bff930a25764738d0bea7f37705d7fa1d5da1b9f))
* **s4:** 残余オーケストレーション R01〜R07 の評価と限定実装 ([94a50b7](https://github.com/yohi/justice/commit/94a50b786b3654f2180de9d68fae85a51c7ad7c2))
* **s4:** 複数Requestのモデル案内を同時供給 ([25e8951](https://github.com/yohi/justice/commit/25e8951db9a7ff18931156a68f9ba3f37d52f740))


### Bug Fixes

* ACチェックボックスの抽出条件を修正 ([24dbc0f](https://github.com/yohi/justice/commit/24dbc0f77d25eb12151768819b2dec0280514eef))
* AC項目抽出を構造規則に整合 ([90a4c58](https://github.com/yohi/justice/commit/90a4c58d6e731a384a8a6b5a043495bb283c7053))
* fenced見出しによるAC判定の不整合を修正 ([4eb03fb](https://github.com/yohi/justice/commit/4eb03fb109583706f4e994edb90098bf4f025f5a))
* GAP-04の空ChangeSet判定を明確化 ([1a85b10](https://github.com/yohi/justice/commit/1a85b10edfa6743c9ff75d4cbe4df7297295ef51))
* S4ネイティブモデルを不変のスナップショットにする ([a019bbe](https://github.com/yohi/justice/commit/a019bbed430e98f7b35b43f7eeccf4cb1ea856af))
* S4のVariant一致判定を厳密化 ([e4f4365](https://github.com/yohi/justice/commit/e4f43651a9f143d69f2623f48d2e258e0c55aadd))
* **s4:** 不正な識別子のガイダンス混入を防止 ([cb010ab](https://github.com/yohi/justice/commit/cb010ab91b690dbc1a2f7fc9d57ed3f5ababf7ba))
* **s4:** 公開APIに合わせて位置情報を照合 ([72e2616](https://github.com/yohi/justice/commit/72e261682379e32372999902bc4e0acbb74fa874))
* S4権限の期限と失効を厳格化 ([209e6b7](https://github.com/yohi/justice/commit/209e6b73124de61258a971c8e40446416574e146))
* インラインバッククォートをフェンスと誤認しない ([c8c0a2c](https://github.com/yohi/justice/commit/c8c0a2c5f0c5a1c0a0ad56e4c7a29197a191a5c2))
* フェンス状態遷移を共有して判定を統一 ([df92b7f](https://github.com/yohi/justice/commit/df92b7f7d4863eb06ffba270ed6cb6b7c739ba67))

## [6.0.0](https://github.com/yohi/justice/compare/v6.0.0-rc.5...v6.0.0) (2026-11-30)


### Miscellaneous Chores

* release 6.0.0 ([15cd035](https://github.com/yohi/justice/commit/15cd035db3f5c0a304a5270f7119d28e94819013))

## [6.0.0-rc.5](https://github.com/yohi/justice/compare/v6.0.0-rc.4...v6.0.0-rc.5) (2026-11-29)


### Features

* **advisory:** 初回プロンプト前のOpt-inとGAP Analysisを追加 (RC5) ([c62ce6c](https://github.com/yohi/justice/commit/c62ce6c583971d1f4655cd671ac23dd370d29021))
* **advisory:** 初回プロンプト前のOpt-inとGAP Analysisを追加 (RC5) ([f7e163c](https://github.com/yohi/justice/commit/f7e163c18c67ec9896592ff011e5a5d742eea97f)), closes [#426](https://github.com/yohi/justice/issues/426)


### Bug Fixes

* **advisory:** Session作成待機中の画面・Location変更時に遷移とONを行わない ([ba378f4](https://github.com/yohi/justice/commit/ba378f48f5f583af8cedd02f776fd61c828230c8)), closes [#426](https://github.com/yohi/justice/issues/426)
* **advisory:** ホームON後のSession排他とGAP表示のページ分割を是正 ([8eee323](https://github.com/yohi/justice/commit/8eee3238d89d04c7a2fb47ffb12023c30a6bbc71)), closes [#426](https://github.com/yohi/justice/issues/426)
* **advisory:** レビュー指摘の是正 (AC子見出し・create失敗文言・ページ予算・README) ([c40b9e7](https://github.com/yohi/justice/commit/c40b9e79dabbe3f3291d249be28406f1a8a44383)), closes [#426](https://github.com/yohi/justice/issues/426)

## [6.0.0-rc.4](https://github.com/yohi/justice/compare/v6.0.0-rc.3...v6.0.0-rc.4) (2026-11-29)


### Features

* **advisory:** Native証拠によるテスト実行判定とPlan Scope認識を追加 ([8868c6d](https://github.com/yohi/justice/commit/8868c6d966baf007e086fbe335b5a3d92b39d81d)), closes [#423](https://github.com/yohi/justice/issues/423)
* **advisory:** RC4 Native Evidence Observation（テスト実行判定とPlan Scope） ([03399c4](https://github.com/yohi/justice/commit/03399c4c1f5a4238b1e81b6275b7f3f4a3287fa4))


### Bug Fixes

* **advisory:** pytest結果行の一意性・計画readの相対パス解決・出力完全性を是正 ([0626ca9](https://github.com/yohi/justice/commit/0626ca9a1c38f64f3304df1af1ab261075e67ff9)), closes [#423](https://github.com/yohi/justice/issues/423)
* **advisory:** unittestのGREEN判定・Plan候補の一意性・Runner状態の有界化を是正 ([66bba56](https://github.com/yohi/justice/commit/66bba56d065f95edc5af29ec488588eff69da455)), closes [#423](https://github.com/yohi/justice/issues/423)
* **advisory:** 絶対パスの正規化と計画取得中のroot遅延解決を是正 ([f4fa533](https://github.com/yohi/justice/commit/f4fa533ca10b5f95267fbed6533d39c0882bacbf)), closes [#423](https://github.com/yohi/justice/issues/423)
* **advisory:** 記録できない長い計画readを観測不完全として扱う ([ecfaa66](https://github.com/yohi/justice/commit/ecfaa66884b6733a16c1281c93c949f2328a4039)), closes [#423](https://github.com/yohi/justice/issues/423)

## [6.0.0-rc.3](https://github.com/yohi/justice/compare/v6.0.0-rc.2...v6.0.0-rc.3) (2026-11-29)


### Features

* **daily-advisory:** Git取得不能の理由を固定コードで分類して表示する ([9991e9d](https://github.com/yohi/justice/commit/9991e9d88164e8d3973c9ba3edde8762f1f75a4d)), closes [#418](https://github.com/yohi/justice/issues/418)
* **daily-advisory:** Git取得不能の理由を固定コードで分類して表示する ([#418](https://github.com/yohi/justice/issues/418) 1/2) ([aa30850](https://github.com/yohi/justice/commit/aa30850e896339e87d974dad2f7638c6d42b0c6c))
* **v2:** Native TUI/RPCでDaily Advisoryの結果をLLMを介さず直接表示する ([1fac383](https://github.com/yohi/justice/commit/1fac383417916f35d072c023043560bbbea8064c)), closes [#418](https://github.com/yohi/justice/issues/418)
* **v2:** Native TUI/RPCでDaily Advisoryの結果をLLMを介さず直接表示する ([#418](https://github.com/yohi/justice/issues/418) 2/2) ([6ab6061](https://github.com/yohi/justice/commit/6ab60613762d520e15f76f70d5daff18caf856be))


### Bug Fixes

* advisory Git理由の誤分類を防止 ([e21a872](https://github.com/yohi/justice/commit/e21a8721197ff3e77a73cb8138454c89b4501fa2))
* advisoryのGit理由コードを検証 ([77bc7d0](https://github.com/yohi/justice/commit/77bc7d071dfa0e74dc14bbbd096386131ea8cb11))
* classify advisory git snapshot failures safely ([0e2846f](https://github.com/yohi/justice/commit/0e2846f1e98f1b07d287be2a8fcbbf95980cda91))
* Daily Advisoryの競合と応答境界を修正 ([3fa8f65](https://github.com/yohi/justice/commit/3fa8f65ce549c1b0f710d0dcc0d57933b0553f58))

## [6.0.0-rc.2](https://github.com/yohi/justice/compare/v6.0.0-rc.1...v6.0.0-rc.2) (2026-11-28)


### Features

* **daily-advisory:** add /justice-status|on|off|review|report commands for OpenCode V2 ([#413](https://github.com/yohi/justice/issues/413)) ([b24e204](https://github.com/yohi/justice/commit/b24e204fc260494302657d38370c5430b2366ed0))
* **daily-advisory:** add /justice-status|on|off|review|report commands for OpenCode V2 ([#413](https://github.com/yohi/justice/issues/413)) ([7447892](https://github.com/yohi/justice/commit/7447892ad53c04a589f59abce13c518e1aab2e6b))
* **daily-advisory:** add session state, git snapshot and advisory report core ([#413](https://github.com/yohi/justice/issues/413)) ([1620282](https://github.com/yohi/justice/commit/1620282ee5ad317a1f2dbc18df7d58329a16416f))
* **daily-advisory:** add session state, git snapshot and advisory report core ([#413](https://github.com/yohi/justice/issues/413)) ([9018cf2](https://github.com/yohi/justice/commit/9018cf25910cf6eb83d7d4a6c2932a605fece0ec))


### Bug Fixes

* AdvisoryのON境界でbaseline整合性を検証 ([0385ea1](https://github.com/yohi/justice/commit/0385ea149ac28ad3e83032ff19b8c6ff1e33d846))
* Advisory表示でセッション再開を抑止 ([f078316](https://github.com/yohi/justice/commit/f0783161dbea9eafa15e5a3944cf4c3de296d63d))
* AFTERフックでテスト候補を保持 ([522ec20](https://github.com/yohi/justice/commit/522ec2017987f26aa5c2a5325c53e015936c4b8c))
* Daily Advisoryのレビュー指摘を修正 ([39ea7f3](https://github.com/yohi/justice/commit/39ea7f3ddc85f2aa6245618072133727b6122383))
* Daily Advisoryの保守的判定を強化 ([cf3bac5](https://github.com/yohi/justice/commit/cf3bac516fd5162aabb5d503f99f26eea6c6c9ed))
* Daily Advisoryの分類とplan scopeを修正 ([8ade811](https://github.com/yohi/justice/commit/8ade811e62d5b5be60230c14c3f1268138e59166))
* Daily Advisoryの状態と計画仕様を整合 ([ab2a649](https://github.com/yohi/justice/commit/ab2a649b9a50a74b67a6672cc5d19de3e43d8d42))
* Daily Assurance状態をAdvisory statusへ反映 ([aaf06a5](https://github.com/yohi/justice/commit/aaf06a520ad381614ab2fa1e79cc6bfc49260e41))
* package scriptをテスト候補から除外 ([83d7638](https://github.com/yohi/justice/commit/83d763818020d210f46dccdfaa7bd89ef830332d))
* Release PleaseでV2プラグイン版を同期 ([267811a](https://github.com/yohi/justice/commit/267811a86422ade3add7aa69e20fbd5022524297))
* Sonar判定とAdvisoryカバレッジを改善 ([a8ae62c](https://github.com/yohi/justice/commit/a8ae62c5ff01b10ca1964c631b30df4cc91b0cfc))
* スコープ解析の正規表現バックトラッキングを回避 ([d0863b2](https://github.com/yohi/justice/commit/d0863b24ac96f620ea95106b9097e8fd1a13ed01))
* スナップショットの基準整合性を確認 ([8a059a1](https://github.com/yohi/justice/commit/8a059a1291b6c0684b8da19b93539b9439776e3a))
* 確認用Gitスナップショットに独立期限を設定 ([8bc4580](https://github.com/yohi/justice/commit/8bc4580411cc8ce70b2f78aa76ba8806bb7e4d6b))

## [6.0.0-rc.1](https://github.com/yohi/justice/compare/v4.0.0...v6.0.0-rc.1) (2026-11-28)


### Features

* **justice-v6:** add S1-a read-only artifact identity loader and fixtures ([#350](https://github.com/yohi/justice/issues/350)) ([23b86fd](https://github.com/yohi/justice/commit/23b86fd24f84f7260d2aaeabfa7e0cfba5d62ef6))
* **justice:** add bounded S1-d inputs and Plan snapshot ([addeabf](https://github.com/yohi/justice/commit/addeabfe222973f9ed42ca4f3b677ab20c0abded))
* **justice:** add conditional S1-d scope fallback ([7205da6](https://github.com/yohi/justice/commit/7205da619b199e885c8dd3442ba25cc1861f7628))
* **justice:** add S1-d report projection ([e3e1d6e](https://github.com/yohi/justice/commit/e3e1d6ecc568931683434556e3c3a3fde22e63a1))
* **justice:** admit pinned OpenCode v2.3.2 source offline with guarded tests ([204567a](https://github.com/yohi/justice/commit/204567a696bc68ce9c906b3a74fec1f84c816496))
* **justice:** Daily Assurance のcoordinatorとplugin配線を追加する ([1b3bfd4](https://github.com/yohi/justice/commit/1b3bfd40e43e2097e6e64c8af3cd02a30e767a1f))
* **justice:** Daily Assurance のcoordinatorとplugin配線を追加する (5/5) ([4dd95e0](https://github.com/yohi/justice/commit/4dd95e015e9f1922c42332170d96c8f057c7069b))
* **justice:** Daily Assurance のNative証拠取得を追加する ([5a0acc9](https://github.com/yohi/justice/commit/5a0acc93fb2970532157617c5a677e450e218a74))
* **justice:** Daily Assurance のNative証拠取得を追加する (2/5) ([478551d](https://github.com/yohi/justice/commit/478551de23a39b5ae93018b145c0bcb0d9854033))
* **justice:** Daily Assurance の承認済みIntent固定と検証を追加する ([a1d380f](https://github.com/yohi/justice/commit/a1d380fd89d6b02e1fc7aef0109366073d8897b5))
* **justice:** Daily Assurance の承認済みIntent固定と検証を追加する (1/5) ([4a7c103](https://github.com/yohi/justice/commit/4a7c10307becb9c46432b8fbe98c8f3f2d2b01b1))
* **justice:** Daily Assurance の読み取り専用Git ChangeSetを追加する ([abbcb2e](https://github.com/yohi/justice/commit/abbcb2ef7558a5e5d2fe1dc3395d7f52b97f0afb))
* **justice:** Daily Assurance の読み取り専用Git ChangeSetを追加する (3/5) ([ffed589](https://github.com/yohi/justice/commit/ffed5890ff3357223a88770bca0f3c587ed29aa0))
* **justice:** Daily Assurance を既存の診断経路へ接続する ([c438cd0](https://github.com/yohi/justice/commit/c438cd0759318f3e7df46f3b488056151fa65e71))
* **justice:** Daily Assurance を既存の診断経路へ接続する (4/5) ([1c99dab](https://github.com/yohi/justice/commit/1c99dab3aed1fb2310ddbe408a7b9397e0959c87))
* **justice:** expose standalone S1-d diagnostics CLI ([790a943](https://github.com/yohi/justice/commit/790a94340dd36c534acfa703f3e7e3d7a3169912))
* **justice:** format S1-d Text and JSON diagnostics ([1412620](https://github.com/yohi/justice/commit/14126200f2605038da84a202f3ac632f2f317ec3))
* **justice:** implement S1-d integrated CLI and explainable report ([694433a](https://github.com/yohi/justice/commit/694433a3976da3450dbe012264ce2501448d4d31))
* **justice:** orchestrate S1-a–c READ_ONLY diagnostics ([9837995](https://github.com/yohi/justice/commit/98379953c6caf37442711020744c9e873083c67e))
* **justice:** S3-b durable Decision/Lifecycle recovery (Tasks 1–6) ([b27853d](https://github.com/yohi/justice/commit/b27853d919be5a113a690faf92e5f6bbc82d3b22))
* **opencode:** add V2 server plugin entry (H3 TDD, local) ([c9d3c2d](https://github.com/yohi/justice/commit/c9d3c2d646cf8aacce7cfdd352f123b06493efde))
* **opencode:** add V2 server plugin entry for OpenCode v2.3.2 (S5 H3 limited TDD) ([896acee](https://github.com/yohi/justice/commit/896acee25323c0e5b6dc97e0dd936efff1b9e434))
* **release:** prepare v6.0.0-rc.1 release candidate channel ([bb969ee](https://github.com/yohi/justice/commit/bb969ee8f1c1cad7e7bb5df77e5cd76baef20d74))
* **release:** select release version via Release PR labels ([07af659](https://github.com/yohi/justice/commit/07af659f77e9b20fe0ec5d47e5e860fe7f9b50c3))
* **release:** v6.0.0-rc.1 release candidate readiness ([a9fe0dc](https://github.com/yohi/justice/commit/a9fe0dc57e1770a41eaa2a0b02e554627159856a))
* S1-a 受入検証計画の完了と証拠レポートの追加 ([76982f7](https://github.com/yohi/justice/commit/76982f7b7b79296132e72899e74ff8161f96c71c))
* **s1b:** bind evidence and assess AC reference presence ([f84f8be](https://github.com/yohi/justice/commit/f84f8be1154e0ede447c35a6a5497ffa37d0c431))
* **s1b:** define typed evidence contract and atomic validation ([702c85f](https://github.com/yohi/justice/commit/702c85f964ae033ca581e2abcf1397db310da9a0))
* **s1b:** implement typed evidence binder for S1-a identity candidates ([678db1f](https://github.com/yohi/justice/commit/678db1f820c0857db56120f9db272f33e07bf982))
* **s1b:** validate S1-a comparison candidate ([ca25bc3](https://github.com/yohi/justice/commit/ca25bc33fefb0d1608e2069c529f658c93f39928))
* **s1c:** add bounded path comparison contract ([a125e38](https://github.com/yohi/justice/commit/a125e385d2fd51db0d930f931fe120b3b3389df5))
* **s1c:** compose scope and evidence diagnostics ([46e2c0e](https://github.com/yohi/justice/commit/46e2c0e38c5e3ac952fe2a674cac2f395ca5e96c))
* **s1c:** extract unambiguous task scope from plan ([092b397](https://github.com/yohi/justice/commit/092b3973ae5f3d2b19a727c7b65de50bb98c678e))
* **s1c:** implement bounded deviation rules core and acceptance fixtures ([da4b625](https://github.com/yohi/justice/commit/da4b625ead4c6764d32a19831f6bcc5af3d93e3f))
* **s2b:** bridge frozen TaskIntent to S1-d offline ([2208d24](https://github.com/yohi/justice/commit/2208d2434e46d4679b32f1166211feb1072c33e0))
* **s2b:** bridge frozen TaskIntent to S1-d offline ([a248a62](https://github.com/yohi/justice/commit/a248a62d139a66e67e320b7969465d04aa3def9e))
* **s2b:** project bounded Evidence with partial status ([899aa54](https://github.com/yohi/justice/commit/899aa54d4d5b8084b66d88d0795b66217c332ae7))
* **s2b:** project bounded Evidence with partial status ([882256d](https://github.com/yohi/justice/commit/882256d81efb21ea6185663e95dce42fbabaaec0))
* **s2b:** validate saved v2.2.5 API inputs ([c015068](https://github.com/yohi/justice/commit/c0150686f009943ca7f373c6a9ef00334df6ad2c))
* **s2b:** validate saved v2.2.5 API inputs ([0d886a5](https://github.com/yohi/justice/commit/0d886a5a98b87cd142ee088462a1b89d288c1055))
* S3-b 正式完了証拠の共通読取判定を追加 ([c1cc0ee](https://github.com/yohi/justice/commit/c1cc0ee8fc2cf7d40f9b160c54b791b4951bea76)), closes [#356](https://github.com/yohi/justice/issues/356)


### Bug Fixes

* blocked Acceptanceの再評価を安全化 ([b6cd4df](https://github.com/yohi/justice/commit/b6cd4df852bd1740ca8461c322a0587cc6ab2414))
* blocked判定と旧Decisionの復元を修正 ([5ae5e0e](https://github.com/yohi/justice/commit/5ae5e0ea5276a6b52ddb8d8038df9ce4e7ad150b))
* CIテスト前にnative providerをビルド ([d6ae14a](https://github.com/yohi/justice/commit/d6ae14a832efebbc79f29d026a2358c8ac260d93))
* CIワークフローの権限を最小化 ([2c7c2f5](https://github.com/yohi/justice/commit/2c7c2f5427107eb0e93e16c57d0b8a2196ca2086))
* Daily Bindingの再検証を堅牢化 ([0af6a95](https://github.com/yohi/justice/commit/0af6a954892e39df69fa0362885835d7615077f3))
* **daily:** bind skill delivery to approved session ([996f418](https://github.com/yohi/justice/commit/996f4185519fd6eb1dc95cb2adc5139f1186911e)), closes [#401](https://github.com/yohi/justice/issues/401)
* **daily:** handle normalized skill tool content ([5848f24](https://github.com/yohi/justice/commit/5848f2400ce0baf6c3b1c81d779a130c5df29ec6)), closes [#401](https://github.com/yohi/justice/issues/401)
* **daily:** Native API の Basic 認証を OpenCode 2.3.2 契約に適合させる ([d25b58b](https://github.com/yohi/justice/commit/d25b58bc86d6d23b23c13bc1676c87499ded0c23))
* **daily:** Native API の Basic 認証を OpenCode 2.3.2 契約に適合させる ([19ab344](https://github.com/yohi/justice/commit/19ab344ff8c57786d2a9b16b49c779c9160a4506)), closes [#401](https://github.com/yohi/justice/issues/401)
* **daily:** Skill 接続を skill ツール結果の配信境界へ移す ([#401](https://github.com/yohi/justice/issues/401)) ([cb74d54](https://github.com/yohi/justice/commit/cb74d542861f9ccf93c438e714660c2db836676a))
* **daily:** Skill 接続を transform から skill ツール結果の配信境界へ移す ([609cc7f](https://github.com/yohi/justice/commit/609cc7fd345d0af2387fd3bfca34d301624b0be0)), closes [#401](https://github.com/yohi/justice/issues/401)
* **daily:** support OpenCode loopback no-proxy defaults ([b390fc6](https://github.com/yohi/justice/commit/b390fc61aeb84241713b65614d7a2129fef97b5a))
* **daily:** support OpenCode loopback no-proxy defaults ([5b8610e](https://github.com/yohi/justice/commit/5b8610eac4e0d65c62468bb5777bcbeb14681247)), closes [#401](https://github.com/yohi/justice/issues/401)
* GateなしのAcceptance受理を拒否 ([39db33e](https://github.com/yohi/justice/commit/39db33e81ca5699f1508129b449925db59aa106a))
* **justice-v6-s1a:** preserve observed mismatches across incomplete references ([#350](https://github.com/yohi/justice/issues/350)) ([9df9719](https://github.com/yohi/justice/commit/9df971900a5fab86ebfb686e852169b4656a3b73))
* **justice:** address S1-d report review findings ([1ddad06](https://github.com/yohi/justice/commit/1ddad06ef0c0c29234e73afd39cf86bb08a5a360))
* **justice:** admit current completed review correlation ([b212eb1](https://github.com/yohi/justice/commit/b212eb1065d3823d2e4c85f20386e64aa34d0bba))
* **justice:** advance finalization only from gate-agreeing accepted decisions ([2396af2](https://github.com/yohi/justice/commit/2396af218ff2557f3b91644068e4e44ae716eaf1))
* **justice:** associate captured S1-d Plan snapshots ([409c730](https://github.com/yohi/justice/commit/409c730ed152dd867ff45ca11d1b0d873c6a51f9))
* **justice:** keep missing advisory evidence as formal rework ([e4ab1d2](https://github.com/yohi/justice/commit/e4ab1d2190094191347d613999d154530ff593bc))
* **justice:** keep observed gate failures when other evidence is unproven ([85509ee](https://github.com/yohi/justice/commit/85509eeaf0e135645451c6f342324615748e891a))
* **justice:** persist and validate round-safe decisions ([764fe8b](https://github.com/yohi/justice/commit/764fe8be4fe5505eda2132902444cf49bf034020))
* **justice:** persist minimal execution call attribution ([25e6121](https://github.com/yohi/justice/commit/25e6121143ef36d32ee6843e7dc412f0abe78f9f))
* **justice:** redact S1-d paths before control escaping ([f737683](https://github.com/yohi/justice/commit/f7376835d06aefbed2cc11afd20f27ba56ddd2d9))
* **justice:** reject mismatched observed review execution before staging ([1aefe7b](https://github.com/yohi/justice/commit/1aefe7b996f67472d21d5ef00a123182395f0445))
* **justice:** restore plan progress only from round-safe accepted decisions ([fc758d9](https://github.com/yohi/justice/commit/fc758d9696023b744f904e136999ccba1a7a4c3d))
* **justice:** S3-a F-001 現在のReview Correlationを確証してからGate判定 ([1776c56](https://github.com/yohi/justice/commit/1776c56f0195563336bdbb7d350344b3ab556656))
* **justice:** S3-a F-002 実行Evidenceの帰属を永続Bindingで確証 ([dd62b1c](https://github.com/yohi/justice/commit/dd62b1ce94c87d64638e1444143f85a1a6e348b5))
* **justice:** S3-a F-003 Round付きDecisionの生成・保存・検証 ([a8e54fb](https://github.com/yohi/justice/commit/a8e54fb15919d9ee2c5c8b1ef3ffc4cb829f33c2))
* **opencode:** make V2 server types NodeNext-consumable (H3 TDD, local) ([ca29b43](https://github.com/yohi/justice/commit/ca29b43a88d9dd1e4de491b61e3058319ffed753))
* **release:** correct guard execution and label lifecycle guidance ([297c00e](https://github.com/yohi/justice/commit/297c00ea81c7c04a01bf4bc8bffd83c446d13e90))
* **release:** harden tag and export parsing, tighten recovery guidance ([c3b2374](https://github.com/yohi/justice/commit/c3b2374dcde1dcb6807bb4c23f7b8de99f0b0d7c))
* review完了判定でログ整合性を確認 ([8ba5ae1](https://github.com/yohi/justice/commit/8ba5ae1557d52836e1bcf1dd9dbfdbc0c61bd324))
* S1-a CLIエントリ判定の例外安全性を確保 ([708936d](https://github.com/yohi/justice/commit/708936d75b4951eef429dd62f0ae875e5901b5be))
* S1-a識別子順序とCLIリンク起動を修正 ([e9813f5](https://github.com/yohi/justice/commit/e9813f5df13dc4922f5ba5ab190c3e8a19814637))
* S1-cの厳密キー検証を修正 ([4bad21e](https://github.com/yohi/justice/commit/4bad21ea7c79b43acae22423ea135279fff4577b))
* S1-cの診断分類とPolicy境界を修正 ([021d42a](https://github.com/yohi/justice/commit/021d42a1277efa6050d8c8ab42f535118a206cdc))
* S1-cポリシー境界と認可記述を修正 ([bd1212f](https://github.com/yohi/justice/commit/bd1212fc8b073f8f450b238ef55487e59ba6151d))
* S1-cレビュー指摘を修正 ([ecde467](https://github.com/yohi/justice/commit/ecde4671557d71794f9b510f60db103b559af3b9))
* S1-c計画と評価処理の指摘を反映 ([4185f19](https://github.com/yohi/justice/commit/4185f19bac8c5d2c314ebe620dfbe64a7f61055f))
* S1-d Text診断情報の表示を補完 ([2d7956e](https://github.com/yohi/justice/commit/2d7956e81b1c4a525b0facd5124622b03bfa8d3e))
* S1-dレポートの順序を決定的にする ([0888429](https://github.com/yohi/justice/commit/0888429ff6fef9378423192b9c098e0b526850fe))
* **s1b:** bound evidence iteration and snapshot fields ([211bfd2](https://github.com/yohi/justice/commit/211bfd2be91149b9bb082b268dc0b94b3c9ba9b2))
* **s1b:** compare task revision only for selected task ([008b28f](https://github.com/yohi/justice/commit/008b28f84024dfe1df65c2b29b1ab2ebdfe99739))
* **s1b:** 基線検査の件数上限と重複判定を修正 ([6228356](https://github.com/yohi/justice/commit/622835623be10111867d892ec1e1e00cddcaf31f))
* **s1b:** 基線配列の検証を一貫化 ([5a85a68](https://github.com/yohi/justice/commit/5a85a687feba1e4a841a8374b1650863a2166249))
* **s1b:** 欠陥分類と基線キー検証を修正 ([3281e82](https://github.com/yohi/justice/commit/3281e82ba55fd41451552a4fa36747e182179b97))
* **s1c:** harden ChangeSet validation, independent diagnostics, CRLF limits ([8ac7f73](https://github.com/yohi/justice/commit/8ac7f730d0a7a9c02364732e6da4102ab2bd15ba))
* **s2b:** accept null cursor.previous and cursor.next in page responses ([ced2449](https://github.com/yohi/justice/commit/ced2449c1b5fc959da66fe98089bfaf5f6352699))
* S3-b Lifecycle確定のReadback確認後にのみdecidedを返す ([b8fb462](https://github.com/yohi/justice/commit/b8fb4625d856fb07b79718b9766279d8614b0d40)), closes [#356](https://github.com/yohi/justice/issues/356)
* S3-b Plan ProgressにDurableなTask Lifecycle acceptedを必須化 ([2c54fba](https://github.com/yohi/justice/commit/2c54fba4480fb9a009086890f9a4e696310f71a8)), closes [#356](https://github.com/yohi/justice/issues/356)
* S3-b Staged Restart RecoveryをDurable履歴からのIdentity再証明に変更 ([bfbedf9](https://github.com/yohi/justice/commit/bfbedf97d465f5e88978bc8cdf2e1ab3c191deb6)), closes [#356](https://github.com/yohi/justice/issues/356)
* S3-b terminalizedとAuthorization releaseをDurable Lifecycle証拠に限定 ([072f54b](https://github.com/yohi/justice/commit/072f54b329af7e9d018e0c3d7d3b855023cd0960)), closes [#356](https://github.com/yohi/justice/issues/356)
* Session不一致時に日次保証のGitスコープを無効化 ([35daf2a](https://github.com/yohi/justice/commit/35daf2ae3cf2a0a8319cdba4621ef44b288b5111))
* setup-bun actionをSHAで固定 ([16e1d33](https://github.com/yohi/justice/commit/16e1d3310f071a68cb5eb4535a51416338d3ba9f))
* SonarCloud指摘を修正 ([4bcf80b](https://github.com/yohi/justice/commit/4bcf80b335627675cb07aa847bf8018bfd1a9847))
* use current writer identity for recovered review dispatch ([3c2b5a3](https://github.com/yohi/justice/commit/3c2b5a3f38f4440a622b8ee53705f5a6193518f1))
* use current writer identity for recovered review dispatch ([7f19863](https://github.com/yohi/justice/commit/7f1986372368f6035d4274e9b6bd988697e2d4d5))
* ネイティブ証拠境界の不確実性を補強 ([e2a2add](https://github.com/yohi/justice/commit/e2a2add34abe7760802c8ec5dc15ca885af1db0f))
* レビューartifact復旧時のstagingとwriter IDを修正 ([0a73fdb](https://github.com/yohi/justice/commit/0a73fdbabc7af8bc2e9f937c4e0ecbaef70fdef2))
* レビュー相関関数の古い参照を修正 ([8a0097e](https://github.com/yohi/justice/commit/8a0097ef308be0cfd0c199e61f4c1a8adf636540))
* 日次changeset取得のGit検証を堅牢化 ([e917205](https://github.com/yohi/justice/commit/e9172050c8f90bc8f12f079e14a6281ccaeaff81))
* 日次保証の境界判定とセットアップ失敗を修正 ([53dd9e1](https://github.com/yohi/justice/commit/53dd9e1ae76906ef81c14765eb901aeb9fdb2b6a))
* 決定記録とレビュー実行の検証を強化 ([aaba468](https://github.com/yohi/justice/commit/aaba4680899b9ae767f97002e8c96aed1a79a70a))
* 無効Intentのscope情報を投影しない ([35dde1c](https://github.com/yohi/justice/commit/35dde1c0bb59dab4914bad3e127a69e9667dc1fb))
* 疎配列のS1-a基線を拒否 ([0d91ed3](https://github.com/yohi/justice/commit/0d91ed3b4a87d4346b11fab1f97505a5c6b483e8))
* 疎配列のS1-a基線を拒否 ([a1e5add](https://github.com/yohi/justice/commit/a1e5add8978641f24a444c43482343d306b94047))
* 競合するfailure stagingの復旧を抑止 ([80ad951](https://github.com/yohi/justice/commit/80ad951000140b0f5062a2d8f45f67902162bb74))
* 統合テストのタイムアウトを延長 ([5586fb9](https://github.com/yohi/justice/commit/5586fb908d9b3b79646bd9c510c2165382443677))
* 評価記録と実行証跡の整合性を修正 ([a2ed8b8](https://github.com/yohi/justice/commit/a2ed8b841e40eb0b1ad04c611f37f1ee37bc024e))
* 読込整合性違反時の進捗更新を防止 ([2bd6517](https://github.com/yohi/justice/commit/2bd6517dbf14c6139cd7f50796705469f3006925))


### Performance Improvements

* **justice:** index evidence refs once per execution admission ([288b47d](https://github.com/yohi/justice/commit/288b47d14aea4debdb448870a11bea56f476d7ce))

## [4.0.0](https://github.com/yohi/justice/compare/v3.0.0...v4.0.0) (2026-09-27)


### Features

* accepted decision後だけplan progressを更新 ([825a4bb](https://github.com/yohi/justice/commit/825a4bb0e95c831194190ad09328e622f7985321))
* accepted decision後だけplan progressを更新 ([1290efe](https://github.com/yohi/justice/commit/1290efe9b6ab8afa0b3bebe435aff124a0c08c95))
* controller configuration assuranceを定義 ([0936cf7](https://github.com/yohi/justice/commit/0936cf720b6537ba36118feb5cc1e619657975e7))
* controller configuration assuranceを定義 ([d3e6ae5](https://github.com/yohi/justice/commit/d3e6ae57a7c45dffc1843ebc549eb686b56faa3b))
* controller configuration assuranceを定義 ([6300382](https://github.com/yohi/justice/commit/630038293d4f6dfdc56667b16f68f3e28619cf61))
* controller configuration doctorをhost resolved configへ接続 ([f44d252](https://github.com/yohi/justice/commit/f44d2524dfc734fdb887220126dbd2c7f1552571))
* controller configuration doctorをhost resolved configへ接続 ([6b10b91](https://github.com/yohi/justice/commit/6b10b915ed9823cbe5fde9ec1e2d86b06e7f4163))
* doctorでhost resolved configを検査 ([253c204](https://github.com/yohi/justice/commit/253c204c691d91a7841c118149f52a997dc6cf21))
* execution roleをsp categoryへ完全対応 ([18d3d78](https://github.com/yohi/justice/commit/18d3d78c460e9aadcbd127ffb19d955131dd274f))
* Final Gateをplan scopeで評価 ([58d93d9](https://github.com/yohi/justice/commit/58d93d95d2b7e609b5fa8833f3c717b047ace34c))
* Justice コマンドの自動登録ロジックを追加 ([277108c](https://github.com/yohi/justice/commit/277108c4afe210689baeef3dcef2b2da4095dfdc))
* Justice スラッシュコマンドを自動登録 ([4c486b5](https://github.com/yohi/justice/commit/4c486b51866c84418b3eb35aec04584410f067e3))
* lifecycle observationをruntimeへ接続 ([e8d5a66](https://github.com/yohi/justice/commit/e8d5a66023124c52a6afc7225ec76860efbb8b49))
* lifecycle observationをruntimeへ接続 ([4e3cb70](https://github.com/yohi/justice/commit/4e3cb70e5ac491727e949c7f90e0fc844bccfd06))
* lifecycle replayをidempotentに処理 ([f8fca44](https://github.com/yohi/justice/commit/f8fca445ea2f2976f1e606678f77fbf031119d21))
* lifecycle replayをidempotentに処理 ([dc5f3f7](https://github.com/yohi/justice/commit/dc5f3f71f491569eaca7e064a11c650b0a50d81a))
* Linux review artifact providerを追加 ([9fdd711](https://github.com/yohi/justice/commit/9fdd711477f318295b0529c3d12bbbdf9178816b))
* node-file-system に review artifact reservation capability を配線 ([2a9cd45](https://github.com/yohi/justice/commit/2a9cd45d16f069d8b6f498688628893f44dc2890))
* node-file-system に review artifact reservation capability を配線 ([e88131f](https://github.com/yohi/justice/commit/e88131fafb8ec207b65ec1b2e80437d914673da3))
* OpenCode プラグインに config フックを追加 ([b37eded](https://github.com/yohi/justice/commit/b37eded647c3bd958de2d468ab4a5070bd87724c))
* plan authorizationのcancelを追加 ([0ab899c](https://github.com/yohi/justice/commit/0ab899c5d970698a30b414860f6ba71e8732fce0))
* plan authorizationのcancelを追加 ([14dfd8e](https://github.com/yohi/justice/commit/14dfd8ecb8febf2051befe7ab0d2ee7cda3322d6))
* plan authorizationをdurable bindingへ移行 ([8fd1cf6](https://github.com/yohi/justice/commit/8fd1cf629fc273e02fd168846cf88acafd2ebe31))
* plan authorizationをdurable bindingへ置換 ([0cd7993](https://github.com/yohi/justice/commit/0cd799354aa65802adfdac94e01bacf32b2b34fd))
* review child bindingをdurableに記録 ([5a69bd6](https://github.com/yohi/justice/commit/5a69bd63db392fd2b7c2f01b73afe9530c2528ce))
* review child bindingをdurableに記録 ([69d8cdc](https://github.com/yohi/justice/commit/69d8cdcfccde586358f2a421efc59bf7754f8623))
* **routing:** add execution role classifier and update CategoryClassifier delegation ([f5e145a](https://github.com/yohi/justice/commit/f5e145afdee47761d0057a6f157f2b311140a170))
* **routing:** add execution role classifier and update CategoryClassifier delegation ([1b2ce87](https://github.com/yohi/justice/commit/1b2ce8738524b5815c9b30d4239075c1215d0761))
* **routing:** add routing decision types and factories ([512c26f](https://github.com/yohi/justice/commit/512c26f191150ae61b615fbbed38f1331c59d6f3))
* **routing:** add routing decision types and factories ([e42ac91](https://github.com/yohi/justice/commit/e42ac91c3641ee072a933c168ac333165dd36c18))
* **routing:** add WorkflowRouter and restructure AgentRouter for controller routing ([9e22aeb](https://github.com/yohi/justice/commit/9e22aeb756cc1ce45b53cb410e0f3ef274529585))
* **routing:** add WorkflowRouter and restructure AgentRouter for controller routing ([de1cd5d](https://github.com/yohi/justice/commit/de1cd5d1e38791aa3957167c2e6df95d3c1c1d10))
* **routing:** normalize task payload to category-only OMO wire format and finalize routing core integration ([d6dfe6e](https://github.com/yohi/justice/commit/d6dfe6e3309863a5193d8d68ee4c655153ef3d95))
* **routing:** normalize task payload to category-only OMO wire format and finalize routing core integration ([312e443](https://github.com/yohi/justice/commit/312e4434deee5ef3b9e781216ab5417b8b99fff0))
* **routing:** OMOカテゴリーマッパーを追加 ([68a4615](https://github.com/yohi/justice/commit/68a4615589c7656346c8560d469a2c96ddd94f7b))
* **routing:** TaskPackagerをcategory-only出力へ正規化 ([3c241e7](https://github.com/yohi/justice/commit/3c241e77952cc62011a2e9dbdbdc4fbfc8d18a9c))
* **routing:** WorkflowRouterでworkflowからControllerを解決 ([408f919](https://github.com/yohi/justice/commit/408f919a055aca9ffd77be57461f6e7246329ad8))
* **routing:** ルーティング決定型とfactoryを追加 ([981c948](https://github.com/yohi/justice/commit/981c9488c1b1bd0f71e4ac12781d4aa7b0578a0d))
* **routing:** 実行ロール分類器を追加 ([899a9b2](https://github.com/yohi/justice/commit/899a9b23878e6e0414113ac806587b459c3c553a))
* semantic control plane phase 1 ([43583f4](https://github.com/yohi/justice/commit/43583f497664d92111a1f7880c87a8d16bc814b7))
* semantic plan fingerprintとcanonical snapshotを追加 ([fcc24c5](https://github.com/yohi/justice/commit/fcc24c582cde45976e2eeca592626c07f87ddc18))
* semantic plan fingerprintとcanonical snapshotを追加 ([ab91f90](https://github.com/yohi/justice/commit/ab91f907039fae4368effca5d0ffc0b4e3c3d42c))
* Task 3.4 review dispatch と PreToolUse claim protocol を実装 ([540a664](https://github.com/yohi/justice/commit/540a664859e30128cfa41a4c3bb9558a6b781715))
* Task 3.4 review dispatch と PreToolUse claim protocol を実装 ([a8d3da2](https://github.com/yohi/justice/commit/a8d3da23bd56d392fa3cfe19808fd04815c4ff1e))
* Task 3.4 残りの review dispatch 指摘を修正 ([4e43284](https://github.com/yohi/justice/commit/4e43284475731d1023e485bf7aa2b45339ccbd41))
* Task 3.4 残りの review dispatch 指摘を修正 ([8a5e7a5](https://github.com/yohi/justice/commit/8a5e7a5dd4144ba2b0d5349e0cafc76b06694df6))
* Task 3.6 durable review completion and cleanup protocol ([55892b0](https://github.com/yohi/justice/commit/55892b00a39f5e8537944ee67964d6e8484158b7))
* Task 3.6 レビュー成果物の一回限り消費と durable 完了プロトコルを実装 ([3755c70](https://github.com/yohi/justice/commit/3755c7083143e1a813de09cc72437fb4eae1f138))
* task/planスコープGate評価を追加 ([9e71774](https://github.com/yohi/justice/commit/9e71774fa483bc8b0d8dea3791d41d349d7b1107))


### Bug Fixes

* child session correlation spikeのレビュー指摘を修正 ([5bb494f](https://github.com/yohi/justice/commit/5bb494f57eacf652e63319f8e51409b77a6a2134))
* child-session correlationスパイクの照合と応答形式を修正 ([35c4d32](https://github.com/yohi/justice/commit/35c4d3235b2f50112cd7f97b54a8fa011f9c86cf))
* CIでのnative artifactリンクを安定化 ([20ccf3a](https://github.com/yohi/justice/commit/20ccf3a4474123db6e77662faf343512536593a7))
* CIにOpenCode CLIとビルド手順を追加 ([7d340c9](https://github.com/yohi/justice/commit/7d340c9f3add5dfd8c8a7e9a60de6fdae1552d15))
* CIにOpenCode CLIとビルド手順を追加 ([b8a3915](https://github.com/yohi/justice/commit/b8a391528ed4523d24a1164d34f888fb00a5f562))
* CIのOpenCodeバージョンを受け入れテストに合わせる ([ac5d5c1](https://github.com/yohi/justice/commit/ac5d5c1af5ea5090301125e100b56c4f3dc9bf3d))
* CIのRustネイティブビルドを安定化 ([090848c](https://github.com/yohi/justice/commit/090848c3641996c503bea1e05c6554172ed40252))
* CodecovとSonarCloudの指摘を是正 ([eac0172](https://github.com/yohi/justice/commit/eac01721ec477fec0b614effdeddaf58208d7394))
* controller assessment precedenceを整合 ([e7c5b05](https://github.com/yohi/justice/commit/e7c5b056f1ef7ae5d2ee9a28509ae96d67f934c7))
* controller configuration invariantを強制 ([94e5ce4](https://github.com/yohi/justice/commit/94e5ce486416f8a7795c81e9695b40873fdc935f))
* controller設定診断の理由を分離 ([b4f8e89](https://github.com/yohi/justice/commit/b4f8e89a60c0ee1c5384d999581a1724acf92d70))
* **core:** extractPackageNameのサブパス付きspecifierの重複排除を修正 ([8114f54](https://github.com/yohi/justice/commit/8114f545219d21f9238cc06fb25c9f71e4540a32))
* **core:** hasJusticeSpecifierInRawPluginArrayの誤検知とブロックコメント連結を修正 ([6083ce9](https://github.com/yohi/justice/commit/6083ce9e47baf59da7cfb192e324b1b27deba215))
* **core:** isJusticeSpecifierの部分文字列マッチによる誤検知を修正 ([9593eb7](https://github.com/yohi/justice/commit/9593eb7aee71683c0fb5fb9647519de684a92462))
* **core:** isJusticeSpecifierの部分文字列マッチによる誤検知を修正 ([88a860c](https://github.com/yohi/justice/commit/88a860c135350e3d64da376ad6a27a482edf4237))
* **core:** justice_not_found_in_configのsourceを"merged"に修正 ([90a58a4](https://github.com/yohi/justice/commit/90a58a4d0672ffbeead9af9625e7458898b05c76))
* **core:** SonarCloud指摘を修正 ([e0c8b71](https://github.com/yohi/justice/commit/e0c8b7192f133be28eeb0f6de39fb974a3bb25da))
* **core:** stripCommentsの行コメント除去時の改行重複を修正 ([faec3c9](https://github.com/yohi/justice/commit/faec3c9bfc4b6739794857f284c89b7dc96b57f2))
* delegated execution bindingの永続化を修正 ([7ee0b38](https://github.com/yohi/justice/commit/7ee0b38a7751b403c97b6e8301f54c3f0e6252a1))
* Dev Containerの既定ユーザーを非rootに戻す ([171bbb2](https://github.com/yohi/justice/commit/171bbb28e976516151942eff05e8daf15bae5f43))
* doctor統合テストの実効設定fixtureを補完 ([4e4e8ed](https://github.com/yohi/justice/commit/4e4e8edeb10c3fe4d1d8eb991fa23329831a75f5))
* doctor診断の認証情報をredact ([c1dcf74](https://github.com/yohi/justice/commit/c1dcf74be97176b773adc527af6bb8761607ef92))
* ExecutionRoleClassifierの分類優先順位を設計に整合 ([3dd2bf7](https://github.com/yohi/justice/commit/3dd2bf734d8e219ab639c5a8ac831f064d509197))
* ExecutionRoleClassifierの分類優先順位を設計に整合 ([3bbbcf0](https://github.com/yohi/justice/commit/3bbbcf05dd9e6fc153e105fb09aa9640be455d3e))
* Feature/migrate superpower docs to spec ([22accce](https://github.com/yohi/justice/commit/22accceee220589fc9eb3a9741740c29647156ad))
* Feature/plan authorization handoff ([e39ed14](https://github.com/yohi/justice/commit/e39ed1404b501dbbf68b78e29542178c149d49c1))
* Final Review再開を直列化・復旧 ([bfea227](https://github.com/yohi/justice/commit/bfea2270f2802d57f77d46d439425a07c47d7f3f))
* lifecycle projection の識別境界を修正 ([891c43d](https://github.com/yohi/justice/commit/891c43d04eb45379bb65016a263f665dc51dbf19))
* lifecycle レコードの redaction 漏れを修正 ([9a8e42b](https://github.com/yohi/justice/commit/9a8e42b6a5337d39830c228b3d68287ee5a1c078))
* lifecycle状態の認証スコープを修正 ([e3ebcad](https://github.com/yohi/justice/commit/e3ebcad8b115080083220622d443238c5f14da68))
* Linux probeとDev Containerの権限を修正 ([16ba074](https://github.com/yohi/justice/commit/16ba074fc4b4de95abac53f62576ff11cb11332a))
* Linux review artifact providerのCI失敗を修正 ([498ba87](https://github.com/yohi/justice/commit/498ba87ddc991a79a38cb276cc0cea1a5d3fe02d))
* OpenCodeの1.18系列内でCI互換性を検証 ([bed0699](https://github.com/yohi/justice/commit/bed069942df8f6a2793f8b138f638d4aa7eac9c1))
* PlanBridgeでsp-*カテゴリをcompletion inputでも保持 ([a1100bc](https://github.com/yohi/justice/commit/a1100bc58301cedf193a1898cba7065c6947b9ea))
* planスコープの認証lookupを配線 ([edf0437](https://github.com/yohi/justice/commit/edf04370fb13d04f2b543da9e4bc94bd1962a42f))
* post tool use order and review delivery ([d918f85](https://github.com/yohi/justice/commit/d918f85647e5f4d7c7821b92fd2baf69a1e37b0d))
* PostToolUseの順序とレビュー指示配送を修正 ([9416648](https://github.com/yohi/justice/commit/94166480a3a804ed7e37ca013aeb9c419d0a3096))
* PreToolUseで認可バインディングを再検証 ([b988246](https://github.com/yohi/justice/commit/b9882462626f25e1463d0bd554afa8ac98364c2f))
* release-pleaseのバージョン逆行を防止 ([3c406d3](https://github.com/yohi/justice/commit/3c406d3dec343f8c12edbf578ea2aa7593fe4205))
* release-pleaseのバージョン逆行を防止 ([987e3ba](https://github.com/yohi/justice/commit/987e3ba820d2f261137b451fa53129edd15f9ad3))
* review artifactの衝突処理と検証を修正 ([a56591e](https://github.com/yohi/justice/commit/a56591e4d636768dcc9e1ec34c63401c9f20e8af))
* review artifact予約の失敗時cleanupを追加 ([6501874](https://github.com/yohi/justice/commit/650187469efc6d2c2d1f65e9ffdac279835055f7))
* review directiveのadvisory失敗時も保持を保証 ([22b7ede](https://github.com/yohi/justice/commit/22b7ede5339d4117f5acf43b7700637e359e7a02))
* review dispatchの復旧と整合性判定を修正 ([d7d7542](https://github.com/yohi/justice/commit/d7d7542e5b8f56023d7b0af9bca7c1874c70236b))
* review findingsを修正 - Linux review artifact provider probe ([f5accaf](https://github.com/yohi/justice/commit/f5accafe1c74e7757cc8d73955c1cdb9398e5282))
* review taskを実装観測から分離 ([19f1f40](https://github.com/yohi/justice/commit/19f1f40b48aa5f3093f897b20bd5316f0894b6f3))
* **routing:** deepとarchitectureの実行ロール分類を追加 ([132cefd](https://github.com/yohi/justice/commit/132cefdef631a77957efbeec3094c310e99c96d6))
* **routing:** guard unknown execution roles ([b0d9949](https://github.com/yohi/justice/commit/b0d994911e710dec4d207b200e3d498ee5f4bf61))
* **routing:** TaskPackagerの配列aliasを防止 ([579a94e](https://github.com/yohi/justice/commit/579a94e077b0cab3a3f8c2e5e4b0535a805f2284))
* **routing:** WorkflowRouterのController解決とprototype保護を修正 ([61b523f](https://github.com/yohi/justice/commit/61b523f38bae3ee0257e7df0175824c2bb0f78b5))
* **routing:** マージ競合とカテゴリーワイヤー契約を解消 ([679f749](https://github.com/yohi/justice/commit/679f7493aa1eb4e9f993886b5db802ff25eae8bd))
* **routing:** 実行ロール分類器の公開とテストを補完 ([596c976](https://github.com/yohi/justice/commit/596c976541b124d88ede89b6837debb2c3305089))
* **routing:** 新しい委譲契約へ移行 ([b260051](https://github.com/yohi/justice/commit/b26005168f11c384605f3ee63b2d4ca0335a0437))
* slash-command review findings に対応 ([c2f59bf](https://github.com/yohi/justice/commit/c2f59bf1e23da5570f5e70684afc01fe3be43c9e))
* Task 2.2レビュー指摘を修正 ([69d04ec](https://github.com/yohi/justice/commit/69d04ec460ed2b7efc14cc21fbf293c6c25a5b05))
* Task 3.2のAcceptance順序を復元 ([6b810ec](https://github.com/yohi/justice/commit/6b810ec2428ee96bac1c39df3751eb385d8eb18e))
* Task 3.2のGate評価失敗処理を修正 ([26ce280](https://github.com/yohi/justice/commit/26ce280b6950591ece6521d075ba72ce4c161b24))
* Task 3.6 Gate/Acceptance・recovery・cleanup・projection・validation の指摘を修正 ([563e956](https://github.com/yohi/justice/commit/563e9564d36d36abc707e94a0765268fc53bfe9a))
* Task 3.6 P0 受入証拠（adapter E2E、host E2E、validation RED/GREEN）を追加・修正 ([60fbe65](https://github.com/yohi/justice/commit/60fbe65291f64ce379b7e7b99840faa1155d4a0a))
* Task 3.6 レビュー指摘（recovery identity、cleanup status、validation、テスト）を修正 ([d1c854b](https://github.com/yohi/justice/commit/d1c854b042caaf9b493c5664debfec101f9de027))
* エラー内容のログ書式を固定 ([cb73317](https://github.com/yohi/justice/commit/cb73317299f65254033afb59a65f5395cfe14e27))
* キャンセル時に永続認可を復元 ([1ffb840](https://github.com/yohi/justice/commit/1ffb840edb57e0c1e94781d3a8658d192ef05eff))
* スパイクのモックログ廃止とポート競合解消 ([9f3f5c6](https://github.com/yohi/justice/commit/9f3f5c64e0bfafb0cbc692cc8627c69aa1bb3adb))
* セマンティック制御プレーンのレビュー指摘を修正 ([4996d34](https://github.com/yohi/justice/commit/4996d347d09f0fd082d133b17737bcded8dd1f9d))
* フェンス解析とパスダイジェスト照合を修正 ([8be71b5](https://github.com/yohi/justice/commit/8be71b5f92d34fb21e70219104cc09b99295b426))
* プラグイン入口から内部エラーを非公開化 ([84d993f](https://github.com/yohi/justice/commit/84d993fd6c5a993c00202707ea21526e650d41d4))
* ホストE2Eとfail-openテストの指摘を修正 ([6046351](https://github.com/yohi/justice/commit/604635117c77ef1796f59a49a71372e011e7db64))
* ライブホストE2Eを明示実行に限定 ([2bc343e](https://github.com/yohi/justice/commit/2bc343e2153d62d8e7a90f05cfdc53791502e429))
* リースのシンボリックリンク置換を分類 ([18cba18](https://github.com/yohi/justice/commit/18cba18122a2f14ffedfac101f6e1509dbe6c6b4))
* ルーティングと完了検知のレビュー指摘を修正 ([9057bb6](https://github.com/yohi/justice/commit/9057bb6cc119c3594f9a191861e61d2439e921d0))
* レビュー成果物のcleanup検証を強化 ([9608836](https://github.com/yohi/justice/commit/9608836369fbc83e9c30ad0596c59ec85de1cf23))
* レビュー成果物の検証と永続化を修正 ([20b8876](https://github.com/yohi/justice/commit/20b8876882aead5f914978fba0db56e5c0504a72))
* レビュー指摘の一時ファイル後始末とセッション破棄・Telemetry/Wisdom処理を是正 ([1bc4389](https://github.com/yohi/justice/commit/1bc43895d934d518a475d11fced19c93b01be328))
* レビュー指摘の永続化とTelemetry処理を是正 ([02fdcd5](https://github.com/yohi/justice/commit/02fdcd5cdd5bf3366f5c5b716f0e7c792b20bd62))
* 並行永続化のclaim所有権を検証 ([b1ebbf9](https://github.com/yohi/justice/commit/b1ebbf96641257cd1f4658e16a12ebb76ea5f259))
* 全タスク受理後に最終レビューへ移行 ([6ebf5c8](https://github.com/yohi/justice/commit/6ebf5c8b91e5de0172b92c4fc38572741295ca13))
* 受理復旧とFinal Review完了処理を是正 ([cb7171e](https://github.com/yohi/justice/commit/cb7171ea4ddb9e98ea4bbb8ac2aca0dc7849247c))
* 同一計画パスで認可IDを保持 ([8c501bf](https://github.com/yohi/justice/commit/8c501bf5a1efd338d998c6e6478bb511add10cdf))
* 実行ロール分類のキーワード境界を修正 ([6cfde58](https://github.com/yohi/justice/commit/6cfde5808d0547c15d4c01b96a38874d75f71876))
* 実装認可と最終レビューラウンドの検証を強化 ([52b3e23](https://github.com/yohi/justice/commit/52b3e238a67cb4b93f7d33967652a455533a0014))
* 復旧後のFinal Review開始漏れを修正 ([ffde020](https://github.com/yohi/justice/commit/ffde0205d45dd4e5a75d098c0c542ffdfd00418f))
* 復旧時に認可プランを再検証 ([2c8244f](https://github.com/yohi/justice/commit/2c8244f5f2fa1a8bf7c77aa342045a977a153560))
* 承認レビュー統合テストのCI timeoutを調整 ([2d62b2e](https://github.com/yohi/justice/commit/2d62b2ea5fca9313989dfe1609a3bac971a450b3))
* 承認済みPlanの実装委譲と観測順序を是正 ([abbc627](https://github.com/yohi/justice/commit/abbc627e6c54b3af4340b204d76f6a10b1de4a98))
* 未認可taskの完了処理を抑止 ([495f8d5](https://github.com/yohi/justice/commit/495f8d53eecf9cf4e553b885fc6223cf59519d78))
* 無効なchild relationのカテゴリを解放 ([f98962f](https://github.com/yohi/justice/commit/f98962fb067616b74567248b13a0086887d4ca37))
* 観測イベントでtask入力属性を適切に維持 ([b1509d9](https://github.com/yohi/justice/commit/b1509d978323d1a5c70ffa297d178ebef4e9e6cf))
* 計画の現行性を検証して最終レビューを開始 ([6f7b3ad](https://github.com/yohi/justice/commit/6f7b3ad2de1127b2a9a030ef9dce2ec69b28e1e6))
* 計画変更時にレビュー委譲を取消 ([89687c5](https://github.com/yohi/justice/commit/89687c5f62d811a308d83ed9bd535d951abc4e41))
* 設計に沿って認可・レビュー経路を是正 ([567e20f](https://github.com/yohi/justice/commit/567e20f2a4ff958c8d20fba3a326d2f26bd0ac3a))
* 設計乖離に対するWisdom永続化と診断経路を是正 ([b236317](https://github.com/yohi/justice/commit/b23631760c3b70e543a8a5e89da47db5cd0cf3d6))
* 設計乖離に対するWisdom永続化と診断経路を是正 ([ce9d664](https://github.com/yohi/justice/commit/ce9d66474a636986841a2d65857c1920511abc24))
* 認可プランと一致する場合だけ進捗を更新 ([8dd525c](https://github.com/yohi/justice/commit/8dd525c9a5b0dc6aac56e853a6f3b280aabe4fcc))
* 認可無効化失敗を通知 ([a7188af](https://github.com/yohi/justice/commit/a7188afb209a43bec828a40668080bdd0d6e3187))
* 追加レビュー指摘の安全性とTelemetry処理を是正 ([8639681](https://github.com/yohi/justice/commit/86396817e1dd8838413e51774c1853139fa34878))

## [3.0.0](https://github.com/yohi/justice/compare/v2.7.0...v3.0.0) (2026-08-06)


### ⚠ BREAKING CHANGES

* 配布エントリポイントを plugin 専用に再構成し v3.0.0 へ

### Features

* **cli:** justice doctor 診断 CLI と設定探索・specifier 解決・ログ走査を追加 ([d96ae0b](https://github.com/yohi/justice/commit/d96ae0bcbcee84b86a2c3dd4808346df61844d79))
* **cli:** justice doctor 診断 CLI を追加 ([de2be78](https://github.com/yohi/justice/commit/de2be7817d01a8b787fcf8e66141d741e484c43e))
* **core:** justice doctor の specifier 解決を追加 ([d263d1c](https://github.com/yohi/justice/commit/d263d1c0d92c2967660c5391bcf8408b0347e1e5))
* **core:** justice doctor のログ走査純粋関数を追加 ([3b51b28](https://github.com/yohi/justice/commit/3b51b281b76f6ddcfe73c07aa0c202a6f1f0b18a))
* **core:** justice doctor の設定探索・解析純粋関数を追加 ([74cea26](https://github.com/yohi/justice/commit/74cea267a40d55385e077fbd4838923e8daabc08))
* **core:** OpenCode ローダ契約の判定純粋関数を追加 ([ed4b607](https://github.com/yohi/justice/commit/ed4b6077cef293098e91133d74985bb1e54205d8))
* **core:** PluginOptions 検証純粋関数を追加 ([378b4bf](https://github.com/yohi/justice/commit/378b4bf8a63abba66df18f59db1a3391ae067c92))
* loader-contractでのclass宣言関数の除外とエラー検出処理の追加 ([4457914](https://github.com/yohi/justice/commit/445791437e8d3c60a14f94b57d892f85d8b2d80c))
* **plugin:** PluginOptions 経由の設定経路を配線 ([ac3b450](https://github.com/yohi/justice/commit/ac3b45037a55e560d6e73c993af2e97f783533d8))
* **review:** justice_review に health セクションを追加 ([1ac9066](https://github.com/yohi/justice/commit/1ac9066d2cc1b68291f6caf50ad90e7df80d2eca))
* **review:** PluginOptions 設定経路と justice_review health セクションを追加 ([1f40c1d](https://github.com/yohi/justice/commit/1f40c1de298b68b1b3384850cfe9b1894541234a))
* 配布エントリポイントを plugin 専用に再構成し v3.0.0 へ ([7b5f065](https://github.com/yohi/justice/commit/7b5f06561938d125f38f068f52741598b82da2bc))


### Bug Fixes

* **ci:** codecov.ymlの重複runキーを修正 ([0c8884b](https://github.com/yohi/justice/commit/0c8884bf86b83dd276af9e008c258730d33b9c02))
* **core:** check loader contracts and handle health logging in justice tools ([c08a968](https://github.com/yohi/justice/commit/c08a968e53db02331bd0b8708efeab342ebc5fd6))
* **core:** validatePluginOptionsでProxy/getter例外に対するfail-open保護を追加 ([c7c96bb](https://github.com/yohi/justice/commit/c7c96bbc77eed16832931c492e39ab50b47d0856))
* **doctor-config:** justice_not_found_in_configのsourceをmergedに修正、isJusticeSpecifierを厳密化、scanUnreadableSourceを構造化解析、JSONCパーサのデッドコード削除とパフォーマンス改善 ([3b93b01](https://github.com/yohi/justice/commit/3b93b01c270b6b8028277e9e0cb097ed2f1976e5))
* **doctor:** address review feedback on CLI robustness, performance, and precision ([2e7bef3](https://github.com/yohi/justice/commit/2e7bef3e5591d000e24ec4cf87a9e5ca84053a09))
* **doctor:** JSONC parse失敗時のjustice判定を厳密化 ([0c8884b](https://github.com/yohi/justice/commit/0c8884bf86b83dd276af9e008c258730d33b9c02))
* **runtime:** collectHealthの警告ログ失敗時もfail-open動作を保証 ([17965ea](https://github.com/yohi/justice/commit/17965ea2084a130ad4a264d58da208041c10e436))
* **vitest:** remove duplicate export default in integration config ([46c1d0d](https://github.com/yohi/justice/commit/46c1d0d50a8fb96bea1e8a0cc2b4f0a4cfa49d60))
* ログ読み込みエラー検出におけるJustice識別子の検証精度向上 ([040ea8a](https://github.com/yohi/justice/commit/040ea8ab51a6957b2d82273a10180670e965bc48))

## [3.0.0](https://github.com/yohi/justice/compare/v2.7.0...v3.0.0) (2026-08-02)

### ⚠ BREAKING CHANGES

- **distribution:** `exports["."]`（root specifier）の解決先を barrel（`dist/index.js`）から plugin 専用エントリ（`dist/opencode-plugin.js`）へ変更。OpenCode のプラグインローダはモジュールの全 export が「関数」または `{ server: 関数 }` であることを要求するため、barrel を指す root specifier は `TypeError: Plugin export is not a function` でロードに失敗していた（v2.7.0 以前は Justice が一度もロードされていなかった）。
- **core:** ライブラリ named export（`PlanParser` / `TaskPackager` 等）の import 元は `@yohi/justice/core` へ移動。移行表は README を参照。

### Bug Fixes

- **distribution:** root specifier（`@yohi/justice`）経由でプラグインがロードされない致命的問題を修正（Issue #192 の真因）。

### ⚠ BREAKING CHANGES

* **core:** The `createGlobalFs()` API in `src/index.ts` has been changed from synchronous to asynchronous. Its return type is now `Promise<CreateGlobalFsResult | null>` instead of `{ justiceDir: string; wisdomPath: string } | null`.

### Features

- **core:** role-based wisdom store with v1→v2 migration.
- **hooks:** plan-to-execution bridge with Atlas guidance.
- **hooks:** SDD review-rejection pivot to Hephaestus.
- **runtime:** toast-equivalent notifier (log + banner).
- **opencode-plugin:** add `@yohi/justice/opencode` subpath export with `OpenCodePlugin` entrypoint and `OpenCodeAdapter` runtime bridge for the current OpenCode plugin API.
- **runtime:** add `OpenCodeAdapter` lazy initialization, fail-open hook boundaries, compaction injection, and loop-error mapping via generic `event` handling.
- **core:** add `LOOP_ERROR_PATTERNS` and `matchesLoopError` for session loop detection.
- **Cross-Project Wisdom Store**: introduce `TieredWisdomStore` and `SecretPatternDetector`. Wisdom entries categorized as `environment_quirk` or `success_pattern` are auto-promoted to a user-global store at `~/.justice/wisdom.json` (configurable via `JUSTICE_GLOBAL_WISDOM_PATH`), while `failure_gotcha` and `design_decision` remain project-local. Any entry flagged by `SecretPatternDetector` as potentially containing secrets will **trigger a warning and have its global promotion cancelled** (falling back to project-local store) to prevent cross-project leakage. Callers can override routing via `{scope: "local" | "global"}`. Reads prefer the local store and fill the remainder from the global store.
- `FileWriter.rename(from, to)` and `FileWriter.deleteFile(path)` interfaces plus `NodeFileSystem.rename()` / `NodeFileSystem.deleteFile()` implementations (path-traversal safe).
- `WisdomStore.getAllEntries()`, `WisdomStore.getMaxEntries()`, and `WisdomStore.fromEntries()` (pure additions).
- `WisdomPersistence.saveAtomic()`: load-merge-write using a temp file and atomic rename (existing `save()` preserved for backwards compatibility).
- `JusticePlugin.getTieredWisdomStore()`: exposes the tiered store. `getWisdomStore()` remains unchanged and returns the local store.

### Notes

- Existing local entries are **not** migrated automatically. New writes follow the category heuristic.
- Global store initialization is fail-open: when `HOME` is unavailable or `mkdir` fails, the plugin starts with an in-memory NoOp global persistence and logs a warning. Local wisdom behavior is unaffected.

## [2.7.0](https://github.com/yohi/justice/compare/v2.6.0...v2.7.0) (2026-07-30)


### Features

* /justice-implement コマンドで実装委譲の明示アームを必須化 ([f54f3e8](https://github.com/yohi/justice/commit/f54f3e82345452e4ced0899195934f20f8df6e7e))
* **adapter:** wire /justice-implement command into command.execute.before ([b2cb9a8](https://github.com/yohi/justice/commit/b2cb9a8952e96e05a3bb1de9af87f7d0623d3404))
* **core:** add /justice-implement command parser and directive stages ([2de44a6](https://github.com/yohi/justice/commit/2de44a6ef68422a9c3a200fc424af8169c4d57b9))
* **plan-bridge:** add implementation arm state and consumption ([170d160](https://github.com/yohi/justice/commit/170d160f29e9d456118919900ce31e3c03157dd8))


### Bug Fixes

* **adapter:** 未認可advisoryのprompt注入をmodifiedPayload有無に関わらず実行する ([ff2db83](https://github.com/yohi/justice/commit/ff2db83bb41e9caf164b98abb60279f04caf10ed))
* **plan-bridge:** 実装アームをプランへ束縛する ([4b15135](https://github.com/yohi/justice/commit/4b15135ed8ffb961228a6c02861699993101a312))
* **plan-bridge:** 暗黙的な実装アームを廃止し明示承認を必須化 ([6eed0b5](https://github.com/yohi/justice/commit/6eed0b5f2f222563aa418a040f16cf28ad33c1df))

## [2.6.0](https://github.com/yohi/justice/compare/v2.5.0...v2.6.0) (2026-07-29)


### Features

* Automated Workflow Directives（prompt-free・vendor-neutral ワークフロー誘導） ([6f292bb](https://github.com/yohi/justice/commit/6f292bb0892703b04279055af8ea998ddaf1e4e0))
* implementation directiveを外部承認不可検証に沿う文言に修正 ([84ab034](https://github.com/yohi/justice/commit/84ab034727ce748ef620c237d525d28639d826af))
* **plan-bridge:** 未承認実装タスクへの警告ディレクティブを注入 ([d224174](https://github.com/yohi/justice/commit/d2241744e9fcd9897573fae7d7099cbddc0c8e57))
* workflow directive連携を追加 ([5f2437a](https://github.com/yohi/justice/commit/5f2437ab876d3b8dc5bead0babe196b1531569ee))
* workflow directive連携を追加 ([74b4995](https://github.com/yohi/justice/commit/74b4995f81fc0641ebea242e0338803e55189735))
* レビュー指摘とクリア通知のベンダー中立 directive 注入 ([fe729c3](https://github.com/yohi/justice/commit/fe729c3195b742f9406adba87f722931fc2a8cc8))
* ワークフロー指示ポリシーを型付け ([d868aed](https://github.com/yohi/justice/commit/d868aed101c50355a9c4a25cc9cefd1d7a3e07e8))
* ワークフロー指示を構造化 ([3bdf7c5](https://github.com/yohi/justice/commit/3bdf7c538a776bc9dd367e32a84b5f66921d5c9c))
* ワークフロー指示を構造化 ([5d8f26b](https://github.com/yohi/justice/commit/5d8f26b3fd0aac48e2fdc66e0706f0444ad16214))
* ワークフロー監査・ライフサイクルの誠実な境界を追加 ([1a9e4c3](https://github.com/yohi/justice/commit/1a9e4c323e4124fac359a7af908cfebe9b9bfe8a))


### Bug Fixes

* canonical skill 追加時の agent ルーティング副作用を修正 ([9f7ab01](https://github.com/yohi/justice/commit/9f7ab01e1f7e108e590c633f2115c7dbad40c05d))
* CodeRabbit レビュー指摘に対応 ([4fa8050](https://github.com/yohi/justice/commit/4fa80503b27c905e81b1f35dcebf3f2d40c99389))
* plan-bridgeのskills配列をdelegationとmodifiedPayloadで統合 ([84ab034](https://github.com/yohi/justice/commit/84ab034727ce748ef620c237d525d28639d826af))
* ルーティング条件の不整合を修正 - toolInputSkills から mergedLoadSkills に変更 ([1c236c5](https://github.com/yohi/justice/commit/1c236c5d19336b0080875afa33ae6307cf8a3306))
* ワークフロー認可とレビュー観測を修正 ([e042046](https://github.com/yohi/justice/commit/e0420461a5a8da7a9a27606a898284b679f9e37e))
* 未検証の metadata.isCompleteSnapshot による完全スナップショット昇格を禁止 ([563bb48](https://github.com/yohi/justice/commit/563bb488e14a86ba64a443c92953aa4a7156c5cf))

## [2.5.0](https://github.com/yohi/justice/compare/v2.0.0...v2.5.0) (2026-07-28)


### ⚠ BREAKING CHANGES

* major version bump

### Features

* **bridge,v2:** add workflow bootstrap state and lifecycle observation ([353b424](https://github.com/yohi/justice/commit/353b4244914f620d8d6f378c5f45eae4a05fd58a))
* **bridge:** add workflow bootstrap state ([add541c](https://github.com/yohi/justice/commit/add541cc2983ae15822d06cb4473c5fa7f32d5c4))
* **core:** add /justice-start request parser and SDK contract fixture ([a3f01b8](https://github.com/yohi/justice/commit/a3f01b8a84cb6f8a86fb306296b7efd831f899c1))
* **core:** add workflow start request parser ([8c00567](https://github.com/yohi/justice/commit/8c005670046f37c11eac4ffb481ffd409cfbf2e2))
* **core:** SessionStateProvider を PreToolUse/PostToolUse ライフサイクルに接続 ([8bc1879](https://github.com/yohi/justice/commit/8bc1879c7649784929a2b11319beaa0a53859eee))
* **core:** レビュー拒否検出の severity 昇格と location 正規化を改善 ([d96036b](https://github.com/yohi/justice/commit/d96036bc82a7cfe342f9f318f7d1db97a2a216fe))
* coverageとSonarCloudを統合 ([1f47490](https://github.com/yohi/justice/commit/1f47490e799a1245bed639e151eb5709b6326726))
* major version bump ([d5b502f](https://github.com/yohi/justice/commit/d5b502f69a900d483bd68a34655b2f19a6a1505c))
* **runtime:** add justice start command hook ([78ae8e5](https://github.com/yohi/justice/commit/78ae8e55eacffee696c6089cf23b4f2bcd41d3c3))
* **runtime:** wire /justice-start command hook + E2E regression coverage ([a7c9dc0](https://github.com/yohi/justice/commit/a7c9dc0809cc59f814ca01ead99c6261229942ea))
* **v2:** adapter forwards all tool and message events ([761a6f8](https://github.com/yohi/justice/commit/761a6f84bde9cb03401cc3400f79a512c1ce77f3))
* **v2:** adapter forwards all tool and message events ([6f9fdb5](https://github.com/yohi/justice/commit/6f9fdb5fd5068cb596b3f8b95ac350f56fd24aeb))
* **v2:** Core event model and observation/decision types ([76e546d](https://github.com/yohi/justice/commit/76e546dae4d56382cdda923fb1d61af97af47980))
* **v2:** Core event model and observation/decision types ([6086d50](https://github.com/yohi/justice/commit/6086d50ce733e497119c1a14658c060ae0a91b4d))
* **v2:** deterministic review severity classifier and itemKey ([bd4fc21](https://github.com/yohi/justice/commit/bd4fc21bcedacc9ff618874a5289a10f3a940c4a))
* **v2:** deterministic review severity classifier and itemKey ([1839eb9](https://github.com/yohi/justice/commit/1839eb9279454dd5c805c1a342c38c2890de173c))
* **v2:** deterministic state projection, replay, and cache validation tests ([ffe24b8](https://github.com/yohi/justice/commit/ffe24b883eaae52cb6f68f85757827f9dfe5482c))
* **v2:** Evidence engine with source classification and declared claim extraction ([9469e74](https://github.com/yohi/justice/commit/9469e74ef450cf972618f5f337082d24befa4c92))
* **v2:** Evidence engine with source classification and declared claim extraction ([eb088bd](https://github.com/yohi/justice/commit/eb088bd0255b3e1f0ed17e92ed9c15ca734d5212))
* **v2:** implement agentId resolution and session state mapping ([b80317c](https://github.com/yohi/justice/commit/b80317c706a56dc20f04055fbef5184853848926))
* **v2:** implement agentId resolution and session state mapping ([0ec9fbb](https://github.com/yohi/justice/commit/0ec9fbbcfac0e0ac496bc73bdd12907c0cffc4b8))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([d240a89](https://github.com/yohi/justice/commit/d240a898b64b80ef9df47e3becb51366718e8e1c))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([60eb366](https://github.com/yohi/justice/commit/60eb36638bd0eacf55758145a655e3970f1afe8b))
* **v2:** implement per-shard write queue with atomic temporary appends ([f71547b](https://github.com/yohi/justice/commit/f71547bb3bf849583cfdb9f47a7895768d7a5626))
* **v2:** justice_gate dry-runツールを追加 ([cd5a304](https://github.com/yohi/justice/commit/cd5a304b4a86cac438a0a934f2138376dbb95b41))
* **v2:** justice_gate dry-runツールを追加 ([a021e02](https://github.com/yohi/justice/commit/a021e0252f1d3453a3ca49352a9d219ebdbde0ff))
* **v2:** justice_review読み取り専用ツールを追加 ([69213a1](https://github.com/yohi/justice/commit/69213a11d0445020dcad809b6f4c56064ae27f02))
* **v2:** justice_review読み取り専用ツールを追加 ([241ae40](https://github.com/yohi/justice/commit/241ae40ea63044c72031278df5ea48919274a6b3))
* **v2:** justice_status読み取り専用ツールを追加 ([dd869b9](https://github.com/yohi/justice/commit/dd869b91e19a6691a2e42b22398fd6c478489a34))
* **v2:** justice_status読み取り専用ツールを追加 ([0a74a0d](https://github.com/yohi/justice/commit/0a74a0decc2884f63a8945019f9655a61db98eca))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([341ff01](https://github.com/yohi/justice/commit/341ff014db89f033aa12866644a92fd9572b684e))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([8747fde](https://github.com/yohi/justice/commit/8747fde84d33c5ed46f3a4f7fb784e7bbee7a966))
* **v2:** message role buffer and finalized declared extraction ([6edd8e6](https://github.com/yohi/justice/commit/6edd8e61eee5739016e4b1c351fbf491ff1c6cf8))
* **v2:** message role buffer and finalized declared extraction ([892f0ea](https://github.com/yohi/justice/commit/892f0ea0c932bc0fa0a13cd9bd51d03544f83b43))
* **v2:** observe workflow bootstrap lifecycle ([8246f7c](https://github.com/yohi/justice/commit/8246f7cf852b0b7d3adfb7e247e2c83e2cab1c2d))
* **v2:** Phase2 observation log store一式をmasterへ統合 (task2b-4 / PR [#125](https://github.com/yohi/justice/issues/125)-128) ([c03ff83](https://github.com/yohi/justice/commit/c03ff833e808f70824ade5d02ec57dd1db96a9c9))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([7800261](https://github.com/yohi/justice/commit/7800261d4855ae096050ad36437b645b0004058b))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([048ff05](https://github.com/yohi/justice/commit/048ff05cf29e0704ce3f6dfc11530ad60e45a502))
* **v2:** session error と reflection event seam の実装 ([c7bd5b6](https://github.com/yohi/justice/commit/c7bd5b66c6ee747513f25ee5baa33aa962c5b188))
* **v2:** session_error ハンドラと reflection イベント発行をフックに配線 ([302de05](https://github.com/yohi/justice/commit/302de054ed12075486de10e4282d9f39bf425999))
* **v2:** SessionErrorRecord と ReflectionRecord の型を拡張し reflection イベントビルダーを追加 ([4b2e59a](https://github.com/yohi/justice/commit/4b2e59a29ba4157d9b6bfb954c90ca4c4b2c5f7c))
* **v2:** shard file layout, writer ID generation, and collision allocation ([1e2a99d](https://github.com/yohi/justice/commit/1e2a99d1ceecd6929d120999f816075d67d60859))
* **v2:** shard file layout, writer ID generation, and collision allocation ([2a3ee9b](https://github.com/yohi/justice/commit/2a3ee9bc9b2a87f5c8c7ae7d9794d6938839fe04))
* **v2:** shard rotation and archive sequence continuity ([3e3a48d](https://github.com/yohi/justice/commit/3e3a48d4cef701750a8c8615c86fcf35ac03ad9a))
* **v2:** shard rotation and archive sequence continuity ([153a8b0](https://github.com/yohi/justice/commit/153a8b0d0d5e7094a00477cb1857b3b88046ff9e))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([a915939](https://github.com/yohi/justice/commit/a915939299f9b1b86e91385058294e03284c5ef9))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([12a1ed1](https://github.com/yohi/justice/commit/12a1ed107054030ea713aa886f632009eb7c29fc))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([c446a68](https://github.com/yohi/justice/commit/c446a684e5bb2944942a522c517327dc161f98b8))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([3ac8721](https://github.com/yohi/justice/commit/3ac87217c19944bce09f7b4b58ccb93aff1516a6))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([07c1361](https://github.com/yohi/justice/commit/07c1361ea46f026dd3b3a92b552e953ce758969a))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([d5adc37](https://github.com/yohi/justice/commit/d5adc37c547066e6900f2c1de14a9d009df8f9fc))
* **v2:** スコープ別レビュー集約を実装 ([54819c3](https://github.com/yohi/justice/commit/54819c3030369a8badeaebac67f925fb8c3be16c))
* **v2:** スコープ別レビュー集約を実装 ([bd11f2c](https://github.com/yohi/justice/commit/bd11f2c7ddc5d178b370938677f7d2e23bd675b5))
* **v2:** ツール観測とtaskId相関を実装 ([78325cf](https://github.com/yohi/justice/commit/78325cffc66e0c3d41b9fffe46e5c7ae1db8e2b7))
* **v2:** ツール観測とtaskId相関を実装 ([f38f94f](https://github.com/yohi/justice/commit/f38f94fd58ea74f1950aa05741bd67ac035e83d4))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2ef241d](https://github.com/yohi/justice/commit/2ef241d0171d5dcdce4fe6d2e56464d9b8030867))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2a4db2e](https://github.com/yohi/justice/commit/2a4db2e509221fb531e2823197dcccd08f3f3d4e))
* **v2:** ルール評価エンジンを追加 ([5baae0f](https://github.com/yohi/justice/commit/5baae0ff7145901f1fd38263ee05442a5498b938))
* **v2:** ルール評価エンジンを追加 ([110ad21](https://github.com/yohi/justice/commit/110ad215288d6becd1982ffb7a6b99d20daef2d3))
* **v2:** レビュー観測をPostToolUseへ統合 ([c7e4be8](https://github.com/yohi/justice/commit/c7e4be82866b6c7e04a328a6ec2706da8ce3c396))
* **v2:** レビュー観測をPostToolUseへ統合 ([b5ddac7](https://github.com/yohi/justice/commit/b5ddac7dd4214c7c3aa7a03dd063ebe6afcba9ab))
* **v2:** レビュー解決フローを統合 ([ccd19e6](https://github.com/yohi/justice/commit/ccd19e697ed405499adf806fe1e03bd1444d703a))
* **v2:** 人間承認済みレビュー解決を追加 ([427fe13](https://github.com/yohi/justice/commit/427fe131ae8d3acdb3d750940d6cd2f524907713))
* **v2:** 人間承認済みレビュー解決を追加 ([9a73b07](https://github.com/yohi/justice/commit/9a73b078caa30933c9475dfa64084368e55f47d2))
* メッセージ観測の永続化と claim 抽出警告を解消 ([75de2cc](https://github.com/yohi/justice/commit/75de2cc00022cef06c42adc175811308702124d1))


### Bug Fixes

* @types/node 26.1.1 の更新を lockfile に反映 ([2baf492](https://github.com/yohi/justice/commit/2baf49274e785baf0e0a62edb8757528e658e8db))
* 9件のレビュー指摘に対応 ([9ed18c1](https://github.com/yohi/justice/commit/9ed18c19bd0c393a998fc58f9b56a1cc71492de3))
* Bun の組み込みテストランナーではなく node_modules の vitest を使用\n\nbun test は Bun 独自の test ランナーを起動し vitest API の一部が未対応のため、\npackage.json の test スクリプトを bun run vitest run に変更。\nこれにより bun run test で 1220 テストが全てパスする。 ([379d8c0](https://github.com/yohi/justice/commit/379d8c0ce6d377d2d84ffca3f5236721860fb274))
* **ci:** actions/upload-artifactをコミットSHAでピン固定してサプライチェーン攻撃を防止 ([24462e9](https://github.com/yohi/justice/commit/24462e9118bdbb2ac4147f654ab24192fa62a42b))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([39cb612](https://github.com/yohi/justice/commit/39cb6121ac2cce5c674a72f97202cc6776eb1f7f))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([356896c](https://github.com/yohi/justice/commit/356896caae46b3984b9078dadc715d44ed5a89e1))
* **ci:** setup-bunアクションをコミットSHAにピン留め ([fe9af4a](https://github.com/yohi/justice/commit/fe9af4a2626c3465d32826c1942c37f412a619e6))
* **ci:** Snykワークフローに依存関係インストールステップを追加 ([673ef2a](https://github.com/yohi/justice/commit/673ef2ab3dca5009319eee1d3ae7d449dffe50ca))
* **ci:** SonarSource/sonarqube-scan-action@v8 を commit SHA に pin ([2758f00](https://github.com/yohi/justice/commit/2758f004857b7e8713765e0e566e6a0918bba661))
* CIの依存関係とSnyk失敗を修正 ([f0156a2](https://github.com/yohi/justice/commit/f0156a2c9229910c86afe8c971daf8030e3c032a))
* CI権限とSonarCloud実行を調整 ([eb197aa](https://github.com/yohi/justice/commit/eb197aac3bd315e81b2614515c1d469ad7ef19a3))
* Codecov patchカバレッジチェックをinformationalに変更 ([e3d8c07](https://github.com/yohi/justice/commit/e3d8c07b8cb4b158b0062e05a7a44fcb6636ed11))
* Codecov の未カバー分岐を補うテストを追加 ([e2f7aa2](https://github.com/yohi/justice/commit/e2f7aa21a236f501d8284ba6035766328a04b9e8))
* Codecovの未カバー分岐を補完 ([b948b14](https://github.com/yohi/justice/commit/b948b14453384241542ca4a939a655d534a931e7))
* Codecovの除外設定を調整 ([6f9356c](https://github.com/yohi/justice/commit/6f9356c766eec2652a7f958102bd956babad7ed4))
* CodeQL/SonarCloud 品質ゲート違反を解消 ([923f269](https://github.com/yohi/justice/commit/923f269ec18e519d17597ea984f19962ff085c0d))
* CodeQLワークフローを削除しDefault setupとの競合を解消 ([63c6435](https://github.com/yohi/justice/commit/63c6435baae65bc1e0e1d507bb4b3ee2ed013680))
* CodeQL多項式正規表現警告を回避 ([159f3d9](https://github.com/yohi/justice/commit/159f3d9740650cb0fc41684c250dab07599722fb))
* CodeQL検出のReDoS脆弱性を修正（review-rejection-detectorの正規表現を安全な文字列処理に置き換え） ([59b9156](https://github.com/yohi/justice/commit/59b9156534174e9ccb614a68f05709f75b8e29f1))
* CodeRabbitレビュー指摘への対応(NaN検証/シャードキー衝突/一時ファイル残留/writerId不一致) ([529e832](https://github.com/yohi/justice/commit/529e83215f3f83a09a5f82c317331227377c4f95))
* **core,hooks:** レビュー指摘2件（Blocker降格・失敗イベント抑制）を是正 ([b2e6ed5](https://github.com/yohi/justice/commit/b2e6ed540b1d16cfbf5871841cc99ee3e386222f))
* **core:** DecisionRecordのevidenceRefsをEvidenceRef unionに拡張 ([716cef3](https://github.com/yohi/justice/commit/716cef3b7525e1da0d490d99148b8c36adb2cb5e))
* **core:** deriveItemKeyのパス境界チェックとハッシュエントロピーを修正 ([2c1afb1](https://github.com/yohi/justice/commit/2c1afb1200b97f63092082b515228afbbd928fc8))
* **core:** isSafeWriterIdの予約語チェックを大文字小文字非依存に修正 ([af71101](https://github.com/yohi/justice/commit/af711013aaeb209cbcd7f9cf97e54a50101d13d9))
* **core:** ObservationAgentIdのallowlistをコンパイル時網羅性チェック化 ([1f31fd7](https://github.com/yohi/justice/commit/1f31fd762f9dddf43124b25ea4a2b917ab9a8ea6))
* **core:** PreToolUse/PostToolUse の observation ハンドラー失敗を fail-open に ([93a5d83](https://github.com/yohi/justice/commit/93a5d838f2ea762c86d07643dbfe253afb21f8e9))
* **core:** shard-layoutのtimestamp/agentId未検証によるパストラバーサル対策 ([10e9262](https://github.com/yohi/justice/commit/10e9262e3801f107d53ce2105a913b21f424a9c4))
* **core:** task load_skills から空文字を除外し対称的な非空チェックを維持 ([058c66e](https://github.com/yohi/justice/commit/058c66e85419b66befa95f0998732d561d262b3b))
* **core:** WisdomStoreの公開APIをReadonlyArray&lt;WisdomEntry&gt;で不変化 ([60c59e1](https://github.com/yohi/justice/commit/60c59e1085231ff958be05378a6d8dc0708b76f8))
* **core:** レビュー指摘—本文中の否定表現でseverityが誤判定される問題を修正 ([05ca366](https://github.com/yohi/justice/commit/05ca366147d4fceaa81baf77704ff367398d11b4))
* **core:** レビュー指摘の要約ハッシュに絶対・相対パスの差が混入する問題を修正 ([15f61b7](https://github.com/yohi/justice/commit/15f61b70993b18c4a317cbdd8253e9ff0bd142f5))
* **deps:** effect v4.0.0-beta.101 へのアップデートによる型互換性を修正 ([86d1f8d](https://github.com/yohi/justice/commit/86d1f8d0fe16c0d48b3654d472174e79dfde01f2))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([3e78c51](https://github.com/yohi/justice/commit/3e78c5100d4cfe60f81e2bcff5d8c838159dc5f1))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([0ccda4e](https://github.com/yohi/justice/commit/0ccda4e10ae3a81c8d81d9e79d450909305723cc))
* effect v4.0.0-beta.48 と v4.0.0-beta.101 の二重管理を解消 ([8e6769a](https://github.com/yohi/justice/commit/8e6769a0021a3c95cc002244111d8ae9034caee9))
* executeJusticeReviewTool のエラーメッセージに実際のエラー原因を含める ([96deae8](https://github.com/yohi/justice/commit/96deae8482d2be03121ffc75226fc17326a9122e))
* **gate-loader:** FileGateLoaderのエラーログをconsole.warn直書きから注入ロガーに変更 ([7d2e996](https://github.com/yohi/justice/commit/7d2e9960309813cb22f90d59cff2ebcd661cf4ca))
* **hook-response-merger:** modifiedPayload競合時にthrowせず先頭優先+警告にする ([5dce061](https://github.com/yohi/justice/commit/5dce061f451d39e93b396f85abe3655034c0bace))
* **hooks:** MessageRoleBuffer GC トリガ配線と Phase 3 進捗更新 ([67cc911](https://github.com/yohi/justice/commit/67cc91103d4761c63d0e552175937842af5f02d3))
* **hooks:** MessageRoleBuffer の GC トリガを ObservationHandler に配線（D65） ([42e3ea2](https://github.com/yohi/justice/commit/42e3ea228d6c8ad30a08b59ddf4e1dab3d5e2be7))
* **hooks:** Semgrep unsafe-formatstring を解消 ([a0a8ec8](https://github.com/yohi/justice/commit/a0a8ec8080abb40e3294587761af36a055eb918c))
* justice_status のキャッシュ障害を記録 ([123d610](https://github.com/yohi/justice/commit/123d610e355c7c1b8cd552ee5fd80edf214df6c9))
* **justice-plugin:** taskId抽出をtask-packagerの正本関数に統一 ([cc2efba](https://github.com/yohi/justice/commit/cc2efbabe13ff659e7c7be4fbee53b246c69c35b))
* **merge:** AgentMapped イベントハンドラのコンフリクト解決 ([8cacbb2](https://github.com/yohi/justice/commit/8cacbb2ad384c0bb36dbf034a7bb36eb184c22b9))
* **merge:** masterブランチのコンフリクトを解決 ([1c055c4](https://github.com/yohi/justice/commit/1c055c4e042f1611e6cabaceef4a35a19e182cb4))
* **message-role-buffer:** getPendingAssistantTextでrole未確定エントリを除外しないよう修正 ([8faae6b](https://github.com/yohi/justice/commit/8faae6b133bc9473f85f3f0eab1bd1a476545836))
* **message-role-buffer:** message.updatedのfinish確定でpartをfinalizeする ([eb7345d](https://github.com/yohi/justice/commit/eb7345d745c79d5bd4c8330d306bd7db18529d09))
* messageレコードのmessageID/finalized未検証を修正 ([b95437a](https://github.com/yohi/justice/commit/b95437ac4746c205fd63b7eab85ba60061ddd8b7))
* **observation-handler:** review検出時のworkspaceRoot正規化を統一 ([874e75e](https://github.com/yohi/justice/commit/874e75eb9fe020374e87293e4c860ad65568d50b))
* **observation-handler:** session_error時に破棄前のバッファ本文をsession_errorレコードへ退避する ([54c8823](https://github.com/yohi/justice/commit/54c88233c6ce4f72752fcb890d6a319bd56ab3ae))
* **observation-handler:** session_error記録失敗時にmessage bufferを保持する ([c8eb2e8](https://github.com/yohi/justice/commit/c8eb2e80320997af418a0ba7ad3a716684e3dfd9))
* **observation-handler:** session.error発生時にMessageRoleBufferを即時GCする ([48210b1](https://github.com/yohi/justice/commit/48210b1e3ba5973394e353d3d858fcd18557a48b))
* **observation-handler:** skill_invoked 書き込みを各イテレーションで try/catch し、途中ドロップを防止 ([8450383](https://github.com/yohi/justice/commit/845038381380eda2badea5186caa97af8d55ec14))
* **observation-handler:** skill名のtrim/非空チェックとtask summaryの分離try/catch ([c0e7b11](https://github.com/yohi/justice/commit/c0e7b117fc902783f321c494fde5ce3d2f152031))
* **observation-log-store:** shard内sequenceの物理行順改竄を検知する ([be6c546](https://github.com/yohi/justice/commit/be6c54631287230dd06960209648fac25208231d))
* **observation:** セッション終了時の観測状態を破棄 ([61d6f6e](https://github.com/yohi/justice/commit/61d6f6e60a1538701ee8ce51ad380f2729413543))
* **observation:** 指摘事項4件への対応\n\n- gc() を try/catch/finally に移動し append 成否・ファイナライズ有無に関わらず実行\n- writerId JSDoc を実態に合わせ更新\n- message レコードの declaredClaims/evidence を undefined 許容にして後方互換性を確保\n- ObservationHandler クラス JSDoc を実装に合わせ更新\n- カバレッジ向上のためのテスト追加 ([23b6426](https://github.com/yohi/justice/commit/23b64267504173e7174b5ed90d098f12d212092a))
* OpenCodeAdapterのテスト構造を修正 ([3a91583](https://github.com/yohi/justice/commit/3a91583379858ca38885859d8ed1ccd3cfea984c))
* Phase 3 のイベント経路乖離を修正 ([e36a8bc](https://github.com/yohi/justice/commit/e36a8bc9cfdde626c9e26536c88fbe2681ef4476))
* PR [#156](https://github.com/yohi/justice/issues/156)のレビュー指摘に対応 ([aa2984e](https://github.com/yohi/justice/commit/aa2984eff898fd5ca1af562d4248ebc6a1e83a8e))
* readAll()の行単位パースエラーで同一ファイル内の以降の行が消失する問題を修正 ([6cde49b](https://github.com/yohi/justice/commit/6cde49be7de04ae1e0edf8e16cb95dcd2730c5ee))
* **redaction:** truncate マーカー長を事前に確保し、永続化文字列が 4096 文字を超えないようにする ([a25209b](https://github.com/yohi/justice/commit/a25209ba822dfd8e864fee964ff8a6e625acd632))
* release-please のバージョン体系を v2.5.0 に復元 ([924bb19](https://github.com/yohi/justice/commit/924bb1903a498c9d06ff50006fbc5f8a119bae07))
* release-please のバージョン体系を v2.5.0 に復元 ([396f1a5](https://github.com/yohi/justice/commit/396f1a5f21476cac5768ecc500d69b877b0ab967))
* review_observed itemのsummary/location未検証を修正 ([258dce2](https://github.com/yohi/justice/commit/258dce270435a1ab72c6c1b9e70a6e2a810bf7f4))
* **review-severity:** cwd外の絶対パスとの正規化衝突を修正 ([07afebf](https://github.com/yohi/justice/commit/07afebf6ad003fc8efd6ff3fc6353c931613e8e3))
* **runtime,core,hooks:** 設計監査3件の指摘事項を是正 ([f5a4933](https://github.com/yohi/justice/commit/f5a4933c184fe2f1ea430e2911a0aac8d01f2925))
* **runtime:** ②の失敗でも③を止めない ([54ecc12](https://github.com/yohi/justice/commit/54ecc12fc20a74665c9fef82ee4bcaebf35ed4a4))
* **runtime:** allocateWriterIdの無制限再帰をイテレーティブループに変更 ([5a603bb](https://github.com/yohi/justice/commit/5a603bb948b4203832646ffc66db3aa1dc511063))
* **runtime:** justice_gate の説明文に task_complete トリガー制約を明記 ([45f8b0f](https://github.com/yohi/justice/commit/45f8b0f8bf882dd6a757226502c606dc5ae0ecb9))
* **runtime:** reflection記録の..トラバーサル検証とmessageSignaledコメントを修正 ([c5c8a01](https://github.com/yohi/justice/commit/c5c8a017f8535fe536fba9a648dc65a5d91134f1))
* **runtime:** session_errorレコードの型検証失敗をTypeErrorに統一 ([ae08a33](https://github.com/yohi/justice/commit/ae08a3392d74daf743097699a51888dbfb086552))
* **runtime:** state.jsonキャッシュのwrite失敗時tmpファイルリークと検証漏れを修正 ([21cdcdd](https://github.com/yohi/justice/commit/21cdcdd222607a86b85d33dd5faf3e74db53a2f4))
* **runtime:** write-queueのrename失敗時の一時ファイルリークとsequencesマップの蓄積を解消 ([370d9d3](https://github.com/yohi/justice/commit/370d9d304d5bcceed0e225bd2803474242ce56f2))
* **runtime:** セッション終了時にwrite-queueのシャードキャッシュを解放してメモリリークを防止 ([3a08c93](https://github.com/yohi/justice/commit/3a08c93de38b49cddc5aa23689ec5aa35b1c9c0e))
* **runtime:** レビュー指摘4件への対応（AgentMappedエラー分離・taskId抽出・readonly/writerIdコメント） ([535c791](https://github.com/yohi/justice/commit/535c79133c9f2edae6a303e276c5dced57882db9))
* **runtime:** 旧スキーマ message レコードの後方互換性を確保 ([4353c5f](https://github.com/yohi/justice/commit/4353c5f12c79055674d6ce7e8eb28c99cd526328))
* **runtime:** 配列sortに比較関数を指定して並び順を決定的にする ([b7a776e](https://github.com/yohi/justice/commit/b7a776ebcb860f5f4ac8dec3501045e2f7e33d1c))
* **secret-detector:** redact() で同種の秘密情報を全件マスク ([f5e776c](https://github.com/yohi/justice/commit/f5e776c39dfcf139c3c16ae7b8edcc8a2788e87a))
* **security:** 一時ファイル名の乱数生成をcrypto.randomUUIDに変更 ([75c95d4](https://github.com/yohi/justice/commit/75c95d48c183452261b360de2625a9434b996933))
* **semgrep:** グローバル除外をインライン抑制に変更 ([3a11e1a](https://github.com/yohi/justice/commit/3a11e1abdcf213e1335a92ebde7582def0248b54))
* session_errorの本文保存と監査文書の乖離を是正 ([a0b2d98](https://github.com/yohi/justice/commit/a0b2d981a42924fa451c4103bbadf2daaca5f92b))
* SessionStateProvider に lifecycle/generation guard を追加 ([657b883](https://github.com/yohi/justice/commit/657b8835d0653225a6c072b9a277baf9bc05dd6f))
* SessionStateProvider に lifecycle/generation guard を追加 ([8219dcb](https://github.com/yohi/justice/commit/8219dcb3932a6221ccf74f6c255ddeb44af2b5ea))
* SessionStateProvider の lifecycle/generation guard と race-condition 修正 ([4ce4ff1](https://github.com/yohi/justice/commit/4ce4ff146f809e5274fd33cec63920501ce72bd5))
* SessionStateProvider のセッションクリーンアップと同期 API を修正 ([3eee36a](https://github.com/yohi/justice/commit/3eee36a5198b3781b0723f5c0e00f80cdaf65eb7))
* Snykアクションを固定 ([cfab184](https://github.com/yohi/justice/commit/cfab184b8a59bdc16d15d2447bdb06664f2b41a2))
* SonarCloud artifact パス解決 - LCOV ファイル検出失敗の修正 ([30aa486](https://github.com/yohi/justice/commit/30aa4864a2b77ad5445e21858520301cc598a232))
* SonarCloud CI permission と artifact 転送の修正 ([a015324](https://github.com/yohi/justice/commit/a015324fdd3ad7076fa94955147621c0ede9b54c))
* SonarCloud coverage artifact の持続的な保存（git checkout リセット対策） ([a69c593](https://github.com/yohi/justice/commit/a69c59364f4f1098a788bc9b7d4fbe3d641c333e))
* SonarCloud new code definition を previous_version に設定 ([38c91b9](https://github.com/yohi/justice/commit/38c91b9bbbddab73f78f0e7a53ac00a7b199eb9e))
* SonarCloud除外設定とパスフォールバックを修正 ([8abd77e](https://github.com/yohi/justice/commit/8abd77ee84cf05eba20bd7fb8934645220adfca5))
* state projection のコードレビュー指摘4件に対応 ([521b80e](https://github.com/yohi/justice/commit/521b80ec98a23988a458946bbc55cd3ec02c251a))
* state.jsonキャッシュのコードレビュー指摘4件に対応 ([e4a343f](https://github.com/yohi/justice/commit/e4a343f08bf78415754059d7b972256147dcae9b))
* task成功時のreflection eventがplan未更新でも発行される問題を修正 ([dad9154](https://github.com/yohi/justice/commit/dad9154947a8641438a021562c6b448bce35f832))
* **test:** CI環境で/tmp/test-workspaceが存在しない問題を修正 ([5b0db87](https://github.com/yohi/justice/commit/5b0db87ea33ff484b097f4d2c072bcf51c594c09))
* **test:** projection cache readAll 例外の fail-open 検証を有効化 ([20f2ba3](https://github.com/yohi/justice/commit/20f2ba31a04c330d90f599018ddb46f4b2a31f8f))
* **tests:** FF-001のコアimport検出でfromトラッキングにより偽陽性を排除 ([793ab4a](https://github.com/yohi/justice/commit/793ab4ac62e7f078c3b7d2f23d3bb736f204d579))
* **tests:** observation-handler-gateの空スコープ依存PASSテストを修正 ([9f82601](https://github.com/yohi/justice/commit/9f826014ddc159e6e51e2dce244cba3b3cebc66e))
* **test:** アーキテクチャ境界テストの検出漏れとコメント除去の偽陰性を修正 ([3c5c2ed](https://github.com/yohi/justice/commit/3c5c2ed766b751707bffb15513db0526123b2e3e))
* trigger-detector の複雑性と冗長検証を整理 ([d076433](https://github.com/yohi/justice/commit/d076433d0b263a7947d5ea7087917f765ee43ee9))
* **v2:** classifier のラッパー前置対応と inline-read のインタプリタ限定 ([b8acbc1](https://github.com/yohi/justice/commit/b8acbc14c1951e05512fa0fad463a37a70d78955))
* **v2:** Codecov対応 ([f1bcd38](https://github.com/yohi/justice/commit/f1bcd38b3991871fa3924584e2488d86aaa43604))
* **v2:** declared-claim の outcome 判定を fail 優先に統一 ([2367822](https://github.com/yohi/justice/commit/2367822a917aaf79bdfc23a992179e548c8df1c5))
* **v2:** declared-claim の pass/fail 語形を拡張し粗い信号スコープを明記 ([db9edb7](https://github.com/yohi/justice/commit/db9edb740f40bdae53fcef896c22bb38f88bd500))
* **v2:** declared-claim-extractor でテスト失敗検出と過去形 pass 判定を対称化 ([de6a7e1](https://github.com/yohi/justice/commit/de6a7e14b1c6c2e1138a49dcc1a6a54375b489fe))
* **v2:** evidence-engine で metadata.error を task 分岐より優先 ([628cc68](https://github.com/yohi/justice/commit/628cc686358befe08d16145bc66a6aa4a724adad))
* **v2:** FF-001の複数行import検出漏れを修正する ([b05e4e6](https://github.com/yohi/justice/commit/b05e4e621f1a5d02ef0c0949c4621913cc0f9b57))
* **v2:** finalize()でlastUpdatedAtが更新されずgc()が誤って退避する不整合を修正 ([9405f65](https://github.com/yohi/justice/commit/9405f65e44b52936452999de075ecd13091b87f9))
* **v2:** gate-loaderの空ファイル無警告フォールバックとformat string安全性を修正 ([dfc16a7](https://github.com/yohi/justice/commit/dfc16a77767755f2b074de64ecbe0c1d1b24bf31))
* **v2:** gate定義スキーマの未知キーをstrictObjectで拒否 ([53fb7d5](https://github.com/yohi/justice/commit/53fb7d5db90c55d8d0570acbd1546e4b962c72da))
* **v2:** gate定義のtriggerフィールドをstrictObject化して未知キーを拒否 ([a469ea9](https://github.com/yohi/justice/commit/a469ea9b0a7d1640ac4c3c907ee9b82ac76cdb49))
* **v2:** justice toolsのread-only境界とfail-fast順序を強化する ([6004e6b](https://github.com/yohi/justice/commit/6004e6b6e0d7b169580471beaeeea3e711250c2d))
* **v2:** justice_statusのキャッシュ書き込み失敗を非致命化する ([18c0d3a](https://github.com/yohi/justice/commit/18c0d3ab9f5ee53d481bd62ddbb1c594c40a093e))
* **v2:** OUTPUT_FAIL_PATTERN から error 語を除外し合格出力の誤分類を修正 ([b21fa21](https://github.com/yohi/justice/commit/b21fa217801be95b9012f1ae6a82916c5fa4c2f6))
* **v2:** review_open_itemsで一部スコープ未観測でもPASSしてしまう不整合を修正 ([a4ae7f2](https://github.com/yohi/justice/commit/a4ae7f2cd4a9542e861f91b4cbc2dd6a6b429926))
* **v2:** review-scope.test.tsのProjectedState schemaVersionフィクスチャを2に更新 ([8f2764a](https://github.com/yohi/justice/commit/8f2764a2c24ef7dd3ce66f0945c95d19af823c72))
* **v2:** rule-evaluation-engineの欠落証跡・違反判定の不整合を修正 ([fd2edea](https://github.com/yohi/justice/commit/fd2edea6f2364d9731faa1158a28e232de2c0792))
* **v2:** task 出力の basis を unparsed 化し SelfEvidenceRef の kind 欠落を修正 ([01a3926](https://github.com/yohi/justice/commit/01a39264703423e53a11cdf5941b74b6bf747aad))
* **v2:** truncate() でサロゲートペア分割による不正 UTF-16 を防止 ([928bf88](https://github.com/yohi/justice/commit/928bf8876eefa516a12b981149c3062ed18c6144))
* **v2:** レビュー集約の境界と解析を堅牢化 ([dcb28a3](https://github.com/yohi/justice/commit/dcb28a3c4de2c386fa4d71ebafaf01fb261018d9))
* v2基盤のイベント経路と検証契約を是正 ([a6d797a](https://github.com/yohi/justice/commit/a6d797af6b39e397b15039f1fdf202c4a95a2b00))
* v2基盤のイベント経路と検証契約を是正 ([581ed95](https://github.com/yohi/justice/commit/581ed950c23e2801b52e0aaecea3dccd1372b3e3))
* **v2:** 未知の実行系コマンドを command_exec に分類しファイル読取と両立 ([df67ffa](https://github.com/yohi/justice/commit/df67ffa65f83fd2e393a882144450593b430344d))
* **v2:** 監査で判明した観測境界を是正する ([485f571](https://github.com/yohi/justice/commit/485f571d6685a9eb2593d46538584b6d0f63281a))
* **v2:** 設計監査で判明した12件の観測境界・判定境界の乖離を是正 ([84da39a](https://github.com/yohi/justice/commit/84da39a4eb49143b8cb4471114a0ba9b38425832))
* **v2:** 設計監査の乖離と観測境界を是正 ([05701ab](https://github.com/yohi/justice/commit/05701ab25def7231c406814eb32b2a27625008ec))
* **v2:** 設計監査の乖離を是正する ([b4728e9](https://github.com/yohi/justice/commit/b4728e90c5a047c1d109dff767294e2d61fec9c9))
* **v2:** 証拠エンジンの語彙同期・スニペットのサロゲート安全化・redaction 一元化 ([03b1ec9](https://github.com/yohi/justice/commit/03b1ec9f6417c9120f0070faff039cb396699c1a))
* **v2:** 証拠とレビューsnapshotの信頼境界を強化 ([f0115ce](https://github.com/yohi/justice/commit/f0115ce36a365f7ae3d6d61b170c2bb473cda3bc))
* workflow bootstrap の観測と検証を整備 ([cb79da1](https://github.com/yohi/justice/commit/cb79da10aa86c55bc64c41be1935f399535bd81d))
* workflow bootstrap の観測重複を解消 ([07f769c](https://github.com/yohi/justice/commit/07f769c9058fb9b00266e87259b22a40960765ef))
* **workflows:** アクションのピン留めを修正 ([9d4a5ec](https://github.com/yohi/justice/commit/9d4a5ec2c9f913cfcc7f7da16b8a9c943181c27c))
* コードレビュー指摘への対応(evidence型検証/NaNガード/shardパス解析の共通化) ([e427245](https://github.com/yohi/justice/commit/e4272458627c8eda2f7cc5492da689bb46b6930e))
* シャードローテーションのコードレビュー指摘3件に対応 ([046df39](https://github.com/yohi/justice/commit/046df39c04f7706e2d30d70136b75b31b598685e))
* セッションID競合と反射イベントの発行条件を修正 ([6558a30](https://github.com/yohi/justice/commit/6558a30d31b37b6055840255907e63402456b8e9))
* セッションエラー記録と反射イベントを修正 ([364864b](https://github.com/yohi/justice/commit/364864bde7edaf8ae125e85c0f813b452458cce8))
* フォールバックマーカーの境界検証を追加 ([715556c](https://github.com/yohi/justice/commit/715556ce509564a5e13101df5a2da577b37c3593))
* レビュー解決スコープの入力処理を改善 ([2bff936](https://github.com/yohi/justice/commit/2bff93688d0400be4dea4d85f1530d4385c645e5))
* 承認済みレビュー解決の検証を強化 ([201d789](https://github.com/yohi/justice/commit/201d789907e613078665bb2051340db0ef314e53))
* 指摘事項3件への対応 ([8bfb447](https://github.com/yohi/justice/commit/8bfb44769f24b20193cbbd624f5e3244df6af7f3))
* 観測ログの整合性検証を強化 ([3ee546d](https://github.com/yohi/justice/commit/3ee546d11d160013c130465f8eeb3aa70c0f0034))
* 観測ログ投影の整合性と書込み性能を改善 ([1e16624](https://github.com/yohi/justice/commit/1e166242170cf7a981ea003417a1fbcff2f003ac))


### Performance Improvements

* **core:** PreToolUse/PostToolUse ハンドラーを Promise.all で並列化 ([dd28986](https://github.com/yohi/justice/commit/dd2898684dd6bfe5a01786b36fd72104bc2da977))
* **observation-handler:** refreshProjectionCacheの投影結果を再利用してreadAll()重複を解消 ([c83a2f8](https://github.com/yohi/justice/commit/c83a2f888b310d37b3c0f5f4e215640387c3a8ad))
* **observation-handler:** taskツール完了時のreadAll()重複実行を削減 ([6c5a508](https://github.com/yohi/justice/commit/6c5a5087fe3933ed9ad24a609e41b9b90698e057))
* **observation:** projectionCache未設定時の不要なreadAll/projectを回避 ([716ab79](https://github.com/yohi/justice/commit/716ab79c1cb3969e3dd1b0446e456c63d17de695))

## [2.0.0](https://github.com/yohi/justice/compare/v1.2.0...v2.0.0) (2026-07-28)


### ⚠ BREAKING CHANGES

* major version bump

### Features

* major version bump ([d5b502f](https://github.com/yohi/justice/commit/d5b502f69a900d483bd68a34655b2f19a6a1505c))

## [1.2.0](https://github.com/yohi/justice/compare/v1.1.0...v1.2.0) (2026-07-28)


### Features

* **bridge,v2:** add workflow bootstrap state and lifecycle observation ([353b424](https://github.com/yohi/justice/commit/353b4244914f620d8d6f378c5f45eae4a05fd58a))
* **bridge:** add workflow bootstrap state ([add541c](https://github.com/yohi/justice/commit/add541cc2983ae15822d06cb4473c5fa7f32d5c4))
* CodeRabbitとDependabotを追加 ([28880ee](https://github.com/yohi/justice/commit/28880ee5606243f2c1e8c4d94e56242adb03ea6b))
* **core:** add /justice-start request parser and SDK contract fixture ([a3f01b8](https://github.com/yohi/justice/commit/a3f01b8a84cb6f8a86fb306296b7efd831f899c1))
* **core:** add workflow start request parser ([8c00567](https://github.com/yohi/justice/commit/8c005670046f37c11eac4ffb481ffd409cfbf2e2))
* **core:** SessionStateProvider を PreToolUse/PostToolUse ライフサイクルに接続 ([8bc1879](https://github.com/yohi/justice/commit/8bc1879c7649784929a2b11319beaa0a53859eee))
* **core:** レビュー拒否検出の severity 昇格と location 正規化を改善 ([d96036b](https://github.com/yohi/justice/commit/d96036bc82a7cfe342f9f318f7d1db97a2a216fe))
* coverageとSonarCloudを統合 ([1f47490](https://github.com/yohi/justice/commit/1f47490e799a1245bed639e151eb5709b6326726))
* **runtime:** add justice start command hook ([78ae8e5](https://github.com/yohi/justice/commit/78ae8e55eacffee696c6089cf23b4f2bcd41d3c3))
* **runtime:** wire /justice-start command hook + E2E regression coverage ([a7c9dc0](https://github.com/yohi/justice/commit/a7c9dc0809cc59f814ca01ead99c6261229942ea))
* **v2:** adapter forwards all tool and message events ([761a6f8](https://github.com/yohi/justice/commit/761a6f84bde9cb03401cc3400f79a512c1ce77f3))
* **v2:** adapter forwards all tool and message events ([6f9fdb5](https://github.com/yohi/justice/commit/6f9fdb5fd5068cb596b3f8b95ac350f56fd24aeb))
* **v2:** Core event model and observation/decision types ([76e546d](https://github.com/yohi/justice/commit/76e546dae4d56382cdda923fb1d61af97af47980))
* **v2:** Core event model and observation/decision types ([6086d50](https://github.com/yohi/justice/commit/6086d50ce733e497119c1a14658c060ae0a91b4d))
* **v2:** deterministic review severity classifier and itemKey ([bd4fc21](https://github.com/yohi/justice/commit/bd4fc21bcedacc9ff618874a5289a10f3a940c4a))
* **v2:** deterministic review severity classifier and itemKey ([1839eb9](https://github.com/yohi/justice/commit/1839eb9279454dd5c805c1a342c38c2890de173c))
* **v2:** deterministic state projection, replay, and cache validation tests ([ffe24b8](https://github.com/yohi/justice/commit/ffe24b883eaae52cb6f68f85757827f9dfe5482c))
* **v2:** Evidence engine with source classification and declared claim extraction ([9469e74](https://github.com/yohi/justice/commit/9469e74ef450cf972618f5f337082d24befa4c92))
* **v2:** Evidence engine with source classification and declared claim extraction ([eb088bd](https://github.com/yohi/justice/commit/eb088bd0255b3e1f0ed17e92ed9c15ca734d5212))
* **v2:** implement agentId resolution and session state mapping ([b80317c](https://github.com/yohi/justice/commit/b80317c706a56dc20f04055fbef5184853848926))
* **v2:** implement agentId resolution and session state mapping ([0ec9fbb](https://github.com/yohi/justice/commit/0ec9fbbcfac0e0ac496bc73bdd12907c0cffc4b8))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([d240a89](https://github.com/yohi/justice/commit/d240a898b64b80ef9df47e3becb51366718e8e1c))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([60eb366](https://github.com/yohi/justice/commit/60eb36638bd0eacf55758145a655e3970f1afe8b))
* **v2:** implement per-shard write queue with atomic temporary appends ([f71547b](https://github.com/yohi/justice/commit/f71547bb3bf849583cfdb9f47a7895768d7a5626))
* **v2:** justice_gate dry-runツールを追加 ([cd5a304](https://github.com/yohi/justice/commit/cd5a304b4a86cac438a0a934f2138376dbb95b41))
* **v2:** justice_gate dry-runツールを追加 ([a021e02](https://github.com/yohi/justice/commit/a021e0252f1d3453a3ca49352a9d219ebdbde0ff))
* **v2:** justice_review読み取り専用ツールを追加 ([69213a1](https://github.com/yohi/justice/commit/69213a11d0445020dcad809b6f4c56064ae27f02))
* **v2:** justice_review読み取り専用ツールを追加 ([241ae40](https://github.com/yohi/justice/commit/241ae40ea63044c72031278df5ea48919274a6b3))
* **v2:** justice_status読み取り専用ツールを追加 ([dd869b9](https://github.com/yohi/justice/commit/dd869b91e19a6691a2e42b22398fd6c478489a34))
* **v2:** justice_status読み取り専用ツールを追加 ([0a74a0d](https://github.com/yohi/justice/commit/0a74a0decc2884f63a8945019f9655a61db98eca))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([341ff01](https://github.com/yohi/justice/commit/341ff014db89f033aa12866644a92fd9572b684e))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([8747fde](https://github.com/yohi/justice/commit/8747fde84d33c5ed46f3a4f7fb784e7bbee7a966))
* **v2:** message role buffer and finalized declared extraction ([6edd8e6](https://github.com/yohi/justice/commit/6edd8e61eee5739016e4b1c351fbf491ff1c6cf8))
* **v2:** message role buffer and finalized declared extraction ([892f0ea](https://github.com/yohi/justice/commit/892f0ea0c932bc0fa0a13cd9bd51d03544f83b43))
* **v2:** observe workflow bootstrap lifecycle ([8246f7c](https://github.com/yohi/justice/commit/8246f7cf852b0b7d3adfb7e247e2c83e2cab1c2d))
* **v2:** Phase2 observation log store一式をmasterへ統合 (task2b-4 / PR [#125](https://github.com/yohi/justice/issues/125)-128) ([c03ff83](https://github.com/yohi/justice/commit/c03ff833e808f70824ade5d02ec57dd1db96a9c9))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([7800261](https://github.com/yohi/justice/commit/7800261d4855ae096050ad36437b645b0004058b))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([048ff05](https://github.com/yohi/justice/commit/048ff05cf29e0704ce3f6dfc11530ad60e45a502))
* **v2:** session error と reflection event seam の実装 ([c7bd5b6](https://github.com/yohi/justice/commit/c7bd5b66c6ee747513f25ee5baa33aa962c5b188))
* **v2:** session_error ハンドラと reflection イベント発行をフックに配線 ([302de05](https://github.com/yohi/justice/commit/302de054ed12075486de10e4282d9f39bf425999))
* **v2:** SessionErrorRecord と ReflectionRecord の型を拡張し reflection イベントビルダーを追加 ([4b2e59a](https://github.com/yohi/justice/commit/4b2e59a29ba4157d9b6bfb954c90ca4c4b2c5f7c))
* **v2:** shard file layout, writer ID generation, and collision allocation ([1e2a99d](https://github.com/yohi/justice/commit/1e2a99d1ceecd6929d120999f816075d67d60859))
* **v2:** shard file layout, writer ID generation, and collision allocation ([2a3ee9b](https://github.com/yohi/justice/commit/2a3ee9bc9b2a87f5c8c7ae7d9794d6938839fe04))
* **v2:** shard rotation and archive sequence continuity ([3e3a48d](https://github.com/yohi/justice/commit/3e3a48d4cef701750a8c8615c86fcf35ac03ad9a))
* **v2:** shard rotation and archive sequence continuity ([153a8b0](https://github.com/yohi/justice/commit/153a8b0d0d5e7094a00477cb1857b3b88046ff9e))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([a915939](https://github.com/yohi/justice/commit/a915939299f9b1b86e91385058294e03284c5ef9))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([12a1ed1](https://github.com/yohi/justice/commit/12a1ed107054030ea713aa886f632009eb7c29fc))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([c446a68](https://github.com/yohi/justice/commit/c446a684e5bb2944942a522c517327dc161f98b8))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([3ac8721](https://github.com/yohi/justice/commit/3ac87217c19944bce09f7b4b58ccb93aff1516a6))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([07c1361](https://github.com/yohi/justice/commit/07c1361ea46f026dd3b3a92b552e953ce758969a))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([d5adc37](https://github.com/yohi/justice/commit/d5adc37c547066e6900f2c1de14a9d009df8f9fc))
* **v2:** スコープ別レビュー集約を実装 ([54819c3](https://github.com/yohi/justice/commit/54819c3030369a8badeaebac67f925fb8c3be16c))
* **v2:** スコープ別レビュー集約を実装 ([bd11f2c](https://github.com/yohi/justice/commit/bd11f2c7ddc5d178b370938677f7d2e23bd675b5))
* **v2:** ツール観測とtaskId相関を実装 ([78325cf](https://github.com/yohi/justice/commit/78325cffc66e0c3d41b9fffe46e5c7ae1db8e2b7))
* **v2:** ツール観測とtaskId相関を実装 ([f38f94f](https://github.com/yohi/justice/commit/f38f94fd58ea74f1950aa05741bd67ac035e83d4))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2ef241d](https://github.com/yohi/justice/commit/2ef241d0171d5dcdce4fe6d2e56464d9b8030867))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2a4db2e](https://github.com/yohi/justice/commit/2a4db2e509221fb531e2823197dcccd08f3f3d4e))
* **v2:** ルール評価エンジンを追加 ([5baae0f](https://github.com/yohi/justice/commit/5baae0ff7145901f1fd38263ee05442a5498b938))
* **v2:** ルール評価エンジンを追加 ([110ad21](https://github.com/yohi/justice/commit/110ad215288d6becd1982ffb7a6b99d20daef2d3))
* **v2:** レビュー観測をPostToolUseへ統合 ([c7e4be8](https://github.com/yohi/justice/commit/c7e4be82866b6c7e04a328a6ec2706da8ce3c396))
* **v2:** レビュー観測をPostToolUseへ統合 ([b5ddac7](https://github.com/yohi/justice/commit/b5ddac7dd4214c7c3aa7a03dd063ebe6afcba9ab))
* **v2:** レビュー解決フローを統合 ([ccd19e6](https://github.com/yohi/justice/commit/ccd19e697ed405499adf806fe1e03bd1444d703a))
* **v2:** 人間承認済みレビュー解決を追加 ([427fe13](https://github.com/yohi/justice/commit/427fe131ae8d3acdb3d750940d6cd2f524907713))
* **v2:** 人間承認済みレビュー解決を追加 ([9a73b07](https://github.com/yohi/justice/commit/9a73b078caa30933c9475dfa64084368e55f47d2))
* カバレッジと脆弱性スキャンを追加 ([629e33f](https://github.com/yohi/justice/commit/629e33fededca54cad2b34d11b44afeaa28d192e))
* メッセージ観測の永続化と claim 抽出警告を解消 ([75de2cc](https://github.com/yohi/justice/commit/75de2cc00022cef06c42adc175811308702124d1))
* 品質分析ワークフローを追加 ([b493a30](https://github.com/yohi/justice/commit/b493a30fd750906242473b7817291d0bc4efc8f2))


### Bug Fixes

* @types/node 26.1.1 の更新を lockfile に反映 ([2baf492](https://github.com/yohi/justice/commit/2baf49274e785baf0e0a62edb8757528e658e8db))
* 9件のレビュー指摘に対応 ([9ed18c1](https://github.com/yohi/justice/commit/9ed18c19bd0c393a998fc58f9b56a1cc71492de3))
* Bun の組み込みテストランナーではなく node_modules の vitest を使用\n\nbun test は Bun 独自の test ランナーを起動し vitest API の一部が未対応のため、\npackage.json の test スクリプトを bun run vitest run に変更。\nこれにより bun run test で 1220 テストが全てパスする。 ([379d8c0](https://github.com/yohi/justice/commit/379d8c0ce6d377d2d84ffca3f5236721860fb274))
* **ci:** actions/upload-artifactをコミットSHAでピン固定してサプライチェーン攻撃を防止 ([24462e9](https://github.com/yohi/justice/commit/24462e9118bdbb2ac4147f654ab24192fa62a42b))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([39cb612](https://github.com/yohi/justice/commit/39cb6121ac2cce5c674a72f97202cc6776eb1f7f))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([356896c](https://github.com/yohi/justice/commit/356896caae46b3984b9078dadc715d44ed5a89e1))
* **ci:** setup-bunアクションをコミットSHAにピン留め ([fe9af4a](https://github.com/yohi/justice/commit/fe9af4a2626c3465d32826c1942c37f412a619e6))
* **ci:** Snykワークフローに依存関係インストールステップを追加 ([673ef2a](https://github.com/yohi/justice/commit/673ef2ab3dca5009319eee1d3ae7d449dffe50ca))
* **ci:** SonarSource/sonarqube-scan-action@v8 を commit SHA に pin ([2758f00](https://github.com/yohi/justice/commit/2758f004857b7e8713765e0e566e6a0918bba661))
* CIの依存関係とSnyk失敗を修正 ([f0156a2](https://github.com/yohi/justice/commit/f0156a2c9229910c86afe8c971daf8030e3c032a))
* CI権限とSonarCloud実行を調整 ([eb197aa](https://github.com/yohi/justice/commit/eb197aac3bd315e81b2614515c1d469ad7ef19a3))
* Codecov patchカバレッジチェックをinformationalに変更 ([e3d8c07](https://github.com/yohi/justice/commit/e3d8c07b8cb4b158b0062e05a7a44fcb6636ed11))
* Codecov の未カバー分岐を補うテストを追加 ([e2f7aa2](https://github.com/yohi/justice/commit/e2f7aa21a236f501d8284ba6035766328a04b9e8))
* Codecovの未カバー分岐を補完 ([b948b14](https://github.com/yohi/justice/commit/b948b14453384241542ca4a939a655d534a931e7))
* Codecovの除外設定を調整 ([6f9356c](https://github.com/yohi/justice/commit/6f9356c766eec2652a7f958102bd956babad7ed4))
* CodeQL/SonarCloud 品質ゲート違反を解消 ([923f269](https://github.com/yohi/justice/commit/923f269ec18e519d17597ea984f19962ff085c0d))
* CodeQLワークフローを削除しDefault setupとの競合を解消 ([63c6435](https://github.com/yohi/justice/commit/63c6435baae65bc1e0e1d507bb4b3ee2ed013680))
* CodeQL多項式正規表現警告を回避 ([159f3d9](https://github.com/yohi/justice/commit/159f3d9740650cb0fc41684c250dab07599722fb))
* CodeQL検出のReDoS脆弱性を修正（review-rejection-detectorの正規表現を安全な文字列処理に置き換え） ([59b9156](https://github.com/yohi/justice/commit/59b9156534174e9ccb614a68f05709f75b8e29f1))
* CodeRabbitレビュー指摘への対応(NaN検証/シャードキー衝突/一時ファイル残留/writerId不一致) ([529e832](https://github.com/yohi/justice/commit/529e83215f3f83a09a5f82c317331227377c4f95))
* **core,hooks:** レビュー指摘2件（Blocker降格・失敗イベント抑制）を是正 ([b2e6ed5](https://github.com/yohi/justice/commit/b2e6ed540b1d16cfbf5871841cc99ee3e386222f))
* **core:** DecisionRecordのevidenceRefsをEvidenceRef unionに拡張 ([716cef3](https://github.com/yohi/justice/commit/716cef3b7525e1da0d490d99148b8c36adb2cb5e))
* **core:** deriveItemKeyのパス境界チェックとハッシュエントロピーを修正 ([2c1afb1](https://github.com/yohi/justice/commit/2c1afb1200b97f63092082b515228afbbd928fc8))
* **core:** isSafeWriterIdの予約語チェックを大文字小文字非依存に修正 ([af71101](https://github.com/yohi/justice/commit/af711013aaeb209cbcd7f9cf97e54a50101d13d9))
* **core:** ObservationAgentIdのallowlistをコンパイル時網羅性チェック化 ([1f31fd7](https://github.com/yohi/justice/commit/1f31fd762f9dddf43124b25ea4a2b917ab9a8ea6))
* **core:** PreToolUse/PostToolUse の observation ハンドラー失敗を fail-open に ([93a5d83](https://github.com/yohi/justice/commit/93a5d838f2ea762c86d07643dbfe253afb21f8e9))
* **core:** shard-layoutのtimestamp/agentId未検証によるパストラバーサル対策 ([10e9262](https://github.com/yohi/justice/commit/10e9262e3801f107d53ce2105a913b21f424a9c4))
* **core:** task load_skills から空文字を除外し対称的な非空チェックを維持 ([058c66e](https://github.com/yohi/justice/commit/058c66e85419b66befa95f0998732d561d262b3b))
* **core:** WisdomStoreの公開APIをReadonlyArray&lt;WisdomEntry&gt;で不変化 ([60c59e1](https://github.com/yohi/justice/commit/60c59e1085231ff958be05378a6d8dc0708b76f8))
* **core:** レビュー指摘—本文中の否定表現でseverityが誤判定される問題を修正 ([05ca366](https://github.com/yohi/justice/commit/05ca366147d4fceaa81baf77704ff367398d11b4))
* **core:** レビュー指摘の要約ハッシュに絶対・相対パスの差が混入する問題を修正 ([15f61b7](https://github.com/yohi/justice/commit/15f61b70993b18c4a317cbdd8253e9ff0bd142f5))
* **deps:** effect v4.0.0-beta.101 へのアップデートによる型互換性を修正 ([86d1f8d](https://github.com/yohi/justice/commit/86d1f8d0fe16c0d48b3654d472174e79dfde01f2))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([3e78c51](https://github.com/yohi/justice/commit/3e78c5100d4cfe60f81e2bcff5d8c838159dc5f1))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([0ccda4e](https://github.com/yohi/justice/commit/0ccda4e10ae3a81c8d81d9e79d450909305723cc))
* effect v4.0.0-beta.48 と v4.0.0-beta.101 の二重管理を解消 ([8e6769a](https://github.com/yohi/justice/commit/8e6769a0021a3c95cc002244111d8ae9034caee9))
* executeJusticeReviewTool のエラーメッセージに実際のエラー原因を含める ([96deae8](https://github.com/yohi/justice/commit/96deae8482d2be03121ffc75226fc17326a9122e))
* **gate-loader:** FileGateLoaderのエラーログをconsole.warn直書きから注入ロガーに変更 ([7d2e996](https://github.com/yohi/justice/commit/7d2e9960309813cb22f90d59cff2ebcd661cf4ca))
* **hook-response-merger:** modifiedPayload競合時にthrowせず先頭優先+警告にする ([5dce061](https://github.com/yohi/justice/commit/5dce061f451d39e93b396f85abe3655034c0bace))
* **hooks:** MessageRoleBuffer GC トリガ配線と Phase 3 進捗更新 ([67cc911](https://github.com/yohi/justice/commit/67cc91103d4761c63d0e552175937842af5f02d3))
* **hooks:** MessageRoleBuffer の GC トリガを ObservationHandler に配線（D65） ([42e3ea2](https://github.com/yohi/justice/commit/42e3ea228d6c8ad30a08b59ddf4e1dab3d5e2be7))
* **hooks:** Semgrep unsafe-formatstring を解消 ([a0a8ec8](https://github.com/yohi/justice/commit/a0a8ec8080abb40e3294587761af36a055eb918c))
* justice_status のキャッシュ障害を記録 ([123d610](https://github.com/yohi/justice/commit/123d610e355c7c1b8cd552ee5fd80edf214df6c9))
* **justice-plugin:** taskId抽出をtask-packagerの正本関数に統一 ([cc2efba](https://github.com/yohi/justice/commit/cc2efbabe13ff659e7c7be4fbee53b246c69c35b))
* **merge:** AgentMapped イベントハンドラのコンフリクト解決 ([8cacbb2](https://github.com/yohi/justice/commit/8cacbb2ad384c0bb36dbf034a7bb36eb184c22b9))
* **merge:** masterブランチのコンフリクトを解決 ([1c055c4](https://github.com/yohi/justice/commit/1c055c4e042f1611e6cabaceef4a35a19e182cb4))
* **message-role-buffer:** getPendingAssistantTextでrole未確定エントリを除外しないよう修正 ([8faae6b](https://github.com/yohi/justice/commit/8faae6b133bc9473f85f3f0eab1bd1a476545836))
* **message-role-buffer:** message.updatedのfinish確定でpartをfinalizeする ([eb7345d](https://github.com/yohi/justice/commit/eb7345d745c79d5bd4c8330d306bd7db18529d09))
* messageレコードのmessageID/finalized未検証を修正 ([b95437a](https://github.com/yohi/justice/commit/b95437ac4746c205fd63b7eab85ba60061ddd8b7))
* **observation-handler:** review検出時のworkspaceRoot正規化を統一 ([874e75e](https://github.com/yohi/justice/commit/874e75eb9fe020374e87293e4c860ad65568d50b))
* **observation-handler:** session_error時に破棄前のバッファ本文をsession_errorレコードへ退避する ([54c8823](https://github.com/yohi/justice/commit/54c88233c6ce4f72752fcb890d6a319bd56ab3ae))
* **observation-handler:** session_error記録失敗時にmessage bufferを保持する ([c8eb2e8](https://github.com/yohi/justice/commit/c8eb2e80320997af418a0ba7ad3a716684e3dfd9))
* **observation-handler:** session.error発生時にMessageRoleBufferを即時GCする ([48210b1](https://github.com/yohi/justice/commit/48210b1e3ba5973394e353d3d858fcd18557a48b))
* **observation-handler:** skill_invoked 書き込みを各イテレーションで try/catch し、途中ドロップを防止 ([8450383](https://github.com/yohi/justice/commit/845038381380eda2badea5186caa97af8d55ec14))
* **observation-handler:** skill名のtrim/非空チェックとtask summaryの分離try/catch ([c0e7b11](https://github.com/yohi/justice/commit/c0e7b117fc902783f321c494fde5ce3d2f152031))
* **observation-log-store:** shard内sequenceの物理行順改竄を検知する ([be6c546](https://github.com/yohi/justice/commit/be6c54631287230dd06960209648fac25208231d))
* **observation:** セッション終了時の観測状態を破棄 ([61d6f6e](https://github.com/yohi/justice/commit/61d6f6e60a1538701ee8ce51ad380f2729413543))
* **observation:** 指摘事項4件への対応\n\n- gc() を try/catch/finally に移動し append 成否・ファイナライズ有無に関わらず実行\n- writerId JSDoc を実態に合わせ更新\n- message レコードの declaredClaims/evidence を undefined 許容にして後方互換性を確保\n- ObservationHandler クラス JSDoc を実装に合わせ更新\n- カバレッジ向上のためのテスト追加 ([23b6426](https://github.com/yohi/justice/commit/23b64267504173e7174b5ed90d098f12d212092a))
* OpenCodeAdapterのテスト構造を修正 ([3a91583](https://github.com/yohi/justice/commit/3a91583379858ca38885859d8ed1ccd3cfea984c))
* Phase 3 のイベント経路乖離を修正 ([e36a8bc](https://github.com/yohi/justice/commit/e36a8bc9cfdde626c9e26536c88fbe2681ef4476))
* PR [#156](https://github.com/yohi/justice/issues/156)のレビュー指摘に対応 ([aa2984e](https://github.com/yohi/justice/commit/aa2984eff898fd5ca1af562d4248ebc6a1e83a8e))
* readAll()の行単位パースエラーで同一ファイル内の以降の行が消失する問題を修正 ([6cde49b](https://github.com/yohi/justice/commit/6cde49be7de04ae1e0edf8e16cb95dcd2730c5ee))
* **redaction:** truncate マーカー長を事前に確保し、永続化文字列が 4096 文字を超えないようにする ([a25209b](https://github.com/yohi/justice/commit/a25209ba822dfd8e864fee964ff8a6e625acd632))
* review_observed itemのsummary/location未検証を修正 ([258dce2](https://github.com/yohi/justice/commit/258dce270435a1ab72c6c1b9e70a6e2a810bf7f4))
* **review-severity:** cwd外の絶対パスとの正規化衝突を修正 ([07afebf](https://github.com/yohi/justice/commit/07afebf6ad003fc8efd6ff3fc6353c931613e8e3))
* **runtime,core,hooks:** 設計監査3件の指摘事項を是正 ([f5a4933](https://github.com/yohi/justice/commit/f5a4933c184fe2f1ea430e2911a0aac8d01f2925))
* **runtime:** ②の失敗でも③を止めない ([54ecc12](https://github.com/yohi/justice/commit/54ecc12fc20a74665c9fef82ee4bcaebf35ed4a4))
* **runtime:** allocateWriterIdの無制限再帰をイテレーティブループに変更 ([5a603bb](https://github.com/yohi/justice/commit/5a603bb948b4203832646ffc66db3aa1dc511063))
* **runtime:** justice_gate の説明文に task_complete トリガー制約を明記 ([45f8b0f](https://github.com/yohi/justice/commit/45f8b0f8bf882dd6a757226502c606dc5ae0ecb9))
* **runtime:** reflection記録の..トラバーサル検証とmessageSignaledコメントを修正 ([c5c8a01](https://github.com/yohi/justice/commit/c5c8a017f8535fe536fba9a648dc65a5d91134f1))
* **runtime:** session_errorレコードの型検証失敗をTypeErrorに統一 ([ae08a33](https://github.com/yohi/justice/commit/ae08a3392d74daf743097699a51888dbfb086552))
* **runtime:** state.jsonキャッシュのwrite失敗時tmpファイルリークと検証漏れを修正 ([21cdcdd](https://github.com/yohi/justice/commit/21cdcdd222607a86b85d33dd5faf3e74db53a2f4))
* **runtime:** write-queueのrename失敗時の一時ファイルリークとsequencesマップの蓄積を解消 ([370d9d3](https://github.com/yohi/justice/commit/370d9d304d5bcceed0e225bd2803474242ce56f2))
* **runtime:** セッション終了時にwrite-queueのシャードキャッシュを解放してメモリリークを防止 ([3a08c93](https://github.com/yohi/justice/commit/3a08c93de38b49cddc5aa23689ec5aa35b1c9c0e))
* **runtime:** レビュー指摘4件への対応（AgentMappedエラー分離・taskId抽出・readonly/writerIdコメント） ([535c791](https://github.com/yohi/justice/commit/535c79133c9f2edae6a303e276c5dced57882db9))
* **runtime:** 旧スキーマ message レコードの後方互換性を確保 ([4353c5f](https://github.com/yohi/justice/commit/4353c5f12c79055674d6ce7e8eb28c99cd526328))
* **runtime:** 配列sortに比較関数を指定して並び順を決定的にする ([b7a776e](https://github.com/yohi/justice/commit/b7a776ebcb860f5f4ac8dec3501045e2f7e33d1c))
* **secret-detector:** redact() で同種の秘密情報を全件マスク ([f5e776c](https://github.com/yohi/justice/commit/f5e776c39dfcf139c3c16ae7b8edcc8a2788e87a))
* **security:** 一時ファイル名の乱数生成をcrypto.randomUUIDに変更 ([75c95d4](https://github.com/yohi/justice/commit/75c95d48c183452261b360de2625a9434b996933))
* **semgrep:** グローバル除外をインライン抑制に変更 ([3a11e1a](https://github.com/yohi/justice/commit/3a11e1abdcf213e1335a92ebde7582def0248b54))
* Semgrepをクラウド非依存化 ([db088ea](https://github.com/yohi/justice/commit/db088ea39c38d08cf360275062961da82af7af74))
* session_errorの本文保存と監査文書の乖離を是正 ([a0b2d98](https://github.com/yohi/justice/commit/a0b2d981a42924fa451c4103bbadf2daaca5f92b))
* SessionStateProvider に lifecycle/generation guard を追加 ([657b883](https://github.com/yohi/justice/commit/657b8835d0653225a6c072b9a277baf9bc05dd6f))
* SessionStateProvider に lifecycle/generation guard を追加 ([8219dcb](https://github.com/yohi/justice/commit/8219dcb3932a6221ccf74f6c255ddeb44af2b5ea))
* SessionStateProvider の lifecycle/generation guard と race-condition 修正 ([4ce4ff1](https://github.com/yohi/justice/commit/4ce4ff146f809e5274fd33cec63920501ce72bd5))
* SessionStateProvider のセッションクリーンアップと同期 API を修正 ([3eee36a](https://github.com/yohi/justice/commit/3eee36a5198b3781b0723f5c0e00f80cdaf65eb7))
* Snykアクションを固定 ([cfab184](https://github.com/yohi/justice/commit/cfab184b8a59bdc16d15d2447bdb06664f2b41a2))
* SonarCloud artifact パス解決 - LCOV ファイル検出失敗の修正 ([30aa486](https://github.com/yohi/justice/commit/30aa4864a2b77ad5445e21858520301cc598a232))
* SonarCloud CI permission と artifact 転送の修正 ([a015324](https://github.com/yohi/justice/commit/a015324fdd3ad7076fa94955147621c0ede9b54c))
* SonarCloud coverage artifact の持続的な保存（git checkout リセット対策） ([a69c593](https://github.com/yohi/justice/commit/a69c59364f4f1098a788bc9b7d4fbe3d641c333e))
* SonarCloud new code definition を previous_version に設定 ([38c91b9](https://github.com/yohi/justice/commit/38c91b9bbbddab73f78f0e7a53ac00a7b199eb9e))
* SonarCloud除外設定とパスフォールバックを修正 ([8abd77e](https://github.com/yohi/justice/commit/8abd77ee84cf05eba20bd7fb8934645220adfca5))
* state projection のコードレビュー指摘4件に対応 ([521b80e](https://github.com/yohi/justice/commit/521b80ec98a23988a458946bbc55cd3ec02c251a))
* state.jsonキャッシュのコードレビュー指摘4件に対応 ([e4a343f](https://github.com/yohi/justice/commit/e4a343f08bf78415754059d7b972256147dcae9b))
* task成功時のreflection eventがplan未更新でも発行される問題を修正 ([dad9154](https://github.com/yohi/justice/commit/dad9154947a8641438a021562c6b448bce35f832))
* **test:** CI環境で/tmp/test-workspaceが存在しない問題を修正 ([5b0db87](https://github.com/yohi/justice/commit/5b0db87ea33ff484b097f4d2c072bcf51c594c09))
* **test:** projection cache readAll 例外の fail-open 検証を有効化 ([20f2ba3](https://github.com/yohi/justice/commit/20f2ba31a04c330d90f599018ddb46f4b2a31f8f))
* **tests:** FF-001のコアimport検出でfromトラッキングにより偽陽性を排除 ([793ab4a](https://github.com/yohi/justice/commit/793ab4ac62e7f078c3b7d2f23d3bb736f204d579))
* **tests:** observation-handler-gateの空スコープ依存PASSテストを修正 ([9f82601](https://github.com/yohi/justice/commit/9f826014ddc159e6e51e2dce244cba3b3cebc66e))
* **test:** アーキテクチャ境界テストの検出漏れとコメント除去の偽陰性を修正 ([3c5c2ed](https://github.com/yohi/justice/commit/3c5c2ed766b751707bffb15513db0526123b2e3e))
* trigger-detector の複雑性と冗長検証を整理 ([d076433](https://github.com/yohi/justice/commit/d076433d0b263a7947d5ea7087917f765ee43ee9))
* **v2:** classifier のラッパー前置対応と inline-read のインタプリタ限定 ([b8acbc1](https://github.com/yohi/justice/commit/b8acbc14c1951e05512fa0fad463a37a70d78955))
* **v2:** Codecov対応 ([f1bcd38](https://github.com/yohi/justice/commit/f1bcd38b3991871fa3924584e2488d86aaa43604))
* **v2:** declared-claim の outcome 判定を fail 優先に統一 ([2367822](https://github.com/yohi/justice/commit/2367822a917aaf79bdfc23a992179e548c8df1c5))
* **v2:** declared-claim の pass/fail 語形を拡張し粗い信号スコープを明記 ([db9edb7](https://github.com/yohi/justice/commit/db9edb740f40bdae53fcef896c22bb38f88bd500))
* **v2:** declared-claim-extractor でテスト失敗検出と過去形 pass 判定を対称化 ([de6a7e1](https://github.com/yohi/justice/commit/de6a7e14b1c6c2e1138a49dcc1a6a54375b489fe))
* **v2:** evidence-engine で metadata.error を task 分岐より優先 ([628cc68](https://github.com/yohi/justice/commit/628cc686358befe08d16145bc66a6aa4a724adad))
* **v2:** FF-001の複数行import検出漏れを修正する ([b05e4e6](https://github.com/yohi/justice/commit/b05e4e621f1a5d02ef0c0949c4621913cc0f9b57))
* **v2:** finalize()でlastUpdatedAtが更新されずgc()が誤って退避する不整合を修正 ([9405f65](https://github.com/yohi/justice/commit/9405f65e44b52936452999de075ecd13091b87f9))
* **v2:** gate-loaderの空ファイル無警告フォールバックとformat string安全性を修正 ([dfc16a7](https://github.com/yohi/justice/commit/dfc16a77767755f2b074de64ecbe0c1d1b24bf31))
* **v2:** gate定義スキーマの未知キーをstrictObjectで拒否 ([53fb7d5](https://github.com/yohi/justice/commit/53fb7d5db90c55d8d0570acbd1546e4b962c72da))
* **v2:** gate定義のtriggerフィールドをstrictObject化して未知キーを拒否 ([a469ea9](https://github.com/yohi/justice/commit/a469ea9b0a7d1640ac4c3c907ee9b82ac76cdb49))
* **v2:** justice toolsのread-only境界とfail-fast順序を強化する ([6004e6b](https://github.com/yohi/justice/commit/6004e6b6e0d7b169580471beaeeea3e711250c2d))
* **v2:** justice_statusのキャッシュ書き込み失敗を非致命化する ([18c0d3a](https://github.com/yohi/justice/commit/18c0d3ab9f5ee53d481bd62ddbb1c594c40a093e))
* **v2:** OUTPUT_FAIL_PATTERN から error 語を除外し合格出力の誤分類を修正 ([b21fa21](https://github.com/yohi/justice/commit/b21fa217801be95b9012f1ae6a82916c5fa4c2f6))
* **v2:** review_open_itemsで一部スコープ未観測でもPASSしてしまう不整合を修正 ([a4ae7f2](https://github.com/yohi/justice/commit/a4ae7f2cd4a9542e861f91b4cbc2dd6a6b429926))
* **v2:** review-scope.test.tsのProjectedState schemaVersionフィクスチャを2に更新 ([8f2764a](https://github.com/yohi/justice/commit/8f2764a2c24ef7dd3ce66f0945c95d19af823c72))
* **v2:** rule-evaluation-engineの欠落証跡・違反判定の不整合を修正 ([fd2edea](https://github.com/yohi/justice/commit/fd2edea6f2364d9731faa1158a28e232de2c0792))
* **v2:** task 出力の basis を unparsed 化し SelfEvidenceRef の kind 欠落を修正 ([01a3926](https://github.com/yohi/justice/commit/01a39264703423e53a11cdf5941b74b6bf747aad))
* **v2:** truncate() でサロゲートペア分割による不正 UTF-16 を防止 ([928bf88](https://github.com/yohi/justice/commit/928bf8876eefa516a12b981149c3062ed18c6144))
* **v2:** レビュー集約の境界と解析を堅牢化 ([dcb28a3](https://github.com/yohi/justice/commit/dcb28a3c4de2c386fa4d71ebafaf01fb261018d9))
* v2基盤のイベント経路と検証契約を是正 ([a6d797a](https://github.com/yohi/justice/commit/a6d797af6b39e397b15039f1fdf202c4a95a2b00))
* v2基盤のイベント経路と検証契約を是正 ([581ed95](https://github.com/yohi/justice/commit/581ed950c23e2801b52e0aaecea3dccd1372b3e3))
* **v2:** 未知の実行系コマンドを command_exec に分類しファイル読取と両立 ([df67ffa](https://github.com/yohi/justice/commit/df67ffa65f83fd2e393a882144450593b430344d))
* **v2:** 監査で判明した観測境界を是正する ([485f571](https://github.com/yohi/justice/commit/485f571d6685a9eb2593d46538584b6d0f63281a))
* **v2:** 設計監査で判明した12件の観測境界・判定境界の乖離を是正 ([84da39a](https://github.com/yohi/justice/commit/84da39a4eb49143b8cb4471114a0ba9b38425832))
* **v2:** 設計監査の乖離と観測境界を是正 ([05701ab](https://github.com/yohi/justice/commit/05701ab25def7231c406814eb32b2a27625008ec))
* **v2:** 設計監査の乖離を是正する ([b4728e9](https://github.com/yohi/justice/commit/b4728e90c5a047c1d109dff767294e2d61fec9c9))
* **v2:** 証拠エンジンの語彙同期・スニペットのサロゲート安全化・redaction 一元化 ([03b1ec9](https://github.com/yohi/justice/commit/03b1ec9f6417c9120f0070faff039cb396699c1a))
* **v2:** 証拠とレビューsnapshotの信頼境界を強化 ([f0115ce](https://github.com/yohi/justice/commit/f0115ce36a365f7ae3d6d61b170c2bb473cda3bc))
* workflow bootstrap の観測と検証を整備 ([cb79da1](https://github.com/yohi/justice/commit/cb79da10aa86c55bc64c41be1935f399535bd81d))
* workflow bootstrap の観測重複を解消 ([07f769c](https://github.com/yohi/justice/commit/07f769c9058fb9b00266e87259b22a40960765ef))
* **workflows:** アクションのピン留めを修正 ([9d4a5ec](https://github.com/yohi/justice/commit/9d4a5ec2c9f913cfcc7f7da16b8a9c943181c27c))
* コードレビュー指摘への対応(evidence型検証/NaNガード/shardパス解析の共通化) ([e427245](https://github.com/yohi/justice/commit/e4272458627c8eda2f7cc5492da689bb46b6930e))
* シャードローテーションのコードレビュー指摘3件に対応 ([046df39](https://github.com/yohi/justice/commit/046df39c04f7706e2d30d70136b75b31b598685e))
* セッションID競合と反射イベントの発行条件を修正 ([6558a30](https://github.com/yohi/justice/commit/6558a30d31b37b6055840255907e63402456b8e9))
* セッションエラー記録と反射イベントを修正 ([364864b](https://github.com/yohi/justice/commit/364864bde7edaf8ae125e85c0f813b452458cce8))
* フォールバックマーカーの境界検証を追加 ([715556c](https://github.com/yohi/justice/commit/715556ce509564a5e13101df5a2da577b37c3593))
* レビュー解決スコープの入力処理を改善 ([2bff936](https://github.com/yohi/justice/commit/2bff93688d0400be4dea4d85f1530d4385c645e5))
* 承認済みレビュー解決の検証を強化 ([201d789](https://github.com/yohi/justice/commit/201d789907e613078665bb2051340db0ef314e53))
* 指摘事項3件への対応 ([8bfb447](https://github.com/yohi/justice/commit/8bfb44769f24b20193cbbd624f5e3244df6af7f3))
* 観測ログの整合性検証を強化 ([3ee546d](https://github.com/yohi/justice/commit/3ee546d11d160013c130465f8eeb3aa70c0f0034))
* 観測ログ投影の整合性と書込み性能を改善 ([1e16624](https://github.com/yohi/justice/commit/1e166242170cf7a981ea003417a1fbcff2f003ac))


### Performance Improvements

* **core:** PreToolUse/PostToolUse ハンドラーを Promise.all で並列化 ([dd28986](https://github.com/yohi/justice/commit/dd2898684dd6bfe5a01786b36fd72104bc2da977))
* **observation-handler:** refreshProjectionCacheの投影結果を再利用してreadAll()重複を解消 ([c83a2f8](https://github.com/yohi/justice/commit/c83a2f888b310d37b3c0f5f4e215640387c3a8ad))
* **observation-handler:** taskツール完了時のreadAll()重複実行を削減 ([6c5a508](https://github.com/yohi/justice/commit/6c5a5087fe3933ed9ad24a609e41b9b90698e057))
* **observation:** projectionCache未設定時の不要なreadAll/projectを回避 ([716ab79](https://github.com/yohi/justice/commit/716ab79c1cb3969e3dd1b0446e456c63d17de695))

## [1.1.0](https://github.com/yohi/justice/compare/v1.0.0...v1.1.0) (2026-07-25)


### Features

* CodeRabbitとDependabotを追加 ([28880ee](https://github.com/yohi/justice/commit/28880ee5606243f2c1e8c4d94e56242adb03ea6b))
* **core:** SessionStateProvider を PreToolUse/PostToolUse ライフサイクルに接続 ([8bc1879](https://github.com/yohi/justice/commit/8bc1879c7649784929a2b11319beaa0a53859eee))
* **core:** レビュー拒否検出の severity 昇格と location 正規化を改善 ([d96036b](https://github.com/yohi/justice/commit/d96036bc82a7cfe342f9f318f7d1db97a2a216fe))
* coverageとSonarCloudを統合 ([1f47490](https://github.com/yohi/justice/commit/1f47490e799a1245bed639e151eb5709b6326726))
* **v2:** adapter forwards all tool and message events ([761a6f8](https://github.com/yohi/justice/commit/761a6f84bde9cb03401cc3400f79a512c1ce77f3))
* **v2:** adapter forwards all tool and message events ([6f9fdb5](https://github.com/yohi/justice/commit/6f9fdb5fd5068cb596b3f8b95ac350f56fd24aeb))
* **v2:** Core event model and observation/decision types ([76e546d](https://github.com/yohi/justice/commit/76e546dae4d56382cdda923fb1d61af97af47980))
* **v2:** Core event model and observation/decision types ([6086d50](https://github.com/yohi/justice/commit/6086d50ce733e497119c1a14658c060ae0a91b4d))
* **v2:** deterministic review severity classifier and itemKey ([bd4fc21](https://github.com/yohi/justice/commit/bd4fc21bcedacc9ff618874a5289a10f3a940c4a))
* **v2:** deterministic review severity classifier and itemKey ([1839eb9](https://github.com/yohi/justice/commit/1839eb9279454dd5c805c1a342c38c2890de173c))
* **v2:** deterministic state projection, replay, and cache validation tests ([ffe24b8](https://github.com/yohi/justice/commit/ffe24b883eaae52cb6f68f85757827f9dfe5482c))
* **v2:** Evidence engine with source classification and declared claim extraction ([9469e74](https://github.com/yohi/justice/commit/9469e74ef450cf972618f5f337082d24befa4c92))
* **v2:** Evidence engine with source classification and declared claim extraction ([eb088bd](https://github.com/yohi/justice/commit/eb088bd0255b3e1f0ed17e92ed9c15ca734d5212))
* **v2:** implement agentId resolution and session state mapping ([b80317c](https://github.com/yohi/justice/commit/b80317c706a56dc20f04055fbef5184853848926))
* **v2:** implement agentId resolution and session state mapping ([0ec9fbb](https://github.com/yohi/justice/commit/0ec9fbbcfac0e0ac496bc73bdd12907c0cffc4b8))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([d240a89](https://github.com/yohi/justice/commit/d240a898b64b80ef9df47e3becb51366718e8e1c))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([60eb366](https://github.com/yohi/justice/commit/60eb36638bd0eacf55758145a655e3970f1afe8b))
* **v2:** implement per-shard write queue with atomic temporary appends ([f71547b](https://github.com/yohi/justice/commit/f71547bb3bf849583cfdb9f47a7895768d7a5626))
* **v2:** justice_gate dry-runツールを追加 ([cd5a304](https://github.com/yohi/justice/commit/cd5a304b4a86cac438a0a934f2138376dbb95b41))
* **v2:** justice_gate dry-runツールを追加 ([a021e02](https://github.com/yohi/justice/commit/a021e0252f1d3453a3ca49352a9d219ebdbde0ff))
* **v2:** justice_review読み取り専用ツールを追加 ([69213a1](https://github.com/yohi/justice/commit/69213a11d0445020dcad809b6f4c56064ae27f02))
* **v2:** justice_review読み取り専用ツールを追加 ([241ae40](https://github.com/yohi/justice/commit/241ae40ea63044c72031278df5ea48919274a6b3))
* **v2:** justice_status読み取り専用ツールを追加 ([dd869b9](https://github.com/yohi/justice/commit/dd869b91e19a6691a2e42b22398fd6c478489a34))
* **v2:** justice_status読み取り専用ツールを追加 ([0a74a0d](https://github.com/yohi/justice/commit/0a74a0decc2884f63a8945019f9655a61db98eca))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([341ff01](https://github.com/yohi/justice/commit/341ff014db89f033aa12866644a92fd9572b684e))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([8747fde](https://github.com/yohi/justice/commit/8747fde84d33c5ed46f3a4f7fb784e7bbee7a966))
* **v2:** message role buffer and finalized declared extraction ([6edd8e6](https://github.com/yohi/justice/commit/6edd8e61eee5739016e4b1c351fbf491ff1c6cf8))
* **v2:** message role buffer and finalized declared extraction ([892f0ea](https://github.com/yohi/justice/commit/892f0ea0c932bc0fa0a13cd9bd51d03544f83b43))
* **v2:** Phase2 observation log store一式をmasterへ統合 (task2b-4 / PR [#125](https://github.com/yohi/justice/issues/125)-128) ([c03ff83](https://github.com/yohi/justice/commit/c03ff833e808f70824ade5d02ec57dd1db96a9c9))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([7800261](https://github.com/yohi/justice/commit/7800261d4855ae096050ad36437b645b0004058b))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([048ff05](https://github.com/yohi/justice/commit/048ff05cf29e0704ce3f6dfc11530ad60e45a502))
* **v2:** session error と reflection event seam の実装 ([c7bd5b6](https://github.com/yohi/justice/commit/c7bd5b66c6ee747513f25ee5baa33aa962c5b188))
* **v2:** session_error ハンドラと reflection イベント発行をフックに配線 ([302de05](https://github.com/yohi/justice/commit/302de054ed12075486de10e4282d9f39bf425999))
* **v2:** SessionErrorRecord と ReflectionRecord の型を拡張し reflection イベントビルダーを追加 ([4b2e59a](https://github.com/yohi/justice/commit/4b2e59a29ba4157d9b6bfb954c90ca4c4b2c5f7c))
* **v2:** shard file layout, writer ID generation, and collision allocation ([1e2a99d](https://github.com/yohi/justice/commit/1e2a99d1ceecd6929d120999f816075d67d60859))
* **v2:** shard file layout, writer ID generation, and collision allocation ([2a3ee9b](https://github.com/yohi/justice/commit/2a3ee9bc9b2a87f5c8c7ae7d9794d6938839fe04))
* **v2:** shard rotation and archive sequence continuity ([3e3a48d](https://github.com/yohi/justice/commit/3e3a48d4cef701750a8c8615c86fcf35ac03ad9a))
* **v2:** shard rotation and archive sequence continuity ([153a8b0](https://github.com/yohi/justice/commit/153a8b0d0d5e7094a00477cb1857b3b88046ff9e))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([a915939](https://github.com/yohi/justice/commit/a915939299f9b1b86e91385058294e03284c5ef9))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([12a1ed1](https://github.com/yohi/justice/commit/12a1ed107054030ea713aa886f632009eb7c29fc))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([c446a68](https://github.com/yohi/justice/commit/c446a684e5bb2944942a522c517327dc161f98b8))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([3ac8721](https://github.com/yohi/justice/commit/3ac87217c19944bce09f7b4b58ccb93aff1516a6))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([07c1361](https://github.com/yohi/justice/commit/07c1361ea46f026dd3b3a92b552e953ce758969a))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([d5adc37](https://github.com/yohi/justice/commit/d5adc37c547066e6900f2c1de14a9d009df8f9fc))
* **v2:** スコープ別レビュー集約を実装 ([54819c3](https://github.com/yohi/justice/commit/54819c3030369a8badeaebac67f925fb8c3be16c))
* **v2:** スコープ別レビュー集約を実装 ([bd11f2c](https://github.com/yohi/justice/commit/bd11f2c7ddc5d178b370938677f7d2e23bd675b5))
* **v2:** ツール観測とtaskId相関を実装 ([78325cf](https://github.com/yohi/justice/commit/78325cffc66e0c3d41b9fffe46e5c7ae1db8e2b7))
* **v2:** ツール観測とtaskId相関を実装 ([f38f94f](https://github.com/yohi/justice/commit/f38f94fd58ea74f1950aa05741bd67ac035e83d4))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2ef241d](https://github.com/yohi/justice/commit/2ef241d0171d5dcdce4fe6d2e56464d9b8030867))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2a4db2e](https://github.com/yohi/justice/commit/2a4db2e509221fb531e2823197dcccd08f3f3d4e))
* **v2:** ルール評価エンジンを追加 ([5baae0f](https://github.com/yohi/justice/commit/5baae0ff7145901f1fd38263ee05442a5498b938))
* **v2:** ルール評価エンジンを追加 ([110ad21](https://github.com/yohi/justice/commit/110ad215288d6becd1982ffb7a6b99d20daef2d3))
* **v2:** レビュー観測をPostToolUseへ統合 ([c7e4be8](https://github.com/yohi/justice/commit/c7e4be82866b6c7e04a328a6ec2706da8ce3c396))
* **v2:** レビュー観測をPostToolUseへ統合 ([b5ddac7](https://github.com/yohi/justice/commit/b5ddac7dd4214c7c3aa7a03dd063ebe6afcba9ab))
* **v2:** レビュー解決フローを統合 ([ccd19e6](https://github.com/yohi/justice/commit/ccd19e697ed405499adf806fe1e03bd1444d703a))
* **v2:** 人間承認済みレビュー解決を追加 ([427fe13](https://github.com/yohi/justice/commit/427fe131ae8d3acdb3d750940d6cd2f524907713))
* **v2:** 人間承認済みレビュー解決を追加 ([9a73b07](https://github.com/yohi/justice/commit/9a73b078caa30933c9475dfa64084368e55f47d2))
* カバレッジと脆弱性スキャンを追加 ([629e33f](https://github.com/yohi/justice/commit/629e33fededca54cad2b34d11b44afeaa28d192e))
* メッセージ観測の永続化と claim 抽出警告を解消 ([75de2cc](https://github.com/yohi/justice/commit/75de2cc00022cef06c42adc175811308702124d1))
* 品質分析ワークフローを追加 ([b493a30](https://github.com/yohi/justice/commit/b493a30fd750906242473b7817291d0bc4efc8f2))


### Bug Fixes

* @types/node 26.1.1 の更新を lockfile に反映 ([2baf492](https://github.com/yohi/justice/commit/2baf49274e785baf0e0a62edb8757528e658e8db))
* 9件のレビュー指摘に対応 ([9ed18c1](https://github.com/yohi/justice/commit/9ed18c19bd0c393a998fc58f9b56a1cc71492de3))
* Bun の組み込みテストランナーではなく node_modules の vitest を使用\n\nbun test は Bun 独自の test ランナーを起動し vitest API の一部が未対応のため、\npackage.json の test スクリプトを bun run vitest run に変更。\nこれにより bun run test で 1220 テストが全てパスする。 ([379d8c0](https://github.com/yohi/justice/commit/379d8c0ce6d377d2d84ffca3f5236721860fb274))
* **ci:** actions/upload-artifactをコミットSHAでピン固定してサプライチェーン攻撃を防止 ([24462e9](https://github.com/yohi/justice/commit/24462e9118bdbb2ac4147f654ab24192fa62a42b))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([39cb612](https://github.com/yohi/justice/commit/39cb6121ac2cce5c674a72f97202cc6776eb1f7f))
* **ci:** pin GitHub Actions to full commit SHA for supply-chain security ([356896c](https://github.com/yohi/justice/commit/356896caae46b3984b9078dadc715d44ed5a89e1))
* **ci:** setup-bunアクションをコミットSHAにピン留め ([fe9af4a](https://github.com/yohi/justice/commit/fe9af4a2626c3465d32826c1942c37f412a619e6))
* **ci:** Snykワークフローに依存関係インストールステップを追加 ([673ef2a](https://github.com/yohi/justice/commit/673ef2ab3dca5009319eee1d3ae7d449dffe50ca))
* **ci:** SonarSource/sonarqube-scan-action@v8 を commit SHA に pin ([2758f00](https://github.com/yohi/justice/commit/2758f004857b7e8713765e0e566e6a0918bba661))
* CIの依存関係とSnyk失敗を修正 ([f0156a2](https://github.com/yohi/justice/commit/f0156a2c9229910c86afe8c971daf8030e3c032a))
* CI権限とSonarCloud実行を調整 ([eb197aa](https://github.com/yohi/justice/commit/eb197aac3bd315e81b2614515c1d469ad7ef19a3))
* Codecov patchカバレッジチェックをinformationalに変更 ([e3d8c07](https://github.com/yohi/justice/commit/e3d8c07b8cb4b158b0062e05a7a44fcb6636ed11))
* Codecovの除外設定を調整 ([6f9356c](https://github.com/yohi/justice/commit/6f9356c766eec2652a7f958102bd956babad7ed4))
* CodeQL/SonarCloud 品質ゲート違反を解消 ([923f269](https://github.com/yohi/justice/commit/923f269ec18e519d17597ea984f19962ff085c0d))
* CodeQLワークフローを削除しDefault setupとの競合を解消 ([63c6435](https://github.com/yohi/justice/commit/63c6435baae65bc1e0e1d507bb4b3ee2ed013680))
* CodeQL多項式正規表現警告を回避 ([159f3d9](https://github.com/yohi/justice/commit/159f3d9740650cb0fc41684c250dab07599722fb))
* CodeQL検出のReDoS脆弱性を修正（review-rejection-detectorの正規表現を安全な文字列処理に置き換え） ([59b9156](https://github.com/yohi/justice/commit/59b9156534174e9ccb614a68f05709f75b8e29f1))
* CodeRabbitレビュー指摘への対応(NaN検証/シャードキー衝突/一時ファイル残留/writerId不一致) ([529e832](https://github.com/yohi/justice/commit/529e83215f3f83a09a5f82c317331227377c4f95))
* **core,hooks:** レビュー指摘2件（Blocker降格・失敗イベント抑制）を是正 ([b2e6ed5](https://github.com/yohi/justice/commit/b2e6ed540b1d16cfbf5871841cc99ee3e386222f))
* **core:** DecisionRecordのevidenceRefsをEvidenceRef unionに拡張 ([716cef3](https://github.com/yohi/justice/commit/716cef3b7525e1da0d490d99148b8c36adb2cb5e))
* **core:** deriveItemKeyのパス境界チェックとハッシュエントロピーを修正 ([2c1afb1](https://github.com/yohi/justice/commit/2c1afb1200b97f63092082b515228afbbd928fc8))
* **core:** isSafeWriterIdの予約語チェックを大文字小文字非依存に修正 ([af71101](https://github.com/yohi/justice/commit/af711013aaeb209cbcd7f9cf97e54a50101d13d9))
* **core:** ObservationAgentIdのallowlistをコンパイル時網羅性チェック化 ([1f31fd7](https://github.com/yohi/justice/commit/1f31fd762f9dddf43124b25ea4a2b917ab9a8ea6))
* **core:** PreToolUse/PostToolUse の observation ハンドラー失敗を fail-open に ([93a5d83](https://github.com/yohi/justice/commit/93a5d838f2ea762c86d07643dbfe253afb21f8e9))
* **core:** shard-layoutのtimestamp/agentId未検証によるパストラバーサル対策 ([10e9262](https://github.com/yohi/justice/commit/10e9262e3801f107d53ce2105a913b21f424a9c4))
* **core:** spec-reviewerのペルソナ推論追加およびDockerfileのuseradd修正 ([b8275f3](https://github.com/yohi/justice/commit/b8275f33d066c474b5e41d2b2a187745a5b27b92))
* **core:** task load_skills から空文字を除外し対称的な非空チェックを維持 ([058c66e](https://github.com/yohi/justice/commit/058c66e85419b66befa95f0998732d561d262b3b))
* **core:** v1からv2へのWisdomマイグレーション時におけるペルソナ自動判定の乖離を修正 ([eb82282](https://github.com/yohi/justice/commit/eb82282407f5c4051d99dfcdc953c4681ab26681))
* **core:** WisdomStoreの公開APIをReadonlyArray&lt;WisdomEntry&gt;で不変化 ([60c59e1](https://github.com/yohi/justice/commit/60c59e1085231ff958be05378a6d8dc0708b76f8))
* **core:** レビュー指摘—本文中の否定表現でseverityが誤判定される問題を修正 ([05ca366](https://github.com/yohi/justice/commit/05ca366147d4fceaa81baf77704ff367398d11b4))
* **core:** レビュー指摘の要約ハッシュに絶対・相対パスの差が混入する問題を修正 ([15f61b7](https://github.com/yohi/justice/commit/15f61b70993b18c4a317cbdd8253e9ff0bd142f5))
* **deps:** effect v4.0.0-beta.101 へのアップデートによる型互換性を修正 ([86d1f8d](https://github.com/yohi/justice/commit/86d1f8d0fe16c0d48b3654d472174e79dfde01f2))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([3e78c51](https://github.com/yohi/justice/commit/3e78c5100d4cfe60f81e2bcff5d8c838159dc5f1))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([0ccda4e](https://github.com/yohi/justice/commit/0ccda4e10ae3a81c8d81d9e79d450909305723cc))
* devcontainerユーザー作成を堅牢化 ([428b832](https://github.com/yohi/justice/commit/428b832b51f3add2325f75ab724a74a7e037d64a))
* effect v4.0.0-beta.48 と v4.0.0-beta.101 の二重管理を解消 ([8e6769a](https://github.com/yohi/justice/commit/8e6769a0021a3c95cc002244111d8ae9034caee9))
* executeJusticeReviewTool のエラーメッセージに実際のエラー原因を含める ([96deae8](https://github.com/yohi/justice/commit/96deae8482d2be03121ffc75226fc17326a9122e))
* **gate-loader:** FileGateLoaderのエラーログをconsole.warn直書きから注入ロガーに変更 ([7d2e996](https://github.com/yohi/justice/commit/7d2e9960309813cb22f90d59cff2ebcd661cf4ca))
* **hook-response-merger:** modifiedPayload競合時にthrowせず先頭優先+警告にする ([5dce061](https://github.com/yohi/justice/commit/5dce061f451d39e93b396f85abe3655034c0bace))
* **hooks:** MessageRoleBuffer GC トリガ配線と Phase 3 進捗更新 ([67cc911](https://github.com/yohi/justice/commit/67cc91103d4761c63d0e552175937842af5f02d3))
* **hooks:** MessageRoleBuffer の GC トリガを ObservationHandler に配線（D65） ([42e3ea2](https://github.com/yohi/justice/commit/42e3ea228d6c8ad30a08b59ddf4e1dab3d5e2be7))
* **hooks:** Semgrep unsafe-formatstring を解消 ([a0a8ec8](https://github.com/yohi/justice/commit/a0a8ec8080abb40e3294587761af36a055eb918c))
* justice_status のキャッシュ障害を記録 ([123d610](https://github.com/yohi/justice/commit/123d610e355c7c1b8cd552ee5fd80edf214df6c9))
* **justice-plugin:** taskId抽出をtask-packagerの正本関数に統一 ([cc2efba](https://github.com/yohi/justice/commit/cc2efbabe13ff659e7c7be4fbee53b246c69c35b))
* **merge:** AgentMapped イベントハンドラのコンフリクト解決 ([8cacbb2](https://github.com/yohi/justice/commit/8cacbb2ad384c0bb36dbf034a7bb36eb184c22b9))
* **merge:** masterブランチのコンフリクトを解決 ([1c055c4](https://github.com/yohi/justice/commit/1c055c4e042f1611e6cabaceef4a35a19e182cb4))
* **message-role-buffer:** getPendingAssistantTextでrole未確定エントリを除外しないよう修正 ([8faae6b](https://github.com/yohi/justice/commit/8faae6b133bc9473f85f3f0eab1bd1a476545836))
* **message-role-buffer:** message.updatedのfinish確定でpartをfinalizeする ([eb7345d](https://github.com/yohi/justice/commit/eb7345d745c79d5bd4c8330d306bd7db18529d09))
* messageレコードのmessageID/finalized未検証を修正 ([b95437a](https://github.com/yohi/justice/commit/b95437ac4746c205fd63b7eab85ba60061ddd8b7))
* **observation-handler:** review検出時のworkspaceRoot正規化を統一 ([874e75e](https://github.com/yohi/justice/commit/874e75eb9fe020374e87293e4c860ad65568d50b))
* **observation-handler:** session_error時に破棄前のバッファ本文をsession_errorレコードへ退避する ([54c8823](https://github.com/yohi/justice/commit/54c88233c6ce4f72752fcb890d6a319bd56ab3ae))
* **observation-handler:** session_error記録失敗時にmessage bufferを保持する ([c8eb2e8](https://github.com/yohi/justice/commit/c8eb2e80320997af418a0ba7ad3a716684e3dfd9))
* **observation-handler:** session.error発生時にMessageRoleBufferを即時GCする ([48210b1](https://github.com/yohi/justice/commit/48210b1e3ba5973394e353d3d858fcd18557a48b))
* **observation-handler:** skill_invoked 書き込みを各イテレーションで try/catch し、途中ドロップを防止 ([8450383](https://github.com/yohi/justice/commit/845038381380eda2badea5186caa97af8d55ec14))
* **observation-handler:** skill名のtrim/非空チェックとtask summaryの分離try/catch ([c0e7b11](https://github.com/yohi/justice/commit/c0e7b117fc902783f321c494fde5ce3d2f152031))
* **observation-log-store:** shard内sequenceの物理行順改竄を検知する ([be6c546](https://github.com/yohi/justice/commit/be6c54631287230dd06960209648fac25208231d))
* **observation:** セッション終了時の観測状態を破棄 ([61d6f6e](https://github.com/yohi/justice/commit/61d6f6e60a1538701ee8ce51ad380f2729413543))
* **observation:** 指摘事項4件への対応\n\n- gc() を try/catch/finally に移動し append 成否・ファイナライズ有無に関わらず実行\n- writerId JSDoc を実態に合わせ更新\n- message レコードの declaredClaims/evidence を undefined 許容にして後方互換性を確保\n- ObservationHandler クラス JSDoc を実装に合わせ更新\n- カバレッジ向上のためのテスト追加 ([23b6426](https://github.com/yohi/justice/commit/23b64267504173e7174b5ed90d098f12d212092a))
* Phase 3 のイベント経路乖離を修正 ([e36a8bc](https://github.com/yohi/justice/commit/e36a8bc9cfdde626c9e26536c88fbe2681ef4476))
* Phase5ペルソナ解決を一貫化 ([5abe63b](https://github.com/yohi/justice/commit/5abe63bbc03184894eeb2c4d7232b08fd46b0409))
* Phase5レビュー指摘を反映 ([7572a27](https://github.com/yohi/justice/commit/7572a273359aae7a4b04c4166fe5b02abe8b48a5))
* PR [#156](https://github.com/yohi/justice/issues/156)のレビュー指摘に対応 ([aa2984e](https://github.com/yohi/justice/commit/aa2984eff898fd5ca1af562d4248ebc6a1e83a8e))
* readAll()の行単位パースエラーで同一ファイル内の以降の行が消失する問題を修正 ([6cde49b](https://github.com/yohi/justice/commit/6cde49be7de04ae1e0edf8e16cb95dcd2730c5ee))
* **redaction:** truncate マーカー長を事前に確保し、永続化文字列が 4096 文字を超えないようにする ([a25209b](https://github.com/yohi/justice/commit/a25209ba822dfd8e864fee964ff8a6e625acd632))
* review_observed itemのsummary/location未検証を修正 ([258dce2](https://github.com/yohi/justice/commit/258dce270435a1ab72c6c1b9e70a6e2a810bf7f4))
* **review-severity:** cwd外の絶対パスとの正規化衝突を修正 ([07afebf](https://github.com/yohi/justice/commit/07afebf6ad003fc8efd6ff3fc6353c931613e8e3))
* **runtime,core,hooks:** 設計監査3件の指摘事項を是正 ([f5a4933](https://github.com/yohi/justice/commit/f5a4933c184fe2f1ea430e2911a0aac8d01f2925))
* **runtime:** ②の失敗でも③を止めない ([54ecc12](https://github.com/yohi/justice/commit/54ecc12fc20a74665c9fef82ee4bcaebf35ed4a4))
* **runtime:** allocateWriterIdの無制限再帰をイテレーティブループに変更 ([5a603bb](https://github.com/yohi/justice/commit/5a603bb948b4203832646ffc66db3aa1dc511063))
* **runtime:** justice_gate の説明文に task_complete トリガー制約を明記 ([45f8b0f](https://github.com/yohi/justice/commit/45f8b0f8bf882dd6a757226502c606dc5ae0ecb9))
* **runtime:** reflection記録の..トラバーサル検証とmessageSignaledコメントを修正 ([c5c8a01](https://github.com/yohi/justice/commit/c5c8a017f8535fe536fba9a648dc65a5d91134f1))
* **runtime:** session_errorレコードの型検証失敗をTypeErrorに統一 ([ae08a33](https://github.com/yohi/justice/commit/ae08a3392d74daf743097699a51888dbfb086552))
* **runtime:** state.jsonキャッシュのwrite失敗時tmpファイルリークと検証漏れを修正 ([21cdcdd](https://github.com/yohi/justice/commit/21cdcdd222607a86b85d33dd5faf3e74db53a2f4))
* **runtime:** write-queueのrename失敗時の一時ファイルリークとsequencesマップの蓄積を解消 ([370d9d3](https://github.com/yohi/justice/commit/370d9d304d5bcceed0e225bd2803474242ce56f2))
* **runtime:** セッション終了時にwrite-queueのシャードキャッシュを解放してメモリリークを防止 ([3a08c93](https://github.com/yohi/justice/commit/3a08c93de38b49cddc5aa23689ec5aa35b1c9c0e))
* **runtime:** レビュー指摘4件への対応（AgentMappedエラー分離・taskId抽出・readonly/writerIdコメント） ([535c791](https://github.com/yohi/justice/commit/535c79133c9f2edae6a303e276c5dced57882db9))
* **runtime:** 旧スキーマ message レコードの後方互換性を確保 ([4353c5f](https://github.com/yohi/justice/commit/4353c5f12c79055674d6ce7e8eb28c99cd526328))
* **runtime:** 配列sortに比較関数を指定して並び順を決定的にする ([b7a776e](https://github.com/yohi/justice/commit/b7a776ebcb860f5f4ac8dec3501045e2f7e33d1c))
* **secret-detector:** redact() で同種の秘密情報を全件マスク ([f5e776c](https://github.com/yohi/justice/commit/f5e776c39dfcf139c3c16ae7b8edcc8a2788e87a))
* **security:** 一時ファイル名の乱数生成をcrypto.randomUUIDに変更 ([75c95d4](https://github.com/yohi/justice/commit/75c95d48c183452261b360de2625a9434b996933))
* **semgrep:** グローバル除外をインライン抑制に変更 ([3a11e1a](https://github.com/yohi/justice/commit/3a11e1abdcf213e1335a92ebde7582def0248b54))
* Semgrepをクラウド非依存化 ([db088ea](https://github.com/yohi/justice/commit/db088ea39c38d08cf360275062961da82af7af74))
* session_errorの本文保存と監査文書の乖離を是正 ([a0b2d98](https://github.com/yohi/justice/commit/a0b2d981a42924fa451c4103bbadf2daaca5f92b))
* SessionStateProvider に lifecycle/generation guard を追加 ([657b883](https://github.com/yohi/justice/commit/657b8835d0653225a6c072b9a277baf9bc05dd6f))
* SessionStateProvider に lifecycle/generation guard を追加 ([8219dcb](https://github.com/yohi/justice/commit/8219dcb3932a6221ccf74f6c255ddeb44af2b5ea))
* SessionStateProvider の lifecycle/generation guard と race-condition 修正 ([4ce4ff1](https://github.com/yohi/justice/commit/4ce4ff146f809e5274fd33cec63920501ce72bd5))
* SessionStateProvider のセッションクリーンアップと同期 API を修正 ([3eee36a](https://github.com/yohi/justice/commit/3eee36a5198b3781b0723f5c0e00f80cdaf65eb7))
* Snykアクションを固定 ([cfab184](https://github.com/yohi/justice/commit/cfab184b8a59bdc16d15d2447bdb06664f2b41a2))
* SonarCloud artifact パス解決 - LCOV ファイル検出失敗の修正 ([30aa486](https://github.com/yohi/justice/commit/30aa4864a2b77ad5445e21858520301cc598a232))
* SonarCloud CI permission と artifact 転送の修正 ([a015324](https://github.com/yohi/justice/commit/a015324fdd3ad7076fa94955147621c0ede9b54c))
* SonarCloud coverage artifact の持続的な保存（git checkout リセット対策） ([a69c593](https://github.com/yohi/justice/commit/a69c59364f4f1098a788bc9b7d4fbe3d641c333e))
* SonarCloud new code definition を previous_version に設定 ([38c91b9](https://github.com/yohi/justice/commit/38c91b9bbbddab73f78f0e7a53ac00a7b199eb9e))
* SonarCloud除外設定とパスフォールバックを修正 ([8abd77e](https://github.com/yohi/justice/commit/8abd77ee84cf05eba20bd7fb8934645220adfca5))
* state projection のコードレビュー指摘4件に対応 ([521b80e](https://github.com/yohi/justice/commit/521b80ec98a23988a458946bbc55cd3ec02c251a))
* state.jsonキャッシュのコードレビュー指摘4件に対応 ([e4a343f](https://github.com/yohi/justice/commit/e4a343f08bf78415754059d7b972256147dcae9b))
* task成功時のreflection eventがplan未更新でも発行される問題を修正 ([dad9154](https://github.com/yohi/justice/commit/dad9154947a8641438a021562c6b448bce35f832))
* **test:** CI環境で/tmp/test-workspaceが存在しない問題を修正 ([5b0db87](https://github.com/yohi/justice/commit/5b0db87ea33ff484b097f4d2c072bcf51c594c09))
* **test:** projection cache readAll 例外の fail-open 検証を有効化 ([20f2ba3](https://github.com/yohi/justice/commit/20f2ba31a04c330d90f599018ddb46f4b2a31f8f))
* **tests:** FF-001のコアimport検出でfromトラッキングにより偽陽性を排除 ([793ab4a](https://github.com/yohi/justice/commit/793ab4ac62e7f078c3b7d2f23d3bb736f204d579))
* **tests:** observation-handler-gateの空スコープ依存PASSテストを修正 ([9f82601](https://github.com/yohi/justice/commit/9f826014ddc159e6e51e2dce244cba3b3cebc66e))
* **test:** アーキテクチャ境界テストの検出漏れとコメント除去の偽陰性を修正 ([3c5c2ed](https://github.com/yohi/justice/commit/3c5c2ed766b751707bffb15513db0526123b2e3e))
* **v2:** classifier のラッパー前置対応と inline-read のインタプリタ限定 ([b8acbc1](https://github.com/yohi/justice/commit/b8acbc14c1951e05512fa0fad463a37a70d78955))
* **v2:** Codecov対応 ([f1bcd38](https://github.com/yohi/justice/commit/f1bcd38b3991871fa3924584e2488d86aaa43604))
* **v2:** declared-claim の outcome 判定を fail 優先に統一 ([2367822](https://github.com/yohi/justice/commit/2367822a917aaf79bdfc23a992179e548c8df1c5))
* **v2:** declared-claim の pass/fail 語形を拡張し粗い信号スコープを明記 ([db9edb7](https://github.com/yohi/justice/commit/db9edb740f40bdae53fcef896c22bb38f88bd500))
* **v2:** declared-claim-extractor でテスト失敗検出と過去形 pass 判定を対称化 ([de6a7e1](https://github.com/yohi/justice/commit/de6a7e14b1c6c2e1138a49dcc1a6a54375b489fe))
* **v2:** evidence-engine で metadata.error を task 分岐より優先 ([628cc68](https://github.com/yohi/justice/commit/628cc686358befe08d16145bc66a6aa4a724adad))
* **v2:** FF-001の複数行import検出漏れを修正する ([b05e4e6](https://github.com/yohi/justice/commit/b05e4e621f1a5d02ef0c0949c4621913cc0f9b57))
* **v2:** finalize()でlastUpdatedAtが更新されずgc()が誤って退避する不整合を修正 ([9405f65](https://github.com/yohi/justice/commit/9405f65e44b52936452999de075ecd13091b87f9))
* **v2:** gate-loaderの空ファイル無警告フォールバックとformat string安全性を修正 ([dfc16a7](https://github.com/yohi/justice/commit/dfc16a77767755f2b074de64ecbe0c1d1b24bf31))
* **v2:** gate定義スキーマの未知キーをstrictObjectで拒否 ([53fb7d5](https://github.com/yohi/justice/commit/53fb7d5db90c55d8d0570acbd1546e4b962c72da))
* **v2:** gate定義のtriggerフィールドをstrictObject化して未知キーを拒否 ([a469ea9](https://github.com/yohi/justice/commit/a469ea9b0a7d1640ac4c3c907ee9b82ac76cdb49))
* **v2:** justice toolsのread-only境界とfail-fast順序を強化する ([6004e6b](https://github.com/yohi/justice/commit/6004e6b6e0d7b169580471beaeeea3e711250c2d))
* **v2:** justice_statusのキャッシュ書き込み失敗を非致命化する ([18c0d3a](https://github.com/yohi/justice/commit/18c0d3ab9f5ee53d481bd62ddbb1c594c40a093e))
* **v2:** OUTPUT_FAIL_PATTERN から error 語を除外し合格出力の誤分類を修正 ([b21fa21](https://github.com/yohi/justice/commit/b21fa217801be95b9012f1ae6a82916c5fa4c2f6))
* **v2:** review_open_itemsで一部スコープ未観測でもPASSしてしまう不整合を修正 ([a4ae7f2](https://github.com/yohi/justice/commit/a4ae7f2cd4a9542e861f91b4cbc2dd6a6b429926))
* **v2:** review-scope.test.tsのProjectedState schemaVersionフィクスチャを2に更新 ([8f2764a](https://github.com/yohi/justice/commit/8f2764a2c24ef7dd3ce66f0945c95d19af823c72))
* **v2:** rule-evaluation-engineの欠落証跡・違反判定の不整合を修正 ([fd2edea](https://github.com/yohi/justice/commit/fd2edea6f2364d9731faa1158a28e232de2c0792))
* **v2:** task 出力の basis を unparsed 化し SelfEvidenceRef の kind 欠落を修正 ([01a3926](https://github.com/yohi/justice/commit/01a39264703423e53a11cdf5941b74b6bf747aad))
* **v2:** truncate() でサロゲートペア分割による不正 UTF-16 を防止 ([928bf88](https://github.com/yohi/justice/commit/928bf8876eefa516a12b981149c3062ed18c6144))
* **v2:** レビュー集約の境界と解析を堅牢化 ([dcb28a3](https://github.com/yohi/justice/commit/dcb28a3c4de2c386fa4d71ebafaf01fb261018d9))
* v2基盤のイベント経路と検証契約を是正 ([a6d797a](https://github.com/yohi/justice/commit/a6d797af6b39e397b15039f1fdf202c4a95a2b00))
* v2基盤のイベント経路と検証契約を是正 ([581ed95](https://github.com/yohi/justice/commit/581ed950c23e2801b52e0aaecea3dccd1372b3e3))
* **v2:** 未知の実行系コマンドを command_exec に分類しファイル読取と両立 ([df67ffa](https://github.com/yohi/justice/commit/df67ffa65f83fd2e393a882144450593b430344d))
* **v2:** 監査で判明した観測境界を是正する ([485f571](https://github.com/yohi/justice/commit/485f571d6685a9eb2593d46538584b6d0f63281a))
* **v2:** 設計監査で判明した12件の観測境界・判定境界の乖離を是正 ([84da39a](https://github.com/yohi/justice/commit/84da39a4eb49143b8cb4471114a0ba9b38425832))
* **v2:** 設計監査の乖離と観測境界を是正 ([05701ab](https://github.com/yohi/justice/commit/05701ab25def7231c406814eb32b2a27625008ec))
* **v2:** 設計監査の乖離を是正する ([b4728e9](https://github.com/yohi/justice/commit/b4728e90c5a047c1d109dff767294e2d61fec9c9))
* **v2:** 証拠エンジンの語彙同期・スニペットのサロゲート安全化・redaction 一元化 ([03b1ec9](https://github.com/yohi/justice/commit/03b1ec9f6417c9120f0070faff039cb396699c1a))
* **v2:** 証拠とレビューsnapshotの信頼境界を強化 ([f0115ce](https://github.com/yohi/justice/commit/f0115ce36a365f7ae3d6d61b170c2bb473cda3bc))
* **workflows:** アクションのピン留めを修正 ([9d4a5ec](https://github.com/yohi/justice/commit/9d4a5ec2c9f913cfcc7f7da16b8a9c943181c27c))
* コードレビュー指摘への対応(evidence型検証/NaNガード/shardパス解析の共通化) ([e427245](https://github.com/yohi/justice/commit/e4272458627c8eda2f7cc5492da689bb46b6930e))
* シャードローテーションのコードレビュー指摘3件に対応 ([046df39](https://github.com/yohi/justice/commit/046df39c04f7706e2d30d70136b75b31b598685e))
* セッションID競合と反射イベントの発行条件を修正 ([6558a30](https://github.com/yohi/justice/commit/6558a30d31b37b6055840255907e63402456b8e9))
* セッションエラー記録と反射イベントを修正 ([364864b](https://github.com/yohi/justice/commit/364864bde7edaf8ae125e85c0f813b452458cce8))
* レビュー解決スコープの入力処理を改善 ([2bff936](https://github.com/yohi/justice/commit/2bff93688d0400be4dea4d85f1530d4385c645e5))
* 可視性の明示と dominant_override 衝突時のペルソナ乖離の解消 ([a5bfe4e](https://github.com/yohi/justice/commit/a5bfe4e840276b58f2faedc970a058c04967ca63))
* 承認済みレビュー解決の検証を強化 ([201d789](https://github.com/yohi/justice/commit/201d789907e613078665bb2051340db0ef314e53))
* 指摘事項3件への対応 ([8bfb447](https://github.com/yohi/justice/commit/8bfb44769f24b20193cbbd624f5e3244df6af7f3))
* 空配列時の loadSkills フォールバック対応 ([884cfa6](https://github.com/yohi/justice/commit/884cfa67531c9e8ce9267b4dc235e90ca2f4ea0a))
* 観測ログの整合性検証を強化 ([3ee546d](https://github.com/yohi/justice/commit/3ee546d11d160013c130465f8eeb3aa70c0f0034))
* 観測ログ投影の整合性と書込み性能を改善 ([1e16624](https://github.com/yohi/justice/commit/1e166242170cf7a981ea003417a1fbcff2f003ac))


### Performance Improvements

* **core:** PreToolUse/PostToolUse ハンドラーを Promise.all で並列化 ([dd28986](https://github.com/yohi/justice/commit/dd2898684dd6bfe5a01786b36fd72104bc2da977))
* **observation-handler:** refreshProjectionCacheの投影結果を再利用してreadAll()重複を解消 ([c83a2f8](https://github.com/yohi/justice/commit/c83a2f888b310d37b3c0f5f4e215640387c3a8ad))
* **observation-handler:** taskツール完了時のreadAll()重複実行を削減 ([6c5a508](https://github.com/yohi/justice/commit/6c5a5087fe3933ed9ad24a609e41b9b90698e057))
* **observation:** projectionCache未設定時の不要なreadAll/projectを回避 ([716ab79](https://github.com/yohi/justice/commit/716ab79c1cb3969e3dd1b0446e456c63d17de695))

## 1.0.0 (2026-07-24)


### Features

* CodeRabbitとDependabotを追加 ([28880ee](https://github.com/yohi/justice/commit/28880ee5606243f2c1e8c4d94e56242adb03ea6b))
* **core:** mergePostToolUseResponses for combining HookResponses ([220677c](https://github.com/yohi/justice/commit/220677c7d82f8602bedc564e388da44df3e66932))
* **core:** PlanCompletionDetectorにA+Bハイブリッド検出機能を追加 ([d8cd879](https://github.com/yohi/justice/commit/d8cd879a62254d87000d63576f1bbb301edea3ba))
* **core:** SessionStateProvider を PreToolUse/PostToolUse ライフサイクルに接続 ([8bc1879](https://github.com/yohi/justice/commit/8bc1879c7649784929a2b11319beaa0a53859eee))
* **core:** レビュー拒否検出の severity 昇格と location 正規化を改善 ([d96036b](https://github.com/yohi/justice/commit/d96036bc82a7cfe342f9f318f7d1db97a2a216fe))
* coverageとSonarCloudを統合 ([1f47490](https://github.com/yohi/justice/commit/1f47490e799a1245bed639e151eb5709b6326726))
* **phase4:** implement SDD native error handling gap fixes ([0b81cba](https://github.com/yohi/justice/commit/0b81cba2c2a41f6b9df43b99c9a189cd7242205f))
* **plan-bridge:** implement Atlas dynamic guidance and Sisyphus Wisdom persistence ([c422dac](https://github.com/yohi/justice/commit/c422dac3bce0e4b2a098892e9f76bcf1740f6117))
* **v2:** adapter forwards all tool and message events ([761a6f8](https://github.com/yohi/justice/commit/761a6f84bde9cb03401cc3400f79a512c1ce77f3))
* **v2:** adapter forwards all tool and message events ([6f9fdb5](https://github.com/yohi/justice/commit/6f9fdb5fd5068cb596b3f8b95ac350f56fd24aeb))
* **v2:** Core event model and observation/decision types ([76e546d](https://github.com/yohi/justice/commit/76e546dae4d56382cdda923fb1d61af97af47980))
* **v2:** Core event model and observation/decision types ([6086d50](https://github.com/yohi/justice/commit/6086d50ce733e497119c1a14658c060ae0a91b4d))
* **v2:** deterministic review severity classifier and itemKey ([bd4fc21](https://github.com/yohi/justice/commit/bd4fc21bcedacc9ff618874a5289a10f3a940c4a))
* **v2:** deterministic review severity classifier and itemKey ([1839eb9](https://github.com/yohi/justice/commit/1839eb9279454dd5c805c1a342c38c2890de173c))
* **v2:** deterministic state projection, replay, and cache validation tests ([ffe24b8](https://github.com/yohi/justice/commit/ffe24b883eaae52cb6f68f85757827f9dfe5482c))
* **v2:** Evidence engine with source classification and declared claim extraction ([9469e74](https://github.com/yohi/justice/commit/9469e74ef450cf972618f5f337082d24befa4c92))
* **v2:** Evidence engine with source classification and declared claim extraction ([eb088bd](https://github.com/yohi/justice/commit/eb088bd0255b3e1f0ed17e92ed9c15ca734d5212))
* **v2:** implement agentId resolution and session state mapping ([b80317c](https://github.com/yohi/justice/commit/b80317c706a56dc20f04055fbef5184853848926))
* **v2:** implement agentId resolution and session state mapping ([0ec9fbb](https://github.com/yohi/justice/commit/0ec9fbbcfac0e0ac496bc73bdd12907c0cffc4b8))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([d240a89](https://github.com/yohi/justice/commit/d240a898b64b80ef9df47e3becb51366718e8e1c))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([60eb366](https://github.com/yohi/justice/commit/60eb36638bd0eacf55758145a655e3970f1afe8b))
* **v2:** implement per-shard write queue with atomic temporary appends ([f71547b](https://github.com/yohi/justice/commit/f71547bb3bf849583cfdb9f47a7895768d7a5626))
* **v2:** justice_gate dry-runツールを追加 ([cd5a304](https://github.com/yohi/justice/commit/cd5a304b4a86cac438a0a934f2138376dbb95b41))
* **v2:** justice_gate dry-runツールを追加 ([a021e02](https://github.com/yohi/justice/commit/a021e0252f1d3453a3ca49352a9d219ebdbde0ff))
* **v2:** justice_review読み取り専用ツールを追加 ([69213a1](https://github.com/yohi/justice/commit/69213a11d0445020dcad809b6f4c56064ae27f02))
* **v2:** justice_review読み取り専用ツールを追加 ([241ae40](https://github.com/yohi/justice/commit/241ae40ea63044c72031278df5ea48919274a6b3))
* **v2:** justice_status読み取り専用ツールを追加 ([dd869b9](https://github.com/yohi/justice/commit/dd869b91e19a6691a2e42b22398fd6c478489a34))
* **v2:** justice_status読み取り専用ツールを追加 ([0a74a0d](https://github.com/yohi/justice/commit/0a74a0decc2884f63a8945019f9655a61db98eca))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([341ff01](https://github.com/yohi/justice/commit/341ff014db89f033aa12866644a92fd9572b684e))
* **v2:** JusticePlugin routing guard for all tools + observation handler + merge tests ([8747fde](https://github.com/yohi/justice/commit/8747fde84d33c5ed46f3a4f7fb784e7bbee7a966))
* **v2:** message role buffer and finalized declared extraction ([6edd8e6](https://github.com/yohi/justice/commit/6edd8e61eee5739016e4b1c351fbf491ff1c6cf8))
* **v2:** message role buffer and finalized declared extraction ([892f0ea](https://github.com/yohi/justice/commit/892f0ea0c932bc0fa0a13cd9bd51d03544f83b43))
* **v2:** Phase2 observation log store一式をmasterへ統合 (task2b-4 / PR [#125](https://github.com/yohi/justice/issues/125)-128) ([c03ff83](https://github.com/yohi/justice/commit/c03ff833e808f70824ade5d02ec57dd1db96a9c9))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([7800261](https://github.com/yohi/justice/commit/7800261d4855ae096050ad36437b645b0004058b))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([048ff05](https://github.com/yohi/justice/commit/048ff05cf29e0704ce3f6dfc11530ad60e45a502))
* **v2:** session error と reflection event seam の実装 ([c7bd5b6](https://github.com/yohi/justice/commit/c7bd5b66c6ee747513f25ee5baa33aa962c5b188))
* **v2:** session_error ハンドラと reflection イベント発行をフックに配線 ([302de05](https://github.com/yohi/justice/commit/302de054ed12075486de10e4282d9f39bf425999))
* **v2:** SessionErrorRecord と ReflectionRecord の型を拡張し reflection イベントビルダーを追加 ([4b2e59a](https://github.com/yohi/justice/commit/4b2e59a29ba4157d9b6bfb954c90ca4c4b2c5f7c))
* **v2:** shard file layout, writer ID generation, and collision allocation ([1e2a99d](https://github.com/yohi/justice/commit/1e2a99d1ceecd6929d120999f816075d67d60859))
* **v2:** shard file layout, writer ID generation, and collision allocation ([2a3ee9b](https://github.com/yohi/justice/commit/2a3ee9bc9b2a87f5c8c7ae7d9794d6938839fe04))
* **v2:** shard rotation and archive sequence continuity ([3e3a48d](https://github.com/yohi/justice/commit/3e3a48d4cef701750a8c8615c86fcf35ac03ad9a))
* **v2:** shard rotation and archive sequence continuity ([153a8b0](https://github.com/yohi/justice/commit/153a8b0d0d5e7094a00477cb1857b3b88046ff9e))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([a915939](https://github.com/yohi/justice/commit/a915939299f9b1b86e91385058294e03284c5ef9))
* **v2:** skill呼び出しとtask要約宣言証拠を記録 ([12a1ed1](https://github.com/yohi/justice/commit/12a1ed107054030ea713aa886f632009eb7c29fc))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([c446a68](https://github.com/yohi/justice/commit/c446a684e5bb2944942a522c517327dc161f98b8))
* **v2:** ゲート定義スキーマとYAMLパーサーを追加 ([3ac8721](https://github.com/yohi/justice/commit/3ac87217c19944bce09f7b4b58ccb93aff1516a6))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([07c1361](https://github.com/yohi/justice/commit/07c1361ea46f026dd3b3a92b552e953ce758969a))
* **v2:** ゲート評価トリガーとDecisionRecord追記を実装 ([d5adc37](https://github.com/yohi/justice/commit/d5adc37c547066e6900f2c1de14a9d009df8f9fc))
* **v2:** スコープ別レビュー集約を実装 ([54819c3](https://github.com/yohi/justice/commit/54819c3030369a8badeaebac67f925fb8c3be16c))
* **v2:** スコープ別レビュー集約を実装 ([bd11f2c](https://github.com/yohi/justice/commit/bd11f2c7ddc5d178b370938677f7d2e23bd675b5))
* **v2:** ツール観測とtaskId相関を実装 ([78325cf](https://github.com/yohi/justice/commit/78325cffc66e0c3d41b9fffe46e5c7ae1db8e2b7))
* **v2:** ツール観測とtaskId相関を実装 ([f38f94f](https://github.com/yohi/justice/commit/f38f94fd58ea74f1950aa05741bd67ac035e83d4))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2ef241d](https://github.com/yohi/justice/commit/2ef241d0171d5dcdce4fe6d2e56464d9b8030867))
* **v2:** デフォルトゲートとゲートローダーを追加 ([2a4db2e](https://github.com/yohi/justice/commit/2a4db2e509221fb531e2823197dcccd08f3f3d4e))
* **v2:** ルール評価エンジンを追加 ([5baae0f](https://github.com/yohi/justice/commit/5baae0ff7145901f1fd38263ee05442a5498b938))
* **v2:** ルール評価エンジンを追加 ([110ad21](https://github.com/yohi/justice/commit/110ad215288d6becd1982ffb7a6b99d20daef2d3))
* **v2:** レビュー観測をPostToolUseへ統合 ([c7e4be8](https://github.com/yohi/justice/commit/c7e4be82866b6c7e04a328a6ec2706da8ce3c396))
* **v2:** レビュー観測をPostToolUseへ統合 ([b5ddac7](https://github.com/yohi/justice/commit/b5ddac7dd4214c7c3aa7a03dd063ebe6afcba9ab))
* **v2:** レビュー解決フローを統合 ([ccd19e6](https://github.com/yohi/justice/commit/ccd19e697ed405499adf806fe1e03bd1444d703a))
* **v2:** 人間承認済みレビュー解決を追加 ([427fe13](https://github.com/yohi/justice/commit/427fe131ae8d3acdb3d750940d6cd2f524907713))
* **v2:** 人間承認済みレビュー解決を追加 ([9a73b07](https://github.com/yohi/justice/commit/9a73b078caa30933c9475dfa64084368e55f47d2))
* カバレッジと脆弱性スキャンを追加 ([629e33f](https://github.com/yohi/justice/commit/629e33fededca54cad2b34d11b44afeaa28d192e))
* メッセージ観測の永続化と claim 抽出警告を解消 ([75de2cc](https://github.com/yohi/justice/commit/75de2cc00022cef06c42adc175811308702124d1))
* 品質分析ワークフローを追加 ([b493a30](https://github.com/yohi/justice/commit/b493a30fd750906242473b7817291d0bc4efc8f2))


### Bug Fixes

* 9件のレビュー指摘に対応 ([9ed18c1](https://github.com/yohi/justice/commit/9ed18c19bd0c393a998fc58f9b56a1cc71492de3))
* **bridge:** デバッグ抽出ゲートの厳密化、タスクID優先解決によるレースコンディション解消、およびエラー時の Prometheus 却下ストリーク保護 ([4e79f43](https://github.com/yohi/justice/commit/4e79f43ddb2ae0684f55cf10c92d05d3a12b021f))
* Bun の組み込みテストランナーではなく node_modules の vitest を使用\n\nbun test は Bun 独自の test ランナーを起動し vitest API の一部が未対応のため、\npackage.json の test スクリプトを bun run vitest run に変更。\nこれにより bun run test で 1220 テストが全てパスする。 ([379d8c0](https://github.com/yohi/justice/commit/379d8c0ce6d377d2d84ffca3f5236721860fb274))
* **ci:** setup-bunアクションをコミットSHAにピン留め ([fe9af4a](https://github.com/yohi/justice/commit/fe9af4a2626c3465d32826c1942c37f412a619e6))
* **ci:** Snykワークフローに依存関係インストールステップを追加 ([673ef2a](https://github.com/yohi/justice/commit/673ef2ab3dca5009319eee1d3ae7d449dffe50ca))
* CIの依存関係とSnyk失敗を修正 ([f0156a2](https://github.com/yohi/justice/commit/f0156a2c9229910c86afe8c971daf8030e3c032a))
* CI権限とSonarCloud実行を調整 ([eb197aa](https://github.com/yohi/justice/commit/eb197aac3bd315e81b2614515c1d469ad7ef19a3))
* Codecov patchカバレッジチェックをinformationalに変更 ([e3d8c07](https://github.com/yohi/justice/commit/e3d8c07b8cb4b158b0062e05a7a44fcb6636ed11))
* Codecovの除外設定を調整 ([6f9356c](https://github.com/yohi/justice/commit/6f9356c766eec2652a7f958102bd956babad7ed4))
* CodeQL/SonarCloud 品質ゲート違反を解消 ([923f269](https://github.com/yohi/justice/commit/923f269ec18e519d17597ea984f19962ff085c0d))
* CodeQLワークフローを削除しDefault setupとの競合を解消 ([63c6435](https://github.com/yohi/justice/commit/63c6435baae65bc1e0e1d507bb4b3ee2ed013680))
* CodeQL多項式正規表現警告を回避 ([159f3d9](https://github.com/yohi/justice/commit/159f3d9740650cb0fc41684c250dab07599722fb))
* CodeQL検出のReDoS脆弱性を修正（review-rejection-detectorの正規表現を安全な文字列処理に置き換え） ([59b9156](https://github.com/yohi/justice/commit/59b9156534174e9ccb614a68f05709f75b8e29f1))
* CodeRabbitレビュー指摘への対応(NaN検証/シャードキー衝突/一時ファイル残留/writerId不一致) ([529e832](https://github.com/yohi/justice/commit/529e83215f3f83a09a5f82c317331227377c4f95))
* **core,hooks:** コードレビュー指摘への対応およびフォーマットの適用 ([32d754a](https://github.com/yohi/justice/commit/32d754a7ac89e58b0a1351ed88db348bfb19c4d7))
* **core,hooks:** レビュー指摘2件（Blocker降格・失敗イベント抑制）を是正 ([b2e6ed5](https://github.com/yohi/justice/commit/b2e6ed540b1d16cfbf5871841cc99ee3e386222f))
* **core:** DecisionRecordのevidenceRefsをEvidenceRef unionに拡張 ([716cef3](https://github.com/yohi/justice/commit/716cef3b7525e1da0d490d99148b8c36adb2cb5e))
* **core:** deriveItemKeyのパス境界チェックとハッシュエントロピーを修正 ([2c1afb1](https://github.com/yohi/justice/commit/2c1afb1200b97f63092082b515228afbbd928fc8))
* **core:** isSafeWriterIdの予約語チェックを大文字小文字非依存に修正 ([af71101](https://github.com/yohi/justice/commit/af711013aaeb209cbcd7f9cf97e54a50101d13d9))
* **core:** ObservationAgentIdのallowlistをコンパイル時網羅性チェック化 ([1f31fd7](https://github.com/yohi/justice/commit/1f31fd762f9dddf43124b25ea4a2b917ab9a8ea6))
* **core:** PreToolUse/PostToolUse の observation ハンドラー失敗を fail-open に ([93a5d83](https://github.com/yohi/justice/commit/93a5d838f2ea762c86d07643dbfe253afb21f8e9))
* **core:** shard-layoutのtimestamp/agentId未検証によるパストラバーサル対策 ([10e9262](https://github.com/yohi/justice/commit/10e9262e3801f107d53ce2105a913b21f424a9c4))
* **core:** spec-reviewerのペルソナ推論追加およびDockerfileのuseradd修正 ([b8275f3](https://github.com/yohi/justice/commit/b8275f33d066c474b5e41d2b2a187745a5b27b92))
* **core:** task load_skills から空文字を除外し対称的な非空チェックを維持 ([058c66e](https://github.com/yohi/justice/commit/058c66e85419b66befa95f0998732d561d262b3b))
* **core:** v1からv2へのWisdomマイグレーション時におけるペルソナ自動判定の乖離を修正 ([eb82282](https://github.com/yohi/justice/commit/eb82282407f5c4051d99dfcdc953c4681ab26681))
* **core:** WisdomStoreの公開APIをReadonlyArray&lt;WisdomEntry&gt;で不変化 ([60c59e1](https://github.com/yohi/justice/commit/60c59e1085231ff958be05378a6d8dc0708b76f8))
* **core:** レビュー指摘—本文中の否定表現でseverityが誤判定される問題を修正 ([05ca366](https://github.com/yohi/justice/commit/05ca366147d4fceaa81baf77704ff367398d11b4))
* **core:** レビュー指摘の要約ハッシュに絶対・相対パスの差が混入する問題を修正 ([15f61b7](https://github.com/yohi/justice/commit/15f61b70993b18c4a317cbdd8253e9ff0bd142f5))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([3e78c51](https://github.com/yohi/justice/commit/3e78c5100d4cfe60f81e2bcff5d8c838159dc5f1))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([0ccda4e](https://github.com/yohi/justice/commit/0ccda4e10ae3a81c8d81d9e79d450909305723cc))
* devcontainerユーザー作成を堅牢化 ([428b832](https://github.com/yohi/justice/commit/428b832b51f3add2325f75ab724a74a7e037d64a))
* executeJusticeReviewTool のエラーメッセージに実際のエラー原因を含める ([96deae8](https://github.com/yohi/justice/commit/96deae8482d2be03121ffc75226fc17326a9122e))
* **gate-loader:** FileGateLoaderのエラーログをconsole.warn直書きから注入ロガーに変更 ([7d2e996](https://github.com/yohi/justice/commit/7d2e9960309813cb22f90d59cff2ebcd661cf4ca))
* **hook-response-merger:** modifiedPayload競合時にthrowせず先頭優先+警告にする ([5dce061](https://github.com/yohi/justice/commit/5dce061f451d39e93b396f85abe3655034c0bace))
* **hooks:** MessageRoleBuffer GC トリガ配線と Phase 3 進捗更新 ([67cc911](https://github.com/yohi/justice/commit/67cc91103d4761c63d0e552175937842af5f02d3))
* **hooks:** MessageRoleBuffer の GC トリガを ObservationHandler に配線（D65） ([42e3ea2](https://github.com/yohi/justice/commit/42e3ea228d6c8ad30a08b59ddf4e1dab3d5e2be7))
* **hooks:** Semgrep unsafe-formatstring を解消 ([a0a8ec8](https://github.com/yohi/justice/commit/a0a8ec8080abb40e3294587761af36a055eb918c))
* justice_status のキャッシュ障害を記録 ([123d610](https://github.com/yohi/justice/commit/123d610e355c7c1b8cd552ee5fd80edf214df6c9))
* **justice-plugin:** mergePostToolUseResponsesでmodifiedPayloadを保持するように修正 ([9f20fe2](https://github.com/yohi/justice/commit/9f20fe2b48651aa41abf42b985ce922fb710b9dc))
* **justice-plugin:** taskId抽出をtask-packagerの正本関数に統一 ([cc2efba](https://github.com/yohi/justice/commit/cc2efbabe13ff659e7c7be4fbee53b246c69c35b))
* **merge:** AgentMapped イベントハンドラのコンフリクト解決 ([8cacbb2](https://github.com/yohi/justice/commit/8cacbb2ad384c0bb36dbf034a7bb36eb184c22b9))
* **merge:** masterブランチのコンフリクトを解決 ([1c055c4](https://github.com/yohi/justice/commit/1c055c4e042f1611e6cabaceef4a35a19e182cb4))
* **message-role-buffer:** getPendingAssistantTextでrole未確定エントリを除外しないよう修正 ([8faae6b](https://github.com/yohi/justice/commit/8faae6b133bc9473f85f3f0eab1bd1a476545836))
* **message-role-buffer:** message.updatedのfinish確定でpartをfinalizeする ([eb7345d](https://github.com/yohi/justice/commit/eb7345d745c79d5bd4c8330d306bd7db18529d09))
* messageレコードのmessageID/finalized未検証を修正 ([b95437a](https://github.com/yohi/justice/commit/b95437ac4746c205fd63b7eab85ba60061ddd8b7))
* **observation-handler:** review検出時のworkspaceRoot正規化を統一 ([874e75e](https://github.com/yohi/justice/commit/874e75eb9fe020374e87293e4c860ad65568d50b))
* **observation-handler:** session_error時に破棄前のバッファ本文をsession_errorレコードへ退避する ([54c8823](https://github.com/yohi/justice/commit/54c88233c6ce4f72752fcb890d6a319bd56ab3ae))
* **observation-handler:** session_error記録失敗時にmessage bufferを保持する ([c8eb2e8](https://github.com/yohi/justice/commit/c8eb2e80320997af418a0ba7ad3a716684e3dfd9))
* **observation-handler:** session.error発生時にMessageRoleBufferを即時GCする ([48210b1](https://github.com/yohi/justice/commit/48210b1e3ba5973394e353d3d858fcd18557a48b))
* **observation-handler:** skill_invoked 書き込みを各イテレーションで try/catch し、途中ドロップを防止 ([8450383](https://github.com/yohi/justice/commit/845038381380eda2badea5186caa97af8d55ec14))
* **observation-handler:** skill名のtrim/非空チェックとtask summaryの分離try/catch ([c0e7b11](https://github.com/yohi/justice/commit/c0e7b117fc902783f321c494fde5ce3d2f152031))
* **observation-log-store:** shard内sequenceの物理行順改竄を検知する ([be6c546](https://github.com/yohi/justice/commit/be6c54631287230dd06960209648fac25208231d))
* **observation:** セッション終了時の観測状態を破棄 ([61d6f6e](https://github.com/yohi/justice/commit/61d6f6e60a1538701ee8ce51ad380f2729413543))
* **observation:** 指摘事項4件への対応\n\n- gc() を try/catch/finally に移動し append 成否・ファイナライズ有無に関わらず実行\n- writerId JSDoc を実態に合わせ更新\n- message レコードの declaredClaims/evidence を undefined 許容にして後方互換性を確保\n- ObservationHandler クラス JSDoc を実装に合わせ更新\n- カバレッジ向上のためのテスト追加 ([23b6426](https://github.com/yohi/justice/commit/23b64267504173e7174b5ed90d098f12d212092a))
* Phase 3 のイベント経路乖離を修正 ([e36a8bc](https://github.com/yohi/justice/commit/e36a8bc9cfdde626c9e26536c88fbe2681ef4476))
* Phase5ペルソナ解決を一貫化 ([5abe63b](https://github.com/yohi/justice/commit/5abe63bbc03184894eeb2c4d7232b08fd46b0409))
* Phase5レビュー指摘を反映 ([7572a27](https://github.com/yohi/justice/commit/7572a273359aae7a4b04c4166fe5b02abe8b48a5))
* **plan-bridge:** getActiveTaskIdForSessionにおいてpendingタスクもアクティブ候補とするよう修正 ([ac4624b](https://github.com/yohi/justice/commit/ac4624b9bc46102d327187174b8eeda7fe643b4f))
* PR [#156](https://github.com/yohi/justice/issues/156)のレビュー指摘に対応 ([aa2984e](https://github.com/yohi/justice/commit/aa2984eff898fd5ca1af562d4248ebc6a1e83a8e))
* readAll()の行単位パースエラーで同一ファイル内の以降の行が消失する問題を修正 ([6cde49b](https://github.com/yohi/justice/commit/6cde49be7de04ae1e0edf8e16cb95dcd2730c5ee))
* **redaction:** truncate マーカー長を事前に確保し、永続化文字列が 4096 文字を超えないようにする ([a25209b](https://github.com/yohi/justice/commit/a25209ba822dfd8e864fee964ff8a6e625acd632))
* review_observed itemのsummary/location未検証を修正 ([258dce2](https://github.com/yohi/justice/commit/258dce270435a1ab72c6c1b9e70a6e2a810bf7f4))
* **review-severity:** cwd外の絶対パスとの正規化衝突を修正 ([07afebf](https://github.com/yohi/justice/commit/07afebf6ad003fc8efd6ff3fc6353c931613e8e3))
* **runtime,core,hooks:** 設計監査3件の指摘事項を是正 ([f5a4933](https://github.com/yohi/justice/commit/f5a4933c184fe2f1ea430e2911a0aac8d01f2925))
* **runtime:** ②の失敗でも③を止めない ([54ecc12](https://github.com/yohi/justice/commit/54ecc12fc20a74665c9fef82ee4bcaebf35ed4a4))
* **runtime:** allocateWriterIdの無制限再帰をイテレーティブループに変更 ([5a603bb](https://github.com/yohi/justice/commit/5a603bb948b4203832646ffc66db3aa1dc511063))
* **runtime:** justice_gate の説明文に task_complete トリガー制約を明記 ([45f8b0f](https://github.com/yohi/justice/commit/45f8b0f8bf882dd6a757226502c606dc5ae0ecb9))
* **runtime:** reflection記録の..トラバーサル検証とmessageSignaledコメントを修正 ([c5c8a01](https://github.com/yohi/justice/commit/c5c8a017f8535fe536fba9a648dc65a5d91134f1))
* **runtime:** session_errorレコードの型検証失敗をTypeErrorに統一 ([ae08a33](https://github.com/yohi/justice/commit/ae08a3392d74daf743097699a51888dbfb086552))
* **runtime:** state.jsonキャッシュのwrite失敗時tmpファイルリークと検証漏れを修正 ([21cdcdd](https://github.com/yohi/justice/commit/21cdcdd222607a86b85d33dd5faf3e74db53a2f4))
* **runtime:** write-queueのrename失敗時の一時ファイルリークとsequencesマップの蓄積を解消 ([370d9d3](https://github.com/yohi/justice/commit/370d9d304d5bcceed0e225bd2803474242ce56f2))
* **runtime:** セッション終了時にwrite-queueのシャードキャッシュを解放してメモリリークを防止 ([3a08c93](https://github.com/yohi/justice/commit/3a08c93de38b49cddc5aa23689ec5aa35b1c9c0e))
* **runtime:** レビュー指摘4件への対応（AgentMappedエラー分離・taskId抽出・readonly/writerIdコメント） ([535c791](https://github.com/yohi/justice/commit/535c79133c9f2edae6a303e276c5dced57882db9))
* **runtime:** 旧スキーマ message レコードの後方互換性を確保 ([4353c5f](https://github.com/yohi/justice/commit/4353c5f12c79055674d6ce7e8eb28c99cd526328))
* **runtime:** 配列sortに比較関数を指定して並び順を決定的にする ([b7a776e](https://github.com/yohi/justice/commit/b7a776ebcb860f5f4ac8dec3501045e2f7e33d1c))
* **secret-detector:** redact() で同種の秘密情報を全件マスク ([f5e776c](https://github.com/yohi/justice/commit/f5e776c39dfcf139c3c16ae7b8edcc8a2788e87a))
* **security:** 一時ファイル名の乱数生成をcrypto.randomUUIDに変更 ([75c95d4](https://github.com/yohi/justice/commit/75c95d48c183452261b360de2625a9434b996933))
* Semgrepをクラウド非依存化 ([db088ea](https://github.com/yohi/justice/commit/db088ea39c38d08cf360275062961da82af7af74))
* session_errorの本文保存と監査文書の乖離を是正 ([a0b2d98](https://github.com/yohi/justice/commit/a0b2d981a42924fa451c4103bbadf2daaca5f92b))
* SessionStateProvider に lifecycle/generation guard を追加 ([657b883](https://github.com/yohi/justice/commit/657b8835d0653225a6c072b9a277baf9bc05dd6f))
* SessionStateProvider に lifecycle/generation guard を追加 ([8219dcb](https://github.com/yohi/justice/commit/8219dcb3932a6221ccf74f6c255ddeb44af2b5ea))
* SessionStateProvider の lifecycle/generation guard と race-condition 修正 ([4ce4ff1](https://github.com/yohi/justice/commit/4ce4ff146f809e5274fd33cec63920501ce72bd5))
* SessionStateProvider のセッションクリーンアップと同期 API を修正 ([3eee36a](https://github.com/yohi/justice/commit/3eee36a5198b3781b0723f5c0e00f80cdaf65eb7))
* Snykアクションを固定 ([cfab184](https://github.com/yohi/justice/commit/cfab184b8a59bdc16d15d2447bdb06664f2b41a2))
* SonarCloud artifact パス解決 - LCOV ファイル検出失敗の修正 ([30aa486](https://github.com/yohi/justice/commit/30aa4864a2b77ad5445e21858520301cc598a232))
* SonarCloud CI permission と artifact 転送の修正 ([a015324](https://github.com/yohi/justice/commit/a015324fdd3ad7076fa94955147621c0ede9b54c))
* SonarCloud coverage artifact の持続的な保存（git checkout リセット対策） ([a69c593](https://github.com/yohi/justice/commit/a69c59364f4f1098a788bc9b7d4fbe3d641c333e))
* SonarCloud new code definition を previous_version に設定 ([38c91b9](https://github.com/yohi/justice/commit/38c91b9bbbddab73f78f0e7a53ac00a7b199eb9e))
* SonarCloud除外設定とパスフォールバックを修正 ([8abd77e](https://github.com/yohi/justice/commit/8abd77ee84cf05eba20bd7fb8934645220adfca5))
* state projection のコードレビュー指摘4件に対応 ([521b80e](https://github.com/yohi/justice/commit/521b80ec98a23988a458946bbc55cd3ec02c251a))
* state.jsonキャッシュのコードレビュー指摘4件に対応 ([e4a343f](https://github.com/yohi/justice/commit/e4a343f08bf78415754059d7b972256147dcae9b))
* task成功時のreflection eventがplan未更新でも発行される問題を修正 ([dad9154](https://github.com/yohi/justice/commit/dad9154947a8641438a021562c6b448bce35f832))
* **test:** CI環境で/tmp/test-workspaceが存在しない問題を修正 ([5b0db87](https://github.com/yohi/justice/commit/5b0db87ea33ff484b097f4d2c072bcf51c594c09))
* **test:** projection cache readAll 例外の fail-open 検証を有効化 ([20f2ba3](https://github.com/yohi/justice/commit/20f2ba31a04c330d90f599018ddb46f4b2a31f8f))
* **tests:** FF-001のコアimport検出でfromトラッキングにより偽陽性を排除 ([793ab4a](https://github.com/yohi/justice/commit/793ab4ac62e7f078c3b7d2f23d3bb736f204d579))
* **tests:** observation-handler-gateの空スコープ依存PASSテストを修正 ([9f82601](https://github.com/yohi/justice/commit/9f826014ddc159e6e51e2dce244cba3b3cebc66e))
* **test:** アーキテクチャ境界テストの検出漏れとコメント除去の偽陰性を修正 ([3c5c2ed](https://github.com/yohi/justice/commit/3c5c2ed766b751707bffb15513db0526123b2e3e))
* **v2:** classifier のラッパー前置対応と inline-read のインタプリタ限定 ([b8acbc1](https://github.com/yohi/justice/commit/b8acbc14c1951e05512fa0fad463a37a70d78955))
* **v2:** Codecov対応 ([f1bcd38](https://github.com/yohi/justice/commit/f1bcd38b3991871fa3924584e2488d86aaa43604))
* **v2:** declared-claim の outcome 判定を fail 優先に統一 ([2367822](https://github.com/yohi/justice/commit/2367822a917aaf79bdfc23a992179e548c8df1c5))
* **v2:** declared-claim の pass/fail 語形を拡張し粗い信号スコープを明記 ([db9edb7](https://github.com/yohi/justice/commit/db9edb740f40bdae53fcef896c22bb38f88bd500))
* **v2:** declared-claim-extractor でテスト失敗検出と過去形 pass 判定を対称化 ([de6a7e1](https://github.com/yohi/justice/commit/de6a7e14b1c6c2e1138a49dcc1a6a54375b489fe))
* **v2:** evidence-engine で metadata.error を task 分岐より優先 ([628cc68](https://github.com/yohi/justice/commit/628cc686358befe08d16145bc66a6aa4a724adad))
* **v2:** FF-001の複数行import検出漏れを修正する ([b05e4e6](https://github.com/yohi/justice/commit/b05e4e621f1a5d02ef0c0949c4621913cc0f9b57))
* **v2:** finalize()でlastUpdatedAtが更新されずgc()が誤って退避する不整合を修正 ([9405f65](https://github.com/yohi/justice/commit/9405f65e44b52936452999de075ecd13091b87f9))
* **v2:** gate-loaderの空ファイル無警告フォールバックとformat string安全性を修正 ([dfc16a7](https://github.com/yohi/justice/commit/dfc16a77767755f2b074de64ecbe0c1d1b24bf31))
* **v2:** gate定義スキーマの未知キーをstrictObjectで拒否 ([53fb7d5](https://github.com/yohi/justice/commit/53fb7d5db90c55d8d0570acbd1546e4b962c72da))
* **v2:** gate定義のtriggerフィールドをstrictObject化して未知キーを拒否 ([a469ea9](https://github.com/yohi/justice/commit/a469ea9b0a7d1640ac4c3c907ee9b82ac76cdb49))
* **v2:** justice toolsのread-only境界とfail-fast順序を強化する ([6004e6b](https://github.com/yohi/justice/commit/6004e6b6e0d7b169580471beaeeea3e711250c2d))
* **v2:** justice_statusのキャッシュ書き込み失敗を非致命化する ([18c0d3a](https://github.com/yohi/justice/commit/18c0d3ab9f5ee53d481bd62ddbb1c594c40a093e))
* **v2:** OUTPUT_FAIL_PATTERN から error 語を除外し合格出力の誤分類を修正 ([b21fa21](https://github.com/yohi/justice/commit/b21fa217801be95b9012f1ae6a82916c5fa4c2f6))
* **v2:** review_open_itemsで一部スコープ未観測でもPASSしてしまう不整合を修正 ([a4ae7f2](https://github.com/yohi/justice/commit/a4ae7f2cd4a9542e861f91b4cbc2dd6a6b429926))
* **v2:** review-scope.test.tsのProjectedState schemaVersionフィクスチャを2に更新 ([8f2764a](https://github.com/yohi/justice/commit/8f2764a2c24ef7dd3ce66f0945c95d19af823c72))
* **v2:** rule-evaluation-engineの欠落証跡・違反判定の不整合を修正 ([fd2edea](https://github.com/yohi/justice/commit/fd2edea6f2364d9731faa1158a28e232de2c0792))
* **v2:** task 出力の basis を unparsed 化し SelfEvidenceRef の kind 欠落を修正 ([01a3926](https://github.com/yohi/justice/commit/01a39264703423e53a11cdf5941b74b6bf747aad))
* **v2:** truncate() でサロゲートペア分割による不正 UTF-16 を防止 ([928bf88](https://github.com/yohi/justice/commit/928bf8876eefa516a12b981149c3062ed18c6144))
* **v2:** レビュー集約の境界と解析を堅牢化 ([dcb28a3](https://github.com/yohi/justice/commit/dcb28a3c4de2c386fa4d71ebafaf01fb261018d9))
* v2基盤のイベント経路と検証契約を是正 ([a6d797a](https://github.com/yohi/justice/commit/a6d797af6b39e397b15039f1fdf202c4a95a2b00))
* v2基盤のイベント経路と検証契約を是正 ([581ed95](https://github.com/yohi/justice/commit/581ed950c23e2801b52e0aaecea3dccd1372b3e3))
* **v2:** 未知の実行系コマンドを command_exec に分類しファイル読取と両立 ([df67ffa](https://github.com/yohi/justice/commit/df67ffa65f83fd2e393a882144450593b430344d))
* **v2:** 監査で判明した観測境界を是正する ([485f571](https://github.com/yohi/justice/commit/485f571d6685a9eb2593d46538584b6d0f63281a))
* **v2:** 設計監査で判明した12件の観測境界・判定境界の乖離を是正 ([84da39a](https://github.com/yohi/justice/commit/84da39a4eb49143b8cb4471114a0ba9b38425832))
* **v2:** 設計監査の乖離と観測境界を是正 ([05701ab](https://github.com/yohi/justice/commit/05701ab25def7231c406814eb32b2a27625008ec))
* **v2:** 設計監査の乖離を是正する ([b4728e9](https://github.com/yohi/justice/commit/b4728e90c5a047c1d109dff767294e2d61fec9c9))
* **v2:** 証拠エンジンの語彙同期・スニペットのサロゲート安全化・redaction 一元化 ([03b1ec9](https://github.com/yohi/justice/commit/03b1ec9f6417c9120f0070faff039cb396699c1a))
* **v2:** 証拠とレビューsnapshotの信頼境界を強化 ([f0115ce](https://github.com/yohi/justice/commit/f0115ce36a365f7ae3d6d61b170c2bb473cda3bc))
* コードレビュー指摘への対応(evidence型検証/NaNガード/shardパス解析の共通化) ([e427245](https://github.com/yohi/justice/commit/e4272458627c8eda2f7cc5492da689bb46b6930e))
* シャードローテーションのコードレビュー指摘3件に対応 ([046df39](https://github.com/yohi/justice/commit/046df39c04f7706e2d30d70136b75b31b598685e))
* セッションID競合と反射イベントの発行条件を修正 ([6558a30](https://github.com/yohi/justice/commit/6558a30d31b37b6055840255907e63402456b8e9))
* セッションエラー記録と反射イベントを修正 ([364864b](https://github.com/yohi/justice/commit/364864bde7edaf8ae125e85c0f813b452458cce8))
* レビュー解決スコープの入力処理を改善 ([2bff936](https://github.com/yohi/justice/commit/2bff93688d0400be4dea4d85f1530d4385c645e5))
* 可視性の明示と dominant_override 衝突時のペルソナ乖離の解消 ([a5bfe4e](https://github.com/yohi/justice/commit/a5bfe4e840276b58f2faedc970a058c04967ca63))
* 承認済みレビュー解決の検証を強化 ([201d789](https://github.com/yohi/justice/commit/201d789907e613078665bb2051340db0ef314e53))
* 指摘事項3件への対応 ([8bfb447](https://github.com/yohi/justice/commit/8bfb44769f24b20193cbbd624f5e3244df6af7f3))
* 空配列時の loadSkills フォールバック対応 ([884cfa6](https://github.com/yohi/justice/commit/884cfa67531c9e8ce9267b4dc235e90ca2f4ea0a))
* 観測ログの整合性検証を強化 ([3ee546d](https://github.com/yohi/justice/commit/3ee546d11d160013c130465f8eeb3aa70c0f0034))
* 観測ログ投影の整合性と書込み性能を改善 ([1e16624](https://github.com/yohi/justice/commit/1e166242170cf7a981ea003417a1fbcff2f003ac))


### Performance Improvements

* **core:** PreToolUse/PostToolUse ハンドラーを Promise.all で並列化 ([dd28986](https://github.com/yohi/justice/commit/dd2898684dd6bfe5a01786b36fd72104bc2da977))
* **observation-handler:** refreshProjectionCacheの投影結果を再利用してreadAll()重複を解消 ([c83a2f8](https://github.com/yohi/justice/commit/c83a2f888b310d37b3c0f5f4e215640387c3a8ad))
* **observation-handler:** taskツール完了時のreadAll()重複実行を削減 ([6c5a508](https://github.com/yohi/justice/commit/6c5a5087fe3933ed9ad24a609e41b9b90698e057))
* **observation:** projectionCache未設定時の不要なreadAll/projectを回避 ([716ab79](https://github.com/yohi/justice/commit/716ab79c1cb3969e3dd1b0446e456c63d17de695))

## [2.4.0](https://github.com/yohi/justice/compare/v2.3.0...v2.4.0) (2026-07-08)


### Features

* CodeRabbitとDependabotを追加 ([28880ee](https://github.com/yohi/justice/commit/28880ee5606243f2c1e8c4d94e56242adb03ea6b))
* coverageとSonarCloudを統合 ([1f47490](https://github.com/yohi/justice/commit/1f47490e799a1245bed639e151eb5709b6326726))
* **v2:** Core event model and observation/decision types ([76e546d](https://github.com/yohi/justice/commit/76e546dae4d56382cdda923fb1d61af97af47980))
* **v2:** Core event model and observation/decision types ([6086d50](https://github.com/yohi/justice/commit/6086d50ce733e497119c1a14658c060ae0a91b4d))
* **v2:** deterministic state projection, replay, and cache validation tests ([ffe24b8](https://github.com/yohi/justice/commit/ffe24b883eaae52cb6f68f85757827f9dfe5482c))
* **v2:** Evidence engine with source classification and declared claim extraction ([9469e74](https://github.com/yohi/justice/commit/9469e74ef450cf972618f5f337082d24befa4c92))
* **v2:** Evidence engine with source classification and declared claim extraction ([eb088bd](https://github.com/yohi/justice/commit/eb088bd0255b3e1f0ed17e92ed9c15ca734d5212))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([d240a89](https://github.com/yohi/justice/commit/d240a898b64b80ef9df47e3becb51366718e8e1c))
* **v2:** implement observation log store with strict record schema and shard sequence validation ([60eb366](https://github.com/yohi/justice/commit/60eb36638bd0eacf55758145a655e3970f1afe8b))
* **v2:** implement per-shard write queue with atomic temporary appends ([f71547b](https://github.com/yohi/justice/commit/f71547bb3bf849583cfdb9f47a7895768d7a5626))
* **v2:** Phase2 observation log store一式をmasterへ統合 (task2b-4 / PR [#125](https://github.com/yohi/justice/issues/125)-128) ([c03ff83](https://github.com/yohi/justice/commit/c03ff833e808f70824ade5d02ec57dd1db96a9c9))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([7800261](https://github.com/yohi/justice/commit/7800261d4855ae096050ad36437b645b0004058b))
* **v2:** redaction, secret redaction, and safe-segment encoding for persistence ([048ff05](https://github.com/yohi/justice/commit/048ff05cf29e0704ce3f6dfc11530ad60e45a502))
* **v2:** shard file layout, writer ID generation, and collision allocation ([1e2a99d](https://github.com/yohi/justice/commit/1e2a99d1ceecd6929d120999f816075d67d60859))
* **v2:** shard file layout, writer ID generation, and collision allocation ([2a3ee9b](https://github.com/yohi/justice/commit/2a3ee9bc9b2a87f5c8c7ae7d9794d6938839fe04))
* **v2:** shard rotation and archive sequence continuity ([3e3a48d](https://github.com/yohi/justice/commit/3e3a48d4cef701750a8c8615c86fcf35ac03ad9a))
* **v2:** shard rotation and archive sequence continuity ([153a8b0](https://github.com/yohi/justice/commit/153a8b0d0d5e7094a00477cb1857b3b88046ff9e))
* カバレッジと脆弱性スキャンを追加 ([629e33f](https://github.com/yohi/justice/commit/629e33fededca54cad2b34d11b44afeaa28d192e))
* 品質分析ワークフローを追加 ([b493a30](https://github.com/yohi/justice/commit/b493a30fd750906242473b7817291d0bc4efc8f2))


### Bug Fixes

* CI権限とSonarCloud実行を調整 ([eb197aa](https://github.com/yohi/justice/commit/eb197aac3bd315e81b2614515c1d469ad7ef19a3))
* Codecov patchカバレッジチェックをinformationalに変更 ([e3d8c07](https://github.com/yohi/justice/commit/e3d8c07b8cb4b158b0062e05a7a44fcb6636ed11))
* Codecovの除外設定を調整 ([6f9356c](https://github.com/yohi/justice/commit/6f9356c766eec2652a7f958102bd956babad7ed4))
* CodeQLワークフローを削除しDefault setupとの競合を解消 ([63c6435](https://github.com/yohi/justice/commit/63c6435baae65bc1e0e1d507bb4b3ee2ed013680))
* CodeRabbitレビュー指摘への対応(NaN検証/シャードキー衝突/一時ファイル残留/writerId不一致) ([529e832](https://github.com/yohi/justice/commit/529e83215f3f83a09a5f82c317331227377c4f95))
* **core:** isSafeWriterIdの予約語チェックを大文字小文字非依存に修正 ([af71101](https://github.com/yohi/justice/commit/af711013aaeb209cbcd7f9cf97e54a50101d13d9))
* **core:** ObservationAgentIdのallowlistをコンパイル時網羅性チェック化 ([1f31fd7](https://github.com/yohi/justice/commit/1f31fd762f9dddf43124b25ea4a2b917ab9a8ea6))
* **core:** shard-layoutのtimestamp/agentId未検証によるパストラバーサル対策 ([10e9262](https://github.com/yohi/justice/commit/10e9262e3801f107d53ce2105a913b21f424a9c4))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([3e78c51](https://github.com/yohi/justice/commit/3e78c5100d4cfe60f81e2bcff5d8c838159dc5f1))
* **devcontainer:** rootless Docker 環境で baseline を確立 ([0ccda4e](https://github.com/yohi/justice/commit/0ccda4e10ae3a81c8d81d9e79d450909305723cc))
* messageレコードのmessageID/finalized未検証を修正 ([b95437a](https://github.com/yohi/justice/commit/b95437ac4746c205fd63b7eab85ba60061ddd8b7))
* readAll()の行単位パースエラーで同一ファイル内の以降の行が消失する問題を修正 ([6cde49b](https://github.com/yohi/justice/commit/6cde49be7de04ae1e0edf8e16cb95dcd2730c5ee))
* **redaction:** truncate マーカー長を事前に確保し、永続化文字列が 4096 文字を超えないようにする ([a25209b](https://github.com/yohi/justice/commit/a25209ba822dfd8e864fee964ff8a6e625acd632))
* review_observed itemのsummary/location未検証を修正 ([258dce2](https://github.com/yohi/justice/commit/258dce270435a1ab72c6c1b9e70a6e2a810bf7f4))
* **runtime:** allocateWriterIdの無制限再帰をイテレーティブループに変更 ([5a603bb](https://github.com/yohi/justice/commit/5a603bb948b4203832646ffc66db3aa1dc511063))
* **runtime:** state.jsonキャッシュのwrite失敗時tmpファイルリークと検証漏れを修正 ([21cdcdd](https://github.com/yohi/justice/commit/21cdcdd222607a86b85d33dd5faf3e74db53a2f4))
* **runtime:** write-queueのrename失敗時の一時ファイルリークとsequencesマップの蓄積を解消 ([370d9d3](https://github.com/yohi/justice/commit/370d9d304d5bcceed0e225bd2803474242ce56f2))
* **runtime:** 配列sortに比較関数を指定して並び順を決定的にする ([b7a776e](https://github.com/yohi/justice/commit/b7a776ebcb860f5f4ac8dec3501045e2f7e33d1c))
* **secret-detector:** redact() で同種の秘密情報を全件マスク ([f5e776c](https://github.com/yohi/justice/commit/f5e776c39dfcf139c3c16ae7b8edcc8a2788e87a))
* **security:** 一時ファイル名の乱数生成をcrypto.randomUUIDに変更 ([75c95d4](https://github.com/yohi/justice/commit/75c95d48c183452261b360de2625a9434b996933))
* Semgrepをクラウド非依存化 ([db088ea](https://github.com/yohi/justice/commit/db088ea39c38d08cf360275062961da82af7af74))
* Snykアクションを固定 ([cfab184](https://github.com/yohi/justice/commit/cfab184b8a59bdc16d15d2447bdb06664f2b41a2))
* SonarCloud artifact パス解決 - LCOV ファイル検出失敗の修正 ([30aa486](https://github.com/yohi/justice/commit/30aa4864a2b77ad5445e21858520301cc598a232))
* SonarCloud CI permission と artifact 転送の修正 ([a015324](https://github.com/yohi/justice/commit/a015324fdd3ad7076fa94955147621c0ede9b54c))
* SonarCloud coverage artifact の持続的な保存（git checkout リセット対策） ([a69c593](https://github.com/yohi/justice/commit/a69c59364f4f1098a788bc9b7d4fbe3d641c333e))
* SonarCloud new code definition を previous_version に設定 ([38c91b9](https://github.com/yohi/justice/commit/38c91b9bbbddab73f78f0e7a53ac00a7b199eb9e))
* SonarCloud除外設定とパスフォールバックを修正 ([8abd77e](https://github.com/yohi/justice/commit/8abd77ee84cf05eba20bd7fb8934645220adfca5))
* state projection のコードレビュー指摘4件に対応 ([521b80e](https://github.com/yohi/justice/commit/521b80ec98a23988a458946bbc55cd3ec02c251a))
* state.jsonキャッシュのコードレビュー指摘4件に対応 ([e4a343f](https://github.com/yohi/justice/commit/e4a343f08bf78415754059d7b972256147dcae9b))
* **v2:** classifier のラッパー前置対応と inline-read のインタプリタ限定 ([b8acbc1](https://github.com/yohi/justice/commit/b8acbc14c1951e05512fa0fad463a37a70d78955))
* **v2:** Codecov対応 ([f1bcd38](https://github.com/yohi/justice/commit/f1bcd38b3991871fa3924584e2488d86aaa43604))
* **v2:** declared-claim の outcome 判定を fail 優先に統一 ([2367822](https://github.com/yohi/justice/commit/2367822a917aaf79bdfc23a992179e548c8df1c5))
* **v2:** declared-claim の pass/fail 語形を拡張し粗い信号スコープを明記 ([db9edb7](https://github.com/yohi/justice/commit/db9edb740f40bdae53fcef896c22bb38f88bd500))
* **v2:** declared-claim-extractor でテスト失敗検出と過去形 pass 判定を対称化 ([de6a7e1](https://github.com/yohi/justice/commit/de6a7e14b1c6c2e1138a49dcc1a6a54375b489fe))
* **v2:** evidence-engine で metadata.error を task 分岐より優先 ([628cc68](https://github.com/yohi/justice/commit/628cc686358befe08d16145bc66a6aa4a724adad))
* **v2:** OUTPUT_FAIL_PATTERN から error 語を除外し合格出力の誤分類を修正 ([b21fa21](https://github.com/yohi/justice/commit/b21fa217801be95b9012f1ae6a82916c5fa4c2f6))
* **v2:** task 出力の basis を unparsed 化し SelfEvidenceRef の kind 欠落を修正 ([01a3926](https://github.com/yohi/justice/commit/01a39264703423e53a11cdf5941b74b6bf747aad))
* **v2:** truncate() でサロゲートペア分割による不正 UTF-16 を防止 ([928bf88](https://github.com/yohi/justice/commit/928bf8876eefa516a12b981149c3062ed18c6144))
* **v2:** 未知の実行系コマンドを command_exec に分類しファイル読取と両立 ([df67ffa](https://github.com/yohi/justice/commit/df67ffa65f83fd2e393a882144450593b430344d))
* **v2:** 証拠エンジンの語彙同期・スニペットのサロゲート安全化・redaction 一元化 ([03b1ec9](https://github.com/yohi/justice/commit/03b1ec9f6417c9120f0070faff039cb396699c1a))
* コードレビュー指摘への対応(evidence型検証/NaNガード/shardパス解析の共通化) ([e427245](https://github.com/yohi/justice/commit/e4272458627c8eda2f7cc5492da689bb46b6930e))
* シャードローテーションのコードレビュー指摘3件に対応 ([046df39](https://github.com/yohi/justice/commit/046df39c04f7706e2d30d70136b75b31b598685e))

## [2.3.0](https://github.com/yohi/justice/compare/v2.2.1...v2.3.0) (2026-05-26)


### Features

* **bridge:** add PlanBridge.handlePostToolUse and merge responses in JusticePlugin ([3514761](https://github.com/yohi/justice/commit/3514761b62dc35f65925c47871ac187d635186de))
* **core:** add PlanCompletionDetector for Atlas/Sisyphus/Prometheus guidance ([eaeca38](https://github.com/yohi/justice/commit/eaeca38a23d75d1eed0df308d69e972ab56f92be))
* **core:** justice-invisible-advisor機能に向けたイベント型とプラグインロジックの拡張 ([49bb260](https://github.com/yohi/justice/commit/49bb260fd711f47a288693a8eb77fa22258ec702))
* **core:** JusticeNotifier 基盤を追加 ([79d29e3](https://github.com/yohi/justice/commit/79d29e374e2ab0003e4ad460161a2714d9d99b34))
* **core:** JusticeNotifier 基盤を追加 ([d730ed6](https://github.com/yohi/justice/commit/d730ed6f0f40727191e303bef85237e49c0bc462))
* **core:** LearningExtractor Japanese marker + TaskFeedbackHandler agent tracking ([49cdbbd](https://github.com/yohi/justice/commit/49cdbbdc1f2b68f27f9da701d303d35e2ed5a083))
* **core:** mergePostToolUseResponses for combining HookResponses ([220677c](https://github.com/yohi/justice/commit/220677c7d82f8602bedc564e388da44df3e66932))
* **core:** mergePostToolUseResponses for combining HookResponses ([f58ad3c](https://github.com/yohi/justice/commit/f58ad3c1210ec491ebe0e77f28b0269c767d5f10))
* **core:** persona-classifierにおけるsuccess_patternおよびfailure_gotchaのルーティング修正 ([354e45f](https://github.com/yohi/justice/commit/354e45f931dab21c06b89d9693f4589cc8f7a7ff))
* **core:** PersonaClassifier を追加 ([3608db4](https://github.com/yohi/justice/commit/3608db47cb2e1fba2a72f28b8360bb951d22b0e3))
* **core:** PersonaClassifier を追加 ([f2451b1](https://github.com/yohi/justice/commit/f2451b18b52a91d54058383d6cd30c19ef234df8))
* **core:** Phase 2 Task 1 - WisdomEntry persona extension and AddOptions ([d57e00d](https://github.com/yohi/justice/commit/d57e00da3a7cf42505aa2856d75716f0dc4799ec))
* **core:** PlanCompletionDetectorにA+Bハイブリッド検出機能を追加 ([d8cd879](https://github.com/yohi/justice/commit/d8cd879a62254d87000d63576f1bbb301edea3ba))
* **core:** refactor WisdomStore to Map&lt;AgentId, WisdomEntry[]&gt; ([038a998](https://github.com/yohi/justice/commit/038a99822ec8e650fe6240a470ff66adba0a3125))
* **core:** ReviewRejectionDetector を追加 ([2d35b7f](https://github.com/yohi/justice/commit/2d35b7fdf7cae4ccc8bd774160af13901eaaa236))
* **core:** ReviewRejectionDetector を追加 ([564ee76](https://github.com/yohi/justice/commit/564ee76dc91a02ee45cd3b0cffd4ea1ca9bc3685))
* **core:** TieredWisdomStore persona-aware formatForInjection ([447b6ab](https://github.com/yohi/justice/commit/447b6abfa9937e0a3f679942f9e9a15d5c9184fd))
* **core:** レビュー拒否パターンの大文字小文字区別解除とサマリー切り詰め処理の改善 ([7f95039](https://github.com/yohi/justice/commit/7f95039b505b0a87b4dd21831b48827f7b56876f))
* **learning:** add persona context and root-cause marker detection ([93dd221](https://github.com/yohi/justice/commit/93dd221781cc8e166a3b335371d7f9185dd52933))
* **loop:** add recordReviewOutput and PivotDecision for architecture pivots ([cf3408a](https://github.com/yohi/justice/commit/cf3408a876dfbd369084f614d49203942c7426d1))
* **phase4:** implement SDD native error handling gap fixes ([0b81cba](https://github.com/yohi/justice/commit/0b81cba2c2a41f6b9df43b99c9a189cd7242205f))
* **plan-bridge:** implement Atlas dynamic guidance and Sisyphus Wisdom persistence ([c422dac](https://github.com/yohi/justice/commit/c422dac3bce0e4b2a098892e9f76bcf1740f6117))
* **runtime:** add OpenCodeNotifier implementing JusticeNotifier interface ([0ffda05](https://github.com/yohi/justice/commit/0ffda05a5743fc63560e54cc7fbd970179c65b5a))
* **runtime:** wire OpenCodeNotifier into adapter and plugin options ([08fcbf1](https://github.com/yohi/justice/commit/08fcbf16cf41cc832fd067ddf2d775d91690f136))
* **wisdom:** add v1→v2 persistence migration tests ([13a14b3](https://github.com/yohi/justice/commit/13a14b3482843668ac14957d07a49fcef215018f))
* **wisdom:** add v1→v2 persistence migration tests ([be08ede](https://github.com/yohi/justice/commit/be08ede7b550a817b51f0c1217de51e72bd4fe7e))
* **wisdom:** propagate persona through TieredWisdomStore and auto-classify on add ([7442769](https://github.com/yohi/justice/commit/744276910b861544a0a44d8fd820b62d7301c605))
* **wisdom:** restructure store by AgentId and add persona field to WisdomEntry ([cf371e1](https://github.com/yohi/justice/commit/cf371e1e3f77c9f8d6f881fe0e4f8526d4c16e86))


### Bug Fixes

* address 4 code review issues including memory leak and priority logic ([c677a51](https://github.com/yohi/justice/commit/c677a511fb2851fb255790f8128e1e571e48b522))
* **bridge:** デバッグ抽出ゲートの厳密化、タスクID優先解決によるレースコンディション解消、およびエラー時の Prometheus 却下ストリーク保護 ([4e79f43](https://github.com/yohi/justice/commit/4e79f43ddb2ae0684f55cf10c92d05d3a12b021f))
* **core,hooks:** コードレビュー指摘への対応およびフォーマットの適用 ([32d754a](https://github.com/yohi/justice/commit/32d754a7ac89e58b0a1351ed88db348bfb19c4d7))
* **core:** design_error時のみルートコーズを抽出するように修正 ([c876e38](https://github.com/yohi/justice/commit/c876e3827dde90b0c3a086c88be2bea510292bdf))
* **core:** LearningExtractorでのルート原因抽出時のnullチェックを改善 ([57282d3](https://github.com/yohi/justice/commit/57282d34d9642d7b9fb78dfd5d06479a8e24ee42))
* **core:** PostToolUseイベントにおけるcallIdの伝搬とハンドリングを修正 ([80bb93f](https://github.com/yohi/justice/commit/80bb93fbaf646d8974d4221572633a428d2e0e7e))
* **core:** spec-reviewerのペルソナ推論追加およびDockerfileのuseradd修正 ([b8275f3](https://github.com/yohi/justice/commit/b8275f33d066c474b5e41d2b2a187745a5b27b92))
* **core:** v1からv2へのWisdomマイグレーション時におけるペルソナ自動判定の乖離を修正 ([eb82282](https://github.com/yohi/justice/commit/eb82282407f5c4051d99dfcdc953c4681ab26681))
* **core:** 賢知フォーマットにおけるペルソナ別ヘッダーの制御を修正 ([9711388](https://github.com/yohi/justice/commit/97113888e81882032a439c69aa198ca99d45d824))
* devcontainerユーザー作成を堅牢化 ([428b832](https://github.com/yohi/justice/commit/428b832b51f3add2325f75ab724a74a7e037d64a))
* **hooks:** PlanBridgeでセッション完了入力を正しく削除するように修正 ([83b35db](https://github.com/yohi/justice/commit/83b35dbfb0599d60f45239da1a3f78db82b37c66))
* **hooks:** セッション終了時の例外処理と完了後のキャッシュクリアを改善 ([a85b878](https://github.com/yohi/justice/commit/a85b87818940397958b501acc7c415a6b6182eda))
* **justice-plugin:** mergePostToolUseResponsesでmodifiedPayloadを保持するように修正 ([9f20fe2](https://github.com/yohi/justice/commit/9f20fe2b48651aa41abf42b985ce922fb710b9dc))
* **justice:** callIdのハンドリング修正およびhandleEventへの引数追加 ([516104d](https://github.com/yohi/justice/commit/516104de7610dc157adca7c6cb2d7594604484f2))
* **learning-extractor:** 根本原因検出の正規表現を修正 ([95c22b1](https://github.com/yohi/justice/commit/95c22b1c6c310475a114ddab7ecd3663b275694a))
* Phase5ペルソナ解決を一貫化 ([5abe63b](https://github.com/yohi/justice/commit/5abe63bbc03184894eeb2c4d7232b08fd46b0409))
* Phase5レビュー指摘を反映 ([7572a27](https://github.com/yohi/justice/commit/7572a273359aae7a4b04c4166fe5b02abe8b48a5))
* **plan-bridge:** getActiveTaskIdForSessionにおいてpendingタスクもアクティブ候補とするよう修正 ([ac4624b](https://github.com/yohi/justice/commit/ac4624b9bc46102d327187174b8eeda7fe643b4f))
* 可視性の明示と dominant_override 衝突時のペルソナ乖離の解消 ([a5bfe4e](https://github.com/yohi/justice/commit/a5bfe4e840276b58f2faedc970a058c04967ca63))
* 空配列時の loadSkills フォールバック対応 ([884cfa6](https://github.com/yohi/justice/commit/884cfa67531c9e8ce9267b4dc235e90ca2f4ea0a))

## [2.2.1](https://github.com/yohi/justice/compare/v2.2.0...v2.2.1) (2026-05-13)


### Bug Fixes

* **core:** OpenCodeプラグインのエクスポート漏れを修正 ([6994ae6](https://github.com/yohi/justice/commit/6994ae6b7b4d0cf0f444cbb66bd0974ed2a56115))
* **core:** OpenCodeプラグインのエクスポート漏れを修正 ([bf149a3](https://github.com/yohi/justice/commit/bf149a31b4c43fc1f5d5070fcb589f82a575bb0b))

## [2.2.0](https://github.com/yohi/justice/compare/v2.1.0...v2.2.0) (2026-04-28)


### Features

* **core:** 汎用アトミック永続化プリミティブの導入 ([7033914](https://github.com/yohi/justice/commit/7033914151c53fcd9ba197cdc35caf55628c89ff))
* **justice:** Justice 拡張計画 (フェーズ1-5) を追加 ([76357c1](https://github.com/yohi/justice/commit/76357c1bef9614ed779b6b06f468387388755cbf))
* **justice:** 知見信頼性向上とエージェント自己適応強化のための拡張設計 ([c87c44a](https://github.com/yohi/justice/commit/c87c44a338b5270e14b11403f8317e84c9cfd76d))
* **wisdom:** メトリクス追跡と永続化ロジックを改善 ([7f11a74](https://github.com/yohi/justice/commit/7f11a74872cc715537185348322f4cd7c0ca1092))


### Bug Fixes

* **opencode-adapter:** assistant ロールからのメッセージを正しくルーティング ([5dd1b62](https://github.com/yohi/justice/commit/5dd1b62b4a2399946cb14ae9a72ef83487e6b51c))
* **opencode:** コードレビューの指摘に基づき空コンテンツの扱いを改善 ([36ce9d6](https://github.com/yohi/justice/commit/36ce9d6e1d33effee37d402ee571487e9ff1a6fa))
* **opencode:** プラグインのロード互換性と初期化トリガーの修正 ([8616a5a](https://github.com/yohi/justice/commit/8616a5a96250774786c4f34a67c7b30f8598a4e8))

## [2.1.0](https://github.com/yohi/justice/compare/v2.0.0...v2.1.0) (2026-04-26)


### Features

* **agent:** エージェントルーティングとループ検出・エスカレーションを実装 ([aac0d6d](https://github.com/yohi/justice/commit/aac0d6dcca1cfb384ba8ce11f51cdf7b4a6e2915))
* **docs:** Codacy における AGENTS.md の除外設定 ([43b806b](https://github.com/yohi/justice/commit/43b806b318250294678da742245ce9823c027095))
* **routing:** 動的ルーティング層（AgentRouter）の実装 ([005f26f](https://github.com/yohi/justice/commit/005f26f02c6f95c4189a0d8a138b1a00dfae3784))


### Bug Fixes

* **hooks:** LoopDetectionHandlerのキー衝突リスク排除とエージェント特定の正確化 ([c1af0e4](https://github.com/yohi/justice/commit/c1af0e4535e06fdcc911cfdc639c1c78cfec319b))
* **hooks:** LoopDetectionHandlerの型安全性を向上 ([31134ef](https://github.com/yohi/justice/commit/31134ef23fac665e753dc23a681e27c0f8619935))
* lintエラーと警告を解消 ([e34bbd7](https://github.com/yohi/justice/commit/e34bbd7cf0b51e82fdcbcece8c53302d55071d3d))

## [2.0.0](https://github.com/yohi/justice/compare/v1.1.0...v2.0.0) (2026-04-23)


### ⚠ BREAKING CHANGES

* **core:** createGlobalFs API の非同期化とエラーハンドリング強化

### Features

* add TUI toast notification when plan context is injected ([7d3e8ee](https://github.com/yohi/justice/commit/7d3e8ee915a5f128c43b4e1a032bc9240abb4d37))
* **core:** createGlobalFs API の非同期化とエラーハンドリング強化 ([a6a19fb](https://github.com/yohi/justice/commit/a6a19fb0239d792c8f6f9300dccb2397e3a52262))
* **core:** FileWriter に rename/deleteFile を追加 ([260d875](https://github.com/yohi/justice/commit/260d87527b0118b7c3cdc3215c3b442728afbade))
* **core:** FileWriterにrename()とdeleteFile()を追加しNodeFileSystemで実装 ([219ddfc](https://github.com/yohi/justice/commit/219ddfce6b745393c0f8cc96d0d908489ea7c5d6))
* **core:** JusticePluginにcreateGlobalFs()ヘルパーを追加 ([3fb9469](https://github.com/yohi/justice/commit/3fb9469fbf360b464c130c7c55834f2bfe968cb3))
* **core:** loop error pattern モジュールを追加 ([689231b](https://github.com/yohi/justice/commit/689231b8e1f77710eca13c28e59a7b6e977e9fdd))
* **core:** SecretPatternDetectorを新規追加（秘密パターン照合） ([cf07f76](https://github.com/yohi/justice/commit/cf07f769c12a038a6be727e1de2c4fbfba4cc1b8))
* **core:** TieredWisdomStoreにgetRelevant/getByTaskId/loadAll/persistAllを追加 ([8150a9d](https://github.com/yohi/justice/commit/8150a9d434621c178f108df486c3653e829d1bb9))
* **core:** TieredWisdomStoreを新規追加しカテゴリヒューリスティックで振り分け ([5f2ab6e](https://github.com/yohi/justice/commit/5f2ab6e5c8c4f45a2db38ced411d9968ef863410))
* **core:** WisdomPersistenceにsaveAtomic()を追加しtemp+renameで永続化 ([2e2ff76](https://github.com/yohi/justice/commit/2e2ff7635fc99f92046fd92d3bdc507ecb9e7de6))
* **core:** WisdomStoreにgetAllEntries/getMaxEntries/fromEntriesを追加 ([2c4115d](https://github.com/yohi/justice/commit/2c4115d5cfd60a12b404eacf4d9ec5cb904457a1))
* **core:** プロバイダエラー分類と賢明さストアの強化 ([c40d070](https://github.com/yohi/justice/commit/c40d07010688f79265e8dfa68a4fa172e657c9e9))
* **filewriter:** FileWriterの堅牢性を向上 (deleteFileのENOENT無視、renameでのディレクトリ自動作成) ([a7e3547](https://github.com/yohi/justice/commit/a7e35474f39d71d1833a09541f8cd9e78e0a6ba2))
* implement createGlobalFs and NoOpPersistence for global wisdom store ([4bb49dd](https://github.com/yohi/justice/commit/4bb49dd1f34b52db6ba7a1f721b93a3fa7a42bf0))
* **index:** TieredWisdomStoreとSecretPatternDetectorをexportに追加 ([143e023](https://github.com/yohi/justice/commit/143e023c2e685b6d1ff4b3c06295e6bd67ac7517))
* integrate TieredWisdomStore into JusticePlugin ([cd56627](https://github.com/yohi/justice/commit/cd56627a53391b0af7aaa961e24e20da31478613))
* make OpenCodePlugin the default export for automatic installation ([c51f480](https://github.com/yohi/justice/commit/c51f480f166d313aba55b3979b5c8de9ebdeeb1d))
* **plugin:** justice-plan-bridgeフックの追加と初期化処理の改善 ([6676b57](https://github.com/yohi/justice/commit/6676b5763e49e6f09916d118f2e298864df2639e))
* **runtime:** OpenCode plugin entrypoint を追加 ([d9791d1](https://github.com/yohi/justice/commit/d9791d1346387513cc7233724fce2c6aa21ff693))
* **runtime:** OpenCodeAdapter 와 runtime テスト基盤を追加 ([c875378](https://github.com/yohi/justice/commit/c8753788b9055bf4ba1ca099bf47513b7cbefcdb))
* **runtime:** OpenCodeAdapter のテスト容易性向上と初期化処理の改善 ([61e1f85](https://github.com/yohi/justice/commit/61e1f85d630a6a0fd1ed148a15839e1003ea9b2e))
* **runtime:** OpenCodeLogEntry型をエクスポート ([d850d9f](https://github.com/yohi/justice/commit/d850d9f33c788f51ea031f99315ee800fe5139a3))
* **runtime:** トースト通知をインジェクション後に表示 ([4e9d262](https://github.com/yohi/justice/commit/4e9d262471bab39307da87620df27e993d81298f))
* **runtime:** ワークスペースルートのフォールバックと初期化ロジックの改善 ([787080f](https://github.com/yohi/justice/commit/787080f2215913126a259055aef3080e1487edf8))
* **wisdom-persistence:** アトミック保存のための堅牢なファイルロックとパス検証を実装 ([3c58fda](https://github.com/yohi/justice/commit/3c58fda5f271e8378c5d99814036a147c7e8158d))
* **wisdom-store:** cross-project wisdom store の実装計画を追加 ([d84e3f0](https://github.com/yohi/justice/commit/d84e3f035400da68195a58128b63be8826c192cd))


### Bug Fixes

* **core:** fix type errors in feedback-formatter ([2e3e171](https://github.com/yohi/justice/commit/2e3e171bdb296229ea78b7f23d874bf511a2eb79))
* **core:** JUSTICE_GLOBAL_WISDOM_PATH におけるルートパスのバリデーション回避を修正 ([305e8aa](https://github.com/yohi/justice/commit/305e8aa2795835671384ab31aac64771b603a354))
* **core:** JUSTICE_GLOBAL_WISDOM_PATH の空パス入力を拒否 ([ce7263b](https://github.com/yohi/justice/commit/ce7263b6e5773671c906287020668884ba71c94f))
* **core:** move quota error patterns to transient classification ([7d3954a](https://github.com/yohi/justice/commit/7d3954ae8d23f5d52df3fdce325ee117a4722b93))
* **core:** preserve-caught-error ルールに従い、新しいエラー作成時に元のエラーを cause として渡すように修正 ([337621a](https://github.com/yohi/justice/commit/337621a608de2fb016a67e47983e1bfae907a171))
* **core:** throw inside finally を回避し、エラーオブジェクトの型安全性を向上 ([242797f](https://github.com/yohi/justice/commit/242797f5f814fc40d07bc094c9e0120940532c8e))
* **core:** TieredWisdomStore: 秘密検出時にグローバルストアへの保存をキャンセル ([b0e2bfa](https://github.com/yohi/justice/commit/b0e2bfaa2f782cfae6d26e37b298bc86ac80f058))
* **core:** TypeScript の型エラーを修正（WisdomScope インポート先、NoOpPersistence 型定義） ([974bd37](https://github.com/yohi/justice/commit/974bd3776532c59cdbf9a9a51b4dc8c7f600c572))
* **core:** Windows環境での無限ループと WisdomStoreInterface の型不備を修正 ([4d3d13f](https://github.com/yohi/justice/commit/4d3d13f5e48b59a27bba9d7e82bacbd6ab7646d4))
* **core:** Wisdom Store の秘密検出時グローバル昇格を警告ログへ変更、モデル未サポートパターン追加 ([884ab95](https://github.com/yohi/justice/commit/884ab9569ab26b901a81dbed23ed99845af8dd08))
* **core:** WisdomPersistence のアトミック保存とファイルシステム操作の堅牢性を向上 ([dd0f0cf](https://github.com/yohi/justice/commit/dd0f0cf3f811c351d4ed2085ead7e7031e3885c3))
* **core:** WisdomStore で不正エントリのフィルタリングとスナップショット返却を実装 ([4a7cc12](https://github.com/yohi/justice/commit/4a7cc122f84eaa029b0f0f557969035e40198e7e))
* **core:** wisdomストアのデシリアライズとロック処理の改善 ([de495a6](https://github.com/yohi/justice/commit/de495a629ff4653ddda599332df4b155dea7da97))
* **core:** Wisdom永続化処理の堅牢性とセキュリティを改善 ([1bbfe9e](https://github.com/yohi/justice/commit/1bbfe9ed7de95c1da76772cc4e4ca9911418ea9a))
* **core:** クォータ関連エラーの分類をプロバイダー設定に修正 ([88ef3f9](https://github.com/yohi/justice/commit/88ef3f9bc5d70079c4fd4ca5edd3905024866a12))
* **core:** グローバルWisdomストアのシークレット漏洩防止とGateway Timeoutパターンの追加 ([e1b05e7](https://github.com/yohi/justice/commit/e1b05e71944db2fccef01a33d3672cfdb53460ad))
* **core:** グローバルストアの安全性向上、耐障害性の改善、およびドキュメント・テストの整合性確保 ([17e5d57](https://github.com/yohi/justice/commit/17e5d57c2942a0e4ae77561f0ed88c2796f4a043))
* **core:** コードレビュー指摘に基づく永続化ロジックの堅牢化とセキュリティ改善 ([5422518](https://github.com/yohi/justice/commit/54225187892a103764b44dd323d30221b34ab984))
* **core:** ループエラー検出の正規表現を改善 ([23095af](https://github.com/yohi/justice/commit/23095af0d2d387f03d8a35a7c2906252a08bfaee))
* **core:** ロギングの例外保護強化、NoOpPersistence の修正、および SPEC の同期 ([444dbb7](https://github.com/yohi/justice/commit/444dbb72cf6c8b236ef9c5d0dfb5bf86bdc6f426))
* **core:** 修正したfinallyブロック内の未使用変数によるlintエラーを修正 ([61a07f2](https://github.com/yohi/justice/commit/61a07f262fa76b2aa75c37577cf04ac965dfffe8))
* **core:** 同一ホスト上のロックのStale判定ロジックを修正 ([efa96f5](https://github.com/yohi/justice/commit/efa96f5635b1dd46a7922a9dfa5ae2996b2e7277))
* **core:** 永続化ロック処理とファイルシステムパス操作の安全性を強化 ([05ac978](https://github.com/yohi/justice/commit/05ac978a70f58938f5b22883240a737097ee9831))
* **core:** 知恵の永続化ロック取得とエントリマージの修正 ([40f49f8](https://github.com/yohi/justice/commit/40f49f8e30bb517dfa66d21b3e47fb02cd42c23c))
* **core:** 秘密パターン検出の精度向上とインターフェースの活用 ([4807092](https://github.com/yohi/justice/commit/48070925ce731de877f0621a950f2e5e27603abc))
* **core:** 階層化知見ストアの統合と初期化漏れの修正 ([5a7c3ca](https://github.com/yohi/justice/commit/5a7c3ca1fa9dface8f2de4976ac2ae447c5fd123))
* ESLintエラーの解消とセキュリティ警告への対応、およびコードレビュー指摘の反映 ([0d42e73](https://github.com/yohi/justice/commit/0d42e737595634ab52cda1c103c28584435d2a6a))
* **eslint:** テストファイルにおけるセキュリティルールの調整 ([0a979b4](https://github.com/yohi/justice/commit/0a979b45fa2d06c981ee34a9545129c0e3ebc1b8))
* **lint:** ESLint のエラーと警告を修正（未定義ルール、未使用インポート、型定義の改善） ([863a62c](https://github.com/yohi/justice/commit/863a62c0e0268f39311fb30b91e0a81c6f555110))
* **lint:** eslint-plugin-security を導入し、Codacy の指摘（非リテラルパス）を抑制 ([243673a](https://github.com/yohi/justice/commit/243673ac372fc7343794445395e35cde47a3a845))
* **opencode-plugin:** handleHookの初期化エラーを隠蔽しないよう修正 ([0bce07a](https://github.com/yohi/justice/commit/0bce07aab9c3de3e411545ce1b026f362c9fe0b8))
* **opencode-plugin:** handleHookの統合とREADMEの更新 ([13fc1c9](https://github.com/yohi/justice/commit/13fc1c9d8a5a84421716b8584ddc2f1319982cf4))
* **opencode-plugin:** isOpenCodePluginInit型ガードを導入し、handleHookの安全性を向上 ([7918b1e](https://github.com/yohi/justice/commit/7918b1eb0f803a9f681fdba88191c6cf094502e2))
* **opencode-plugin:** lintエラー（anyの使用と未使用変数）を修正 ([11b16bb](https://github.com/yohi/justice/commit/11b16bbceb3922a00a98cdc472e2b074bbb5d465))
* **opencode-plugin:** pluginInstanceの暗黙のany型エラーを修正 ([495510d](https://github.com/yohi/justice/commit/495510d03ae5b7c810dee916ddf3ff336da30a55))
* **opencode-plugin:** オプショナルチェイニングを使用してバリデーションを簡略化 ([f351a6f](https://github.com/yohi/justice/commit/f351a6f11bd6549f955d3031715634cbc2e41bcf))
* **opencode-plugin:** プラグイン初期化のエラーハンドリングとリトライ機構を改善 ([ec9f8a8](https://github.com/yohi/justice/commit/ec9f8a8166d8396681c738d058971ea8124a267d))
* **provider-error-patterns:** 支払い・利用上限関連のエラーパターンをconfigに移動 ([bb4fe06](https://github.com/yohi/justice/commit/bb4fe060524f1027b5383735f09144c1dcb00845))
* remove unnecessary role check in plan-bridge (codacy warning) ([f0fe49a](https://github.com/yohi/justice/commit/f0fe49a6e93ee8684ef63b551e6bf08e390cd79c))
* resolve architecture and design discrepancies in wisdom store and error classifier ([a886d42](https://github.com/yohi/justice/commit/a886d4258a3abb5e2721d6458fb942d5e5e3f0cb))
* resolve code review comments and ESLint error in TieredWisdomStore ([a6de25f](https://github.com/yohi/justice/commit/a6de25fffcf106336efd5ebd7c8e63cff8c079e8))
* resolve documentation discrepancies in TieredWisdomStore and ErrorClassifier ([71e3954](https://github.com/yohi/justice/commit/71e3954846d79aba843087e35cc6fe8dd3c6f9a7))
* restore use of globalDisplayPath to fix typecheck error ([7798edc](https://github.com/yohi/justice/commit/7798edcc2f672ecbe80a1a3f570f3593c792143d))
* **runtime:** init.project.rootへのアクセスを修正 ([6f2b024](https://github.com/yohi/justice/commit/6f2b0249ace1e2ae547aa68a2f30cc17cf4dc010))
* **wisdom:** Codacyの指摘（不要なNull合体演算子）を修正 ([c2f6826](https://github.com/yohi/justice/commit/c2f682668ab448c3b665a75cb326e876e37059a4))
* **wisdom:** deserialize() において maxEntries の制限を遵守するように修正 ([81a4bad](https://github.com/yohi/justice/commit/81a4bad47da2fbad5c41f33fe247f25a5d2bb0c3))
* **wisdom:** staticメソッドのバインド解除に伴う不具合とデータ欠落の修正 ([325bf7c](https://github.com/yohi/justice/commit/325bf7cb1b79b2a7648a2ecbfa18679ab3384d2d))
* **wisdom:** WisdomStore の型安全性向上と配列操作の最適化 ([c72e061](https://github.com/yohi/justice/commit/c72e061140804f458c660f551bf12d901b98bec4))
* **wisdom:** 秘密情報検知の厳格化とグローバル昇格時の保護および注入優先順位の適正化 ([8143973](https://github.com/yohi/justice/commit/81439735016eede84cef6d4bc7cfd759582e3194))
* テスト結果パースの信頼性向上と型安全性の強化 ([0dced5f](https://github.com/yohi/justice/commit/0dced5fccb60dc5db32402861354b9a9f82eafd4))
* 依存関係解析、テスト結果解析、OpenCodeアダプターの修正と改善 ([3f798d1](https://github.com/yohi/justice/commit/3f798d129c6c98b6ef3fdcc8020ce0f29b6546e8))
* 型チェックエラーの解消とCI環境での型定義参照の問題を修正 ([434abc3](https://github.com/yohi/justice/commit/434abc3087c4c7cbdcf3b76c8aa867722df425b0))

## [1.1.0](https://github.com/yohi/justice/compare/v1.0.0...v1.1.0) (2026-04-19)


### Features

* **core:** ErrorClassifier にプロバイダエラー分類機能を追加 ([5ec033b](https://github.com/yohi/justice/commit/5ec033b001ab75fc7aa817f35307a0c797db74e0))
* **core:** ErrorClassを拡張しprovider_transient/provider_configを追加、パターンファイル新規作成 ([def43bc](https://github.com/yohi/justice/commit/def43bce76881709d1a637dea5d4818427751632))
* **core:** OmOランタイムエラーのプロバイダエラー分類を実装 ([ebb0880](https://github.com/yohi/justice/commit/ebb0880c160401a006efafba5640e53afaf92391))
* **core:** エラー分類器にプロバイダーコンテキストの処理を追加 ([06912a2](https://github.com/yohi/justice/commit/06912a21f8f81a28b98852fea2e3f87f4c51faf9))
* **core:** プロバイダーエラーの分類と処理を追加 ([f940898](https://github.com/yohi/justice/commit/f94089835a637e0fbbd223c513f3a9f6e1953811))
* **core:** プロバイダーコンテキスト対応エラー分類 ([13f1160](https://github.com/yohi/justice/commit/13f1160827bc236b5433922e52c1f7692772c547))
* **core:** プロバイダーのエラー分類機能強化とパターン更新 ([926bea0](https://github.com/yohi/justice/commit/926bea0d0b36a8c924fe9a8d40c786a8e0f11731))
* **error-classifier:** プロバイダエラーの分類ルールとエスカレーションメッセージを追加 ([8bd93b6](https://github.com/yohi/justice/commit/8bd93b67a34271f83de8f2962460c1f9f4372da6))


### Bug Fixes

* **core:** provider_transient エラーメッセージに自動リトライ無効化を追記 ([ab10069](https://github.com/yohi/justice/commit/ab1006907df42dc42601ee1dff239f79f540a4c6))

## 1.0.0 (2026-03-24)


### Features

* **core:** CategoryClassifierの実装 — タスクカテゴリの自動選択 ([d754565](https://github.com/yohi/justice/commit/d7545654ae3e75bc9cfe8b2e1c1ed73b25a697d6))
* **core:** DependencyAnalyzerの実装 — タスク依存関係の解析と並列実行可能判定 ([37e269f](https://github.com/yohi/justice/commit/37e269f17cdded467e0d79d8fac7b305bb8e46cc))
* **core:** FeedbackFormatterを追加 — task()出力をTaskFeedbackに構造化 ([8e72edf](https://github.com/yohi/justice/commit/8e72edf468beef8a757c03449cb562c9be51da24))
* **core:** JusticePluginオーケストレーターの実装 — イベントルーティングと共有状態管理 ([35e8eee](https://github.com/yohi/justice/commit/35e8eee8518c33d7e73bccc6ee2325f6ca40e300))
* **core:** LearningExtractorを追加 — TaskFeedbackからの学習抽出 ([408cfbe](https://github.com/yohi/justice/commit/408cfbed3768a8620302e1f7149a48689c4e9c2d))
* **core:** PlanBridgeCoreを追加 — plan解析からDelegationRequest生成 ([9290b0a](https://github.com/yohi/justice/commit/9290b0ab9fae28906ae64cac1ff3a05a19613203))
* **core:** ProgressReporterの実装 — 進捗レポート生成 ([b0d1914](https://github.com/yohi/justice/commit/b0d19141b4fd047d446207bc40f4cc9c0120ba5c))
* **core:** SmartRetryPolicyを追加 — 指数バックオフとコンテキスト縮小 ([ad4d5cf](https://github.com/yohi/justice/commit/ad4d5cf230c2f04250fee9a7d49d0df54696324a))
* **core:** StatusCommandの実装 — プラン進捗・依存・並列タスクの構造化レポート ([f3c8990](https://github.com/yohi/justice/commit/f3c89908b3510e4201ff1282f9df50de2f59690b))
* **core:** TaskSplitterを追加 — 失敗タスクの自動分割指示生成 ([6cad589](https://github.com/yohi/justice/commit/6cad5894fb73cdf71043491c9123fcdb7a8969bc))
* **core:** TriggerDetectorを追加 — plan.md参照と委譲意図の検出 ([3085881](https://github.com/yohi/justice/commit/3085881eb9d3f76358416d638e5715397511f07c))
* **core:** WisdomPersistenceを追加 — 学習データのファイル永続化 ([cdcb0cc](https://github.com/yohi/justice/commit/cdcb0cc8a30bcb5fa20292d6af8854cce22b5789))
* **core:** WisdomStore型定義とインメモリストアを追加 ([8cab3fd](https://github.com/yohi/justice/commit/8cab3fd60baa1a27dc76009c0ae24d066591b4fa))
* Devcontainer環境の構築 ([75c4ced](https://github.com/yohi/justice/commit/75c4ced09ae11864f87bcee2daeae671bcde713b))
* ErrorClassifierおよびCompactionProtectorの実装 ([93ce000](https://github.com/yohi/justice/commit/93ce0005c853f7201e29d10a4f1cc2736e0dd5a4))
* **hooks:** CompactionProtectorの学習保護を強化 ([a8b85b2](https://github.com/yohi/justice/commit/a8b85b2fe9fe6c16d42235e0a12c21d250110770))
* **hooks:** LoopDetectionHandlerを実装 — loop-detectorイベント統合 ([ebacc01](https://github.com/yohi/justice/commit/ebacc011768880328bca3bb9cf4d94203202dd3c))
* **hooks:** PlanBridgeに学習データの注入を統合 ([21a65fe](https://github.com/yohi/justice/commit/21a65fe3828a753fcd9016f3145cf2492795f88f))
* **hooks:** PlanBridgeの並列委譲・カテゴリ自動選択・進捗レポートの統合 ([82c6818](https://github.com/yohi/justice/commit/82c681888e19615170b26be288a2f2d5cad9b732))
* **hooks:** PlanBridgeフックを実装 — Message/PreToolUseイベントハンドリング ([7c5b7bb](https://github.com/yohi/justice/commit/7c5b7bbd134b4678771c2b3c8421faad61024a8c))
* **hooks:** TaskFeedbackHandlerに学習抽出・蓄積を統合 ([53af1c3](https://github.com/yohi/justice/commit/53af1c38607b103c754da9850f61e88fd424f32f))
* **hooks:** TaskFeedbackHandlerへSmartRetryとTaskSplitterを統合 ([1ac4719](https://github.com/yohi/justice/commit/1ac47190b92a316ab91ff517f37fbd2c350a70e8))
* **hooks:** TaskFeedbackHandlerを実装 — PostToolUseのフィードバックループ ([689d22d](https://github.com/yohi/justice/commit/689d22df49c0dc09210033c229da8ae7641f48a0))
* **index:** Phase 5のエクスポート追加 + Wisdomインテグレーションテスト ([5ec3a4f](https://github.com/yohi/justice/commit/5ec3a4f06b2b5e107224daa107612fc6f2ee0a11))
* **integration:** Phase 6 エクスポートとマルチエージェント連携フローのテスト完了 ([e6aa98b](https://github.com/yohi/justice/commit/e6aa98ba949eb9797656e9856bc334c2927c0b51))
* **integration:** Phase 7エクスポート追加 + プラグインオーケストレーターフローのテスト完了 ([fff015d](https://github.com/yohi/justice/commit/fff015d394b05ae8eed418ab6199117f15a8d2f8))
* Phase 7 Plugin Orchestrator & Runtime Integration ([0af60e0](https://github.com/yohi/justice/commit/0af60e02803a876febe8af6d369da399a030a8d6))
* PlanParserおよびTaskPackagerの実装 ([567e598](https://github.com/yohi/justice/commit/567e598ed257f9564d502a9ec55ac84bf8d473bc))
* **runtime:** NodeFileSystemの実装 — Node.js fsベースの実ファイルシステムアクセス ([ff12d90](https://github.com/yohi/justice/commit/ff12d90cb61d719ba4409c291a82c1b939368e62))
* **types:** OmO Hook API型定義とFileReaderインターフェースを追加 ([80659e5](https://github.com/yohi/justice/commit/80659e51b32ecb4ad0486dfbce10d7e068fdf75e))
* **types:** PostToolUsePayload・FileWriter・FeedbackAction型を追加 ([3aabd68](https://github.com/yohi/justice/commit/3aabd68eae6a2e1be2a3f9f756c9a9de0055eae3))
* エントリポイント・AGENTS.md・READMEの追加 ([68bd1dc](https://github.com/yohi/justice/commit/68bd1dc4fdaee6d7f647b530c89b8530c21c16cf))
* コアデータモデルの型定義とテストフィクスチャの追加 ([61061d3](https://github.com/yohi/justice/commit/61061d3c04726cf61a63112054de329384995bf4))
* プロジェクト足場の構築 (package.json, tsconfig, vitest, eslint) ([b0a306e](https://github.com/yohi/justice/commit/b0a306e05b1da042f70fd4c73967bf632bc319de))


### Bug Fixes

* **core/hooks:** スマートリトライとタスク分割の不整合を修正、型安全性の向上 ([70d2790](https://github.com/yohi/justice/commit/70d27908f1c6b04be77fd671d9dd458129674be4))
* **core:** 認証情報マスキングの token 形式対応と依存関係警告の整合性向上 ([fdc5e01](https://github.com/yohi/justice/commit/fdc5e01417ab876633cc6ded69eac8fa7dc1d11b))
* **core:** 認証情報マスキングの改善と依存関係解析の警告追加 ([5725677](https://github.com/yohi/justice/commit/5725677036db3e4639489dd02a79d7d4b621f459))
* **hooks:** TaskFeedbackHandlerの指摘事項修正とテストの改善 ([0c33cd5](https://github.com/yohi/justice/commit/0c33cd58c6b7fdff4eff2de6063be1c03d72af97))
* JusticePlugin のエラーハンドリング保護と CompactionProtector の状態クリア処理の追加 ([09e188a](https://github.com/yohi/justice/commit/09e188a383b0cfa144760593e246c5cc5f365198))
* JusticePlugin の競合状態防止とエラーハンドリングの改善 ([14eecc3](https://github.com/yohi/justice/commit/14eecc3310b9ed89ecd55f0d696d872fe3edebe9))
* **lint:** remove unused variables to pass strict linting ([405a1be](https://github.com/yohi/justice/commit/405a1be530d24a9f70bcebca89d520d8576fa4fe))
* **plan-bridge:** パス正規化の許容とエラーハンドリングの精度向上 ([8077e35](https://github.com/yohi/justice/commit/8077e358388840bdc7627cbd705c124e4d8ce963))
* **plan-bridge:** ファイルI/Oエラー時のフェイルオープンとパス検証強化 ([a51975d](https://github.com/yohi/justice/commit/a51975d27931bea4e0adfd4679d227c5b648836d))
* PlanParserとTaskPackagerの設計改善 (エラーノートのフォーマット、タスク抽出ロジック、言語の統一) ([e552e7b](https://github.com/yohi/justice/commit/e552e7b0c3d0fda9530531252f5326a040715b1d))
* **test:** remove unused variables to pass lint ([2f8653f](https://github.com/yohi/justice/commit/2f8653f064d33902bd8ca687494f10c18e69da91))
* **types:** typecheck警告修正 + EventPayload型を具象化 ([6321fda](https://github.com/yohi/justice/commit/6321fda60e759c035fce54c49ed3c11cfe2b1b37))
* **wisdom:** 学習データのサニタイズ処理（秘匿情報のマスクと最大長制限）を追加 ([0cf9419](https://github.com/yohi/justice/commit/0cf9419a9913fba977e95ec77d2326467569fb5d))
* **wisdom:** 学習抽出時のタイムアウト対応とインポート/エクスポートの整理 ([e9beefb](https://github.com/yohi/justice/commit/e9beefb40af4f781de2e7fa1edf8fb3e762c255c))
* **wisdom:** 指摘事項の修正（シグネチャ整理、バリデーション追加、重複排除、テスト修正） ([177f6a3](https://github.com/yohi/justice/commit/177f6a3f5a6a9f83ff9e9ffeb109c06cc9657f8f))
* チェックボックスパースの不整合およびsetActivePlanのバリデーション修正 ([23a8954](https://github.com/yohi/justice/commit/23a8954beb96c7132de8bf26044c1c00c7c9d9c6))
* レビュー指摘事項の反映 (Dockerfile, .gitignore, plan-parser, task-packager, 等) ([68c2621](https://github.com/yohi/justice/commit/68c262106eb349b07665224f49500b52d6c6117f))
* 依存関係・ファイルアクセス・オーケストレーター等の修正（追加指摘分） ([788b3f6](https://github.com/yohi/justice/commit/788b3f65cfeb2251c64a8735dbb16f5fc2e9bac3))
* 依存関係・ファイルアクセス・学習抽出等の修正 ([d86d15c](https://github.com/yohi/justice/commit/d86d15c62f238db8e0b1ae5227e6221d2c48dd7e))
* 依存関係の解決とエラーハンドリングの改善 ([6620ca4](https://github.com/yohi/justice/commit/6620ca457e53b55ab2604e2e5f6e6f3debe46821))
* 追加のレビュー指摘事項を反映 (エラー分類のガード、不変ポリシー、安全なフェンス、マークダウン見出し) ([416e807](https://github.com/yohi/justice/commit/416e80772d09eadcbd9936f31e65600989b72c5d))
