# The FIXED management fee: the three answers, with the figure each produces

**For the owner's ruling.** One building, one month, three figures. No code was changed to write
this.

**Which fee this is about.** The **Service Fee** on a Unit when its type is `FIXED` — a flat dollar
amount the Company takes out of rent it collects for an Owner (`UnitFeeSettings.serviceFeeType` /
`serviceFeeValue`, `prisma/schema.prisma:997-1004`). The code's own log line calls it "management
fee" (`src/services/owner-ledger.service.ts:261`), which is why it is named that way in the queue.
It is **not** the Management Charge / Owner Service Charge, which is a separate flat monthly bill to
the Owner per Unit held (`src/services/owner-invoice/owner-invoice.service.ts:491`, ADR-002).
Nothing below touches that charge.

---

## 1. The three figures

**Bakara Plaza, Mogadishu — first floor (flats 101, 102, 103, 104), owned by Mohamed Hassan Abdi,
FIXED $25 per flat. March 2025.** Facts and sources in section 5.

| | Fee charged on those four flats, March 2025 | Minor units |
|---|---|---|
| **A — today's code** | **$100.00** | 10,000 |
| **B — ADR-046 M10-Q1** | **$34.12** | 3,412 |
| **C — the third answer**, as it is actually coded | **$100.00** — it does not run on a month with no refund | 10,000 |
| *C, if its principle is extended to part-payments* | *$34.12* | *3,412* |

Rent collected that month on those flats: **$573.34** of **$1,260.00** billed. The contract, read
plainly, says $25 × 3 let flats = **$75.00** if the month were fully collected.

**The two things that cannot come out of a description, first:**

1. **A and C are the same code base and it already holds two incompatible answers to "what is a
   FIXED fee".** On a part-payment a FIXED fee is **indivisible** — the whole $25 goes on a $33.34
   rent share (`src/services/owner-ledger.service.ts:32`, `:264-266`). On a partial refund the same
   fee is **divisible** — it is scaled by the share of the payment retained
   (`src/services/financial/rent-postings.service.ts:658`). Both are live today, in neighbouring
   services. That is a measurement, not a preference.
2. **B and C are not two answers to one question. They have different denominators.** B divides by
   **the rent period's billed rent**. C divides by **the Payment**. They coincide only when one
   Payment covers a whole period — which is why they both read $34.12 in the table above, and part
   company the moment they don't.

## 2. Where they diverge most

**The widest gap is a part-payment smaller than the fixed fee, and there A charges a fee larger
than the rent it was taken from.** Measured on the same building: unit 101's March collection of
**$33.34** carries a fee of **$25.00** under A — **74.99% of the rent collected** — against **$1.98**
under B. Had the tenant paid **$20.00** instead, A charges **$25.00** against B's **$1.19**, the
Owner's net is **−$5.00**, and the system debits Owner Funds Payable for it by design:

> `// A fixed fee larger than a part payment leaves the Owner owing the difference.`
> — `src/services/books/rent-posting-plans.ts:147`, repeated for the kept part at `:230`

**A fee that exceeds the rent it is charged on, and a fee that turns an Owner's credit into a debit,
are wrong on their face.** That is the only thing on this page stated as a finding rather than a
figure. Which of B or C is right is the owner's.

**And the one set of facts on which all three produce a figure** — a partial refund, because that is
the only place C's code runs. Same unit, same month: P20 pays $200.00 of Bakara Plaza 103's March
invoice; $180.00 is then refunded, $20.00 kept.

