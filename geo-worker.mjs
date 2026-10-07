// Cloudflare Workers 用 GEO ミドルウェア
// - /robots.txt, /llms.txt, /sitemap.xml を設定から配信
// - HTML レスポンスの <head> にメタタグ・OGP・JSON-LD を自動注入（HTMLRewriter）
//
// 使い方（既存 Worker に組み込む）:
//   import config from "./geo.config.json";
//   import { withGeo } from "./geo-worker.mjs";
//   export default { fetch: withGeo(config, yourExistingFetch) };
import { buildRobots, buildLlms, buildSitemap, buildHead } from "./geo-lib.mjs";

const TEXT = "text/plain; charset=utf-8";
const CACHE = "public, max-age=3600";

export function geoRoute(config, request) {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  switch (pathname) {
    case "/robots.txt":
      return new Response(buildRobots(config), { headers: { "content-type": TEXT, "cache-control": CACHE } });
    case "/llms.txt":
      return new Response(buildLlms(config), { headers: { "content-type": TEXT, "cache-control": CACHE } });
    case "/sitemap.xml":
      return new Response(buildSitemap(config), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": CACHE },
      });
    default:
      return null;
  }
}

export function injectHead(config, request, response) {
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;
  const { pathname } = new URL(request.url);
  // 設定に無いページ（アプリ本体など）には注入しない
  if (!config.pages.some((p) => p.path === pathname)) return response;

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
  return async (request, env, ctx) => {
    const hit = geoRoute(config, request);
    if (hit) return hit;
    const res = await handler(request, env, ctx);
    return injectHead(config, request, res);
  };
}

// 単体で使う場合（静的アセット + Workers）のデフォルト export 例:
// import config from "./geo.config.json";
// export default { fetch: withGeo(config, (req, env) => env.ASSETS.fetch(req)) };
