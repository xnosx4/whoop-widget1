import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { floatingCloseClearsEnabled, floatingCloseShouldStayOpen } from "../src/shared/floating-close";

test("quitting does not clear pop-out visibility", () => {
  assert.equal(floatingCloseClearsEnabled(true), false);
  assert.equal(floatingCloseClearsEnabled(false), false);
  assert.equal(floatingCloseShouldStayOpen(true), false);
  assert.equal(floatingCloseShouldStayOpen(false), true);
});

test("the AppX build extends the desktop package config", () => {
  const root = path.resolve(__dirname, "../..");
  const script = fs.readFileSync(path.join(root, "scripts/package-appx.js"), "utf8");
  assert.match(script, /extends:\s*"electron-builder\.yml"/);
});

test("the Store identity, manifest, and tiles validate", () => {
  const root = path.resolve(__dirname, "../..");
  const output = execFileSync(process.execPath, ["scripts/validate-store.js"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.match(output, /look valid/);
});
