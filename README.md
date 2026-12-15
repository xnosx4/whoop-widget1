# Strap Stats

An unofficial Windows app for today's recovery, day strain, and sleep. It works with a WHOOP account. It is not affiliated with, endorsed by, or supported by WHOOP.

The app is a small window that stays on the taskbar. Minimize, and the window's close button, both minimize it. Quit is Ctrl+Q, or Quit on the tray icon. The tray is an extra way to show or quit the app. A matching tile can sit on the Windows 11 lock screen, next to Weather. Each person creates their own free WHOOP developer app and pastes that app's client ID and secret into this program. Those values stay on that PC.

## Install

1. Download `Strap-Stats-Setup-1.0.0.exe` from this project's [GitHub Releases](https://github.com/xnosx4/whoop-widget1/releases).
2. Open it. Windows may say the publisher is unknown until the app is signed with a public certificate. If you trust the file you downloaded, choose **More info**, then **Run anyway**.
3. The setup program installs the desktop app, starts it when you sign in to Windows, and registers the lock screen widget.

The first window is Demo Mode, with sample numbers, until you connect your own account.

## Create a WHOOP app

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
4. Set the redirect URI to exactly this, with `http`, port `8765`, and no trailing slash:

```text
http://localhost:8765/callback
```

5. Copy the client ID and the client secret. The secret is a password. Do not email it or put it in a screenshot you share.

## Connect

The first time you open the app, and whenever no secret is saved, Settings opens with the same steps. Paste the client ID and client secret, then choose **Connect account**. Approve the page in your browser and close that tab.

The secret and the sign-in tokens are encrypted with Windows DPAPI for your Windows user. The client ID is stored next to your other preferences. Neither is included in the installer.

## Add the lock screen tile

1. Press Windows key + W, or open **Settings**, **Personalization**, **Lock screen**, and choose **Add widget**.
2. Find **Strap Stats** and add it.

The tile uses the same sign-in as the desktop app. You do not approve WHOOP a second time. Lock the PC with Windows+L to see it. After a reboot, the tile can refresh only once you have signed in to Windows.

Right-click the tile and choose **Customize** to switch looks: glossy, glass, dial, pills, steps, or text. Glass is a flat dark center, a colored ring, and a small line icon. Steps uses the step count from your current WHOOP cycle. The public WHOOP API does not include strap battery.

## Privacy

- The desktop app and the lock screen tile talk to WHOOP from this PC. There is no extra server in between.
- Recovery, strain, sleep, and steps are visible to anyone who can see the lock screen.
- Disconnect, in Settings, revokes the WHOOP grant when WHOOP is reachable and deletes the saved tokens.
- Uninstall removes the program. It does not delete `%APPDATA%\WHOOP Widget` until you remove that folder yourself. That folder name is kept so an existing install does not lose its sign-in.

## Uninstall

Open **Settings**, **Apps**, **Installed apps**, choose **Strap Stats**, and uninstall it. That removes the desktop app and the lock screen package. Saved sign-in data stays in `%APPDATA%\WHOOP Widget` until you delete that folder.

## Art and licenses

The lock screen icons (a seated figure, a person holding a bar, a moon, and a shoe) are original drawings for this app. They are not WHOOP's artwork. The desktop window uses simple original line icons. The interface font is Inter, under the SIL Open Font License (`widget/WhoopWidget.Core/Fonts/OFL.txt`). This project is MIT licensed. See `LICENSE`.

## Building it yourself

Developer setup, tests, and the source install script are in `CONTRIBUTING.md`.
