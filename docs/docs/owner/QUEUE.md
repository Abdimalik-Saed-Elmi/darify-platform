# The queue — the long run of 16 November 2026, 23:25

His order, his words, kept true as the work moves. **Updated as I go, not at the end.**

**For a reader who was not here:** the money lane is single file — **exactly one item may say
*doing*** — and everything under "Beside it" runs as wide as it can be held. After a limit: read
`FROM-OWNER.md`, then this file, then carry on from the first item that says **next**. Do not wait,
do not ask whether the queue is still right, do not re-plan. If an item has become wrong, take the
01:10 rule and write the line.

**Stop only for:** a gate failure, a money decision on the "still ask me" list, or something that
cannot be undone.

Last updated: **17 November 2026, 02:50**

---

## The money lane — one at a time, reviewed by someone who did not write it

| # | item | status | where it stands |
|---|---|---|---|
| 1 | **The charge path** | **DONE — LANDED** | three verdicts: FAIL, PASS, PASS. `LANDED 34b451f on phase-0/boundaries, every gate green (02:21)`. The landing target moved from `8cc4784` to `34b451f` — eleven commits, every gate green: static PASS, mongo 205 at its declared floor, golden master PASS **and judging**, six proofs and the web diff guard inside the gate. Nothing unpushed |
| 2 | **"Record payment" records nothing** | **blocked on the owner — measured** | two versions: **(a) 4h**, record the amount, method and reference on the bill — ends the lie, no history, no partial payments; **(b) 17h**, the `UtilityBillPayment` model patterned on the `BulkUtilityBillPayment` that already exists. I recommend **(a) tonight, (b) when a partial payment is asked for**. Verified: the provider has no books and utility bills post nothing, so this is a record and not a posting. `docs/briefs/b23/record-payment-measured.md` |
| 3 | **Minor units** in platform billing | next | `src/lib/money-minor.ts` exists; the billing move waits for 1 to land |
| 4 | **Deposits out of income**, with the Net profit rename travelling with it | next | behind 2. The card reads *"everything collected, less expenses — not profit"* until then (his ruling of 20:30) |
| 5 | **The fourteen posting sites** with no Books Start Date check — 15h | next | measured: `docs/briefs/b23/books-start-date-front-door-holes.md`. **Check the demo seed first.** The five exemption comments are split out below because they change no behaviour |
| 6 | **The service provider's Outstanding over-counts arrears** | next | **his fix ruled: sum each period's own `usageCost`.** `usageCost` IS stored, so it works and no tenant's bill changes. There is **no uniqueness constraint at all** on (unit, period); one must be a PARTIAL unique index created raw (the `ONE_ACTIVE_MANDATE_INDEX` precedent), 3–5h, **and the existing duplicates must be counted first — that needs a live database.** Verified twice: A bill's total already contains the unit's earlier unpaid debt, and Outstanding sums those totals — so the same debt is counted once per unpaid period. **Triangular**: 3 unpaid periods reports 2×, 12 reports 6.5×. Measured in `docs/briefs/b23/outstanding-double-counts.md`. A money figure, so it waits for the lane and a reviewer — and it needs one of two decisions from him first |

---

## Beside it — as wide as it can be held

| # | item | status | where it stands |
|---|---|---|---|
| 4a | **The five exemption comments** (part of 4, no behaviour change) | **done** | each carries its own reason, verified by reading: four post ON the start date; `books-start-change` IS the start-date change, so a lock check would make the date unchangeable. At `3955699` |
| 5 | **`/financial` route by route** | **done** | measured 62 routes / 35 writes; the cut divides them 9 core / 26 PM. Built at `3955699`. 26 characterisation answers changed, reviewed one at a time — **not one of the nine core writes moved**, so an association-only company can still bank its cash |
| 6b | **The nine unproved gates** | **doing — 8 of 9 closed** | **row 26** frozen snapshots (I deleted one: 8 passed, and it wrote the file back; `--update=false` does not close it, `CI=1` does); **row 25** the characterisation that passed having compared nothing; **row 6** the Mongo floor, `MIN_PASSED=205` measured — already live in tonight's landing; **row 23** a coverage floor half the product could meet, plus a ceiling on the composition-root exemption; **row 27** the web guard that was exempt from itself. Each proved both ways. **Left: row 5 alone** (the business-day zone pass, which may be checking nothing because both passes run in UTC). Row 4 closed (30 of 59 scripts type-checked by nobody); row 17 closed (four blind spellings, and the alias pattern cried wolf on the WaafiPay path before it was narrowed); row 2 closed (the verdict is a pure function now, 16 cases, and a step never reported fails rather than passes) |
| 7 | **The Admin guide to two-page screens**, then build until the builder is silent | **done** | verified by me, not taken on report: admin 24 pages exit 0, manager 16 pages exit 0 (it was 11). 8 of 10 admin screens split; two were only passing before by shrinking the capture below 200pt. At `c068015` |
| 8 | **The next role's guide** | **done — captures outstanding** | the service provider's administrator (`UTILITY_ADMIN`), 11 screens, because it is the only remaining role with a writing job — I verified that: property-owner is **0 write / 11 read**, tenant 2/12, utility 20/17. `--check` names the 11 captures somebody must take; with placeholders it builds at 28 pages |
| 9 | **The un-record build** | next | from the list he has already ruled on (`docs/briefs/b23/track-b-un-record-list.md`) |
| 10 | **`PATH-TO-COMPLETE.md` Phase 7**, anything no money change is touching | **split; 7.3d and 7.4a done** | `docs/briefs/b23/phase-7-split.md`. Almost nothing in it is both unbuilt and unblocked: four items are already built and still listed, several wait on a ruling, and the demo story needs a database. **Two findings came out of it that were worth the whole exercise** — see Done |

