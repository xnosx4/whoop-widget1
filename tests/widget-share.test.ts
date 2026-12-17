import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Protector } from "../src/main/dpapi";
import { MemoryTokenRepository } from "../src/main/memory-stores";
import { createSyncingTokenRepository, createWidgetShare } from "../src/main/widget-share-store";
import { DEMO_METRICS } from "../src/shared/dashboard";
import {
  SHARE_LOCK_STALE_MS,
  decodeShareBlob,
  encodeShareBlob,
  parseShareJson,
  serializeShare,
  type WidgetShareDocument,
} from "../src/shared/widget-share";
import type { TokenSet } from "../src/shared/types";

const NOW = Date.parse("2026-04-02T12:00:00.000Z");

function protector(): Protector {
  return {
    async protect(plain) {
      return Buffer.concat([Buffer.from([1]), plain]);
    },
    async unprotect(blob) {
      if (blob[0] !== 1) throw new Error("bad share");
      return Buffer.from(blob.subarray(1));
    },
  };
}

function tokens(refresh = "refresh-1"): TokenSet {
  return {
    accessToken: "access",
    refreshToken: refresh,
    expiresAt: NOW + 60_000,
    scope: "offline",
    tokenType: "bearer",
  };
}

test("the share header and JSON match the lock screen provider", () => {
  const encoded = encodeShareBlob(Buffer.from([9, 8, 7]));
  assert.equal(encoded.subarray(0, 4).toString("utf8"), "WWSH");
  assert.equal(encoded[4], 1);
  assert.deepEqual([...decodeShareBlob(encoded)!], [9, 8, 7]);
  const doc: WidgetShareDocument = {
    version: 1,
    writtenAt: "2026-04-02T12:00:00.000Z",
    tokenGeneration: 3,
    clientId: "client-id",
    clientSecret: "super-secret-value",
    authMode: "own",
    workerUrl: "",
    demoMode: false,
    refreshIntervalMinutes: 15,
    tokens: tokens(),
    cache: { updatedAt: "2026-04-02T11:00:00.000Z", metrics: { ...DEMO_METRICS, recovery: 44, profileName: "Jo hn" } },
  };
  const parsed = parseShareJson(serializeShare(doc));
  assert.equal(parsed?.tokens?.refreshToken, "refresh-1");
  assert.equal(parsed?.cache?.metrics.recovery, 44);
  assert.equal(parsed?.clientSecret, "super-secret-value");
  assert.equal(parsed?.authMode, "own");
  assert.equal(SHARE_LOCK_STALE_MS, 120_000);
  const legacy = parseShareJson(
    '{"version":1,"writtenAt":"2026-04-02T12:00:00.000Z","tokenGeneration":2,"clientId":"client-id","clientSecret":"super-secret-value","demoMode":false,"refreshIntervalMinutes":15,"tokens":null,"cache":null}',
  );
  assert.equal(legacy?.authMode, "own");
  assert.equal(legacy?.clientSecret, "super-secret-value");
  assert.equal(legacy?.workerUrl, "");
  const hosted = parseShareJson(
    '{"version":1,"writtenAt":"2026-04-02T12:00:00.000Z","tokenGeneration":2,"clientId":"public-client","clientSecret":"super-secret-value","authMode":"hosted","workerUrl":"https://oauth.example.test/","demoMode":false,"refreshIntervalMinutes":15,"tokens":null,"cache":null}',
  );
  assert.equal(hosted?.authMode, "hosted");
  assert.equal(hosted?.clientSecret, "");
  assert.equal(hosted?.workerUrl, "https://oauth.example.test");
  assert.equal(serializeShare({ ...doc, authMode: "hosted", clientSecret: "super-secret-value", workerUrl: "https://oauth.example.test" }).includes("super-secret-value"), false);
  assert.equal(parseShareJson('{"version":2}'), null);
});

test("the newer token generation wins and a clear removes it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whoop-share-"));
  try {
    const share = createWidgetShare({ directory: dir, protector: protector(), now: () => NOW });
    const inner = new MemoryTokenRepository();
    await inner.save(tokens("local"));
    const repo = createSyncingTokenRepository({
      inner,
      share,
      generationFile: path.join(dir, "secrets", "token-generation.json"),
      now: () => NOW,
    });
    assert.equal((await repo.load())?.refreshToken, "local");
    assert.equal((await share.read())?.tokenGeneration, 1);

    await share.update((current) => ({
      ...current,
      tokens: tokens("provider"),
      tokenGeneration: 5,
      writtenAt: "2026-04-02T12:05:00.000Z",
    }));
    assert.equal((await repo.load())?.refreshToken, "provider");

    await repo.save(tokens("desktop"));
    const saved = await share.read();
    assert.equal(saved?.tokens?.refreshToken, "desktop");
    assert.equal(saved?.tokenGeneration, 6);

    await repo.clear();
    const cleared = await share.read();
    assert.equal(cleared?.tokens, null);
    assert.equal(cleared?.tokenGeneration, 7);
    assert.equal(await repo.load(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the file lock is reentrant and does not overlap callers", { timeout: 5_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whoop-lock-"));
  try {
    const share = createWidgetShare({ directory: dir, protector: protector(), now: () => NOW });
    let inside = 0;
    let max = 0;
    await share.exclusive(async () => {
      inside += 1;
      await share.exclusive(async () => {
        inside += 1;
        max = Math.max(max, inside);
        inside -= 1;
      });
      inside -= 1;
    });
    assert.equal(max, 2);
    max = 0;
    inside = 0;
    await Promise.all(
      [0, 1].map(() =>
        share.exclusive(async () => {
          inside += 1;
          max = Math.max(max, inside);
          await new Promise((resolve) => setTimeout(resolve, 30));
          inside -= 1;
        }),
      ),
    );
    assert.equal(max, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
