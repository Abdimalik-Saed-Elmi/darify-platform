# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL, delete the old Express app, and hand Docker files to the deployment team.
Four working days, 24 to 27 December 2026, and one spare day. Go-live comes after and has no date yet.

## Done

- Day 1: `src/areas/` became `src/platform/` and `src/business/<area>/` (ADR-060).
- Day 1: inventory items moved as the example: 30 routes (14 reads, 16 saves), in `src/business/stock/inventory` (#315).
- Day 1: Swagger at `/docs` (#316). A moved route names its zod schema with `@Input` (`src/gateway/api-docs/input.ts`).
- Now: 336 routes on NestJS, 656 on Express (337 reads, 319 saves). `apps/api/scripts/m2/route-inventory.json` lists them.

## Routes merged by lane

| Lane | Left on 21 Dec | Merged |
| --- | --- | --- |
| 1 Money | 119 | 0 |
| 2 Property | 132 | 0 |
| 3 Shop and staff | 121 | 30 |
| 4 Platform and sign-in | 134 | 0 |
| 5 Reports and portals | 91 | 0 |
| 6 Utility, associations, sales | 89 | 0 |

## Next

- Lane 1 (worktree `C:/dev/dl1`, database `darify_lane_1`): payments, then invoices. Every pull request gets `money-reviewer`.
- Lane 2 (worktree `C:/dev/dl2`, database `darify_lane_2`): the rest of buildings, units, persons, pm, tenants, and the five
  building GETs of the `admin/branches` alias (taken from lane 3). Then lease-tenants and reservations.
- Lane 2's first pull request empties the building handlers out of Express. The orchestrator then removes the two P2-04 steps
  (`mongo-bound-suites` gate and prover) from `ci.yml` in that pull request: nothing is left for them to guard.
- Lane 3 starts when memory stays under 80% with two workers; it was 84% on the evening of 23 December.
- How a module moves: copy `src/business/stock/inventory`, its binder `src/routes/nest/binders/inventory.ts`, and the `reads` of
  `shop-save-routes.postgres.test.ts`. A lane writes only in its own `binders/lane-<n>-*.ts` and `gateway/moved-routes/lane-<n>.ts`.

## Blocked

- Lane 1, utility-charges (14 routes): parked until the owner answers on the fault below. Its read cases are on the local
  branch `lane1/utility-charges` in `C:/dev/dl1`, not pushed.

## Bugs found during moves

- One manager-scope fault on a money read route in today's Express code, found by lane 1 on 23 December and reported to the
  owner the same evening. Not fixed, not moved. It does not cross companies.

## Open questions for the owner

- Sorting and search of non-English text (closed pull request #61): `COLLATE "C"` fixes the order but breaks case-insensitive search
  on 13 columns that are both sorted and searched. Branch `fix/64-text-collation` is kept.
- Go-live issues #296 to #304 stay open and wait for the stack change. #228 and #225 wait until after go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
- On a test server, read the API's log after a sign-in: "was not believed" means the web app does not reach the API from the
  server's own address, and everybody then shares the limit of 50 refused sign-ins in 15 minutes.
