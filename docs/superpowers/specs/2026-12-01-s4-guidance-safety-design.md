# S4 Guidance の安全性と上限説明

## 目的と制約

直接呼び出された複数 Request の案内に不正な識別子が混入するのを防ぎ、README の上限説明を実装と一致させる。正常な入力の表示を維持し、Agent Profile の解決仕様は変更しない。

## 方式

不正な識別子を含む Request 全体を拒否する方式と、不正な表示値のみを省略する方式を比較し、個々の Request を `UNAVAILABLE` として扱う既存動作を維持できる後者を採用する。`agent`、`category`、導出した `nativeAgent` を表示用データに入れる前に既存の識別子検証を適用する。README では件数超過による登録失敗と文字数超過による表示省略を区別する。

ただし `request.id` は全 Request の処理に先立って検証し、不正な ID が1件でもあれば入力全体を `INVALID` として、有効な他の Request の Guidance も返さない。不正な `agent` や `category` は表示から省略し、該当 Request のみ `UNAVAILABLE` とする。導出した `nativeAgent` も不正な表示値は省略するが、共有 registry 内の `nativeAgent` が不正な場合は共有設定の検証に失敗し、入力全体が `INVALID` となる。
