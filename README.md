# Client Desk

A private workspace for one Kenya-based freelancer: client tasks, invoices, payments,
salary, expenses, cash flow, and Kenyan contractor tax records. There is one owner
account. Public sign-up is disabled, and there are no teams, client portal or billing.
The app does not file anything with KRA.

KES and **Africa/Nairobi** are the defaults. USD is supported, with exchange rates
stored on each record so KES figures do not drift.

## What's inside

| Area | Highlights |
|---|---|
| **Work** | Clients, projects and milestones. One Kanban board per client plus an internal board, with drag-and-drop or a **Move to…** menu for keyboard and touch. My Work combines all boards (overdue, today, next 7 days, waiting, high priority, no due date) and agrees with each board after a reload. Tasks have checklists and attachments. Recurring tasks are idempotent: one per rule per date. |
| **Invoices & payments** | Draft → issued (atomic `CD-YYYY-####` numbers) → void with a reason. Paid, partly paid, overdue and overpaid states are derived from payments, never typed in. Each payment keeps cash received, withholding and fees separate. Corrections reverse the original and add a replacement, with an audit trail. USD amounts use a stored rate, date and source. Milestones can become draft invoices. Recurring retainers produce drafts for review. Invoice PDFs show the eTIMS invoice number, or clearly say they are *not* an eTIMS invoice. |
| **Money** | Employment salary (gross, PAYE, net), expenses (business, personal or mixed with a business %, plus a **separate** tax-treatment review), reimbursables billed onto invoices, other income, and transfers or owner draws that never count as income or expense. Monthly cash flow with charts and CSV exports. |
| **Tax** | Tabs for Overview, Deadlines, Checklist, Withholding, Year-end report and Rules. The Overview shows estimated tax, paid so far, still to pay, money set aside and the next deadlines. Behind that: a tax profile you confirm, a versioned rule catalog, and a year estimate that cites the source record behind each figure and never counts a credit twice. Withholding reconciliation against verified certificates, an installment and filing reminder calendar, an applicability checklist (Turnover Tax, VAT, eTIMS…), and a year-end workpaper as PDF and CSV. Any rule that is missing or unverified disables its part of the estimate, and the app tells you how to resolve it. See [docs/TAX_RULES.md](docs/TAX_RULES.md). |
| **Security** | Better Auth with email and password and DB-backed rate limiting on sign-in. Every query, mutation, download and export is scoped to the owner on the server. Uploads are checked for size and sniffed for content type (PDF, PNG, JPEG, WebP, HEIC). Files are kept in a private folder on the server, outside `/public`, and served only through an authenticated route. Responses are not cached. Logs record only error names, never records or credentials. |

**Stack:**
- Next.js 16 (App Router, `src/proxy.ts`), strict TypeScript and React 19.
- MongoDB through Mongoose and the official driver (one shared client, with transactions).
- Uploaded files on local disk (no cloud storage service).
- Better Auth, Tailwind 4, shadcn/ui (Base UI), dnd-kit, Zod, Recharts and pdf-lib.
- Vitest with an in-memory MongoDB replica set, plus Playwright.

## Local setup

Requirements: Node 20+ and npm. MongoDB is optional, because `db:dev` starts one for you.

```bash
npm install
# create .env (see Configuration below); for a local database instead of Atlas:
npm run db:dev                      # terminal 1: local replica set on :27027 (data in .data/mongo)
npm run db:indexes
npm run owner:create                # prompts for email, name and password (12+ chars)
npm run tax:sync                    # loads the tax rule catalog
npm run seed:demo                   # optional: fictional clients "The Burns Brothers" & "Shelf to Self"
npm run dev                         # http://localhost:3000
```

To remove the demo data later, run `npm run seed:demo -- --remove`. Demo records are marked with `isDemo`.

## Configuration

Everything goes in **`.env`** in the project root. It is git-ignored; never commit it.

