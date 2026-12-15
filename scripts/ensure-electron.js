/**
 * npm ci sometimes finishes without the Electron binary.
 * Run the package's own downloader when dist/electron is missing.
 */
const fs = require("fs");
const path = require("path");

const electronDir = path.join(__dirname, "..", "node_modules", "electron");
const binaryName = process.platform === "win32" ? "electron.exe" : "electron";
const binary = path.join(electronDir, "dist", binaryName);
const installer = path.join(electronDir, "install.js");

if (!fs.existsSync(electronDir)) {
  console.error("Electron is not installed. Run npm ci again.");
  process.exit(1);
}

if (fs.existsSync(binary)) {
  process.exit(0);
}

if (!fs.existsSync(installer)) {
  console.error("The Electron package has no install.js, so the binary cannot be downloaded.");
  process.exit(1);
}

console.log("The Electron binary is missing. Downloading it now.");
require(installer);
