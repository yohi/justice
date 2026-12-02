# B1 Native Capability — 最終限定調査記録

状態: **FINAL_CHECKPOINT / PARTIAL_EVIDENCE**。調査基準は Justice `0b3053631d8ca5d0c2b0171cecee5a9547e932ba`、最終実証開始HEAD `1787614a91de3a3e4a65b43d2d945472b3999fcb`、OpenCode 2.3.2。限定実証は実行したが、観測Pluginを確認できずCapability成立証拠は取得できなかった。これはB2以降の実行承認ではない。

## 証拠と環境

- `@opencode/plugin` 2.3.2 の `dist/promise/tool.d.ts` と `session.d.ts`、固定タグ [Session](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/session.ts)、[Message](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/session-message.ts)、[Model](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/model.ts) を静的確認。以下のJustice型はSDK APIではない。
- [固定タグ subagent実装](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/tool/plugin/subagent.ts) は、`sessionID` による再利用、親ID検証、background返却、および結果metadataの `sessionID` を示す。これは実装読取であり、任意のTool.Resultの公開metadata保証でもRuntime観測でもない。
- `docs/superpowers/specs/2026-11-29-rc4-native-evidence-observation-design.md` §4は、固定2.3.2・隔離Mockでshell hookのcall/session ID・完了・中断等を観測した記録。subagentのInvocation境界は対象外。
- `docs/superpowers/acceptance/justice-v6-s5-host-acceptance-record.md` §4は、固定2.3.2・隔離Mockの単一Sessionで `session.get` と3ページの `session.messages` を観測した記録。子への帰属、全Invocation、現在のServer plugin domainを証明しない。
- `spikes/child-session-correlation/README.md` は1.18.29の旧hook/APIでの観測であり、2.3.2の証拠として転用しない。既存S5/T6 Mock資産の再利用評価と、未完成の適応手順は `docs/superpowers/plans/2026-11-30-justice-v6-s4-capability-aware-orchestration.md` Task 1にある。
- ホストRuntimeは2.3.2で、バイナリSHA-256は `e6543f6e5c39c40971ba38afd1819ac852c29ac735b5a89065d3d148d47f27ad` と過去記録に一致。既存devcontainerのグローバルRuntimeは1.18.29、plugin SDKは2.3.2。OwnerのD-B1-01はB1のホスト隔離Mock実証を許可し、通常の製品検証はdevcontainerで行う。
- 前回の隔離予備確認ではNative Runtime・Mock Provider・モデル要求を起動していなかった。今回の実証とその限界は末尾の最終限定実証に記す。
- Issue #357/#413/#388、PR #434、Design §5、Plan B1を照合。PR-A mergeは指定masterと一致。古いIssue本文の未承認記載は今回のOwner指示でB1のみ承認されたことと区別する。

## C1–C4 matrix

静的確認は個別の宣言・実装についてのもの。Runtime状態はCapability全体についての判定。

| Capability | static_contract | runtime_capability | 根拠と残余 |
|---|---|---|---|
| C1 Session / Tool | VERIFIED（部分） | NOT_VERIFIED | Tool hooksに `sessionID`, `agent`, `messageID`, `id`, `tool`, `input`、AFTERにstatus/result/error。Session.Infoにid/parentID/projectID/location。RC4はshellの一部のみ実測。subagent親call→child IDの一意な実測とlocation照合は未確認。 |
| C2 Invocation | NOT_VERIFIED | NOT_VERIFIED | Sessionのbusy/idle/outcomeは最新実行に関する値で一意なInvocation IDではない。subagentは既存childを再利用可能でbackground。遅延、複数委譲、孫、並行、cancel/resume、epoch、個別event所属の境界は未証明。時刻近接・parentIDだけでは帰属不可。 |
| C3 Message / Model | VERIFIED（部分） | NOT_VERIFIED | Assistantにはid/agent/model、Model.RefにはproviderID/id/optional variant。S5記録の3ページ取得は単一Sessionのみ。Server SessionDomainにはmessage listがなく、HTTP側のpaginationとInvocation範囲の実装可能性は別途検証が必要。variant欠落はUNKNOWN、Provider直接相関もUNKNOWN。 |
| C4 Request binding | NOT_VERIFIED | NOT_VERIFIED | subagent入力にagentが存在してもNamed Request IDの結合を保証しない。同一Agent・複数Request、Category、複数Invocation、同一Model、再利用・設定不一致は未証明。名前・モデル・順序で推測しない。 |

Requested、Configured、Recommended、Selected、Native Observed、Provider Correlatedは別の情報。設定や自己申告はNative Observedの証拠ではない。

## 内部Portと公開情報の対応

