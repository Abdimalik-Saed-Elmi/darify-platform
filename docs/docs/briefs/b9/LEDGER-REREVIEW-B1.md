# Ledger re-review: Brief 9 B1, handover money

**Reviewed:** `sukaan-api` `spike/b9-b1-handover-money` @ `e006b52`, one commit on `9fad621`.
**Against:** my first review, `docs/briefs/b8/LEDGER-REVIEW-I.md` (D1–D8), and B1's report `docs/briefs/b9/B1-report.md`.
**Reviewer:** ledger agent. I was read-only throughout: no commit, no tracked edit.

**Environment.**
- Worktree `C:\dev\sukaan-wt\b9-ledger-b1`, detached at `e006b52`, with `npm ci` and `prisma generate`.
- My own mongod: rs0 on 127.0.0.1:27163, dbpath `C:\dev\sukaan-wt\.mongo-b9-ledger-b1`. It is stopped at the end.
- Scripts and outputs are in `C:\dev\sukaan-wt\.ledger-b1-scripts\`, not the shared scratchpad:
  - `gm.sh` refuses any port but 27163, any HEAD but `e006b52`, and a dirty `src`/`prisma`;
  - `zz-rereview-b1.mongo.test.ts` is my probe file. It ran from the worktree untracked and was deleted afterwards. `git status` is clean.

## Do B1's tests really run?

They do: **on my mongod, all 39 run and pass, with none skipped.**

| File | Result |
|---|---|
| `unit-handover.mongo.test.ts` (B1's 23: I's 8, the six Brief 8 D-fixes, and B1's 9) | 23/23 |
| `ownership-shares.test.ts` | 6/6 |
| My 10 re-probes | 10/10 |

B1's finding is confirmed in substance: the Deal model now requires `listingId`, `offerPriceMinor`, `currency` and `stateChangedAt`, and the fixture `dealData` (`unit-handover.mongo.test.ts:131-133`) supplies them. I did not re-run the 14/14 red base.

## Verdicts

| # | Item | Verdict |
|---|---|---|
| 1 | D7 and D8 closed, and D1–D8 re-probed | **ACCEPT** |
| 2 | Are the new refusals complete? | **ACCEPT WITH CONDITIONS** (N1–N4 below, plus supply usage, which B1 named) |
| 3 | Shares by parts and `residualShareHolder` (R6-C-1) | **ACCEPT** |
| 4 | PM unchanged where no handover lies between the day and now; golden master | see the section below |

## 1. D1–D8 re-probed on `e006b52`: ACCEPT

| Original | Re-probe on the new tip | Result |
|---|---|---|
| D1 unbilled March | handover with only January and February billed | refused `RENT_UNBILLED_BEFORE_TRANSFER` |
| D1 standing | books on; a March Invoice raised after the handover, then a Payment on it | the Invoice's 2110 posts to the **seller**; the Payment is refused; the buyer's balance stays 0 |
| D2 re-split | the seller's March Payment, credited under the seller, re-split after the handover | refused; seller 500, buyer 0 |
| D3 no-Invoice payment | `paymentMonth "2025-03"` after the handover | refused, **but see N1 and N2** |
| D4 owner-occupied | the seller's OWNER Lease is running | refused `OWNER_OCCUPIED_LEASE_OPEN` |
| D5 joint buyers through assoc | tenanted Unit, parts 1:1, with a holder | refused `JOINT_OWNERSHIP_WHILE_IN_PM` |
| D6 Mogadishu midnight | April Invoice at `2025-03-31T21:00Z`, paid | refused `BACKDATED_TRANSFER_NEEDS_CORRECTION` |
| **D7** unposted pre-transfer Invoice | books on; a second, never-posted March Invoice | refused `RENT_NOT_POSTED_BEFORE_TRANSFER` |
| **D7** catch-up heal / no-ledger re-split | B1's two tests | both pass on my mongod |
| **D8** residual holder and largest remainder | see Q3 | closed |
| Q3 of the first review: no money row written | full snapshot before and after, books on | only `Ownership`, `core_unit_events`, `pm_rental_units` and `sales_inventory_items` change; no journal, Owner Ledger, Invoice or Payment row changes |

**Code read.**
- `invoiceOwnerForPosting` (`rent-postings.service.ts:97-109`) is now the one rule for an unposted Invoice's Owner. It is used by `syncInvoiceBooks` (`:159`) and by the catch-up (`books-catch-up.service.ts:187`).
- An already-posted Invoice keeps the Owner it was posted to, as before.
- `dayOwnerAcrossHandover` (`core/ownership-handover.ts:58-68`) refuses unless exactly one whole Ownership held the day, instead of guessing.

## 2. Completeness: ACCEPT WITH CONDITIONS

Money can still reach the wrong Owner on the paths below. **I confirmed N1 and N2 by probe. N3 and N4 come from reading the code.**

1. **N1 (Medium): a malformed month gets past the D3 check.**
   - `assertRentMonthAfterHandover` (`rent-postings.service.ts:577-597`) compares `paymentMonth.slice(0,7)` as a string, and validation only requires `z.string().min(1)` (`FinancialValidation.ts:253`).
   - Probe: `paymentMonth "March 2025"` with no Invoice, after a 1 April handover, was **accepted**, and the buyer was credited **500**. `"March 2025" < "2025-04"` is false.
   - Fix: refuse a rent share with no Invoice unless `paymentMonth` matches `^\d{4}-\d{2}$` when the Unit has a handover (or always, at validation, if the golden master allows). Better: use `dayOwnerAcrossHandover` with the month's first day, as the other checks do.
2. **N2 (Medium): the D3 check, and the D2 posted-row branch, look only at the current Ownership.**
   - Both `assertRentMonthAfterHandover` (`:582-586`) and `assertResplitKeepsOwner`'s posted-row branch (`pm/unit-handover.ts:151-158`) fire only when the **current** Ownership began by a handover.
   - Probe: after the 1 April handover, a third Owner by the old path (`openOwnership`, from 1 June). A no-Invoice March payment was **accepted**, and the third Owner was credited **500** for the seller's month.
   - Fix: use `dayOwnerAcrossHandover(day)` in both, as B1's new checks already do ("a handover lies between the day and now", not "the current Ownership is a handover"). Without a handover in the history, the result is unchanged, so the golden master is unaffected.
3. **N3 (Medium, user-visible): an online payment for a late pre-handover Invoice is taken, then refused.**
   - WaafiPay initiation checks only the Invoice's status and balance (`waafi-invoice-payment.service.ts:1310-1319`).
   - At finalize, `recordPaymentInBooks` now throws (D1 standing), the error is re-thrown (`:1205-1206`), and the transaction stays PROCESSING with the RC5 alarm (`:1475`).
   - So the tenant's money is captured and not recorded. This is caught by the alarm, but it isn't prevented.
   - Fix: run the same `dayOwnerAcrossHandover` refusal at initiation, before the provider is called. Alternatively, stop the tenant portal from offering an Invoice whose period precedes a handover.
4. **N4 (Low): the supplier-utility re-post is a third first-posting path, and it still uses the live Owner.**
   - `supplier-utility-repost.service.ts:64` does `posted ? posted.ownerId : findActiveUnitOwnerId(...)`. It is a one-off migration per Company (`utilitySupplierVersion`).
   - For an unposted pre-handover Invoice it would post 2110 to the buyer. This is reachable when posting fails after the D7 guard (a late pre-handover Invoice whose `syncInvoiceBooksNow` failed).
   - Fix: replace that call with `invoiceOwnerForPosting`.
5. **Supply usage is still open, as B1 says.** `supply-usage.service.ts:115-117` charges the live Owner at `usedAt`, so a pre-handover usage recorded later is charged to the buyer. Agreed as R7-B1-3. I count it as open, not as a new defect.

**Checked and found clean.**
- Expense Owner Charge: a new charge before the handover date is refused, and edits keep the first Owner (`owner-charge.service.ts:114-121`).
- Payment cancel and refund reverse the Owner Ledger rows of the Owner who was credited.
- Deposit applied to rent and the gateway finalize both go through `recordPaymentInBooks`.
- Owner Invoices go by date.
- `owner-postings.service.ts` has no Unit lookup.
- The move-out damage deduction stays with the Owner at move-out (R6-LR-I-1(a), approved, now disclosed).

## 3. Shares by parts and `residualShareHolder`: ACCEPT

Every probe was refused or exact:

| Set | Result |
|---|---|
| basis points, no holder | `RESIDUAL_HOLDER_REQUIRED` |
| basis points 6667/3333 with a holder | `SHARES_NOT_LARGEST_REMAINDER` (bare basis points refused: B1 RUN-DECISION 1) |
| holder who is not a buyer | `RESIDUAL_HOLDER_NOT_A_BUYER` |
| parts 0 | `SHARES_NOT_LARGEST_REMAINDER` |
| parts 1:1:1 with a wrong `ownerShare` given | `SHARES_NOT_LARGEST_REMAINDER` |
| parts 1 : 2^53−1 | `BAD_OWNER_SHARE` (a 0 share), so refused |
| 1:1:1, holder T1 | `[3333, 3334, 3333]`, holder recorded on all three |
| six equal, holder T3 | `[1667,1667,1667,1667,1666,1666]`, sum 10000. The four leftovers go to the holder, then by Person id ascending (B1 RUN-DECISION 2, R7-B1-2). `ownerShareParts` is 1 and the holder is T3 on all six rows |
| whole-record read | none of `personId`, `ownerShare`, `residualShareHolder` or `ownerShareParts` is present (`FROZEN_RESPONSE_OMIT.ownership`, one key) |

**What I read in `ownership-shares.ts:110-138`.**
- It is pure BigInt: floors, then leftovers to the largest remainders, ties to the holder and then by key.
- An exact share takes no leftover.
- It shares no code with `apportion.ts`, and the test enforces that.
- One observation, not a defect: a sum of parts above 2^53 is summed lossily in `Number`. Every case I tried was still refused, by `SHARES_DO_NOT_SUM` or `BAD_OWNER_SHARE`. A `max` on `parts` in `UnitHandoverValidation.ts` would make that explicit.

## 4. PM unchanged without a handover, and the golden master

**Verdict: ACCEPT.**

**Golden master, re-run by me, independent of B1's possibly compromised `gm_b9b1` window: 31/31 identical, compare exit 0.**

| | |
|---|---|
| Code | `e006b52`, clean `src` and `prisma` (asserted by `gm.sh`) |
| Database | `mongodb://127.0.0.1:27163/gm_ledger_b1_rr`, my own mongod and DB name |
| Seed | `t2-seed`, copied read-only from `three-base` into my folder (taken at `676528b`) |
| Hook | `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts` |
| Baseline | `three-base/golden-master-out/base-steps` |
| Slot | slot 1, taken and released |
| Output | `C:\dev\sukaan-wt\.ledger-b1-scripts\ledger-b1-rr\` |
| Log and compare | `ledger-b1-rr.log`, `ledger-b1-rr.compare.txt` |

Output 04 (trial balances, journal lines) and 05 (alarms, screens) are identical.

**By code, every new check is gated by `dayOwnerAcrossHandover` or `ownershipHandover`, and returns today's live-Owner answer when no handover lies after the day.** The gated checks are:
- `invoiceOwnerForPosting`;
- `assertInvoiceRentGoesToLiveOwner`;
- `assertResplitKeepsOwner`;
- `assertChargeAfterHandover`.

The new Ownership fields are written only by `transferOwnership`. `openOwnership` is untouched.

The only cost on Units with no handover is one or two extra Ownership reads per posting.

NOT VERIFIED by me: the architecture test, full vitest and tsc. These come from B1's report.

## New defects

1. **N1:** a non-ISO `paymentMonth` gets past the D3 refusal, and the buyer is credited (probed).
2. **N2:** the D3 and D2 posted-row checks are scoped to the current Ownership. After a later old-way change, the seller's month is credited to the third Owner (probed).
3. **N3:** an online (WaafiPay) payment for a late pre-handover Invoice is captured and then refused at finalize. Money is taken but not recorded, and the RC5 alarm fires (code).
4. **N4:** the supplier-utility re-post (`supplier-utility-repost.service.ts:64`) still posts an unposted Invoice to the live Owner (code).

Still open from B1's own list: supply-usage Owner charges (R7-B1-3).

---

## Addendum: N1–N4 confirmation on `00e9024`

**Scope.** As the orchestrator asked, this is narrow:
- re-run my N1 and N2 probes;
- read the N3 and N4 diffs (`3cd4643`, `00e9024`).

There was no golden-master re-run: nothing looked off, and B1 reports 31/31.

**Setup.** Same worktree, detached at `00e9024`, with `prisma generate`. Mongod 27163, now stopped. The script is `C:\dev\sukaan-wt\.ledger-b1-scripts\n12.sh`, which is port-locked and HEAD-locked. The probe file was copied in, run, and deleted, and the tree is clean.

**Result: CONFIRMED 4/4. NEW: 0.**

| # | How checked | Result |
|---|---|---|
| N1 | probe R-D3 | **Fixed.** `paymentMonth "March 2025"` with no Invoice is now refused ("needs its month as YYYY-MM on a Unit that was sold"), and the buyer's balance stays 0. `assertRentMonthAfterHandover` parses `^\d{4}-(0[1-9]\|1[0-2])` and refuses an unreadable month only on a Unit with a handover. Units without one behave as today. |
| N2 | probe R-D3, then code | **Fixed.** After the 1 April handover and a later old-way third Owner, a no-Invoice March payment is refused, and the third Owner's balance stays 0. The check is now `dayOwnerAcrossHandover(month-01)` against the live Owner. The D2 posted-row branch (`pm/unit-handover.ts:157-177`) now also refuses when `handoverAfterPaymentDays` finds a handover after the earlier of the period start and the paid day. My R-D2 probe still refuses, with seller 500 and buyer 0. |
| N3 | diff | **Fixed.** `initiateInvoiceWaafiPayment` calls `refuseInvoicePeriodBeforeHandover` before `reconcileInFlightWaafiTransactions` and before the only `initiatePurchase` call (`:1443`). That function runs the same `assertInvoiceRentGoesToLiveOwner` as finalize and returns `PERIOD_BEFORE_HANDOVER` 409. Both the admin and the tenant controller use this single entry, and `initiatePurchase` has no other caller. Invoices with no rent are not checked, as at finalize. |
| N4 | diff | **Fixed.** `supplier-utility-repost.service.ts:65` now uses `invoiceOwnerForPosting`, the same rule as `syncInvoiceBooks` and the catch-up. The `owner-charge.service` import is gone, and its known-code-violations entry was removed: an allow-list that only shrinks, as ADR-041(h) requires. |

Still open, as before: supply-usage Owner charges (R7-B1-3).
