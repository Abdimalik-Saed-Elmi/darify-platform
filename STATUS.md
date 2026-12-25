# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL and delete the old Express app. Four working days, 24 to 27 December 2026, and one
spare day. Go-live comes after and has no date yet. Docker and deployment files are prepared in another session, not here.

## Done (25 December, 10:30)

- All 686 routes are served by NestJS on PostgreSQL; the Express app is deleted (#401). The scanner socket has a test.
- Every save route has a PostgreSQL case or a named reason; a group's test file fails otherwise (#403 to #405).
- Next: the `docker compose up` proof (needs the other session's #365) and the handover list; then `Float` to `Decimal`.

## Decided by the owner on 24 December

- A manager sees only his own Buildings: the Shop (and sells only there), the 23 reports, Owner Invoices. A tenant's Shop Account is shown whole.
- SMS reads leave out a switched-off Module's messages. On a user, `isActive` and `twoFactorEnabled` must be true or false.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- The manager mount has no Property Management gate on `/expenses`, `/leases`, `/lease-tenants` and `/rent-schedules`.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company, also on HEAD.
- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant.
  `POST /branches/:branchId/users` and a change of role skip the Plan's staff-login limit. An ADMIN created "for" a Building
  is then 404. A Company's last administrator can be deactivated or deleted.
- Books: the end of a report period reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not
  refused; `isActive` that is not true or false deactivates a ledger account; the same payment split sent twice posts twice.
- Payroll: lines unordered; an advance above the pay is written off silently; a delete can race a line being paid; 500 though
  paid if the status sync fails. Pay setup: no transaction; stale `grossSalary`; an inactive allowance is left out of gross.
- No fixed order: sales, Companies, utility charges and title holds of the same time; platform logins; the payment form's
  open Invoices; a Unit's owners in an Association; a Company's memberships. Two requests at once each open a listing on a Unit.
- Platform billing: `extend-membership` always adds one month; the payments export stops at 100; five saves write no audit row.
- Sales: 500 for a deal whose listing is taken, an unknown `state`, a title chain sent twice at once. One Unit can enter
  sales inventory twice at once. An evidence file is stored before it is checked. `DELETE /financial/invoices/:id` is always 409.
- `PUT /utility/settings/email` saves before it checks; a failed WhatsApp connect leaves "initializing". A phone that drops
  out locks its scanner session for 5 minutes, and nothing in the API creates a pairing session.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON,
  a body over 50 MB or a refused `Origin` on a webhook; an undecodable id in some URLs; bad audit-log parameters; an upload
  of a refused type or size on a Company. `GET /global/entitlements/companies/:id` answers 200 for a Company nobody has.
- "Sales of one day" ends by the server's clock, not UTC. `POST /utility/bills/bulk` has no transaction. Hormuud's status
  "Undelivered" is read as delivered. Tenant statement: `?buildingId=` does not narrow. Audit log: `limit` has no cap.
- Audit rows of Owner Invoice and Association saves have no Company. Every route limiter counts per process, not in Redis.
- Flaky: `scripts/import/load.postgres.test.ts` in CI; locally under load `layer-rule.test.ts` and `hand-back.test.ts` (5 s limit).

## Open questions for the owner

- The manager gate; the new go-live cut-off; what else a manager may see of the whole Company (asked in the session).
- May a tenant pay online an Invoice marked as not payable online? On a Lease with two Tenants, each sees the Lease's payments.
- Non-English sorting (closed #61, branch `fix/64-text-collation` kept). #296 to #304 wait for the move; #228, #225 for go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts name deleted routers; PDF pictures come only from DigitalOcean storage. Five end-date columns of
  Associations and title links were not measured on MongoDB. One-time codes live in the server process's memory.
- The scheduled jobs are not started: `src/index.ts` leaves `startAutomationScheduler()` commented out. Owner's decision.
- Page check on a copy of the harness (the merged one stops the website's own reads): 316 of 352 pages pass. Manager pages
  ask `/manager/...` addresses that never existed; `/auth/profile` is limited per address, and the website is one address.
