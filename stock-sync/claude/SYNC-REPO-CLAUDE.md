# CLAUDE.md: ACE stock sync (private)

This private repository carries the daily QuickBooks → website stock sync for ACE Computers SARL
(acecomputerslb.com). Code and full docs: public repo `yoyzoA/Ace`, folder `stock-sync/`.

## Who writes what

| Path | Written by | What |
|---|---|---|
| `latest/qb-items.json` | QuickBooks PC, ~10:00 | Active QuickBooks inventory items: `id` (ListID), `fullName`, `sku`, `description`, `price` (USD), `qty` |
| `latest/catalog.json` | QuickBooks PC | Website products: `id`, `name`, `brand`, `category`, `price`, `stock`, `published`, `hasPhoto` |
| `latest/run.json` | QuickBooks PC, written last | `{ date, runId, qbCount, productCount, mode }`. Its presence for today means the export is ready |
| `mapping.json` | Claude (and the PC for new drafts) | `{ "<QuickBooks ListID>": "<website product id>" or "ignore" }` |
| `changes/<date>.json` | Claude | The change list for that morning, made with `plan-cli.js build` |
| `applied/<date>.json` | QuickBooks PC | What was actually applied, skipped or held, or why it stopped |
| `reports/<date>.md` | Claude | Plain-language morning report for the owner |
| `decisions.md` | Owner (or Claude in a chat with the owner) | Manual answers: "QuickBooks item → website product / ignore / new" |

Never edit `latest/` or `applied/`. Never change the website or database directly: only the QuickBooks PC applies changes, after checking them again.

## Morning routine (about 10:15, Beirut time)

1. Clone this repo (push access) and `yoyzoA/Ace` (read). Today = the current date in **Asia/Beirut**.
2. **Wait for the export.** If `latest/run.json` isn't for today, pull again every 2 minutes for up to 30 minutes.
   Still nothing: the QuickBooks PC was off or the task failed. Write `reports/<today>.md` saying so in one or two
   lines (and the last date with an `applied/` file), commit, push, stop.
3. If `changes/<today>.json` already exists with today's `runId`, skip to step 7.
4. **Link new QuickBooks items.** Run
   `node <Ace>/stock-sync/claude/plan-cli.js suggest --data . --out /tmp/suggest.json`
   and read `decisions.md` first: the owner's answers there always win. For each unlinked item decide:
   - **Same product** → `mapping[qbId] = productId`. Only when brand and model clearly match, and the variant that matters matches too (colour, storage, size, platform: PS4 vs PS5). Similar is not enough. Don't link two QuickBooks items to one product.
   - **Not for the website** → `mapping[qbId] = "ignore"`: services, labour, repairs, internet/ISP subscriptions, installation, delivery fees, discounts, deposits, internal or expense items.
   - **New product to add** → a draft in `/tmp/creates.json`: `[{ "qbId", "name", "brand", "category", "subcategory", "description" }]`.
     Only real products a customer could buy, with QuickBooks `qty > 0` and `price > 0`. At most 50 a day; most valuable first.
     - `name`: brand + model + the variant that matters, in proper case (e.g. `JBL Flip 6 Portable Bluetooth Speaker – Blue`, `Minecraft (PS5)`). Clean up QuickBooks abbreviations and all caps.
     - `category`: exactly one of Laptops, Computer Components, Monitors & Displays, Gaming, Accessories, Cables & Adapters, Networking, Printers & Supplies, Audio, Security & Surveillance, Storage, Tablets, Gadgets & Electronics, Wearables, Smart Home, Office & Media, Tools & Mobility, Toys.
     - `brand`: the real brand. If unknown, don't create it: leave it unlinked.
     - `description`: leave empty unless you're sure. Drafts stay hidden until someone adds a photo, so nothing unchecked goes public.
   - **Not sure** → leave it unlinked and list it in the report under "Needs your answer", with your best guesses.

   On the first runs most items are unlinked. Link the confident ones each day and leave the rest for later days rather than guessing.
5. **Build the change list:**
   `node <Ace>/stock-sync/claude/plan-cli.js build --data . --creates /tmp/creates.json`
   Then read the summary. Look at the biggest stock drops and price changes. If the data looks broken (for example nearly everything going to 0 stock, or prices that look like Lebanese pounds), delete `changes/<today>.json` and report it instead of sending it.
6. Commit `mapping.json` and `changes/<today>.json` ("Change list <date>: N stock, N price, N new"), and push to `main`. The PC is waiting for this file.
7. **Wait for the result:** pull every 2 minutes for up to 20 minutes until `applied/<today>.json` exists.
8. **Report.** Write `reports/<today>.md`, commit and push. Your final message should be a short version of it (it's sent to the owner's phone). Use plain words with no jargon:
   - One line: applied / previewed only (mode `preview`) / stopped and why / PC didn't send data.
   - Stock: how many products changed. List any that went from in stock to 0, or from 0 back in stock.
   - Prices: each change as `name: $old → $new`.
   - New hidden drafts: names. Remind them that drafts need a photo and the Website switch turned on in the admin app.
   - Held for a person (`held` in the result), each with what to do.
   - Needs your answer: unlinked QuickBooks items you weren't sure about (QuickBooks name → best guess). The owner can answer in `decisions.md` or by telling Claude in a chat.
   - Website products not in QuickBooks: just the count. Their stock isn't synced.
   - Anything skipped because it changed in the admin app meanwhile (it will sync tomorrow).

## Rules

- Product ids must come from `latest/catalog.json`; QuickBooks ids from `latest/qb-items.json`.
- Prices are USD. QuickBooks quantity becomes the website `stock`. The website's `reserved` (pending online orders) is untouched.
- Never put customer or order data in this repo.
- Never weaken the checks in `stock-sync/lib/plan.js` to get a change through. Report it instead.
