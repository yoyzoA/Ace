# CLAUDE.md

Guidance for Claude when working in this repository. The full human documentation is in `README.md`.
Read the relevant section there before you change how something works.

## What this is

The online store **acecomputerslb.com** for ACE Computers SARL, a computers and games store in Batroun,
Lebanon (since 1996; ISP since 1998). It also includes **ACE Admin**, the Windows desktop app staff use to manage products and orders.

- `ecommerce-store/frontend`: React 18, Vite and Tailwind storefront. Static on S3 bucket `acecomputerslb.com` behind CloudFront `E3A66148P05R1M`.
- `ecommerce-store/backend`: Express and Mongoose store API on Elastic Beanstalk `Ace-Website-env` (**eu-central-1, Frankfurt**), behind CloudFront `d3gq8urup3ba6k.cloudfront.net`. Public routes: `GET /api/products`, `GET /api/products/:id`, `POST /api/orders`, `POST /api/visit` (cookie-less visit counter). Phone-admin routes under `/api/mobile` (see below).
- `admin-system/admin-desktop-app`: Electron 29 + React. It spawns `admin-system/admin-backend`, an Express server on 127.0.0.1:4000 that talks to MongoDB Atlas and S3 directly.
- `admin-system/admin-mobile-app`: ACE Admin for Android (Capacitor 7 + React). Talks to the store API's `/api/mobile` routes, not to the desktop admin server. APK built by `.github/workflows/android-release.yml`.
- Database: MongoDB Atlas (`products`, `orders`, `categories`, `brands`, plus `sitevisits` and `devices`).

## Who you're working with

- The owner isn't a developer. Explain in plain words, give exact click paths for AWS, Atlas and GitHub, and say what success looks like. Avoid jargon. Don't paste long code unless asked.
- They work on **Windows** in PowerShell. Write commands with `npm.cmd`, not `npm`, because the execution policy blocks `npm.ps1`. Use PowerShell syntax for env vars (`$env:NAME="value"; …`).
- Local clone: `D:\Project\Ace\admin-v2`. The older checkout is `D:\Project\Ace\Ace`.
- They merge PRs themselves on GitHub. Never push to `main`.

## Workflow

1. Branch from an up-to-date `main` (`feature/…`, `fix/…`, `docs/…`).
2. Make the change, then verify it (see below).
3. Commit, push, and open a PR. `gh pr create` has failed here before; use `gh api repos/yoyzoA/Ace/pulls -f title=… -f head=… -f base=main -F body=@file`.
4. Merging to `main` deploys automatically:
   - `ecommerce-store/**` → `deploy.yml`: site to S3, CloudFront invalidation, prerender, API to Elastic Beanstalk. About 10 minutes.
   - `admin-system/**` → `admin-release.yml`: Windows installer published as GitHub release `v1.0.<run>`. Installed apps auto-update through `electron-updater`.
   - `*.md`-only changes trigger neither.

## Hard rules

- **The repo is public. Never commit secrets:** no `.env` files, connection strings, passwords, AWS keys or JWT secrets. Elastic Beanstalk settings live in its environment properties. Admin settings live in `%APPDATA%\ACE Admin\admin-settings.env` on the shop PC. The installer must contain no secrets (`extraResources` excludes `.env*`).
- The admin server must stay bound to **127.0.0.1**. Don't expose admin routes through the public API. The one exception the owner approved: the phone app's `/api/mobile` routes on the store API, behind their own password (`MOBILE_ADMIN_PASSWORD`, `MOBILE_SESSION_SECRET`). They cover orders (list, view, mark delivered/cancelled) and stats only. Never add product, photo or price editing there.
- Order status logic exists twice: `admin-system/admin-backend/routes/orders.js` and `ecommerce-store/backend/mobile/orderStatus.js`. Change both together.
- New-order alerts (`services/push.js`) must never include customer details (name, phone, address), go only to phones with a current sign-in, and must never delay or fail an order.
- The photo upload IAM key may only have `s3:PutObject` on `acecomputerslb.com/uploads/*`. The deploy's `aws s3 sync --delete` must keep `--exclude "uploads/*"`.
- **Don't invent store facts** such as phone, prices, hours, Whish account number or reviews. The single source is `ecommerce-store/frontend/src/data/siteConfig.js`. There is deliberately no Whish number on the site: Whish customers get details on WhatsApp.
- Payment methods are only `COD` (cash) and `WHISH`. Validate on the server, and never trust prices or stock sent from the client.
- Keep the store API read-only for products.

## Data model (Product)

`name, price (USD), salePrice (USD or null), category, subcategory, brand, description, specs[{label,value}], images[], featured, published, condition ('new'|'used'), stock, reserved`

