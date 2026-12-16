# Getting acecomputerslb.com into Google search

What's in the code (done on every deploy):

- `robots.txt` lets every search engine in and points to the sitemap.
- `sitemap.xml` lists every page and every product shown on the site, with the date each product last changed.
- The main pages (home, products, about, FAQ, contact, promotions, second-hand, Christmas) are saved as finished HTML after each deploy.
- Every product gets its own page file (`products/<id>/index.html`) with its own title, description, photo, price, stock and Product data that Google uses for price and stock in results.
- Pages that don't exist tell Google not to list them.

What only you can do is below. **Do step 1 first.** Until it's done, Google gets an error for every page
except the files themselves, so nothing else here helps.

---

## 1. Fix three CloudFront settings (about 10 minutes, once)

Right now `https://acecomputerslb.com/` and every page address such as `/about` or `/products/…` answer
with an error code. Visitors still see the site because the error page *is* the site, but Google treats
an error code as "this page doesn't exist" and won't list it.

Sign in to the AWS console. CloudFront is global, so the region doesn't matter here.

**a. Default root object**

1. Open **CloudFront → Distributions** and click the distribution with ID **E3A66148P05R1M** (acecomputerslb.com).
2. On the **General** tab, under **Settings**, click **Edit**.
3. In **Default root object**, type `index.html`.
4. Click **Save changes**.

**b. The clean-address function**

1. In the left menu, click **Functions**, then **Create function**.
   If one named `spa-clean-urls` is already listed, click it and skip to step 4.
2. Name: `spa-clean-urls`. Runtime: **cloudfront-js-2.0**. Click **Create function**.
3. On the **Build** tab, delete the sample code and paste the whole content of
   `ecommerce-store/deployment/cloudfront-functions/spa-clean-urls.js` from GitHub. Click **Save changes**.
4. Open the **Publish** tab and click **Publish function**.
5. Under **Associated distributions**, click **Add association**:
   Distribution **E3A66148P05R1M**, Event type **Viewer Request**, Cache behavior **Default (\*)**.
   Click **Add association**.

**c. Error pages**

1. Back in **Distributions → E3A66148P05R1M**, open the **Error pages** tab.
2. If there's a row for **403**, select it and click **Edit**. Otherwise click **Create custom error response**.
   Set: HTTP error code **403**, Customize error response **Yes**, Response page path `/index.html`,
   HTTP response code **200**. Save.
3. Do the same for **404**.

Wait until the distribution's **Last modified** column shows a date instead of **Deploying** (a few minutes).

**What success looks like:** in Search Console (step 3), **URL inspection → Test live URL** on
`https://acecomputerslb.com/about` says **Page can be indexed** and **Page fetch: Successful**.

## 2. Deploy once

Merging the pull request that added this file deploys the site, which creates the product page files.
After that every deploy keeps them up to date. Products you add in the admin app get their page file at
the next deploy; until then they still work, Google just reads them a little later.

## 3. Google Search Console (about 15 minutes, once)

1. Go to <https://search.google.com/search-console> and sign in with the shop's Google account.
2. Click **Add property**, choose **Domain**, type `acecomputerslb.com`, and click **Continue**.
3. Google shows a **TXT record**. Copy it.
4. Add it where the domain's DNS is managed.
   If that's AWS: **Route 53 → Hosted zones → acecomputerslb.com → Create record**, Record type **TXT**,
   leave Record name empty, paste the value (keep the quotes), **Create records**.
   If the domain is managed somewhere else, add a TXT record there the same way.
5. Back in Search Console, click **Verify**. It can take from a few minutes to a day; you can come back later.
6. When verified, open **Sitemaps**, type `sitemap.xml` and click **Submit**. Status should say **Success**.
7. Open **URL inspection**, paste `https://acecomputerslb.com/` and click **Request indexing**.
   Do the same for `/products`, `/contact`, `/about` and a few best-selling products.
   Google allows about 10 of these a day; the sitemap covers the rest.

**What to expect:** the home page and main pages usually appear within a few days to two weeks; the full
catalog over the following weeks. Check **Pages** in Search Console to watch the count of indexed pages grow.
Searches like "ACE Computers Batroun" are the first to show the site; general searches like "laptop
Lebanon" take longer and depend on links and reviews.

Optional: Bing and DuckDuckGo use Bing's index. At <https://www.bing.com/webmasters> you can sign in and
choose **Import from Google Search Console**.

## 4. Google Business Profile (the map listing)

The shop already has a Google Maps listing with reviews. Making sure you control it and that it links to
the website is the quickest way for people searching the shop's name to reach the site.

1. Go to <https://business.google.com> with the shop's Google account.
2. Search for **Ace Computers sarl** in Batroun. If it says someone else manages it or it isn't claimed,
   follow **Claim this business**. Google picks how to verify you (phone, email, video or postcard).
3. When you manage it, open **Edit profile → Contact → Website** and enter `https://acecomputerslb.com`.
   Check the hours, phone and address match the site.

Also put `https://acecomputerslb.com` in the Facebook, Instagram and TikTok profile links. Links from
your own pages help Google find and trust the site.
