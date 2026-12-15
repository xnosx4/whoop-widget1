# WHOOP Widget

Unofficial Windows desktop widget for today's WHOOP recovery, day strain, and sleep. It is a small Electron app: a frameless dark window, a system-tray menu, and a local sign-in page. It is not a website, and it is not affiliated with WHOOP.

On first launch it opens in **Demo Mode** with sample data, so you can see the widget before creating a WHOOP app.

## Run it on Windows

1. Install [Node.js 22 LTS](https://nodejs.org) (Node.js 20 or newer also works).
2. Open PowerShell in this folder.
3. Install dependencies and start the widget:

```powershell
npm install
npm start
```

`npm install` downloads Electron. `npm start` compiles TypeScript and opens the widget. Drag the header to move it. The X and minimize buttons hide it in the system tray; they do not quit. Right-click the tray icon and choose **Quit** when you want to exit.

After the first `npm install`, double-click `Open WHOOP Widget.bat` in this folder to open the widget again. A Start Menu shortcut named **WHOOP Widget** does the same thing. Right-click the tray icon and choose **Quit** to close it.

Check the project before you package it:

```powershell
npm test
npm run typecheck
```

## Demo Mode

Demo Mode is on until you connect an account. The sample day is a recovery of 78% (green), day strain 12.4, sleep performance 91%, and 7h 42m asleep, plus HRV, resting heart rate, and respiratory rate.

Turn it off from the tray (**Demo Mode**) or from Settings. A successful WHOOP connection turns it off for you. Turning it back on is useful when you want to preview the layout without calling the API.

The widget refreshes on its own. The default interval is 15 minutes. Settings also offers 5, 30, and 60 minutes. The footer shows when the numbers last changed. If the network fails after a successful update, the last saved day stays on screen.

## Connect your WHOOP account

The widget uses the [WHOOP developer API](https://developer.whoop.com) with OAuth 2.0. You create your own free app, paste its client ID and secret into Settings, and approve access in the browser. Tokens stay on this PC.

1. Open [https://developer.whoop.com](https://developer.whoop.com) and sign in with your WHOOP account. WHOOP sends you to id.whoop.com.
2. Create a team if you are asked to. Choose **Get Started**, name the team, then **Create Team**.
3. Create an app. The dashboard allows up to 5 apps.
4. Enable these scopes on the app:
   - `read:recovery`
   - `read:cycles`
   - `read:sleep`
   - `read:workout`
   - `read:profile`
   - `read:body_measurement`
5. Add this redirect URI. It has to match character for character, with `http`, port `8765`, and no trailing slash:

```text
http://localhost:8765/callback
```

6. Create the app, then copy the **Client ID** and **Client Secret**. Treat the secret like a password. Do not commit it or send it to anyone.
7. In the widget, click the gear. Paste the client ID and client secret. Click **Connect WHOOP**.
8. Approve the request in the browser. The tab tells you when you can close it. The widget stores the tokens, turns Demo Mode off, and loads your latest cycle.

During sign-in the widget also requests the `offline` scope so WHOOP issues a refresh token. If the app form has an offline option, enable it too. You do not paste the word `offline` into the redirect URI field.

The access token is short-lived. The widget refreshes it automatically and keeps the newest refresh token. Disconnect revokes the grant when WHOOP is reachable, deletes the local tokens, and returns to Demo Mode.

The window position, show-on options, refresh interval, and Demo Mode switch are saved between launches.

## Tray

Right-click the tray icon:

- **Show / Hide**
- **Always on Top**
- **Show on** — fullscreen apps, screensaver, lock screen, every desktop
- **Refresh Now**
- **Demo Mode**
- **Settings**
- **Quit**

## Show on

Settings and the tray **Show on** menu choose where the widget stays visible:

- **Always on Top** — above ordinary windows.
- **Fullscreen apps** — above fullscreen video and games.
- **Screensaver** — keeps the same window above the Windows screensaver. It does not grow to fill the screen.
- **Lock screen** — this window comes back as soon as you unlock. It still cannot draw on the sign-in view. The lock screen widget below is what appears next to Weather and Watchlist.
- **Every desktop** — stays put when you switch virtual desktops.

The header has the same actions: refresh, settings, pin, compact or expanded layout, minimize to tray, and hide to tray. A left-click on the tray icon shows the window.

## Lock screen widget

Windows 11 only puts a widget on the lock screen when it comes from the Widgets catalog and it supports the **small** size. An Electron window cannot do that. This repo includes a separate packaged widget provider, `WhoopWidget.LockScreen`, that Windows can show in the widget row next to Weather and Watchlist.

You sign in once, in the desktop app. The provider does not ask you to approve WHOOP again. Whenever the desktop app saves your client id, client secret, tokens, or the latest numbers, it also writes `%APPDATA%\WHOOP Widget\widget-share.bin`. That file is encrypted with Windows DPAPI for your Windows user, the same kind of protection the desktop app already uses. The provider reads it, calls WHOOP on the same schedule you picked (5, 15, 30, or 60 minutes), and writes new tokens and numbers back. A lock file stops the two from refreshing the sign-in at the same time. The next time the desktop app loads, it picks up a newer token or a newer saved day.

The small card shows recovery, strain, and sleep. The medium size uses the same look with more room. If a refresh fails, the last numbers stay, with the time they were saved. The graphic looks do not print your WHOOP first name. The Text look uses "Today" instead of that name.

### Pick a look

The graphic looks, plus the original text card, are in `docs/previews/`. Nothing is chosen for you yet. The default is **glossy** until you change it.

- `glossy` — thick 3D rings, like the WHOOP app
- `glass` — glowing gauges. A seated figure, a lifter, and a moon sit above the numbers. Sleep shows a percent. The hours asleep appear only on the larger card.
- `dial` — one large recovery ring, with smaller strain and sleep arcs
- `pills` — three beveled bars
- `text` — the original words-only card
- `steps` — one ring for today's step count. It fills at 10,000 steps. Strap battery is not in the public API, so it is not offered.

The widget menu has **Customize** for the same choice. Or save this file, then lock the screen again:

```text
%APPDATA%\WHOOP Widget\widget-style.json
```

```json
{ "style": "glass" }
```

Use `glossy`, `glass`, `dial`, `pills`, or `text`.

### Update a copy that is already installed

From this folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-lockscreen-widget.ps1
```

The script keeps the `WHOOP Widget Dev` certificate. If that certificate is already in LocalMachine\TrustedPeople, it does not touch CurrentUser\Root, so Windows does not pop a security warning. This build is 1.0.4.0. Numbers are Windows text. The moon, seated figure, lifter, and shoe are original line drawings for this app, not WHOOP's artwork. Steps come from the cycle's `step_count` (the `read:cycles` scope). The steps ring fills at 10,000. The public API does not include strap battery, so there is no battery widget. The script installs over the copy you have and restarts the widget host. Lock the PC to see it. You do not add the widget again. Your saved `widget-style.json` is left as it is.

### Install it on your PC

You need Windows 11, [the .NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0), and Developer Mode (Settings, System, For developers). Smart App Control should stay off. Open the desktop app and connect WHOOP once before you expect live numbers.

In PowerShell, from this folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-lockscreen-widget.ps1
```

The script builds the provider, creates a certificate named `WHOOP Widget Dev` if you do not already have one, trusts that certificate for your Windows user, signs the MSIX, and installs it.

### Add it to the lock screen

1. Open Settings, Personalization, Lock screen.
2. Under Widgets, choose Add widget.
3. Choose WHOOP.

Windows only lists widgets that support the small size. This one does. It also shows up on the Widgets board (Windows key + W). If WHOOP is missing from the list, sign out of Windows and sign back in once. Locking the screen is not enough for Windows to rescan providers. You can confirm the package with:

```powershell
Get-AppxPackage WhoopWidget.LockScreen
```

### After a reboot, before you sign in

Right after a restart, before the first sign-in, Windows has not loaded your profile. The provider cannot start, cannot decrypt the saved WHOOP sign-in, and cannot call WHOOP. The lock screen shows the last card Windows kept from the previous session, including that card's "Updated …" time. It does not fetch new numbers until you have signed in.

After that first sign-in, locking the PC with Windows+L leaves your session running. The provider can refresh in the background while the screen is locked. A failed refresh still leaves the last numbers and the time they were saved.

The recovery, strain, and sleep figures are visible to anyone who can see the lock screen.

## Package an installer

On 64-bit Windows:

```powershell
npm run package
```

Electron Builder writes two files into `release/`:

- `WHOOP-Widget-Setup-1.0.0.exe` — installer
- `WHOOP-Widget-1.0.0-portable.exe` — portable app, no install step

The build is unsigned. Windows SmartScreen may warn the first time you open it. If you just built it yourself and trust that copy, choose **More info**, then **Run anyway**.

## How the code is organized

```text
src/shared/     Pure functions: colors, formatting, OAuth URLs, API mapping
src/main/       Electron, tray, localhost callback, token storage, WHOOP requests
src/renderer/   The widget HTML, CSS, and UI updates
tests/          Automated checks for those pieces
```

TypeScript compiles the main process. esbuild bundles the preload script and the page into files the window can load. `scripts/build.js` is the whole build.

Start with `src/shared/recovery.ts` (the green / yellow / red bands) and `src/shared/map-metrics.ts` (how a WHOOP response becomes the numbers on screen). The page in `src/renderer` only renders state. It cannot read the client secret or the tokens. Those stay in the main process.

Recovery color uses the integer on screen: **67% and above is green**, **34–66% is yellow**, **33% and below is red**. Day strain is a 0.0–21.0 ring. Sleep performance and time asleep share a sleep ring. Time asleep is light + slow-wave + REM. HRV, resting heart rate, respiratory rate, and calories each have their own tile. HRV and resting heart rate come from recovery.

## Privacy

- The client secret and OAuth tokens are encrypted with Electron `safeStorage` (DPAPI on Windows) under the app data folder, `%APPDATA%\WHOOP Widget\secrets\`.
- The lock screen provider shares that sign-in through `%APPDATA%\WHOOP Widget\widget-share.bin`, also encrypted with DPAPI for the current Windows user. Any program running as you can decrypt it, which is the same boundary as the desktop app's secret store.
- `settings.json` stores preferences, the client ID, and the last successful metrics. It does not store the secret or the tokens.
- The sign-in page listens only on localhost port 8765 and checks the OAuth `state` value before accepting a code.
- The widget reads recovery, cycle, sleep, and basic profile (first name). It requests the workout and body-measurement scopes listed above and does not display that data.

## Troubleshooting

- **Redirect URI mismatch.** This is the usual sign-in failure. The WHOOP app and the widget must both use exactly `http://localhost:8765/callback`.
- **Port 8765 is already in use.** Close the other program, then click Connect WHOOP again.
- **The widget still shows sample data.** Demo Mode is on. Turn it off in the tray, or connect. A successful connection turns it off.
- **Session expired.** Open Settings and click Connect WHOOP again. Refresh tokens rotate; the widget stores the new one each time. The lock screen provider reads that same saved sign-in.
- **WHOOP is missing from Add widget.** Confirm `Get-AppxPackage WhoopWidget.LockScreen` shows the package, then sign out and back in. The provider log is `%LOCALAPPDATA%\WHOOP Widget\lock-screen.log`.
- **Secure storage isn't available.** Windows DPAPI needs a normal user profile. Demo Mode still works without it.
- **SmartScreen warning.** Expected for an unsigned local build. See the package section above.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for how to run the tests and open a pull request. The project is licensed under the MIT License.

## Disclaimer

This is an unofficial project for your own WHOOP account. It is not affiliated with, endorsed by, or produced by WHOOP. WHOOP and the WHOOP name are trademarks of their owner. The widget talks to the public developer API only after you approve access.
