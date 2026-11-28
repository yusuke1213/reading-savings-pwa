# 読書貯金 PWA — 実装計画

MulmoClaude の collection `reading-savings` を、**MulmoClaude なしで iPhone から使える単体 Web アプリ（PWA）** として作り直す。

- ビルド不要（素の HTML / CSS / JavaScript、ES Modules）
- サーバーなし。データは各端末のブラウザ（IndexedDB）に保存
- 公開先: GitHub Pages（`https://<user>.github.io/reading-savings-pwa/`）

---

## 1. スコープ

### やること（v1）
| 機能 | 内容 |
|---|---|
| ISBN 登録 | 手入力 or カメラでバーコード読取 → openBD から書誌・定価（税抜）・表紙 URL を自動取得 → 確認 → 保存 |
| 手入力フォールバック | openBD にない本は書名・定価などを手入力 |
| 通帳 | 読了本の入金履歴と残高。¥（定価）/ 📄（ページ数）の単位切替 |
| 本棚 | 読了 / 読書中 / 積読 の棚に表紙を並べる |
| 詳細・編集 | ステータス・評価・感想・ページ数・読了日の編集、削除 |
| バックアップ | JSON の書き出し / 読み込み（上書き or マージ） |
| PWA | ホーム画面に追加、オフラインで起動 |
| 移行 | MulmoClaude の `data/reading-savings/items/*.json` → `backup-initial.json` |

### やらないこと（v1）
- AI 機能（おすすめ提案「今週のおすすめ」ラック、ダッシュボード）
- 端末間の同期、ログイン
- App Store 配布

### 貯金のルール（現行と同じ）
- 貯金額 = `status === "読了"` の本の `listPrice`（**税抜・本体価格**）の合計
- 図書館で借りた本も定価で計上する（`library` フラグは記録用で、計算には影響しない）
- 入金日 = `readOn`（読了日）

---

## 2. ファイル構成

```
reading-savings-pwa/
├── index.html              # アプリの骨組み。画面4つ＋タブバー、PWA用の meta
├── style.css               # 全画面のスタイル（通帳＝紺と紙、本棚＝木目）
├── app.js                  # 起動処理、タブ／画面の切替（ルーター）、イベント配線
├── js/
│   ├── db.js               # IndexedDB の薄いラッパ（getAll / get / put / delete / clear）
│   ├── model.js            # Book の正規化・検証・貯金計算（DOM に依存しない純粋関数）
│   ├── lookup.js           # ISBN 正規化・チェックディジット、openBD / Google Books 取得
│   ├── scanner.js          # カメラ起動・バーコード読取（ZXing を CDN から遅延読込）
│   ├── backup.js           # JSON 書き出し / 読み込み・マージ
│   └── views/
│       ├── passbook.js     # 通帳画面
│       ├── bookshelf.js    # 本棚画面
│       ├── register.js     # 登録画面
│       ├── detail.js       # 詳細・編集シート
│       └── settings.js     # 設定画面
├── manifest.webmanifest    # PWA manifest
├── sw.js                   # Service Worker（アプリ本体のキャッシュ）
├── icons/
│   ├── apple-touch-icon.png   # 180×180（iOS ホーム画面）
│   ├── icon-192.png
│   ├── icon-512.png
│   └── icon-maskable-512.png
├── tools/
│   └── convert-mulmo.mjs   # 移行用 Node スクリプト（items/*.json → backup-initial.json）
├── .nojekyll               # GitHub Pages で Jekyll 処理を無効化
├── .gitignore              # backup*.json（個人データ）を除外
├── README.md
└── PLAN.md                 # この文書
```

- 要件の「index.html + app.js + style.css 程度」を基本にしつつ、テストと保守がしやすいように `js/` 配下を役割ごとに分ける（いずれも `<script type="module">` で読むだけなので、ビルドは不要）
- GitHub Pages ではサブパス配信になるため、**パスはすべて相対パス**（`./`）にする

---

## 3. データ形式

### 3.1 Book レコード（IndexedDB store `books`、keyPath `id`）

