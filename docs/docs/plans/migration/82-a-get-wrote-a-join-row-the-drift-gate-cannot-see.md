# 82 — A GET wrote a join row, in the one place the drift gate is blind

**Recorded as F15** in `BROKEN-81-CAUSES.md` §8 (the row lands with PR #63). Ticket 79 fixed the
**loader** half and left this half open deliberately.

**What happened.** `fixture-lane.ts` took its field list from the **PostgreSQL** DMMF's scalars.
Three Mongo scalar lists became join tables in the translated schema —
`User.utilityCompanyIds`, `UtilityCompany.assignedBuildingIds`, `PromoCode.companyIds` — so to the
Postgres DMMF they are relations, not scalars, and **the loader copied none of them.** No fixture
had ever held such a row, so nothing noticed.

The measured consequence: `utilityCompanyIds` was length 1 on MongoDB and **0 on PostgreSQL** on
three admin routes; a rebuild from nothing left the join table at **0 rows** after the load and
before any request; then **one `GET /api/v1/utility/dashboard` took it to 1**, while
`user.updated_at` stayed unchanged. Without ticket 79's loader fix, that lane's green run had been
bought by the **previous failing run's own write**.

**Why the gate could not see it — two blind spots, both still open:**
1. The drift probe watches the **collections of the lane's model set**. A join table is not in any
   model set, so a write into it is invisible. (Compare ticket 75: the reads-wrote-nothing gate has
   the same shape of blindness for undeclared models.)
2. The write stamped **no `@updatedAt`**, so nothing timestamp-based would have caught it either.

**And it is a read route that writes** — `resolveUtilityContext` backfills `utilityCompanyIds`
with a `prisma.user.update` on a GET. That is the third read-that-writes finding of this
programme (see ticket 74), and the first into a table no gate watches.

## What to build

1. **Make the drift probe cover the join tables of the lane's models**, derived from the DMMF
   rather than hand-listed, so a fourth scalar-list→join-table field is covered the day it is
   added. Prove it with a planted write into a join table: red before, green after.
2. **Decide and record what the GET may do.** This is ticket 74's question for a new site: may
   `resolveUtilityContext` heal on a read at all? If not, the backfill moves to a migration or an
   explicit write path. If yes, it is declared, bounded, and stamps `@updatedAt` so it is visible.
3. **A sweep for the class:** every Mongo scalar list that became a relation in the translated
   schema, each one confirmed either carried by the loader or explicitly out of scope. The
   translator already throws at construction on an unregistered field (`postgres-translated-fields.ts:168-176`);
   this sweep is the read-side equivalent.

**Blocked by:** PR #63 (loader fix and F15's measurement). **Related:** ticket 74 (a read route
that writes), ticket 75 (a gate scoped to the model set cannot see what is outside it).

## Acceptance criteria

- [ ] Drift probe covers the lane models' join tables, list derived from the DMMF
- [ ] A planted join-table write reddens the probe; verdict from the exit code
- [ ] The read-time backfill either removed or declared and bounded, with the decision recorded
- [ ] Sweep committed: every scalar-list→relation field accounted for
- [ ] One affected lane re-run from nothing twice with the probe in place, exit codes quoted
