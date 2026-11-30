# Database: types, migrations, backups and restore

The store keeps orders, customers, products, reviews and settings in **Cloudflare D1** (the `cartwhim` database,
binding `DB`). D1 is SQLite run by Cloudflare.

## Type-safe queries (Drizzle ORM)

- `src/db/schema.ts` describes every table and column for [Drizzle ORM](https://orm.drizzle.team).
- `orm()` in `src/lib/db.ts` gives a typed client on the same D1 binding:

  ```ts
  const d = await orm();
  const row = await d.select().from(orders).where(eq(orders.id, id)).get(); // row is fully typed
  ```

  A wrong table or column name, or a value of the wrong type, is now a TypeScript error instead of a runtime crash.
  Every value goes to D1 as a bound parameter, so user input can never change the SQL (no SQL injection).

- Moved to Drizzle so far: customer accounts and sessions (`lib/auth.ts`), rate limiting (`lib/rate-limit.ts`) and
  orders and settings (`lib/orders.ts`). Every other file still uses `db()` with hand-written SQL; those queries
  already bind every value with `?`, and are moved over one file at a time (plan below).
- Drizzle sends the same queries the hand-written SQL did (same indexes, same rows read), so it does not add to
  D1's daily read allowance.

**Connection pooling** does not apply: D1 is reached through a Worker binding, not a TCP connection, so there is no
pool to configure and no "too many connections" error.

## Migrations

The SQL files in `migrations/` stay the source of truth. Wrangler records which ones ran in the `d1_migrations`
table and applies new ones on every deploy (`npm run cf-deploy`), before the new code goes live.

To change the database:

1. Add `migrations/00NN_what_it_does.sql` (only add tables and columns; never rename or drop in the same deploy as
   the code that stops using them).
2. Update `src/db/schema.ts` to match. `test/db-schema.test.ts` fails until the two agree, column for column and
   index for index.
3. `npm run db:migrate:local` to try it locally, `npm test`, then push.

## Backups

There are two independent safety nets.

1. **D1 Time Travel** (built in, nothing to set up): rewinds the database to any minute of the last 30 days on the
   Workers Paid plan, or 7 days on the free plan.
2. **Daily export to R2** (`.github/workflows/db-backup.yml`): every night at 02:30 Pakistan time, GitHub Actions
   exports the whole database, checks the file loads into SQLite, and saves it gzipped to the private R2 bucket
   `cartwhim-backups` at `d1/cartwhim-<date>.sql.gz`. Files older than 90 days are deleted automatically. You can
   also start a backup any time from **GitHub → Actions → Database backup → Run workflow**. If a run fails, GitHub
   emails you.

   One-time setup: add two repository secrets under **GitHub → Settings → Secrets and variables → Actions**:
   - `CLOUDFLARE_API_TOKEN`: create at **Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom
     token**, with the permissions **Account · D1 · Edit** and **Account · Workers R2 Storage · Edit**.
   - `CLOUDFLARE_ACCOUNT_ID`: shown on the right of **Workers & Pages → Overview** in the Cloudflare dashboard.

   The backup contains customer names, phones, addresses and password hashes, so the bucket stays private (never
   turn on public access for `cartwhim-backups`).

## Restore

### Undo a recent mistake (Time Travel, fastest)

```bash
npx wrangler login
# See which point in time you would go back to (UTC):
npx wrangler d1 time-travel info cartwhim --timestamp=2026-11-30T10:00:00Z
# Rewind. Wrangler prints a bookmark for the state just before the restore, so a restore can itself be undone.
npx wrangler d1 time-travel restore cartwhim --timestamp=2026-11-30T10:00:00Z
```

Everything written after that time is lost, including new orders. Note down orders placed since then from
`/admin` first.

### Restore from a nightly backup

Restore into a new database first, check it, then switch the store over.

```bash
npx wrangler login
npx wrangler r2 object get cartwhim-backups/d1/cartwhim-2026-11-30T21-30-00Z.sql.gz --file backup.sql.gz --remote
gunzip backup.sql.gz
npx wrangler d1 create cartwhim-restore
npx wrangler d1 execute cartwhim-restore --remote --file backup.sql
npx wrangler d1 execute cartwhim-restore --remote --command "SELECT COUNT(*) FROM orders"
```

Then in `wrangler.jsonc` set `database_name` to `cartwhim-restore` and add the `database_id` that
`wrangler d1 create` printed, and deploy. (The backup includes `d1_migrations`, so later migrations carry on from
where it left off.)

To look inside a backup on your own computer without touching D1: `sqlite3 check.db < backup.sql`.

## Plan for the remaining queries

Moved in order of risk, one file per pull request, each checked against the existing tests:

1. Done: `auth.ts`, `rate-limit.ts`, `orders.ts` (customer passwords and sessions, checkout and money).
2. `hhc-orders.ts` (sending orders to HHC and tracking updates) and `account/actions.ts`.
3. `reviews.ts`, `variants.ts`, `advance.ts`.
4. `product-store.ts`, `media.ts`, `bulk-import.ts` and the admin API routes. These were tuned recently to read
   fewer D1 rows, so each query is compared with its old SQL and query plan before it is swapped.
