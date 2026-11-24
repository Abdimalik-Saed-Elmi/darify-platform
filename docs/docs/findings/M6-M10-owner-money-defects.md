# M6 and M10: Owner money defects shown by the golden-master harness

**Date:** 2026-11-06
**Status:** recorded, **not fixed**. Triage is ADR-034 Tier 3: fixed in Phase 1, on purpose. Phase 0 must reproduce both defects exactly (ADR-016). The pinning rows are 9 and 10 in `docs/known-bugs-phase0.md`.
**Parent entries:** M6 and M10 in `docs/findings/EXISTING-DEFECTS.md` (from `docs/conventions/backend-money.md` observations 5 and 10). This file covers only the part of each one that the harness makes visible:
- M6: who is credited with a Payment's rent, and at what fee.
- M10: a FIXED fee charged again on each part-payment.

The rest of each parent entry stays in `EXISTING-DEFECTS.md`.

**Evidence base.**
- Harness run `C:/dev/sukaan-wt/harness/golden-master-out/orch-r2-1/`. Its `manifest.json` gives frozen now `2025-03-18T09:00:00.000Z` and seeds 1592590337/8/9. The files cited below are byte-identical in `orch-r2-2`, which I checked with `cmp`.
- Scenario `scripts/golden-master/scenario.ts` at harness commit `820114b`.
- Code: `Backend/src` at `bb33179`, the baseline.

Ids such as `Invoice#63` are mask register R1 labels (creation ordinals), and `t#n` values are R2 audit stamps. Nothing was run against any database, and the harness itself was not run.

---

## M6: A Payment's Owner and fee are resolved when the Payment is recorded, not from the Invoice it pays

| | |
|---|---|
| **ID** | M6 (the payment-time part; the parent entry also holds "arrears follow today's rent") |
| **Severity** | **High.** Rent is credited to a Person who may not be owed it. The Owner Funds Payable that a payout draws on is then wrong for two Owners, and nothing flags it: the books health check reports `mismatches: 0` (`04-trial-balance/books-health-check.json`). |
| **Area** | `pm` rent collection, `books` rent postings |

### What happens

When a Payment carries rent, the Owner Ledger credit, the fee and the Payment's Journal Entry Owner dimension all come from two lookups made at that moment:
- the Unit's **currently active** Ownership;
- the Unit's **current** `UnitFeeSettings`.

Three things are ignored:
- the Invoice's rent period;
- the Owner that the Invoice's own Journal Entry was posted to;
- the Ownership and Mandate that were in force for that period.

After a change of Owner, therefore:
1. **Code-evidenced:** rent for a period *before* the change, collected *after* it, is credited to the **new** Owner. The fee is taken at whatever the Unit's fee settings say today, which are the terms agreed under the **old** Owner, because fees belong to the Unit and are not copied or re-agreed.
2. **Output-evidenced:** an Invoice's rent and the Payment against it are posted to **different Owners** in Uncollected Owner Rent (2110). The per-Owner balance of 2110 then no longer matches what each Owner is owed.

**What the harness does and doesn't show.**
- The harness's changes of Owner (S01, S02) are **back-dated**. They are recorded on 18 March with effect from 1 February, after the February Invoices had already been posted to the old Owners.
- So the February Invoices that P09 and P19 pay are, by the Ownership dates now stored, *in* the new Owner's period. No Invoice for a period wholly before the change was still open when the change was made, because January was paid in the seed.
- The harness therefore shows the mechanism: the Owner and fee at payment time, with the Invoice ignored. It also shows the inconsistency in 2110. It does **not** show case 1 directly.
- Case 1 follows from the same code path, because the lookup has no date input (see Root cause). Test M6-T1 below pins it in Phase 1.
- The fee half is also evidenced only by code. Fees are one row per Unit (`unitId @unique`, `Backend/prisma/schema.prisma:852`), so in the harness both the ended and the new Ownership show the same `UnitFeeSettings`, and no fee value differs.

### Money impact in the harness example

Scenario steps (scenario.ts at `820114b`):
- **S01** (`:141-142`) records Khadija as Owner of Hodan Towers 201 from `2025-02-01`. Abdirahman's Ownership#5 is ended with `endDate 2025-02-01T00:00:00.000Z`.
- **S02** (`:143-144`) does the same for Bakara Plaza G02: Fadumo from `2025-02-01`, and Nimco's Ownership#18 is ended.
- **P09** (`:339-343`) pays 200 on Hodan Towers 201's February Invoice INV-25-8370. Its rent is 450.
- **P19** (`:372-376`) pays Bakara Plaza G02's February Invoice INV-25-0073 in full (602.60, of which rent is 500).

**Owner Ledger and Owner Funds Payable**

Both fees are the Unit's PERCENTAGE fee: 10 % on Hodan Towers 201 and 12 % on Bakara Plaza G02.

