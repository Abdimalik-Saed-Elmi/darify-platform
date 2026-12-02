# 59 — Port the inline `isSet` sites the helpers cannot see

**What to build:** The 19 routes of causes A1–A3 in `docs/docs/findings/BROKEN-81-CAUSES.md`
answer 500 on PostgreSQL because three service files build raw `isSet` filters inline instead
of going through `mongo-filters.ts`: `services/books/books.service.ts:321` (accounting chart,
ledger-accounts, opening-balances), `services/stock/units-of-measure.service.ts:56/:96`
(units-of-measure, inventory items, POS products — both mounts), and
`services/shop/shop-account.service.ts:37` (POS ledger and sales — both mounts). Port each
through the measured-column helpers, exactly the lane-46 `nullOrUnsetArms` pattern.

**Four columns need measuring into `ABSENT_BECAME_ON_POSTGRES` first:**
`ExpenseCategory.ledgerAccountId` · `SaleProduct.baseUnitId` · `InventoryItem.baseUnitId` ·
`PosSale.status`. A helper call without its committed column measurement is a guess.

**The reach is a measurement:** a first search found 17 live inline sites in 13 files — one
search's sample. The sweep runs with named searches and an N+1 plant before any site count is
claimed.

**Coordination with ticket 54:** `reservation-link.service.ts:164-165` hides an inline
`isSet` BEHIND the ObjectId regex on the create and revoke paths — those routes start
answering 500 the moment 54's regex fix lands unless this ticket covers them first. **54 must
not land its reservation-link changes before this ticket covers those sites** (or the two
land together).

**Blocked by:** None — can start immediately.
**Unblocks:** ticket 60's accounting/POS re-runs (with 54 and 58).

## Acceptance criteria

- [ ] The sweep: every inline `isSet` site named via at least three search shapes, per-file
      counts, the ref, and a planted N+1 site found and reverted
- [ ] The four columns measured on the lane copy and committed before any helper call reads
      them; the Mongo arm byte-identical, pinned by test
- [ ] The reservation-link sites covered, with the 54-interaction stated in the PR body
- [ ] tsc clean AND the harness boots; the touched routes' lanes re-run status-clean or the
      failure named
- [ ] Reviewed in a fresh context (shared service code beside money reads)

> **Amendment (2 Dec, from PR #35):** `alarm-feed.service.ts`'s three inline `isSet` sites are already ported (lane 49, the nullOrUnsetArms pattern, AuditLog.companyId measured CLEAN). The sweep must not double-count them; its baseline is main AFTER PR #35 lands.
