# Submit Strap Stats to the Microsoft Store

Do this yourself in a browser. Nothing in this repository creates a Partner Center account or pays a fee.

The GitHub setup program stays available. This path is the Store package. Build it on Windows.

## 1. Create an individual developer account

Start at [https://storedeveloper.microsoft.com](https://storedeveloper.microsoft.com). That page is the free onboarding flow. Opening Partner Center directly can show the older paid flow.

As of October 2026, Microsoft's account steps say:

- Choose **Individual developer**. An individual account is for a personal or hobby project, not for a business. You cannot later convert it into a company account.
- Sign in with a personal Microsoft account. A work (Microsoft Entra) account cannot create an individual developer account.
- There is no registration fee on this flow. Microsoft's older country table still lists 19 USD for an individual and 99 USD for a company in the United Arab Emirates. That table applies if you enter through the legacy Partner Center path. Use storedeveloper.microsoft.com so you are on the free flow.
- Identity verification is a government-issued photo ID and a selfie, taken on a phone, in good light, from the original documents. A scan or a photo of a screen is not enough. Microsoft says the ID is used for verification.
- The United Arab Emirates is a supported registration country on Microsoft's country list.

When verification finishes, open **Apps & Games**. If the tile is missing, wait a few minutes and refresh.

## 2. Reserve the name

In Partner Center, create an app and reserve the name. Use one of the names in `LISTING.md`. **Strap Stats** is the recommendation. Do not reserve "WHOOP" or "WHOOP Widget".

The reserved name, the package identity, and `store/identity.json` must be the same strings.

## 3. Copy the identity values into store/identity.json

Partner Center shows these after the name is reserved. Put them in `store/identity.json`. Do not leave a value that starts with `REPLACE_`.

| Partner Center field | identity.json field | Manifest element |
| --- | --- | --- |
| Package identity name | `packageName` | `Identity Name` |
| Package identity publisher | `publisher` | `Identity Publisher`. Keep the `CN=` prefix exactly as Partner Center shows it. |
| Publisher display name | `publisherDisplayName` | `Properties PublisherDisplayName` |
| Reserved app name | `displayName` | `Properties DisplayName`, the desktop and widget display names, and the Startup task label |
| Package version you choose | `version` | `Identity Version`, four numbers, such as `1.0.6.0` |

Leave `protocolScheme` as `strapstats` unless you also change `STORE_PROTOCOL` and `STORE_REDIRECT_URI` in `src/shared/constants.ts`. The WHOOP developer app must use that same redirect: `strapstats://oauth/callback`.

`scripts/pack-store.ps1` copies these fields into `store/AppxManifest.xml`. The sideload manifest at `widget/WhoopWidget.Provider/Package.appxmanifest` is a different package. Do not paste the Store publisher into that file. The GitHub setup program still builds that package on its own.

## 4. Build the bundle

On Windows, from the repository folder:

```powershell
npm ci
npm test
npm run build
powershell -ExecutionPolicy Bypass -File .\scripts\pack-store.ps1
```

The script stops if a placeholder is still in `store/identity.json`. It builds x64 and arm64, puts the Electron app and `WhoopWidget.Provider.exe` in one package per architecture, and writes:

```text
store\out\StrapStats.msixbundle
```

A release certificate is optional for the file you upload. Partner Center re-signs MSIX packages after certification. To sign the bundle before upload, pass the same certificate the GitHub workflow uses:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\pack-store.ps1 -PfxPath C:\path\release.pfx -PfxPassword "the-password"
```

## 5. Upload and submit

1. In the app submission, upload `store\out\StrapStats.msixbundle`.
2. On Submission options, paste the `runFullTrust` justification from `CAPABILITIES.md` when Partner Center asks. Restricted capabilities add review time.
3. Enter the listing from `LISTING.md`: short description, long description, features, keywords, and the privacy policy `https://widget-privacy.apps.grok.bot`.
4. Upload the screenshots in `docs/store/screenshots/`. They are 1920 by 1080 and 1366 by 768. Replace them after the tile title uses your reserved name. The current pictures still show the preview tile.
5. Complete the age-rating questionnaire using the answers in `LISTING.md`.
6. Submit. Certification includes the full-trust review. Sideload success does not mean the Store will accept the package.

## 6. Leave the GitHub download in place

Publishing a GitHub Release still runs `.github/workflows/release.yml`. That workflow builds the setup program and, separately, this Store bundle. People who download the setup program are not installing the Store package. They still use `http://localhost:8765/callback`.
