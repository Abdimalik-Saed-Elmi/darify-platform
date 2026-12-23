# Status

One page, at most 60 lines. Replace old text; do not add history. The plan is ADR-060.

## Goal

Move every route to NestJS and PostgreSQL, delete the old Express app, and hand Docker files to the deployment team.
Four working days, 24 to 27 December 2026, and one spare day. Go-live comes after and has no date yet.

## Done

- Day 1: `src/areas/` became `src/platform/` and `src/business/<area>/` (ADR-060).
- Day 1: inventory items moved as the example: 30 routes (14 reads, 16 saves), in `src/business/stock/inventory`.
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

- Swagger is at `/docs`. A moved route names its zod schema with `@Input` (`src/gateway/api-docs/input.ts`).
- Two workers start on lanes 1 and 2.
- How a module moves: copy `src/business/stock/inventory`, its binder `src/routes/nest/binders/inventory.ts`, and the `reads` of
  `shop-save-routes.postgres.test.ts`. A lane writes only in its own `binders/lane-<n>-*.ts` and `gateway/moved-routes/lane-<n>.ts`.

## Blocked

- Nothing.

## Bugs found during moves

- None yet.

## Open questions for the owner

- Sorting and search of non-English text (closed pull request #61): `COLLATE "C"` fixes the order but breaks case-insensitive search
  on 13 columns that are both sorted and searched. Branch `fix/64-text-collation` is kept.
- Go-live issues #296 to #304 stay open and wait for the stack change. #228 and #225 wait until after go-live.

## Known, not yet done

- Most money columns are still `Float`. They become `Decimal(18,2)` after the move (ADR-060).
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
- On a test server, read the API's log after a sign-in: "was not believed" means the web app does not reach the API from the
  server's own address, and everybody then shares the limit of 50 refused sign-ins in 15 minutes.
