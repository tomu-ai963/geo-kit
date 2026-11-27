import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  normPath,
  findPage,
  checkConfig,
  buildRobots,
  buildLlms,
  buildSitemap,
  buildHead,
  injectHeadHtml,
  buildJsonLd,
  buildBody,
  buildGuide,
  injectBodyHtml,
  buildHeaders,
  injectHeadersText,
} from "../geo-lib.mjs";
import { planFiles, syncFiles } from "../geo-build.mjs";
import { geoRoute, injectHead, withGeo } from "../geo-worker.mjs";

const BUILD = fileURLToPath(new URL("../geo-build.mjs", import.meta.url));
const SAMPLE = JSON.parse(readFileSync(new URL("../geo.config.json", import.meta.url), "utf8"));

const REAL = {
  siteUrl: "https://app.tomu-ai.dev",
  name: "テストアプリ",
  tagline: "テスト用のアプリ",
  description: "これはテスト用の説明文です。誰の、どんな課題を、どう解決するかを五十字以上で具体的に書いておくための文章です。",
  lang: "ja",
  author: { name: "とむ", url: "https://x.com/tomu_ai_dev" },
  ogImage: "/og.png",
  pages: [
    { path: "/", title: "トップ", summary: "概要" },
    { path: "/about", title: "使い方", summary: "使い方の説明" },
  ],
  features: ["機能A"],
  faq: [{ q: "無料？", a: "無料です。" }],
  aiCrawlers: { allow: ["GPTBot"], disallowPaths: ["/api/"] },
};

// ---- geo-lib ----
test("normPath: 末尾スラッシュ・.html・index.html を同一視する", () => {
  for (const p of ["/about", "/about/", "/about.html", "/about/index.html", "/about?x=1"]) assert.equal(normPath(p), "/about");
  for (const p of ["/", "/index.html", "", "/?a"]) assert.equal(normPath(p), "/");
});

test("findPage: 正規化したパスで一致する", () => {
  assert.equal(findPage(REAL, "/about/").title, "使い方");
  assert.equal(findPage(REAL, "/app"), undefined);
});

test("checkConfig: サンプル設定は name / tagline / description も警告される", () => {
  const { errors, warnings } = checkConfig(SAMPLE);
  assert.deepEqual(errors, []);
  for (const key of ["siteUrl", "name", "tagline", "description", "features / faq"])
    assert.ok(warnings.some((w) => w.startsWith(key)), `${key} の警告がない: ${warnings}`);
});

test("checkConfig: 実際の内容なら警告なし", () => {
  assert.deepEqual(checkConfig(REAL), { errors: [], warnings: [] });
});

test("checkConfig: 必須項目の欠落はエラー", () => {
  const { errors } = checkConfig({ siteUrl: "app.tomu-ai.dev", pages: [{ path: "about" }] });
  assert.ok(errors.length >= 5, errors.join("\n"));
});

test("ogImage / author / lang を省略しても落ちない", () => {
  const c = { ...REAL };
  delete c.ogImage;
  delete c.author;
  delete c.lang;
  assert.equal(checkConfig(c).errors.length, 0);
  const head = buildHead(c, "/");
  assert.ok(!head.includes("og:image"));
  assert.ok(!head.includes("og:locale"));
  assert.ok(head.includes('content="summary"'));
  assert.ok(!head.includes("undefined"));
  assert.ok(!buildLlms(c).includes("undefined"));
});

