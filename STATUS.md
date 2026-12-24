# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL and delete the old Express app. Four working days, 24 to 27 December 2026, and one
spare day. Go-live comes after and has no date yet. Docker and deployment files are prepared in another session, not here.

## Done (end of 24 December)

- 565 of the 686 routes are moved and merged (`apps/api/scripts/m2/route-inventory.json`). The 121 left are in lanes 4 and 6;
  lanes 1 (money), 2 (property), 3 (shop and staff), 5 (reports and portals) and lane 6's utility part are done.

| Lane | Left | State |
| --- | --- | --- |
| 4 Platform and sign-in | 66 | 23 `global/*` reviewed, in CI (#383); billing and payments (14) and integrations (15) in work; sign-in (14) last, own brief |
| 6 Associations, sales | 55 | associations (31) and sales (24) in work, each with a worker; the sale close and levies get a review |

## Next

- Three workers, never more here: lane 4 (`C:/dev/dl1`, `darify_lane_4`), associations (`dl2`, `_5`), sales (`dfix`, `_6`).
- A recorded list needs one order: seed rows distinct on the sort key; a list with no ORDER BY is named `unordered` in its case.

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
- No fixed order: sales, Companies and utility charges of the same time; platform logins; the payment form's open Invoices.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON,
  a body over 50 MB or a refused `Origin` on a webhook; an undecodable id in some URLs; bad audit-log parameters; an upload
  of a refused type or size on a Company. `GET /global/entitlements/companies/:id` answers 200 for a Company nobody has.
- "Sales of one day" ends by the server's clock, not UTC. `POST /utility/bills/bulk` has no transaction. Hormuud's status
  "Undelivered" is read as delivered. Tenant statement: `?buildingId=` does not narrow. Audit log: `limit` has no cap.
- Audit rows of Owner Invoice and Association saves have no Company. The reservation-link limiter counts per process.
- Flaky: `scripts/import/load.postgres.test.ts` in CI; locally under load `layer-rule.test.ts` and `hand-back.test.ts` (5 s limit).

## Open questions for the owner

- The manager gate; the new go-live cut-off; what else a manager may see of the whole Company (asked in the session).
- May a tenant pay online an Invoice marked as not payable online? On a Lease with two Tenants, each sees the Lease's payments.
- Non-English sorting (closed #61, branch `fix/64-text-collation` kept). #296 to #304 wait for the move; #228, #225 for go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts name deleted routers. Pictures for PDFs come only from DigitalOcean storage (`proxy-image/route.ts`).
  Five end-date columns of Associations and title links were not measured on MongoDB.
