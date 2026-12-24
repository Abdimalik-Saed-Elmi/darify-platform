# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL, delete the old Express app, and hand Docker files to the deployment team.
Four working days, 24 to 27 December 2026, and one spare day. Go-live comes after and has no date yet.

## Done (by 07:00 on 24 December)

- 296 of the 686 routes are moved and merged; 390 are left on Express. `apps/api/scripts/m2/route-inventory.json` lists them.
- Lane 2 is finished. Lane 1 is finished but for one parked route; `/accounting` and the WaafiPay webhooks are on NestJS.

| Lane | Left on 21 Dec | Merged | State |
| --- | --- | --- | --- |
| 1 Money | 119 | 117 | `payment-context` (both mounts) is parked |
| 2 Property | 132 | 132 | done (its pull requests also moved 5 `/branches` reads of lane 3) |
| 3 Shop and staff | 121 | 47 | #337 Shop Products (20) is open; hrm is in work; 20 `/pos` routes are parked |
| 4 Platform and sign-in | 134 | 0 | started: small groups first, then `users`, then `global/*`; sign-in last |
| 5 Reports and portals | 91 | 0 | |
| 6 Utility, associations, sales | 89 | 0 | |

## Next

- Lane 3 (worktree `C:/dev/dl2`, database `darify_lane_3`) and lane 4 (worktree `C:/dev/dl1`, database `darify_lane_4`) are
  running. A finished worker's slot goes to lane 5, then lane 6. Never more than three workers on this computer.
- A worker stacks its own pull requests. The orchestrator stacks the open ones of all lanes before merging, redoes
  "Generated lists" on each, and merges them in order after one CI round; `main` then holds the exact tree CI passed.
- Later, in `src/test-support/pg-save-routes.ts`: a moved save must stay tested or be named. Today only saves on Express must.

## Parked, waiting for the owner

- `GET /financial/tenants/:tenantId/payment-context` (both mounts) and `/pos/sales`, `/pos/ledger`, `/pos/tenant-units`,
  `/pos/catalog` (both mounts): 22 routes. The question is what a manager may reach of a tenant who leases in two Buildings.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- The manager mount has no Property Management gate on `/expenses`, `/leases`, `/lease-tenants` and `/rent-schedules`.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company.
- Managers manage Company-wide expense categories and Shop Products. A PUT on a lease tenant can leave no main tenant.
- Books: the end of a report period reaches 996 ms into the next day; a bad `buildingId` or date in a report is replaced, not
  refused; `isActive` that is not true or false deactivates a ledger account; the same payment split sent twice posts twice.
- `POST /branches/:branchId/users` does not check the Plan's staff-login limit. An ADMIN created "for" a Building is then 404.
- 500 instead of 400: `GET /expenses?skip=-1`; bulk payments all refused; manual journal `lines` not a list; malformed JSON,
  a body over 50 MB or a refused `Origin` on a webhook (the provider then retries); an undecodable id in some URLs.
- Audit rows of Owner Invoice saves have no Company. The reservation-link limiter counts per process, never in Redis.
- Flaky: `scripts/import/load.postgres.test.ts` in CI; locally under load `layer-rule.test.ts` and `hand-back.test.ts` (5 s limit).

## Open questions for the owner

- The parked routes above; a finding about the platform webhook's log; the manager gate; the new go-live cut-off.
- Sorting and search of non-English text (closed pull request #61); branch `fix/64-text-collation` is kept.
- Go-live issues #296 to #304 wait for the stack change. #228 and #225 wait until after go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old one-off scripts still name deleted routers (`plant-delete-module-routers.mjs`, `observe.ts`, three in `scripts/m2/`).
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
