# Status

One page, at most 60 lines. Replace old text; do not add history. The plan: `docs/docs/decisions/ADR-060-...`. A new session starts here.

## Where it stands (26 December)

- Done: all 686 routes on NestJS and PostgreSQL; the Express app deleted (#401); the owner's decisions below merged (#407 to #426).
- Docker handover merged (#365, #427, #430 to #432); proved by CI, and by hand on 26 December (WSL Ubuntu, no HTTPS), see gaps.

## Handover to the deployment team (all on `main`)

1. The images (user `node`), `docker-compose.yml` (PostgreSQL 16 on a socket) and three settings examples, every line explained; no secret in the repo.
2. `deploy/DEPLOYMENT.md` with `deploy.sh`: build to roll back. CI (`.github/workflows/docker.yml`) proves each, HTTPS included.
3. The team supplies: a server (4 GB, 40 GB), a domain with two addresses, S3-type storage, Resend, an SSH backup machine, a watcher.
- On go-live day: `AUTOMATION_ENABLED=true` in `api.env`, one API container only. Before it: opening balances (cut-off below); look in
  live data for rent payments with no Owner-ledger entry; run the whole page check again (`apps/web/harness/page-check.mjs`).
- Gaps (review and proof by hand of 26 December; each fix waits for the owner's yes): the first sign-in needs `SMS_CREDENTIALS_KEY`,
  missing from the needed list (`DEPLOYMENT.md:30`, `deploy.sh:94`); with it every step of the page passed. The cron line logs to
  `/var/log`, which the deploy user cannot write (no backup runs). The backup copy and recovery are written for systemd only. The check
  runs before an update's checkout; `deploy.sh` needs Linux; behind your own proxy sign-ins share one limit, the website has no headers;
  Dependabot cannot read `FROM ${NODE_IMAGE}`; images ship dev packages; the proxy runs as root; a failed update does not name the
  backup; a trial HTTPS port other than 443 fails sign-in; `deploy/api.env.example` lacks `AUTOMATION_ENABLED`.
- `pnpm audit --prod` (26 December): 2 critical (`cross-spawn`, `mongodb`), 14 high. Nothing upgraded; the plan waits for the owner.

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
