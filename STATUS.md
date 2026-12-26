# Status

One page, at most 60 lines. Replace old text; do not add history. The plan: `docs/docs/decisions/ADR-060-...`. A new session starts here.

## Where it stands (26 December)

- Done: all 686 routes on NestJS and PostgreSQL; the Express app deleted (#401); the owner's decisions below merged (#407 to #426).
- Docker handover merged: #365, #427 (HTTPS, a clean stop, `/health/ready`, `deploy/docker/deploy.sh`), fixes after review #430 to #432.
  Proved by GitHub's Docker job on `main`; here `prove-compose.sh` cannot run while the service MTAgentService holds port 8080.
- Not started, after the deadline: money columns `Float` to `Decimal(18,2)`; removing MongoDB from the schema, the tests and CI.

## Handover to the deployment team (all on `main`)

1. Images: `apps/api/Dockerfile`, `apps/web/Dockerfile`; both run as the user `node`.
2. `docker-compose.yml`: PostgreSQL 16 (socket only, no port), the API, the website, health checks; `migrate` is its own step.
3. Settings: `deploy/docker/compose.env.example`, `api.env.example`, `web.env.example`, every line explained. No secret in the repo.
4. `deploy/DEPLOYMENT.md`: build, start, migrate, first administrator, update, back up, restore, roll back (`deploy.sh` does each).
5. CI job `.github/workflows/docker.yml`: clean checkout to signed in, HTTPS, an update, a rollback over a database change, a restore.
6. The team supplies: a server (4 GB, 40 GB disk), a domain with two addresses, HTTPS in front, S3-type file storage, a Resend
   account, a second machine by SSH for backup copies, a watcher such as healthchecks.io.
- On go-live day: `AUTOMATION_ENABLED=true` in `api.env`, one API container only. Before it: opening balances (cut-off below); look in
  live data for rent payments with no Owner-ledger entry; run the whole page check again (`apps/web/harness/page-check.mjs`).
- Gaps: the install without Docker (`deploy/api.env.example`) does not name `AUTOMATION_ENABLED`. A failed update leaves the site down
  without naming the backup; the proxy runs as root (read-only); a trial HTTPS port other than 443 in the API address fails sign-in.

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