| Payment | Rent | Fee | Net to Owner | Credited to (today) | Invoice was posted to |
|---|---|---|---|---|---|
| RCP-2025-00096 (P09) | 200.00 | 200 × 10 % = 20.00 | 200.00 − 20.00 = **180.00** | Khadija | Abdirahman |
| RCP-2025-00106 (P19) | 500.00 | 500 × 12 % = 60.00 | 500.00 − 60.00 = **440.00** | Fadumo | Nimco |

Which Owner is over- or under-credited depends on policy question M6-Q1 below:
- **"The Owner whose Ownership covers the rent period"** (the recommended default). Then the Owner Ledger credits are right in this example, because February is the new Owners' period under the back-dated dates. The **Invoice side** is wrong instead (see the 2110 table below).
- **"The Owner the Invoice was issued to"**. Then:
  - Khadija is over-credited **180.00** and Abdirahman under-credited **180.00**.
  - Fadumo is over-credited **440.00** and Nimco under-credited **440.00**.

The Company's Service Fee Income (20.00 + 60.00 = 80.00) is the same under either policy, because the fee rates are equal.

**Uncollected Owner Rent (2110), per Owner, on the two Units**

These balances are summed from `04-trial-balance/journal-lines.json`, as credit − debit. They are wrong under **either** policy.

| Unit | Owner | 2110 lines | Balance now | Under "covers the period" | Under "as issued" |
|---|---|---|---|---|---|
| Hodan Towers 201 | Abdirahman | Cr 450.00 (Feb INV-25-8370) | **450.00** | 0.00 | 450.00 − 200.00 = 250.00 |
| Hodan Towers 201 | Khadija | Dr 200.00 (P09), Cr 450.00 (Mar INV-25-3823) | **250.00** | 250.00 + 450.00 = 700.00 | 450.00 |
| Bakara Plaza G02 | Nimco | Cr 500.00 (Feb INV-25-0073) | **500.00** | 0.00 | 500.00 − 500.00 = 0.00 |
| Bakara Plaza G02 | Fadumo | Dr 500.00 (P19), Cr 500.00 (Mar INV-25-8592) | **0.00** | 500.00 | 500.00 |

Per Unit the totals are right: 450 + 250 = 700 on Hodan Towers 201, and 500 + 0 = 500 on Bakara Plaza G02. That is why the trial balance and the health check, which works per account rather than per Owner, both pass. Two cases show the per-Owner split is wrong:
- Nimco shows 500.00 of uncollected rent on an Invoice that is **PAID** (`02-payment-allocation/invoices-after.json`, key `Bakara Plaza|G02|2025-02`: `balance 0, status PAID`).
- Khadija shows −200.00 against an Invoice that was never posted to her.

### Evidence

`03-owner-statement/owner-khadija-ledger.json`. Rows 322-356 are the Owner Ledger rows written by P09:
```json
"id": "OwnerLedgerTransaction#192", "type": "SERVICE_FEE", "amount": 20,
"note": "Service fee $20.00", "ownerId": "User#5",
"referenceId": "FinancialPayment#96", "unit": { "unitNumber": "201", "building": { "name": "Hodan Towers" } }
"id": "OwnerLedgerTransaction#191", "type": "RENT_INCOME", "amount": 200,
"note": "Rent payment RCP-2025-00096", "ownerId": "User#5", "referenceId": "FinancialPayment#96"
```
The same file, line 22, holds `Ownership#39`: Hodan Towers 201, `startDate 2025-02-01T00:00:00.000Z`, `feeSettings.id "UnitFeeSettings#5"`.

`03-owner-statement/owner-abdirahman-ledger.json`, from line 102 (the ended Ownership). It carries the **same** fee settings row as Khadija's:
```json
"endDate": "2025-02-01T00:00:00.000Z",
"feeSettings": { "additionalFees": [], "id": "UnitFeeSettings#5", "serviceFeeType": "PERCENTAGE", "serviceFeeValue": 10 },
"id": "Ownership#5", "isActive": false, "startDate": "2023-12-01T09:00:00.000Z"
```

`03-owner-statement/owner-fadumo-ledger.json`:
- rows 277 and 311 hold `OwnerLedgerTransaction#211` (SERVICE_FEE 60) and `#210` (RENT_INCOME 500, "Rent payment RCP-2025-00106");
- line 22 holds `Ownership#40` (Bakara Plaza G02 from 2025-02-01, `UnitFeeSettings#18`).

`03-owner-statement/owner-nimco-ledger.json`, line 44, holds `Ownership#18`, ended `2025-02-01T00:00:00.000Z`, with the same `UnitFeeSettings#18`.

`02-payment-allocation/payments.json`, key `payment-07` (P09), from line 1136:
```json
"ownerAccount": { "creditedAmount": 200, "feesTotal": 20, "netAmount": 180,
  "owner": { "email": "khadija.owner@hamarhomes.test", "id": "User#5" } },
"paidAt": "2025-03-15T09:00:00.000Z", "paymentMonth": "2025-02", "invoiceId": "Invoice#63"
```
Key `payment-17` (P19), from line 2927, shows `creditedAmount 500, feesTotal 60, netAmount 440, owner fadumo.owner@…`, on `invoiceId "Invoice#67"`.