test("buildRobots: AI クローラーの各グループにも Disallow が入る", () => {
  const r = buildRobots(REAL);
  assert.match(r, /User-agent: GPTBot\nAllow: \/\nDisallow: \/api\//);
  assert.match(r, /Sitemap: https:\/\/app\.tomu-ai\.dev\/sitemap\.xml/);
});

test("buildSitemap: lastmod は pages[].lastmod > 引数 > 省略", () => {
  const c = { ...REAL, pages: [{ ...REAL.pages[0], lastmod: "2026-01-01" }, REAL.pages[1]] };
  const withArg = buildSitemap(c, "2026-10-08");
  assert.ok(withArg.includes("<lastmod>2026-01-01</lastmod>"));
  assert.ok(withArg.includes("<lastmod>2026-10-08</lastmod>"));
  assert.ok(!buildSitemap(REAL).includes("<lastmod>"));
});

test("buildHead: JSON-LD 内の </script> はエスケープされる", () => {
  const head = buildHead({ ...REAL, description: REAL.description + "</script><script>alert(1)" }, "/");
  assert.equal(head.match(/<\/script>/g).length, 1);
});

test("injectHeadHtml: 既存の重複タグを置き換え、2回目は変化しない", () => {
  const html = `<!doctype html><html><head>
  <meta charset="utf-8">
  <title>古いタイトル</title>
  <meta content="古い説明" name="description">
  <meta property="og:title" content="古い">
  <script type="application/ld+json">{"old":true}</script>
  <link rel="stylesheet" href="a.css">
</head><body><header>h</header></body></html>`;
  const head = buildHead(REAL, "/");
  const once = injectHeadHtml(html, head);
  assert.equal(once.removed, 4);
  assert.ok(!once.html.includes("古い"));
  assert.ok(once.html.includes('<meta charset="utf-8">'));
  assert.ok(once.html.includes("a.css"));
  assert.equal(once.html.match(/<title>/g).length, 1);
  const twice = injectHeadHtml(once.html, head);
  assert.equal(twice.html, once.html);
  assert.equal(twice.removed, 0);
});

test("injectHeadHtml: 空の <head> や <head> 無しも扱える", () => {
  assert.ok(injectHeadHtml("<html><head></head></html>", "<!-- GEO: x -->\n<!-- /GEO -->").html.startsWith("<html><head>\n<!-- GEO"));
  assert.equal(injectHeadHtml("<p>no head</p>", "x").ok, false);
});

// ---- 料金（app.offers） ----
const PRICED = {
  ...REAL,
  app: {
    offers: [
      { name: "Free", price: "0" },
      { name: "Pro", price: "580", period: "month", description: "税込" },
    ],
  },
};

test("offers: JSON-LD は Offer の配列で、月額には UnitPriceSpecification が付く", () => {
  const app = JSON.parse(buildJsonLd(PRICED))["@graph"][0];
  assert.equal(app.offers.length, 2);
  assert.deepEqual(app.offers[0], { "@type": "Offer", name: "Free", price: "0", priceCurrency: "JPY" });
  assert.deepEqual(app.offers[1].priceSpecification, {
    "@type": "UnitPriceSpecification",
    price: "580",
    priceCurrency: "JPY",
    billingDuration: "P1M",
    unitCode: "MON",
  });
});

test("offers: llms.txt に Pricing の節が出る（ja は「月額 580 円」）", () => {
  const llms = buildLlms(PRICED);
  assert.match(llms, /## Pricing\n- Free: 無料\n- Pro: 月額 580 円（税込）\n/);
  assert.ok(llms.indexOf("## Pricing") < llms.indexOf("## FAQ"));
  assert.match(buildLlms({ ...PRICED, lang: "en" }), /- Pro: 580 JPY \/ month \(税込\)/);
});

test("offers: 従来の app.price だけなら出力は変わらない（Pricing の節なし・Offer 1件）", () => {
  const c = { ...REAL, app: { price: "0", priceCurrency: "JPY" } };
  assert.ok(!buildLlms(c).includes("## Pricing"));
  assert.deepEqual(JSON.parse(buildJsonLd(c))["@graph"][0].offers, { "@type": "Offer", price: "0", priceCurrency: "JPY" });
});

test("offers: 書き方の誤りはエラー、price との併記は警告", () => {
  const bad = checkConfig({ ...REAL, app: { offers: [{ name: "", price: "580円", period: "week" }] } });
  assert.equal(bad.errors.length, 3, bad.errors.join("\n"));
  assert.deepEqual(checkConfig({ ...REAL, app: { offers: [] } }).errors, ["app.offers は1件以上の配列にしてください"]);
  const both = checkConfig({ ...PRICED, app: { ...PRICED.app, price: "0" } });
  assert.ok(both.warnings.some((w) => w.startsWith("app.price は app.offers")));
});

// ---- 本文の紹介文（body） ----
test("buildBody: 見出し・導入・箇条書きとクラス、文はエスケープされる", () => {
  const c = {
    ...REAL,
    features: ["<b>太字</b>"],
    body: { tag: "main", heading: true, lead: true, items: "features", classes: { root: "r", list: "l" } },
  };
  assert.equal(
    buildBody(c),
    [
      "<!-- GEO-BODY: Generated by geo-build.mjs -->",
      '<main class="r">',
      "  <h1>テストアプリ</h1>",
      "  <p>テスト用のアプリ</p>",
      '  <ul class="l">',
      "    <li>&lt;b&gt;太字&lt;/b&gt;</li>",
      "  </ul>",
      "</main>",
      "<!-- /GEO-BODY -->",
    ].join("\n"),
  );
  assert.ok(!buildBody({ ...REAL, body: { items: ["a"] } }).includes("<h1"));
});

test("injectBodyHtml: 目印の間を入れ替え、字下げをそろえ、2回目は変化しない", () => {
  const html = '<div id="root">\n    <!-- GEO-BODY --><!-- /GEO-BODY -->\n  </div>';
  const body = buildBody({ ...REAL, body: { items: ["一"] } });
  const once = injectBodyHtml(html, body);
  assert.ok(once.found);
  assert.ok(once.html.includes("\n    <div>\n      <ul>\n        <li>一</li>"), once.html);
  assert.equal(injectBodyHtml(once.html, body).html, once.html);
  assert.equal(injectBodyHtml("<p>x</p>", body).found, false);
});

test("checkConfig: body.items が無いとエラー", () => {
  assert.ok(checkConfig({ ...REAL, body: {} }).errors.some((e) => e.startsWith("body.items")));
});

// ---- _headers ----
test("buildHeaders / injectHeadersText: charset のブロックを足し、2回目は入れ替えるだけ", () => {
  const block = buildHeaders(REAL, ["/llms-full.txt"]);
  for (const p of ["/llms.txt", "/llms-full.txt", "/robots.txt"])
    assert.ok(block.includes(`\n${p}\n  Content-Type: text/plain; charset=utf-8\n`), p);
  const orig = "/*\n  X-Frame-Options: DENY\n";
  const once = injectHeadersText(orig, block);
  assert.ok(once.startsWith(orig));
  assert.equal(injectHeadersText(once, block), once);
  assert.equal(injectHeadersText(once, buildHeaders(REAL)).match(/# GEO:/g).length, 1);
  assert.equal(injectHeadersText("", block), block + "\n");
});

// ---- 使い方ガイド（guide） ----
const GUIDED = {
  ...REAL,
  guide: {
    path: "/llms-full.txt",
    title: "使い方ガイド",
    summary: "AI に渡すと使い方を説明してもらえる説明書",
    lead: "この文書はテストアプリの説明書です。",
    aiNotes: ["書かれていないことは推測しないでください。"],
    readingMap: [
      { ask: "どんなアプリか", section: "1. とは" },
      { ask: "よくある質問", section: "2. よくある質問" },
    ],
    sections: [
      { heading: "1. とは", from: "features", subsections: [{ heading: "しないこと", items: ["医療行為"] }] },
      { heading: "2. よくある質問", from: "faq" },
    ],
  },
};

test("buildGuide: 冒頭に対応表と AI へのお願い、章は features / faq から作る", () => {
  const g = buildGuide(GUIDED);
  const head = g.slice(0, g.indexOf("## 目次"));
  assert.ok(head.includes("| どんなアプリか | 1. とは |"));
  assert.ok(head.includes("- 書かれていないことは推測しないでください。"));
  assert.ok(head.includes("- この説明書: https://app.tomu-ai.dev/llms-full.txt"));
  assert.ok(g.includes(`## 1. とは\n\n${REAL.description}\n\n主な機能:\n- 機能A\n\n### しないこと\n- 医療行為`));
  assert.ok(g.includes("## 2. よくある質問\n\n### 無料？\n無料です。"));
  assert.ok(g.trimEnd().endsWith("<!-- Generated by geo-build.mjs -->"));
});

test("guide: llms.txt の Pages の直後に ## Docs でリンクする。guide が無ければ出さない", () => {
  const llms = buildLlms(GUIDED);
  assert.match(llms, /## Pages\n[\s\S]*?\n\n## Docs\n- \[使い方ガイド\]\(https:\/\/app\.tomu-ai\.dev\/llms-full\.txt\): AI に渡すと/);
  assert.ok(llms.indexOf("## Docs") < llms.indexOf("## Features"));
  assert.ok(!buildLlms(REAL).includes("## Docs"));
});

test("guide: 書き方の誤りはエラー（パス・必須項目・対応表の章）", () => {
  assert.deepEqual(checkConfig(GUIDED), { errors: [], warnings: [] });
  const bad = checkConfig({
    ...GUIDED,
    guide: { ...GUIDED.guide, path: "llms-full.md", lead: "", readingMap: [{ ask: "x", section: "9. ない章" }] },
  });
  assert.equal(bad.errors.length, 3, bad.errors.join("\n"));
});

test("planFiles: guide があればガイドを出力し、_headers の charset にも入れる", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "geo-kit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { files, owned } = planFiles(GUIDED, { outDir: dir, headers: join(dir, "_headers") });
  assert.equal(files[join(dir, "llms-full.txt")], buildGuide(GUIDED));
  assert.ok(owned.has(join(dir, "llms-full.txt")));
  assert.ok(files[join(dir, "_headers")].includes("/llms-full.txt\n  Content-Type: text/plain; charset=utf-8"));
});

// ---- planFiles / syncFiles（組み込み先のスクリプトから使う API） ----
test("planFiles + syncFiles: 書き込み → 一致 → ずれを check で検出", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "geo-kit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "public");
  mkdirSync(out);
  writeFileSync(join(dir, "index.html"), "<html><head></head><body><!-- GEO-BODY --><!-- /GEO-BODY --></body></html>");
  const c = { ...REAL, pages: [REAL.pages[0]], body: { items: ["紹介"] } };
  const plan = () => planFiles(c, { outDir: out, htmlRoot: dir, inject: true, headers: join(out, "_headers"), lastmod: "2026-01-01" });
  assert.deepEqual(plan().warnings, []);
  assert.equal(syncFiles(plan()).written.length, 5);
  assert.ok(readFileSync(join(dir, "index.html"), "utf8").includes("<li>紹介</li>"));
  assert.deepEqual(syncFiles(plan(), { check: true }), { written: [], stale: [], skipped: [] });
  writeFileSync(join(out, "llms.txt"), readFileSync(join(out, "llms.txt"), "utf8") + "x");
  assert.deepEqual(syncFiles(plan(), { check: true }).stale, [join(out, "llms.txt")]);
  // CRLF にしただけではずれ扱いしない
  writeFileSync(join(out, "robots.txt"), readFileSync(join(out, "robots.txt"), "utf8").replaceAll("\n", "\r\n"));
  assert.ok(!syncFiles(plan(), { check: true }).stale.includes(join(out, "robots.txt")));
});

test("planFiles: body があるのに目印が無ければ警告", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "geo-kit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.html"), "<html><head></head><body></body></html>");
  const { warnings } = planFiles({ ...REAL, pages: [REAL.pages[0]], body: { items: ["a"] } }, { outDir: dir, inject: true });
  assert.ok(warnings.some((w) => w.includes("どの HTML にも <!-- GEO-BODY --><!-- /GEO-BODY --> の目印がありません")));
});