| Justice内部契約 | 公開API / field・静的確認 | Runtime観測 | 制約 |
|---|---|---|---|
| NativeObservationPort | Justice内部interface | 未実装 | SDK同名APIなし |
| NativeRead / NativeUnknownReason | 内部結果・固定理由 | 該当なし | 欠測・上限・矛盾をUNKNOWNにする |
| NativeSession | `session.get` → Session.Info `id,parentID,projectID,location` | S5単一Session、RC4はlocation未証明 | 同一project/directoryはworkspace完全隔離を証明しない |
| NativeEdge / InvocationIdentity | hookの親識別子、Session.Info、subagent固有metadata候補 | 1.18.29旧Spikeのみ | 正確な開始/終了anchorと再利用時のedgeは未証明 |
| NativeMessage | Assistant `id,agent,model.providerID,id,variant?`、Sessionは取得対象から対応付け | S5単一Sessionの取得 | Invocation所属未確定、variant欠落は既知の指定なしと同一視しない |
| NativeInvocationEvidence | edgeと限定messageと結果の内部合成 | 未実施 | complete/terminalは証明が必要 |
| EventData / ObservationEvent | ToolHooks識別子・phase・入力/結果を最小化 | RC4 shellに限定 | sequence・分類はJustice内部、時刻やsequenceは所属の証明ではない |
| EpochKey / ObservationSnapshot | Justice内部のepochと集計 | 未実施 | Nativeに同名契約なし。OFF/re-ONの隔離は未証明 |

| メソッド | 成立条件と現状 |
|---|---|
| `subscribeTools` | `tool.hook("execute.before"/"execute.after")` とdisposeを利用可能な宣言。RC4 shell観測あり。active epochへのcapture、欠測・全ケースの完全性は未検証。 |
| `readSession` | 公開 `session.get` の返却値についてID・parent・project・directoryを検証できる場合のみOK。S5は単一Session取得のみ。 |
| `proveInvocation` | 親session/message/callと構造化child ID、child parent/project/directory、再利用を含む正確な開始・終端の証拠が必要。現状UNKNOWN。 |
| `belongsToInvocation` | 各eventのmessage/callが特定Invocationの境界に属する直接証拠が必要。旧履歴、遅延、並行、cancelは未検証。現状UNKNOWN。 |
| `readInvocationMessages` | 公開HTTP Message取得の完全なcursor連鎖と上限（8 pages/256 messages）、証明済みedge・個別所属・終端が必要。Server domainに架空のlistは追加しない。欠落・上限・variant不明はUNKNOWN。 |

R06 `correlateExecution` は観測済み親callのchild IDとchildのparent IDによりDIRECTを返すPure Coreだが、再利用Invocation境界を証明しない。R06のモデル比較をvariantの既知性判定なしに完成証拠へ使わない。

## 残余とOwner checkpoint

- C1/C2がPASS_BOUNDEDでないためB2/B3/B4 HOLD。PR-B全体はREADYではない。
- Fixtureの肯定例をNative観測から構築できないため、肯定例を捏造せず、B1指定のRED/GREEN fixtureテストは未作成。既存Synthetic FixtureはRuntime証拠ではない。
- 以前のcheckpointでは追加mount、Runtime install、Volume変更を実行せず、新規Native実証も未実施だった。今回の限定実証結果は下記参照。

## 検証結果

対象HEAD `0b3053631d8ca5d0c2b0171cecee5a9547e932ba`、既存devcontainer、Bun 1.4.4。4コマンドを並行実行したため、テストとbuildの干渉は排除できない。

| コマンド | 結果 |
|---|---|
| B1限定RED/GREEN | NOT_EXECUTED。実観測に基づく肯定Fixtureがない。 |
| `bun run test` | 失敗: 9 files failed、215 passed、2 skipped；1 test failed、3733 passed、7 skipped。8 suiteはEACCES、`opencode-v2-plugin-contract.test.ts` のloader契約assertionも失敗。原因は未確定。 |
| `bun run typecheck` | 失敗: TS6053、2つの既存runtime sourceを読み込めず。 |
| `bun run lint` | 失敗: 既存runtime sourceの読取EACCES。 |
| `bun run build` | 失敗: 既存 `dist/` 出力先の書込EACCESおよびsource読取失敗。ビルドが一部の無視対象出力に書き込んだ可能性は未排除。 |

### D-B1-01〜03 再開後

- 前回の `docker exec` はコンテナ既定のbun UID 1000を使用。rootless UID mapはコンテナUID 0をHost UID 1000に対応させ、コンテナUID 1000を別Host UIDに対応させる。対象sourceはHost UID 1000所有・mode 0600、親ディレクトリは0775、対象distファイルは0664でACLは基本権限のみ。bind mountと共有node_modules volumeを確認。
- `.devcontainer/devcontainer.json` 指定のrootで再実行するとsource読取とdist書込みが可能。所有者・mode・ACLは変更していない。前回のEACCESを再現した実行ユーザーと今回の実行ユーザーは異なる。
- 前回buildにより無視対象 `dist/` に部分出力が生じた可能性は残る。今回のbuildも `tsc` の途中で失敗し、一部出力を書き込んだ可能性がある。既存出力の削除・復元はしていない。
- 対象HEADは上記と同じ。devcontainerで4コマンドを**逐次**実行した。