`04-trial-balance/journal-lines.json`. Each Invoice's rent is held for the old Owner, and the Payment releases it for the new one:
```
986:  2025-02-01T09:00:00.000Z | INVOICE INV-25-8370 (Invoice#63) | e202 L1 | 2110 Uncollected Owner Rent | Dr 0.00 Cr 450.00 | owner=abdirahman.owner@hamarhomes.test unit=Hodan Towers|201 …
1438: 2025-03-15T09:00:00.000Z | PAYMENT RCP-2025-00096 (FinancialPayment#96) | e347 L2 | 2110 Uncollected Owner Rent | Dr 200.00 Cr 0.00 | owner=khadija.owner@hamarhomes.test unit=Hodan Towers|201 …
1439: … | e347 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 180.00 | owner=khadija.owner@hamarhomes.test …
1440: … | e347 L4 | 4100 Service Fee Income | Dr 0.00 Cr 20.00 | owner=khadija.owner@hamarhomes.test …
855:  2025-02-01T09:00:00.000Z | INVOICE INV-25-0073 (Invoice#67) | e206 L1 | 2110 Uncollected Owner Rent | Dr 0.00 Cr 500.00 | owner=nimco.owner@hamarhomes.test unit=Bakara Plaza|G02 …
1494: 2025-03-17T09:00:00.000Z | PAYMENT RCP-2025-00106 (FinancialPayment#106) | e357 L2 | 2110 Uncollected Owner Rent | Dr 500.00 Cr 0.00 | owner=fadumo.owner@hamarhomes.test unit=Bakara Plaza|G02 …
1495: … | e357 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 440.00 | owner=fadumo.owner@hamarhomes.test …
1496: … | e357 L4 | 4100 Service Fee Income | Dr 0.00 Cr 60.00 | owner=fadumo.owner@hamarhomes.test …
```

The scenario steps that produced these rows:
- `00-setup/actions.json`: S01 at line 39 and S02 at line 78, each with request `{ ownerId, startDate: "2025-02-01" }` and status 201;
- `02-payment-allocation/transcript.json`: P09 at line 804 and P19 at line 1711.

### Root cause (`Backend/src` at `bb33179`)

1. **The Owner is read live, with no date.** `services/owner-ledger.service.ts:150-159`, in `postOwnerRentCollection`, does this:
   ```ts
   const ownership = await tx.ownership.findFirst({
     where: { unitId: params.unitId, companyId: params.companyId, isDeleted: false, isActive: true },
     orderBy: { startDate: "desc" }, ...
   ```
   Its inputs (`:137-145`) are `unitId`, `rentAmount` and the payment reference. There is no Invoice, no rent period and no Owner the Invoice was posted to, so the function can only answer "who owns the Unit now".
2. **The fee is read live, from the Unit.** At `owner-ledger.service.ts:180-186`, `tx.unitFeeSettings.findFirst({ where: { unitId, companyId, isDeleted: false } })` is passed to `computeFeeAmount`. `UnitFeeSettings` has one row per Unit (`unitId @unique`, `prisma/schema.prisma:852`) and no history, Owner or period. The fee is therefore whatever is configured today, and that is the old Owner's agreed terms until someone edits it.
3. **The Payment journal follows that live Owner, not the Invoice's.**
   - `services/books/rent-postings.service.ts:196-207` calls `postOwnerRentCollection` for every rent-carrying Payment. That is every Payment path, because they all go through `recordPaymentInBooks`, including deposit settlement (`services/financial/deposit-settlement.service.ts:230`).
   - `:209-212` reads only the *side* of the Invoice's posting (`invoicePostedRentSide`, `:63-81`, which also returns the posted `ownerId`) and discards its `ownerId`.
   - `services/books/rent-posting-plans.ts:126` then writes the 2110 debit with `ownerId: owner.ownerId`, the live Owner. The Invoice side keeps its original Owner on purpose (`rent-postings.service.ts:84-88`, `:106-109`: "the Invoice keeps the side … it was issued on, even if the Unit's ownership changes later"). So the two halves of one Invoice's rent are guaranteed to diverge after a change of Owner.
4. **Re-posting paths make the same choice.**
   - `services/financial/payment-split.service.ts:153-163` (`fixPaymentSplit`) reverses the Owner rows and calls `postOwnerRentCollection` again, so it uses today's Owner and today's fee.
   - `services/books/books-catch-up.service.ts:186` posts an Invoice to `findActiveUnitOwnerId` (`services/owner-charge.service.ts:15-26`, the same active-only lookup).
   - The damage deduction at move-out does the same (`rent-postings.service.ts:422`).
   - For pre-Books-Start Invoices, the Opening Balances side comes from current ownership (`rent-postings.service.ts:210-212`).
5. **A back-dated change of Owner never touches what was already posted.** `services/ownership-creation.service.ts:27-39` ends the active Ownership with `endDate = input.startDate` and creates the new one. It doesn't check whether the dates cover Invoices that are already posted or paid, and it doesn't re-attribute them. The controller (`controller/admin/unit/OwnershipController.ts:86-142`) accepts any `startDate`.