```jsonc
{
  "id": "9784062758574",          // ISBN-13。ISBN がない本は "manual-<uuid>"
  "isbn": "9784062758574",        // ISBN-13（ハイフンなし）。ない本は ""
  "title": "十角館の殺人〈新装改訂版〉",   // 必須
  "author": "綾辻行人",
  "publisher": "講談社",
  "coverUrl": "https://cover.openbd.jp/9784062758574.jpg", // 表紙URL（画像はダウンロードしない）
  "listPrice": 695,               // 定価（税抜, 円, 整数）。必須（不明なら null。その場合は貯金に計上されず注記を出す）
  "pages": 512,                   // ページ数（任意）
  "genre": "小説",                // 小説 / ビジネス / 実用・趣味 / 教養・学術 / エッセイ / マンガ / その他
  "status": "読了",               // "積読" | "読書中" | "読了"
  "readOn": "2026-11-16",         // 読了日 YYYY-MM-DD（読了のときのみ）
  "rating": 5,                    // 1〜5（読了のときのみ。未評価は null）
  "review": "…",                  // 感想（任意）
  "library": false,               // 図書館本フラグ（記録用。貯金計算には影響しない）
  "source": "openbd",             // "openbd" | "googlebooks" | "manual" | "mulmoclaude"
  "createdAt": "2026-11-28T10:00:00+09:00",
  "updatedAt": "2026-11-28T10:00:00+09:00"
}
```

**MulmoClaude 版との対応**

| MulmoClaude | PWA | 備考 |
|---|---|---|
| `id`, `isbn`, `title`, `author`, `publisher`, `listPrice`, `pages`, `genre`, `status`, `readOn`, `rating`, `review` | 同じ名前 | そのまま |
| `cover`（ワークスペース内の jpg パス） | `coverUrl` | 移行時に URL に変換（§6） |
| `done`（toggle） | なし | `status` から求める |
| `recKind` / `recReason` / `recSource` / `recSourceUrl` / `recOn` | なし | AI おすすめ機能は v1 対象外 |
| `status: "おすすめ"` | なし | 移行時は「積読」にする |

**ステータス変更時の自動処理**（`model.js`）
- → 読了: `readOn` が空なら今日（Asia/Tokyo ではなく**端末のローカル日付**）を入れる
- 読了 → 他: `readOn` と `rating` は空にする（感想 `review` は全ステータスで保持）

### 3.2 設定（IndexedDB store `meta`、key-value）

| key | 値 | 用途 |
|---|---|---|
| `unit` | `"yen"` \| `"pages"` | 通帳の単位 |
| `lastBackupAt` | ISO 日時 | 30日以上バックアップしていなければ注意を出す |
| `schemaVersion` | `1` | 将来のデータ移行用 |

DB 名 `reading-savings`、version 1。起動時に `navigator.storage.persist()` を呼び、ブラウザに自動削除されにくい「永続ストレージ」として扱うよう要求する。

### 3.3 バックアップ JSON

```jsonc
{
  "app": "reading-savings-pwa",
  "format": 1,
  "exportedAt": "2026-11-28T10:00:00+09:00",
  "books": [ /* Book レコードの配列 */ ]
}
```

- ファイル名: `reading-savings-backup-YYYYMMDD.json`
- 読み込みモード
  - **上書き**: 既存データを全削除してから取り込む（確認ダイアログを出す）
  - **マージ**: `id` が同じなら `updatedAt` が新しい方を残し、ない `id` は追加する
- 取り込み前に `model.js` で検証する。不正な行はスキップして「n件取り込み / m件スキップ」と表示
- MulmoClaude の `items/*.json` を直接読めるようにはしない（変換は §6 のスクリプトで行う）

---

## 4. 外部 API・ライブラリ

### 4.1 書誌の取得（`lookup.js`）
1. **ISBN の正規化**: ハイフンと空白を除去 → ISBN-10 なら ISBN-13 に変換 → チェックディジットを検証。978 / 979 で始まらないものは弾く
2. **openBD**: `GET https://api.openbd.jp/v1/get?isbn=<isbn13>`（CORS 対応、API キー不要）
   - 書名・著者・出版社・表紙: `summary.title / author / publisher / cover`
   - 定価（税抜）: `onix.ProductSupply.SupplyDetail.Price[0].PriceAmount` をそのまま使う（×1.1 しない。現行 SKILL.md と同じルール）
   - ページ数: `onix.DescriptiveDetail.Extent` のうち `ExtentType === "11"` の `ExtentValue`（あれば）
   - 著者名の「／著」などの役割表記や区切りを整える