// ---- geo-build.mjs ----
function run(dir, ...args) {
  return spawnSync(process.execPath, [BUILD, ...args], { cwd: dir, encoding: "utf8" });
}
function tmp() {
  const dir = mkdtempSync(join(tmpdir(), "geo-kit-"));
  mkdirSync(join(dir, "geo"));
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "geo", "geo.config.json"), JSON.stringify(REAL));
  return dir;
}

test("build: geo-head.html は公開ディレクトリではなく config の隣に出る", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = run(dir, "geo/geo.config.json", "docs");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.ok(existsSync(join(dir, "geo", "geo-head.html")));
  assert.ok(!existsSync(join(dir, "docs", "geo-head.html")));
  for (const f of ["robots.txt", "llms.txt", "sitemap.xml"]) assert.ok(existsSync(join(dir, "docs", f)));
});

test("build: 手書きの robots.txt は --force なしでは上書きしない", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "docs", "robots.txt"), "User-agent: *\nDisallow: /secret/\n");
  const r = run(dir, "geo/geo.config.json", "docs");
  assert.equal(r.status, 0);
  assert.match(r.stderr, /robots\.txt は既存の手書きファイル/);
  assert.ok(readFileSync(join(dir, "docs", "robots.txt"), "utf8").includes("/secret/"));
  // 2回目（自分で生成したファイル）は上書きされる
  assert.ok(readFileSync(join(dir, "docs", "llms.txt"), "utf8").includes("テストアプリ"));
  const f = run(dir, "geo/geo.config.json", "docs", "--force");
  assert.equal(f.status, 0);
  assert.ok(!readFileSync(join(dir, "docs", "robots.txt"), "utf8").includes("/secret/"));
  const again = run(dir, "geo/geo.config.json", "docs");
  assert.equal(again.stderr, "");
});

