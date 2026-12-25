# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL and delete the old Express app: done. Go-live comes after and has no date yet.

## Done (25 December, evening)

- All 686 routes are served by NestJS on PostgreSQL; the Express app is deleted (#401). Every save route has a PostgreSQL case (#403 to #405).
- Merged on 25 December, #407 to #425: the owner's decisions below, the manager's pages (#410) and the pages the page check found broken.
- Next: the `docker compose up` proof (needs the other session's #365) and the handover list; then `Float` to `Decimal`.

## Decided by the owner on 24 and 25 December

- A manager sees only his own Buildings: the Shop (and sells only there), the 23 reports, Owner Invoices and their payments; an Owner's ledger balance
  only when all that Owner's Units are his. He meets his administrator's Property Management gate. A tenant's Shop Account is shown whole.
- SMS reads leave out a switched-off Module's messages. On a user, `isActive` and `twoFactorEnabled` must be true or false.
- Opening balances are cut off on 31 December 2026; on 31 January 2027 if the server is not there before the end of January.
- The scheduled jobs start only with `AUTOMATION_ENABLED=true`, in one API process. `/auth/profile` and the password routes are limited per login. A
  tenant cannot pay online an Invoice marked as not payable online. The demo seeds take their phone number from `DEMO_SEED_PHONE`.
- A Company keeps one active administrator who has signed in, and is not switched on while it has none. The owner portal's rent this year is what the
  Owner's ledger was credited. Left as it is: two Tenants on a Lease each see its payments; a webhook's secret is shown to its own login.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant. `POST
  /branches/:branchId/users` and a role change skip the Plan's staff-login limit. An ADMIN made "for" a Building is 404.
- Books: the end of a report period reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not refused; `isActive` that
  is not true or false deactivates a ledger account; the same payment split sent twice posts twice.
- Payroll: lines unordered; an advance above the pay is written off silently; a delete can race a line being paid; 500 though paid if the status sync
  fails. Pay setup: no transaction; stale `grossSalary`; an inactive allowance is left out of gross.
- No fixed order: sales, Companies, utility charges and title holds of the same time; platform logins; the payment form's open Invoices; a Unit's
  owners in an Association; a Company's memberships. Two requests at once each open a listing on a Unit.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company, also on HEAD. Platform billing:
  `extend-membership` always adds one month; the payments export stops at 100; five saves write no audit row.
- Sales: 500 for a deal whose listing is taken, an unknown `state`, a title chain sent twice at once. One Unit can enter sales inventory twice at
  once. An evidence file is stored before it is checked.
- `PUT /utility/settings/email` saves before it checks; a failed WhatsApp connect leaves "initializing". A phone that drops out locks its scanner
  session for 5 minutes, and nothing in the API creates a pairing session.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON, a body over 50 MB or a
  refused `Origin` on a webhook; an undecodable id in some URLs; bad audit-log parameters; an upload of a refused type or size on a Company. `GET
  /global/entitlements/companies/:id` answers 200 for a Company nobody has.
- "Sales of one day" ends by the server's clock, not UTC. `POST /utility/bills/bulk` has no transaction. Hormuud's status "Undelivered" is read as
  delivered. Tenant statement: `?buildingId=` does not narrow. Audit log: `limit` has no cap.
- Audit rows of Owner Invoice and Association saves have no Company. Every route limiter counts per process, not in Redis. Marking Invoices overdue
  does not read a Company's own automation switch. Flaky: `scripts/import/load.postgres.test.ts` in CI.

## Open questions for the owner

- Five platform pages ask routes that were never built: build them or drop the pages? (A Company's logins now come oldest first, #425.)
- Non-English sorting (closed #61, branch `fix/64-text-collation` kept). #296 to #304 wait for the move; #228, #225 for go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts name deleted routers; PDF pictures come only from DigitalOcean storage. One-time codes live in the server process's memory.
  Platform staff cannot make a login for a Company, so a Company whose last administrator was deleted stays switched off.
- Page check (a copy of the harness): 316 of 352 passed before today's fixes; the pages fixed since pass when opened again; no full rerun yet.