- `published: false` hides the product from the site but keeps it in the admin app.
- A sale applies only when `0 < salePrice < price`. The store API sends `salePrice` only then and charges it (`effectivePrice` in `orderController.js`); the website uses `utils/pricing.js` (`getPrice`, `isOnSale`) everywhere a price is shown, totalled, filtered or sorted.
- Available to sell = `stock - reserved`. An order reserves stock; **Completed** deducts it; **Cancelled** releases it. Order statuses: `Pending`, `Completed`, `Cancelled`.
- Orders have `deliveryMethod`: `delivery` (fee charged, `customer.location` required) or `pickup` (no fee, no location; collected at the store from `siteConfig.location`). Old orders without it are deliveries. The server charges from `DELIVERY_FEES` in `orderController.js`; the website only shows the fee from `frontend/src/utils/delivery.js`, so keep the two in step. **Completed** means delivered or picked up.
- Pickup orders can be marked ready in ACE Admin (`readyAt`, admin route `PATCH /admin/orders/:id/ready`); the status stays `Pending`. `customer.email` is optional. ACE Admin emails the customer through Amazon SES (`admin-backend/services/orderEmails.js`) when an order is marked ready, Completed or Cancelled, only if `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` and `MAIL_FROM` are set; a failed email never blocks the order change.
- Collections are derived in `frontend/src/data/collections.js`, not stored:
  - **Speakers**: name or subcategory matches speaker or soundbar.
  - **Second-hand**: `condition === 'used'`, or the name says used, refurbished or open box.
- Categories (with icons in `frontend/src/data/categoryIcons.js`): Laptops, Computer Components, Monitors & Displays, Gaming, Accessories, Cables & Adapters, Networking, Printers & Supplies, Audio, Security & Surveillance, Storage, Tablets, Gadgets & Electronics, Wearables, Smart Home, Office & Media, Tools & Mobility, Toys. Reuse these and don't add near-duplicates.
- **The model is duplicated** in `ecommerce-store/backend/models/` and `admin-system/admin-backend/models/`. Change both, plus the admin `productPayload` (`src/api/adminApi.js`) and the admin route `BULK_FIELDS` / create / update handlers.

## ACE points

- Points belong to a customer's phone number (no accounts). `phoneKey()` in `admin-backend/lib/points.js` turns any way of typing a Lebanese number into one key (`961` + national number). Rules there: 1 point per $1 of items paid, 100 points = $1 off, from 500, expire 12 months after the last completed order. The site explains them from `points` in `frontend/src/data/siteConfig.js`; keep the two in step.
- The website never shows or spends points: checkout only sends `usePoints`, saved as `order.pointsRequested`. Staff apply them in ACE Admin after confirming it's the customer (`PATCH /admin/orders/:id/points`), which sets `pointsUsed`, `pointsDiscount` and lowers `total`, and holds the points (`PointsAccount.held`).
- On Completed / Cancelled, `settleOrderPoints` (`admin-backend/services/points.js`) runs once per order (`order.pointsCounted`): spend + earn, or give back. **Count past orders** on the Customers & points page counts any Completed order not counted yet.
- Collections `pointsaccounts` and `pointsentries` are ACE Admin only. Order points fields are in both Order models.

## Website traffic