3. **Google Books（予備）**: openBD が `null` を返したときだけ `https://www.googleapis.com/books/v1/volumes?q=isbn:<isbn>` を引く。書名・著者・ページ数・表紙のみ取得し、**定価は手入力にする**
4. どちらでも見つからない場合は、ISBN を入れた状態で手入力フォームを出す
- `fetch` は `AbortController` で 10 秒のタイムアウトを付け、通信エラーと `!response.ok` の両方を処理してメッセージを出す

### 4.2 表紙画像
- 優先順: openBD `summary.cover` → 版元ドットコム `https://img.hanmoto.com/bd/img/<isbn>.jpg`（www.hanmoto.com は転送されるので直接指定） → Google Books の thumbnail（`https://` に置換）
- 保存するのは URL だけ。`<img>` の `onerror` で次の候補に切り替え、すべて失敗したら背表紙風のプレースホルダ（タイトルを縦書き、ID から決めた色）を表示（現行の本棚ビューと同じ挙動）
- 画像の利用条件は README に出典として明記する

### 4.3 バーコード読取（`scanner.js`）
- iOS Safari は `BarcodeDetector` API に対応していないため、**ZXing（`@zxing/browser`、バージョン固定）を jsDelivr から動的 import** する。「カメラで読む」を押したときに初めて読み込む
- `getUserMedia({ video: { facingMode: "environment" } })` で背面カメラを使い、EAN-13 だけを検出対象にする
- 書籍には上段（ISBN `978…`）と下段（`192…` の分類・価格コード）の2つのバーコードがあるので、**978 / 979 で始まる値だけ採用**する
- 読めたらバイブ（対応端末のみ）してカメラを停止し、そのまま 4.1 の取得処理へ進む
- カメラ非対応・権限拒否・http 環境では、理由を表示して手入力に戻す
- カメラが使えるのは https 配信時だけ → 実機確認は GitHub Pages 公開後に行う

---

## 5. 画面一覧

画面下に**タブバー**（📒 通帳 / 📚 本棚 / ＋ 登録 / ⚙️ 設定）を置く。iPhone のセーフエリア（`env(safe-area-inset-*)`）に対応し、縦画面専用にする。

### 5.1 通帳（`passbook.js`）— 現行 `views/passbook.html` をスマホ向けにする
- **表紙帯**（紺のグラデーション、明朝体）: 「読書貯金通帳」、現在残高（大きく）、単位切替 `¥ 金額` / `📄 ページ`
- **サマリー**: 入金回数 / 今年の入金 / 入金予定（積読・読書中の定価合計）
- **入金明細**: 読了日の古い順に並べ、最新の行が見えるようスクロール
  - 列: No. / 年月日 / 摘要（書名）/ 評価★ / お預り金額 / 差引残高（ページ単位では お預りページ / 累計ページ）
  - スマホ幅では「年月日＋書名」を2段にまとめ、横にはみ出さないようにする
  - 行をタップすると詳細シートを開く
- **注記**: 定価やページ数が未登録の本は「※ n 冊は残高に含まれていません」と表示
- **入金予定**: 積読・読書中の一覧（タップで詳細）
- **「📖 読書入金」ボタン**: 登録画面へ移る
- データがないとき: 「まだ入金がありません。『読書入金』から最初の一冊を記帳しましょう。」

### 5.2 本棚（`bookshelf.js`）— 現行 `views/bookshelf.html` をスマホ向けにする
- 木目の棚を3段（読了 / 読書中 / 積読）。各段は**横スクロール**で表紙を並べる
- 読了の本: ★評価バッジ、読書中の本: しおりリボン
- 表紙がない本は背表紙プレースホルダ
- 表紙をタップすると詳細シートを開く（ホバーで出すツールチップはやめる）
- 棚の見出しに冊数、空の棚には「この棚は空っぽです」と表示

### 5.3 登録（`register.js`）
1. ISBN 入力欄（`inputmode="numeric"`）＋ **📷 カメラで読む**
2. 取得中はスピナー → **確認カード**（表紙・書名・著者・出版社・定価・ページ数。すべて編集可）
3. ステータス選択（積読 / 読書中 / 読了）。読了を選ぶと読了日・評価・感想の欄が出る。図書館本チェック
4. 「登録する」で保存 → 通帳か本棚に戻ってトーストで通知
- 同じ ISBN が登録済みなら「登録済みです」と表示し、既存の詳細を開く
- 「ISBN なしで手入力」へのリンクも置く

