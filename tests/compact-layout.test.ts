import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cardStaysDark, contentFitsDisc, headerClearsDisc, labelClearsDisc } from "../src/shared/compact-layout";

const root = path.resolve(__dirname, "../..");

test("compact labels sit under the disc and the number stays inside it", () => {
  const disc = { top: 40, bottom: 120, height: 80 };
  assert.equal(labelClearsDisc(disc, { top: 124, bottom: 136, height: 12 }), true);
  assert.equal(labelClearsDisc(disc, { top: 96, bottom: 108, height: 12 }), false);
  assert.equal(labelClearsDisc(disc, { top: 0, bottom: 0, height: 0 }), true);
  assert.equal(contentFitsDisc(disc, { top: 58, bottom: 96, height: 38 }), true);
  assert.equal(contentFitsDisc(disc, { top: 30, bottom: 70, height: 40 }), false);
  const header = { top: 0, bottom: 28, height: 28 };
  assert.equal(headerClearsDisc(header, disc), true);
  assert.equal(headerClearsDisc(header, { top: 20, bottom: 100, height: 80 }), false);
});

test("a faded card on a light desktop stays near-black instead of turning grey", () => {
  assert.equal(cardStaysDark(7, 8, 10), true);
  assert.equal(cardStaysDark(18, 20, 24), true);
  assert.equal(cardStaysDark(196, 196, 196), false);
  assert.equal(cardStaysDark(120, 128, 132), false);
});

test("the compact card keeps an opaque dark plate and labels outside the ring center", () => {
  const html = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/renderer/styles.css"), "utf8");
  assert.match(html, /class="plate"/);
  assert.match(html, /fill="#07080a"/);
  assert.equal(html.includes('class="ring-icon"'), true);
  assert.equal(html.split('class="ring-icon"').length - 1, 3);
  const recovery = html.slice(html.indexOf('id="recovery"'), html.indexOf('id="strainGauge"'));
  const center = recovery.slice(recovery.indexOf('class="ring-center"'), recovery.indexOf("</span>\n          </span>"));
  assert.equal(center.includes('id="ringCaption"'), false);
  assert.match(css, /body\[data-density="widget"\] \.label,\s*body\[data-density="widget"\] \.ring-caption\s*\{[^}]*position:\s*static/s);
  assert.match(html, /id="maximizeBtn"/);
  assert.doesNotMatch(css, /body\[data-density="widget"\] \.header\s*\{[^}]*opacity:\s*0/s);
  assert.match(css, /body\[data-density="widget"\] \.header\s*\{[^}]*-webkit-app-region:\s*drag/s);
});