### Correct behaviour, in domain terms

- A Payment's rent belongs to the **Owner whose Ownership covered the rent period of the Invoice it pays**. It is collected under that Ownership's **Management Mandate** and at that Mandate's **Service Fee**: under ADR-025 that is the closed Mandate, with `fees_are_assumed` carried through if it was backfilled.
- The Invoice's posting and every Payment against it name the **same** Owner. The Owner Ledger credit, the 2110 release and the Owner Funds Payable line agree.
- The Owner and the fee basis (type, value, Mandate id) are **snapshotted onto the Owner Ledger rows** when posted. A split correction or catch-up reuses the snapshot and never re-resolves from live data.
- A change of Owner that is back-dated across periods already invoiced is a **correction**, never an in-place edit. The Owner side of each open Invoice it covers is reversed and re-posted to the right Owner, journalised both ways.

### Open policy questions

- **M6-Q1. Who owns rent for a period before a change of Owner that is collected after it?**
  *Recommended default:* the Owner whose Ownership covers the rent period, at that Mandate's fee. If a sale agreement assigns arrears to the buyer, that is recorded explicitly on the change of Owner (an "arrears assigned to new Owner" flag on the new Mandate), never inferred.
- **M6-Q2. What does a back-dated change of Owner do to Invoices already posted, and to rent already paid out?** (The harness case.)
  *Recommended default:* allow it only as a correction.
  - It reverses and re-posts the Owner side of open Invoices whose periods it covers.
  - It refuses to proceed if covered rent has already been **paid out** to the previous Owner, until the user confirms a recorded Owner-to-Owner transfer.
- **M6-Q3. Which Owner gets a rent period that the change of Owner splits mid-period?**
  *Recommended default:* the whole period goes to the Owner holding the Unit on the period's first day. That matches the existing Management Charge rule "held on the 1st" (`services/owner-invoice/owner-invoice.service.ts:225-260`). The alternative, pro-rating by days, is the other option.

A related item is outside this entry. The back-dated change also leaves February's Management Charge billed to the old Owners: OSC-2025-0007 (30.00 to Abdirahman) and OSC-2025-0012 (15.00 to Nimco), at `04-trial-balance/journal-lines.json` lines 1010 and 1048. Under "held on the 1st", those Owners no longer held the Units on 1 February. That needs the same M6-Q2 decision.

### Interaction with Phase 0

- The golden master pins today's behaviour, so the fix lands in **Phase 1** and is expected to change outputs. The pinning row is **#9** in `docs/known-bugs-phase0.md`.
- **For Phase 0 step 8 (Mandates take over the fees, ADR-025):** to stay byte-identical, the Payment path must keep resolving the **open** Mandate of the **active** Ownership at payment time. Two mistakes show up as diffs on exactly these rows (P09, P19):
  - picking the closed backfilled Mandate, which is a `findFirst` with no status filter (`docs/plans/PHASE-0-harness-ledger-review.md`, table row at line 58);
  - fixing M6 early.

  Either one makes these rows a gate guard as well as a pin.
- **Outputs that change when M6 is fixed** depend on M6-Q1 and M6-Q2:
  - **Under the recommended default (covers the period, plus re-attribution on a back-dated change):**
    - `04-trial-balance/journal-lines.json` gains reversal and re-post entries for INV-25-8370 and INV-25-0073, moving their 2110 credit lines from Abdirahman to Khadija and from Nimco to Fadumo.
    - The Owner Ledger and `payments.json` rows for P09 and P19 don't change.
    - The trial balance totals don't change.
    - If M6-Q2 also re-issues the February Management Charges, `02-payment-allocation/owner-invoices-2025-03.json` and the Owner Receivable lines change.
  - **Under "as issued":**
    - `03-owner-statement/owner-khadija-ledger.json` and `owner-fadumo-ledger.json` lose the rows for FinancialPayment#96 and #106, and their running balances change.
    - `owner-abdirahman-ledger.json` and `owner-nimco-ledger.json` gain those rows.
    - `payments.json` `payment-07` and `payment-17` change `ownerAccount.owner`.
    - In `journal-lines.json`, the Owner dimension changes on e347 L2-L4 and e357 L2-L4.
    - The trial balance and the health check totals don't change.
- The health check would not have caught either version, because it has no per-Owner 2110 check. Phase 1 should add one: Uncollected Owner Rent per Owner = unpaid rent on the Invoices posted to that Owner.

### Historical exposure (read-only queries; not run)

The queries are written for `mongosh`. Collection names are the Prisma model names, since the schema has no `@@map`. `JournalEntry.sourceId` is a string, and the other ids are ObjectIds.

