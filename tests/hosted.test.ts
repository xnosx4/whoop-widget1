import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_ID, WORKER_URL, readHostedConfig, shareAuthFields, workerOrigin } from "../src/shared/hosted";

test("the public client id is shipped and the worker URL is still a placeholder", () => {
  assert.equal(CLIENT_ID, "85253aa8-cddd-4010-ae62-ef4ea4640492");
  assert.equal(WORKER_URL, "https://YOUR_WORKER.workers.dev");
  assert.equal(readHostedConfig(), null);
  const withWorker = readHostedConfig(CLIENT_ID, "https://oauth.example.test/");
  assert.deepEqual(withWorker, { clientId: CLIENT_ID, workerUrl: "https://oauth.example.test" });
});

test("placeholders are not a live connection and a real origin is normalized", () => {
  assert.equal(readHostedConfig(), null);
  assert.equal(readHostedConfig("short", "https://oauth.example.test"), null);
  assert.equal(workerOrigin("http://oauth.example.test"), null);
  assert.equal(workerOrigin("https://oauth.example.test/exchange"), null);
  assert.equal(workerOrigin("https://user:pass@oauth.example.test"), null);
  const ready = readHostedConfig("public-client-id", "https://oauth.example.test/");
  assert.deepEqual(ready, { clientId: "public-client-id", workerUrl: "https://oauth.example.test" });
});

test("hosted share fields never include a saved client secret", () => {
  const hosted = shareAuthFields({
    authMode: "hosted",
    ownClientId: "personal-client",
    ownClientSecret: "super-secret-value",
    hosted: { clientId: "public-client-id", workerUrl: "https://oauth.example.test" },
  });
  assert.equal(hosted.clientSecret, "");
  assert.equal(hosted.clientId, "public-client-id");
  assert.equal(hosted.workerUrl, "https://oauth.example.test");
  assert.equal(hosted.authMode, "hosted");

  const unconfigured = shareAuthFields({
    authMode: "hosted",
    ownClientId: "personal-client",
    ownClientSecret: "super-secret-value",
    hosted: null,
  });
  assert.equal(unconfigured.clientSecret, "");
  assert.equal(unconfigured.workerUrl, "");

  const own = shareAuthFields({
    authMode: "own",
    ownClientId: "personal-client",
    ownClientSecret: "super-secret-value",
    hosted: { clientId: "public-client-id", workerUrl: "https://oauth.example.test" },
  });
  assert.equal(own.clientSecret, "super-secret-value");
  assert.equal(own.workerUrl, "");
  assert.equal(own.clientId, "personal-client");
});
