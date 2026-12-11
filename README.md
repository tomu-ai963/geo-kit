# GEO Kit

AI検索（ChatGPT / Claude / Perplexity / Google AI Overviews など）にプロダクトを読み取ってもらうための雛形です。
`geo.config.json` を1つ書けば、必要なファイルとタグがすべて生成されます。依存パッケージはありません（Node 18+）。

Cloudflare Workers で配信しているなら、AI クローラーの訪問を記録する姉妹キット [Crawl Kit](https://github.com/tomu-ai963/crawl-kit) と重ねて使えます。

```bash
git clone https://github.com/tomu-ai963/geo-kit.git
```

必要なファイルを自分のリポジトリにコピーして使います（npm には公開していません）。
手順は「[組み込み方](#組み込み方)」にあります。Claude Code に任せる場合は、[CLAUDE_CODE_PROMPT.md](CLAUDE_CODE_PROMPT.md) を貼り付けてください。

## 生成されるもの

| ファイル | 役割 |
|---|---|
| `robots.txt` | AIクローラーを明示的に許可（`/api/` などは除外） |
| `llms.txt` | AI向けのサイト概要（llmstxt.org 形式） |
| `sitemap.xml` | 公開ページ一覧 |
| `geo-head.html` | 各ページの `<head>` に入れるメタタグ・OGP・JSON-LD（貼り付け用の控え。`--inject` を使うときは出さない） |
| 本文の紹介文（任意） | HTML に置いた `<!-- GEO-BODY --><!-- /GEO-BODY -->` の間に、JS なしで読める紹介文（`body`） |
| `llms-full.txt`（任意） | AI に渡す使い方ガイド（`guide`）。llms.txt からリンクする |
| `_headers` の charset（任意） | Cloudflare の静的アセットで `llms.txt` / `robots.txt` に `charset=utf-8` を付ける（`--headers`） |

## ファイル構成

```
geo.config.json   ← プロダクトごとに編集するのはここだけ
geo-lib.mjs       ← 生成ロジック（Node / Workers 共通）
geo-build.mjs     ← 静的サイト用 CLI（planFiles / syncFiles を import して自前のスクリプトからも使える）
geo-worker.mjs    ← Cloudflare Workers 用ミドルウェア
*.d.mts           ← TypeScript から import するときの型
```

組み込み先では、コピーした kit のファイルに**手を入れない**でください（kit を更新したら丸ごと差し替える）。
足りない機能は kit 側に入れます。

#### 版の番号（コピー元とのずれに気づく）

`geo-lib.mjs` / `geo-build.mjs` / `geo-worker.mjs` は `VERSION` を export します（今は `1.0.0`）。

- 3つの版が違うと、import した時点でエラーになります（一部のファイルだけ差し替えた状態を防ぐ）
- `node geo/geo-build.mjs --version` で、組み込み先の版を表示できます
- 組み込み先のテストに版を書いておくと、kit を更新したときに更新し忘れたリポジトリが分かります

  ```js
  import { VERSION } from "../geo/geo-lib.mjs";
  assert.equal(VERSION, "1.0.0"); // kit 本体の package.json の version と同じにする
  ```

- 中身まで確かめるなら `git diff --no-index ../geo-kit/geo-lib.mjs geo/geo-lib.mjs`

`test/` と `package.json` は kit 自体のテスト用です。組み込み先にはコピー不要です。

## 置き場所の前提

`robots.txt` / `llms.txt` / `sitemap.xml` は**ドメイン直下でしか効きません**。

- `app.example.com` のようにサブドメインごとに別サイト → それぞれのリポジトリに組み込めます
- `example.com/app-a/` `example.com/app-b/` のようにパスで分けて別リポジトリから配信 → 各リポジトリの robots.txt は効きません。
  ドメイン直下を配信しているリポジトリに1つだけ置き、`pages` に全アプリのページをまとめてください
- `<user>.github.io/<repo>/`（プロジェクトページ）も同様に直下ではないので robots.txt は効きません

## 組み込み方

### A. GitHub Pages など静的サイト

1. `geo-lib.mjs` `geo-build.mjs` `geo.config.json` `LICENSE`（TypeScript なら `*.d.mts` も）をリポジトリの `geo/` などにコピー
2. `geo.config.json` を編集
3. 生成して公開ディレクトリに出力し、各ページの HTML に注入

   ```bash
   node geo/geo-build.mjs geo/geo.config.json docs --inject  # docs/ 公開の場合
   node geo/geo-build.mjs geo/geo.config.json . --inject     # ルート公開の場合
   ```

- `--inject` は `pages` の各パスに対応する HTML（`/` → `index.html`、`/about` → `about/index.html` か `about.html`）の `<head>` に直接書き込みます
  - 既存の `<title>` / `meta description` / canonical / `og:*` / `twitter:*` / JSON-LD は取り除いて GEO のタグに置き換えます（差分は git で確認してください）
  - `<!-- GEO: ... -->` 〜 `<!-- /GEO -->` の範囲を毎回入れ替えるので、何度実行しても同じ結果になります
  - 書き込むタグは、`<head>` の中の既存のタグと同じ字下げにそろえます
- `--inject` を使わない場合は、`geo-head.html` の該当ページ部分を手で `<head>` に貼ります
- `geo-head.html` は公開ディレクトリではなく **config と同じフォルダ**に出力されます（ルート公開の場合は `geo/` ごと公開されますが、中身は各ページの `<head>` と同じなので問題ありません）
- 既に手書きの `robots.txt` などがある場合は**上書きせずスキップ**して `⚠` を出します。中身を `geo.config.json` に移してから `--force` を付けて実行してください

#### オプション

| オプション | 用途 |
|---|---|
| `--html-root=<dir>` | 注入する HTML の場所（既定は outDir）。Vite の入口 `index.html` のように、HTML が公開ディレクトリの外にある場合 |
| `--headers=<file>` | Cloudflare の `_headers` に、`llms.txt` / `robots.txt` の `charset=utf-8` を書き込む（`# GEO:` 〜 `# /GEO` のブロックだけ入れ替え、ほかのルールには触れない） |
| `--check` | 書き込まずに、生成物とファイルが一致するかだけを見る。ずれていれば終了コード 1（テスト・CI 用。改行コードの違いは無視） |

生成物をコミットする場合は `--check` をテストに入れておくと、設定を直して生成し忘れたときに気づけます。
その場合は `pages[].lastmod` を書いてください（無いと sitemap に実行日が入り、日付が変わるとずれます）。

例: Vite（`frontend/index.html` が入口、`frontend/public/` が公開ディレクトリ）を Workers の静的アセットで配る場合

```bash
node geo/geo-build.mjs geo/geo.config.json frontend/public --inject --html-root=frontend --headers=frontend/public/_headers
```

#### 自前のスクリプトから使う（ファイルを足したいとき）

kit が作らないファイルも一緒に生成・照合したいときは、`planFiles` で計画して `syncFiles` で書き込みます。

```js
import { planFiles, syncFiles } from "./geo-build.mjs";

const plan = planFiles(config, { outDir: "public", htmlRoot: ".", inject: true, headers: "public/_headers", headersExtra: ["/extra.txt"] });
plan.files["public/extra.txt"] = buildExtra(config); // 自前の生成物を足す
const { written, stale, skipped } = syncFiles(plan, { check: process.argv.includes("--check") });
```

#### 使い方ガイド（`guide`）

利用者が URL を自分の AI（ChatGPT・Claude など）に渡して、使い方を聞くための説明書（既定は `/llms-full.txt`）。
llms.txt（概要。検索向け）とは読み手が違い、冒頭に「利用者が知りたいこと → 読む章」の対応表と、AI へのお願いを置きます。
`guide` を書くと、outDir にガイドを出力し、llms.txt の Pages の直後に `## Docs` でリンクし、`--headers` の charset にも入れます。
Workers（`withGeo`）では `guide.path` のリクエストにガイドを返します。

```json
"guide": {
  "path": "/llms-full.txt",
  "title": "使い方ガイド",
  "summary": "AI に渡すと使い方を説明してもらえる説明書",
  "lead": "この文書は〇〇の説明書です。…",
  "aiNotes": ["この文書に書かれていないことは推測で補わず、…"],
  "readingMap": [{ "ask": "どんなアプリか", "section": "1. 〇〇とは" }],
  "sections": [
    { "heading": "1. 〇〇とは", "from": "features", "subsections": [{ "heading": "〇〇がしないこと", "items": ["…"] }] },
    { "heading": "2. はじめ方", "items": ["…"] },
    { "heading": "8. よくある質問", "from": "faq" }
  ]
}
```

- `from: "features"` は description と機能一覧、`from: "faq"` は FAQ を本文にする（llms.txt・JSON-LD と同じ文なので、料金などが片方だけ古くならない）
- 画面のボタン名は「」で囲み、画面の文言と同じにする（AI がそのまま案内できる）
- アプリの画面には、この URL と「頼み方の文」をコピーできるボタンを置くと使ってもらえます

#### llms.txt にリンクを足す（`docs`）

ほかの説明書・API の文書などを llms.txt の `## Docs` に載せたいときは `docs` に書きます（`guide` があればその後ろ）。
生成後の llms.txt に文字列を差し込む必要はありません。

```json
"docs": [
  { "title": "API リファレンス", "url": "/api.md", "summary": "外部から呼べる API の説明" },
  { "title": "開発ブログ", "url": "https://example.com/blog" }
]
```

- `url` は `/` から始まるパス（`siteUrl` を前に付ける）か `https://`

#### 本文の紹介文（`body`）

SPA の `#root` が空だと、JS を実行しないクローラーには本文が何もありません。HTML に目印を置き、

```html
<div id="root">
  <!-- GEO-BODY --><!-- /GEO-BODY -->
</div>
```

`body` を設定して `--inject` を付けると、目印の間に紹介文が入ります（React などは最初の描画で `#root` の中身を置き換えるので、画面には読み込みまでの間だけ出ます）。

```json
"body": {
  "tag": "main",
  "heading": true,
  "lead": true,
  "items": "features",
  "classes": { "root": "mx-auto max-w-md", "heading": "text-3xl", "list": "text-sm" }
}
```

- `heading: true` は `name`、`lead: true` は `tagline` を使う（文字列を書けばその文）
- `items` は文の配列か、`"features"`（features をそのまま）
- 目印は何度実行しても同じ結果になるよう、毎回中身ごと入れ替えます

### B. Cloudflare Workers

`geo-lib.mjs` `geo-worker.mjs` `geo.config.json` `LICENSE` を `src/` などにコピーし、既存の fetch を `withGeo` で包みます。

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

#### ⚠ 静的アセットで `.txt` を配る場合は charset を付ける

Worker ミドルウェアが返す `llms.txt` には `charset=utf-8` が付きますが、**静的アセット（Workers の `[assets]` / Cloudflare Pages）は
`.txt` を charset なしの `text/plain` で返します**。日本語の `llms.txt` がブラウザで化けることがあります。
`wrangler dev` は charset を付けるので、ローカルでは気づけません。`--headers=<公開ディレクトリ>/_headers` で付けてください。
（GitHub Pages は charset を付けて返すので不要です）

## 設定のコツ（中身が一番効きます）

- `description` は「誰の・どんな課題を・どう解決するか」を具体的に。AIはここを要約に使います（llms.txt・JSON-LD に入る）
- 検索結果の説明文（`<meta name="description">` / `og:description`）は **160 字まで**が目安で、超えると途中で切れます。
  `description` が長いときは、検索用の短い版を `metaDescription` に書いてください（120〜160 字程度）。
  超えていると `⚠` が出ます。トップ以外のページは `pages[].summary`、それも無ければ `metaDescription` を使い、
  `pages[].metaDescription` を書けばそのページだけ差し替えられます
- FAQ の JSON-LD（`FAQPage`）は、**既定ではトップページだけ**に入れます。Google の指針では「そのページに FAQ が表示されていること」が前提のため、
  法務ページなどには入れません。FAQ を表示しているページが別なら `pages[].faq: true`、トップに表示していないなら `faq: false` を書きます
  （llms.txt の `## FAQ` は `faq` があれば常に出ます）
- 運営者（屋号）は `publisher` に書きます。JSON-LD の `publisher`（Organization）と、llms.txt の「運営」になります
  ```json
  "publisher": { "name": "屋号", "url": "https://example.com" }
  ```
- 作者（個人）は `author` に、同じ形（`name` / `url`）で書きます
- `faq` は実際に聞かれそうな質問を書く。AIの回答にそのまま引用されやすい部分です
- `pages` には**JavaScriptなしでも中身が読めるページ**だけを入れる。SPA本体は `disallowPaths` 側へ
- `pages[].lastmod`（`"2026-10-08"` 形式）を書くと sitemap の更新日に使われます。
  書かない場合、静的ビルドは生成日、Worker は lastmod を出しません（毎回「今日」を返すと不正確な値として無視されるため）
- 料金は `app.offers` に**プランごと**に書く。無料プランだけを書くと、AI に「無料のアプリ」とだけ伝わります
  ```json
  "offers": [
    { "name": "無料プラン", "price": "0" },
    { "name": "有料プラン", "price": "300", "period": "month", "description": "税込" }
  ]
  ```
  - `period` は `"month"` か `"year"`。JSON-LD では `UnitPriceSpecification`（`billingDuration`）、llms.txt の `## Pricing` では「月額 300 円」になります
  - 従来の `app.price` / `app.priceCurrency`（1件・期間なし）も使えます（`## Pricing` は出ません）
- 省略できる項目: `metaDescription` `ogImage` `author` `publisher` `lang` `app` `features` `faq` `body` `guide` `docs` `aiCrawlers`

## 生成時のチェック

- `✖` … 必須項目（`siteUrl` `name` `tagline` `description` `pages[].path` `pages[].title`）が抜けている。生成せず終了コード 1
- `⚠` … 生成はするが、サンプル文が残っている・説明文が長すぎる・`ogImage` が無い・既存ファイルをスキップした・HTML が見つからない など

生成したファイルには `Generated by GEO Kit` の印が入ります（自前のスクリプトから `planFiles` で作っても同じ）。
この印が無い既存ファイルは手書きとみなして上書きしません。1.0.0 より前の印（`Generated by geo-build.mjs`）も生成物として扱います。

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

## ライセンス

[MIT](LICENSE)