```js
// M6-E1 (screening): Units that have had more than one Ownership.
db.Ownership.aggregate([
  { $match: { isDeleted: false } },
  { $group: { _id: { companyId: "$companyId", unitId: "$unitId" }, n: { $sum: 1 } } },
  { $match: { n: { $gt: 1 } } },
  { $group: { _id: "$_id.companyId", units: { $sum: 1 } } }
])

// M6-E2: rent credited to an Owner whose Ownership did NOT cover the paid Invoice's period start.
db.OwnerLedgerTransaction.aggregate([
  { $match: { type: "RENT_INCOME", referenceType: "FINANCIAL_PAYMENT", isDeleted: false } },
  { $lookup: { from: "FinancialPayment", localField: "referenceId", foreignField: "_id", as: "p" } },
  { $unwind: "$p" },
  { $match: { "p.isDeleted": false, "p.invoiceId": { $ne: null } } },
  { $lookup: { from: "Invoice", localField: "p.invoiceId", foreignField: "_id", as: "i" } },
  { $unwind: "$i" },
  { $lookup: {
      from: "Ownership",
      let: { u: "$i.unitId", o: "$ownerId", ps: "$i.periodStartDate" },
      pipeline: [{ $match: { $expr: { $and: [
        { $eq: ["$unitId", "$$u"] }, { $eq: ["$ownerId", "$$o"] }, { $eq: ["$isDeleted", false] },
        { $lte: ["$startDate", "$$ps"] },
        { $or: [{ $eq: [{ $ifNull: ["$endDate", null] }, null] }, { $gt: ["$endDate", "$$ps"] }] }
      ] } } }],
      as: "covering" } },
  { $match: { covering: { $size: 0 } } },
  { $group: { _id: "$companyId", rows: { $sum: 1 }, rentCredited: { $sum: "$amount" } } }
])

// M6-E3: Payments whose 2110 release names a different Owner from their Invoice's active 2110 credit
// (the harness symptom; finds back-dated changes as well as true pre-change arrears).
const uor = db.LedgerAccount.find({ systemKey: "UNCOLLECTED_OWNER_RENT" }, { _id: 1 }).toArray().map(a => a._id);
db.JournalEntry.aggregate([
  { $match: { sourceType: "PAYMENT", reversedById: null, reversalOfId: null } },
  { $lookup: { from: "JournalLine", localField: "_id", foreignField: "journalEntryId", as: "l" } },
  { $unwind: "$l" },
  { $match: { "l.ledgerAccountId": { $in: uor }, "l.debit": { $gt: 0 } } },
  { $lookup: { from: "FinancialPayment", let: { pid: { $toObjectId: "$sourceId" } },
      pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$pid"] } } }], as: "p" } },
  { $unwind: "$p" },
  { $lookup: { from: "JournalEntry", let: { iid: { $toString: "$p.invoiceId" } },
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ["$sourceType", "INVOICE"] }, { $eq: ["$sourceId", "$$iid"] }] }, reversedById: null, reversalOfId: null } },
        { $lookup: { from: "JournalLine", localField: "_id", foreignField: "journalEntryId", as: "il" } },
        { $unwind: "$il" },
        { $match: { "il.ledgerAccountId": { $in: uor }, "il.credit": { $gt: 0 } } },
        { $project: { ownerId: "$il.ownerId" } }
      ], as: "inv" } },
  { $unwind: "$inv" },
  { $match: { $expr: { $ne: ["$l.ownerId", "$inv.ownerId"] } } },
  { $group: { _id: "$companyId", payments: { $sum: 1 }, rentMisdirected: { $sum: "$l.debit" } } }
])
```

Caveats:
- `Ownership.startDate` and `Invoice.periodStartDate` mix Mogadishu midnight and UTC midnight (known-bugs row 7), so M6-E2 can report false positives on the boundary day. Review any row whose Ownership edge is within 24 hours of the period start.
- Back-rent Invoices span several periods (`rentSchedule`), and M6-E2 uses their first period only.
- Payments with no `invoiceId` are skipped.
- No query can tell whether a fee was mispriced, because `UnitFeeSettings` keeps no history (ADR-025, `fees_are_assumed`).

### Suggested Phase 1 tests

- **M6-T1, pre-change arrears.**
  - **Given** Unit U with Ownership A from 2024-12-01 to 2025-01-31 (Mandate fee PERCENTAGE 10) and Ownership B from 2025-02-01 (Mandate fee PERCENTAGE 8), and January's Invoice (rent 450, posted to A) still unpaid,
  - **when** the tenant pays 450 on 2025-03-15,
  - **then**:
    - A's Owner Ledger gains RENT_INCOME 450.00 and SERVICE_FEE 45.00, with the snapshot "A's Mandate, PERCENTAGE 10";
    - B's Owner Ledger is unchanged;
    - the Payment's 2110 debit, 2100 credit (405.00) and 4100 credit carry `ownerId = A`;
    - A's 2110 balance for that Invoice is 0.00.
