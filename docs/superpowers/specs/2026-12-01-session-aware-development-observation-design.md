# Justice — Session-aware Development Observation

Status: Owner-approved direction (D-01–D-07); Review Gate F-001–F-005 limited document remediation. A-ROUTE: OPTION_A_TUI_EXCLUSIVE ADOPTED by Owner; PR-A Task A1/A2 implementation AUTHORIZED; PR-B not authorized (capability conditional). Baseline: v6.1.0 (`9ab4e80d60e5ca273f5696d4341b519adff79386`). Issues #357, #413, #388. Target OpenCode 2.3.2, Superpowers 7.0.2. Version/release decision separate.

## 1. Intent and evidence

Improve everyday SDD without adding another orchestrator. The 2026-12-01 clamp Pilot reported successful implementation, review and 6/6 final tests. Report showed `FOREIGN_ACTIVITY`, `OTHER_SESSION_ON`, `touched=3`, ChangeSet/Scope UNKNOWN and RED=0/GREEN=1. Child RED/GREEN was reported but not independently correlated. GAP-03/04 declaration display was observed; no AC or Task completion proof. S4 guidance reported two matching candidates, but explicit state and runtime model were not independently observed.

Fixed sources: [daily-advisory-session](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/daily-advisory-session.ts), [daily-advisory-report](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/daily-advisory-report.ts), [s4-plugin](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/s4-plugin.ts), [R06](https://github.com/yohi/justice/blob/v6.1.0/src/core/s4-execution-identity.ts), [advisory-rpc](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/advisory-rpc.ts), [advisory-tui](https://github.com/yohi/justice/blob/v6.1.0/src/runtime/advisory-tui.ts). Static inspection establishes existing coarse attribution and command/context behavior, not the precise real-host event order or availability of all required public Native fields.

## 2. Decisions and approaches

- D-01: P1 activity attribution, P2 S4 UX and P3 Native execution identity all in scope.
- D-02: All verified descendants, not only direct children; each edge must be independently established.
- D-03: Aggregate into root observation epoch, not auto-enable descendants.
- D-04: Shared read-only evidence collector and correlation; separate policy, baseline, resolution and lifecycle for Daily and S4. Separate duplicated collectors rejected due to inconsistent identity and maintenance. Always-on collection rejected (D-05); collect only for relevant active subscriptions.
- D-05: Independent opt-in windows; memory only, no new persistent storage.
- D-06: Adopt the integrated design direction; no execution or authority expansion.
- D-07: Two PRs: A delivers P2 and both documents; B delivers P1+P3, after A merges. One PR rejected due to breadth; three rejected because a standalone unconnected core has insufficient immediate user value. No separate documentation PR.

## 3. Invariants

Native First / Superpowers First / Default OFF / Advisory Only. Preserve Strict E1/E2/E3 and Production Opt-in HOLD, existing Native permissions, justice_review, V1 and existing Daily commands, S4 resolver/default RESTRICT/explicit IGNORE and multi-request limits (16 requests, 8192 guidance characters). No model override, dispatch, automatic retry/fallback, scheduler, DB, extra LLM, synthetic messages, private SDK/SQLite access, quota inference or new authority. S4 state is not authenticated authorization. Preserve formalVerdict UNKNOWN, ownerAuthorityStatus NOT_PROVEN, coverageCompleteness NOT_ESTABLISHED, trustLevel OBSERVED, taskBoundary UNKNOWN. GAP-03/04 declarative only; GAP-05 deferred. No new workspace isolation claim; explicit workspace-scoped location remains unsupported for new observation. Unknown/partial evidence must never authorize actions or promote coverage.

## 4. PR-A — S4 native TUI (P2)

### 4.1 登録経路と実装開始条件 (F-001)

固定根拠: OpenCode v2.3.2 公開 [CommandDomain](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/command.ts) (`transform`/`add`, `execute: Promise<void>`)、[TUI Context](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/tui/context.ts#L407-L499) (`keymap.layer`, `mode: "global"`, `slash`, `palette`, `run`, `priority`)、[RpcDomain](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/rpc.ts) (`register`)。既存 [RC3 Native TUI設計・実機記録](https://github.com/yohi/justice/blob/v6.1.0/docs/superpowers/specs/2026-11-29-justice-v6-rc3-native-tui-design.md) では固定Hostで同名Server/TUIコマンドがslash候補に並ぶ衝突を観測し、DailyはServer登録を撤去した。TUIのlayer priorityは他のactive layerとの競合用であり、ServerコマンドをTUI discoveryから除外する保証ではない。公開CommandDefinitionにclient種別/非TUI限定の登録属性は確認できない。既存S4の非TUI実利用範囲および排他的な同名共存は `NOT_VERIFIED`。新規実機試験は未実施。

| 経路 | 登録主体 | 実行主体・契約 |
|---|---|---|
| TUI slash / palette | 既存TUI plugin、`keymap.layer(() => ({mode:"global", ...}))` にS4の3名を各1回追加 | `run` は専用RPCを1回だけ呼ぶ。Native commandへの転送、fallback、prompt、synthetic禁止 |
| S4 RPC | Server、`rpc.register`、`justice-s4-advisory.execute` | 唯一の状態保持者・`executeS4Command`。TUIの操作もこの経路 |
| Server `command.transform` の同名3コマンド | 現行v6.1.0ではServer | 上記TUIとの同時登録禁止。登録優先度やclient種別の推測で共存させない |
| 非TUI | A-ROUTE採択（Owner承認）によりServerの3コマンドを廃止。非TUIには3コマンドを提供しない | 排他的共存の根拠なし。非TUIでの直接RPC利用を新たな互換保証としない |
| Daily 5コマンド | 既存登録のまま | RPC・home `/justice-on`・表示・状態遷移を変更しない |

**Owner decision gate A-ROUTE（ADOPTED: OPTION_A_TUI_EXCLUSIVE）:** Ownerは非TUIでの3コマンド提供終了という互換性変更を明示承認し、RC3と同じTUI専有方式を採択した（PR-A Task A1/A2実装承認済み）。以下は採択された条件の記録。推奨はRC3と同じTUI専有方式。Ownerが非TUIでの3コマンド提供終了という互換性変更を明示承認した場合に限り、Server `command.transform` のS4 3登録とstatusRequestsによる旧STATUS供給を取り除き、TUI登録＋RPCへ置換する。S4 Context guidance hookは維持する。hookの登録条件は`src/runtime/s4-plugin.ts` registerS4Pluginの早期終了と整合し、RPC対応hostでのみ登録される: RPCの`register`不能なhostでは何も登録せず、workspace非対応・設定不正・directory/projectID不在のfixed経路では固定回答専用RPCのみを登録しguidance hookは登録しない。非TUIには3コマンドが提供されないことをREADMEに明示（Server RPCは残るが一般ユーザー向け代替CLIは新設しない）。名前はTUIで維持。Ownerが非TUI互換性維持を要求する場合は現行登録を維持し、公開SDKで排他的な経路を証明できるまで新登録・切替をHOLDする。証拠のない第三の経路を実装者が選ばない。この判断前はPR-Aの登録変更・A2開始不可。A1の内部Snapshot/状態遷移のみは別途明示承認されれば着手可能だが、PR-A完成を宣言しない。PR-BのCapability条件はA-ROUTEとは独立。

### 4.2 RPC・構造化STATUS (F-002)

既存DailyのServer/TUI分離を再利用する。新規内部RPC定義は `justice-s4-advisory`, method `execute`。`S4CommandName = 'justice-s4-on'|'justice-s4-off'|'justice-s4-status'`、`S4RpcRequest = Readonly<{command:S4CommandName;sessionID:string;directory:string}>`、`S4RpcResponse = Readonly<{outcome:'OK'|'REJECTED'|'UNAVAILABLE';text:string}>`。追加キー禁止、sessionID 1..128文字 `/^[A-Za-z0-9_-]+$/u`、directory 1..4096文字・NUL不可。既存Daily定義にはS4名を追加しない。`parseS4RpcRequest(value:unknown):S4RpcRequest|null`、`parseS4RpcResponse(value:unknown):S4RpcResponse|null`、`executeS4Command(request:S4RpcRequest):Promise<S4RpcResponse>` は内部契約。RPC response text最大65536 UTF-16 code units、超過・不正な応答はUNAVAILABLE、黙って切り捨てない。responseもexact keysのみ。RPC登録可能なServerではS4設定が無効でも専用RPCを登録して固定CONFIG_INVALID/UNAVAILABLEを返し、activation・guidanceは行わない（未対応workspaceはREJECTED/WORKSPACE_UNSUPPORTED）。RPC自体の登録不能はTUI側の固定UNAVAILABLEに縮退。公開Session.InfoにworkspaceIDがないという既存制約は維持し、同一directoryを完全workspace隔離の証明としない。

根拠: `src/runtime/s4-advisory.ts` の `status` はON/OFFのみ、`src/core/s4-guidance.ts` の `formatS4MultiGuidance` は全entriesを生成した後にtextのみ8192文字に制限する。既存Resolverと`S4MultiGuidance.entries`を使用し、Guidance文字列を逆解析しない。RPCで用いるmulti activation（単一指定も`default`に正規化）を対象に、`src/runtime/s4-advisory.ts` に以下の内部型とメソッドを追加する（既存status/guidance APIを変更しない）。型名は内部設計でありSDK APIではない。

```ts
type S4StatusReason = 'CONFIG_INVALID'|'CONTEXT_UNAVAILABLE'|'LOCATION_MISMATCH'|'DISPOSED'|'ACTIVATION_FAILED'|'UNSUPPORTED_ENTRY'|'SNAPSHOT_INVALID';
type S4StatusEntry = Readonly<{
  id: string; nativeAgent?: string;
  state: S4RequestGuidance['state']; reason?: S4RequestGuidance['reason'];
  configured?: S4NativeModel; recommended?: S4NativeModel;
  binding: S4BindingStatus|'NOT_APPLICABLE';
}>;
type S4StatusSnapshot = Readonly<{
  state:'ON'; advisoryOnly:true; entries:readonly S4StatusEntry[];
  candidateCount:number; unavailableCount:number; guidanceOmitted:number;
}> | Readonly<{state:'OFF';advisoryOnly:true}> |
    Readonly<{state:'UNAVAILABLE';advisoryOnly:true;reason:S4StatusReason}>;
// createS4Advisory() の戻り値に追加
statusSnapshot(session:string, location:string): S4StatusSnapshot;
// server formatter (s4-rpc.ts)
formatS4Status(snapshot:S4StatusSnapshot, version:string): string;
```

ONは有効なmulti entryから解決された全entries（ID昇順、最大16）を読み取り専用コピーで投影する。`configured` はentry.nativeAgentに対する同じactivation inputのnativeModels snapshotから取得（UNAVAILABLE entryでも安全な値なら表示、欠測の表示は固定NOT_CONFIGURED_OR_UNKNOWN）。`recommended` はcandidateからprovider/model/variantのみ抽出（billingRef等は出さない）。候補のbindingは既存entry.bindingを使用し、候補なしはNOT_APPLICABLE、reasonは既存resolver reason。設定値と推薦値の比較であり実測ではない。各件数は全entriesのstateを数える（合計=entries.length、0候補でも有効ON可）。guidanceOmittedは既存omittedの表示用情報であってSTATUSの件数に影響しない。OFFは有効な対象だがactivationなし（entries・件数なし、0件成功と混同しない）。内部snapshotでentryのlocationが異なる場合はUNAVAILABLE/LOCATION_MISMATCH（別locationの情報を返さない）。内部の旧single entryは状態を壊さずSTATUS UNAVAILABLE/UNSUPPORTED_ENTRY。dispose・不整合・再解決INVALIDはUNAVAILABLE（entries/件数なし）。設定不正・Native検証失敗はServer側でUNAVAILABLE/REJECTEDに変換し、serviceからOFFを捏造しない。OFF/UNAVAILABLEのsnapshotは候補や過去状態を持たない。

`formatS4Status` はバージョン、state、Advisory only、全requestのID/agent/state/reason/configured/recommended/binding、ONの件数とguidanceOmittedを出力。ID・model componentは既存s4IdSchema（最大256文字・許可文字）を検証し、不正値は固定UNKNOWNに縮退、内部矛盾/過大出力はUNAVAILABLEとする。生例外・絶対パス・認証情報・billingRef・promptは含めない。PR-Aの表示にObserved Modelを生成しない（Native execution NOT_VERIFIEDを明示）。Guidance 8192制限を変更しない。STATUSは65536文字の別予算、全16件を省略せず既存`paginateForDialog`/行分割で表示する。ページ番号・同一snapshot表示、1ページあたり既存6..30行予算、長い行も分割。confirmによる次ページ遷移前後に対象確認（§4.3）。複数ページを安全に表示できないHostでは固定UNAVAILABLEを表示し、切れた結果を完全としない。TUIは状態やResolverを持たない。

### 4.3 順序・状態遷移・表示 (F-003)

mutation requestの到着順はコントローラー共通の単調連番で採番し、検証済みmutationのsession単位 `activeGeneration` とは区別して扱う。Request shapeとdirectoryの同期検証を通過したON/OFFだけ到着番号を払い出し、session単位の記録はsession検証成功後に行う（拒否対象のIDがID単位の記録を占有しない）。`session.get` が返したID、projectID、location.directoryとServer location、workspace非対応条件を検証する。検証例外はUNAVAILABLE、不一致/存在しない対象はREJECTED。不正要求はactiveGeneration/既存entryに触れない。検証後の古い番号は`REJECTED/SUPERSEDED`、新番号のみactiveGenerationに昇格する。採番の欠番は状態変更ではない。後着でも不正な要求は先行正当操作を失効させない。

| 操作・状態 | 線形化点・結果 |
|---|---|
| 初回ON / Re-ON成功 | 有効generation昇格時に旧entryをOFF（再ONも同じ）。agent.list/model.listで既存入力を解決。await後に対象Sessionを再検証し、generation/disposeを再確認。`onMulti(...) === true` かつ `statusSnapshot.state === 'ON'` でOK、ONと件数を返す |
| 初回ON / 正当Re-ON失敗 | 現generationの旧entryは既にOFF。onMulti false、例外、再検証失敗、snapshot不整合は現generationに限りOFFを保持/確定しUNAVAILABLE（確定OFFなら理由付き、未確定なら状態UNKNOWN）。失敗で旧ONを復活させない |
| 不正Session/Location | 昇格前にREJECTED。Native読取不能はUNAVAILABLE。既存状態不変 |
| ON中にOFF | OFFのSession検証成功・昇格直後に同期off。OK/OFF。旧ONの後続結果はSUPERSEDED、旧処理はoff/onを呼ばない |
| ON中にRe-ON | 後着の正当ONが昇格して旧ON失効。最新の有効generationのみcommit可能 |
| OFF検証遅延 | 後着ONが先に昇格済みなら古いOFFをREJECTED/SUPERSEDED（変更なし）。遅いOFFでも新しい有効mutationがなければ検証後にOFF |
| Dispose後の非同期完了 | disposeはgeneration/entry無効化と登録解除。後続処理はUNAVAILABLE/DISPOSED、復活禁止 |
| RPC timeout / transport失敗 | UIは結果UNKNOWN、状態を断定しない。RPC中断をServer rollbackと同一視しない。自動再試行なし、利用者がSTATUSで確認。Serverは上記generation規則を維持 |
| STATUS取得中の状態変更 | STATUSは採番/昇格なし。Session検証後、同期statusSnapshot＋format時点のcommitted stateを返す（ON処理中の旧entryはOFF）。snapshot以後にawaitを挟んで旧状態を成功表示しない。snapshot時点の情報であり将来状態は保証しない |

Server処理は同一sessionの`activeGeneration`確認と同期状態更新・snapshot生成を一つの非await区間で実行する。await後は必ずdispose/currentを確認し、再検証が失敗した古い処理も新generationに触れない。OKは実際に線形化したON/OFFまたは検証済みSTATUS（OFFを含む）だけ。非OK textの固定理由コードは `INVALID_REQUEST`, `SESSION_MISMATCH`, `LOCATION_MISMATCH`, `WORKSPACE_UNSUPPORTED`, `SUPERSEDED` (REJECTED)、`CONFIG_INVALID`, `NATIVE_READ_FAILED`, `ACTIVATION_FAILED`, `SNAPSHOT_INVALID`, `UNSUPPORTED_ENTRY`, `DISPOSED`, `CONTEXT_UNAVAILABLE` (UNAVAILABLE)。既知の対象不存在とNative取得失敗は区別し、分類不能例外はCONTEXT_UNAVAILABLE。STATUSのUNAVAILABLE reasonを同じ固定語彙に写す。mutation失敗は確定OFFの場合のみOFFと表記し、確認不能時はUNKNOWN。既存Dailyのsuperseded=OK契約は変更しない。S4 context hookも同じgeneration/Session検証後にだけguidanceを供給し、status要求をLLMへキューしないTUI経路とする。

TUIはS4用のsession単位in-flight exclusion（同一クライアントでは重複操作をbusyとして抑止）、RPC timeout 45000 ms、ローカル表示tokenを使用。mutation OKのみsuccess Toast、非OKは理由Dialog、timeoutは状態UNKNOWN。STATUSはDialog。未選択SessionではRPCもSession作成も行わない。開始時のsessionID/directoryと表示tokenを固定し、応答・Toast/Dialog直前、各page表示前・confirm解決直後にroute/location/dispose/tokenを再確認。不一致は表示/継続停止（別Sessionへの結果を表示しない）。表示中の後着操作でtokenが変われば旧ページを継続しない。別clientによる変更や、公開route APIの照合間で観測できない一時的な離脱・復帰を検知できる保証はない（NOT_VERIFIED）。STATUSはsnapshot表示と明記。公開APIで観測可能なview変更はtoken無効化し、少なくとも表示直前・ページ継続時の現在route/location不一致を必ず抑止する。raw error、prompt、synthetic、新規LLM禁止。既存Daily 5コマンドの挙動と契約を変えない。

## 5. PR-B — common observation (P1/P3)

Server-local collector, injected into separate Daily/S4 services; only subscribe if at least one feature has an active root. Each feature owns independent `(rootSessionId, generation)` and activation boundary, including concurrent opt-ins. S4 OFF cannot stop Daily, nor vice versa. Re-ON resets that feature's epoch; dispose clears observations. No backfill of activity before opt-in. No additions after OFF even if asynchronous reads finish later. Root Git baseline stays in Daily. New collector unavailable -> §5の排他的LEGACY fallback条件を満たす場合のみ既存単一Session観測。その他はUNKNOWN/LIMITED、never a false positive. No fresh model calls.

### Native evidence and delayed correlation (F-004)

静的根拠: v2.3.2 公開 [ToolHooks](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/tool.ts) の BEFORE/AFTER は `sessionID, agent, messageID, id, tool, input` とAFTERの `status/result/error` を持つ。[Session.Info](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/session.ts) は `id,parentID,projectID,location,time.busy/idle,outcome` を持つが最新実行の状態でありInvocationの一意IDではない。[Assistant message](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/session-message.ts) はagent/model、[Model.Ref](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/schema/src/model.ts) はproviderID/id/optional variant。公開 [SessionDomain](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/plugin/src/promise/session.ts) に `get` と各hookがあるが、`session.message.list` はこのServer domainの公開メソッドとして確認できない。TUI cacheのmessage listをServerから呼べるとはみなさない。`Tool.Result.metadata` の任意キーは親taskの子ID/Invocation保証ではない。`parentID`、messageID、busy/idle、モデル名、時刻近接、子Session名の単独/単純組合せだけで再利用Invocationを確定しない。既存R06は親call/子parent関係のPure CoreでありInvocation境界証明は別。実Hostのtask metadata、Invocationの開始/終了・再利用、取得API/ページング、完全な順序、cancel/continuation、exact Agent/request結合は `NOT_VERIFIED`。旧Mock/spikeを新しい実証へ昇格させない。

以下はJustice内部の正規化契約（SDKの名前や存在を主張しない）。B1が各入力を公開Native観測で構築可能と証明した場合に限りadapterへ配線する。全型を `src/runtime/session-observation.ts` に配置、既存分類型 `TestOutcome/OutcomeReason/TestRunner` とR06 `ModelRef/ExecutionEvidence` を参照する。Native port実装は `src/runtime/session-observation-native.ts`。raw payloadは検証・最小化処理の一時変数のみで保持しない。

```ts
type Feature = 'DAILY'|'S4';
type EpochKey = Readonly<{feature:Feature;rootId:string;generation:number}>;
type NativeSession = Readonly<{id:string;parentId?:string;projectId:string;directory:string}>;
type InvocationIdentity = Readonly<{
  parentId:string; parentMessageId:string; callId:string; childId:string;
  startAnchor:string; endAnchor?:string;
}>;
type NativeEdge = Readonly<{invocation:InvocationIdentity; parent:NativeSession; child:NativeSession}>;
type NativeMessage = Readonly<{sessionId:string;messageId:string;agent:string;model:ModelRef;variantKnown:boolean}>;
type NativeRead<T> = Readonly<{state:'OK';value:T}> | Readonly<{state:'UNKNOWN';reason:NativeUnknownReason}>;
type NativeUnknownReason = 'UNSUPPORTED'|'MISSING'|'CONFLICT'|'INCOMPLETE'|'LIMIT'|'STALE';
type EventData =
  | Readonly<{kind:'TEST';runner:TestRunner;outcome:TestOutcome|null;reason?:OutcomeReason}>
  | Readonly<{kind:'PLAN_READ';state:'COMPLETED';path:string}>
  | Readonly<{kind:'PLAN_READ';state:'INCOMPLETE'}>
  | Readonly<{kind:'WRITE';path?:string}>
  | Readonly<{kind:'DELEGATION';childId?:string}>
  | Readonly<{kind:'OTHER'}>;
type ObservationEvent = Readonly<{
  sessionId:string;messageId:string;agent:string;callId:string;
  phase:'BEFORE'|'AFTER';sequence:number;data:EventData;
}>;
type NativeInvocationEvidence = Readonly<{
  edge:NativeEdge;messages:readonly NativeMessage[];
  result:'SUCCESS'|'FAILED'|'UNKNOWN';complete:boolean;
}>;
type AttributedEvent = Readonly<{event:ObservationEvent;invocation:InvocationIdentity|null}>;
type ObservationSnapshot = Readonly<{
  key:EpochKey;events:readonly AttributedEvent[];
  invocations:readonly NativeInvocationEvidence[];
  pending:number;foreignActivity:boolean;otherOnSessions:boolean;
  conflict:boolean;incomplete:boolean;
}>;
interface NativeObservationPort {
  subscribeTools(emit:(event:ObservationEvent)=>void,
    onIncomplete:(keys:readonly EpochKey[],reason:NativeUnknownReason)=>void,
    interest:()=>Readonly<{daily:boolean;s4:boolean;keys:readonly EpochKey[]}>
  ):Promise<{dispose():Promise<void>}>;
  readSession(sessionId:string, signal:AbortSignal):Promise<NativeRead<NativeSession>>;
  proveInvocation(parent:Readonly<{sessionId:string;messageId:string;callId:string}>,
    signal:AbortSignal):Promise<NativeRead<NativeEdge>>;
  belongsToInvocation(edge:NativeEdge, event:ObservationEvent, signal:AbortSignal):Promise<NativeRead<boolean>>;
  readInvocationMessages(edge:NativeEdge, limits:Readonly<{pages:8;messages:256}>,
    signal:AbortSignal):Promise<NativeRead<NativeInvocationEvidence>>;
}
interface SessionObservation {
  start(key:EpochKey, root:NativeSession):void;
  stop(key:EpochKey):void;
  observe(event:ObservationEvent):void;
  markIncomplete(keys:readonly EpochKey[],reason:NativeUnknownReason):void;
  confirmEdge(key:EpochKey, edge:NativeEdge):void;
  snapshot(key:EpochKey):ObservationSnapshot|null;
  dispose():void;
}
// runtime factory; all entry points internal, not public tools
createSessionObservation(port:NativeObservationPort):SessionObservation;
```

portは親BEFORE/AFTERから必要最小の構造化観測事実（child ID候補等）だけを内部の上限付き領域に保持し、active key失効時に破棄する。`startAnchor/endAnchor` は実在SDK field名ではなく、B1で証明したNative開始/終了境界からadapterが構成する不透明識別子。親の `sessionId/messageId/callId` とchildId、startAnchorを組にしたInvocation識別（endAnchorは終了証拠、識別子の同一性には使わない）。`proveInvocation` は観測した親delegation BEFORE/AFTER、明示されたchildId、子のNative parentID、Project/Directory及び正確なInvocation境界の証拠が揃った場合のみOK。`belongsToInvocation` はイベント自身のNative message/call identityがそのInvocationに属することを判定する。Nativeに境界を結合する根拠がなければUNKNOWNであり、collector sequenceや時刻だけでtrueにしない。cancel/continuation/再利用で境界不明、部分履歴、相反する証拠はUNKNOWN。古いchild履歴や別Invocationの同じchildIdは排除し、モデル読取は証明済みInvocation内のmessageのみ。`readInvocationMessages` は同じedgeを返し、complete=falseや取得上限/欠測ではモデル完全性を主張しない。`variantKnown` は実測により値または「Variant指定なし」が確定した場合のみtrue、field欠落と不明を混同しない。

`start` は確認済みrootの現在generationと観測開始sequenceを固定。`observe` は内部adapterで採番し、capture時にactiveな各featureのEpochKeyへの候補集合を固定する。Root eventはそのEpochに直接帰属するが、完了結果・TEST/WRITE/PLAN_READの帰属には同じEpoch内のBEFOREとAFTERが必要。ON前に始まったcallのAFTERのみはincompleteとし、結果を現在Epochの成功に数えない。子孫はcapture時に親委譲が開始済みで、全edgeの同じroot/epoch/Invocation所属を証明できた場合のみ帰属。親のBEFOREがopt-in前のInvocationは新Epochに帰属しない。Parent AFTERでchildIdが遅れて判明する場合は、関連し得るactive epochに最小化eventをpendingとして上限付きで保持。pending中は帰属未確定としてReportをUNKNOWN/LIMITEDにする。`confirmEdge(key,edge)` は内部の証拠取得結果専用、capture時に登録された同じkey・有効generationを再検証し、`belongsToInvocation` がtrueのeventだけ確定する。Parent AFTER到達を因果順としない。未終了Invocationでも個々の所属が直接証明される場合は当該eventのみ表示可能だが、終端・完全性が未証明の間はincomplete/UNKNOWN。完了モデル比較には証明済み終端とcomplete=trueが必要。古いhistoryを後から取って補完しない。OFF/re-ON/dispose後の非同期結果は破棄する。子孫すべてのedgeを再帰的に検証し、cycle、多重所有、location不一致は拒否。順序はcapture順であって因果証明ではない。

正規化はtool hookの `sessionID,messageID,id,agent` を構造検証し、phaseごとの重複を `(sessionId,callId,phase)` で排除（同じkeyで矛盾するmessageId/payloadはCONFLICT）。BEFORE/AFTERを同一callに対応させ、TESTの最終結果は一回だけ集計する。TESTのrunner/結果は既存Daily分類器を用いる。コマンド・出力は保持せず、PLAN_READは既存安全なPlan pathの正規化を再利用し、成功readはroot相対path、記録不能・欠測はINCOMPLETE（既存planObservationIncompleteを保全）、WRITEは安全な相対pathがNativeから得られた場合のみ補助情報（既存Git比較を置換しない）。subscribeToolsはinterest()のkeysをhook受信時に同期取得し、双方OFFなら正規化前にreturn。emit/observeは同じ同期区間でcapture keyを確定し、await後に現在keyへ再帰属させない。markIncompleteはcapture時のkeysのうち現在も有効なものだけを更新。全体にDaily interestがなければTEST/PLAN_READ/WRITEのdataを生成しない。DailyとS4が別root/期間で同時ONの場合も、S4専用epochへはDaily dataを保管しない（feature別投影後に保持）、Daily-onlyではS4 model/message取得を行わない。両方OFFならemit/Native read/蓄積なし（登録済みhookの早期return可）。最大深度16、descendants128、pending512/epoch、message8ページ/256件/Invocation、既存Daily event cap512・plan cap8。1 plugin location当たりNative read同時実行最大8、待ち行列最大512、各read timeout15000 ms（既存Git timeoutと同程度、提案既定値）。超過・timeout・未知はincompleteとして残し、黙ってevictしない。pollingなし。

B1 Capability gate（PR-Aを妨げない）: 固定公開SDKの実宣言と、別途Owner承認された隔離Mock証拠により、(C1) hook/Session/location/一意親子edge、(C2) invocation開始終了/遅延/再利用/取消とevent所属、(C3) Native message取得・範囲・ページング・agent/model/variant、(C4) exact Agent/requestへの結合可能性を個別に記録。C1/C2がPASS_BOUNDEDでなければB2開始不可、B3もHOLD。B2完了かつC1/C2と既存TEST/Plan正規化が成立した場合のみB3開始。B4はB2/B3完了とC1〜C4 PASS_BOUNDEDが開始条件（variant不明は下記の明示UNKNOWNを許容、欠落を一致としない）。C3/C4だけ不成立ならB4のみHOLD、承認済みB2/B3は継続可。部分継続時はOwnerへ範囲を示し、P1/P3全体完成と宣言しない。B1の確認自体が未承認なら実行しない。新規実証なしの現時点はすべてNOT_VERIFIED。

### Daily projection and migration (F-005)

既存 `registerAdvisoryService` は `execute.before/after` を登録して `sessions.observe` を呼ぶ。`daily-advisory-session.ts` は非ON sessionをsticky foreignActivityにする。二重経路を残さないため、B2ではcollector内部実装・単体検証のみ、実際のNative hookの切替はB3で一括する（未接続のまま独立PRにしない）。B3からServer entryがLocationごとに一つのread-only collectorを所有し、`NativeObservationPort.subscribeTools` が唯一のDaily/S4用BEFORE/AFTER登録・解除の所有者となる。既存Strict/他機能のhookには触れない。Daily RPC登録は保持し、Daily用hookの登録だけを明示モードで排他化する。

```ts
// daily-advisory-commands.ts: 既存depsへ追加、デフォルトは既存互換
// modes: LEGACY (既存hookのみ) / COLLECTOR (collectorのみ)
type DailyObservationMode = 'LEGACY'|'COLLECTOR';
// daily-advisory-session.ts: 既存AdvisorySessions に内部追加
observationKey(sessionId:string): EpochKey|null;
projectDailySnapshot(root:EpochSnapshot, observed:ObservationSnapshot|null):EpochSnapshot;
```

Server entryはLEGACYまたはCOLLECTORをsetup時に一つ選び、`registerAdvisoryService` にはmodeを明示する。COLLECTOR時は既存Daily tool hookを登録しない。Dailyの`turnOn`がGit baselineと新epochを確定した時にcollector.start、`turnOff`/再ON/disposeで同じkeyをstop。`observationKey` はCOLLECTOR modeの現Daily epochのkeyのみ返す（LEGACY/非ONはnull）。`projectDailySnapshot` は同一rootId/generation/feature DAILYのみを受理し、rootのGit baseline、Plan管理、既存`buildAdvisoryReport`への入力を維持。COLLECTOR時にraw `sessions.observe`を呼ばず、既存分類器を共有してsource identity付の正規化済みeventをprojectionで1回消費。COLLECTORのeventsはroot分も含む唯一の入力であり、旧root.eventsとの重複連結をしない。Root PLAN_READのみ従来のplanReads候補へ（INCOMPLETE・上限はplanObservationIncomplete）、子のplanはroot選択を置換しない。EpochSnapshotにoptional source identityおよび`observationPending?:number`, `observationConflict?:boolean`, `observationIncomplete?:boolean`を追加し、report v3は維持。pending>0、conflict、incompleteの各条件ではattribution/scope UNKNOWN、固定理由 `OBSERVATION_PENDING`, `OBSERVATION_CONFLICT`, `OBSERVATION_INCOMPLETE` を既存reasonsへ追加。Git touchedはactor個別の厳密な著作証拠ではない。

| 分類 | 意味・Report処理 |
|---|---|
| PENDING | capture済み、edge/Invocation未確定。仮のforeignActivity stickyに変換しない。pending>0は帰属UNKNOWN/LIMITED |
| CONFIRMED_DESCENDANT | 全edge・同一Epoch/Invocationが証明済み。capture済みeventを集約、pendingの該当分だけ消す |
| FOREIGN | 同一観測領域の無関係活動、または関係なし確定。sticky foreignActivityを保持 |
| CONFLICT | 多重親、矛盾、独立rootの同領域overlap等。conflict/otherOnSessionsをsticky保持し帰属UNKNOWN |
| INCOMPLETE | 欠測/未解決終端/overflow/timeout/境界不明。incompleteをsticky保持し帰属UNKNOWN、証拠なしを成功にしない |

遅延証明で解消可能なのは該当PENDINGのみ。FOREIGN/CONFLICT/INCOMPLETE、HEAD変更、baseline invalidation、buffer truncation、独立ON overlap、Plan不完全性等を消去しない。判定の互換は既存GAP-01/02/03/04/05と保証境界を保持する。S4-onlyはDaily固有情報を保持しない。COLLECTOR snapshot欠落・不一致/nullはobservationIncomplete=trueとしてUNKNOWN/LIMITED（root baseline/既存sticky flagsは維持）、空集合を成功としない。

Fallback: 起動時collectorが利用不能で、登録された全handleの解除完了が証明できる場合のみLEGACYを選択（単一Sessionの従来観測、子孫帰属はUNKNOWN）。部分登録の解除不明ならcaptureを無効にしCOLLECTOR modeのままsnapshot=nullで扱い、Daily観測も新規hook登録せずUNAVAILABLE/LIMITEDとする。稼働後障害は当該epochをincomplete、同epoch中にLEGACYへ切替・再hookしない。再setupでのみ排他選択。Server entryが`subscribeTools`から得たdisposableを唯一所有し、disposeはまずcapture無効化、collector.dispose()でactive key停止・pending破棄、次に所有handleをawaitして解除（1回、逆順）、非同期完了は捨てる。B4は同じcollectorにS4の独立subscriptionを接続するだけでhookを増やさない。

### S4 projection

Use R06 `correlateExecution` for requested/configured/recommended/selected/observed distinctions. `src/runtime/s4-advisory.ts` 内部契約: `type S4InvocationView = Readonly<{requestId?:string;correlation:'DIRECT'|'UNCORRELATED';observed?:ModelRef;comparison:'MATCHING'|'DIFFERENT'|'UNKNOWN';recommendedComparison:'MATCHING'|'DIFFERENT'|'UNKNOWN';providerCorrelation:'UNKNOWN'}>`; `projectS4Invocation(snapshot:S4StatusSnapshot,evidence:NativeInvocationEvidence):S4InvocationView`。comparisonはconfiguredとの比較、recommendedComparisonはrecommendedとの比較。各operandの欠測は個別UNKNOWN。 B1で証明済みのNative child messageのagentと、親delegationの正確なagent bindingを検証し、activation時のSTATUS entriesで同一agentに対応するNamed Requestが一意に確定できる場合だけ関連付ける。複数Requestが同一agent、agent欠落、対応関係矛盾はUNKNOWN（モデル名・promptで補わない）。Invocation単位でのみR06に渡す。R06のDIRECTは親子関係相関であり実行model一致ではない。観測messageがすべて同じprovider/modelで完全性が成立し、variantKnown=trueの一致が確認できればMATCHING、provider/modelまたは確定variantが異なればDIFFERENT。provider/model一致でもvariantKnown=falseならvariantを含む比較はUNKNOWN、設定も観測も「指定なし」が確定している場合のみ一致可。複数観測modelの矛盾、未完の履歴、証拠なしはUNKNOWN。Provider Request直接相関はUNKNOWN。STATUSはread-only、PR-Aの65536文字上限を維持し、B拡張で全Named Requestの表示を失わないようInvocation詳細をbounded summary（上限到達を明示）にする。Daily-onlyでS4をONにしない。S4-onlyでDaily固有の情報を保持しない。

## 6. Acceptance and stop conditions

| AC | Evidence required | PR |
|---|---|---|
| AC-01 | Root opt-in observes verified child and grandchild; unrelated/ambiguous excluded | B |
| AC-02 | Valid root/descendant writes and Git delta yield bounded attribution; foreign/overlap/HEAD change retains UNKNOWN | B |
| AC-03 | Root/child/grandchild RED/GREEN counted once; delayed proof and identical cross-session call IDs exercised | B |
| AC-04 | Missing, conflicting, cross-location, cycle, limit, reuse, stale generation and canceled/incomplete invocation handled safely | B |
| AC-05 | Actual S4 ON/OFF Toast; invalid config/location, failure/race visible | A |
| AC-06 | S4 STATUS dialog, paging, no LLM/synthetic mutation | A |
| AC-07 | Observed Native model for exact correlated invocation; mismatch and ambiguity visible; Provider UNKNOWN | B |
| AC-08 | Four ON/OFF combinations, staggered opt-in, independent re-ON, dispose, no prior/after activity | A/B |
| AC-09 | Default OFF, permissions/Strict/V1/justice_review, existing commands/resolver preserved (PR-A: retirement of the 3 non-TUI S4 commands is an Owner-approved exception under A-ROUTE) | A/B |
| AC-10 | Fixed 2.3.2 bounded isolated integration, including delayed child evidence, and SDD representative acceptance; distinguish Mock/real/NOT_VERIFIED | B (A native UX smoke) |

AGENTS.mdに従い、各実装Taskの完了宣言・commit前に.devcontainer内でBunの `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build` をfresh実行して全成功（lint 0 errors）を要求する。失敗/環境制約は未完了・Owner判断。各PRのCIも確認する。 evidence tied to tested HEAD, environment limitations explicit. No unapproved external model usage; credential exposure must be remediated/approved before affected Gateway use. Real LLM Pilot separate Owner authorization, no mandatory repeat of clamp. If required public signal is missing or ambiguity is unsafe, stop affected operation, document actual evidence and request decision (bounded advance/backlog/stop). No automatic repeated reviews or subsequent Task/PR/Merge/Release. One review and necessary bounded correction at each PR checkpoint if authorized. Completion is practical scoped functionality, not all legacy ACs or all findings cleared. Both PRs remain under explicit Owner execution approval; docs do not authorize execution. A-ROUTEはPR-A固有の判断事項（OPTION_A_TUI_EXCLUSIVE ADOPTED）、B1はPR-B固有の条件。PR-BはAのMerge後に別承認を受ける。
