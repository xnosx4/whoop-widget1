# Contributing

This is an unofficial desktop widget. It is not affiliated with WHOOP.

## Setup

1. Install Node.js 20 or newer.
2. Clone the repository and install dependencies:

```powershell
npm install
npm start
```

3. Check your change:

```powershell
npm test
npm run typecheck
```

## What to change

- Widget layout and behavior live in `src/renderer`.
- WHOOP requests, sign-in, and the tray live in `src/main`.
- Score colors, formatting, and API mapping live in `src/shared`. Add or update a test in `tests/` when you change those.

## Secrets

Do not commit a WHOOP client id, client secret, access token, or refresh token. People enter those in the widget on their own PC.

## Pull requests

Open a pull request against `main` with a short description of what changed and how you tested it.
