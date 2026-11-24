# 42 — AA's twelve lines, rewritten on the predicates and not patched a fifth time

**What to build:** The handover's one question - *is this unit carrying a lease the buyer will inherit at zero rent?* - answered on ticket 41's three predicates instead of on a filter of its own. The twelve lines at `src/areas/pm/unit-handover.ts:198-225` on `spike/b24-occupancy` have had **four reviews and found a real defect in three of them**, each time in the same twelve lines, and the owner's escalation of 24 November 00:35 §2 fired on the fourth: *"stop and bring me the twelve lines themselves. Three rounds of real defects in one place is no longer a code-quality problem - it is the design asking a question nobody has put to me."* The ruling of 14:15 answers it: **four reviews on twelve lines is the system saying the answer is a rewrite, not a fifth patch.** So this is not a patch of those lines. It is the handover reading one named predicate for "has this lease ended?" and one named rule for "what is the last day rent runs?", with no status list and no date test of its own. Queue rows L3, L6, L7 and X2, and it **replaces ticket 06**.

**Blocked by:** 41 - The three lease predicates, built once in NestJS on PostgreSQL.

- [ ] The handover's zero-rent check reads **ticket 41's ended predicate** and the money last-day rule; it declares no status list and writes no date filter of its own
- [ ] `INHERITABLE_STATUSES` does not exist - not deleted and re-typed under another name, and not a second list in a second file that must agree with the first
- [ ] The money rule is **reachable**: the "last day rent runs" rule is exported and named, so a caller outside the leasing module cannot reach for the hold's rule by mistake
- [ ] A date closes a lease **only when the status says it is over**, matching what `building-attachment.service.ts` already does; a date on a running lease closes nothing, and an ended status with a future date is still ended
- [ ] The four readings of "this lease is over" are down to one for money and one for occupancy, and a test fails if a third appears
- [ ] Every case in the zero-rent suite **fails if the check returns nothing**: the behavioural count and the control count are both stated as measured numbers, and the behavioural count is more than four of eleven
- [ ] The rent floor stays ruled where the owner ruled it: no floor is named, the nothing is blocked and the rest is disclosed (ADR-012 as amended)
- [ ] The buyer's tenancy disclosure **carries the rent**, because the comment claiming it does is the code half that was never written - or the comment goes and the gap is on the record as an open item
- [ ] No comment in the handover's refusals asserts something the code beside it does not do; the "money already in the books" sentence above five refusals is re-read against each of the five
- [ ] Reviewed by somebody who did not write it

## What the four rounds found, so the rewrite does not find it a fifth time

The record is `docs/questions/THE-TWELVE-LINES.md`. The branch is `spike/b24-occupancy`, tip `4fe81ae` *"AA's third review: the filter overshot in both directions at once"*, measured against `origin/phase-0/boundaries`: **5 ahead, 7 behind**. The twelve lines exist **only there** - `git grep INHERITABLE_STATUSES 324c21cc` returns nothing, and at `4fe81ae` it is `src/areas/pm/unit-handover.ts:198`. So L2's instruction to delete it still has a target, on an unmerged branch, which is one more reason this is a rewrite in the new stack rather than a merge.

| round | what the filter said | what was wrong |
|---|---|---|
| 1 | `notIn ["PENDING","CANCELLED"]` | refused sales on leases already terminated, and missed its own harm, because PENDING is the schema default |
| 2 | `notIn ["CANCELLED","RENEWED"]` + dates | RENEWED means still running here, so one dropdown evaded it; EXPIRED with no date still refused the sale |
| 3 | `in ["ACTIVE","PENDING","RENEWED"]` + earliest closing date | a `moveOutDate` on a **running** lease now lets it through, and an ended status with a **future** date never reaches the date test |
| 4 | not attempted | escalated instead: the fourth review found two more defects in the same twelve lines |

