# Store certification notes

## runFullTrust

The package declares the restricted capability `runFullTrust`.

Paste this on the Submission options page when Partner Center asks for a justification:

> Strap Stats is a desktop app and a Windows widget provider packaged together. The widget provider is an out-of-process COM server, which Windows only allows from a full-trust package. The desktop app is Electron, which also runs as a full-trust process. The package does not request administrator rights. It uses full trust to show a window, talk to the WHOOP API over HTTPS, and register the lock screen widget.

Sideloading does not need this approval. The Store review does, and it can take longer.

## Widget provider

The second application in `store/AppxManifest.xml` is `WhoopWidget.Provider.exe`. It implements `IWidgetProvider` and declares the `com.microsoft.windows.widgets` extension with the small and medium sizes. Third-party widgets are packaged desktop apps. The widget host starts that process. It is not a Startup task.

The tile title in the manifest is the reserved Store name, not "WHOOP".

## Localhost sign-in

A Store package cannot accept a browser connection on localhost. Windows blocks that loopback unless an administrator adds an exemption with CheckNetIsolation, and that tool is not allowed for a Store customer.

The Store build therefore does not open port 8765. The manifest registers the protocol `strapstats`, and the app sends the person to WHOOP with this redirect:

```text
strapstats://oauth/callback
```

That exact string has to be saved on the WHOOP developer app. Confirm the WHOOP form accepts it before you submit. If WHOOP rejects a non-http redirect, the Store package cannot finish sign-in and should not be submitted until that is solved.

The GitHub setup program is not a Store package. It still uses `http://localhost:8765/callback` and does not register the protocol.

## Startup

The Store manifest declares a `windows.startupTask` with `Enabled="false"`. Windows does not start the desktop window at sign-in until the person turns Strap Stats on under Settings, Apps, Startup. The widget host can still start the provider when the lock screen needs the tile.

The GitHub setup program does not use this task. It writes the current-user Run key so the desktop app starts at sign-in. That path stays as it is.

## internetClient

The package declares `internetClient` because both processes call WHOOP over HTTPS. It does not declare `privateNetworkClientServer`, because the Store build does not listen on the local network.

## What was changed so certification is less likely to fail

- The Store display name is a placeholder you replace, not the WHOOP trademark.
- Full trust is declared once, with the justification above.
- Sign-in for the Store build does not depend on localhost.
- Autostart for the Store build is a Startup task that stays off until the person enables it.
- The GitHub installer is unchanged: it still installs the separate lock screen package and uses localhost.
