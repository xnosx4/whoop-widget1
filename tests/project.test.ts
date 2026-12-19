import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CHANNELS } from "../src/shared/channels";
import { ALLOWED_INTERVALS, REDIRECT_URI, WHOOP_SCOPES } from "../src/shared/constants";

const root = path.resolve(__dirname, "../..");

test("the README matches the redirect URI, scopes, and Windows commands", () => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const contributing = fs.readFileSync(path.join(root, "CONTRIBUTING.md"), "utf8");
  assert.ok(readme.includes(REDIRECT_URI));
  assert.ok(readme.includes("https://developer.whoop.com"));
  assert.ok(readme.includes("not affiliated"));
  assert.ok(contributing.includes("npm install"));
  assert.ok(contributing.includes("npm start"));
  assert.ok(contributing.includes("npm test"));
  assert.ok(contributing.includes("npm run typecheck"));
  assert.ok(contributing.includes("npm run package"));
  for (const scope of WHOOP_SCOPES) assert.ok(readme.includes(scope), scope);
});

test("the window, preload, and package scripts agree on the widget controls", () => {
  const html = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
  for (const minutes of ALLOWED_INTERVALS) assert.ok(html.includes(`value="${minutes}"`));
  assert.match(html, /styles\.css/);
  assert.match(html, /app\.js/);
  assert.match(html, /Connect account/);
  assert.match(html, /Strap Stats/);
  assert.match(html, /id="opacitySlider"/);
  assert.match(html, /Health Monitor/);
  assert.match(html, /Connect strap/);
  assert.match(html, /id="strapBattery"/);
  assert.match(html, /id="healthStrapBattery"/);
  assert.match(html, />—<\/span>/);
  assert.match(html, /Mini widget/);
  assert.doesNotMatch(html, /Live BPM overlay/);
  assert.match(html, /BPM pop-out/);
  assert.match(html, /Strain pop-out/);
  assert.match(html, /Steps pop-out/);
  assert.match(html, /id="stepsTile"/);
  assert.match(html, /since waking/);
  const stepsPop = fs.readFileSync(path.join(root, "src/renderer/steps-popout.html"), "utf8");
  const strainPop = fs.readFileSync(path.join(root, "src/renderer/strain-popout.html"), "utf8");
  assert.match(stepsPop, /class="strain-layout"/);
  assert.match(stepsPop, /class="disc"/);
  assert.match(stepsPop, /class="label"/);
  assert.match(stepsPop, /title="since waking"/);
  assert.doesNotMatch(stepsPop, /steps-hint/);
  assert.match(strainPop, /class="card"/);
  assert.match(fs.readFileSync(path.join(root, "src/renderer/popout.css"), "utf8"), /\.card\s*\{[^}]*width:\s*112px/s);
  assert.match(fs.readFileSync(path.join(root, "src/renderer/popout.css"), "utf8"), /\.card\s*\{[^}]*height:\s*112px/s);
  assert.match(html, /CommandOrControl\+Shift\+H/);
  assert.match(html, /data-edge="se"/);
  const mainIndex = fs.readFileSync(path.join(root, "src/main/index.ts"), "utf8");
  assert.match(mainIndex, /resizable: true/);
  assert.match(html, /id="setupGuide"/);
  assert.match(html, /developer\.whoop\.com/);
  assert.match(html, /strapstats:\/\/oauth\/callback/);
  assert.match(html, /Connect WHOOP/);
  assert.match(html, /Advanced: use my own WHOOP developer app/);

  const identity = fs.readFileSync(path.join(root, "store/identity.json"), "utf8");
  const submit = fs.readFileSync(path.join(root, "docs/store/SUBMIT.md"), "utf8");
  assert.match(identity, /obaidalshamsi\.strapstats/);
  assert.match(identity, /CN=3823642D-53B9-4164-9AD8-B59E7F2B0BF6/);
  assert.match(identity, /obaid alshamsi/);
  assert.match(submit, /https:\/\/widget-privacy\.apps\.grok\.bot/);
  assert.match(submit, /storedeveloper\.microsoft\.com/);
  assert.match(submit, /United Arab Emirates/);
  assert.match(html, /id="compactBtn"/);
  assert.match(html, />COPY</);
  assert.match(html, /Demo Mode/);
  assert.match(html, /Screensaver/);
  assert.match(html, /Lock screen/);
  assert.match(html, /Every desktop/);
  assert.match(html, /Fullscreen apps/);

  const preload = [
    fs.readFileSync(path.join(root, "src/main/preload.ts"), "utf8"),
    fs.readFileSync(path.join(root, "src/main/overlay-preload.ts"), "utf8"),
    fs.readFileSync(path.join(root, "src/main/popout-preload.ts"), "utf8"),
  ].join("\n");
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
  assert.match(pkg.scripts.postinstall, /ensure-electron/);
});

test("the lock screen package declares a small widget and the install script", () => {
  const manifest = fs.readFileSync(path.join(root, "widget/WhoopWidget.Provider/Package.appxmanifest"), "utf8");
  const program = fs.readFileSync(path.join(root, "widget/WhoopWidget.Provider/ComFactory.cs"), "utf8");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const contributing = fs.readFileSync(path.join(root, "CONTRIBUTING.md"), "utf8");
  const script = fs.readFileSync(path.join(root, "scripts/install-lockscreen-widget.ps1"), "utf8");
  assert.match(manifest, /<Size Name="small" \/>/);
  assert.match(manifest, /7B6E2A14-9C31-4F08-B5D2-1E8A6C4F90D3/);
  assert.match(program, /7B6E2A14-9C31-4F08-B5D2-1E8A6C4F90D3/);
  assert.match(contributing, /install-lockscreen-widget\.ps1/);
  assert.match(readme, /Add widget/);
  assert.match(readme, /Personalization/);
  assert.match(script, /Add-AppxPackage/);
  assert.match(script, /WhoopWidget\.Provider\.csproj/);
  assert.match(script, /nuget\.org/);
  assert.match(script, /WhoopWidget\*\.msix/);
  assert.match(script, /Skipping CurrentUser\\Root/);
  assert.match(manifest, /1\.2\.0\.0/);
  assert.match(script, /ForceUpdateFromAnyVersion/);
});
