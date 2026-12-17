# Contributing

This is an unofficial desktop widget. It is not affiliated with WHOOP.

## Setup

1. Install Node.js 20 or newer, and the .NET 8 SDK if you are changing the lock screen package.
2. Clone the repository and install dependencies:

```powershell
npm install
npm start
```

`npm install` runs `scripts/ensure-electron.js` if the Electron binary is missing from `node_modules/electron/dist`. That happens on some `npm ci` runs. Run `node scripts/ensure-electron.js` again if `electron.exe` is still absent.

3. Check your change:

```powershell
npm test
npm run typecheck
npm run package
```

`npm run package` writes `Strap-Stats-Setup-1.1.0.exe` and a portable exe into `release/`. On Windows, stage the lock screen package first so the setup program can register it:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-lockscreen-widget.ps1 -StageOnly
npm run package
```

Without `-StageOnly`, that script also installs the package on the PC you are using. People who install a release do not run it.

## Releases

Push a GitHub Release to run `.github/workflows/release.yml`. The workflow builds the Windows installer and attaches it to the release. If the repository secrets `WHOOP_CERT_BASE64` and `WHOOP_CERT_PASSWORD` are set, it signs the lock screen package with that certificate. If they are not set, that signing step is skipped and the package is signed with the development certificate so Windows can still install it. See `docs/SIGNING.md`.

## What to change

- Widget layout and behavior live in `src/renderer`.
- WHOOP requests, sign-in, and the tray live in `src/main`.
- Score colors, formatting, and API mapping live in `src/shared`. Add or update a test in `tests/` when you change those.

## Secrets

Do not commit a WHOOP client secret, access token, or refresh token. The public client id is already in `src/shared/hosted.ts`. `WORKER_URL` in that file is still a placeholder. The client secret is only the Worker secret `WHOOP_CLIENT_SECRET`. People who use Advanced still type their own id and secret on their PC. `npm run build:worker` rewrites `worker/dist-paste/worker.js` after a Worker change. That paste file is what you commit.

## Pull requests

Open a pull request against `main` with a short description of what changed and how you tested it.
