# ADR-060 — The stack change comes first; the API is laid out as `platform` and `business`

**Date:** 2026-12-23
**Status:** accepted (decided by the owner)
**Replaces:** the ruling of 21 Dec 2026 that paused the NestJS work until after go-live.
**Amends:** ADR-056 (the target of the money conversion) and ADR-059 (when MongoDB is removed).

**Question.** Go live first on a system that is part NestJS and part Express, or finish the move to NestJS and PostgreSQL first? And what
layout, input checks, money type and deployment form does the finished system have?

**Answer.**

| Subject | Decision |
| --- | --- |
| Order | The stack change comes first, go-live after. Go-live has no date until the first module has been moved and its time and cost are known. |
| Companies' data | One database, separated by `companyId` (ADR-054 stands). |
| Layout | `src/platform/` holds platform and `src/platform/billing/` holds billing. `src/business/<area>/` holds core, pm, assoc, sales, shop, stock, utility, hr and books. A module has `presentation/`, `application/`, `domain/` (only when it has such rules), `infrastructure/` and `<module>.module.ts`. |
| Moving a module | Existing logic is moved as it is, not rewritten: same rules, same numbers, same screens. |
| Input checks | zod stays. Swagger is built from the zod schemas. class-validator is not added. |
| Money | The `Float` money columns become `Decimal(18,2)`, after the move, one area at a time, each reviewed. The 36 integer-cent columns in associations and sales stay as they are (ADR-010). Rates, quantities and percentages are not money; their precision is chosen separately. |
| Languages | No translations now. |
| Deployment | Docker files for the deployment team. The systemd scripts in `deploy/` stay. |
| MongoDB | Removed after the last route has left Express. ADR-059 said after go-live. |

The layout is the one used by Rukna, another product of the same team. Only the layout is copied, never its business rules.
The new system still starts empty with one company (ADR-059, kept in the docs repository).

**Why.** A go-live on two frameworks and two databases would hand the deployment team a system that changes shape straight after they
take it over. Moving first means they receive the finished shape once.

**Considered options.**
- Go-live first (the ruling of 21 Dec). Rejected by the owner on 23 Dec for the reason above.
- `Decimal` for every money column. Rejected: associations and sales are already exact in integer cents, and converting them means
  reworking correct code and its rounding rules.
- class-validator, as the README said. Rejected: every route already has a zod schema, and a second set of rules would have to be kept equal to it.

**What changed because of it.** `src/areas/` is gone. The architecture rules in `src/architecture/` map the new folders and are as strict as
before. The README no longer says class-validator or integer cents for every money field.
