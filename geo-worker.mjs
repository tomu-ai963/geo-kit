// Cloudflare Workers 用 GEO ミドルウェア
// - /robots.txt, /llms.txt, /sitemap.xml（guide があればそのパスも）を設定から配信（既存のハンドラーが返すものがあればそちらを優先）
// - pages に書いたページの HTML の <head> にメタタグ・OGP・JSON-LD を注入（HTMLRewriter）
//
// 使い方（既存 Worker に組み込む）:
//   import config from "./geo.config.json";
//   import { withGeo } from "./geo-worker.mjs";
//   export default { fetch: withGeo(config, yourExistingFetch) };
//
// ⚠ 静的アセット（assets）を使う場合、wrangler の設定で pages のパスに
//   "run_worker_first" を指定しないと、アセットが Worker を通らずに返り注入されない（README 参照）。
import { VERSION as LIB_VERSION, checkConfig, findPage, buildRobots, buildLlms, buildSitemap, buildHead, buildGuide } from "./geo-lib.mjs";

// 版の番号（geo-lib.mjs と同じでなければ、片方だけ差し替えたことになる）
export const VERSION = "1.0.0";
if (LIB_VERSION !== VERSION)
  throw new Error(`geo-worker.mjs (${VERSION}) と geo-lib.mjs (${LIB_VERSION}) の版が違います。kit のファイルは丸ごと差し替えてください`);

const TEXT = "text/plain; charset=utf-8";
const CACHE = "public, max-age=3600";

const ROUTES = {
  "/robots.txt": (c) => [buildRobots(c), TEXT],
  "/llms.txt": (c) => [buildLlms(c), TEXT],
  "/sitemap.xml": (c) => [buildSitemap(c), "application/xml; charset=utf-8"],
};

export function geoRoute(config, request) {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  // 使い方ガイド（設定に guide があるときだけ）
  const route = ROUTES[pathname] ?? (config.guide && pathname === config.guide.path ? (c) => [buildGuide(c), TEXT] : null);
  if (!route) return null;
  const [body, type] = route(config);
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { "content-type": type, "cache-control": CACHE },
  });
}

// 既存ハンドラーが自前の robots.txt などを返したか（SPA の index.html フォールバックは除外）
function isOwnFile(res) {
  return res.ok && !(res.headers.get("content-type") || "").includes("text/html");
}

export function injectHead(config, request, response) {
  if (!response.ok || response.status === 204) return response;
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;
  const { pathname } = new URL(request.url);
  // 設定に無いページ（アプリ本体など）には注入しない。"/about/" "/about.html" は "/about" と同じ扱い
  if (!findPage(config, pathname)) return response;

  const head = buildHead(config, pathname);
  return new HTMLRewriter()
    // 既存の重複タグを除去してから差し込む
    .on('head > title, head > meta[name="description"], head > link[rel="canonical"], head > meta[property^="og:"], head > meta[name^="twitter:"], head > script[type="application/ld+json"]', {
      element(el) {
        el.remove();
      },
    })
    .on("head", {
      element(el) {
        el.append(head, { html: true });
      },
    })
    .transform(response);
}

export function withGeo(config, handler) {
  const { errors, warnings } = checkConfig(config);
  if (errors.length) throw new Error(`geo.config.json: ${errors.join(" / ")}`);
  warnings.forEach((w) => console.warn(`[geo] ⚠ ${w}`));

  return async (request, env, ctx) => {
    const generated = geoRoute(config, request);
    if (generated) {
      // 既存の robots.txt などを黙って上書きしない
      const own = await Promise.resolve()
        .then(() => handler(request, env, ctx))
        .catch(() => null);
      if (own && isOwnFile(own)) return own;
      own?.body?.cancel();
      return generated;
    }
    const res = await handler(request, env, ctx);
    return injectHead(config, request, res);
  };
}

// 単体で使う場合（静的アセット + Workers）のデフォルト export 例:
// import config from "./geo.config.json";
// export default { fetch: withGeo(config, (req, env) => env.ASSETS.fetch(req)) };
