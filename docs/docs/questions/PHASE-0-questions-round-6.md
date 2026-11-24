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
- *Added from section C (its R6-C-3) and LEDGER-REVIEW-D:* Levy numbers work the same way. Two associations of one Company can both hold `LVY-2026-00001` (unique on `associationId, levyNumber`), so every printed receipt and levy notice must name its association.

**R6-G-1. Who gets a forfeited sale deposit.** *Qualifies because:* it is money.
- **Default followed:** the seller, as a payable (2060 Owed to Sellers, a liability). It is never Company income. At closing, the deposit is applied to the price and owed to the seller.
- **Options:**
  - (a) The seller (built).
  - (b) The Company, as income.
  - (c) A split between them.
- **If wrong:** posting P3 changes its credit account. Nothing else moves.

**R6-A-1. When to fix O7: the company screen cannot create a tenant login.** *Qualifies because:* a user would notice.
- Reproduced on real MongoDB: a TENANT login with `tenantId` answers 500 (`User not found`, read outside the transaction), and without one 400. It is live in production; the workaround is the tenant screen.
- **Options:** (a) the next small release after the Tier 2 baseline, at High; (b) Phase 1.
- **Default followed: (a)**, proposed in `EXISTING-DEFECTS.md` O7. Nothing is released tonight.
- **If wrong:** (b), if the client confirms nobody makes tenant logins from that screen. The fix is one line (read through `tx`) plus its test.

**R6-B-1. What the period's first day decides for a levy.** *Qualifies because:* it is money. (B's candidates 1 and 2, C's R6-C-4.)
- **Built:** membership and quotas are those in force on the period's first day. A quota change mid-period applies next period, and a Unit joining mid-period pays from the next one.
- A Unit with no Owner on the first day under WHOLE_PERIOD (a first sale mid-period, a new build) is reported UNOWNED by B's function, and C **refuses the whole run**, naming the Units.
- **Options for the unowned Unit:** (a) refuse the run (built); (b) the first Owner in the period owes all of it; (c) PRO_RATA for that period; (d) charge the developer, the Company or a suspense account. **For quotas:** first day (built), or pro-rated by day.
- **If wrong:** (b) is a few lines in the WHOLE_PERIOD branch. Pro-rated quotas mean C splits the budget by schedule segment and calls B's function per segment. Nothing is issued in production.

