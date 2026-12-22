# QuickBooks → website stock sync

Every morning the website's stock, prices and new items follow QuickBooks 2015, the shop's main stock
system. Nobody has to type stock twice.

```
10:00  QuickBooks PC        reads QuickBooks + the website catalog ──► private GitHub repo "ace-stock-sync"
10:15  Claude (scheduled)   links QuickBooks items to website products,
                            writes today's change list ──────────────► changes/<date>.json
~10:20 QuickBooks PC        checks the list again, applies it to the website database ──► applied/<date>.json
       Claude               writes the morning report ───────────────► reports/<date>.md + phone notification
```

If the QuickBooks PC is off at 10:00, that day is skipped. Nothing runs later, and the website keeps yesterday's values.

## What changes, and what never does

- **Stock** = QuickBooks quantity on hand (negative counts become 0). Pending online orders stay reserved on top.
- **Price** = QuickBooks sales price (USD). Items with no QuickBooks price keep their website price.
- **New QuickBooks items** that are real products in stock become **hidden drafts** on the website. They have no photo yet. Add a photo in the admin app and switch them on.
- **Never touched**: names, photos, descriptions, categories and the Shown/Hidden switch of existing products, and products that aren't in QuickBooks.

## Safety checks (run again on the PC before anything is written)

- The change list must be for today and made from this morning's export.
- Price changes bigger than ±50% are **held** and listed in the report. If QuickBooks is right, set the same price in the admin app.
- If more than 60% of linked products would change at once, or QuickBooks suddenly returns less than half the usual items, **nothing** is applied.
- A product edited in the admin app after 10:00 is skipped that day, so your edit wins.
- At most 50 new drafts a day. Every changed product is backed up first in `C:\AceSync\backups`.
- No purchase costs, vendors or customer data leave the QuickBooks PC.
- `"mode": "preview"` (the starting setting) works out and reports everything but changes nothing.

## One-time setup

### 1. GitHub: a private repository and a token
1. github.com → **+** (top right) → **New repository**. Name: `ace-stock-sync`. Choose **Private**, tick **Add a README file**, then **Create repository**. Tell Claude, which adds its instructions there.
2. github.com → your photo → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
   - Name: `ACE stock sync`. Expiration: 1 year. Put a reminder in your calendar to renew it.
   - Repository access: **Only select repositories** → `ace-stock-sync`.
   - Permissions → Repository permissions → **Contents: Read and write**.
   - **Generate token** and copy it (starts with `github_pat_`). You only see it once.

### 2. MongoDB Atlas: a login that can only change products
1. cloud.mongodb.com → your project → **Database Access** → **Custom Roles** → **Add New Custom Role**. Name: `stockSync`.
   - Action **find**, **insert**, **update** → database: the one in your website's connection string → collection `products`.
   - Same three actions for collections `brands` and `categories`. Then **Add Custom Role**.
2. **Database Users** → **Add New Database User**. Username `stock-sync`, **Autogenerate Secure Password** (copy it). Under Database User Privileges, choose the custom role `stockSync`. **Add User**.
3. **Network Access** → **Add IP Address** → on the QuickBooks PC use **Add Current IP Address** → **Confirm**.
4. Connection string: **Database** → **Connect** → **Drivers**. Copy it, put in `stock-sync` and its password, and add the database name before the `?` (same as the website's).

### 3. The QuickBooks PC
1. Unzip `ace-stock-sync.zip` to `C:\AceSync`. It includes Node.js for Windows 7.
   To try reading QuickBooks before anything else is set up: open QuickBooks as Admin in single-user mode,
   double-click **`try-quickbooks.cmd`**, allow access when QuickBooks asks, and check the list that opens in Excel.
   It changes nothing and needs no settings.
2. Copy `config.example.json` to `config.json` and open it with Notepad:
   - `companyFile`: full path of the company file (`.QBW`), with every `\` written as `\\`. In QuickBooks: **F2** shows the path under "Location".
   - `mongodbUri`: the connection string from step 2.4.
   - `github.token`: the token from step 1.2.
   - Leave `"mode": "preview"` for now.
3. Open QuickBooks, sign in as **Admin**, and switch to **single-user mode** (File menu).
4. Double-click **`test.cmd`**. QuickBooks asks whether to allow "ACE Website Stock Sync". Choose **Yes, always; allow access even if QuickBooks is not running**, pick the Admin user, **Continue**, then **Done**.
   The window should end with **All good**. Fix anything marked FAILED and run it again.
5. Double-click **`install-task.cmd`** (if it fails: right-click → Run as administrator). It creates the 10:00 daily task. It runs hidden, only while you're signed in, and a day missed because the PC was off is skipped.

### 4. Go live
Leave it in preview mode for a few days and read the reports (`reports/` in the repo and the phone notification). When they look right, change `"mode": "preview"` to `"mode": "apply"` in `config.json`.

## Day to day

- **Report**: each morning in the `ace-stock-sync` repo under `reports/`, and as a notification.
- **"Needs your answer"** items: write the answer in `decisions.md` in that repo (for example `LOGI G102 → Logitech G102 Lightsync mouse` or `INSTALL WINDOWS → ignore`), or just tell Claude.
- **Run it now** (on the QuickBooks PC): `schtasks /run /tn "ACE stock sync"`. Claude's part only runs at 10:15, so outside the morning slot the PC will wait, then stop with "no change list" and change nothing.
- **Logs**: `C:\AceSync\logs`. **Undo**: backups of every changed product are in `C:\AceSync\backups`.
- **Stop it**: `schtasks /delete /tn "ACE stock sync" /f`.

## For developers

- `sync.js`: the PC job (`test`, `run`). `lib/qb.js` + `qb-export.ps1`: qbXML `ItemInventoryQueryRq` through `QBXMLRP2.RequestProcessor` in 32-bit PowerShell 2.0+. `lib/db.js`: MongoDB driver 4.17. `lib/github.js`: contents API.
- `lib/plan.js`: change list and safety checks, shared by Claude and the PC. `claude/plan-cli.js`: Claude's helper. `claude/SYNC-REPO-CLAUDE.md`: the routine's instructions, copied into the private repo as `CLAUDE.md`.
- Must run on **Node 12** (last Node for Windows 7): no `?.`, no `??`, no `fs/promises` imports, and dependencies pinned to versions that support Node 12.
- `node selftest/run.js`: offline test with fake QuickBooks, GitHub and database. Run it under Node 12.