---

## Done in this run

| item | what |
|---|---|
| ruling 1a — the five `/branches` maintenance writes | **kept gated**, as built. He confirmed my call against his own count of 16 |
| ruling 1c — the journal-line term | glossary gains **Journal line → Sadarka gelinta**; the two "sadar" lines stay. 55 terms now |
| ruling 1b — `/financial` | measured and built, see item 5 |
| ruling 1d — the guide pages | the floor is 200pt and nothing is dropped, see item 7 |
| **the Admin guide described two things the screen does not have** | found by the Phase 7 read, verified by me, fixed. It called the card "Net profit" and said a Profitable / Review needed badge follows it — the card is "Net income" and the badge went at `659ae02`; and its "what you cannot do" list said the invoice page HAS Delete buttons that the system refuses, when they were removed. **A guide that lies to a customer beats a gate that is merely unproved** |
| two dead imports in the web | left by tonight's button removal; the buttons really are gone, the names stayed |
| **Phase 7.3d — the navy rail's six colours are named** | with their measured WCAG ratios. **Two fall short**: the 9px module heading at 3.85:1 (AA wants 4.5:1 at that size) and near-white on the pale end of the active pill at 4.49:1. Values unchanged — he set them, so changing one is his |
| **Phase 7.4a — the Updated column he was told was cut** | four of the five money tables were done; the invoices table still declared it. `dateColumns={false}` does not suppress a column declared in `Column.tsx` — it only stops the shared table adding its own |
| **the golden-master judge had been crashing since 19:00** | and its proof was green the whole time, because vitest resolves `.ts` first and the gate's ts-node resolves `.json` first. **A proof is worth what the runner that matters says.** Renamed, re-proved under ts-node, and the both-ways run shows the new proof failing where vitest reports 7 passed |
| **and one I caused while fixing it** | wiring that proof in, I put it between the compare and `GM_OK=$?`, so `GM_OK` captured a `tail` and the golden master's verdict could not fail. The fault of the wrappers I deleted an hour earlier, reintroduced by me. Written into the script, not quietly corrected |

---

## Blocked on the owner

**The money lane's next item is measured and above a day, so it waits for his word:** "Record
payment" is 4 hours as a record on the bill or 17 as a payment model. Recommendation and the reason
in the brief. **And a finding beside it: `UtilityBill` is not in the money-writer register** — the
utility area's money is in exactly the position the association's was this morning, one area over.

**ONE THING, AND IT NOW HOLDS THE MONEY LANE.** Every gate passed and `land.sh` decided
`ALLOW 2e296b6`, and then GitHub refused the push:

```
remote: error: GH007: Your push would publish a private email address.
```

The same setting blocks eleven docs commits. Two ways out, both his: turn the protection off at
`github.com/settings/emails`, or tell me to switch the commit email to the
`@users.noreply.github.com` form. **I have not rewritten the author on his commits unasked** — that
changes his identity on every commit in the history I would touch.

Everything is committed locally and nothing is lost. Work beside the lane continues.

Four other things want a line from him when he reads, none of them stopping anything: Four things want a line from him when he reads, none of them stopping work: the
second masked crash on the charge path (`POST /financial/invoices/auto-generate` answered 500 and now
answers 403, like `POST /tenants`); two Somali strings the guide builder now writes itself; the
Manager guide going from 11 to 16 pages under the 200pt floor; and the 13 glossary terms that are in
`glossary.md` but have no bullet on the Admin guide's glossary page. The five questions at the foot of the 20:30 `TO-OWNER.md` were all answered in the 23:25
note except two that became work rather than decisions (`/financial`, the guide pages), and both are
in the queue above.