**The design question underneath, and why a fifth patch could not answer it.** Four readings of "this lease is over" coexist and nothing makes them agree: `leaseBilledLastDay` (the money rule - the **later** of end and move-out, null meaning for ever), `leaseLastDay` (the hold's rule - `moveOutDate ?? endDate`), the ended status set, and bare `status === "ACTIVE"` for occupancy, the double-let and letting. The twelve lines used the **hold's** rule in a **money** path and took the **earliest** where the money rule takes the **later** - and the comment above them called it *"pm's own rule"*, which it is, just not pm's money rule. Measured at `4fe81ae`: `leaseBilledLastDay` is declared `function leaseBilledLastDay(...)` at `src/services/lease.service.ts:89` and is **not exported**, so the money rule was not reachable from pm at all. That is the design defect, and it is why the criterion above asks for it to be exported and named rather than copied.

**The same mistake was already written down in this repository, in a money path.** `src/services/financial/pm-books-adapter.ts:683-697`: *"A LEASE THAT HAS ACTUALLY ENDED, not merely one with a number in a field. ... both deduction fields and `moveOutDate` are writable through the ordinary Lease edit on an ACTIVE Lease, so a tenant who had not moved out was listed and posted: a settlement that never happened. ... The Lease having ENDED is the event. The DATE is a separate question."* And pm answers the same question correctly 500 lines away, at `src/areas/pm/building-attachment.service.ts:755-759`, where a date closes an open-ended lease **only if the status says it is over**.

## What the fourth review found in those lines

- **`INHERITABLE_STATUSES` is a hand-written copy** of the complement of the ended set - two lists that must agree, in two files, with no link and no test. The same defect queue row L2 names, and the same one ticket 41's finding 6 found re-imported into a test.
- **A comment claims the buyer is told the rent, and the code does not tell them.** `readTenancyDisclosure` carries no `rentAmount` in that tree. ADR-012 was amended (`adc518f`); the code half was never written. The outstanding work is honest; the sentence asserting it is done is a false claim, and it was the **fourth** such claim inside the commit that fixed three.
- **A comment above five refusals says "the four above are about money already in the books or already issued"** (`src/areas/pm/unit-handover.ts:384` at `4fe81ae`) - but `unbilledBeforeTransfer` is by definition money **not** invoiced. Same family as the "LAST of the refusals" comment round 3 caught.
- **The suite's weight is four assertions, not eleven.** Counted at `4fe81ae` in `src/areas/core/unit-handover.mongo.test.ts`: the zero-rent group holds **11** cases (lines 627, 636, 648, 659, 666, 677, 694, 714, 730, 740, 750). Seven of them assert that the sale **proceeds**, or that a different refusal fires first, and so would still pass if the check returned nothing at all; only four assert a refusal that the check itself produces (lines 627, 636, 694, 740). That split was **derived from the cases' own assertions, not re-run** - the plant that proves it is the first criterion above. They are legitimate controls. They are not proof. **A plant must be on the side of the claim**, and this suite's claim is that a lease the buyer would inherit at zero rent blocks the sale, so the plant belongs on a lease that must block.

## What the reviewer confirmed clean, and the rewrite should not re-litigate

The refusal is genuinely last of five and its ordering comment is now true. The status set at round 3 is the exact complement of the ended set and no status is wrongly *included*. The `>= transferDay` boundary agrees with all four siblings. A lease starting after the transfer correctly blocks. No case passes for an unrelated refusal. Soft-delete, other-unit, the building-attachment loop and after-the-handover are all genuinely closed. The schema documents are self-consistent, characterisation is 2/2 with one route added and zero bodies changed, the handover suite really runs (42 passed, 0 skipped) and the architecture suite is 35/35.

## The one evasion that is ruled, not open

A rent of 0.01 passes, because `MONEY_EPSILON` is 0.005. The owner ruled at 22:35 that no floor is named and the buyer is told the rent instead. That ruling stands; what is missing is the disclosure code, which is the criterion above.
