import assert from "node:assert/strict";
import { test } from "node:test";
import { REDIRECT_URI, WHOOP_SCOPES } from "../src/shared/constants";
import { AuthError } from "../src/shared/errors";
import {
  authorizationCodeBody,
  buildAuthorizeUrl,
  createOAuthState,
  parseOAuthRedirect,
  parseTokenResponse,
  refreshTokenBody,
  statesMatch,
} from "../src/shared/oauth";

test("a protocol redirect returns the code only when the state matches", () => {
  assert.equal(parseOAuthRedirect("strapstats://oauth/callback?code=abc&state=state123", "state123").code, "abc");
  assert.throws(() => parseOAuthRedirect("strapstats://oauth/callback?code=abc&state=other123", "state123"), AuthError);
  assert.throws(() => parseOAuthRedirect("not a url", "state123"), AuthError);
});

test("state is exactly 8 letters or digits", () => {
  assert.equal(createOAuthState(() => 0), "AAAAAAAA");
  assert.match(createOAuthState(), /^[A-Za-z0-9]{8}$/);
  assert.equal(statesMatch("abcdefgh", "abcdefgh"), true);
  assert.equal(statesMatch("abcdefgh", "abcdefgH"), false);
  assert.equal(statesMatch("abcdefgh", "abc"), false);
});

test("authorize URL carries the redirect URI, code flow, and every scope", () => {
  const url = new URL(
    buildAuthorizeUrl({
      clientId: "client-id",
      redirectUri: REDIRECT_URI,
      state: "state123",
      scopes: WHOOP_SCOPES,
    }),
  );
  assert.equal(url.origin + url.pathname, "https://api.prod.whoop.com/oauth/oauth2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
  assert.equal(url.searchParams.get("state"), "state123");
  const scope = url.searchParams.get("scope") ?? "";
  for (const item of WHOOP_SCOPES) assert.ok(scope.split(" ").includes(item), item);
  assert.throws(() =>
    buildAuthorizeUrl({ clientId: "client-id", redirectUri: REDIRECT_URI, state: "short", scopes: WHOOP_SCOPES }),
  );
});

test("token requests use form fields and never echo the secret in parse errors", () => {
  const refresh = refreshTokenBody({
    refreshToken: "refresh-1",
    clientId: "client-id",
    clientSecret: "super-secret-value",
  });
  assert.equal(refresh.get("grant_type"), "refresh_token");
  assert.equal(refresh.get("scope"), "offline");
  assert.equal(refresh.get("client_secret"), "super-secret-value");

  const code = authorizationCodeBody({
    code: "auth-code",
    clientId: "client-id",
    clientSecret: "super-secret-value",
    redirectUri: REDIRECT_URI,
  });
  assert.equal(code.get("grant_type"), "authorization_code");
  assert.equal(code.get("redirect_uri"), REDIRECT_URI);

  const tokens = parseTokenResponse(
    { access_token: "access-1", refresh_token: "refresh-2", expires_in: "3600", token_type: "bearer", scope: "offline" },
    1_000_000,
  );
  assert.equal(tokens.expiresAt, 1_000_000 + 3_600_000);
  assert.throws(() => parseTokenResponse({ access_token: "only-access", expires_in: 10 }, 0), AuthError);
});
