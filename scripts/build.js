// Compiles the main process, bundles the preload and widget UI, then copies HTML, CSS, fonts, and icons.
const { execSync } = require("child_process");
const { copyStatic } = require("./copy-static");

function run(command) {
  execSync(command, { stdio: "inherit" });
}

run("npx --no-install tsc -p tsconfig.build.json");
run(
  "npx --no-install esbuild src/main/preload.ts --bundle --outfile=dist/main/preload.js --format=cjs --platform=node --external:electron --target=es2022 --sourcemap",
);
run(
  "npx --no-install esbuild src/main/overlay-preload.ts --bundle --outfile=dist/main/overlay-preload.js --format=cjs --platform=node --external:electron --target=es2022 --sourcemap",
);
run(
  "npx --no-install esbuild src/main/popout-preload.ts --bundle --outfile=dist/main/popout-preload.js --format=cjs --platform=node --external:electron --target=es2022 --sourcemap",
);
run(
  "npx --no-install esbuild src/renderer/overlay.ts --bundle --outfile=dist/renderer/overlay.js --format=iife --platform=browser --target=es2022 --sourcemap",
);
run(
  "npx --no-install esbuild src/renderer/popout.ts --bundle --outfile=dist/renderer/popout.js --format=iife --platform=browser --target=es2022 --sourcemap",
);
run(
  "npx --no-install esbuild src/renderer/app.ts --bundle --outfile=dist/renderer/app.js --format=iife --platform=browser --target=es2022 --sourcemap",
);
copyStatic();