- **M6-T2, back-dated change** (the harness case, P09/P19).
  - **Given** February's Invoice posted to A, and then a change of Owner to B recorded on 2025-03-18 with effect from 2025-02-01,
  - **when** February is paid,
  - **then** the Invoice's 2110 credit, the Payment's 2110 debit and the Owner Ledger credit all name the same Owner (B under the recommended default, reached through a reversal and re-post of the Invoice's Owner side), and the per-Owner 2110 reconciliation passes for A and B.
- **M6-T3, corrections reuse the snapshot.**
  - **Given** M6-T1's Payment,
  - **when** the change of Owner is recorded first and `fixPaymentSplit` then re-splits the Payment,
  - **then** the re-posted rows are A's, at A's snapshotted fee.
  - Books catch-up, run on the same data, posts January's Invoice to A.

---

## M10: A FIXED Service Fee is charged again on every part-payment of the same Invoice

| | |
|---|---|
| **ID** | M10 (the FIXED-fee part; the parent entry also holds the rounding tolerances, WaafiPay truncation and clamped negatives) |
| **Severity** | **Medium.** The Company over-charges an Owner one whole fee for each extra part-payment. The amount is deterministic and bounded per Payment, and it can be seen on the statement, but it is silent: no check flags it. |
| **Area** | `pm` rent collection (Owner Ledger), `books` rent postings |

### What happens

The Service Fee is computed for each Payment, from that Payment's rent share alone. For a PERCENTAGE fee that gives the right total, apart from per-Payment rounding. For a FIXED fee, `computeFeeAmount` ignores the rent amount and returns the full fixed value each time. An Invoice paid in *n* parts is therefore charged *n* × the fee. A part-payment smaller than the fee is still charged the whole fee, and the Owner is left owing the difference.

### Money impact in the harness example

Bakara Plaza 103 belongs to Mohamed, with `UnitFeeSettings#21` = FIXED 25 (`03-owner-statement/owner-mohamed-ledger.json`, Ownership#21). The March Invoice INV-25-4595 has rent 420.00 and total 531.60.
- **P20** (scenario.ts `:378-379`) pays 200.00.
- **P21** (`:380-381`) pays the balance of 331.60, of which rent is 220.00.

| | P20 RCP-2025-00107 | P21 RCP-2025-00108 | Total today | Fee charged once |
|---|---|---|---|---|
| Rent credited | 200.00 | 220.00 | 200.00 + 220.00 = **420.00** | 420.00 |
| Service Fee | 25.00 | 25.00 | 25.00 + 25.00 = **50.00** | **25.00** |
| Net to Owner Funds Payable | 175.00 | 195.00 | 175.00 + 195.00 = **370.00** | 420.00 − 25.00 = **395.00** |

- **Mohamed is under-credited by 50.00 − 25.00 = 25.00**, and the Company's Service Fee Income (4100) is overstated by 25.00.
- For comparison, January's Invoice on the same Unit, paid in one Payment (RCP-2025-00047), shows the intended result: Owner Funds Payable Cr 395.00 and Service Fee Income Cr 25.00 (`journal-lines.json` lines 588-589).

Two more scripted part-payments are each charged the whole fee on a still-open Invoice:
- **P07**, Bakara Plaza 101: rent 33.34 with a fee of 25.00, so the Owner nets 8.34.
- **P08**, Bakara Plaza 102: rent 120.00 with a fee of 25.00.

Both Invoices (INV-25-6521 and INV-25-8348, rent 420 each) are PARTIALLY_PAID, so paying their remainders would charge a second 25.00 each. The seeded February part-payment RCP-2025-00077 (rent 287.00, fee 25.00) is in the same position.

### Evidence

`03-owner-statement/owner-mohamed-ledger.json`, rows 109-211, newest first:
```json
"id": "OwnerLedgerTransaction#215", "type": "SERVICE_FEE", "amount": 25, "note": "Service fee $25.00", "referenceId": "FinancialPayment#108", "runningBalance": 4087.84
"id": "OwnerLedgerTransaction#214", "type": "RENT_INCOME", "amount": 220, "note": "Rent payment RCP-2025-00108", "referenceId": "FinancialPayment#108", "runningBalance": 4112.84
"id": "OwnerLedgerTransaction#213", "type": "SERVICE_FEE", "amount": 25, "note": "Service fee $25.00", "referenceId": "FinancialPayment#107", "runningBalance": 3892.84
"id": "OwnerLedgerTransaction#212", "type": "RENT_INCOME", "amount": 200, "note": "Rent payment RCP-2025-00107", "referenceId": "FinancialPayment#107", "runningBalance": 3917.84
```
All four rows are on `unit: Bakara Plaza 103`. The ledger's closing `balance` is `4087.84`.

`02-payment-allocation/payments.json`:
- `payment-18` (P20, from line 3107): `"ownerAccount": { "creditedAmount": 200, "feesTotal": 25, "netAmount": 175 }`, `"invoiceId": "Invoice#99"`, `"status": "PARTIAL"`;
- `payment-19` (P21, from line 3287): `"creditedAmount": 220, "feesTotal": 25, "netAmount": 195`, `"invoiceId": "Invoice#99"`.

`02-payment-allocation/invoices-after.json`, key `Bakara Plaza|103|2025-03`: `INV-25-4595, rentAmount 420, paidAmount 531.6, balance 0, status PAID`, with both payments listed.

`04-trial-balance/journal-lines.json`:
```
1502: 2025-03-17T10:00:00.000Z | PAYMENT RCP-2025-00107 (FinancialPayment#107) | e358 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 175.00 | owner=mohamed.owner@hamarhomes.test unit=Bakara Plaza|103 …
1503: … | e358 L4 | 4100 Service Fee Income | Dr 0.00 Cr 25.00 | owner=mohamed.owner@hamarhomes.test …
1507: 2025-03-17T11:00:00.000Z | PAYMENT RCP-2025-00108 (FinancialPayment#108) | e359 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 195.00 | owner=mohamed.owner@hamarhomes.test unit=Bakara Plaza|103 …
1508: … | e359 L4 | 4100 Service Fee Income | Dr 0.00 Cr 25.00 | owner=mohamed.owner@hamarhomes.test …
```

The scenario steps are P20 and P21 (`02-payment-allocation/transcript.json`, lines 1819 and 1927; both status 201).

### Root cause (`Backend/src` at `bb33179`)

1. **A FIXED fee ignores the rent it is charged against.** `services/owner-ledger.service.ts:16-26`:
   ```ts
   if (feeType === "PERCENTAGE") { return Math.round(((rentAmount * feeValue) / 100) * 100) / 100; }
   return Math.round(feeValue * 100) / 100;
   ```
2. **The fee is computed and posted once per Payment.**
   - `postOwnerRentCollection` (`owner-ledger.service.ts:183-212`) is called once for each Payment, with that Payment's rent share (`services/books/rent-postings.service.ts:196-207`).
   - Its idempotency key is the Payment (`:166-176`, `referenceId: params.referenceId`), so a second Payment on the same Invoice is a new posting.
   - Nothing looks up the fee already taken for that Invoice or rent period.
3. **FIXED additional fees are affected too.** The same per-Payment call computes each FIXED additional fee in full on every Payment (`owner-ledger.service.ts:213-227`). The harness doesn't show this: Waberi Heights 301's additional fees (S04) are paid in a single Payment (P14).
4. **The behaviour was accepted rather than designed.** `services/books/rent-posting-plans.ts:127-132` handles a fee larger than the part-payment by debiting Owner Funds Payable ("A fixed fee larger than a part payment leaves the Owner owing the difference").
5. **Corrections repeat it.** `fixPaymentSplit` (`services/financial/payment-split.service.ts:153-163`) re-posts each Payment's fee independently, so it doesn't consolidate the fee either.

### Correct behaviour, in domain terms

- A FIXED Service Fee is charged **once for each rent period collected under the Mandate**, however many Payments the tenant uses. Usually that is once per Invoice. A back-rent Invoice covering *k* periods carries *k* fees.
- The fee taken across all Payments of a period sums to the fixed amount **exactly, to the cent**, once the period's rent is fully collected (in integer minor units, ADR-010).
- Each fee row stores its basis: fee type, value, period, the amount already taken and the Mandate it came from. A later split correction or refund recomputes from that stored basis, never from live settings.
- History is never edited. Fees already over-charged are corrected by new Owner Ledger rows (a credit to the Owner that references the original fee row) and a matching journal entry.

### Open policy question

- **M10-Q1. Is a FIXED fee charged per Invoice, per rent period or per Payment? And when is it taken on a part-paid period?**
  - *Recommended default:* **per rent period**, **accrued in proportion to the rent collected**, and computed **cumulatively**. The fee taken on a Payment = round(fee × rent collected to date ÷ rent billed for the period) − fee already taken. That makes the total exact when the period is fully paid, and the Owner is never charged a fee on rent not yet collected (P07's 25.00 fee on 33.34 of rent would become 25 × 33.34 ÷ 420 = 1.98). It also matches how PERCENTAGE fees already behave, and the cumulative calculation removes the per-Payment rounding drift of PERCENTAGE fees (parent M10, observation 5).
  - *Alternative:* the whole fee on the first Payment of the period and nothing after. That is simpler, but it can leave the Owner owing the Company on a small first Payment (P07 nets 8.34; anything under 25.00 goes negative).
- **M10-Q2. Are historical over-charges refunded to Owners?**
  - *Recommended default:* yes. Count them with M10-E1, and credit them in Phase 1 as dated correction documents, one per affected Invoice, never by recomputing old rows.

### Interaction with Phase 0

- The golden master pins the double charge, so the fix lands in **Phase 1**. The pinning row is **#10** in `docs/known-bugs-phase0.md`.
- The harness seeds with baseline code and every candidate restores that seed (harness commit `bbce6c1`). Seeded rows such as RCP-2025-00077 therefore don't move, and only scripted Payments change.
- **Outputs that change when M10 is fixed:**
  - **Under "whole fee on the first Payment":**
    - `03-owner-statement/owner-mohamed-ledger.json`: OwnerLedgerTransaction#215 (SERVICE_FEE 25 on FinancialPayment#108) disappears, and the closing balance moves 4087.84 → 4112.84.
    - `02-payment-allocation/payments.json`: `payment-19` changes to `feesTotal 0`, `netAmount 220`.
    - `04-trial-balance/journal-lines.json`: e359 L3 changes to Cr 220.00, and L4 (4100 Cr 25.00) goes.
    - `04-trial-balance/trial-balance-2025-03-31.json`: 2100 Owner Funds Payable 33536.32 → 33561.32, and 4100 Service Fee Income 3892.98 → 3867.98.
    - `04-trial-balance/books-health-check.json`: the OWNER_FUNDS_PAYABLE row goes 33536.32 → 33561.32.
  - **Under the recommended pro-rata default:** the same files change, and so do the fee rows for P07 (Bakara Plaza 101) and P08 (Bakara Plaza 102):
    - P20: fee 25 × 200 ÷ 420 = 11.90, net 188.10;
    - P21: fee 25.00 − 11.90 = 13.10, net 206.90;
    - P07: fee 1.98;
    - P08: fee 25 × 120 ÷ 420 = 7.14.
  - `trial-balance-2025-02-28.json` doesn't change under either policy, because every scripted Payment is in March.

### Historical exposure (read-only query; not run)

```js
// M10-E1: Invoices on which the same fee was taken on more than one Payment, where the fee is FIXED today.
db.OwnerLedgerTransaction.aggregate([
  { $match: { type: { $in: ["SERVICE_FEE", "OTHER_FEE"] }, referenceType: "FINANCIAL_PAYMENT", isDeleted: false } },
  { $lookup: { from: "FinancialPayment", localField: "referenceId", foreignField: "_id", as: "p" } },
  { $unwind: "$p" },
  { $match: { "p.isDeleted": false, "p.invoiceId": { $ne: null } } },
  { $group: {
      _id: { companyId: "$companyId", invoiceId: "$p.invoiceId", type: "$type", feeName: "$feeName" },
      unitId: { $first: "$unitId" }, payments: { $addToSet: "$p._id" },
      total: { $sum: "$amount" }, maxFee: { $max: "$amount" }, minFee: { $min: "$amount" } } },
  { $match: { "payments.1": { $exists: true } } },
  { $lookup: { from: "UnitFeeSettings", localField: "unitId", foreignField: "unitId", as: "fs" } },
  { $unwind: { path: "$fs", preserveNullAndEmptyArrays: true } },
  { $match: { $or: [
      { "_id.type": "SERVICE_FEE", "fs.serviceFeeType": "FIXED" },
      { "_id.type": "OTHER_FEE", $expr: { $gt: [{ $size: { $filter: {
          input: { $ifNull: ["$fs.additionalFees", []] }, as: "f",
          cond: { $and: [{ $eq: ["$$f.name", "$_id.feeName"] }, { $eq: ["$$f.type", "FIXED"] }] } } } }, 0] } }
  ] } },
  { $group: { _id: "$_id.companyId", invoices: { $sum: 1 },
      overCharged: { $sum: { $subtract: ["$total", "$maxFee"] } } } }
])
```

Caveats:
- `UnitFeeSettings` keeps no history. A Unit that has switched between FIXED and PERCENTAGE is classified by today's type. As a history-free cross-check, re-run the query without the `UnitFeeSettings` stages and with `{ $expr: { $eq: ["$minFee", "$maxFee"] } }`: equal fees on unequal rent shares indicate FIXED. The flip side is that a PERCENTAGE fee on equal halves also matches.
- `overCharged` assumes "fee per Invoice". A back-rent Invoice covering *k* periods may legitimately carry up to *k* fees under M10-Q1.

### Suggested Phase 1 tests

- **M10-T1, the harness case.**
  - **Given** a Unit whose Mandate fee is FIXED 25.00 and an Invoice with rent 420.00,
  - **when** the tenant pays 200.00 and then the balance, with rent share 220.00,
  - **then**:
    - the SERVICE_FEE rows on that Invoice sum to exactly 2500 minor units;
    - the Owner's net credit sums to 39500 minor units;
    - Service Fee Income for the Invoice is 25.00;
    - each fee row stores its basis (FIXED 25.00, period 2025-03, taken to date).
- **M10-T2, exactness.** **Given** FIXED 25.00 and rent 420.00, **when** paid in three parts of 133.33, 133.33 and 153.34, **then** the fees sum to exactly 25.00, and no part-payment is charged more than its pro-rata share.
- **M10-T3, corrections.**
  - **Given** M10-T1, **when** the second Payment is refunded, **then** the reversal returns only the fee that Payment took, and the Invoice's fee to date equals the pro-rata share of the 200.00 still collected.
  - **When** `fixPaymentSplit` re-splits the first Payment, **then** the total fee on the Invoice is unchanged.
- **M10-T4, additional fees and back rent.**
  - A FIXED additional fee ("Generator levy" 7.335) paid in two parts is charged 7.34 in total. That is what a single Payment is charged today (`owner-khadija-ledger.json`, OwnerLedgerTransaction#203). The value is converted to minor units once, at the Mandate, not on each Payment.
  - A back-rent Invoice covering two periods is charged 2 × 25.00.
