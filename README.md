# CartWhim

Online store for Pakistan, built with Next.js 15 (App Router), TypeScript and Tailwind CSS v4. Hosted on **Cloudflare Workers** (via the OpenNext adapter) with orders stored in **Cloudflare D1**.

## What's included

- Home page with hero, categories, trending and deals
- Catalog with search, category filter and sorting
- Product pages with discount, stock, Buy now and "Order on WhatsApp"
- Cart saved in the browser, free delivery progress bar
- Checkout with Cash on Delivery, Pakistani mobile number validation and city list
- Order confirmation and order tracking by order number + phone
- Customer accounts: sign up / log in with email or mobile number, order history, saved delivery address that fills checkout automatically. Guest orders placed earlier with the same mobile number are linked when the account is created
- Mobile-first design: app-style bottom tab bar, slide-out cart with free delivery progress, sticky "Buy now" bar on product pages, swipeable product rows, flash deals with countdown, wishlist and recently viewed, delivery date estimate by city, "Add to Home Screen" support
- SEO: category landing pages (`/category/...`), "Price in Pakistan" product titles, canonical URLs, sitemap.xml, robots.txt, structured data (Product with PKR price, shipping and return policy, Breadcrumbs, FAQ, Organization, site search), auto-generated share images for WhatsApp/Facebook, search and filter pages kept out of Google
- Admin orders page at `/admin/orders` (password protected) that splits every order by supplier
- Multiple dropshipping suppliers (HHC Dropshipping, Oshi Dropshipping, add more in `src/lib/suppliers.ts`)

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # set ADMIN_PASSWORD
cp .dev.vars .env.local          # same values, used by `next dev`
npm run db:migrate:local         # creates the local D1 database
npm run dev                      # http://localhost:3000 (fast refresh)
npm run preview                  # runs the real Cloudflare build locally
```

## Where to change things

| What                                                           | File                                        |
| -------------------------------------------------------------- | ------------------------------------------- |
| Store name, WhatsApp number, delivery fee, free delivery limit | `src/lib/store-config.ts`                   |
| Products and categories                                        | `src/lib/catalog.ts`                        |
| Suppliers                                                      | `src/lib/suppliers.ts`                      |
| Brand colours and fonts                                        | `src/app/globals.css`, `src/app/layout.tsx` |
| Database tables                                                | `migrations/`                               |

Each product has a `supplier` (id from `suppliers.ts`), an optional `supplierSku` (the supplier's product code) and an optional `cost` (what the supplier charges you). These are never shown to shoppers. Real photos go in `public/products/` and are listed in the product's `images` array; until then a branded placeholder is shown.

## Deploy to Cloudflare

Same setup as LaunchWright: Cloudflare builds and deploys straight from GitHub on every push to `main`.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com) open **Workers & Pages → Create → Import a repository** and pick `cartwhim`.
2. Project name: `cartwhim` (must match `name` in `wrangler.jsonc`).
3. Build command: `npm run build` (the default is fine)
4. Deploy command: `npm run cf-deploy`
   (applies any new files in `migrations/` to the `cartwhim` D1 database, then deploys the Worker, so new code never runs against an older database)
5. Click **Deploy**. The site goes live at `https://cartwhim.<your-subdomain>.workers.dev`.
6. After the first deploy, open the Worker's **Settings → Variables and secrets**, add a secret `ADMIN_PASSWORD`, and redeploy. It is kept on later deploys.
7. When you buy the domain, add `cartwhim.pk` and `www.cartwhim.pk` under **Settings → Domains & Routes** (the domain's nameservers must point to Cloudflare).

Deploying from your own computer instead: `npx wrangler login`, then `npm run deploy`.

## Admin

Orders: `/admin/orders` (browser asks for a password: any username, password = `ADMIN_PASSWORD`). Each order is split by supplier and you can change its status (placed, confirmed, dispatched, delivered, cancelled). Customers see the status on `/track-order`.

## SEO checklist after going live

1. Add the site to [Google Search Console](https://search.google.com/search-console) and submit `https://cartwhim.pk/sitemap.xml`. Put the verification code in the `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` variable.
2. Create a Google Business Profile for CartWhim.
3. Use real product photos (several per product) and write your own descriptions; don't copy the supplier's text.
4. **Replace the sample ratings and review counts** in `catalog.ts` with real customer reviews, or remove them. Google penalises made-up ratings in structured data.

## Not done yet

- Put your real WhatsApp Business number and support email in `store-config.ts`.
- JazzCash / Easypaisa / card payments are shown as "coming soon".

## Adding products with photos (3D scroll pages)

Open `/admin/products` (same password as Orders) and press **Add product**. Fill in the details, add 3 to 8 photos
and save. Photos are resized in your browser and stored in Cloudflare D1, so no extra storage service is needed.
Any product with 3 or more photos gets a 3D scroll section on its own page (untick "Show 3D scroll animation" to turn it
off). Built-in products can get photos too, from the **Photos** link in the same list.

Run the new migration once on the live database before using it:

```bash
npm run db:migrate:remote   # production
npm run db:migrate:local    # local dev
```

## Importing products from HHC Dropshipping

CartWhim talks to HHC's developer API, so you can import HHC products (with photos, cost and stock) from `/admin/hhc`.

1. In HHC, open **Tools → Integration & Apps** and press **Create App**. Copy the app key.
2. In Cloudflare, open **Workers & Pages → cartwhim → Settings → Variables and Secrets** and add a **secret** named
   `HHC_APP_KEY` with that key. (Never put the key in the code or share it in chat.)
3. Open `/admin/hhc`, press **Link key to website** once, then search HHC and press **Import to CartWhim** on any product.

Pricing: each product sells at HHC's cost plus your margin (Rs. 500 by default, allowed 500 to 1,000), rounded up to end in 9.
A struck-through "was" price about 45% higher is shown with a discount badge.

Imported products get HHC as their supplier and the HHC product id as their supplier code (`1234`, or `1234-v99` for a
variation), so the Orders page shows exactly which HHC product to book. Press **Update stock & costs from HHC** daily:
it refreshes cost and stock, sets stock to 0 for anything HHC no longer has, and warns you if HHC's cost has reached your
price. Your prices are never changed automatically.

Photos are HHC's own photos, copied as they are. Tick **Light photo touch-up** before importing to put each photo on a
clean white square and make it slightly brighter and sharper. It never crops or changes how the product looks.

## Full-quality photos and videos (4K)

Photos and videos live in the Cloudflare R2 bucket `cartwhim-media` (binding `MEDIA`, free up to 10 GB). HHC's videos
are never copied: they stay linked from HHC. If `r2_buckets` is removed from `wrangler.jsonc`, imports link HHC's
photos too, uploads take photos up to 1.8 MB, and video uploads and 4K are switched off. Photos are kept byte for byte as uploaded or as HHC sends them, and videos are never re-encoded.
On any product in `/admin/products`, open **Photos & videos** to add or delete photos (up to 8, 40 MB each) and
videos (up to 3, MP4/MOV/WebM, 95 MB each). Shoppers' phones get resized copies of the 4K photos, so pages stay fast.

### Import the passed products

`/admin/hhc` → **Import passed products**. The list (`src/data/passed-products.json`, best score first) is built from
the product hunt with `python3 scripts/build-passed-list.py rows.json`. Choose how many (default the top 1,000) and press
Start. Keep the tab open; you can pause and resume. Each product is priced at today's HHC cost plus your profit policy.
Names that look like a brand/cartoon copy or a health claim are imported **hidden** so you can check them first.

### Sharpen photos to 4K on your PC (free)

HHC's photos are about 1000px wide. `scripts/upscale-4k/run-upscale.bat` (Windows, needs Python) sharpens every photo
that is not 4K yet with the Real-ESRGAN AI model on your PC's graphics (built-in AMD Radeon works), best products first.
Each 4K photo is shrunk back and compared with the original; if the shape, colours or details changed, the original is
kept. The original is never deleted. Stop with Ctrl+C and run again to continue. Progress shows live on `/admin/hhc`.

## Logging, errors and uptime

**Logs.** Server code logs one JSON line per event with `log.info / log.warn / log.error` from `src/lib/log.ts`
(e.g. `order.placed`, `auth.login_failed`, `hhc.sync_failed`). Cloudflare Workers Logs is already on
(`observability` in `wrangler.jsonc`), so open Workers & Pages > cartwhim > Logs and filter by `event`, `level` or
`orderId`. Passwords, tokens, cookies, phone numbers, emails, addresses and card numbers are replaced with
`[redacted]` before anything is written. Set `LOG_LEVEL` (debug, info, warn, error) to change how much is kept.
Pino is not used: it relies on Node threads and file handles that Workers don't have, and Workers Logs already
indexes JSON lines.

**Errors (Sentry).** Every uncaught server error (route handlers, server actions, pages; via `src/instrumentation.ts`),
every `log.error`, and every browser crash or error page goes to Sentry once `SENTRY_DSN` is set:

1. Sign up at sentry.io (free Developer plan), create a project of type "Next.js", and copy its DSN
   (Settings > Projects > cartwhim > Client Keys (DSN)).
2. Cloudflare dashboard > Workers & Pages > cartwhim > Settings > Variables and Secrets > add `SENTRY_DSN`
   (type Text is fine: a DSN can only send events). Optional: `SENTRY_ENVIRONMENT` (default `production`).
3. Redeploy or wait for the next deploy. No rebuild is needed for the browser: the page reads the DSN at request time.

Without a DSN nothing is sent and errors are only logged. Each Worker instance sends at most 10 errors a minute and
each browser page at most 5, so a crash loop can't use up the free quota. Errors carry the Worker version id
(`CF_VERSION_METADATA`) as the release.

**Uptime.** `GET /api/health` returns `200 {"status":"ok"}` when the Worker and D1 answer and `503` when D1 is down.
It runs `SELECT 1`, which reads no table rows, so frequent pings cost nothing on the D1 free plan.
In UptimeRobot (free, every 5 minutes) or Better Stack (free, every 3 minutes) add an HTTP(S) monitor for
`https://<your domain>/api/health`, optionally a keyword check for `"ok"`, and turn on email or app alerts.

## Tests

```bash
npm test               # run every unit test (about 3 seconds)
npm run test:coverage  # same, with a coverage report
npm run typecheck      # TypeScript for the app and the tests
```

Tests live in `test/` and use [Vitest](https://vitest.dev). Database code runs against an in-memory SQLite
database built from the real files in `migrations/` (D1 is SQLite), and R2, the Cloudflare cache, Cloudflare
Images and HHC's API are replaced by in-memory fakes (`test/fake-cloudflare.ts`), so no test touches the live
store, its data or HHC. GitHub runs the tests on every push and pull request (`.github/workflows/ci.yml`, see Tests and CI below).

## Database

Type-safe queries (Drizzle ORM), how to add a migration, the nightly backups and how to restore: see
[docs/database.md](docs/database.md).

## Code quality: linting, formatting and the pre-commit hook

```bash
npm run lint          # ESLint (Next.js + React hooks rules), fails on any warning
npm run lint:fix      # same, fixing what it can
npm run format        # Prettier: format every file and sort Tailwind classes
npm run format:check  # check formatting without changing files
```

- TypeScript runs with `strict: true` (`tsconfig.json`).
- Prettier settings are in `.prettierrc.json`. `prettier-plugin-tailwindcss` sorts the classes in
  `className` using the theme in `src/app/globals.css`.
- ESLint 10 uses a flat config (`eslint.config.mjs`) with the same rules `next/core-web-vitals` and
  `next/typescript` turn on, plus `eslint-config-prettier` so the two never disagree about formatting.
- After `npm install`, Husky installs a pre-commit hook (`.husky/pre-commit`). Each `git commit` runs
  ESLint and Prettier on the staged files (lint-staged, config in `package.json`) and then
  `npm run typecheck`. A lint error or type error stops the commit. Skip it in an emergency with
  `git commit --no-verify`.
- In VS Code, accept the recommended extensions (ESLint, Prettier, Tailwind CSS IntelliSense) and files
  are formatted and lint-fixed on save (`.vscode/settings.json`).

## Tests and CI

| What                          | Command                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| TypeScript                    | `npm run typecheck`                                                                   |
| ESLint                        | `npm run lint`                                                                        |
| Unit tests (Vitest)           | `npm test`                                                                            |
| End-to-end tests (Playwright) | `npm run build` once, then `npm run test:e2e` (or `npm run test:e2e:full` to do both) |

The end-to-end tests click through the store like a real shopper: browse, search, pick a size and colour, cart drawer,
checkout with Cash on Delivery, order tracking, sign up and log in, and the admin pages. They run against the real
Cloudflare build served on your computer (`http://localhost:8788`) with a **throwaway test database** in `.wrangler/e2e`
that is rebuilt from `migrations/` and `e2e/seed.sql` on every run. They never touch the live store or its database,
and no HHC key is set, so no order is ever sent to HHC. The first time, install the browser with
`npx playwright install chromium`. `npx playwright show-report` opens the last run's report.

GitHub Actions (`.github/workflows/ci.yml`) runs all of the above on every push and pull request. CodeQL
(`.github/workflows/codeql.yml`) scans the code for security bugs on every pull request, on `main` and weekly.
SonarQube Cloud runs in the same CI job once the `SONAR_TOKEN` repository secret is set (see `sonar-project.properties`).

## Security

| What                                                                                                        | Where                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Input validation (Zod) for every form, API request, admin action and URL parameter                          | `src/lib/validation.ts`                                                                                                                      |
| Security headers: Content-Security-Policy, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP | `src/lib/security-headers.ts` (used by `next.config.ts`)                                                                                     |
| Rate limits for login, sign-up, orders, reviews and order tracking                                          | `src/lib/rate-limit.ts`                                                                                                                      |
| Admin password (Basic Auth) and cross-site protection for admin APIs                                        | `src/middleware.ts`, `src/lib/admin-guard.ts`                                                                                                |
| Dependency alerts                                                                                           | `.github/dependabot.yml` (weekly PRs) and `.github/workflows/audit.yml` (`npm audit`, weekly and on dependency changes)                      |
| Live-site scan                                                                                              | `.github/workflows/zap.yml`: OWASP ZAP baseline (passive, 1 minute spider). Run it from **Actions → OWASP ZAP baseline scan → Run workflow** |

### Rate limits with Upstash Redis (optional, recommended)

Without any setup, attempts are counted in D1 (`login_attempts` table). To count them in Upstash Redis instead (sliding
window, and it keeps D1's free daily write allowance for orders):

1. Sign up free at [upstash.com](https://upstash.com) and create a **Redis** database (region: the one closest to
   Pakistan, e.g. Mumbai `ap-south-1`; free plan).
2. On the database page, under **REST API**, copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
3. In Cloudflare open **Workers & Pages → cartwhim → Settings → Variables and Secrets** and add both as **secrets**
   with exactly those names. They take effect on the next deploy (or press **Deploy** once).

If Upstash is ever unreachable, the store falls back to D1 automatically, so logins and checkout keep working.

### After going live

- Check the headers with [Mozilla HTTP Observatory](https://developer.mozilla.org/en-US/observatory) (enter the site address).
- In GitHub, **Settings → Code security**, turn on **Dependabot alerts** and **Dependabot security updates**.
