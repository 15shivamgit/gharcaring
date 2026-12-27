# 08 · Play Store release (TWA)

How to put **GharCare** and **GharCare Partner** on Google Play (P7-T11, ADR-029). The apps are Trusted Web Activities: Android shells that open the live website full screen. Design: `specs/02-architecture.md` §5.1. Listing texts and form answers: `docs/store/play-listing.md`.

Most of this is done once, by the owner, on their own computer. A website deploy updates both apps; only a change to the Android shell (name, icon, colours, package) needs a new upload.

## 1. Before you start

| Needed | Why | Where |
|---|---|---|
| Google Play Console account ($25 once) | Publishing | P0-T11. An **Organization** account needs the business registration + a free D-U-N-S number. A **personal** account created after 13 Nov 2023 must run a **closed test with ≥ 12 testers opted in for 14 days in a row** before it can apply for production (Play Console Help → "App testing requirements for new personal developer accounts"). |
| Production site live on HTTPS at the final domain | The app *is* the site; the icons and asset links are read from it | guides/07 |
| Privacy policy live (en/hi) | Listing + Data safety form | `/en/privacy`, `/hi/privacy` (AC-T11; lawyer review: P8-L1) |
| **Account deletion** in the app + a web link | Play policy for apps that create accounts; the link goes in the Data safety form | Done (P8-T02): Profile → Delete my account; web link `https://<domain>/en/delete-account`. Also add the daily cron `/api/cron/anonymise-deleted-users` (guides/07) |
| **Report** and **Block** in the booking chat | Play's user-content policy covers one-to-one chat: report, block and terms | Done (P9-T13, P9-T14). What Play asks for and where it is in the app: `docs/store/play-listing.md` §4 |
| Java 17 (JDK) and the Android SDK | Bubblewrap builds the app with them | `npx @bubblewrap/cli doctor` offers to download both on first run |

## 2. Make the Bubblewrap configs

```sh
cd web
pnpm twa:manifest --host <domain>        # e.g. gharcare.in — the site must be up
```

This writes `android/customer/twa-manifest.json` and `android/partner/twa-manifest.json` (packages `in.gharcare.app` / `in.gharcare.partner` unless `TWA_CUSTOMER_PACKAGE` / `TWA_PARTNER_PACKAGE` are set in your shell). Commit both files. A rerun keeps each file's version and signing key.

**Package names can never change once uploaded.** Check them before the first upload.

## 3. Build (once per app)

```sh
cd android/customer                       # then the same in android/partner
npx @bubblewrap/cli@1.28.1 build          # first time: creates the keystore and asks for passwords
```

- The first build generates the Android project and asks to create a **keystore** (`android.keystore`). This is the **upload key**. Keep the file and both passwords in the owner's password manager **and** an offline backup. It is git-ignored; never commit, email or paste it.
- Output: `app-release-bundle.aab` (upload this) and `app-release-signed.apk` (to try on a phone with `adb install`).
- If Bubblewrap says the project is out of date with `twa-manifest.json`, run `npx @bubblewrap/cli@1.28.1 update` first.

## 4. First upload and asset links

1. Play Console → **Create app** (name "GharCare" / "GharCare Partner", default language English (India), App, Free).
2. **Testing → Internal testing → Create release** → upload the `.aab`. Accept **Play App Signing** (Google keeps the app signing key; your keystore is the upload key).
3. Play Console → **Test and release → App integrity → App signing**: copy the **SHA-256 certificate fingerprint** of the *app signing key* and of the *upload key*.
4. hPanel → the Node.js app → Environment variables (production):
   - `TWA_CUSTOMER_SHA256` = both customer fingerprints, comma-separated
   - `TWA_PARTNER_SHA256` = both partner fingerprints
   - Restart the app. No rebuild needed (read per request).
5. Check: `https://<domain>/.well-known/assetlinks.json` lists both packages with their fingerprints, and Google's checker agrees:
   `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://<domain>&relation=delegate_permission/common.handle_all_urls`
6. Install from the internal-testing link on a real phone. **Done when** each app opens full screen (no address bar), login works, a booking can be made (customer) and a job can be taken with location allowed (partner), and a push notification arrives.

If a browser bar shows at the top, the asset links don't match: wrong fingerprint, wrong package, or the site isn't on that exact host (`www.` vs bare domain).

## 5. Store listing and forms

Fill these from `docs/store/play-listing.md`:
- **Main store listing** (en-IN, plus hi-IN translation): name, short and full description, icon (512 × 512 PNG — the app icon), feature graphic, phone screenshots.
  - Pictures: `cd web && pnpm store:assets --base https://<domain>` → `android/store/out/<app>/<en|hi>/` (feature graphic 1024 × 500 and public-screen screenshots 1080 × 1920). Add 2–4 signed-in screenshots from a real phone (booking, live tracking; partner: jobs list, job card) — use a test account with no real customer data.
- **App content**: privacy policy URL, ads (none), app access (how Play reviewers sign in — open question Q18, see the listing file), content rating questionnaire, target audience (18+), news app (no), Data safety form, government app (no), financial features (none), health (none).
- **Store settings**: category (customer: House & Home; partner: Business), contact email and phone, website.

## 6. Testing tracks → production

1. Internal testing (up to 100 testers, no review wait) — the team.
2. Closed testing — pilot customers and mechanics. Personal account: ≥ 12 testers for 14 days in a row, then apply for production access.
3. Production — staged rollout (e.g. 20 % → 100 %).

## 7. Later releases

Only needed when the Android shell changes (icon, name, colours, package settings, a Bubblewrap update):

```sh
cd web && pnpm twa:manifest --host <domain>
cd ../android/customer && npx @bubblewrap/cli@1.28.1 update --appVersionName <x.y>   # bumps the version code
npx @bubblewrap/cli@1.28.1 build
```

Commit the updated `twa-manifest.json`, upload the new `.aab` to a track, promote to production. Website changes never need this.

## 8. Keep in mind

- The upload key can be reset through Play Console support if lost; the app signing key stays with Google. Still: back the keystore up.
- Changing the domain means new asset links and a new build (the host is in the app).
- The partner app becomes a Capacitor build in Phase 9 for background GPS (same Play listing, same package, new version).
