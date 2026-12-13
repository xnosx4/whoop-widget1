import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { listenForCallback, isLoopback } from "../src/main/callback-server";

test("loopback addresses are the only ones accepted", () => {
  assert.equal(isLoopback("127.0.0.1"), true);
  assert.equal(isLoopback("::1"), true);
  assert.equal(isLoopback("::ffff:127.0.0.1"), true);
  assert.equal(isLoopback("10.0.0.8"), false);
  assert.equal(isLoopback(undefined), false);
});

async function get(url: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
      })
      .on("error", reject);
  });
}

test("the callback accepts a matching state and does not echo the code", async () => {
  const wait = await listenForCallback({ port: 0, expectedState: "abcdefgh", timeoutMs: 2000, bindIpv6: false });
  const missing = await get(`http://127.0.0.1:${wait.port}/nope`);
  assert.equal(missing.status, 404);

  const response = await get(`http://127.0.0.1:${wait.port}/callback?code=splinter-code&state=abcdefgh`);
  assert.equal(response.status, 200);
  assert.equal(response.text.includes("splinter-code"), false);
  assert.match(response.text, /connected/i);
  assert.deepEqual(await wait.result, { code: "splinter-code" });
});

test("a mismatched state, denied access, and a busy port are rejected", async () => {
  const mismatch = await listenForCallback({ port: 0, expectedState: "abcdefgh", timeoutMs: 2000, bindIpv6: false });
  const mismatchResult = assert.rejects(mismatch.result, /security check/i);
  const response = await get(`http://127.0.0.1:${mismatch.port}/callback?code=splinter-code&state=zzzzzzzz`);
  assert.equal(response.status, 400);
  assert.equal(response.text.includes("splinter-code"), false);
  assert.equal(response.text.includes("zzzzzzzz"), false);
  await mismatchResult;

  const denied = await listenForCallback({ port: 0, expectedState: "abcdefgh", timeoutMs: 2000, bindIpv6: false });
  const deniedResult = assert.rejects(denied.result, /did not grant access/i);
  const deniedBody = await get(`http://127.0.0.1:${denied.port}/callback?error=access_denied&state=abcdefgh`);
  assert.equal(deniedBody.status, 400);
  assert.equal(deniedBody.text.includes("access_denied"), false);
  await deniedResult;

  const timed = await listenForCallback({ port: 0, expectedState: "abcdefgh", timeoutMs: 40, bindIpv6: false });
  await assert.rejects(timed.result, /timed out/i);

  const blocker = http.createServer((_req, res) => {
    res.end("no");
  });
  await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", () => resolve()));
  const address = blocker.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    await assert.rejects(listenForCallback({ port, expectedState: "abcdefgh", timeoutMs: 1000, bindIpv6: false }), /already in use/i);
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }
});