test("build --inject: index.html と about/index.html に注入、無いページは警告", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "docs", "index.html"), "<html><head><title>old</title></head><body></body></html>");
  const r1 = run(dir, "geo/geo.config.json", "docs", "--inject");
  assert.equal(r1.status, 0);
  assert.match(r1.stderr, /\/about の HTML が docs に見つかりません/);
  const top = readFileSync(join(dir, "docs", "index.html"), "utf8");
  assert.ok(top.includes("<title>テストアプリ | テスト用のアプリ</title>"));
  assert.ok(!top.includes("old"));

  mkdirSync(join(dir, "docs", "about"));
  writeFileSync(join(dir, "docs", "about", "index.html"), "<html><head></head><body></body></html>");
  const r2 = run(dir, "geo/geo.config.json", "docs", "--inject");
  assert.equal(r2.stderr, "");
  assert.ok(readFileSync(join(dir, "docs", "about", "index.html"), "utf8").includes("<title>使い方 | テストアプリ</title>"));
  assert.equal(readFileSync(join(dir, "docs", "index.html"), "utf8"), top);
});

test("build: 必須項目が無ければ終了コード 1 で何も出力しない", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "geo", "geo.config.json"), JSON.stringify({ ...REAL, name: "" }));
  const r = run(dir, "geo/geo.config.json", "docs");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /✖ name が未設定です/);
  assert.ok(!existsSync(join(dir, "docs", "robots.txt")));
});