| | Fee on the kept $20.00 | Minor units |
|---|---|---|
| **A**, its rule applied here (recompute from the Unit's terms) | **$25.00** — and the Owner is debited $5.00 | 2,500 |
| **B** (fee re-accrued against the period: $20.00 collected of $420.00 billed) | **$1.19** | 119 |
| **C**, what the code does today ($25.00 posted × 20/200) | **$2.50** | 250 |

A's figure here is a counterfactual and is labelled as one: the code at
`src/services/financial/rent-postings.service.ts:635-639` **explicitly refuses** to recompute, in
writing, and chose C instead. **B and C differ here by a factor of 2.1 on the same money, purely
because of the denominator.**

## 3. The three answers, in their own terms

### A — today's code

- **The computation.** `computeFeeAmount`, `src/services/owner-ledger.service.ts:23-33`:

  ```ts
  if (feeType === "PERCENTAGE") {
    return Math.round(((rentAmount * feeValue) / 100) * 100) / 100;
  }
  return Math.round(feeValue * 100) / 100;
  ```

  For `FIXED`, **the rent amount is not read at all.** The fixed value is returned whole.
- **Where it is posted.** `postOwnerRentCollection`, `src/services/owner-ledger.service.ts:142-315`.
  One `SERVICE_FEE` Owner Ledger row per call (`:292-298`); the journal credit is `4100 Service Fee
  Income` (`src/services/books/rent-posting-plans.ts:153`).
- **Per what?** **Per Unit, per Payment.** The terms are read per Unit off its open Mandate
  (`feeSettingsForUnit`, `src/areas/pm/mandate/mandate.service.ts:188-198`); the idempotency key is
  the Payment (`owner-ledger.service.ts:187-202`). Nothing is per building, per Owner or per rent
  period. An Owner with Units in two buildings is charged per Unit; an Invoice paid in *n* parts is
  charged *n* fees. Called from `recordPaymentInBooks`
  (`src/services/financial/rent-postings.service.ts:337-351`) and from a split correction
  (`src/services/financial/payment-split.service.ts:189-202`).
- **Rounding.** `Math.round(feeValue * 100) / 100` at `:32`, then the posted amount is rounded again
  at `:82`. Money is `Float` in PM (`OwnerLedgerTransaction.amount`, `prisma/schema.prisma:1088`),
  per ADR-010: PM is converted to minor units in Phase 1, not now.
- **Partial month.** **There is no day-proration of a FIXED fee anywhere.** Ruling K scales the fee's
  *base* by the share of rent whose periods begin on or after the Unit's PM role began (`feeShare`,
  `:257`; `feeBase`, `:258`) — but `computeFeeAmount` ignores its base when the type is FIXED, so
  **Ruling K is all-or-nothing for a FIXED fee**: the gate is only `feeBase > 0` (`:264`). One cent
  of managed rent on an invoice still carries the whole $25; zero managed rent carries nothing.
  FIXED *additional* fees escape Ruling K entirely — they are computed on `rentAmount`, not
  `feeBase` (`:300`).
- **No tenants / a vacant Unit.** No rent Payment, so nothing is called (guarded by
  `allocation.RENT > 0`, `rent-postings.service.ts:337-338`) and **no fee is charged**. Confirmed on
  this building: unit 104 is vacant and appears nowhere in Mohamed's ledger across three months.
- **Status.** This is not code in breach of ADR-046. It is **pinned on purpose**: known-bugs row 10,
  `docs/known-bugs-phase0.md:17`, reproduced in Phase 0 under ADR-016 and scheduled for Phase 1.

### B — ADR-046

`docs/decisions/ADR-046-owner-money-policy-and-period-apportionment.md`, M10-Q1, in its own words:

> **M10-Q1.** A FIXED Service Fee is charged per rent period. It is accrued in proportion to the
> rent collected and computed cumulatively, so it lands exact to the cent once the period is fully
> paid.

And M10-Q2: historical over-charges are refunded in Phase 1 as dated correction documents; old rows
are never recomputed.

The formula, from the defect write-up ADR-046 answers (`docs/findings/M6-M10-owner-money-defects.md`,
M10-Q1): *fee taken on a Payment = round(fee × rent collected to date ÷ rent billed for the period)
− fee already taken.*

**Where it and the code part company:** nowhere in Phase 0, by design — the ADR's own status line
says "Fixed in Phase 1; Phase 0 reproduces both bugs". The disagreement is about **Phase 1**, and
the figures above are what each would charge if it ran today.

### C — the third answer: where it was established, and what it is

The phrase "a third answer" appears in exactly one place in the repository:

> **From the kept-part review, still unanswered:** a FIXED management fee scales to a third answer
> that is neither today's code nor ADR-046
> — `docs/owner/TO-OWNER.md:493-494`

No decision record, question round or review file states it. It is **not a proposal written down by
anybody**; it is a **rule that already landed in code** on 18 November, in the implementation of the
owner's 10:00 ruling that the kept part of a partly refunded Payment is the Owner's money less the
fee (`docs/questions/b23/RULINGS-2026-11-18-1000.md` §1). Its implementation, and its reasoning, are
at `src/services/financial/rent-postings.service.ts:630-660`:

> *SCALED, NOT RECOMPUTED. `postOwnerRentCollection` would work the fee out again from the Unit's
> terms, and under Ruling K the original collection may have taken NO fee … Recomputing could charge
> a fee the role test had already refused; scaling the collection's own figures keeps whatever Ruling
> K decided.*

