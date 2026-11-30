# 読書貯金（PWA）

読み終えた本の定価（税抜）を「貯金」として記録する、スマホ向けの Web アプリです。
サーバーは不要で、データは使っている端末のブラウザ内（IndexedDB）だけに保存されます。

## PC で動かす

ES Modules を使っているため、`index.html` をダブルクリックで開く（file://）と動きません。ローカルの Web サーバー経由で開いてください。

```sh
cd github/reading-savings-pwa
python3 -m http.server 8080
```

ブラウザで <http://localhost:8080/> を開きます。終了するときは、ターミナルで `Ctrl + C` を押します。

localhost では、開発中の変更がキャッシュで隠れないよう Service Worker を登録しません。
オフライン動作を試すときだけ <http://localhost:8080/?sw=1> のように `?sw=1` を付けて開きます
（元に戻すには、開発者ツール → Application → Service workers で Unregister）。

## 更新して公開するとき

1. ファイルを変更する
2. **`sw.js` の `VERSION` と `js/version.js` の `APP_VERSION` を同じ値に上げる**（例: `1.0.0` → `1.0.1`）
3. ファイルを追加した場合は `sw.js` の `SHELL_FILES` にも足す
4. `node --test tests/*.test.mjs` が通ることを確認して公開

利用者の画面には「新しいバージョンがあります［更新］」が出て、押すと新しい版に切り替わります。

## アイコンの作り直し

原画は `icons/icon.svg`。PNG（180 / 192 / 512 / maskable 512 / 32）は、この SVG をブラウザで各サイズに書き出して作ります。
maskable 版は絵を 78% に縮めて、中央の安全領域に収めています。

## テスト

```sh
node --test tests/*.test.mjs
```

## MulmoClaude 版からの移行

```sh
node tools/convert-mulmo.mjs ../../data/reading-savings/items -o backup-initial.json
```

- 表紙はローカル画像ではなく、表紙 URL（openBD → 版元ドットコム → Google Books）を調べて入れます（`--offline` で調べない）
- 「おすすめ」の本は「積読」として取り込みます（`--exclude-recommended` で除外）
- できた `backup-initial.json` を iPhone に送り、アプリの「設定 → バックアップを読み込む」で読み込みます
- `backup*.json` は個人データなので `.gitignore` で除外しています

## AI 機能（Claude）

おすすめの本の提案と、あらすじ・紹介文の作成に Claude API（`claude-opus-5-5`）を使います。
APIキーをアプリに入れると誰でも抜き取れてしまうため、`worker/` の中継サーバー（Cloudflare Workers）にだけ置きます。

```
アプリ（GitHub Pages） → 中継サーバー（Cloudflare Workers・APIキーと合言葉はシークレット） → Claude API
```

### 中継サーバーの準備（初回だけ）

```sh
cd worker
npm install
npx wrangler login                          # ブラウザで Cloudflare にログイン
npx wrangler secret put ANTHROPIC_API_KEY   # Anthropic Console の APIキーを貼り付け
npx wrangler secret put ACCESS_CODE         # アプリで使う合言葉を決めて入力
npx wrangler deploy                         # https://reading-savings-ai.<名前>.workers.dev が発行される
```

アプリの「設定 → AI（Claude）」に、発行された URL と合言葉を入れて「接続テスト」→「保存する」。
使いすぎを防ぐため、Anthropic Console で月の利用上限を設定してください。

- おすすめ: 読書の記録をもとに候補を出してもらい、アプリ側で openBD（予備: Google Books）にある本か確かめ、確認できた本だけを種類ごとに2冊表示します
- あらすじ・紹介文: openBD の内容紹介があればそれを根拠にします。中身を確かめられない本は控えめな紹介になります
- 中継サーバーのテスト: `cd worker && npm test`

## 出典

- 書誌情報・定価: [openBD](https://openbd.jp/)（予備: Google Books API）
- 表紙画像: openBD / [版元ドットコム](https://www.hanmoto.com/)

実装計画は [PLAN.md](PLAN.md) を参照してください。