| Variable | Required | Notes |
|---|---|---|
| `MONGO_URI` (or `MONGODB_URI`) | yes | Must be a replica set and should name the database, e.g. `mongodb+srv://…/clientdesk?…`. Atlas works as-is; locally `mongodb://127.0.0.1:27027/clientdesk?replicaSet=rs0` with `npm run db:dev`. |
| `BETTER_AUTH_SECRET` | yes | 32+ random characters: `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | in production | Public URL of the app, default `http://localhost:3000`. Use https in production; this turns on secure cookies. |
| `OWNER_EMAIL` | for setup | Used by `npm run owner:create` |
| `STORAGE_LOCAL_DIR` | no | Where uploads are stored, default `.data/uploads` |
| `MAX_UPLOAD_MB` | no | Default 10, maximum 50 |
| `SCHEDULER` | no | Built-in hourly recurring job; set to `off` to disable |
| `CRON_SECRET` | no | 24+ characters; only needed to trigger the job from an external cron |

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` · `typecheck` · `test` | ESLint · `tsc --noEmit` · Vitest (unit and integration tests on an in-memory replica set) |
| `npm run e2e` | Playwright smoke test on desktop and a 375 px mobile viewport (see below) |
| `npm run check` | lint + typecheck + test + build |
| `npm run owner:create` | Creates the single owner. Refuses if any user exists. |
| `npm run seed:demo [-- --remove]` | Adds or removes fictional demo data |
| `npm run tax:sync` | Upserts the tax rule catalog. Fails if a published version was edited. |
| `npm run db:indexes` | Creates all MongoDB indexes. Run on deploy. |
| `npm run db:dev` | Local MongoDB replica set (development only) |

### End-to-end test

```bash
npm run build
# with MongoDB running, .env.local filled in, an owner created and demo data seeded:
E2E_EMAIL=you@example.com E2E_PASSWORD='…' npm run e2e
```

On first use, install a browser with `npx playwright install chromium`. On minimal Linux
or WSL you may also need `npx playwright install-deps` (requires sudo).

## Deployment

Uploads are stored on the server's disk, so the app needs **one long-running Node
server with a persistent disk**: a VPS (for example Ubuntu with nginx or Caddy for
HTTPS), or a platform with a mounted volume. Serverless hosts such as Vercel are
**not** suitable, because their disk is wiped between requests. MongoDB Atlas stays as the database.

1. **Server.** Install Node 20+, clone the repo and create `.env` with the variables above. Set `BETTER_AUTH_URL=https://your-domain` and a fresh `BETTER_AUTH_SECRET`. Point `STORAGE_LOCAL_DIR` at a directory on the persistent disk that only the app's user can read, e.g. `/var/lib/clientdesk/uploads`.
2. **Database.** In Atlas, give the database user access to one database only, and restrict network access to the server's IP.
3. **Build and first run.**
   ```bash
   npm ci && npm run build
   npm run db:indexes     # unique indexes that prevent duplicates; re-run after upgrades
   npm run owner:create
   npm run tax:sync
   npm start              # run under systemd or pm2, behind HTTPS
   ```
4. **Scheduling.** Nothing to set up. The server runs the recurring job (recurring tasks and retainer invoice drafts) by itself: 15 seconds after start-up, then every hour. Re-running is safe, because the job never creates duplicates. You can also press **Run now** on the Recurring page, and **Settings** shows when it last ran.
   - To turn it off, set `SCHEDULER=off`.
   - To trigger it from outside the app, for example a system cron while the built-in scheduler is off, set `CRON_SECRET` and call:
     ```
     curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/jobs/recurring
     ```
5. **Backups.** Back up both the database and the uploads folder. See [docs/BACKUP.md](docs/BACKUP.md).

## How the acceptance checks are covered

| Check | Where |
|---|---|
| Board and My Work agree after reload | `tests/work.test.ts`, `e2e/smoke.spec.ts` |
| Milestone → draft → issued stays unpaid | `tests/finance.test.ts`, e2e invoice check |
| 95k cash + 5k withholding = balance 0, figures distinct; partials and corrections | `tests/finance.test.ts` |
| Mixed-use allocation computed while the tax treatment stays pending | `tests/finance.test.ts`, `tests/tax.test.ts` |
| USD conversions stay stable | `tests/finance.test.ts` (stored rate kept; audited correction) |
| Recurring job creates no duplicates, including concurrent runs | `tests/work.test.ts`, `tests/finance.test.ts` |
| Unauthenticated access refused for tasks, financial records, attachments and exports; other owners get 404 | `tests/access.test.ts`, e2e |
| Tax estimate uses the correct rule version, never double-counts, and shows an actionable state when a rule is missing | `tests/tax.test.ts` |
| Critical actions work at 375 px | e2e `mobile` project |

## Known limits

- The tax figures are estimates for your review. Rules that are not yet confirmed are listed in [docs/TAX_RULES.md](docs/TAX_RULES.md).
- There is no iTax or eTIMS integration. eTIMS numbers and documents are recorded by hand.
- Email and password is the only sign-in method. There is no password-reset email, because no mail provider is configured. To reset a password, delete the owner from the `user` and `account` collections and run `owner:create` again.
