import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CHANNELS } from "../src/shared/channels";
import { ALLOWED_INTERVALS, REDIRECT_URI, WHOOP_SCOPES } from "../src/shared/constants";

const root = path.resolve(__dirname, "../..");

test("the README matches the redirect URI, scopes, and Windows commands", () => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.ok(readme.includes(REDIRECT_URI));
  assert.ok(readme.includes("https://developer.whoop.com"));
  assert.ok(readme.includes("npm install"));
  assert.ok(readme.includes("npm start"));
  assert.ok(readme.includes("npm test"));
  assert.ok(readme.includes("npm run typecheck"));
  assert.ok(readme.includes("npm run package"));
  for (const scope of WHOOP_SCOPES) assert.ok(readme.includes(scope), scope);
});

test("the window, preload, and package scripts agree on the widget controls", () => {
  const html = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
  for (const minutes of ALLOWED_INTERVALS) assert.ok(html.includes(`value="${minutes}"`));
  assert.match(html, /styles\.css/);
  assert.match(html, /app\.js/);
  assert.match(html, /Connect WHOOP/);
  assert.match(html, /id="compactBtn"/);
  assert.match(html, />COPY</);
  assert.match(html, /Demo Mode/);
  assert.match(html, /Screensaver/);
  assert.match(html, /Lock screen/);
  assert.match(html, /Every desktop/);
  assert.match(html, /Fullscreen apps/);

  const preload = fs.readFileSync(path.join(root, "src/main/preload.ts"), "utf8");
  for (const key of Object.keys(CHANNELS)) {
    assert.ok(preload.includes(`CHANNELS.${key}`), key);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
    main: string;
  };
  assert.equal(pkg.main, "dist/main/index.js");
  assert.match(pkg.scripts.start, /electron/);
  assert.match(pkg.scripts.package, /electron-builder/);
  assert.match(pkg.scripts.test, /node --test/);
  assert.match(pkg.scripts.typecheck, /tsc/);
});
