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

- Three workers, never more on this computer: lane 4 (`C:/dev/dl1`, `darify_lane_4`), lanes 5 and 6 (`C:/dev/dl2`,
  `darify_lane_5`), fixes (`C:/dev/dfix`, `darify_lane_6`).
- A worker stacks its own pull requests. The orchestrator stacks the open ones of all lanes before merging, redoes
  "Generated lists" on each, and merges them in order after one CI round; `main` then holds the exact tree CI passed.
- "Generated lists" holds the two generated files only. A new test file's line in `scripts/suite-shards.js` goes in the
  commit that adds the file. A binder that leaves a GET path out of a guard chain names HEAD too.
- Later, in `src/test-support/pg-save-routes.ts`: a moved save must stay tested or be named. Today only saves on Express must.

## Parked, waiting for the owner

- `/pos/sales`, `/pos/ledger`, `/pos/tenant-units`, `/pos/catalog` (both mounts, 20), the manager mount's `/reports` (23) and
  `global/company` (14): 57 routes. Each waits for the owner's word on what a role may reach. #347 is open and on hold with them.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- The manager mount has no Property Management gate on `/expenses`, `/leases`, `/lease-tenants` and `/rent-schedules`.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company, also on HEAD.
- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant.
- Books: the end of a report period reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not
  refused; `isActive` that is not true or false deactivates a ledger account; the same payment split sent twice posts twice.
- Payroll: lines come in no fixed order; an advance larger than the pay is written off silently; deleting a payroll can race
  a line being paid; a status sync after the commit can answer 500 though the line is paid.
- Pay setup: salary structure links are saved without a transaction; `grossSalary` is stale after an allowance is edited;
  an inactive allowance is accepted and then left out of gross.
- `POST /branches/:branchId/users` does not check the Plan's staff-login limit. An ADMIN created "for" a Building is then 404.
- Audit log: `limit` has no cap; bad parameters answer 500; `GET /global/audit-logs/:id` also gives a deleted row.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON,
  a body over 50 MB or a refused `Origin` on a webhook (the provider then retries); an undecodable id in some URLs;
  `GET /hrm/payslips` with `employeeId` given twice. Webhook paths are compared case-sensitively.
- Audit rows of Owner Invoice saves have no Company. The reservation-link limiter counts per process, never in Redis.
- Flaky: `scripts/import/load.postgres.test.ts` in CI; locally under load `layer-rule.test.ts` and `hand-back.test.ts` (5 s limit).

## Open questions for the owner

- The parked routes above; findings about request logs; the manager gate; the new go-live cut-off.
- May a tenant pay online an Invoice marked as not payable online? On a Lease with two Tenants, each sees the Lease's payments.
- Sorting and search of non-English text (closed pull request #61); branch `fix/64-text-collation` is kept.
- Go-live issues #296 to #304 wait for the stack change. #228 and #225 wait until after go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts still name deleted routers (`plant-delete-module-routers.mjs`, `observe.ts`, `prove-gate.sh`, three in `scripts/m2/`).
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
