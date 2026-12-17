// worker/src/index.ts
var TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
var ALLOWED_REDIRECTS = /* @__PURE__ */ new Set([
  "strapstats://oauth/callback",
  "http://localhost:8765/callback"
]);
var RATE_LIMIT = 30;
var RATE_WINDOW_MS = 6e4;
var MAX_BODY = 16384;
var hits = /* @__PURE__ */ new Map();
var index_default = {
  fetch(request, env) {
    return handleRequest(request, env);
  }
};
async function handleRequest(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "OPTIONS") {
    return noStore(new Response(null, { status: 204, headers: { Allow: "POST" } }));
  }
  if (path !== "/exchange" && path !== "/refresh") {
    return problem("not_found", 404);
  }
  if (request.method !== "POST") {
    return problem("method_not_allowed", 405, { Allow: "POST" });
  }
  if (limited(clientAddress(request), Date.now())) {
    return problem("rate_limited", 429, { "Retry-After": "60" });
  }
  const clientId = cleanEnv(env.WHOOP_CLIENT_ID);
  const clientSecret = cleanEnv(env.WHOOP_CLIENT_SECRET);
  if (!clientId || !clientSecret) return problem("server_not_configured", 500);
  let payload;
  try {
    payload = await readJson(request);
  } catch {
    return problem("invalid_request", 400);
  }
  if (!isRecord(payload)) return problem("invalid_request", 400);
  const form = new URLSearchParams();
  form.set("client_id", clientId);
  form.set("client_secret", clientSecret);
  if (path === "/exchange") {
    const code = cleanToken(payload.code, 2048);
    const redirectUri = typeof payload.redirect_uri === "string" ? payload.redirect_uri : "";
    if (!code || !ALLOWED_REDIRECTS.has(redirectUri)) return problem("invalid_request", 400);
    form.set("grant_type", "authorization_code");
    form.set("code", code);
    form.set("redirect_uri", redirectUri);
  } else {
    const refreshToken = cleanToken(payload.refresh_token, 8192);
    if (!refreshToken) return problem("invalid_request", 400);
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", refreshToken);
    form.set("scope", "offline");
  }
  let upstream;
  try {
    upstream = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "WHOOPWidget/1.1"
      },
      body: form,
      signal: AbortSignal.timeout(15e3)
    });
  } catch {
    return problem("bad_gateway", 502);
  }
  const text = await upstream.text();
  if (text.length > MAX_BODY || !looksLikeJson(text)) return problem("bad_gateway", 502);
  return noStore(
    new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    })
  );
}
function cleanEnv(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 500) return "";
  return trimmed;
}
function cleanToken(value, max) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) return "";
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return "";
  return trimmed;
}
async function readJson(request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY) throw new Error("too large");
  const type = request.headers.get("content-type") ?? "";
  if (type && !type.toLowerCase().includes("application/json")) throw new Error("type");
  const text = await request.text();
  if (text.length < 2 || text.length > MAX_BODY) throw new Error("size");
  return JSON.parse(text);
}
function limited(ip, now) {
  if (hits.size > 4e3) {
    for (const [key, bucket] of hits) {
      if (now - bucket.start >= RATE_WINDOW_MS) hits.delete(key);
    }
    if (hits.size > 4e3) hits.clear();
  }
  const current = hits.get(ip);
  if (!current || now - current.start >= RATE_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}
function clientAddress(request) {
  const forwarded = request.headers.get("CF-Connecting-IP") ?? "";
  const trimmed = forwarded.trim();
  if (trimmed.length > 0 && trimmed.length <= 80 && !/[\u0000-\u001F\u007F\s]/.test(trimmed)) return trimmed;
  return "unknown";
}
function looksLikeJson(text) {
  const trimmed = text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function problem(error, status, extra) {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return noStore(new Response(JSON.stringify({ error }), { status, headers }));
}
function noStore(response) {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
export {
  index_default as default,
  handleRequest
};
