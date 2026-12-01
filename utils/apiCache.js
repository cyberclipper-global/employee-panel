// Short-lived memory cache for the panel's own read-only API calls.
//
// Opening a page you saw a moment ago shows its data at once instead of
// waiting for the server again:
//  * GET /api/... answers (status 200, JSON) are kept in memory for 30 s and
//    identical requests in flight are shared.
//  * Any save/change (POST, PUT, PATCH, DELETE to /api/...) clears the whole
//    cache, so your own changes always show straight away.
//  * Sign-in, password vault, tokens, downloads, previews, uploads, media
//    and webhooks are never cached. Nothing is written to disk; a reload
//    starts empty.
const TTL_MS = 30 * 1000;
const MAX_ENTRIES = 200;
const SKIP = /^\/api\/(auth|vault|public|cron|webhooks?)(\/|$)|token|session|secret|password|preview|generate|download|upload|media|cloudinary|login|logout|verify|unsubscribe/i;

const cache = new Map(); // url -> { at, status, statusText, headers, body }
const inflight = new Map(); // url -> Promise<entry|null>

function apiPath(input) {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    if (!raw) return null;
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin || !u.pathname.startsWith("/api/")) return null;
    return u;
  } catch {
    return null;
  }
}

const toResponse = (e) => new Response(e.body, { status: e.status, statusText: e.statusText, headers: e.headers });

export function clearApiCache() {
  cache.clear();
  inflight.clear();
}

export function installApiCache() {
  if (typeof window === "undefined" || window.__ccApiCache) return;
  window.__ccApiCache = true;
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const u = apiPath(input);
    const method = String(init.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
    if (!u) return realFetch(input, init);
    if (method !== "GET" && method !== "HEAD") {
      clearApiCache();
      return realFetch(input, init);
    }
    if (method === "HEAD" || SKIP.test(u.pathname)) return realFetch(input, init);

    const key = u.pathname + u.search;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return toResponse(hit);
    if (inflight.has(key)) {
      const shared = await inflight.get(key);
      if (shared) return toResponse(shared);
      return realFetch(input, init);
    }

    let resolveShared;
    inflight.set(key, new Promise((r) => { resolveShared = r; }));
    try {
      const res = await realFetch(input, init);
      let entry = null;
      const type = res.headers.get("content-type") || "";
      if (res.status === 200 && type.includes("application/json")) {
        const body = await res.clone().text();
        entry = { at: Date.now(), status: res.status, statusText: res.statusText, headers: [["content-type", type]], body };
        cache.set(key, entry);
        if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
      }
      resolveShared(entry);
      return res;
    } catch (err) {
      resolveShared(null);
      throw err;
    } finally {
      inflight.delete(key);
    }
  };
}
