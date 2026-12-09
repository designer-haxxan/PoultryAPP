# Poultry Munshi

An offline-first, phone-first farm manager for **Pakistani broiler and layer farms**. It runs as a static PWA with no build step and no server.
HTML5 · ES modules · jQuery · Bootstrap 5 (RTL build for Urdu) · Bootstrap Icons · IndexedDB · Service Worker.

Sign-in uses the **eposwala login API**. Your farm data stays on the phone, with no sync between devices (see *Limits*).

## What it does

| Area | What you get |
|---|---|
| **Home** | Today at a glance: running flocks, logs still to fill, vaccines due, feed days left, money to get / to pay, cash in hand, profit by period, ageing of money owed. |
| **Daily log** | One card per running flock: deaths (morning/evening), feed bags, weight, water, culls, brooder fuel, medicine given. Layer flocks also log eggs by grade, broken, egg weight. Big +/- steppers, one-tap *Save all changed*. |
| **Flocks** | Houses (sheds) and flocks (batches). Start a flock = chicks bill + vaccine schedule in one step. Per-flock overview, money, log, health and a closing report (FCR, EPEF, livability, cost/kg, profit; HDP for layers) that can be shared as PDF or WhatsApp. Compare flocks side by side. |
| **Money** | Sales (birds by kg/count, eggs by peti/tray/dozen), purchases (feed, chicks, medicine, fuel, litter, other), expenses, cash received / paid (single or bulk grid), settlement between parties, transfers between cash / bank / munshi cash. Full register with filters, CSV and PDF. |
| **Parties** | Buyers and suppliers with running balance, statements, WhatsApp reminders. |
| **Health** | Vaccine schedule per flock (late / today / soon / later), disease cases, treatment given. |
| **Stock** | Feed, fuel and medicine left, worked out from purchases minus daily-log use; feed price by company. |
| **Team** | Staff, tap-to-cycle attendance calendar, salary worked out from attendance, advances, payroll. |
| **Partners / Assets** | Investors with profit share and capital in/out; sheds, generators and equipment. |
| **Market rates** | Rates you type per city (broiler live, eggs, chicks), history and trend chart. |
| **Reports** | 12 reports with CSV / PDF: P&L, flock comparison, sales, purchases, suppliers, customers, expenses, who owes whom, daily log, eggs, cash flow, feed. |
| **Ask Munshi** | A chat about your own data in Roman Urdu, Urdu or English ("kaunsa flock behtar chal raha hai?", "kis se kitna paisa lena hai?"). Answers come from your records and show which data they used. See *Copilot* below. |
| **Settings** | Language (English / اردو with full RTL), FCR mode, once or twice daily log, feed bag size, goal weight, cycle days, farms and houses, roles and PINs, lists, WhatsApp country code, backup and restore. |

Roles: owner, partner, munshi, doctor, worker. Each role sees only what it needs (a worker only fills the daily log, nobody but the owner sees backup and delete).

## How the numbers work

- Money is one list of entries (`sale | purchase | expense | receive | pay | settle | transfer | capital`). Party balances and account balances are always calculated from it, never stored.
- Day 1 is the arrival date. FCR = feed kg ÷ (sold kg + kg still in the shed); set *FCR counts sold only* in settings for the strict version. EPEF = (livability % × average kg × 100) ÷ (days × FCR).
- Costs with no flock (rent, electricity, salaries) are shared across the flocks running that day, weighted by birds placed.
- Alerts: daily deaths above 0.5 % (warn) / 1 % (urgent); flock mortality above 5 % / 8 %.
- Eggs: tray = 30, peti = 360. Feed bag = 50 kg (changeable).

## Sign-in (eposwala login API)

Accounts are created on the eposwala server (not in the app). The app signs in against `CONFIG.AUTH_API_BASE` (default `https://eposwala.com/api`):

```
POST /api/login   Content-Type: application/json
{ "username": "...", "password": "...", "deviceId": "..." }
200  → { "token": "...", "expiresAt": <unix ms>, "username": "..." }
!200 → { "error": "missing_fields" | "invalid_credentials" | "device_mismatch" | "account_disabled" | "account_expired" | "demo_expired" | "too_many_attempts" | "password_expired" }
```

