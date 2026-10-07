#!/usr/bin/env node
// GEO kit generator — 依存なし（Node 18+）
// 使い方: node geo-build.mjs [config] [outDir]
//   例) node geo-build.mjs geo.config.json public
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { buildRobots, buildLlms, buildSitemap, buildHead } from "./geo-lib.mjs";

const [, , configPath = "geo.config.json", outDir = "public"] = process.argv;
const c = JSON.parse(readFileSync(configPath, "utf8"));

// ---- 実行 ----
mkdirSync(outDir, { recursive: true });
const files = {
  "robots.txt": buildRobots(c),
  "llms.txt": buildLlms(c),
  "sitemap.xml": buildSitemap(c),
  "geo-head.html": c.pages.map((p) => `<!-- ===== ${p.path} ===== -->\n${buildHead(c, p.path)}`).join("\n\n") + "\n",
};
for (const [name, body] of Object.entries(files)) {
  writeFileSync(join(outDir, name), body);
  console.log(`✔ ${join(outDir, name)}`);
}

// 簡易チェック
const warn = [];
if (/example\./.test(c.siteUrl)) warn.push("siteUrl がサンプルのままです");
if (c.description.length < 50) warn.push("description が短すぎます（50字以上推奨）");
if (/^主な機能|ここに/m.test([...(c.features ?? []), ...(c.faq ?? []).map((f) => f.a)].join("\n"))) warn.push("features / faq にサンプル文が残っています");
warn.forEach((w) => console.warn(`⚠ ${w}`));