### 5.4 詳細・編集シート（`detail.js`）
- 下から出るシート（モーダル）。表紙・書誌・定価・ページ数・ジャンル・ステータス・読了日・評価（★タップ）・感想・図書館本フラグ
- 保存 / 削除（確認あり）/ 閉じる
- 「読了にする」ボタン（読書中・積読の本だけ表示。押すと読了日に今日が入る）

### 5.5 設定（`settings.js`）
- **バックアップ**
  - 書き出し: Blob をダウンロード。iOS で使える場合は Web Share API でファイルを共有（AirDrop・ファイル App に送れる）
  - 読み込み: `<input type="file" accept="application/json,.json">` で選び、上書き / マージを選択
  - 最終バックアップ日時。30日以上前なら警告
- **データ**: 登録冊数、ストレージが永続化されているか、全データ削除（2段階確認）
- **このアプリについて**: バージョン、使い方、「データはこの端末にのみ保存されます」、出典（openBD・版元ドットコム・Google Books）

### 5.6 共通
- **トースト**（保存しました 等）、**確認ダイアログ**
- **更新通知バナー**: 新しい Service Worker を検知したら「新しいバージョンがあります［更新］」と出す
- **ホーム画面追加の案内**: Safari のブラウザ内で開いているとき（`navigator.standalone !== true`）、初回に「共有 → ホーム画面に追加」の案内を出す（閉じたら再表示しない）

### 5.7 デザイン
- 通帳: `--navy #1e3a6b`、`--paper #fbfaf4`、`--accent #c0392b`、明朝体（Hiragino Mincho ProN）、金額は等幅フォント
- 本棚: `--wood #8a5a33`、`--wall #f3ede2` の木目調
- タップできる要素は 44pt 以上。ダークモードは v1 では対応しない（常にライト）

---

## 6. 既存データの移行（`tools/convert-mulmo.mjs`）

```
node tools/convert-mulmo.mjs <items のフォルダ> > backup-initial.json
```

- `data/reading-savings/items/*.json` を読み、§3.3 の形式で出力する
- `cover`（ローカル jpg）は使わず、`coverUrl` に表紙 URL の第1候補（openBD → 版元ドットコム）を入れる。表示時に `onerror` で次の候補へ移るので、URL の存在確認はしない
- `rec*` フィールドと `done` は捨てる。`source: "mulmoclaude"`、`createdAt / updatedAt` は変換時刻にする
- `status: "おすすめ"` のレコードは「積読」として含める（`--exclude-recommended` で除外）
- 現時点の件数: 全13件（読了 7件 / おすすめ 6件）→ **13件**（読了 7 / 積読 6）を移行
- 表紙 URL は変換時に実際に調べる（openBD → 版元ドットコム → Google Books）。`--offline` で省略
- 出力した `backup-initial.json` は `.gitignore` 対象（リポジトリに含めない）。AirDrop で iPhone に送り、設定画面から読み込む

---

## 7. PWA・Service Worker

### manifest.webmanifest
- `name: "読書貯金"`, `short_name: "読書貯金"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `orientation: "portrait"`
- `theme_color: "#1e3a6b"`, `background_color: "#fbfaf4"`, アイコン 192 / 512 / maskable 512

### index.html の iOS 向け設定
- `<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`
- `<meta name="apple-mobile-web-app-capable" content="yes">`（＋ `mobile-web-app-capable`）
- `<meta name="apple-mobile-web-app-status-bar-style" content="default">`、`<meta name="apple-mobile-web-app-title" content="読書貯金">`
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`

### sw.js
- `const VERSION = "v1.0.0"` → キャッシュ名 `rs-shell-<VERSION>`。**更新のたびに VERSION を上げる**
- install: アプリ本体（HTML / CSS / JS / manifest / icons）を事前にキャッシュ
- activate: 古いバージョンのキャッシュを削除
- fetch の振り分け
  - アプリ本体: キャッシュ優先（オフラインでも起動できる）
  - openBD / Google Books API: ネットワークのみ（キャッシュしない）
  - 表紙画像: 取得しつつキャッシュも使う（stale-while-revalidate）。キャッシュ名 `rs-covers`、上限 300 枚程度
  - ZXing の CDN: 一度読み込んだらキャッシュ
