import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { REDIRECT_URI, STORE_REDIRECT_URI, TOKEN_URL } from "../src/shared/constants";

const root = path.resolve(__dirname, "../..");
const pastePath = path.join(root, "worker", "dist-paste", "worker.js");

interface WorkerModule {
  handleRequest(request: Request, env: { WHOOP_CLIENT_ID?: string; WHOOP_CLIENT_SECRET?: string }, fetchImpl?: typeof fetch): Promise<Response>;
}

const importEsm = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<WorkerModule>;

async function loadWorker(): Promise<WorkerModule> {
  return importEsm(pathToFileURL(pastePath).href);
}

function tokenResponse(): Response {
  return new Response(
    JSON.stringify({ access_token: "access-1", refresh_token: "refresh-2", expires_in: 3600, token_type: "bearer", scope: "offline" }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

test("the paste file matches the worker source and contains no secret", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whoop-worker-"));
  const built = path.join(dir, "worker.js");
  try {
    execFileSync(process.execPath, [path.join(root, "scripts", "build-worker.js")], {
      cwd: root,
      env: { ...process.env, WORKER_OUT: built },
    });
    const paste = fs.readFileSync(pastePath, "utf8");
    assert.equal(paste, fs.readFileSync(built, "utf8"));
    assert.ok(paste.includes(TOKEN_URL));
    assert.ok(paste.includes(STORE_REDIRECT_URI));
    assert.ok(paste.includes(REDIRECT_URI));
    assert.equal(paste.includes("super-secret"), false);
    assert.equal(paste.includes("YOUR_WHOOP_CLIENT_ID"), false);
    assert.equal(/client_secret\s*[:=]\s*["'][^"']+["']/.test(paste), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("exchange and refresh forward to WHOOP and reject other redirects", async () => {
  const { handleRequest } = await loadWorker();
  const env = { WHOOP_CLIENT_ID: "public-client", WHOOP_CLIENT_SECRET: "super-secret-value" };
  let seen = "";
  const fetchImpl: typeof fetch = async (_input, init) => {
    seen = String(init?.body ?? "");
    return tokenResponse();
  };

  const exchanged = await handleRequest(
    new Request("https://oauth.example.test/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
      body: JSON.stringify({ code: "auth-code", redirect_uri: STORE_REDIRECT_URI }),
    }),
    env,
    fetchImpl,
  );
  assert.equal(exchanged.status, 200);
  const exchangedBody = (await exchanged.json()) as { access_token?: string; client_secret?: string };
  assert.equal(exchangedBody.access_token, "access-1");
  assert.equal(exchangedBody.client_secret, undefined);
  const forwarded = new URLSearchParams(seen);
  assert.equal(forwarded.get("grant_type"), "authorization_code");
  assert.equal(forwarded.get("code"), "auth-code");
  assert.equal(forwarded.get("redirect_uri"), STORE_REDIRECT_URI);
  assert.equal(forwarded.get("client_id"), "public-client");
  assert.equal(forwarded.get("client_secret"), "super-secret-value");
  assert.equal(exchanged.headers.get("access-control-allow-origin"), null);
  assert.equal(exchanged.headers.get("cache-control"), "no-store");

  const local = await handleRequest(
    new Request("https://oauth.example.test/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.11" },
      body: JSON.stringify({ refresh_token: "old-refresh" }),
    }),
    env,
    async (_input, init) => {
      seen = String(init?.body ?? "");
      return tokenResponse();
    },
  );
  assert.equal(local.status, 200);
  const refresh = new URLSearchParams(seen);
  assert.equal(refresh.get("grant_type"), "refresh_token");
  assert.equal(refresh.get("refresh_token"), "old-refresh");
  assert.equal(refresh.get("scope"), "offline");
  assert.equal(refresh.get("client_secret"), "super-secret-value");

  const rejected = await handleRequest(
    new Request("https://oauth.example.test/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.12" },
      body: JSON.stringify({ code: "auth-code", redirect_uri: "https://evil.example/callback" }),
    }),
    env,
    async () => {
      throw new Error("should not call WHOOP");
    },
  );
  assert.equal(rejected.status, 400);
  const localhost = await handleRequest(
    new Request("https://oauth.example.test/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.13" },
      body: JSON.stringify({ code: "auth-code", redirect_uri: REDIRECT_URI }),
    }),
    env,
    fetchImpl,
  );
  assert.equal(localhost.status, 200);

  const options = await handleRequest(new Request("https://oauth.example.test/exchange", { method: "OPTIONS" }), env, fetchImpl);
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), null);

  const missing = await handleRequest(
    new Request("https://oauth.example.test/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.14" },
      body: JSON.stringify({ refresh_token: "old-refresh" }),
    }),
    { WHOOP_CLIENT_ID: "public-client" },
    async () => {
      throw new Error("should not call WHOOP");
    },
  );
  assert.equal(missing.status, 500);
  assert.equal((await missing.text()).includes("super-secret"), false);
});

test("the worker rate limit answers 429 without storing anything", async () => {
  const { handleRequest } = await loadWorker();
  const env = { WHOOP_CLIENT_ID: "public-client", WHOOP_CLIENT_SECRET: "super-secret-value" };
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return tokenResponse();
  };
  let limited = 0;
  for (let index = 0; index < 31; index += 1) {
    const response = await handleRequest(
      new Request("https://oauth.example.test/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.50" },
        body: JSON.stringify({ refresh_token: "old-refresh" }),
      }),
      env,
      fetchImpl,
    );
    if (response.status === 429) limited += 1;
  }
  assert.equal(limited, 1);
  assert.equal(calls, 30);
});
