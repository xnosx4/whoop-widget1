import assert from "node:assert/strict";
import { test } from "node:test";
import { API_BASE, TOKEN_URL } from "../src/shared/constants";
import { AuthError } from "../src/shared/errors";
import { MemoryTokenRepository } from "../src/main/memory-stores";
import { WhoopClient } from "../src/main/whoop-client";
import { WhoopSession } from "../src/main/whoop-session";
import type { TokenSet } from "../src/shared/types";

const NOW = 1_000_000;

function savedToken(overrides: Partial<TokenSet> = {}): TokenSet {
  return {
    accessToken: "old-access",
    refreshToken: "old-refresh",
    expiresAt: NOW + 10 * 60_000,
    scope: "offline",
    tokenType: "bearer",
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("a fresh access token is reused and a near-expiry token refreshes once", async () => {
  const tokens = new MemoryTokenRepository();
  await tokens.save(savedToken());
  let calls = 0;
  const session = new WhoopSession({
    tokens,
    credentials: async () => ({ clientId: "client-id", clientSecret: "super-secret-value" }),
    now: () => NOW,
    fetchImpl: async () => {
      calls += 1;
      return json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600 });
    },
  });

  assert.equal(await session.getAccessToken(), "old-access");
  assert.equal(calls, 0);

  await tokens.save(savedToken({ expiresAt: NOW + 30_000 }));
  let body = "";
  const refreshing = new WhoopSession({
    tokens,
    credentials: async () => ({ clientId: "client-id", clientSecret: "super-secret-value" }),
    now: () => NOW,
    fetchImpl: async (_input, init) => {
      calls += 1;
      body = String(init?.body ?? "");
      await new Promise((resolve) => setTimeout(resolve, 20));
      return json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600, scope: "offline" });
    },
  });

  const [first, second] = await Promise.all([refreshing.getAccessToken(), refreshing.getAccessToken()]);
  assert.equal(first, "new-access");
  assert.equal(second, "new-access");
  assert.equal(calls, 1);
  assert.equal(await tokens.load().then((value) => value?.refreshToken), "new-refresh");
  const params = new URLSearchParams(body);
  assert.equal(params.get("grant_type"), "refresh_token");
  assert.equal(params.get("client_secret"), "super-secret-value");
  assert.equal(params.get("scope"), "offline");
});

test("invalid grant clears tokens without returning the secret", async () => {
  const tokens = new MemoryTokenRepository();
  await tokens.save(savedToken({ expiresAt: 0 }));
  const session = new WhoopSession({
    tokens,
    credentials: async () => ({ clientId: "client-id", clientSecret: "super-secret-value" }),
    now: () => NOW,
    fetchImpl: async () => json({ error: "invalid_grant", error_description: "super-secret-value" }, 400),
  });

  await assert.rejects(session.getAccessToken(), (error: unknown) => {
    assert.ok(error instanceof AuthError);
    assert.equal(error.message.includes("super-secret-value"), false);
    return true;
  });
  assert.equal(await tokens.load(), null);
});

test("disconnect clears tokens when revoke fails", async () => {
  const tokens = new MemoryTokenRepository();
  await tokens.save(savedToken());
  const session = new WhoopSession({
    tokens,
    credentials: async () => ({ clientId: "client-id", clientSecret: "super-secret-value" }),
    now: () => NOW,
    fetchImpl: async (input) => {
      assert.equal(String(input), `${API_BASE}/v2/user/access`);
      throw new Error("offline");
    },
  });
  await session.disconnect();
  assert.equal(await tokens.load(), null);
});

test("a 401 refreshes once and retries with the new access token", async () => {
  const headers: string[] = [];
  let refreshed = false;
  const client = new WhoopClient(
    {
      async getAccessToken() {
        return refreshed ? "new" : "old";
      },
      async forceRefresh() {
        refreshed = true;
      },
    },
    async (input, init) => {
      const url = String(input);
      if (url === TOKEN_URL) return json({});
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      if (url.endsWith("/v2/cycle?limit=1")) {
        headers.push(auth);
        if (headers.length === 1) return new Response("", { status: 401 });
        return json({
          records: [{ id: 1, score_state: "SCORED", score: { strain: 8, kilojoule: 4184 } }],
        });
      }
      if (url.endsWith("/v2/recovery?limit=1")) {
        return json({
          records: [{ cycle_id: 1, score_state: "SCORED", score: { recovery_score: 70, hrv_rmssd_milli: 55, resting_heart_rate: 50 } }],
        });
      }
      if (url.includes("/v2/activity/sleep")) return json({ records: [] });
      if (url.endsWith("/v2/user/profile/basic")) return json({ first_name: "John", last_name: "Smith", user_id: 1, email: "j@example.com" });
      return new Response("missing", { status: 404 });
    },
  );

  const metrics = await client.loadMetrics();
  assert.deepEqual(headers, ["Bearer old", "Bearer new"]);
  assert.equal(metrics.recovery, 70);
  assert.equal(metrics.strain, 8);
  assert.equal(metrics.calories, 1000);
  assert.equal(metrics.profileName, "John");
});
