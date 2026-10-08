# GEO Kit

AI検索（ChatGPT / Claude / Perplexity / Google AI Overviews など）にプロダクトを読み取ってもらうための雛形です。
`geo.config.json` を1つ書けば、必要なファイルとタグがすべて生成されます。依存パッケージはありません（Node 18+）。

## 生成されるもの

| ファイル | 役割 |
|---|---|
| `robots.txt` | AIクローラーを明示的に許可（`/api/` などは除外） |
| `llms.txt` | AI向けのサイト概要（llmstxt.org 形式） |
| `sitemap.xml` | 公開ページ一覧 |
| `geo-head.html` | 各ページの `<head>` に入れるメタタグ・OGP・JSON-LD（貼り付け用の控え。`--inject` を使えば貼る必要なし） |

## ファイル構成

```
geo.config.json   ← プロダクトごとに編集するのはここだけ
geo-lib.mjs       ← 生成ロジック（Node / Workers 共通）
geo-build.mjs     ← 静的サイト用 CLI
geo-worker.mjs    ← Cloudflare Workers 用ミドルウェア
```

`test/` と `package.json` は kit 自体のテスト用です。組み込み先にはコピー不要です。

## 置き場所の前提

`robots.txt` / `llms.txt` / `sitemap.xml` は**ドメイン直下でしか効きません**。

- `app.tomu-ai.dev` のようにサブドメインごとに別サイト → それぞれのリポジトリに組み込めます
- `tomu-ai.dev/app-a/` `tomu-ai.dev/app-b/` のようにパスで分けて別リポジトリから配信 → 各リポジトリの robots.txt は効きません。
  ドメイン直下を配信しているリポジトリに1つだけ置き、`pages` に全アプリのページをまとめてください
- `<user>.github.io/<repo>/`（プロジェクトページ）も同様に直下ではないので robots.txt は効きません

## 組み込み方

### A. GitHub Pages など静的サイト

1. 4ファイルをリポジトリの `geo/` などにコピー
2. `geo.config.json` を編集
3. 生成して公開ディレクトリに出力し、各ページの HTML に注入

   ```bash
   node geo/geo-build.mjs geo/geo.config.json docs --inject  # docs/ 公開の場合
   node geo/geo-build.mjs geo/geo.config.json . --inject     # ルート公開の場合
   ```

- `--inject` は `pages` の各パスに対応する HTML（`/` → `index.html`、`/about` → `about/index.html` か `about.html`）の `<head>` に直接書き込みます
  - 既存の `<title>` / `meta description` / canonical / `og:*` / `twitter:*` / JSON-LD は取り除いて GEO のタグに置き換えます（差分は git で確認してください）
  - `<!-- GEO: ... -->` 〜 `<!-- /GEO -->` の範囲を毎回入れ替えるので、何度実行しても同じ結果になります
- `--inject` を使わない場合は、`geo-head.html` の該当ページ部分を手で `<head>` に貼ります
- `geo-head.html` は公開ディレクトリではなく **config と同じフォルダ**に出力されます（ルート公開の場合は `geo/` ごと公開されますが、中身は各ページの `<head>` と同じなので問題ありません）
- 既に手書きの `robots.txt` などがある場合は**上書きせずスキップ**して `⚠` を出します。中身を `geo.config.json` に移してから `--force` を付けて実行してください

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

Hono の場合は `export default { fetch: withGeo(config, app.fetch) }` です。

- `/robots.txt` `/llms.txt` `/sitemap.xml` を返します。既存の処理が自前のファイル（HTML 以外の 2xx）を返した場合はそちらを優先します
- `pages` に書いたパスの HTML にだけ、`<head>` のタグを差し替え注入します（アプリ本体の画面には触れません）。`/about` `/about/` `/about.html` は同じページとして扱います
- 設定に必須項目の抜けがあると、起動時（`wrangler dev` の時点）にエラーになります

#### ⚠ 静的アセットを使う場合は `run_worker_first` が必須

Workers の静的アセットは、ファイルに一致したリクエストを **Worker を通さずに直接返します**（既定の動作）。
そのままだと `index.html` などに注入されず、「robots.txt は出るのに JSON-LD が入らない」状態になります。
`pages` に書いたパスを Worker 経由にしてください。

```jsonc
// wrangler.jsonc
{
  "main": "src/index.js",
  "assets": {
    "directory": "./public",
    "binding": "ASSETS",
    "run_worker_first": ["/", "/about"] // pages の path と揃える
  }
}
```

アセット側に `robots.txt` などを置いている場合も、そちらが Worker より先に返ります（＝既存ファイル優先）。

## 設定のコツ（中身が一番効きます）

- `description` は「誰の・どんな課題を・どう解決するか」を具体的に。AIはここを要約に使います
- `faq` は実際に聞かれそうな質問を書く。AIの回答にそのまま引用されやすい部分です
- `pages` には**JavaScriptなしでも中身が読めるページ**だけを入れる。SPA本体は `disallowPaths` 側へ
- `pages[].lastmod`（`"2026-10-08"` 形式）を書くと sitemap の更新日に使われます。
  書かない場合、静的ビルドは生成日、Worker は lastmod を出しません（毎回「今日」を返すと不正確な値として無視されるため）
- 省略できる項目: `ogImage` `author` `lang` `app` `features` `faq` `aiCrawlers`

## 生成時のチェック

- `✖` … 必須項目（`siteUrl` `name` `tagline` `description` `pages[].path` `pages[].title`）が抜けている。生成せず終了コード 1
- `⚠` … 生成はするが、サンプル文が残っている・`ogImage` が無い・既存ファイルをスキップした・HTML が見つからない など

## 公開前のチェック

- [ ] Cloudflare ダッシュボードで AI クローラーのブロック設定（AI Crawl Control / Bots）がオフになっているか
- [ ] `https://<ドメイン>/robots.txt` と `/llms.txt` がブラウザで見えるか
- [ ] `curl -s https://<ドメイン>/ | grep ld+json` でJSON-LDがHTMLに入っているか（JS実行前の状態で）
- [ ] [Rich Results Test](https://search.google.com/test/rich-results) で JSON-LD の**構文エラー**がないか
  - 「リッチリザルトの対象外」と出るのは想定どおりです。Google は FAQ のリッチリザルトを公的機関・医療系サイトに限定しており、
    SoftwareApplication は評価（`aggregateRating` / `review`）が無いと対象になりません。AI に読ませる目的では影響ありません

## kit 自体の開発

```bash
npm test   # node --test（依存なし）
```
