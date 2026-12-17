const fs = require("fs");
const path = require("path");

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyStatic() {
  const root = path.join(__dirname, "..");
  copyFile(path.join(root, "src/renderer/index.html"), path.join(root, "dist/renderer/index.html"));
  copyFile(path.join(root, "src/renderer/styles.css"), path.join(root, "dist/renderer/styles.css"));
  copyFile(path.join(root, "src/renderer/overlay.html"), path.join(root, "dist/renderer/overlay.html"));
  copyFile(path.join(root, "src/renderer/overlay.css"), path.join(root, "dist/renderer/overlay.css"));
  copyFile(path.join(root, "src/renderer/popout.css"), path.join(root, "dist/renderer/popout.css"));
  copyFile(path.join(root, "src/renderer/bpm-popout.html"), path.join(root, "dist/renderer/bpm-popout.html"));
  copyFile(path.join(root, "src/renderer/strain-popout.html"), path.join(root, "dist/renderer/strain-popout.html"));
  copyFile(path.join(root, "src/renderer/steps-popout.html"), path.join(root, "dist/renderer/steps-popout.html"));
  copyFile(path.join(root, "assets/icon.png"), path.join(root, "dist/assets/icon.png"));
  copyFile(path.join(root, "assets/tray.png"), path.join(root, "dist/assets/tray.png"));

  const filesDir = path.join(root, "node_modules", "@fontsource", "inter", "files");
  const weights = [400, 500, 600];
  const destDir = path.join(root, "dist/renderer/fonts");
  for (const weight of weights) {
    const name = `inter-latin-${weight}-normal.woff2`;
    const from = path.join(filesDir, name);
    if (!fs.existsSync(from)) {
      throw new Error(`Could not find ${name} to bundle with the widget.`);
    }
    copyFile(from, path.join(destDir, name));
  }
}

module.exports = { copyStatic };

if (require.main === module) {
  copyStatic();
}
