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
- **Default followed: (b).** It is the narrowest rule that still catches every known double-sale case. The new hold rates are in SA's report.
- **If wrong:** (a) is one condition back. (c) needs a subdivider record, which doesn't exist.
