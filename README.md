# GEO Kit

AI検索（ChatGPT / Claude / Perplexity / Google AI Overviews など）にプロダクトを読み取ってもらうための雛形です。
`geo.config.json` を1つ書けば、必要なファイルとタグがすべて生成されます。依存パッケージはありません（Node 18+）。

## 生成されるもの

| ファイル | 役割 |
|---|---|
| `robots.txt` | AIクローラーを明示的に許可（`/api/` などは除外） |
| `llms.txt` | AI向けのサイト概要（llmstxt.org 形式） |
| `sitemap.xml` | 公開ページ一覧 |
| `geo-head.html` | 各ページの `<head>` に貼るメタタグ・OGP・JSON-LD |

## ファイル構成

```
geo.config.json   ← プロダクトごとに編集するのはここだけ
geo-lib.mjs       ← 生成ロジック（Node / Workers 共通）
geo-build.mjs     ← 静的サイト用 CLI
geo-worker.mjs    ← Cloudflare Workers 用ミドルウェア
```

## 組み込み方

### A. GitHub Pages など静的サイト

1. 4ファイルをリポジトリの `geo/` などにコピー
2. `geo.config.json` を編集
3. 生成して公開ディレクトリに出力

   ```bash
   node geo/geo-build.mjs geo/geo.config.json .     # ルート公開の場合
   node geo/geo-build.mjs geo/geo.config.json docs  # docs/ 公開の場合
   ```

4. `geo-head.html` の該当ページ部分を各 HTML の `<head>` に貼る（`geo-head.html` 自体は公開不要）

### B. Cloudflare Workers

```js
import config from "./geo.config.json";
import { withGeo } from "./geo-worker.mjs";

export default {
  fetch: withGeo(config, (request, env, ctx) => {
    // 既存の処理（例: 静的アセット）
    return env.ASSETS.fetch(request);
  }),
};
```

- `/robots.txt` `/llms.txt` `/sitemap.xml` を自動で返します
- `pages` に書いたパスの HTML にだけ、`<head>` のタグを差し替え注入します（アプリ本体の画面には触れません）

## 設定のコツ（中身が一番効きます）

- `description` は「誰の・どんな課題を・どう解決するか」を具体的に。AIはここを要約に使います
- `faq` は実際に聞かれそうな質問を書く。AIの回答にそのまま引用されやすい部分です
- `pages` には**JavaScriptなしでも中身が読めるページ**だけを入れる。SPA本体は `disallowPaths` 側へ
- 生成時に `⚠` が出たらサンプル文が残っています

## 公開前のチェック

- [ ] Cloudflare ダッシュボードで AI クローラーのブロック設定（AI Crawl Control / Bots）がオフになっているか
- [ ] `https://<ドメイン>/robots.txt` と `/llms.txt` がブラウザで見えるか
- [ ] `curl -s https://<ドメイン>/ | grep ld+json` でJSON-LDがHTMLに入っているか（JS実行前の状態で）
- [ ] [Rich Results Test](https://search.google.com/test/rich-results) で構造化データにエラーがないか