**R6-C-1. Who takes the residual cent, and the designated residual holder.** *Qualifies because:* it is money, and it contradicts ADR-004. (C's R6-C-1; LEDGER-REVIEW-I D8.)
- ADR-004 (Q4-11) gives ties to a designated Owner who "carries it every period", by "the same method as levy apportionment". The brief asked for rotation. **Built:** `apportion.ts` rotates ties from `LevyRun.residualHistory`; a larger fractional part still wins.
- Section I switches joint ownership on for associations but records **no** `residualShareHolder`, and leaves the leftover basis point to the caller's arithmetic.
- **Options:** (a) rotate (built); (b) ADR-004's designated holder, for levies and for Owner's Shares alike.
- **Default followed: (a)** for levies, as the brief says. Thirds of a Unit are accepted without a designated holder until this is answered.
- **If wrong:** under (b), `apportion.ts` takes a `designatedKey` instead of the history (a few lines), and the handover records `residualShareHolder` or refuses shares not computed by largest remainder. Issued Levies are not recomputed.

**R6-C-2. How an association's levies are accounted for.** *Qualifies because:* it is money. (C's R6-C-2; E's R6-E-2 and R6-E-3.)
- **Built:** a levy posts Dr Levies Receivable / Cr Fund in the association's Book, dated the period start (accrual). The Fund is a LIABILITY, "held for the owners". ADR-045's "bank = Σ fund = Σ owner balances" is read as `bank = fund − arrears + ownerCredit`, with the control-account ties.
- **Options:** (a) as built; (b) the Fund as equity; (c) cash basis, the Fund credited only when collected, so bank = fund + credit literally; (d) date a levy on the run date.
- **Default followed: (a).**
- **If wrong:** (b) changes the kind of three accounts; (c) changes C's posting to Cr deferred levies and rewrites the identity, with the checks kept; (d) is one field in `issueLevy`. Entries already posted need a reversal and re-post; none exist in production.

**R6-C-3. A levy run before the Books Start Date, and whose start date an association uses.** *Qualifies because:* a user would notice. (C's R6-C-5; LEDGER-REVIEW-D check I-3.)
- **Built:** a levy run is refused without a Books Start Date, or for a period before it. PM instead skips the posting and catches up later. Levy payments follow PM: before the start date, the cash moves and the journal is skipped.
- An association's Book uses the **Company's** start date (`booksGate` reads the Company's BooksSettings).
- **Options:** (a) as built; (b) allow the run and post through catch-up, as PM does, which needs an `ASSOC_LEVY` catch-up path; (c) a start date per association Book.
- **Default followed: (a).**
- **If wrong:** (b) adds the catch-up path; (c) adds a setting the gate reads. Nothing already posted moves.

**R6-E-1. The association's bank Account appears in PM's Cash & Bank lists.** *Qualifies because:* it is money, and staff would see it. (E's R6-E-5.)
- E filtered the books screens, not the financial ones, so staff can pick the association's Account for a rent payment or a Transfer.
- Once E is integrated, the books refuse the mixed-Book entry: the payment rolls back, or (on the M4 paths) raises a PostingFailure. Where the journal is skipped (before the Books Start Date), nothing refuses it. Not every PM path has been traced.
- **Options:** (a) visible, with the books refusing (built); (b) hidden from PM payment pickers and Transfers.
- **Default followed: (a).**
- **If wrong:** (b) filters the PM Cash & Bank lists on `bookRef`. Moving money between the Company and an association needs ADR-045's control 2 posting, which is not built.

**R6-H-1. How close counts as "the same land" in double-sale detection.** *Qualifies because:* staff would see refused closes, and a missed match is a double sale. (H's R6-H-1, -2, -5 and -10.)
- **Built, each erring toward refusing:** coordinates within 15 m, widened to the two readings' accuracies and capped at 50 m; a shared prior owner within 30 days (+31 per side dated to the month, +366 to the year), and no dates counts as a match; "plot 12" with no district on one side matches any plot 12; Units in one Building are not compared on location, plot, Address or owner.
- **Known misses:** readings at a 20 m plot's gate and its far corner (up to 28 m apart); one owner selling a plot to A in 2015 and to B in 2023; one flat recorded twice in a Building as `3A` and `3-A`.
- **Options:** 10 m or 25 m; flag any shared owner who gave up title on both chains, whatever the dates; normalise unit numbers within a Building; a rule on where the reading is taken.
- **If wrong:** each is a constant or one rule in `title-match-rules.ts`. A hold already raised is resolved by a person.

**R6-H-2. The title completeness score's weights.** *Qualifies because:* a buyer sees the score, and wrong weights tell them a title is better or worse evidenced than it is.
- **Built:** 12 checks summing to 100 (`COMPLETENESS_WEIGHTS`; the table is in `b8/H-report.md`). Elders' approval and municipal approval are 10 each. Grades: ≥ 80 WELL_EVIDENCED, ≥ 50 PARTLY, ≥ 1 POORLY.
- **Needs:** someone who has done conveyancing in Mogadishu, on whether the two approvals are equal and whether a notary's stamp (today `OTHER`) belongs.
- **Default followed:** as built.
- **If wrong:** the weights are one table, and the score is computed on read.

**R6-H-3. A Unit with no title chain cannot close.** *Qualifies because:* staff would notice.
- **Built:** refused with `NO_TITLE_CHAIN`, resolvable by a person, because three of the four checks cannot run.
- **Options:** (a) refuse (built); (b) allow, with those checks skipped.
- **If wrong:** under (a), every sale without a chain needs a resolution note, and **G's end-to-end sale test will be refused at integration** until it opens a chain. That is this default, not a bug. Nothing yet appends the buyer to the chain at closing, so the next resale is held for a person until G or I calls `addTitleLink`.

**R6-H-4. A plot's own Address.** *Qualifies because:* ADR-029's amendment says a Unit with its own address "is a new decision".
- **Built:** a title chain may name a core Address, created through `createAddressTx` and never merged with a look-alike. Unit gains no field.
- **Options:** (a) as built; (b) an Address on the Unit (a core field); (c) no Address for plots, description only.
- **If wrong:** (b) moves one reference from the chain to the Unit; (c) drops the `SAME_ADDRESS` check.

**R6-H-5. Who may clear a double-sale hold, and what clearing covers.** *Qualifies because:* a wrongly cleared hold lets a double sale close, which cannot in practice be undone. (H's R6-H-7 and R6-H-9.)
- **Built:** any Company ADMIN, with a note of at least 20 characters, attributed and dated. CLEARED clears exactly its match keys for that deal, permanently, even if a chain's coordinates are edited later. UPHELD blocks the deal for good.
- **Options:** someone other than whoever raised the deal; two people; platform staff for UPHELD; re-raise when the matched values change.
- **If wrong:** today one person can clear their own double sale with one note. A second approver is a field and a check in `resolveDoubleSaleHold`.

**R6-H-6. Scans of owners' and witnesses' ID cards are stored public-read.** *Qualifies because:* it is the client's real data, the personal data of real people.
- `uploadFile` sets `ACL: 'public-read'` on every object (`digitalocean-spaces.ts`), so title evidence, ID documents included, is readable by anyone with the URL. H reused the service unchanged, as instructed.
- **Options:** (a) as today; (b) a private ACL with signed URLs (`generateSignedUrl` exists) for title evidence; (c) the same for every upload.
- **Default followed: (a)**, on a spike only. No real evidence is uploaded tonight.
- **If wrong:** (b) or (c) must land before any real evidence is uploaded. Objects already public need their ACL changed.

## From the reviews

`b8/ARCH-REVIEW-J-F.md` raises defects (J-1, F-1, F-2 and others), not questions; they are in `BRIEF-8-progress.md`. `b8/LEDGER-REVIEW-D.md`'s check I-3 is in R6-C-3, and its receipt-naming point is on R6-D-3. `b8/LEDGER-REVIEW-I.md` rejects Q1 and Q2 with defects D1–D8; section I is fixing D1, D2 and D5 now, and D8 is in R6-C-1. Its one open policy question is below.

**R6-LR-I-1. Who gets the move-out damage deduction for damage done before a sale.** From `b8/LEDGER-REVIEW-I.md` (P1). *Qualifies because:* it is money.
- The deposit liability is the Company's, held for the Tenant, so a sale does not move it. But the damage deduction at move-out is credited to whoever owns the Unit at move-out (`findActiveUnitOwnerId`), so damage done in the seller's tenure pays the buyer. ADR-046 does not decide it.
- **Options:** (a) the Owner at move-out (today's pm code); (b) the Owner who held the Unit when the damage was done, as staff record it; (c) when the Lease spans a handover, staff assign the deduction by hand.
- **Default followed: (a)**, unchanged.
- **If wrong:** the move-out posting takes an `ownerId` from staff or from a date, instead of the live lookup. Decide it alongside M6-Q1.

---

**Count.** Round 6 holds **28 entries**: R6-0a–f (6), the 9 filed earlier from F, J, I, D and G, and **13 filed now**: 12 from sections A, B, C, E and H, and 1 from the reviews (R6-LR-I-1). Those five sections proposed **29 candidates**. 20 went into the 12 entries (by merging), 1 became a line on R6-D-3, and 8 were filtered to `RUN-DECISIONS.md`.
