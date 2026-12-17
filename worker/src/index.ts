/**
 * Strap Stats sign-in helper.
 * Exchanges a WHOOP authorization code and refreshes tokens.
 * The client secret stays in this Worker's environment. Nothing is stored.
 *
 * Paste worker/dist-paste/worker.js into the Cloudflare dashboard, or deploy with wrangler.
 * Set WHOOP_CLIENT_ID and WHOOP_CLIENT_SECRET on the Worker. Do not put the secret in the repo.
 */
export interface WorkerEnv {
  WHOOP_CLIENT_ID?: string;
  WHOOP_CLIENT_SECRET?: string;
}

const TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
const ALLOWED_REDIRECTS = new Set([
  "strapstats://oauth/callback",
  "http://localhost:8765/callback",
]);
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const MAX_BODY = 16_384;

const hits = new Map<string, { start: number; count: number }>();

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};

export async function handleRequest(request: Request, env: WorkerEnv, fetchImpl: typeof fetch = fetch): Promise<Response> {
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

  let payload: unknown;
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

  let upstream: Response;
  try {
    upstream = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "WHOOPWidget/1.1",
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return problem("bad_gateway", 502);
  }

  const text = await upstream.text();
  if (text.length > MAX_BODY || !looksLikeJson(text)) return problem("bad_gateway", 502);
  return noStore(
    new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    }),
  );
}

function cleanEnv(value: string | undefined): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 500) return "";
  return trimmed;
}

function cleanToken(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) return "";
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return "";
  return trimmed;
}

async function readJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY) throw new Error("too large");
  const type = request.headers.get("content-type") ?? "";
  if (type && !type.toLowerCase().includes("application/json")) throw new Error("type");
  const text = await request.text();
  if (text.length < 2 || text.length > MAX_BODY) throw new Error("size");
  return JSON.parse(text) as unknown;
}

function limited(ip: string, now: number): boolean {
  if (hits.size > 4000) {
    for (const [key, bucket] of hits) {
      if (now - bucket.start >= RATE_WINDOW_MS) hits.delete(key);
    }
    if (hits.size > 4000) hits.clear();
  }
  const current = hits.get(ip);
  if (!current || now - current.start >= RATE_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

function clientAddress(request: Request): string {
  const forwarded = request.headers.get("CF-Connecting-IP") ?? "";
  const trimmed = forwarded.trim();
  if (trimmed.length > 0 && trimmed.length <= 80 && !/[\u0000-\u001F\u007F\s]/.test(trimmed)) return trimmed;
  return "unknown";
}

function looksLikeJson(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function problem(error: string, status: number, extra?: Record<string, string>): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return noStore(new Response(JSON.stringify({ error }), { status, headers }));
}

function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