- 新しい SW は waiting 状態で待たせ、ページ側の「更新」ボタンで `skipWaiting` → reload

### アイコン
- 通帳と本をモチーフにした 1024px の原画を1枚作り、各サイズに書き出す（iOS の apple-touch-icon は透過なし）

---

## 8. 実装の順番

| # | 内容 | 完了の条件 |
|---|---|---|
| 1 | 土台: `index.html` / `style.css` / `app.js`、タブバーと空の4画面、`db.js`、`model.js` | PC のブラウザで画面を切り替えられる |
| 2 | 登録: `lookup.js`（ISBN 正規化・openBD・Google Books）、`register.js`、手入力 | ISBN を入れると自動入力され、IndexedDB に保存される |
| 3 | 通帳: `passbook.js`（残高計算・単位切替・注記・入金予定） | 読了本の残高が現行の通帳ビューと一致する |
| 4 | 本棚・詳細: `bookshelf.js`、`detail.js`（編集・削除・読了にする） | 3段の棚に表紙が並び、タップで編集できる |
| 5 | バーコード: `scanner.js` | PC の Web カメラ（localhost）で 978 のコードを読める |
| 6 | バックアップ・移行: `backup.js`、`settings.js`、`tools/convert-mulmo.mjs` | 書き出し→全削除→読み込みで元に戻る。移行ファイルで 7 冊が入る |
| 7 | PWA: manifest、`sw.js`、アイコン、ホーム画面追加の案内、更新バナー | Lighthouse の installable 判定が通り、機内モードでも起動する |
| 8 | 公開: GitHub リポジトリ作成、push、GitHub Pages 有効化 | https の URL で開ける |
| 9 | iPhone で実機確認 → 修正 | §9 のチェックリストをすべて満たす |
| 10 | 仕上げ: README、使い方、出典表記 | 他の人に URL を渡せる状態 |

- 手順 1〜6 は `npx serve` などのローカル静的サーバー（`http://localhost`）で確認する（localhost なら http でもカメラを使える）
- `model.js` と `lookup.js` の純粋関数（ISBN 変換、価格抽出、残高計算、マージ）は、`node --test` で簡単な単体テストを書く

---

## 9. iPhone 実機チェックリスト

- [ ] Safari で開く → 共有 → ホーム画面に追加 → アイコンと名前が正しい
- [ ] ホーム画面から起動するとアドレスバーなしで表示され、ノッチやホームバーに隠れない
- [ ] 背面カメラで ISBN を読める（下段の 192 コードは無視される）
- [ ] openBD にある本 / ない本 / 存在しない ISBN のそれぞれで適切に動く
- [ ] 通帳の残高・入金回数・今年の入金が正しく、¥ / ページの切替が効く
- [ ] 本棚で表紙が出て、ない本は背表紙で表示される
- [ ] 機内モードでも起動し、登録済みデータを見られる（新規 ISBN 取得はエラーメッセージ）
- [ ] バックアップを「ファイル」App に保存し、読み込める
- [ ] `backup-initial.json` で移行データを取り込める
- [ ] VERSION を上げて再デプロイすると、更新バナーが出て新しい版になる

---

## 10. リスクと要確認事項

| 項目 | 内容 / 対策 |
|---|---|
| おすすめ（6件）の扱い | 「全件」の指示により「積読」として移行（不要なら `--exclude-recommended` で作り直すか、アプリで削除） |
| iOS のデータ消去 | Safari のブラウザ内で使う場合、長く使わないとサイトのデータが消えることがある → ホーム画面追加を案内、`storage.persist()`、30日バックアップ警告 |
| openBD の情報不足 | 定価やページ数がない本がある → 確認カードで手入力できるようにする |
| openBD の提供継続 | 将来止まる可能性がある → Google Books を予備にし、手入力で必ず登録できるようにする |
| 表紙画像の権利 | 画像はダウンロード・再配布せず URL を参照するだけにし、出典を明記する |
| CDN への依存 | ZXing は SW でキャッシュ。CDN が落ちていてもカメラ以外の機能は動く |
| Service Worker の更新が反映されない | VERSION 運用と更新バナー。困ったときは README の「ホーム画面から削除して入れ直す」手順へ（その前にバックアップ） |
| 端末間の移動 | 同期はなし。バックアップ JSON で移す |
