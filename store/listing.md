# Strap Stats — Microsoft Store listing

Display name: **Strap Stats**. Publisher display name: **obaid alshamsi**.

Package identity (`store/identity.json`):

- Name: `obaidalshamsi.strapstats`
- Publisher: `CN=3823642D-53B9-4164-9AD8-B59E7F2B0BF6`

The Store signs the upload. Do not ship a client secret or a personal token in the package.

## Short description

Daily recovery, strain, and sleep from your own WHOOP account, plus a live heart-rate pop-out when your strap broadcasts it.

## Full description

Strap Stats is an unofficial desktop app for a WHOOP account you connect yourself. Choose Connect WHOOP and approve the browser page. A small sign-in helper exchanges the code and refreshes the session. Tokens pass through that helper only during sign-in and refresh, and it does not store them. The client secret is not in the package. Scores are requested from this PC directly to WHOOP. Advanced can still use your own WHOOP developer app. That secret stays encrypted on the computer.

The main window and the Mini widget show today's recovery, strain, and sleep from the official WHOOP API. Those numbers are not a per-minute stream. They update when the app refreshes (about every 15 minutes, or when you ask).

Live BPM is separate. It appears only when the strap's Heart Rate Broadcast is connected over Bluetooth. If the strap is not broadcasting, the BPM pop-out says Not connected. Demo Mode does not invent a live heart rate for that pop-out.

A Windows 11 lock screen tile can show the same daily summary. The tile is optional.

This app is not affiliated with, endorsed by, or supported by WHOOP. WHOOP is a trademark of its owner.

## Feature bullets

- Today's recovery, strain, and sleep from the WHOOP API
- Mini widget for recovery, sleep, and heart rate together
- BPM pop-out for a live Bluetooth heart rate, or a clear not-connected state
- Strain pop-out for today's strain
- Each pop-out has its own opacity, pin, and saved position
- Tokens stay encrypted on this PC. A client secret is stored only if you use your own WHOOP developer app
- Optional Windows 11 lock screen tile
- Optional startup task, left off until you turn it on under Settings, Apps, Startup

## Keywords

recovery, strain, sleep, heart rate, bluetooth, fitness, training, health, lock screen, widget

## Category

Health & fitness

## Privacy policy

https://widget-privacy.apps.grok.bot

## Age rating notes

Answer the IARC questionnaire from these facts. The Store computes the rating.

- No violence, sexual content, profanity, drugs, or gambling.
- People do not share content with other people through the app.
- No ads and no in-app purchases.
- No location collection.
- The app shows health and fitness numbers from the person's own WHOOP account. Score requests go to WHOOP. Sign-in and token refresh also pass through the publisher's sign-in helper, which does not store tokens.
- Sign-in uses a browser. The Store build receives the result through `strapstats://oauth/callback`.
- Bluetooth is used for the strap's Heart Rate Broadcast and, when the strap exposes it, the standard Battery Service. A missing battery reading is shown as a dash.
- Startup is a declared Startup Task and stays off until the person enables Strap Stats under Settings, Apps, Startup.

## Screenshots checklist

Desktop screenshots must be PNG, at least 1366 by 768, and no larger than 50 MB. Microsoft suggests at least four. Do not use a WHOOP logo or imply an official endorsement.

- [ ] Main window dashboard at 1366×768 or larger, with the name Strap Stats visible
- [ ] Settings, scrolled to Mini widget, BPM pop-out, and Strain pop-out, including each opacity slider
- [ ] Mini widget on the desktop
- [ ] BPM pop-out, Not connected
- [ ] BPM pop-out with a real live heart rate, if you can record one
- [ ] Strain pop-out, normal and with the pin showing
- [ ] Lock screen tile at 1920×1080 (`docs/store/screenshots/lock-screen-1920x1080.png`)
- [ ] Lock screen tile at 1366×768 (`docs/store/screenshots/lock-screen-1366x768.png`)
