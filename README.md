# ACE Computers SARL: website and admin app

Code for **[acecomputerslb.com](https://acecomputerslb.com)**, the online store of ACE Computers SARL, a
computers and games store in Batroun, Lebanon, since 1996. It also has the **ACE Admin** desktop app used
to run the store.

Customers browse the catalog, add to cart and place an order. They pay **cash** on delivery or pickup,
or with **Whish**. There are no card payments. Staff confirm and deliver orders from the admin app.

---

## Contents

1. [Store facts used on the site](#1-store-facts-used-on-the-site)
2. [How it fits together](#2-how-it-fits-together)
3. [Repository layout](#3-repository-layout)
4. [Day-to-day: products, photos and orders](#4-day-to-day-products-photos-and-orders)
5. [Writing product information](#5-writing-product-information)
6. [Changing website content](#6-changing-website-content)
7. [Seasonal: Christmas](#7-seasonal-christmas)
8. [Running it on your PC](#8-running-it-on-your-pc)
9. [Deploying](#9-deploying)
10. [Settings and secrets](#10-settings-and-secrets)
11. [Security](#11-security)
12. [Bulk catalog scripts](#12-bulk-catalog-scripts)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. Store facts used on the site

These live in `ecommerce-store/frontend/src/data/siteConfig.js`. Change them there and every page picks up the change.

| | |
|---|---|
| Name | ACE Computers SARL |
| Description | Computers and games store in Batroun, Lebanon, since 1996. Internet service provider since 1998 |
| Address | Hadadi Street, Batroun, Lebanon |
| Phone / WhatsApp | +961 76 747 949 |
| Email | acecomputerslb@gmail.com |
| Hours | Open daily, closes 7 PM |
| Owner | Tony Assal |
| Payment | Cash, or Whish. Whish details are sent to the customer on WhatsApp; no account number is shown on the site |
| Delivery | Pickup in store, or delivery for a small fee |
| Social | [Facebook](https://www.facebook.com/acecomputerslb), [Instagram](https://www.instagram.com/acecomputers.sarl), [TikTok](https://www.tiktok.com/@acecomputerslb) |
| Google rating shown | 4.5 from 33 reviews. Update `reviews` in `siteConfig.js` now and then |

Brand colours come from the logo: royal blue `#014fda` (buttons, links), lighter blue `#3d7ff5`, and
charcoal `#231f20`. They're set in `frontend/tailwind.config.js` and `frontend/src/index.css`. The logo
files are `frontend/public/ace-logo.png` (full logo) and `ace-logo-mark.png` (header and footer), plus
`favicon.png` and `apple-touch-icon.png`.

---

## 2. How it fits together

```
 Customers ──► acecomputerslb.com ──► CloudFront (E3A66148P05R1M) ──► S3 bucket "acecomputerslb.com"
                     │                                                (website files, product photos,
                     │                                                 uploads/products/*)
                     ▼
   API calls ──► d3gq8urup3ba6k.cloudfront.net ──► Elastic Beanstalk "Ace-Website-env" (Frankfurt)
                                                    Store API: products, orders,  ◄── ACE Admin for Android
                                                    visit counter, /api/mobile        (phone, own password)
                                                          │
                                                          ▼
                                                   MongoDB Atlas  ◄──── ACE Admin (on the shop PC)
                                                                        its own admin server,
                                                                        127.0.0.1:4000 only
```

- **Website** (`ecommerce-store/frontend`): React, Vite and Tailwind. Built to static files and served from S3 through CloudFront.
- **Store API** (`ecommerce-store/backend`): Express and Mongoose on Elastic Beanstalk, eu-central-1. Its public routes list products, get one product, place an order and count website visits. It also serves the phone app's routes under `/api/mobile` (orders and sales only, behind their own password) and sends a phone alert for each new order.
- **Admin app** (`admin-system/admin-desktop-app`): Electron and React, Windows. It starts its own **admin server** (`admin-system/admin-backend`) on the same PC. That server talks to MongoDB directly and uploads photos to S3. It never runs on the internet.
- **Phone app** (`admin-system/admin-mobile-app`): ACE Admin for Android. Shows orders, sales and website visitors, lets you mark orders delivered or cancelled, and buzzes for each new order. Products are still edited only in the Windows app. Setup guide: `admin-system/admin-mobile-app/README.md`.
- **Database**: MongoDB Atlas, with `products`, `orders`, `categories` and `brands`, plus `sitevisits` (daily visit counts) and `devices` (phones that get order alerts).

---

## 3. Repository layout

```
.github/workflows/
  deploy.yml              website + store API → AWS, on push to main (ecommerce-store/**)
  admin-release.yml       admin app installer → GitHub Releases, on push to main (admin-system/**)
  android-release.yml     phone app APK → GitHub Releases, on push to main (admin-system/admin-mobile-app/**)
ecommerce-store/
  frontend/
    public/               logo, favicon, product photos (products/<id>.webp), robots.txt, llms.txt
    scripts/              sitemap, product pages, prerender (run during deploy)
    src/
      data/siteConfig.js  store facts, menu, home page text      ← most common edits
      data/christmas.js   Christmas season settings and gift list
      data/collections.js Speakers and Second-hand groupings
      data/categoryIcons.js  icon per category
      pages/              Home, Products, ProductDetails, Cart, Checkout, OrderSuccess,
                          ChristmasGifts, SecondHand, About, FAQ, Contact, PrivacyPolicy
      components/         Navbar, Footer, ProductCard, Christmas banner/decor, …
      services/api.js     calls to the store API (or mock data)
  backend/
    models/               Product, Order
    controllers/ routes/  products (read-only), orders (create), visit counter
    mobile/               phone app routes: sign-in, orders, sales & visitor stats
    services/push.js      new-order phone alerts (Firebase Cloud Messaging)
    scripts/              catalog export/apply and photo tools (see section 12)
  deployment/aws.md       first-time AWS setup notes
admin-system/
  admin-backend/          admin server: products, orders, analytics, categories, brands, photo uploads
  admin-desktop-app/      Electron app (electron/ = main process, src/ = screens)
  admin-mobile-app/       Android app (Capacitor + React; android/ = native project)
```

---

## 4. Day-to-day: products, photos and orders

Use the **ACE Admin** app for all of this. Changes reach the website straight away; there's nothing to deploy.

### Install the admin app (once per PC)

1. Open the repo on GitHub, go to **Releases**, and download the latest `ACE-Admin-Setup-1.0.x.exe`.
2. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**. This shows because the app isn't code-signed.
3. On first run, enter the database connection string, admin email and password, and (for photo uploads) the upload key. See [section 10](#10-settings-and-secrets).

The app **updates itself**. It checks GitHub on start and every 4 hours, downloads new versions in the
background and asks **Restart now / Later**. The version number and a **Check for updates** link are at
the bottom of the sidebar.

### Add or edit a product

**Products → New product** (or click a product). Fields:

| Field | Notes |
|---|---|
| Name | Brand + model + key variant, e.g. `JBL Flip 6 Portable Bluetooth Speaker – Blue`. Platform for games: `Minecraft (PS5)` |
| Price | USD, number only |
| Category | Pick an existing one (list below). Keeps the menu tidy |
| Subcategory | Optional, e.g. `Bluetooth Speakers`, `PS5 Games`, `Gaming Mice` |
| Brand | Exact brand name, e.g. `JBL`, `Sony`, `Logitech` |
| Description | See [section 5](#5-writing-product-information) |
| Specifications | Label/value pairs, e.g. `Battery` / `12 hours` |
| Photos | Upload, drag in or paste. The first photo is the main one |
| Stock | How many are in the shop. The site won't sell more than this |
| Condition | **New** or **Second-hand**. Second-hand items appear on `/second-hand` with a badge |
| Featured | Star. Shows on the home page and `?featured=true` |
| Website switch | Shown/Hidden. Hidden products stay in the admin app but not on the site |

**Categories in use:** Laptops · Computer Components · Monitors & Displays · Gaming · Accessories ·
Cables & Adapters · Networking · Printers & Supplies · Audio · Security & Surveillance · Storage ·
Tablets · Gadgets & Electronics · Wearables · Smart Home · Office & Media · Tools & Mobility · Toys.
A new category needs an icon in `frontend/src/data/categoryIcons.js`; otherwise it gets a generic one.

**Collections** are worked out automatically, with no field to set:
- **Speakers**: name or subcategory contains speaker, soundbar or sound bar.
- **Second-hand**: Condition is Second-hand, or the name contains used, 2nd hand, second hand, refurbished or open box.

**Bulk changes:** tick several products to show/hide, feature, mark Second-hand/New, move category, or
delete. **Export** gives a CSV for Excel.

### Photos

- Uploads are trimmed, centred on white, resized to **800×800 WebP**, and stored in S3 under `uploads/products/`.
- Use a clean product shot on a plain background: front-facing, no watermark, no other shop's logo, no price stickers.
- Products without a photo show "coming soon". For the 2026 holiday season, products with no photo are **hidden** (see section 7).

### Orders

1. A customer orders on the site. The items are reserved, so stock minus reserved is what's left to sell.
2. The order appears in **Orders → Pending** with the customer's name, phone, address (or a green **Pickup** label for store pickup, which has no delivery fee), email if they gave one, items and payment method (**Cash** or **Whish**).
3. Contact the customer with the order panel's WhatsApp or call buttons. For **Whish**, send them the Whish payment details on WhatsApp. The order success page tells them to expect this.
4. For a pickup order, press **Mark ready for pickup** once it's packed and waiting at the shop. The order stays pending and the items stay held. **Not ready yet** takes it back.
5. **Mark as delivered** (or **Mark as picked up**) takes the items out of stock. **Cancel** releases the reservation.
6. If order emails are set up (section 10) and the customer gave an email, they're emailed when the order is ready for pickup, delivered, picked up or cancelled. The message after each change says whether the email went.

Limits built in: up to 10 of each product per order online, and a cap on orders per hour from
one connection (`ORDER_LIMIT_PER_HOUR`). Bigger orders go through phone or WhatsApp.

### ACE points

Customers earn points on their orders and spend them as a discount. There are no customer
accounts: points belong to the phone number they order with.

- **Earning:** 1 point per $1 spent on items (not the delivery fee), given when you mark the
  order delivered or picked up. Cancelled orders earn nothing.
- **Spending:** 100 points = $1 off, from 500 points. A customer who ticks **Use my points** at
  checkout shows a highlighted **ACE points** box on the order. Confirm on the phone or WhatsApp
  that it's really them, then press **Use … points**. The total goes down and the points are held
  until the order is completed (then they're used) or cancelled (then they go back).
- **Expiry:** points expire 12 months after the customer's last completed order.
- **Customers & points** page: search a phone number or name, see the balance and history, and
  add or remove points with a reason. **Free stuck points** (under the held number) lets go of
  held points that no pending order is using, for example if ACE Admin closed mid-press. The first time, press **Count past orders** to give points
  for orders completed before the program started. It never counts an order twice.

The rules are in `admin-system/admin-backend/lib/points.js`; the website explains them from
`points` in `ecommerce-store/frontend/src/data/siteConfig.js`. Change both together.

### Website traffic

**Traffic** in the sidebar (or Ctrl+K → Website traffic) shows how many people visit the site, next to
orders and sales for the same days. Pick **Today**, **7 days**, **30 days** or **90 days**:

- **Visits**, **pages viewed**, **orders placed** and **visits that ordered** (orders ÷ visits), each compared with the same number of days before.
- **Visits by day**, with a mark on days that had orders. Point at a bar to see that day's numbers.
- **Where visitors came from** (Google, Instagram, Facebook, WhatsApp, TikTok, direct, other sites), **most viewed pages**, **devices** (phone, computer, tablet).
- **Most viewed products**, with how many of each were delivered in the same days. Click one to edit it.
- **How far shoppers get**: visits, product pages, cart, checkout, orders.

The website counts visits itself (`POST /api/visit` on the store API, saved per day in `sitevisits`). There
are no cookies and nothing that identifies a visitor: only which page, the day (Beirut time), where the
first page of a visit came from, and the kind of device. A visit is one browser tab session. Search
engines, link previews and the build's own prerender step aren't counted. Ad blockers can stop some page
views from being counted, so treat the numbers as a close guide, not an exact count. Counting starts
when this update is live on the site, so earlier days show no visits.

For the device type and the bot filter to work, the API's CloudFront needs one extra behavior
(one-time, see [section 10](#10-settings-and-secrets), "Visit counter"). Without it, visits are still
counted but every visit shows as a computer.

---

## 5. Writing product information

Good product pages sell and show up in Google. Each product should have:

1. **A clear name**: brand, model, the variant that matters (size, colour, storage, platform).
2. **A short description** (2–4 short paragraphs, or a line plus bullets):
   - First line: what it is and who it's for.
   - 3–5 key features in plain words.
   - Anything a buyer must know: platform, region, compatibility, what's in the box, storage space needed.
3. **Specifications** as label/value pairs. Pick the 4–8 that matter (e.g. Display, Processor, RAM, Storage, Battery, Connectivity, Warranty).
4. **One or more clean photos.**

Don't put prices, "in stock", phone numbers or links in the description. Price and stock have their own fields, and the store's contact details are added to every page automatically.

### Using Claude to draft descriptions

Asking Claude for a "store-ready description for <product>" works well. Claude checks current listings
for release dates, ratings and requirements. Before pasting into the admin app:

- Check the facts match the exact item you're selling (region, edition, model number).
- Remove anything you can't stand behind, like an exact battery life you haven't seen confirmed.
- Put specs into the Specifications rows, not the description.
- Leave the price out of the text.

Example (from a past chat), condensed:

> **Grand Theft Auto VI – PlayStation 5.** Welcome back to Vice City. Rockstar's next chapter is set in
> the state of Leonida, Rockstar's largest and most detailed world, and follows partners Jason and Lucia.
> **Key features:** a living world; dual-protagonist story; built for PS5 with fast loading, DualSense
> haptics and PS5 Pro Enhanced visuals; explore by land, air and sea.
> Specs → Platform: PlayStation 5 · Genre: Action-Adventure · Rating: M (Mature 17+) · Storage: 212 GB free space.

Arabic versions or short social-media versions can be asked for the same way.

---

## 6. Changing website content

All in `ecommerce-store/frontend/src/`. Merge to `main` and the site redeploys in about 10 minutes.

| To change | Edit |
|---|---|
| Phone, email, address, hours, social links, owner | `data/siteConfig.js` |
| Home page headline, subtitle, buttons, three service cards | `data/siteConfig.js` → `hero`, `services` |
| Top menu and footer links | `data/siteConfig.js` → `navItems`, `footerLinks` |
| Google rating and quoted reviews | `data/siteConfig.js` → `reviews` |
| FAQ answers | `pages/FAQ.jsx` |
| About page story | `pages/About.jsx` (years open are calculated from `established`) |
| Second-hand page text | `pages/SecondHand.jsx` |
| Privacy policy | `pages/PrivacyPolicy.jsx` |
| Search-engine and AI description | `index.html` (title, description, JSON-LD) and `public/llms.txt` |
| Logo | replace `public/ace-logo.png` / `ace-logo-mark.png` (same names; update width/height in `components/Logo.jsx` if the shape changes) |
| Colours | `tailwind.config.js` and `index.css` |
| Google Analytics | GitHub variable `VITE_GA_MEASUREMENT_ID` (blank = off) |

The sitemap is generated on every build (`scripts/generate-sitemap.mjs`). Add new pages there. Each
build also writes a page file per product with its own title, photo, price and stock for Google
(`scripts/generate-product-pages.mjs`), and after deploy the main pages are prerendered to static HTML.
Getting the site into Google also needs a few one-time steps in AWS and Google Search Console:
see [`ecommerce-store/deployment/google-search.md`](ecommerce-store/deployment/google-search.md).

---

## 7. Seasonal: Christmas

`frontend/src/data/christmas.js` controls the banner, the "Christmas gifts" menu link and the `/christmas` page.

- They show only between `startsOn` and `endsOn` (now 20 Nov 2026 to 6 Jan 2027). Set `enabled: false` to end early.
- `bannerProductIds`: the 3 products in the banner. Use ones with clean photos.
- `giftIds`: recommended gifts. The page groups them by price and skips any that are hidden or out of stock.
- To get a product's ID, open it on the website; the ID is the last part of the address (`/products/<id>`).

**Photo-less products are hidden for the season.** 147 products without photos were set to Hidden
(`christmas_decisions.json`). To bring a product back, add a photo in the admin app and switch it to
Shown. After the season you can show the rest again in bulk from the **Hidden** view.

Next year: update the dates and gift list, and set `enabled: true`.

---

## 8. Running it on your PC

Requires Node.js 20+. On Windows PowerShell use `npm.cmd` instead of `npm` if scripts are blocked.

```bash
git clone https://github.com/yoyzoA/Ace.git
```

**Website with sample data (no database needed):**
```bash
cd ecommerce-store/frontend
npm install
# PowerShell: $env:VITE_USE_MOCK_DATA="true"; npm.cmd run dev
VITE_USE_MOCK_DATA=true npm run dev        # http://localhost:5173
```

**Website against the live API:** create `frontend/.env` from `.env.example`. It already points at
`https://d3gq8urup3ba6k.cloudfront.net`.

**Store API locally:** `cd ecommerce-store/backend`, create `.env` with `MONGODB_URI`, then
`npm install` and `npm run dev` (port 5000). Point the frontend's `VITE_API_BASE_URL` at `http://localhost:5000`.

**Admin app in development:**
```bash
cd admin-system/admin-backend && npm install          # then create .env from .env.example
cd ../admin-desktop-app && npm install && npm run dev
```
Admin app with sample data only: `VITE_ADMIN_MOCK=true npm run dev:renderer`.

---

## 9. Deploying

Everything deploys from GitHub when a pull request is merged into `main`.

| What changed | Workflow | Result | Time |
|---|---|---|---|
| `ecommerce-store/**` | **Deploy to AWS** (`deploy.yml`) | Website built → S3 → CloudFront cleared → pages prerendered. Store API zipped → new Elastic Beanstalk version | ~10 min |
| `admin-system/**` | **Release admin app** (`admin-release.yml`) | Windows installer built and published as release `v1.0.<run>`. Installed apps update themselves | ~10 min |
| `admin-system/admin-mobile-app/**` | **Release Android admin app** (`android-release.yml`) | APK built and published as release `android-v1.0.<run>` (never marked Latest). Install it on the phone by hand | ~8 min |

Watch progress in the repo's **Actions** tab. GitHub signs in to AWS with a role (`vars.AWS_DEPLOY_ROLE_ARN`);
no AWS keys are stored in GitHub. The deploy never deletes `uploads/` in the bucket, where admin photo uploads live.

Repository variables (Settings → Secrets and variables → Actions → Variables): `AWS_DEPLOY_ROLE_ARN`,
`VITE_API_BASE_URL`, `VITE_USE_MOCK_DATA` (`false`), optional `VITE_GA_MEASUREMENT_ID`.

Repository secrets for the phone app (all optional): `GOOGLE_SERVICES_JSON` turns on order alerts, and
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` sign the APK so
updates install over the old app. See `admin-system/admin-mobile-app/README.md`.

First-time AWS setup notes: `ecommerce-store/deployment/aws.md`.

---

## 10. Settings and secrets

**Never commit passwords or keys. This repository is public.** `.env` files are git-ignored.

**Store API** (Elastic Beanstalk → Ace-Website-env → Configuration → Environment properties):

| Name | Purpose |
|---|---|
| `MONGODB_URI` | Database connection string (required) |
| `CORS_ORIGIN` | Sites allowed to call the API, comma-separated, e.g. `https://acecomputerslb.com` |
| `TRUST_PROXY` | Number of proxies in front of the API (default `2`: CloudFront + load balancer), so rate limits see the real visitor |
| `ORDER_LIMIT_PER_HOUR` | Max orders per hour from one connection (default `20`) |
| `VISIT_LIMIT_PER_HOUR` | Max page views counted per hour from one connection (default `300`), so one address can't inflate the Traffic page |
| `DNS_SERVERS` | Optional, e.g. `1.1.1.1,8.8.8.8` if the database address can't be looked up |
| `MOBILE_ADMIN_PASSWORD` | Phone app password, 12+ characters. Without it the phone app can't sign in. Changing it signs out every phone |
| `MOBILE_SESSION_SECRET` | 32+ random characters. Signs phone sessions |
| `MOBILE_SESSION_DAYS` | Optional; how long a phone stays signed in, default `30` |
| `MOBILE_CORS_ORIGINS` | Optional; extra origins for the phone routes (only for local testing) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Optional; from the Firebase service-account key. Turn on new-order phone alerts |
| `PORT` | Set by Elastic Beanstalk |

**Admin app**: entered in the app's **Connection settings** and saved only on that PC, at `%APPDATA%\ACE Admin\admin-settings.env`:

| Name | Purpose |
|---|---|
| `MONGODB_URI` | Database connection string |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin app sign-in |
| `JWT_SECRET` | Created automatically. Signs the sign-in session |
| `JWT_EXPIRES_IN` | Session length, default `8h` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Upload-only key for photos (below) |
| `S3_BUCKET`, `S3_REGION`, `PUBLIC_ASSET_BASE` | Optional; default `acecomputerslb.com`, `eu-central-1`, `https://acecomputerslb.com` |
| `DNS_SERVERS` | Optional DNS servers to try first. Without it the server tries this network's DNS, then public DNS, then a secure web lookup (DNS over HTTPS) by itself |
| `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` | Optional. Send-only Amazon SES key for order emails (below) |
| `MAIL_FROM` | Address order emails come from, e.g. `orders@acecomputerslb.com` |
| `SES_REGION`, `MAIL_REPLY_TO` | Optional; default `eu-central-1` and none (replies go to `MAIL_FROM`) |

**Photo upload key (one-time):** in AWS IAM create a user (e.g. `ace-admin-uploads`) with no console access
and only this inline policy, then create an access key and enter it in Connection settings:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:PutObject", "Resource": "arn:aws:s3:::acecomputerslb.com/uploads/*" }
  ]
}
```

**Visit counter (one-time, recommended):** the API's CloudFront normally doesn't pass on which browser a
visitor uses, so the Traffic page can't tell phones from computers or leave search engines out. Add a
behavior that passes it on for the counter only:

1. AWS console → **CloudFront** → the distribution whose domain is `d3gq8urup3ba6k.cloudfront.net` → **Behaviors** → **Create behavior**.
2. Path pattern: `/api/visit`. Origin: the Elastic Beanstalk origin (the same one the default behavior uses).
3. Viewer protocol policy: **Redirect HTTP to HTTPS**. Allowed HTTP methods: **GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE**.
4. Cache policy: **CachingDisabled**. Origin request policy: **AllViewerExceptHostHeader**. Save.

Success looks like: a few minutes after you open the website on your phone, ACE Admin → Traffic → Today
shows a visit under **Devices → Phone**.

**Order emails (one-time, optional):** emails are sent from the admin app on the shop PC, because that's
where order changes happen. Until this is done, everything works and simply no emails go out.

1. In the AWS console, switch the region to **Europe (Frankfurt)**. Open **Amazon SES → Identities → Create identity**,
   choose **Domain**, enter `acecomputerslb.com`, and create it. Add the DNS records it lists wherever the domain's
   DNS is managed (if that's Route 53, SES offers to add them for you). Wait until the identity shows **Verified**.
2. In **SES → Account dashboard**, choose **Request production access**. Describe it as order updates to customers
   who gave their email at checkout. Until AWS approves this, SES only sends to addresses you've verified yourself.
3. In **IAM → Users**, create a user (e.g. `ace-admin-email`) with no console access and only this inline policy,
   then create an access key (use case: application running outside AWS):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "ses:SendEmail",
      "Resource": "*",
      "Condition": { "StringEquals": { "ses:FromAddress": "orders@acecomputerslb.com" } }
    }
  ]
}
```

4. In ACE Admin, open **Connection settings → Order emails**, enter the key ID, the secret and
   `orders@acecomputerslb.com`, and save.
5. Test it: place a pickup order on the site with your own email, then press **Mark ready for pickup**.
   The message in the app should say the customer was emailed.

---

## 11. Security

In place:
- The store API is read-only for products. Customers can only place orders, which are validated, size-limited and rate-limited. Prices and stock are always checked on the server.
- The admin server listens on **127.0.0.1 only**, so nothing on the internet can reach it. Sign-in pauses for 15 minutes after 5 wrong attempts.
- The phone app's routes (`/api/mobile`) need their own password. They can read orders and sales and mark orders delivered or cancelled, nothing else. Sign-in pauses for 15 minutes after 5 wrong attempts from one connection, and all sign-ins pause after 30 wrong attempts in an hour. Answers are never cached.
- Order alerts show the total and items, never the customer's name, phone number or address. Only phones with a current sign-in get them, so changing `MOBILE_ADMIN_PASSWORD` signs out a lost phone and stops its alerts.
- The visit counter stores only daily totals per page, source and device type. No cookies, no IP addresses.
- The upload key can only add files under `uploads/`.
- The Elastic Beanstalk security group only accepts traffic from CloudFront (AWS prefix list `com.amazonaws.global.cloudfront.origin-facing`). If Elastic Beanstalk settings are changed, re-check this rule.
- The installer contains no secrets.

Still to do or check now and then:
- [ ] CloudFront (website): default root object `index.html`; error response 403 → `/index.html` with code 200; attach a security-headers response policy.
- [ ] MFA on the AWS root user and your IAM user.
- [ ] MongoDB Atlas → Network Access: allow only the Elastic Beanstalk server's IP and the shop PC's IP, not `0.0.0.0/0`. If your home IP changes, add the new one, otherwise the admin app can't connect.
- [ ] Use a strong, unique Atlas database password.

---

## 12. Bulk catalog scripts

In `ecommerce-store/backend/scripts/`, run from `ecommerce-store/backend` with `.env` containing `MONGODB_URI`:

| Script | Use |
|---|---|
| `export_catalog.js` | Export all products to JSON for review |
| `apply_catalog.js <decisions.json>` | Preview show/hide and photo changes. Add `--apply` to write. Backs up every product it changes first |
| `photos/find_candidates.mjs`, `apply_photos.mjs`, `mirror_existing.mjs` | Find photos for products, convert them to 800×800 WebP in `frontend/public/products/<id>.webp`, and point products at them |

Run `apply_catalog.js --apply` only after the website with the new photos has deployed, so the photo
links work. For one-off edits, use the admin app instead.

---

## 13. Troubleshooting

| Problem | Fix |
|---|---|
| Admin app: "Can't reach the admin server" | The app now says why. Most often MongoDB Atlas isn't allowing this PC's IP: Atlas → Network Access → **Add Current IP Address**. Otherwise check you're online and the Connection settings |
| Products missing on the site | Check the product is **Shown** and has stock. Check the latest **Deploy to AWS** run passed. Open `https://d3gq8urup3ba6k.cloudfront.net/api/products`; it should list products |
| Site shows 502 / API down | Elastic Beanstalk → Ace-Website-env → Health and Logs. Check `MONGODB_URI` is set in Environment properties (region **Frankfurt**) |
| Deploy fails "Application Version already exists" | Re-run the workflow from a new commit; each version is named after the commit |
| `querySrv ETIMEOUT` / `ESERVFAIL` running scripts | Run with `DNS_SERVERS=1.1.1.1,8.8.8.8` |
| Admin app "couldn't look up the database address" | The network can't find the database by any route, including the secure web lookup. Restart the router, or try a phone hotspot to check it's the network. The server log (**Open log**) lists each lookup it tried |
| PowerShell: "running scripts is disabled" | Use `npm.cmd` instead of `npm` |
| Building the installer on your PC fails on winCodeSign | Not needed any more; GitHub builds it. If you must, `signAndEditExecutable: false` is already set |
| A page link like `/second-hand` gives an error when opened directly | Set the CloudFront 403 → `/index.html` (200) error response (section 11) |
