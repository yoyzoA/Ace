# ACE Admin for Android

The phone version of ACE Admin. It shows website orders and lets you mark them delivered or
cancelled, sends an alert to the phone for each new order, and shows sales and website visitors.
Products, photos and prices are still edited in ACE Admin on the shop computer.

## How it works

- The app talks to the **store server** (the same Elastic Beanstalk server the website uses), under
  `/api/mobile/...`, with its own password. The desktop admin server is unchanged and stays on the shop PC.
- New-order alerts are sent by the store server through **Firebase Cloud Messaging** (free) the moment
  a customer places an order. The alert shows the total, the items and the payment method, never the
  customer's name, phone number or address. Only phones with a current sign-in get alerts.
- Website visitors are counted by the store server itself (`/api/visit`): pages viewed per day, where
  visits came from (Google, Instagram, …) and the kind of device. No cookies, and nothing that
  identifies a visitor.
- Every merge to `main` that changes this folder builds a new APK and publishes it on GitHub as
  **ACE Admin for Android 1.0.x** (`.github/workflows/android-release.yml`). It is never marked
  "Latest", so the Windows app's self-update keeps finding the Windows installer.

## One-time setup

Do steps 1 and 2 before installing the app. Step 3 turns on alerts. Step 4 is optional but saves
you from removing and reinstalling the app for every update.

### 1. Phone app password (Elastic Beanstalk)

AWS console → make sure the region (top right) is **Europe (Frankfurt)** → Elastic Beanstalk →
**Ace-Website-env** → Configuration → *Updates, monitoring, and logging* → Edit → scroll to
**Environment properties** → Add these two → Apply:

| Name | Value |
|---|---|
| `MOBILE_ADMIN_PASSWORD` | The password you'll type in the phone app. At least 12 characters, not used anywhere else |
| `MOBILE_SESSION_SECRET` | 40 or more random letters and numbers. You never type it; it just has to be long and secret |

In PowerShell, this prints a good random value for `MOBILE_SESSION_SECRET`:
`-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 48 | % {[char]$_})`

Changing `MOBILE_ADMIN_PASSWORD` later signs out every phone.

### 2. Let the app's requests through CloudFront

The store server sits behind CloudFront `d3gq8urup3ba6k.cloudfront.net`. The app's sign-in has to
reach the server, and its answers must never be cached.

AWS console → CloudFront → the distribution whose domain is `d3gq8urup3ba6k.cloudfront.net` →
**Behaviors** → **Create behavior**:

- Path pattern: `/api/mobile/*`
- Origin: the Elastic Beanstalk origin (the same one the default behavior uses)
- Viewer protocol policy: **Redirect HTTP to HTTPS**
- Allowed HTTP methods: **GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE**
- Cache policy: **CachingDisabled**
- Origin request policy: **AllViewerExceptHostHeader**

Create a second behavior the same way with path pattern `/api/visit` (the visitor counter).

Success looks like: in the app, signing in works and the Orders tab loads. If the app says
"Please sign in again" straight after signing in, the behavior isn't forwarding the sign-in; check
the origin request policy.

### 3. Order alerts (Firebase, free)

1. Go to https://console.firebase.google.com and sign in with the shop's Google account.
   **Create a project** called `ACE Admin`. Google Analytics: off.
2. In the project, click the **Android** icon to add an app. Package name: `com.acecomputerslb.admin`.
   Click **Register app**, then **Download google-services.json**. Skip the remaining steps.
3. GitHub → the `Ace` repo → Settings → Secrets and variables → Actions → **New repository secret**.
   Name: `GOOGLE_SERVICES_JSON`. Value: open `google-services.json` in Notepad and paste everything.
4. Back in Firebase: gear icon → **Project settings** → **Service accounts** → **Generate new private key**.
   A `.json` file downloads. Keep it private; don't put it in the repo or send it to anyone.
5. Open that file in Notepad and add three Elastic Beanstalk environment properties (as in step 1):

