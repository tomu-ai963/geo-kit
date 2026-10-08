#!/usr/bin/env node
// GEO kit generator — 依存なし（Node 18+）
// 使い方: node geo-build.mjs [config] [outDir] [--inject] [--force]
//   例) node geo-build.mjs geo.config.json public
//       node geo-build.mjs geo/geo.config.json docs --inject
//
//   outDir    robots.txt / llms.txt / sitemap.xml の出力先（＝公開ディレクトリ）
//   --inject  outDir 内の各ページの HTML の <head> にタグを直接書き込む
//   --force   geo-build.mjs が作っていない既存の robots.txt などを上書きする
//
// geo-head.html（貼り付け用スニペット）は公開ディレクトリではなく config と同じ場所に出力する。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import {
  MARKER,
  checkConfig,
  normPath,
  buildRobots,
  buildLlms,
  buildSitemap,
  buildHead,
  injectHeadHtml,
} from "./geo-lib.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [configPath = "geo.config.json", outDir = "public"] = args.filter((a) => !a.startsWith("--"));
for (const f of flags) {
  if (!["--inject", "--force"].includes(f)) {
    console.error(`✖ 不明なオプション: ${f}`);
    process.exit(1);
  }
}

const c = JSON.parse(readFileSync(configPath, "utf8"));
const { errors, warnings } = checkConfig(c);
if (errors.length) {
  errors.forEach((e) => console.error(`✖ ${e}`));
  process.exit(1);
}

// ---- 公開ファイル ----
mkdirSync(outDir, { recursive: true });
const today = new Date().toISOString().slice(0, 10);
const files = {
  "robots.txt": buildRobots(c),
  "llms.txt": buildLlms(c),
  "sitemap.xml": buildSitemap(c, today),
};
for (const [name, body] of Object.entries(files)) {
  const out = join(outDir, name);
  // 手書きの既存ファイルは黙って上書きしない
  if (existsSync(out) && !readFileSync(out, "utf8").includes(MARKER) && !flags.has("--force")) {
    warnings.push(`${out} は既存の手書きファイルのためスキップしました（上書きするなら --force。中身は先に移植すること）`);
    continue;
  }
  writeFileSync(out, body);
  console.log(`✔ ${out}`);
}

// ---- 貼り付け用スニペット（公開しない場所へ） ----
const snippet = join(dirname(configPath), "geo-head.html");
writeFileSync(snippet, c.pages.map((p) => `<!-- ===== ${p.path} ===== -->\n${buildHead(c, p.path)}`).join("\n\n") + "\n");
console.log(`✔ ${snippet}`);

// ---- HTML へ直接注入 ----
if (flags.has("--inject")) {
  for (const p of c.pages) {
    const n = normPath(p.path);
    const candidates = n === "/" ? ["index.html"] : [`${n.slice(1)}/index.html`, `${n.slice(1)}.html`];
    const file = candidates.map((f) => join(outDir, f)).find(existsSync);
    if (!file) {
      warnings.push(`${p.path} の HTML が ${outDir} に見つかりません（${candidates.join(" / ")}）。SPA の画面なら pages から外してください`);
      continue;
    }
    const before = readFileSync(file, "utf8");
    const r = injectHeadHtml(before, buildHead(c, p.path));
    if (!r.ok) {
      warnings.push(`${file} に <head> がありません`);
      continue;
    }
    if (r.html !== before) writeFileSync(file, r.html);
    console.log(`✔ ${file} に注入${r.removed ? `（既存の重複タグ ${r.removed} 個を置き換え）` : ""}`);
  }
}

warnings.forEach((w) => console.warn(`⚠ ${w}`));
