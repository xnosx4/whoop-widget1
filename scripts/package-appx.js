// Builds an unsigned AppX/MSIX for Microsoft Store upload.
// Identity comes only from store/identity.json. The Store signs the package.
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const identity = JSON.parse(fs.readFileSync(path.join(root, "store", "identity.json"), "utf8"));
for (const key of ["identityName", "publisher", "publisherDisplayName", "displayName"]) {
  if (!identity[key] || String(identity[key]).startsWith("REPLACE_") || String(identity[key]).includes("REPLACE-WITH")) {
    console.error(`store/identity.json is missing a real ${key}.`);
    process.exit(1);
  }
}
if (process.platform !== "win32") {
  console.error("The AppX target needs Windows (makeappx). On this machine the manifest and assets are validated instead.");
  execSync("node scripts/validate-store.js", { cwd: root, stdio: "inherit" });
  process.exit(0);
}

const overlay = {
  extends: "electron-builder.yml",
  appx: {
    identityName: identity.identityName,
    publisher: identity.publisher,
    publisherDisplayName: identity.publisherDisplayName,
    displayName: identity.displayName,
    applicationId: identity.applicationId || "StrapStats",
  },
};
const overlayPath = path.join(root, "build", "store-appx.generated.json");
fs.mkdirSync(path.dirname(overlayPath), { recursive: true });
fs.writeFileSync(overlayPath, JSON.stringify(overlay));
execSync("npx electron-builder --win appx --x64 -c build/store-appx.generated.json", {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
});