test("build --check: 書き込まずに照合し、ずれていれば終了コード 1", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const c = { ...REAL, pages: REAL.pages.map((p) => ({ ...p, lastmod: "2026-01-01" })) };
  writeFileSync(join(dir, "geo", "geo.config.json"), JSON.stringify(c));
  const missing = run(dir, "geo/geo.config.json", "docs", "--check");
  assert.equal(missing.status, 1);
  assert.ok(!existsSync(join(dir, "docs", "robots.txt")));
  assert.equal(run(dir, "geo/geo.config.json", "docs").status, 0);
  const ok = run(dir, "geo/geo.config.json", "docs", "--check");
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr, "");
});

test("build --inject --html-root --headers: 公開ディレクトリの外の HTML と _headers に書き込む", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const c = { ...REAL, pages: [{ ...REAL.pages[0], lastmod: "2026-01-01" }], body: { lead: true, items: "features" } };
  writeFileSync(join(dir, "geo", "geo.config.json"), JSON.stringify(c));
  writeFileSync(join(dir, "index.html"), "<html><head></head><body>\n  <!-- GEO-BODY --><!-- /GEO-BODY -->\n</body></html>");
  const args = ["geo/geo.config.json", "docs", "--inject", "--html-root=.", "--headers=docs/_headers"];
  const r = run(dir, ...args);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const html = readFileSync(join(dir, "index.html"), "utf8");
  assert.ok(html.includes("<title>テストアプリ | テスト用のアプリ</title>"));
  assert.ok(html.includes("    <p>テスト用のアプリ</p>"), html);
  assert.ok(readFileSync(join(dir, "docs", "_headers"), "utf8").includes("/llms.txt\n  Content-Type: text/plain; charset=utf-8"));
  // --inject のときは貼り付け用スニペットを出さない
  assert.ok(!existsSync(join(dir, "geo", "geo-head.html")));
  assert.equal(run(dir, ...args, "--check").status, 0);
});

