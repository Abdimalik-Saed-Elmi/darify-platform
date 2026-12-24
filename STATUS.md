# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL, delete the old Express app, and hand Docker files to the deployment team.
Four working days, 24 to 27 December 2026, and one spare day. Go-live comes after and has no date yet.

## Done (by 14:00 on 24 December)

- 420 of the 686 routes are moved and merged; 266 are left on Express. `apps/api/scripts/m2/route-inventory.json` lists them.

| Lane | Left on 21 Dec | Merged | State |
| --- | --- | --- | --- |
| 1 Money | 119 | 117 | `payment-context` (both mounts) is free to move; lane 6's worker has it |
| 2 Property | 132 | 132 | done |
| 3 Shop and staff | 121 | 101 | done but for 20 parked `/pos` routes |
| 4 Platform and sign-in | 134 | 26 | `users` in work, then `global/*`; 14 `global/company` parked; sign-in last, own brief |
| 5 Reports and portals | 91 | 44 | #351 Owner's portal (11) is open; 23 manager `/reports` parked; messages and SMS in work |
| 6 Utility, associations, sales | 89 | 0 | starts after lane 5's rest, same worker |

## Next

- Three workers, never more here: lane 4 (`C:/dev/dl1`, `darify_lane_4`), lanes 5 and 6 (`dl2`, `_5`), fixes (`dfix`, `_6`).
- Open pull requests of all lanes are stacked, "Generated lists" redone on each, and merged in order after one CI round.
- "Generated lists" holds the two generated files only. A binder that leaves a GET path out of a chain names HEAD too.

## Parked, waiting for the owner

- `/pos/sales|ledger|tenant-units|catalog` (both mounts, 20), the manager mount's `/reports` (23), `global/company` (14):
  57 routes. Each waits for the owner's word on what a role may reach. #347 is open and on hold with them.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- The manager mount has no Property Management gate on `/expenses`, `/leases`, `/lease-tenants` and `/rent-schedules`.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company, also on HEAD.
- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant.
  `POST /branches/:branchId/users` skips the Plan's staff-login limit. An ADMIN created "for" a Building is then 404.
- Books: the end of a report period reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not
  refused; `isActive` that is not true or false deactivates a ledger account; the same payment split sent twice posts twice.
- Payroll: lines unordered; an advance above the pay is written off silently; a delete can race a line being paid; 500 though
  paid if the status sync fails. Pay setup: no transaction; stale `grossSalary`; an inactive allowance is left out of gross.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON,
  a body over 50 MB or a refused `Origin` on a webhook (the provider retries); an undecodable id in some URLs; `employeeId`
  twice on `GET /hrm/payslips`; bad audit-log parameters. Audit log: `limit` has no cap; `/:id` also gives a deleted row.
- Audit rows of Owner Invoice saves have no Company. The reservation-link limiter counts per process, never in Redis.
- Flaky: `scripts/import/load.postgres.test.ts` in CI; locally under load `layer-rule.test.ts` and `hand-back.test.ts` (5 s limit).

## Open questions for the owner

- The parked routes above; findings about request logs; the manager gate; the new go-live cut-off.
- May a tenant pay online an Invoice marked as not payable online? On a Lease with two Tenants, each sees the Lease's payments.
- Non-English sorting (closed #61, branch `fix/64-text-collation` kept). #296 to #304 wait for the move; #228, #225 for go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts name deleted routers (`plant-delete-module-routers.mjs`, `observe.ts`, `prove-gate.sh`, three in `m2/`).
  Pictures for PDFs come only from DigitalOcean storage; another provider's host goes in `proxy-image/route.ts`.
