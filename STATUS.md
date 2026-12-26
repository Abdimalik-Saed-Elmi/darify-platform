# Status

One page, at most 60 lines. Replace old text; do not add history. The plan: `docs/docs/decisions/ADR-060-...`. A new session starts here.

## Where it stands (26 December)

- Done: all 686 routes on NestJS and PostgreSQL; the Express app deleted (#401); the owner's decisions below merged (#407 to #426).
- Docker handover merged (#365, #427, #430 to #432), with the blockers for a new operator fixed: #435 (`SMS_CREDENTIALS_KEY`), #436.
- Proved by CI, and on 26 December in WSL Ubuntu: every step of `deploy/DEPLOYMENT.md` by hand, and `deploy/docker/prove-compose.sh`
  on `main` at `ec7c6dba` (HTTPS, sign-in, backup, restore, deploy and going back), which passed in 15 minutes.

## Handover to the deployment team (all on `main`)

1. The images (user `node`), `docker-compose.yml` (PostgreSQL 16 on a socket), three settings examples; no secret in the repo.
2. `deploy/DEPLOYMENT.md` with `deploy.sh`: build to roll back. CI (`.github/workflows/docker.yml`) proves each, HTTPS included.
3. The team supplies: a server (4 GB, 40 GB), a domain with two addresses, S3-type storage, Resend, an SSH backup machine, a watcher.
- On go-live day: `AUTOMATION_ENABLED=true` in `api.env`, one API container only. Before it: opening balances (cut-off below); look in
  live data for rent payments with no Owner-ledger entry; run the whole page check again (`apps/web/harness/page-check.mjs`).

## Deferred, fix later (26 December; severity, where, proposed fix)

- The settings check runs before an update's checkout. Medium. `deploy/docker/deploy.sh:61-131,231-234`. Check again after the checkout.
- A failed update leaves the site down without naming the backup. Medium. `deploy/docker/deploy.sh:147-148`. Name it, as `--rollback` does.
- `deploy.sh` needs Linux (GNU `stat`, file modes). Medium. `deploy/docker/deploy.sh:69`, `DEPLOYMENT.md:8`. Say "a Linux server".
- Behind your own proxy sign-ins share one limit; no website headers. Medium. `apps/api/src/lib/request-limit.ts:44-52`. Name the proxy.
- The website sends no CSP or Permissions-Policy, and `X-Powered-By`. Medium. `deploy/docker/Caddyfile:16-28`. Headers in `next.config.ts`.
- Dependabot cannot read `FROM ${NODE_IMAGE}`. Medium. `apps/api/Dockerfile:8,10,38`, `apps/web/Dockerfile:10,12,36`. A plain `FROM`.
- Both images ship development packages. Medium. `apps/api/Dockerfile:26,56`, `apps/web/Dockerfile:19,51`. `pnpm deploy --prod`.
- Health checks count in the per-address limit (60 of 100). Medium. `apps/api/src/platform/request-front.ts:192`. Leave `/health*` out.
- Backups are not encrypted on the other machine. Low. `apps/api/scripts/install/backup.js:102`. Encrypt before the copy.
- MongoDB in the image and `apps/api/.env.example:8`. Low. `apps/api/Dockerfile:31`. Goes with removing MongoDB.
- The page says `-hex 32` for the database password, the example `-hex 24`. Low. `DEPLOYMENT.md:31`, `compose.env.example:5`. One.
- The HTTPS step skips the settings check. Low. `DEPLOYMENT.md:52`. Put the three lines in `.env` before the first `deploy.sh`.
- The manual swap back after a restore does not close connections; rollback names no checkout command. Low. `DEPLOYMENT.md:126,139`.
- The monthly `--test` of a backup has no Docker command in the page. Low. `DEPLOYMENT.md`, "Restore". Add it.
- The proxy runs as root (read-only). Low. `docker-compose.yml:139`. A user of its own, with the port capability.
- A trial HTTPS port other than 443 in the API address fails sign-in. Low. `docker-compose.yml:148-150`. Say so in the example.
- The install without Docker does not name `AUTOMATION_ENABLED`. Low. `deploy/api.env.example`. Add the line.
- While PostgreSQL recovers the API says "could not be opened (no code)". Low. `apps/api/src/lib/connect-database.ts`. Name 57P03.
- `deploy.sh --restore` still prints "put its name in DATABASE_URL_POSTGRES". Low. `apps/api/scripts/install/backup.js:323`. Leave it out there.
- Packages (`pnpm audit --prod`: 2 critical, 14 high), in this order:
  1. One pull request of overrides and small upgrades, with all tests and the compose proof: `cross-spawn` (critical, 2 high; `>=7.1.1`,
     `patch-package` to devDependencies), `unzipper` (high; 0.12.5), `basic-ftp` (high; 6.2.1), `effect` (high; 3.22.1),
     `ws` (high; 8.23), API `zod` (high; 4.6.6, `apps/api/package.json:113`).
  2. `nodemailer` (3 high), `apps/api/package.json:102`, `apps/web/package.json:66`: 10.0.6, with a test mail and a sign-in code.
  3. `xlsx` (2 high, no npm fix), `apps/web/package.json:87`: SheetJS 0.20.3+ from its site, or `exceljs`; check the four screens.
  4. `mongodb` (critical), `apps/api/package.json:97`: removed with MongoDB. `extract-zip` (2 high, via puppeteer): accepted, unused.

## Decided by the owner on 24 and 25 December

- A manager sees only his own Buildings: the Shop (and sells only there), the 23 reports, Owner Invoices and their payments; an Owner's
  ledger balance only when all that Owner's Units are his. He meets his administrator's Property Management gate. A Shop Account is whole.
- SMS reads leave out a switched-off Module's messages. On a user, `isActive` and `twoFactorEnabled` must be true or false.
- Opening balances are cut off on 31 December 2026; on 31 January 2027 if the server is not there before the end of January.
- Scheduled jobs only with `AUTOMATION_ENABLED=true`. `/auth/profile` and the password routes are limited per login. A tenant cannot pay
  online an Invoice marked not payable online. The demo seeds take their phone number from `DEMO_SEED_PHONE` (set it in your own `.env`).
- A Company keeps one active administrator who has signed in, and is not switched on with none. A Company's logins come oldest first.
  Owner portal rent this year = the Owner's ledger. Left as is: two Tenants on a Lease each see its payments; a webhook secret to its login.

## Bugs found during moves (in today's code, not fixed)

- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant. Two routes skip
  the Plan's staff-login limit. An ADMIN made "for" a Building is 404.
- Books: a report period's end reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not refused; the same
  payment split sent twice posts twice. Payroll: lines unordered; an advance above the pay is written off silently; pay setup has no transaction.
- No fixed order: sales, Companies, utility charges and title holds of the same time; the payment form's open Invoices; Association owners.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read. `extend-membership` always adds one month; the
  payments export stops at 100. Sales: 500 for a taken listing or an unknown `state`; one Unit can enter sales inventory twice at once.
- 500 instead of 400 in several places (`GET /expenses?skip=-1`, malformed JSON on a webhook, undecodable ids). `POST /utility/bills/bulk`
  has no transaction. Hormuud "Undelivered" reads as delivered. Audit log `limit` has no cap. Route limiters count per process.
- Marking Invoices overdue ignores a Company's own automation switch. Nothing in the API creates a scanner pairing session.

## Open, left alone on the owner's word

- Five platform administrator pages ask routes never built (Company analytics, Company edit, Company reports, user list, user view).
- Money from `Float` to `Decimal(18,2)`, and removing MongoDB: after the deadline. Non-English sorting (branch
  `fix/64-text-collation` kept). #296 to #304; #228, #225 for go-live.
- Platform staff cannot make a login for a Company, so a Company whose last administrator was deleted stays switched off.

## For a new session

- Rules: the owner's start prompt (outside the repo); merge only on the owner's word; keep `refs/keep/2026-12-23` and the local
  branches never pushed (`local/*`, `local-only/*`): do not push or delete them. Another session's pull requests (#429) are its own.