The arithmetic is two lines (`:645`, `:658`):

```ts
const keptShare = payment.amount > 0 ? keptAmount / payment.amount : 0;
fees: Math.round(collectedBefore.fees * keptShare * 100) / 100,
```

**So C, stated as a rule about a FIXED fee:** *a FIXED fee is divisible, and scales with the
proportion of the money it was charged on that remains — derived event by event from the fee already
posted, with no reference to a rent period and no cumulative true-up.* The books side reads the same
figures rather than recomputing (`src/services/books/rent-posting-plans.ts:215-242`), and so does
the catch-up (`src/services/financial/pm-books-adapter.ts:419-427`), so C has one implementation.

**Why C is a third answer and not B.** B's denominator is the rent period; C's is the Payment. And C
is **per-event, not cumulative**, so it does not sum to the contracted fee: a $420 period with a $25
fee paid in three equal parts of $140 gives 833 + 833 + 833 = **2,499 minor units**, a cent short of
the $25 agreed; paid in 42 daily parts of $10 it gives 42 × 60 = **2,520**, twenty cents over. B
gives exactly 2,500 in both. Against the standing rule that these sums must be exact to the cent,
that is a measurement in B's favour and it is recorded as one.

## 4. The arithmetic, step by step

Minor units (cents). Fee = **2,500** per flat per rent period. Period rent billed = **42,000** per
flat.

**A — today's code.** The fixed value, once per Payment, whatever the rent share:

| Unit | Rent collected in March | Fee |
|---|---|---|
| 101 | 3,334 | 2,500 |
| 102 | 12,000 | 2,500 |
| 103 | 20,000, then 22,000 | 2,500 + 2,500 = 5,000 |
| 104 | vacant, none | 0 |
| | | **10,000 = $100.00** |

**B — ADR-046,** cumulative against the period: `fee × collected-to-date ÷ billed − already taken`.

- 101: round(2,500 × 3,334 ÷ 42,000) = round(198.45) = **198** → $1.98
- 102: round(2,500 × 12,000 ÷ 42,000) = round(714.29) = **714** → $7.14
- 103, first payment: round(2,500 × 20,000 ÷ 42,000) = round(1,190.48) = **1,190** → $11.90
- 103, second payment: round(2,500 × 42,000 ÷ 42,000) − 1,190 = 2,500 − 1,190 = **1,310** → $13.10
- 103 total: **2,500** → $25.00, exact, because the period was fully collected
- 104: **0**
- **Total 198 + 714 + 2,500 = 3,412 → $34.12**

**C.** On these facts its code never runs: nothing was refunded, every `keptShare` is 1, and the fee
that stands is the fee A posted — **10,000 → $100.00**. Read as a principle and applied with the
period as denominator it gives 198 + 714 + (1,190 + 1,310) = **3,412 → $34.12**, the same as B here
by coincidence of these particular shares; with the Payment as denominator, as coded, it gives A's
figure.

**The gap: 10,000 − 3,412 = 6,588 → $65.88** on four flats in one month, all of it created by
part-payments.

## 5. The building's facts, and where each comes from

`Bakara Plaza` is a real seed building — `src/prisma/demo-company.ts:407`: code `BP`, `MIXED_USE`,
Hawl Wadaag, Bakaara Market, Mogadishu; 3 floors; `totalUnits: 12`; built 2021. Company currency
**USD** (`:245`), so minor units are cents.

| | |
|---|---|
| **Units** | 12 (`src/prisma/demo-company.ts:130-132`): G01–G04 shops, 101–104 flats 2+1, 201–204 flats 3+1 |
| **Rents** | G01/G02 $500, G03/G04 $550, 101–104 **$420**, 201–204 $460 |
| **Occupied, March 2025** | **10 of 12.** Vacant: **104** and **204** — no tenant row exists for either (`:166-191`) and neither appears in any scenario step |
| **Owners** | G01/G02 Nimco Abdi Warsame (PERCENTAGE 12); G03/G04 the Company's own; **101–104 Mohamed Hassan Abdi, FIXED $25** (`:142`); 201–204 Abdikarim Yusuf Hersi (PERCENTAGE 9) |
| **Tenants on Mohamed's flats** | 101 Liban Ahmed Egal, 102 Hamdi Farah Yusuf, 103 Said Mohamed Abdille, 104 none |
| **Month** | March 2025. The harness's frozen clock is `2025-03-18T09:00:00.000Z` |

