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
- *Corrected after the architecture review (06:42):*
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

---

## From the sections

**R6-F-1. Where a sales listing learns that a Unit is tenanted.** *Qualifies because:* it contradicts an accepted ADR, and a buyer would notice the difference.
- The brief says "through core or platform, never through pm". ADR-005 says no module other than pm may ask core whether a Unit is occupied, and ADR-012 says sales never sees tenancy events. Both can't hold.
- **Options:**
  - (a) The composition root calls pm's `readTenancyEncumbrance` and hands sales a plain `{ subjectToTenancy, tenancyEndsOn }`, with no identities.
  - (b) A core read over the Lease Unit Events. It contradicts ADR-005 and ADR-012, and it can't tell an active lease from an expired one or from an owner-occupier.
  - (c) Staff type it on the listing. It goes stale.
- **Default followed: (a)**, built and tested (`spike/b8-f-sales-listing`).
- **If wrong:** a few hours either way. Possession is never stored, so nothing needs migrating.

**R6-J-1. Reverse `Person.userId` into `User.personId` (kernel split design).** *Qualifies because:* it is a data migration on the client's real data.
- Under the kernel layering, core may not hold a link to platform's User. The step 5 field `Person.userId` is one.
- **Options:**
  - (a) Reverse the link, so platform's User points to core's Person.
  - (b) Keep it as a named exemption.
- **Default in the design: (a).** Nothing is built or run tonight. It happens only when the kernel split is executed.
- **If wrong:** with (b), the split keeps one more allowlist entry (10 instead of 9), and nothing migrates.

**R6-J-2. A "tenancy key" rule for `companyId`.** *Qualifies because:* it narrows ADR-041(j) for one field name.
- On the base, 10 fields named exactly `companyId` resolve to Company. Under the kernel layering, each one is a core → platform link.
- **Options:**
  - (a) One rule: a field named exactly `companyId` that resolves to Company is the tenancy key, not a link. It is recorded in the split's ADR, and removing the rule fails all 10.
  - (b) 10–11 opaque-reference entries.
- **Default in the design: (a).**
- **If wrong:** the 10 entries are added. They are mechanical.

**R6-I-1. A tenanted Unit with unpaid rent from before the sale cannot be handed over.** *Qualifies because:* it is money.
- Today's collection code (known-bugs row 9) would credit late pre-transfer rent to the buyer, which is wrong under ADR-046 M6-Q1.
- **Options:**
  - (a) Refuse the handover while any pre-transfer Invoice is open (built; utility-only Invoices count too).
  - (b) Allow it and accept the misattribution.
  - (c) Allow it, with the arrears assigned to the buyer explicitly on the Mandate (M6-Q1's own exception; needs step 8).
- **Default followed: (a).**
- **If wrong:** sales with arrears stay blocked until the arrears are settled or cancelled. Under (b), owner money goes to the wrong Owner on every such sale.

**R6-I-2. A buyer must have an owner login.** *Qualifies because:* a user would notice.
- `Ownership.ownerId` is still a required User link, and all of pm's owner money is keyed on it.
- **Options:**
  - (a) Require an owner login before the handover (built; it refuses with `BUYER_HAS_NO_OWNER_LOGIN`).
  - (b) Make `ownerId` optional, so every pm owner-money reader handles a Person-only owner.
  - (c) Key owner money on `personId` (the ADR-026 direction; it is in the step 5 remainder and the kernel split's R6-J-1).
- **Default followed: (a).**
- **If wrong:** the office cannot complete a sale to a buyer who never signs in until (b) or (c) is built.

**R6-D-1. The order in which a levy payment is applied, and what a cancellation does.** *Qualifies because:* it is money, and an owner would notice.
- **Default followed, built:**
  - A payment pays the **oldest due levy first**. Staff may name specific levies instead.
  - Each step is a `LevyAllocation` with a `sequence`, shown on the owner statement.
  - **Cancelling a payment does not re-apply later payments**, so an older levy can reopen while a newer one stays paid.
- **Options:**
  - (a) Oldest first, and no re-application (built).
  - (b) Oldest first, and a cancellation replays every later payment.
  - (c) Staff choose every time.
- **If wrong:** under (b), the cancel path gains a replay step. The allocation rows already hold everything the replay needs.

**R6-D-2. Overpaying a levy.** *Qualifies because:* it is money, and an owner would notice.
- **Default followed:**
  - A **manual overpayment is refused** whole. That is M1's rule, unchanged: staff record the exact amount.
  - Through the (unused) gateway interface, an excess goes to **Owner Credit, a liability**, with a `WAAFI_OVERPAYMENT` alarm row.
  - Credit is held, not applied automatically to the next levy.
- **Options:**
  - (a) As built.
  - (b) Accept a cash prepayment as credit.
  - (c) Apply credit automatically to the next levy run.
- **If wrong:** (b) or (c) each add one path. Owner Credit is already its own account, so nothing is reposted.

**R6-D-3. Assoc documents are numbered per association.** *Qualifies because:* a user would notice. (This covers section C's levy numbers too, per amendment A6.)
- The same `LRC-` receipt number can therefore appear in two associations of one Company.
- **Options:**
  - (a) Per association, keyed `<associationId>:<year>` (built).
  - (b) One sequence per Company.
- **If wrong:** under (b), the period key changes before first use. Nothing has been issued in production.

**R6-G-1. Who gets a forfeited sale deposit.** *Qualifies because:* it is money.
- **Default followed:** the seller, as a payable (2060 Owed to Sellers, a liability). It is never Company income. At closing, the deposit is applied to the price and owed to the seller.
- **Options:**
  - (a) The seller (built).
  - (b) The Company, as income.
  - (c) A split between them.
- **If wrong:** posting P3 changes its credit account. Nothing else moves.
