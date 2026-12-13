import assert from "node:assert/strict";
import { test } from "node:test";
import { presenceLevel } from "../src/shared/presence";

test("show-on stacking uses the screensaver band only when it has to", () => {
  assert.deepEqual(presenceLevel({ alwaysOnTop: false, aboveFullscreen: false, showOnScreensaver: false }), {
    onTop: false,
    level: "floating",
  });
  assert.deepEqual(presenceLevel({ alwaysOnTop: true, aboveFullscreen: false, showOnScreensaver: false }), {
    onTop: true,
    level: "floating",
  });
  assert.deepEqual(presenceLevel({ alwaysOnTop: false, aboveFullscreen: true, showOnScreensaver: false }), {
    onTop: true,
    level: "screen-saver",
  });
  assert.deepEqual(presenceLevel({ alwaysOnTop: false, aboveFullscreen: false, showOnScreensaver: true }), {
    onTop: true,
    level: "screen-saver",
  });
});