**The March collections are recorded figures, not a construction** —
`C:/dev/sukaan-wt/harness/golden-master-out/orch-r2-1/03-owner-statement/owner-mohamed-ledger.json`,
rows `OwnerLedgerTransaction#187` to `#215`:

| Unit | Receipt | Rent credited | Fee charged | Invoice |
|---|---|---|---|---|
| 101 | RCP-2025-00094 | 33.34 | 25.00 | rent 420.00, still PARTIALLY_PAID |
| 102 | MANUAL-0001 | 120.00 | 25.00 | rent 420.00, still PARTIALLY_PAID |
| 103 | RCP-2025-00107 | 200.00 | 25.00 | rent 420.00 |
| 103 | RCP-2025-00108 | 220.00 | 25.00 | same invoice, now PAID |
| 104 | — | — | — | no lease, no invoice |

Corroborated by `docs/known-bugs-phase0.md:17` (row 10) and
`docs/findings/M6-M10-owner-money-defects.md` (M10), which cite the same rows, `payment-18`,
`payment-19`, journal entries `e358`/`e359` and trial-balance accounts 2100 and 4100. The March
invoice on 103 is `INV-25-4595` in harness revision 2 and `INV-25-6818` from revision 3; same
invoice, the number moved when the manual invoice took a draw.

**These recorded figures still hold under the code in the worktree that was read.** Ruling K landed
after the baseline the harness ran on, and it could in principle reduce a fee — but the demo seed
creates **no** `PmBuildingAttachment` and **no** `RentalUnit` rows (zero occurrences in
`src/prisma/demo-company.ts`), so `unitRoleBeganOn` returns `null` at
`src/areas/pm/pm-unit-scope.ts:142`, `feeShare` is 1 (`owner-ledger.service.ts:254-257`), and Ruling
K is inert on this building.

## 6. What could not be established

- **ADR-046 is silent on a partial rent period.** M10-Q1 says "per rent period" and says nothing
  about what a FIXED fee is when the period itself is short — a mid-month lease start, or a Mandate
  set to `pro_rata`. `periodApportionment` (M6-Q3) decides **who** owes a split period, not **how
  much** the fee is. A `pro_rata` Mandate therefore has no stated fee rule today.
- **ADR-046 is silent on the kept part of a partly refunded Payment.** It predates that ruling by
  twelve days. That is the whole reason C exists.
- **ADR-046 is silent on a period that is never fully collected.** Under B the fee then never reaches
  $25 at all. Whether that permanent shortfall is intended, or whether the balance is owed when the
  arrears are written off, is not stated anywhere that could be found.
- **A's figure in the refund table is a counterfactual.** No partial refund on a FIXED-fee Unit
  exists in the harness — known-bugs row 11's recorded refund (R01) is on Waberi Heights 104, a
  PERCENTAGE 10 Unit. So **C's code has never been exercised on a FIXED fee.** Its $2.50 is read off
  its arithmetic, not off a recorded run.
- **C has never been written down as a position by anyone.** One sentence
  (`docs/owner/TO-OWNER.md:493-494`) and the code it describes are the whole of it. No review file,
  ADR or question round states it, and none has been invented here. If "the third answer" meant some
  other party's proposal, it is not in this repository and this page is about the wrong thing.
- **Rounding under B and C is only unambiguous in minor units.** The live code computes in `Float`
  (`prisma/schema.prisma:1088`, ADR-010: PM converts in Phase 1), and half-cent cases can land either
  way until it does. Every figure above is given in minor units for that reason; the dollar forms are
  restatements.
- **`Math.round` is half-up on ties**, which is the only tie-break either B or C currently implies.
  Neither answer names a rounding rule, and a fee that moves between two saves is not defensible —
  but no tie arises in any figure on this page.

---

**Provenance.** Written by a Claude agent (model **Claude Opus 5**) on 19 November 2026, against the
owner's 18 November instruction *"one page, not a change"*. Read **read-only** from the API worktree
`C:\dev\sukaan-wt\b15-int`, branch `spike/b19-int`, commit **`33e23d2`** ("H: an override says who
granted it, or says nothing"); that worktree had live uncommitted edits under `src/areas/assoc/`,
`src/areas/core/` and `src/areas/pm/` belonging to other agents, none of which touch the fee files
cited above. Figures corroborated from the baseline harness run
`C:/dev/sukaan-wt/harness/golden-master-out/orch-r2-1/` (`Backend/src` at `bb33179`). Docs read from
`C:\dev\sukaan property` at commit `c072983`. **No code was changed, in either repository. This file
is the only file written.**
