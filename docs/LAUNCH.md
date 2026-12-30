# Terit launch guide: apps, community, first customers

This is the checklist for getting Terit onto phones and PCs and in front of real shops.
Items marked **(you)** need the owner's accounts or decisions; everything else is already in the code.

## 1. Apps

### Installable web app (works today, no store needed)
- Open the hosted Terit site in **Chrome on Android** or **Edge/Chrome on Windows** →
  account menu → **Install Terit app** (or the browser's install icon).
- It gets a home-screen / Start-menu icon, its own window, shortcuts (Sell, Inventory,
  Expenses) and works **offline** after the first visit.

### Android APK
- Every push to `main`, a `feat/**` branch or a `v*` tag runs **Build apps** in GitHub Actions
  and attaches **Terit-android-apk** to the run: `Terit.apk` once the signing key below is added,
  `Terit-test.apk` (no Google sign-in) until then.
- Locally (Android Studio / SDK installed): `npm run android:apk`.
- **(you) Google Play:** create a Play Console account (one-time US$25), create the app
  `com.terit.app`, build `./gradlew bundleRelease` with the signing key below and upload the
  `.aab`. Google signs Play installs with its own key: add that SHA-1 (Play Console → App signing)
  in Firebase too, or sign-in fails for Play installs. Store listing: Amharic + English
  screenshots of Sell, Today, Credit and Expenses.

### Windows installer
- The same workflow attaches **Terit-windows-installer** (`Terit-Setup-1.0.0.exe`).
- Locally on Windows: `npm run dist:win` → `release/Terit-Setup-1.0.0.exe`.
- **(you) Optional:** buy a code-signing certificate so Windows SmartScreen does not warn on
  first install.

### Google sign-in in the apps **(you, once)**
Sign-in in the installed apps stays off until these are done. All values go in GitHub → Settings →
Secrets and variables → Actions → **Secrets**. This repository is public: never commit them.

1. **Android signing key.** Create it once, keep a safe backup, and never replace it: Android refuses
   to update an app signed with a different key.
   `keytool -genkeypair -keystore terit.keystore -alias terit -keyalg RSA -keysize 2048 -validity 10000`
   Save the file as base64 in `TERIT_KEYSTORE_BASE64` and its password in `TERIT_KEYSTORE_PASSWORD`.
2. **Firebase** → Project settings → Your apps → Add app → Android: package `com.terit.app` and the
   key's SHA-1 (`keytool -list -v -keystore terit.keystore -alias terit`). `google-services.json` is
   not needed.
3. **Google Cloud** (same project) → Google Auth Platform → Clients → Create client → **Desktop app**.
   Save its ID in `TERIT_GOOGLE_DESKTOP_CLIENT_ID` and secret in `TERIT_GOOGLE_DESKTOP_CLIENT_SECRET`.
4. **Google Auth Platform → Audience**: the status must be *In production*, otherwise only listed test
   users can sign in.
5. Run **Build apps** again and install the new files. An older test APK has a different key and must
   be uninstalled first, which erases records kept only on that phone.

### Settings for packaged apps (GitHub → Settings → Secrets and variables → Actions → Variables)
| Variable | Value |
|---|---|
| `TERIT_API_BASE` | URL of the hosted Terit server (Copilot calls it from the apps) |
| `TERIT_COMMUNITY_URL` | Telegram group/channel link, e.g. `https://t.me/terit_et` |
| `TERIT_SUPPORT_URL` | Telegram support bot or chat link |

For the hosted web app, set the same names with a `VITE_` prefix in `.env`
(`VITE_COMMUNITY_URL`, `VITE_SUPPORT_URL`). The **Join the Terit community (Telegram)** link
appears in the account menu as soon as the URL is set.

## 2. Telegram community **(you)**
1. Create a **channel** `@terit_et` (announcements, tips) and a linked **group** for questions.
2. Description (Amharic + English):
   > ጥሪት (Terit) — ሽያጭ፣ ክምችት፣ ዱቤና ወጪ በአንድ መተግበሪያ። ጥያቄ ይጠይቁ፣ ሃሳብ ያጋሩ።
   > Terit — sales, stock, credit and expenses in one app for Ethiopian shops. Ask, share, learn.
3. Pin: how to install, a 60-second "first sale" video, the price list, the support contact.
4. Weekly posts: one tip (e.g. "see today's profit", "set staff PINs", "scan barcodes"),
   one customer story, one question to the group.
5. Optional: a support bot (BotFather) that answers FAQs and forwards questions.

## 3. First customers and reviews **(you)**
Target: **30 shops in 30 days**, 5 per business type, in 2–3 areas (e.g. Merkato, Bole, Adama).
- **Offer:** free setup visit — we load their products from the catalog, set prices, staff PINs
  and the Ethiopian calendar in 20 minutes. First 3 months free on the paid plan.
- **Who:** shops already keeping a notebook (ደብተር) for credit; pharmacies worried about expiry;
  building-material yards with contractor credit.
- **What to measure:** daily active shops, sales recorded per day, credit collected, churn.
- **Reviews:** after 2 weeks of use, ask for a Play Store review and a short video testimonial;
  post with permission in the Telegram channel.
- **Pricing to test:** Free (25 items), Pro ≈ 350–450 ETB/month, Business (multi-branch)
  ≈ 600–800 ETB/month; annual = 2 months free. Accept telebirr/CBE Birr.

## 4. What is in the app now
Quick Sale (cash, telebirr, CBE Birr, bank, ዱቤ), Today's sales/profit, expense log and true
profit, staff PINs and sales per staff, receipt photos, camera barcode scanner, Ethiopian
calendar, credit with limits and due dates, purchase orders and reorder suggestions, VAT/ETR
receipts, product catalogs for 7 business types, AI Copilot, 5 languages, offline use.
