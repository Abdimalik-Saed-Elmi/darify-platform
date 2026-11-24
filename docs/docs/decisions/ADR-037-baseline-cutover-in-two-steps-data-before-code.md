# ADR-037 — The baseline reaches production in two steps, and the data is remediated before the code

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q3, as amended (`PHASE-0-answers-round-2.md` §Q3).
**Amends:** ADR-034 (Tier 2 is now **accepted**), ADR-017 and ADR-035 (step 1b waits for this cutover's bake).
**Plan:** `docs/plans/BASELINE-CUTOVER-plan.md`. **Index evidence:** `docs/findings/UNIQUE-INDEX-cutover-check.md`.

**Question.** When and how does the Sukaan baseline (`bb33179`) reach production, given that production runs `aebf690`, the histories are unrelated, and `deploy.sh` runs `prisma db push` with 11 new unique indexes?

**Answer.** A separate cutover, after the Tier 1 bake and before the step 1b snapshot (option i). It goes by a different route from the round-2 default:

1. **Survey.** Run the read-only duplicate and null-collision count for every new unique index on production.
2. **Decide the cutoff.** One instant, fixed and written down before the cutover.
3. **Remediate the data, as its own operation.** It runs before any code changes and is reversible on its own. Issued invoice and receipt numbers are **never renumbered**, because customers hold them. Historical duplicates are documented and left alone.
4. **Code step one.** `git pull` the droplet's existing `server-skyproperty` checkout forward to its own `main`, using the mechanism that already works. It can be staged commit by commit, and each stage reverts in the ordinary way.
5. **Code step two.** Switch the checkout's origin to `sukaan-api`. By then the trees differ by one file (`copyData.js`), so this is a no-op that also removes the leaked credential from the deployed tree.
6. **The baseline release.** Tier 2, S6 and the partial unique indexes ship in the cutover code. The indexes are created by a script, not by `db push`.
7. **Bake** across one month-end invoicing run. The step 1b snapshot is taken after this bake.

**Any unique index that can't be built on historical data** becomes a partial unique index that covers only records created at or after the cutoff, with `partialFilterExpression`. An index whose field is absent on old documents (a null collision) is filtered on the field's existence instead. If neither works, the index is dropped from the cutover. No index is left for `db push` to try and fail on.

**Considered options.**
- A fresh clone of `sukaan-api` in one movement (the round-2 default) was rejected. It multiplies the repository-change risk by the six-weeks-of-code risk, and it makes the deploy a big bang that ADR-017 exists to avoid.
- Shipping the Tier 2 M2 fix in the same movement as the index it protects was rejected as circular. The data operation goes first, so the index never meets data it can't hold.
- Renumbering duplicates was rejected. Customers hold those numbers.

**Evidence, the same day** (`UNIQUE-INDEX-cutover-check.md`). All 11 indexes new in the cutover sit on collections that don't exist at `aebf690`, and each arrives with its model. **All 11 build as they are**; none is partial or dropped. The `Invoice` number unique has been in production since June. The index that history can break is **Tier 2's new receipt-number unique (M2)**, so the partial-by-cutoff design, the counter floors and the data operation apply to that index. Step one's stages also carry the Tier 1 fixes, because a plain pull of `main` would drop them. See `BASELINE-CUTOVER-plan.md` §0.

**What changed because of it.** Partial unique indexes leave `schema.prisma` and become a reviewed index script (ADR-001 already provides for raw index scripts). Tier 2 lands in this cutover, with S6.

**Amendment (2026-11-07, ADR-049). The cutover is void** (ADR-049 V9): it moved the predecessor's droplet from `aebf690` to the Sukaan baseline, and this system has no production. Its data machinery is **dormant, not deleted**: the cutoff and release window (D1), the partial-by-cutoff receipt index and the index script (D2), the duplicate, counter-floor and gateway-overpayment surveys (D3–D5), the remediation operation (D6) and the index inventory (D11). They reactivate the first time real data is imported from the client's spreadsheets or the predecessor's database, or on the first deploy to a machine with existing records.
