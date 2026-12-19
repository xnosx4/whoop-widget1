# Strap Stats

An unofficial Windows app for today's recovery, day strain, and sleep. It works with a WHOOP account. It is not affiliated with, endorsed by, or supported by WHOOP.

The app is a small window that stays on the taskbar. Minimize, and the window's close button, both minimize it. Quit is Ctrl+Q, or Quit on the tray icon. The tray is an extra way to show or quit the app. A matching tile can sit on the Windows 11 lock screen, next to Weather. Connect WHOOP is one click. The client secret stays on a small sign-in helper run by the person who published the app. It is not in this program and not on your PC. People who want their own WHOOP developer app can still paste a client ID and secret under Advanced.

## Install

1. Download `Strap-Stats-Setup-1.3.0.exe` from this project's [GitHub Releases](https://github.com/xnosx4/whoop-widget1/releases).
2. Open it. Windows may say the publisher is unknown until the app is signed with a public certificate. If you trust the file you downloaded, choose **More info**, then **Run anyway**.
3. The setup program installs the desktop app, starts it when you sign in to Windows, and registers the lock screen widget.

The first window is Demo Mode, with sample numbers, until you connect your own account.

Trends, sleep stages, workouts, and the health detail stay off the main tiles. Open them from Trends, Health, or Workouts, or from the sleep ring. A missing WHOOP value is a dash. People who connected before workout access was granted see a Reconnect prompt on the Workouts view; the rest of the app keeps working. History for the charts is saved on this PC and is not downloaded again on every refresh.

## Connect

Open the app and choose **Connect WHOOP**. Approve the page in your browser and close that tab.

Sign-in uses the public client ID shipped with the app. A Cloudflare Worker exchanges the code and later refreshes the session. Tokens pass through that Worker only during sign-in and refresh. The Worker does not store them. The client secret stays on the Worker. Recovery, strain, sleep, and steps are still requested from this PC directly to WHOOP.

The sign-in tokens are encrypted with Windows DPAPI for your Windows user. They are not included in the installer.

## Advanced: your own WHOOP developer app

Settings keeps the old path under **Advanced: use my own WHOOP developer app**. A PC that already saved its own client ID keeps using that path. New people do not need it.

1. Open [https://developer.whoop.com](https://developer.whoop.com) and sign in. WHOOP sends you to id.whoop.com.
2. Create a team if you are asked to.
3. Create an app. Enable these scopes:
   - `read:recovery`
   - `read:cycles`
   - `read:sleep`
   - `read:workout`
   - `read:profile`
   - `read:body_measurement`
   - `offline`
4. Set the redirect URI to exactly this, with `http`, port `8765`, and no trailing slash. A Microsoft Store install uses `strapstats://oauth/callback` instead, because a Store app cannot listen on localhost.

```text
http://localhost:8765/callback
```

5. Copy the client ID and the client secret. The secret is a password. Do not email it or put it in a screenshot you share.
6. Paste them under Advanced and choose **Connect account**.

On this path the secret is encrypted on this PC and the app talks to WHOOP directly. The Worker is not used.

## What the publisher fills in

`CLIENT_ID` in `src/shared/hosted.ts` is `85253aa8-cddd-4010-ae62-ef4ea4640492`. `WORKER_URL` is `https://strap-stats-oauth.ob4yd-alshamsii.workers.dev`. Do not commit a client secret.

The Worker is already deployed at that origin. It still needs `WHOOP_CLIENT_SECRET` set as an encrypted Worker secret before sign-in can finish. `WHOOP_CLIENT_ID` on the Worker is the same public id.

Deploy steps, if you replace the Worker:

| Worker variable | Value |
| --- | --- |
| `WHOOP_CLIENT_ID` | `85253aa8-cddd-4010-ae62-ef4ea4640492` (public, same as `CLIENT_ID`) |
| `WHOOP_CLIENT_SECRET` | The client secret, stored only as an encrypted Worker secret |

Steps for the Cloudflare dashboard paste and for Wrangler are in `worker/README.md`. The WHOOP app already allows `strapstats://oauth/callback`. The setup-program build also uses `http://localhost:8765/callback`, so that redirect has to be on the same WHOOP app before a non-Store build can sign in. The app must include the `offline` scope so WHOOP returns a refresh token. WHOOP rotates that refresh token, and both token calls need the client secret. There is no documented PKCE flow. The desktop app and the lock screen tile share a lock so they do not refresh at the same time.

## Add the lock screen tile

1. Press Windows key + W, or open **Settings**, **Personalization**, **Lock screen**, and choose **Add widget**.
2. Find **Strap Stats** and add it.

The desktop window shows steps for the current cycle, counted from wake to wake, not from midnight. A missing count is a dash. The same number can sit in a Steps pop-out. It updates on the normal refresh, not as a live stream.

The tile uses the same sign-in as the desktop app. You do not approve WHOOP a second time. Lock the PC with Windows+L to see it. After a reboot, the tile can refresh only once you have signed in to Windows.

Right-click the tile and choose **Customize** to switch looks: glossy, glass, dial, pills, steps, or text. Glass is a flat dark center, a colored ring, and a small line icon. Steps uses the step count from your current WHOOP cycle. The public WHOOP API does not include strap battery. When the strap exposes the standard Bluetooth Battery Service, the window shows that live percent next to Connect strap. A missing reading is a dash.

## Privacy

- Recovery, strain, sleep, and steps are requested from this PC directly to WHOOP.
- With Connect WHOOP, the sign-in code and the refresh token pass through the Worker only during sign-in and refresh. The Worker does not store them. The client secret is not written to this PC or to the lock screen share file.
- With Advanced, the client secret stays encrypted on this PC and is not sent to the Worker.
- Recovery, strain, sleep, and steps are visible to anyone who can see the lock screen.
- Disconnect, in Settings, revokes the WHOOP grant when WHOOP is reachable and deletes the saved tokens.
- Uninstall removes the program. It does not delete `%APPDATA%\WHOOP Widget` until you remove that folder yourself. That folder name is kept so an existing install does not lose its sign-in.

## Uninstall

Open **Settings**, **Apps**, **Installed apps**, choose **Strap Stats**, and uninstall it. That removes the desktop app and the lock screen package. Saved sign-in data stays in `%APPDATA%\WHOOP Widget` until you delete that folder.

## Art and licenses

The lock screen icons (a seated figure, a person holding a bar, a moon, and a shoe) are original drawings for this app. They are not WHOOP's artwork. The desktop window uses simple original line icons. The interface font is Inter, under the SIL Open Font License (`widget/WhoopWidget.Core/Fonts/OFL.txt`). This project is MIT licensed. See `LICENSE`.

## Building it yourself

Developer setup, tests, and the source install script are in `CONTRIBUTING.md`.
