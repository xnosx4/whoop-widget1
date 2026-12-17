# Sign-in Worker

This Worker exchanges a WHOOP authorization code for tokens and refreshes those tokens. It holds the WHOOP client secret. It does not store codes, tokens, or scores.

The desktop app and the lock screen tile call it only during sign-in and refresh. WHOOP rotates the refresh token on each refresh, so those two callers already share a lock and do not refresh at the same time. The Worker itself keeps nothing.

There is no browser CORS policy on these routes. The app and the tile are not web pages. A website cannot call the Worker from another origin.

Rate limiting is a short in-memory cap (30 calls a minute per address, per Worker isolate). Isolates do not share that counter. It is a basic brake, not a global quota. That fits the Workers free tier, which has no shared counter unless you add another product.

## Values the owner sets

On the Worker, set both of these. Do not commit either value.

| Name | What it is |
| --- | --- |
| `WHOOP_CLIENT_ID` | `85253aa8-cddd-4010-ae62-ef4ea4640492` (public, same as `CLIENT_ID` in the app) |
| `WHOOP_CLIENT_SECRET` | Client secret. Store it as an encrypted Worker secret |

`WHOOP_CLIENT_SECRET` must be a secret, not a plain text variable in this repository.

The WHOOP app that owns that id must allow both redirect URIs, exactly:

```text
strapstats://oauth/callback
http://localhost:8765/callback
```

Enable the scopes the app requests, including `offline`, or WHOOP will not return a refresh token.

## Paste into the Cloudflare dashboard

1. In the Cloudflare dashboard, create a Worker.
2. Open the code editor. The script should be an ES module (`export default`).
3. Replace the whole script with the contents of `dist-paste/worker.js` in this folder. That file is one self-contained script.
4. Deploy.
5. Open **Settings**, then **Variables and Secrets**.
6. Add `WHOOP_CLIENT_ID`. The id is public, so a plain variable is enough.
7. Add `WHOOP_CLIENT_SECRET` as a **Secret** (encrypt it).
8. Copy the Worker URL, for example `https://strap-stats-oauth.<account>.workers.dev`. No path and no trailing slash.

`CLIENT_ID` and `WORKER_URL` in `src/shared/hosted.ts` are already set. `WORKER_URL` is `https://strap-stats-oauth.ob4yd-alshamsii.workers.dev`. Do not put the secret in `hosted.ts`. The WHOOP app already allows `strapstats://oauth/callback`. Sign-in still needs `WHOOP_CLIENT_SECRET` on the Worker.

## Deploy with Wrangler

From this folder, with Wrangler logged in:

```text
npx wrangler secret put WHOOP_CLIENT_ID
npx wrangler secret put WHOOP_CLIENT_SECRET
npx wrangler deploy
```

`wrangler.toml` points at `dist-paste/worker.js`. After you change `src/index.ts`, rebuild the paste file from the repo root:

```text
npm run build:worker
```

## Routes

`POST /exchange` with JSON `{ "code", "redirect_uri" }`.

`POST /refresh` with JSON `{ "refresh_token" }`.

Both return WHOOP's token JSON. `redirect_uri` must be one of the two addresses above.
