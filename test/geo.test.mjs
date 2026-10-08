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
} from "../geo-lib.mjs";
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
