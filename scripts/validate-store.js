// Checks the Store identity, manifest capabilities, and tile sizes. Does not sign anything.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const identity = JSON.parse(fs.readFileSync(path.join(root, "store", "identity.json"), "utf8"));
assert.equal(identity.identityName, "obaidalshamsi.strapstats");
assert.equal(identity.publisher, "CN=3823642D-53B9-4164-9AD8-B59E7F2B0BF6");
assert.equal(identity.publisherDisplayName, "obaid alshamsi");
assert.equal(identity.displayName, "Strap Stats");
assert.ok(!String(identity.publisher).includes("REPLACE"));
assert.ok(!String(identity.identityName).includes("REPLACE"));

const manifest = fs.readFileSync(path.join(root, "build", "appx-manifest.xml"), "utf8");
for (const piece of ["runFullTrust", "internetClient", "bluetooth", "${identityName}", "${publisher}", "${displayName}"]) {
  assert.ok(manifest.includes(piece), piece);
}
const startup = fs.readFileSync(path.join(root, "build", "appx-startup.xml"), "utf8");
assert.ok(startup.includes("windows.startupTask"));
assert.ok(startup.includes("StrapStatsStartup"));

const sizes = {
  "Square44x44Logo.scale-100.png": [44, 44],
  "Square44x44Logo.scale-200.png": [88, 88],
  "Square44x44Logo.scale-400.png": [176, 176],
  "SmallTile.scale-100.png": [71, 71],
  "Square150x150Logo.scale-100.png": [150, 150],
  "Square150x150Logo.scale-200.png": [300, 300],
  "Wide310x150Logo.scale-100.png": [310, 150],
  "Wide310x150Logo.scale-200.png": [620, 300],
  "LargeTile.scale-100.png": [310, 310],
  "StoreLogo.scale-100.png": [50, 50],
  "StoreLogo.scale-200.png": [100, 100],
  "BadgeLogo.scale-100.png": [24, 24],
  "SplashScreen.scale-100.png": [620, 300],
};

function pngSize(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.readUInt32BE(0), 0x89504e47);
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

for (const [name, expected] of Object.entries(sizes)) {
  const file = path.join(root, "build", "appx", name);
  assert.deepEqual(pngSize(file), expected, name);
}

const packed = JSON.stringify(identity) + manifest + startup;
assert.equal(packed.toLowerCase().includes("client_secret"), false);
assert.equal(packed.includes("super-secret"), false);
console.log("Store manifest, identity, and tile sizes look valid.");
console.log("Windows App Certification Kit was not run here. It needs a Windows machine and an installed package.");