- **Internet is needed only to sign in.** The session `{ token, expiresAt, username }` is kept in `localStorage["pm.account"]` and the app works offline until `expiresAt`. At expiry (checked on start, every minute and on every screen change) it returns to the sign-in screen. Passwords are never stored.
- **One phone per account.** `deviceId` is created once per browser (`localStorage["minipos.deviceId"]`); the server binds the account to it. Moving phones goes through support (`CONFIG.SUPPORT_PHONE`).
- **Then the people on the phone.** After the account signs in, the owner, munshi, worker, etc. (roles in Settings → Team) pick their name and PIN as before. *Sign out of account* in the account menu ends the account session.
- **CORS.** The server must allow the origin the app is served from (`Cors:AllowedOrigin(s)` in the auth server config). Until it does, sign-in from that origin fails with "Could not reach the login server". `localhost` is not allowed by default.
- Set `AUTH_API_BASE` and `SUPPORT_PHONE` in `js/config.js` if they differ.

## Copilot (Ask Munshi)

The model is DeepSeek.

- **How it answers.** The model does not get the database and does not do the sums. It asks for figures through ~14 read-only tools (`js/services/copilot-tools.js`: farm overview, flock list with rankings, flock report, daily log, money summary, balances, ledger search, stock, vaccines, rates, team, partners). The tools run on the phone against the same numbers the screens show (`calc.js`), so the answer matches the app. Money tools are only offered to roles that may see money.
- **Language.** The reply language is detected from the question (Roman Urdu / Urdu script / English) and enforced.
- **Privacy.** Only the figures a question needs are sent to DeepSeek. The first use asks for consent. It needs the internet; everything else still works offline.
- **Key.** The app reads `DEEPSEEK_API_KEY` from `ai.env` (or `.env` when testing locally) next to `index.html` and calls DeepSeek directly (DeepSeek allows browser calls).
  - **Live site:** add the key as the repository secret `DEEPSEEK_API_KEY` (Settings → Secrets and variables → Actions) and set Settings → Pages → Source to *GitHub Actions*. `.github/workflows/pages.yml` writes `ai.env` from the secret when it deploys, so the key is never committed.
  - **Local:** put it in `.env` (git-ignored).
  - **It is still public.** Anything inside the published site can be read by visitors. Use a test key with a spending limit and revoke it if abused. GitHub also blocks commits that contain a DeepSeek key, which is why the key must not be committed.
- **Server route (production).** If there is no `.env`, the app posts to `{AI_API_BASE}/copilot` with the account token in the body. Copy `server/CopilotController.cs` into the auth server's `Controllers/` and set `DeepSeek:ApiKey` in that server's `appsettings.json`. The server fixes the model and limits, and allows 80 model calls per account per 10 minutes. For local testing of this route, run `node server/dev-proxy.mjs` (reads `.env.local`, git-ignored).
- **Limits.** It reads data only; it cannot add or change records. It is not a vet. Answers can still be wrong: check the figures against the screens for important decisions.

## Run it

```powershell
python -m http.server 8766
```

Open <http://localhost:8766>. The service worker is only registered on `localhost` when you add `?sw=1`, so normal development is never served from cache. On a real host (HTTPS) it registers automatically and the app works offline after the first load.

First launch: create the owner and the farm, or choose **Try with sample data** to explore with made-up data (remove it any time from Settings).

## Files

```
index.html          App shell, CSP
manifest.json       PWA manifest
service-worker.js   Precache of shell + CDN libraries
css/poultry.css     All styling
js/app.js           Boot, router (hash routes), menus, quick add
js/config.js        Versions
js/core/            utils, settings, ui helpers, shared views, charts, share (PDF/WhatsApp), lang + ur-dict (Urdu)
js/db/schema.js     IndexedDB schema
server/             Copilot proxy: dev-proxy.mjs (local testing) and CopilotController.cs (production)
js/services/        store (in-memory + IndexedDB), calc (all derived figures), auth, demo data
js/modules/         one file per screen (home, daily, flocks, money, health, stock, ...)
```

A module is `{ render(el, ctx), destroy?, live? }`. `live: true` re-renders on `data:changed`.

## Urdu

`js/core/lang.js` translates every text node, placeholder and title through `js/core/ur-dict.js` (exact phrases plus regex patterns for lines with numbers and names) and switches Bootstrap to its RTL build. Names you type (flocks, parties, staff) stay as you wrote them. If you add UI text, add it to the dictionary.

## Limits (be honest with your users)

- **No sync.** Data lives in one phone's browser storage. Take a backup (Settings → Backup) often and before changing phones. Clearing browser data erases the farm.
- **The account sign-in is real; the per-person PIN is a casual lock.** The PIN only separates people on a shared phone. Anyone with the phone and developer tools can read the data.
- **Market rates are typed in by hand.** Nothing is downloaded.
- **Vaccine schedules are common starting points**, editable per flock. Confirm with your poultry doctor.
- Ask Munshi needs the internet and a configured server key; no bird-level weights from a scale, no multi-farm consolidated sync.
- The sample farm is invented.
