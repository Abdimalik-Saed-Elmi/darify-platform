# Phase 0 questions, round 7 (from Brief 9)

**Date:** 2026-11-07
**Status:** open. Every entry has a default, and the work follows it.

**What qualifies:** money, the client's real data, anything irreversible, a contradiction of an accepted ADR, or a difference a user would notice. The orchestrator files every entry. Sections propose candidates, and only those that pass this test land here.

---

**R7-0a. The Mandate fallback in R6-0b cannot be built inside a Module.** *(contradicts ADR-041(c))*

Round 6 said `periodApportionment` moves to the Mandate in step 8, and the Association's copy is read "only when no Mandate exists". But the Mandate is pm and the Association is assoc. Reading one to decide whether to use the other is a Module-to-Module read, and core can't resolve it either: it may read neither (contract review, item 3.3).

- **Options:**
  - (a) Resolve it at the composition root, where the caller reads both sides through exported functions and passes the setting in.
  - (b) pm exports a value, "this Unit's Mandate setting, or none".
  - (c) Associations never take a Mandate's setting, so their own copy is the only source.
- **Default followed:** nothing is built tonight. ADR-046's amendment says core applies the setting and Modules resolve it, and it names this gap.
- **If wrong:** step 8 builds whichever of (a)–(c) you choose. The apply function, B's `ownersForPeriod`, is the same in all three.

**R7-SW-1. Who switches a module on for a Company.** *(contradicts ADR-027, ADR-041(b) and PHASE-0-plan.md:41; a user would notice)*

Brief 9 E says "a company admin turns each module on and off per company". But ADR-041(b) and the phase plan make the Entitlement the platform's record, and say a Company admin can't flip a switch, because the entitlement is what is sold.

- **Options:**
  - (a) The platform writes the Entitlement (global admin). A company admin grants modules to its own users (layer 2), within what the Company is entitled to.
  - (b) A company admin writes its own Entitlement.
- **Default followed: (a).** It is per company, which is what multi-tenancy needs. A company admin controls its own users, and nobody gives themselves a module that is sold.
- **If wrong:** (b) is one route and one permission. The Entitlement store and the four layers stay as they are.

**R7-H-1. Round 6's "a shared prior owner who gave up title on both chains" misses a case.** *(money: a missed double sale)*

Review A3 (H-5) found that if the seller is still the *current* owner on one chain, that owner has not "given up title" there. The rule as worded therefore lets X sell a unit on chain B while still holding it on chain A.

- **Options:**
  - (a) Read the rule as round 6 meant it: any shared prior *or current* owner matches, whatever the dates.
  - (b) Build the wording literally.
- **Default followed: (a).** Round 6's own reason ("a false match costs a phone call; a miss costs a house") points to it. It is the wording and the intent coming apart, which round 5 asked to be read for intent.
- **If wrong:** narrow the match back to prior owners only. That is one condition.

**R7-G-1. Steps 8 and 9 need you first.** *(contradicts ADR-048)*

Brief 9 G offers steps 8 and 9 as early-finish work. ADR-048 (line 613, "Starting steps 8 and 9 now was rejected... They wait for the baseline") rules them out until the production baseline exists. Both steps move rental data, where production matters most.

- **Default followed:** G is not started. That is ADR-048 holding, not a deferral for lack of time.
- **If wrong:** amend ADR-048 to allow steps 8 and 9 on spike branches against the anonymised baseline, and G becomes the next run's first assignment.

---

## From the sections