test("build --check: lastmod の無いページがあれば警告", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.match(run(dir, "geo/geo.config.json", "docs", "--check").stderr, /lastmod の無いページ/);
});

test("build: 不明なオプションはエラー", (t) => {
  const dir = tmp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(run(dir, "geo/geo.config.json", "docs", "--injct").status, 1);
});

// ---- geo-worker.mjs（HTMLRewriter が要る注入そのものは wrangler dev で確認する） ----
const req = (path, method = "GET") => new Request("https://app.tomu-ai.dev" + path, { method });

test("worker: geoRoute は 3 ファイルだけ返し、HEAD は本文なし", async () => {
  assert.equal(geoRoute(REAL, req("/")), null);
  assert.equal(geoRoute(REAL, req("/robots.txt", "POST")), null);
  assert.match(await geoRoute(REAL, req("/llms.txt")).text(), /# テストアプリ/);
  const head = geoRoute(REAL, req("/sitemap.xml", "HEAD"));
  assert.equal(head.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.equal(head.body, null);
});

test("worker: 既存ハンドラーの robots.txt を優先し、SPA フォールバックの HTML は無視する", async () => {
  const own = withGeo(REAL, () => new Response("User-agent: *\nDisallow: /x/", { headers: { "content-type": "text/plain" } }));
  assert.match(await (await own(req("/robots.txt"))).text(), /Disallow: \/x\//);
  const spa = withGeo(REAL, () => new Response("<html></html>", { headers: { "content-type": "text/html" } }));
  assert.match(await (await spa(req("/robots.txt"))).text(), /Generated by geo-build/);
  const missing = withGeo(REAL, () => new Response("nf", { status: 404 }));
  assert.match(await (await missing(req("/llms.txt"))).text(), /# テストアプリ/);
  const throws = withGeo(REAL, () => {
    throw new Error("boom");
  });
  assert.match(await (await throws(req("/sitemap.xml"))).text(), /<urlset/);
});

test("worker: pages 以外・HTML 以外・エラー応答には触らない", () => {
  const html = new Response("<html></html>", { headers: { "content-type": "text/html" } });
  assert.equal(injectHead(REAL, req("/app"), html), html);
  const css = new Response("a{}", { headers: { "content-type": "text/css" } });
  assert.equal(injectHead(REAL, req("/"), css), css);
  const nf = new Response("<html></html>", { status: 404, headers: { "content-type": "text/html" } });
  assert.equal(injectHead(REAL, req("/"), nf), nf);
});

test("worker: 設定エラーは withGeo の時点で投げる", () => {
  assert.throws(() => withGeo({ ...REAL, pages: [] }, () => {}), /pages が空です/);
});