| Name | Value, copied from the file (without the quotes) |
|---|---|
| `FIREBASE_PROJECT_ID` | the value after `"project_id":` |
| `FIREBASE_CLIENT_EMAIL` | the value after `"client_email":` |
| `FIREBASE_PRIVATE_KEY` | the long value after `"private_key":`, from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----\n` |

6. Re-run the app build so it includes the Firebase settings: GitHub → Actions →
   **Release Android admin app** → **Run workflow**.

Success looks like: Settings in the app says "You'll get an alert on this phone for each new order"
after you tap **Turn on alerts**, and a test order on the website makes the phone buzz.

### 4. Signing key (optional, recommended)

Android only installs an update over the old app when both were signed with the same key. Without
this step each build has a different test key, so you remove the old app before installing a new one
(and sign in again).

On a PC with Java (or Android Studio) installed, in PowerShell:

```powershell
keytool -genkeypair -v -keystore ace-admin.jks -alias ace-admin -keyalg RSA -keysize 2048 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes("ace-admin.jks")) | Set-Clipboard
```

Then add four GitHub secrets (as in step 3.3): `ANDROID_KEYSTORE_BASE64` (paste the clipboard),
`ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` (the password you chose), `ANDROID_KEY_ALIAS`
(`ace-admin`). Keep `ace-admin.jks` and its password somewhere safe outside the repo: losing them means
removing and reinstalling the app once.

## Install on the phone

1. On the phone, open the repo on GitHub → **Releases** → the newest **ACE Admin for Android**.
2. Tap the `.apk` file. Android asks to allow installing apps from Chrome: allow it, then **Install**.
   Play Protect may warn about an unknown developer: tap **More details → Install anyway**. This shows
   because the app isn't from the Play Store.
3. Open **ACE Admin**, sign in with `MOBILE_ADMIN_PASSWORD`, then Settings → **Turn on alerts** → Allow.

Updates: install the newest release the same way. Without step 4, remove the old app first.

## Keeping it safe

- **Use a strong phone app password**: 16 or more characters, not used anywhere else (a few random
  words work well). Anyone with it can see customers' names, phone numbers and addresses.
- **Lock the phone** with a PIN or fingerprint. The app stays signed in for 30 days and has no PIN of
  its own. To make the sign-in shorter, add `MOBILE_SESSION_DAYS` (for example `7`) in Elastic Beanstalk.
- **Lost phone or someone left the job**: change `MOBILE_ADMIN_PASSWORD` in Elastic Beanstalk. That
  signs out every phone and stops their order alerts. Then sign in again on the phones you keep.
- **Order alerts on the lock screen**: they show the total and the items. To hide them until the phone
  is unlocked: phone Settings → Notifications → Notifications on lock screen → hide sensitive content
  (the words differ a little between phone makers).
- After 5 wrong passwords from one connection, sign-in pauses there for 15 minutes. After 30 wrong
  passwords in an hour from anywhere, new sign-ins pause for everyone for up to an hour. Phones that are
  already signed in keep working.
- Don't install APK files for ACE Admin from anywhere but this repo's GitHub Releases page.

## Development

Requires Node.js 22+.

```bash
cd admin-system/admin-mobile-app
npm install
npm run dev:mock          # sample data in the browser: http://localhost:5174
npm test
```

Against a real store server, create `.env` from `.env.example`. A local store API also needs
`MOBILE_CORS_ORIGINS=http://localhost:5174`. Building the APK yourself needs Android Studio:
`npm run android:sync`, then `npm run android:open` and Build → Build APK.

Screens: `src/screens/` (Orders, OrderDetail, Stats, Settings, Login). Server routes:
`ecommerce-store/backend/mobile/` (sign-in, orders, stats) and `services/push.js` (alerts).
Order status changes there follow the same stock rules as the desktop app's admin server
(`admin-system/admin-backend/routes/orders.js`); keep the two in step.