- The site counts its own page views: `trackPageView` in `frontend/src/utils/analytics.js` posts `{ path, first, referrer }` as text to `POST /api/visit` (skipped in mock builds and under automation). No cookies or visitor ids; `first` comes from `sessionStorage`.
- The store API (`controllers/visitController.js`, `utils/visits.js`) adds to daily counters in `sitevisits`: `{ day (Beirut), kind: total|path|source|device, key, count }`. Paths outside the site's pages, and product ids that don't exist, count as `/other`. Bots are skipped by user agent. Rate-limited by `VISIT_LIMIT_PER_HOUR`.
- New site routes go in `STATIC_PATHS` in `utils/visits.js` too, or they count as `/other`.
- ACE Admin reads `sitevisits` directly from Atlas (read-only model `admin-backend/models/SiteVisit.js`, keep in step) for its **Traffic** page: admin route `GET /admin/analytics/traffic?range=today|7d|30d|90d` (`services/traffic.js`, days from `lib/shopDays.js`). No traffic data goes through a public route.
- Google Analytics code exists but stays off unless `VITE_GA_MEASUREMENT_ID` is passed at build (deploy.yml doesn't).
- PR 19 (Android app) carries the same visit counter files; keep them identical so it merges cleanly.

## Product content

When asked to write or fix product information:
- **Name**: brand + model + the variant that matters (colour, storage, size, platform), e.g. `Minecraft (PS5)`.
- **Description**: 2–4 short paragraphs, or a line plus bullets. Cover what it is, who it's for, 3–5 key features, and must-knows (platform, region, compatibility, in the box, storage needed). No price, stock, phone numbers or links in the text.
- **Specs**: the 4–8 that matter, as label/value pairs.
- Look up current facts (release dates, ratings, requirements) rather than relying on memory, and flag anything uncertain. Offer an Arabic or short social version if useful.
- **Photos**: clean shot on a plain background, no watermarks or other shops' logos. Uploads are normalised to 800×800 WebP on white. Self-hosted catalog photos are `frontend/public/products/<productId>.webp`.

## Front-end conventions

- Tailwind tokens (`tailwind.config.js`, mirrored in `index.css`):
  - `accent` `#014fda` (buttons and links; white text on it)
  - `brand` `#3d7ff5`, `brandSoft` `#e8effd`
  - `ink` `#231f20`, `charcoal`, `muted` `#5e6166`, `line`, `mist`
  - The palette comes from the logo. Admin app tokens are RGB triplets in its `index.css`, with light and dark themes.
- Copy is plain, short and friendly, in sentence case. Say "cash or Whish", "pickup or delivery", "Batroun".
- Pages set their title and description with `usePageMeta`. New routes go in `App.jsx` **and** `scripts/generate-sitemap.mjs`.
- Search: after `vite build`, `postbuild` writes `sitemap.xml` and `dist/products/<id>/index.html` for every shown product (`scripts/generate-product-pages.mjs`, live-data builds only). Product structured data comes from `src/utils/productSeo.js`, shared by the product page and that script; keep them in step.
- Seasonal: `src/data/christmas.js` (`enabled`, `startsOn`/`endsOn`, `bannerProductIds`, `giftIds`). 147 photo-less products are hidden for the 2026 season.
- Must work at 390px phone width with no horizontal scroll. Check the header nav at 1024px too, since links have wrapped there before.

## Verifying changes

- Storefront: `cd ecommerce-store/frontend && npm run build`. For a visual check, build with `VITE_USE_MOCK_DATA=true` and screenshot key pages with Playwright at 1280px and 390px.
- Backends: `node --check` on changed files. The store API needs `MONGODB_URI` to actually run.
- Admin app: `cd admin-system/admin-desktop-app && npx vite build`. For a sample-data preview, use `VITE_ADMIN_MOCK=true npm run dev:renderer`.
- Builds rewrite tracked files in `ecommerce-store/frontend/dist/` and the admin `dist/`. Restore them with `git checkout -- <dist>` and don't commit build output.
- `package-lock.json` is git-ignored except the frontend's and the store backend's, so the admin workflow uses `npm install`, not `npm ci`.

## Known gotchas

- The owner's network sometimes fails `mongodb+srv` DNS lookups (`querySrv ETIMEOUT`/`ESERVFAIL`). Scripts accept `DNS_SERVERS=1.1.1.1,8.8.8.8`; the admin server (`admin-backend/lib/mongoAddress.js`) tries the network's DNS, then public DNS, then DNS over HTTPS (Cloudflare, Google), each time-limited; over HTTPS it rewrites the link to a standard `mongodb://` link with the servers filled in.
- Admin app "Can't reach the admin server" usually means Atlas Network Access doesn't allow the PC's current IP. The app now shows the actual reason.
- AWS resources are in **Frankfurt (eu-central-1)**. The console often opens in N. Virginia and shows "no environments".
- The Elastic Beanstalk security group allows only the CloudFront origin-facing prefix list. Changing EB configuration can reset it.
- Local Windows installer builds need `signAndEditExecutable: false` (already set). GitHub builds the installer normally.
- Bulk catalog changes: `ecommerce-store/backend/scripts/apply_catalog.js` previews by default, and `--apply` writes after backing up. Only apply photo changes after the site with those photos has deployed.

## Open items (owner to do in AWS/Atlas)

- CloudFront (API): add a `/api/visit` behavior with CachingDisabled + AllViewerExceptHostHeader so the visit counter sees the real browser (README section 10, "Visit counter").

- CloudFront (website): set default root object `index.html`, attach the `spa-clean-urls` viewer-request function, and return `/index.html` with **200** for 403 and 404. Until then every page address answers Google with an error code and the site isn't indexed. Steps: `ecommerce-store/deployment/google-search.md`. Also attach a security-headers policy.
- Google Search Console (DNS-verified domain property, submit `sitemap.xml`) and the Google Business Profile website link. Same guide.
- MFA on the AWS root user and the IAM user.
- Atlas: restrict Network Access to the EB server IP and the shop PC, and use a strong DB password.
- Create the `ace-admin-uploads` IAM user and key for photo uploads (see README section 10).
- 6 speakers and the other photo-less products need photos before they can be shown.