| コマンド | 再開後の結果 |
|---|---|
| `bun run test` | PASS: 224 files / 4089 tests passed、2 files / 7 tests skipped。前回のloader assertionは再現せず、前回の原因は断定しない。 |
| `bun run typecheck` | FAIL: `SkillDomain.list`、`AgentDomain.list`、`ModelDomain.list` の不存在と後続のimplicit any。EACCESではない。依存環境とsourceのどちらに原因があるか未確定。 |
| `bun run lint` | PASS: 0 errors、644 warnings。 |
| `bun run build` | FAIL: typecheckと同じTypeScriptエラー。 |

D-B1-03によりMarkdown調査記録のみを納品対象とする。製品検証FAILは解消済みと主張しない。既存HOME、共有Volume、依存、製品sourceおよび永続Runtime設定は変更しない。

## D-B1-04〜07 最終限定実証

Ownerはホスト隔離Mock、最小ドライバー、3優先ケース、無関係なSDK型是正の延期、最終checkpointを承認。今回の製品コマンドは再実行していない。Runtime `2.3.2` の実行ファイルdigestは上記と一致。

一時ドライバーは既存S5/T6のMock HTTP/SSE形式を参考に、固定Runtimeと決定的OpenAI互換Loopback Mock、公開tool hook登録Plugin、公開Session APIの限定取得を組み合わせた。製品distには依存しない。概略の再現条件: bubblewrap user/net/pid/ipc namespace、`/usr`, `/lib`, `/lib64`, `/bin` と固定Runtimeのみread-only、専用一時領域のみ書込み可、空のHOME・XDG各領域、空の環境から必要値とダミー認証のみ設定、合成Project/Session/Message。親の合成入力からMockが `subagent` tool callを送る方式であり、Nativeの子ID・結果はMockが捏造しない。

事前ゲート: interfaceは `lo` のみ、外部IP接続は `ENETUNREACH`、同一namespace内loopback socketのlisten/connect成功、Host HOMEと `/run/user` 不可視、余分なFDを閉鎖。MockとRuntimeは同じnetwork namespaceで起動し、Mockはloopbackに限定。ネットワーク上の外部Providerへの経路はない。実Credentialや通常OpenCode設定・Session履歴をsandboxへマウントしていない。Mockログイン情報は合成値のみ。観測PluginはHookから識別子・phase・statusと構造化child ID候補のみ一時記録する設計。

| ケース | 結果 | 最小化した観測・制約 |
|---|---|---|
| CASE-01 新規Child | NOT_VERIFIED | 初回およびハーネス診断追加後の1回の再試行はともに `NO_SUBAGENT_AFTER`。各回Mock request 4件、Mock側にはsubagent toolが掲載されていた。再試行時、公開plugin一覧に観測Pluginのactive確認は得られず、Hook記録も得られなかった。親子ID、after metadata、location、子event、Native Assistant Messageは未取得。Mock側のtool掲載をNative委譲の成立に昇格しない。 |
| CASE-02 完了後再利用 | NOT_EXECUTED | CASE-01の検証済みchild IDがない。旧履歴除外・Invocation境界はUNKNOWN。 |
| CASE-03 実行中追加委譲 | NOT_EXECUTED | CASE-01の検証済みchildおよび実行状態がない。合流や個別event帰属はUNKNOWN。 |

CASE-01の失敗はハーネス/Plugin確認不足であり、Native Capabilityの不成立や公開契約の欠如の証明ではない。再試行は1回のみ、追加のC3/C4専用ケースなし。停止後に両一時領域を削除し、RuntimeとMockはsandbox PID namespace終了前に停止した。生Prompt・会話・raw payload・Credentialを証拠として残していない。

### 設計適合性と判断

固定版の静的実装によればsubagentはbackgroundでchild再利用が可能で、稼働中childへの追加入力は現在の処理に合流し得る。今回この挙動自体はRuntimeで観測できなかった。Session関係、親の委譲call、実行区間、個別event所属、複数Invocationの混在は別の事実であり、前者から後者を推論しない。C1〜C4は上記のとおりすべて `NOT_VERIFIED`。`proveInvocation`、`belongsToInvocation`、`readInvocationMessages` の条件は満たされずUNKNOWN。`subscribeTools` と `readSession` の宣言・既存限定証拠を新規観測の成功と混同しない。

| 選択肢 | 実用性・安全性・費用・設計影響 |
|---|---|
| A CURRENT_DESIGN | 正確なInvocation別帰属に最も整合するが、必要な証拠は未取得。費用と成立性は未確定。現行設計の変更不要だがB2開始条件は未達。 |
| B BOUNDED_SESSION_OBSERVATION | 新規child等に限定し、再利用・並行・追加委譲をUNKNOWNとする候補。実用範囲や安全なepoch切り分けは未実証。設計変更・費用判断が必要で今回採択しない。 |
| C HOLD | 誤帰属を避け、追加費用を抑える。P1/P3は利用できない。現行設計と開始条件を維持。 |

**推奨: C HOLD。** 現在の証拠はAの成立もBの安全な限定範囲も証明しないため。これはNativeに実現可能性がないという判定ではない。B2/B3/B4はHOLD、PR-B全体はREADYではない。B1は最終checkpointで終了し、追加作業・設計変更の開始はOwner判断とする。