**R7-AC-1. Who may see a witness's ID scan.** *Qualifies because:* it is the client's real data (third parties' identity documents), and a user would notice.
- **Today:** any Company user who can open the Unit sees its title evidence, through a signed URL that lasts 300 s. That includes PM-only staff.
- **Options:**
  - (a) As built.
  - (b) Sales roles only.
  - (c) Sales roles, plus a named reviewer role.
- **Default followed: (a)**, so ADR-014's "evidence stays visible whatever Modules are off" holds.
- **If wrong:** (b) and (c) are a role check at the two read sites (the chain view and the Unit documents list).

**R7-AC-2. Building and Unit cover images.** *Qualifies because:* a user would notice.
- **What happens now:** these are uploaded with type `LOGO`, and stay public like Company logos. Two call sites.
- **Options:**
  - (a) Public by design: they appear on listings.
  - (b) Private, the same as other documents.
- **Default followed: (a)**, unchanged.
- **If wrong:** they move into the all-uploads work. That work is about 9 engineer-days in total (AC-report).

**R7-AC-4. Running the ACL-change script on production.** *Qualifies because:* it is irreversible, and it touches the client's real data.
- `scripts/b9-ac-private-acl-batch.ts` is written and has not been run.
- **Default followed:**
  - Its dry run on production is a runbook step for you, after the bucket is confirmed.
  - `--apply` needs your approval.
  - `--delete-old` needs a second, separate approval.
- **If wrong:** nothing has been run, so nothing needs undoing.

**R7-SA-1. How many sales the double-sale check may hold.** *(user-visible; money)*

On a realistic clean book (120 plots, 15 owners with two plots each), round 6's "any shared owner, whatever the dates" holds **25% of sales**. Add one subdivider who first owned 80 plots, and it holds **67%** (re-check A3, N-2). A check that holds two in three clean sales will get bypassed.

- **Options:**
  - (a) As round 6 worded it: every shared owner matches, whatever the dates.
  - (b) Match whatever the dates only when the shared owner **gave up title on at least one of the two chains**. This still catches the 2015-to-A, 2023-to-B case and the seller-still-owns case (P11, P12).
  - (c) (b), plus an exemption for a recorded subdivider.
  - (d) (SA's report) no hold when the shared owner's other link was itself recorded by a closed system sale: a resale through the system was already checked once.
- **Default followed: (b).** It is the narrowest rule that still catches every known double-sale case. The new hold rates are in SA's report.
- **If wrong:** (a) is one condition back. (c) needs a subdivider record, which doesn't exist. (d) is one condition on the link's origin.
- **Result (built, `spike/b9-sa-sales` @ `7452248`, the reviewer's fixtures):**
  - With (b) in place, the realistic book (120 plots, 15 two-plot owners) goes from **30/120 held to 0/120**, and P11/P12 are still caught.
  - A subdivider who gave up title on 80 plots still holds **80/120**. That is now R7-SA-8, the owner's call.
  - Coarse coordinates are capped at 50 m (N-1): plots 25 m apart go from 119/120 held to 13/120, and to 0/120 once precision is recorded at entry.

**R7-GU-1. The unmapped files' crossings: 37 mapping entries held, 21 hidden hops.** *Qualifies because:* the 21 hops are core → pm and books → stock/shop reads against ADR-020, ADR-019 and ADR-041(d), and recording either set as allowlist entries is against ADR-041's non-weakening rule.
- **Today:** an unmapped file fails (60 listed, shrink-only, `b246a02`). The mapping (37 entries, over GU's pre-registered threshold of 20) and the hop check's 21-entry snapshot are held, not on the integration line.
- **Options:**
  - (a) Hold both, as now.
  - (b) Map the 46 zero-entry files, treat `services/jobs/registry.ts` and `services/report/platform-report.service.ts` as roots (about 10 measured entries), and land the hop check with its 21-entry shrink-only snapshot.
  - (c) Commit the full 37.
- **Default followed: (a).** Nothing is allowlisted that no threshold preceded. The hop check exists on the kernel proof (`23c0f2f`).
- **If wrong:** (b) is `C:\dev\sukaan-wt\.gu-scripts\mapping.diff` plus the kernel branch's `unmapped-hops.ts`; the 21 are written down with a basis each.

**R7-B1-1. A handed-over Unit refuses late pre-transfer money, and nothing lets staff correct it.** *Qualifies because:* money, and a user would notice (staff and tenants).
- **Today:** beyond round 6's D2/D3, three more paths refuse on a handed-over Unit: rent on a pre-handover Invoice (online too: the tenant portal still lists the Invoice and answers 409 `PERIOD_BEFORE_HANDOVER` at "Pay"), a re-split of a pre-handover Payment with no Owner Ledger row, and an Owner Charge dated before the handover. The "correction to the previous Owner" path (ADR-046 M6-Q2) is not built.
- **Options:**
  - (a) As built: refuse, and staff record a correction by hand.
  - (b) Build the correction path in step 8.
  - (c) Also hide such Invoices from the tenant portal (pm's list reads `dayOwnerAcrossHandover` per Invoice).
- **Default followed: (a)**, round 6's policy (7), now wider.
- **If wrong:** (b) and (c) are additions; no refusal needs undoing.

**R7-SA-3. A hold nobody can clear.** *Qualifies because:* irreversible in practice (the deal stays blocked), and R6-H-5 left it open.
- **Today:** CLEARED is refused to the user who opened the deal, any user who moved it, the user who raised the hold, and the buyer's or seller's Person (`HOLD_SELF_CLEARANCE_REFUSED`). In a two-admin Company where both touched the deal, no Company user can clear it. UPHELD is open to anyone.
- **Options:**
  - (a) As built: a user who touched nothing clears it (a third admin, or platform staff).
  - (b) A two-approver rule.
  - (c) A named escalation role.
- **Default followed: (a).**
- **If wrong:** (b) and (c) are a role check at the one resolve site.

**R7-SA-4. Correcting a deposit downward when the account cannot cover it.** *Qualifies because:* money.
- **Today:** a correction moves the Cash & Bank record and the liability together (the ledger review agrees: one input wrote both, so a typo is wrong on both). A downward correction the account's balance cannot cover is refused (`requireFunds`).
- **Options:**
  - (a) Refuse, as built.
  - (b) Allow it with an explicit acknowledgement recorded on the DealEvent (for example `acknowledgeShortfall: true`) and a durable alarm row (the `PostingFailure` pattern) saying the account is short and must be reconciled.
  - (c) Allow it silently: never.
- **Default followed: (a).** The ledger review recommends (b) before release: the money being removed never existed, so a refusal keeps books that are already wrong.
- **If wrong:** (b) is one flag, one DealEvent field and one alarm row.

**R7-SA-7. Forfeiture needs a title chain.** *Qualifies because:* money (a held deposit that cannot move).
- **Today:** `forfeit` runs the full double-sale check, as `close` does (SA-4), so a deal on a Unit with no title chain, or under a hold, cannot be forfeited: a defaulting buyer's deposit stays held until a chain exists or the hold clears. FALLEN_THROUGH (refund) stays open.
- **Options:**
  - (a) As built.
  - (b) Forfeiture needs only "no open hold" on the deal (A3's minimal fix).
  - (c) Forfeiture needs no check, since no title moves.
- **Default followed: (a):** "no chain, no money to the seller", read to cover a forfeit, which is money to the seller.
- **If wrong:** (b) is one condition in `forfeit`.

**R7-SW-2. A suspended Module's traces are hidden, against ADR-008's "shown locked, not hidden".** *Qualifies because:* against the letter of an ADR, and a user would notice.
- **Today:** with Current Use none, PM's screens hide the Module's traces: the association's bank Account by id (404), its statement, Ledger Account history, Journal Entry detail, and its audit, message and SMS rows. The Module itself is listed as locked. In read_only everything shows again. Brief 9's "assoc off reaches no association data by any route" is why.
- **Options:**
  - (a) As built.
  - (b) Show the traces (ADR-008's letter) and gate only the routes.
  - (c) Show the rows with their content replaced by "needs the Association Management module".
- **Default followed: (a).**
- **If wrong:** (b) is dropping the `none` filters in seven marked SW blocks; the gate stays.

**R7-AS-1. Who bears an excluded Unit's share of the budget.** *Qualifies because:* money, and the fund is visibly short.
- **Today:** under a recorded R6-B-1 exclusion the unowned days' share of a Unit's amount is levied on nobody and posted nowhere; the run records it (`excludedMinor`), and the association's fund receives budget − excluded. Round 6 said "exclude", not who pays.
- **Options:**
  - (a) The association bears it, as built.
  - (b) Re-levy it over the other owners.
  - (c) The Company that left the Unit unowned is levied.
- **Default followed: (a).** (b) bills owners for a flat they do not own.
- **If wrong:** (b) is a second apportionment pass over the `EXCLUDED` key; (c) needs a Company payer, which no levy has.

**R7-AS-4. Association money that is not a levy.** *Qualifies because:* money and the client's real data (the reconciliation flags it with no way to record it).
- **Today:** the `FOREIGN_CASH` tie flags any Cash & Bank movement on an association's Account that no levy payment wrote, and `postCashAndBank` refuses every other reference type into such an Account. There is no document for bank interest, a refund, a transfer in, or an expense paid from the fund.
- **Options:**
  - (a) Phase 0 associations hold levy money only, as built.
  - (b) An association receipt/expense document, with its own posting and reconciliation term.
- **Default followed: (a).**
- **If wrong:** (b) is a Phase 1 item; no data needs undoing.

**R7-AS-5. The shape of the levy notice.** *Qualifies because:* a user would notice (what an owner receives).
- **Today:** one notice per Levy: one owner, one Unit, one period, named for its association in field, title and issuer (`"<association>: Levy notice LVY-…"`). An owner with three Units gets three notices a period. PM's rent Invoice print is the analogue.
- **Options:**
  - (a) As built.
  - (b) One notice per owner per period across their Units.
- **Default followed: (a).**
- **If wrong:** (b) is a second template over the same rows; the receipt (one per payment) is unchanged.

**R7-AS-6. A mis-keyed budget blocks its months for good.** *Qualifies because:* irreversible.
- **Today:** `createAssocBudget` claims each calendar month in `AssocBudgetMonth` (unique per association and month, C-3), and no path deletes or cancels a budget. A budget keyed to the wrong period holds those months until someone edits the database.
- **Options:**
  - (a) As built: nothing cancels a budget.
  - (b) An attributed budget cancellation record (as the deposit correction is), releasing the months before any run.
- **Default followed: (a).** No association data exists outside harnesses (R6-0d).
- **If wrong:** (b) is one append-only record and a release of the month rows; a budget with a LevyRun stays uncancellable.

---

**Count:** 18 entries: 4 from the contract review (R7-0a, SW-1, H-1, G-1) and 14 from the sections. The six reports proposed 35 candidates (AC 7, GU 2, B1 5, SA 7, SW 6, AS 8); 16 are filed in 14 entries (GU-1 and GU-2 merged, B1-1 and B1-5 merged) and 19 went to RUN-DECISIONS as orchestrator filters.

**R7-SA-11. The web form must send `coordinateDecimals`.** *(user-visible; a missed match)*

Under the owner's N-1 rule, a reading counts as location evidence only when its precision is stated. A JSON number drops trailing zeros: `2.0470` arrives as `2.047`, so it reads as 3 decimal places. Unless the form sends the precision explicitly, an accurate reading can be thrown away.

- **Default followed:** the API takes an explicit `coordinateDecimals`, and falls back to the decimals of the value as typed.
- **If wrong:** the sukaan-web title form adds one field (or sends the coordinates as strings). That is a web change, not built tonight.
