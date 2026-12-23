# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL, delete the old Express app, and hand Docker files to the deployment team.
Four working days, 24 to 27 December 2026, and one spare day. Go-live comes after and has no date yet.

## Done (night of 23 to 24 December)

- Folders (`src/platform/`, `src/business/<area>/`), the inventory example (#315) and Swagger at `/docs` (#316).
- 175 of the 686 routes are moved and merged; 511 are left on Express. `apps/api/scripts/m2/route-inventory.json` lists them.
- Two faults in today's Express code were fixed first, each with a test that failed before: #321 (a manager could list the
  service bills of a Unit outside his Buildings) and #323 (another Company's user could make a WaafiPay attempt settle).
- CI no longer runs the P2-04 gate, its prover and the P2-01 prover (#319): the building handlers they guarded left Express.

| Lane | Left on 21 Dec | Merged | Pull requests |
| --- | --- | --- | --- |
| 1 Money | 119 | 70 | #318 payments, #320 invoices, #324 owner invoices, #326 utility charges, #327 WaafiPay status |
| 2 Property | 132 | 75 | #319 buildings, units, persons, tenants (with 5 branch reads of lane 3), #322 expenses, #325 reservations |
| 3 Shop and staff | 121 | 30 | #315 inventory |
| 4 Platform and sign-in | 134 | 0 | |
| 5 Reports and portals | 91 | 0 | |
| 6 Utility, associations, sales | 89 | 0 | |

## Next

- Lane 1 (worktree `C:/dev/dl1`, database `darify_lane_1`): owner-invoice-payments and owner-payments; the rest of `/financial`;
  `/accounting` in two pull requests; WaafiPay webhooks last. Every pull request is read by an independent reviewer.
- Lane 2 (worktree `C:/dev/dl2`, database `darify_lane_2`): owners, the lease reads with rent-schedules, the lease saves.
- Lane 3 starts when memory stays under 80% with two workers.
- A worker stacks its own pull requests. The orchestrator stacks the open ones of all lanes before merging, redoes
  "Generated lists" on each, and merges them in order after one CI round; `main` then holds the exact tree CI passed.

## Bugs found during moves (in today's code, not fixed, the move keeps them)

- The manager mount has no Property Management gate on `/expenses`, `/leases`, `/lease-tenants` and `/rent-schedules`: a manager of
  a Company whose module is suspended can still save there. The admin mount has the gate. Owner's decision.
- `GET .../waafi-status/...` can record a payment and passes the gate as a read, also for a suspended Company.
- `createOwnerInvoice` looks for an existing invoice before it checks the manager's Buildings: a manager may learn the name and
  invoice number of another Building's Owner (same Company). Read in the code only, not yet proved by a test.
- Managers can create, rename and delete Company-wide expense categories. `GET /expenses/categories` creates three on first use.
- A PUT on a lease tenant can leave a lease with no main tenant, and does not update the lease history.
- 500 instead of 400: `GET /expenses?skip=-1`; `createBulkPayments` when every row is refused; an undecodable id in some URLs.
- Audit rows of Owner Invoice saves have no Company. The reservation-link limiter counts per process, never in Redis.
- `GET /reservations` ignores a wrong state. Building reads list Units in no fixed order. Two Unit reads write Unit events.
- Flaky in CI, passed on a second run: `scripts/import/load.postgres.test.ts`, "fails when a translation is removed".

## Open questions for the owner

- The new go-live cut-off (the first module is done).
- Sorting and search of non-English text (closed pull request #61); branch `fix/64-text-collation` is kept.
- Go-live issues #296 to #304 wait for the stack change. #228 and #225 wait until after go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Old harness scripts still name deleted routers (`plant-delete-module-routers.mjs`, `prove-read-reference.mjs`, `observe.ts`).
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
