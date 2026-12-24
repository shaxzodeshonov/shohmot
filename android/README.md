# Shohmot for Android (Trusted Web Activity)

The Play Store app is shohmot.app itself, opened full screen in Chrome through a
Trusted Web Activity (TWA). Every web deploy reaches the app straight away; you
only rebuild the Android package to change its name, icon, colours or version.

Built with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) 1.28,
which targets Android API 36 (what Play requires for new apps) and runs on
Android 7.0 (API 24) and up.

## What's in git

| File | What it is |
| --- | --- |
| `twa-manifest.json` | The app's settings: package name, colours, icons, start page, version. Edit this, never the generated Android files. |
| `../public/.well-known/assetlinks.json` | Proves to Android that the app and shohmot.app belong together. Without the right fingerprints the app shows a browser address bar. |

Everything else Bubblewrap makes in this folder is ignored by git and can be
regenerated any time.

## Settings chosen

- **Package name:** `app.shohmot.twa`. It can't be changed after the first upload to Play, so change it in both files now if you want another.
- **Start page:** `/app.html` (the same as the PWA's `start_url`).
- **Colours:** `#0d1712` for the status bar, navigation bar and splash screen, the site's own background.
- **Icons:** `icon-512.png`, plus `maskable-512.png` for phones that crop icons to a shape.
- **Notifications:** on, so the tilt guard and future push reminders show as Shohmot's own notifications (Android 13+ asks the user first).
- **Version:** `appVersionName` 1.0.2, `appVersionCode` 1. Raise the code by one for every upload.

## One-time setup (on your laptop)

1. Install Node 22 and the CLI: `npm i -g @bubblewrap/cli`.
2. Run `bubblewrap doctor`. The first run offers to download a JDK 17 and the Android command-line tools; say yes, or point it at ones you already have.

## Make your upload key

The key signs what you upload. Google then re-signs the app for users with its
own key (Play App Signing), so if you lose the upload key, Google can reset it.
Keep it out of git anyway, and keep the passwords in a password manager.

```
cd android
keytool -genkeypair -v -keystore android.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

`twa-manifest.json` already expects `./android.keystore` with the alias `upload`.
Back the file up somewhere safe (not the repo).

## Build

```
cd android
bubblewrap update --skipVersionUpgrade   # makes the Android project from twa-manifest.json
bubblewrap build                         # asks for the key passwords
```

You get `app-release-bundle.aab` (upload this to Play) and
`app-release-signed.apk` (to install on your own phone).

For the next version, run `bubblewrap update` without the flag: it raises the
version code for you and saves it in `twa-manifest.json`. Commit that change.

## Fix assetlinks.json

1. Get your upload key's fingerprint: `keytool -list -v -keystore android.keystore -alias upload` and copy the `SHA256:` line.
2. After your first upload, open Play Console, Test and release, App integrity, App signing, and copy the **App signing key certificate** SHA-256.
3. Put both in `public/.well-known/assetlinks.json` in place of the two placeholders, then deploy.
4. Check it: `https://shohmot.app/.well-known/assetlinks.json` must open as JSON, and
   [Google's checker](https://developers.google.com/digital-asset-links/tools/generator)
   should say the link is valid for `app.shohmot.twa`.

Users install the Play-signed app, so the Play key is the one that matters. The
upload key only makes the APK you install yourself open without an address bar.

## Before every release

- Open the app on a real phone. No address bar at the top means assetlinks.json is right.
- Sign in with Google inside the app and check that you come back signed in.
- Raise `appVersionCode` (`bubblewrap update` does it).
