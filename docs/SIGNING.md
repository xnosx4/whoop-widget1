# Signing the public build

Nothing in this file buys or creates an account. It is a recommendation for distributing WHOOP Widget outside this repository.

Windows SmartScreen warns on an unsigned setup program. An MSIX lock screen package must be signed before Windows will install it. A self-signed certificate works only for people who trust that certificate, which the setup program does for the development signature. It does not remove SmartScreen for the public.

Prices below are from Microsoft's documentation as of December 2026. Certificate authorities change their prices, so confirm them before paying.

## Recommended path: Microsoft Store

Publishing the app as MSIX through the Microsoft Store is the cheapest path that users will trust.

- Partner Center registration is free in the current onboarding flow for both individual and company accounts. The older $19 individual fee is waived on that flow. Identity is checked with a government ID.
- Microsoft re-signs MSIX packages after certification. You do not buy a code-signing certificate for an MSIX Store submission.
- A widget provider is an MSIX package with the Windows widget extension. Store distribution is the path Microsoft documents for packaged apps, including packages that declare widgets. The listing still has to pass certification. Plan for that review, not for a guaranteed approval.
- If you instead submit an EXE installer, the Store does not re-sign it. That file needs a certificate that chains to a trusted root.

Store listing: [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com).

## If you distribute the setup program yourself

### Azure Artifact Signing

Formerly Azure Trusted Signing. Microsoft's current recommendation for non-Store distribution.

- About $9.99 to $10 per month for the Basic plan.
- No USB token. GitHub Actions can sign with it.
- Public-trust certificates are available to organizations in the USA, Canada, the EU, and the UK, and to individuals in the USA and Canada. Organizations need about three years of verifiable tax history. Individual developers outside the USA and Canada cannot use this public-trust option.
- SmartScreen reputation builds over time. The first downloads can still warn.

### OV certificate from a certificate authority

About $150 to $500 per year from a vendor such as DigiCert or Sectigo, depending on the term. Available worldwide. Same SmartScreen behavior as Azure Artifact Signing: reputation builds, and there is no instant bypass.

### EV certificate

About $400 or more per year, often with a hardware token. Since 2024 an EV certificate no longer skips SmartScreen immediately. It is not worth buying only for that reason.

## What not to use for a public download

A self-signed certificate, including the development certificate this repository creates when no release certificate is configured, is for testing. Strangers' PCs will not trust it until the setup program installs it, and SmartScreen will still warn on the EXE.

## GitHub Actions

Add these repository secrets when you have a certificate:

- `WHOOP_CERT_BASE64` — the `.pfx` file, base64-encoded
- `WHOOP_CERT_PASSWORD` — the password for that file

The release workflow uses them when both are set. When either is missing, it skips that certificate and signs the lock screen package with the development certificate so the installer can still register the widget.
