# Phase 0 questions, round 6 (from Brief 8)

**Date:** 2026-11-07
**Status:** open. Every entry has a default, and the work follows it.

**What qualifies for this file.** Brief 8's standing rule takes the smaller of two safe options and logs it in `docs/decisions/RUN-DECISIONS.md` instead of asking here. An entry belongs here only if it involves:
- money;
- the client's real data;
- something irreversible;
- a contradiction of an accepted ADR;
- a difference a user would notice.

**Who files.** The orchestrator files every entry. Sections propose candidates in their reports, and only those that pass the test land here. The test excludes most things.

---

## R6-0. Three premises in Brief 8 that the code does not support (orchestrator, 06:00)

*Qualifies because:* each contradicts an accepted ADR (ADR-041(c), ADR-046, round 5 R5-B-6) or the brief's instruction.

**R6-0a. "Reuse the invoice run, the payment service, the receipt counter, the split service, the owner statement, the arrears ageing."** These are all **pm-area code**:
- `src/services/financial/**`, `src/services/owner-invoice/**` and `src/services/owner-ledger*.ts` (the owner statement) are pm, by the code map.
- *Corrected after the architecture review (06:50):*
  - `src/services/report/**` is **unmapped**, and so unchecked under ADR-041(k). Assoc importing it would pass only because the test can't see it, so nothing builds on it.
  - **The ageing buckets are already books** (`books-subledgers.service.ts`), and they are reused directly.
  - **The WaafiPay rails are not reusable:** `WaafiPayTransaction` requires a pm Invoice and Tenant. Tonight's levy and deposit payments are recorded by staff, and the gateway is a gap until P2-1.

ADR-041(c) says a Module never reads another Module, so assoc code calling them would fail the architecture test.

- **Options:**
  - (a) **Lift**: move the module-neutral part into books (`src/services/books/`) or platform (`src/utils/`). PM calls the lifted code, and the golden master proves PM unchanged.
  - (b) A declared exemption for assoc → pm.
  - (c) Re-implement inside assoc.
- **Default followed: (a).** (b) is the erosion the allowlist rules exist to prevent. (c) is what the brief calls failure. Each lift has one owning section (`BRIEF-8-contracts.md` §2).
- **If wrong:** with (b), the lifts are reverted, which is safe because each one is golden-master-identical, and assoc imports PM directly behind allowlist entries. Either way, the reuse count is the same.

**R6-0b. "`pm.rental_unit`" and "the `period_apportionment` field on the Mandate" do not exist.** The rental fields are still on `Unit`; step 9, deferred to Brief 9, moves them. The Management Mandate is step 8 and is not built.
- **Options:**
  - (a) Build a **minimal** `RentalUnit` role table now: unitId and effective dates, with no rental fields and no backfill. Put `periodApportionment` on `Association`, with the same enum and semantics as ADR-046, for step 8's Mandate to reuse.
  - (b) Wait for steps 8 and 9.
- **Default followed: (a),** because sections F and I can't be done otherwise. ADR-046 says the setting lives "on the Mandate". Tonight it lives on the Association for assoc, and the Mandate gets the same enum in step 8.
- **If wrong:** if step 9 must own the table's creation, F's `RentalUnit` is dropped and recreated there. Nothing reads it except tonight's tests and the handover.

**R6-0c. Kernel split timing.** Round 5 (R5-B-6) decided: *"The layering gets fixed before the two new modules are written, not after."* `THREE-LINE-COMPLETION-PATH.md` puts the kernel split in the gate before assoc and sales. **Brief 8 writes assoc and sales code tonight and leaves the split as design only.**
- **Options:**
  - (a) Build tonight anyway, on spike branches. New code reaches the machinery directly through `src/lib/**` and `src/utils/**`, as PM does, so the split moves those files once for every area.
  - (b) Do the split first.
  - (c) Build nothing in assoc or sales.
- **Default followed: (a).** The brief is the later instruction, and the brief says the owner moved the start date. Section J measures what the split costs with the new code in place.
- **If wrong:** if the round 5 order holds, tonight's assoc and sales branches wait and are rebased after the split. Their imports are the only thing the split touches.

**R6-0d. ADR-041(h) says "No `assoc` code merges until [the books inversion, P2-1] is done."** *Qualifies because:* it is an accepted ADR.
- Tonight's assoc code is built on spike branches and merged nowhere, so it complies.
- But the integration branch `spike/three-lines-integration` does join assoc code to everything else.
- **Default followed:** the integration branch is a spike, so it is a merge into nothing that ships. **No assoc code reaches `phase-0/boundaries` or `main` until P2-1 closes** (12–21 engineer-days, `BOOKS-INVERSION-count.md`).
- **If wrong:** if (h) means "not even on an integration spike", that branch is left unbuilt, and the ten section branches stand alone.

**R6-0e. The base and the integration branch are merges, and ADR-048 condition 1 says "nothing is merged anywhere", including other spike branches.** *Qualifies because:* it is an accepted ADR.
- Brief 8 itself orders one integration pass onto `spike/three-lines-integration`. A common base is needed so ten sections share one tree.
- **Default followed:** I read the brief as authorising both, for this run. The source branches are unmoved, and both merges are on `spike/*` names only.
- **If wrong:** both branches are abandoned, which loses nothing, because each section branch can be rebuilt on the rehearsal and Tier 2 tips separately.

**R6-0f. Association money (ADR-009: "Books, the Company's own, plus one per Association").** *Qualifies because:* it is money.
- At 06:03 the contract put association accounts in the Company's Book. The review showed that this contradicts ADR-009.
- **Default now followed (amendment A7):** an opaque `bookRef` on the books models. Null means the Company's own Book. It is hidden from frozen responses, so the golden master and the Company's trial balance are unchanged. Each association Book balances alone, and levies are never Company income.
- **If wrong:** if associations must be a separate Company or tenant instead, section E's `bookRef` is reverted, and C and D post to whatever that Book becomes. Their posting plans don't change.

**Housekeeping.** `docs/findings/TIER-2-deltas.md:228` says `DocumentNumberCounter` is area **pm**. As of the base (O-2) it is **books**. The line is annotated, not rewritten.
