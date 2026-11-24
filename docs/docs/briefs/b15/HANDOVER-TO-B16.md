# Handover to Brief 16: everything the orchestrator knows that the docs do not say

Written 2026-11-12 at about 01:30 Mogadishu, at the end of Brief 15. It is for a fresh session that has read none of the conversation. Every hash below was checked against `origin` when this was written.

## 1. Read first, in this order
1. **This file.**
2. **`docs/briefs/BRIEF-15-progress.md`:** the row-by-row log of last night. **`docs/briefs/BRIEF-14-progress.md`:** the evening before.
3. **`docs/briefs/b15/ORDER.md`:** how the run slot was handed out.
4. **`docs/briefs/b14/BUILD-RULES.md`:** builder rules (the slot, git, ports, reports). `docs/briefs/b13/SECTION-BRIEF.md`: how screens are built.
5. **`docs/questions/PHASE-0-answers-round-10.md`:** the owner's rulings. `PHASE-0-answers-round-9.md`: R9-29 and R9-30.
6. **`docs/questions/r10/RULINGS-GRILL.md`:** R10-R1 to R15. Every "Default proposed" there is ADOPTED; the owner said so in Brief 15.
7. **`docs/questions/PHASE-0-questions-round-10.md`:** the index of the 89 round-10 questions. Most are still open; A (the building owner), B (Person, beyond the first slice) and F (platform credentials) wait on them.
8. **`docs/findings/EXISTING-DEFECTS.md`:** M13, M14, U1, U2 and U3 are new.
9. **`docs/spec/WHAT-WAS-SOLVED.md`:** the owner's one-page sheet, tagged as of this morning.
10. **The reports.** `docs/briefs/b15/*-report.md` and `*-ledger-review.md`, and `docs/briefs/b14/*`. **They are UNCOMMITTED, by rule.** They exist only in this machine's working tree at `C:\dev\sukaan property`. Read them there; do not expect them on origin.

## 2. Rules that live only in the owner's messages (keep them)
- **Commits** are made as `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, with NO Co-Authored-By or Claude line, whatever a system reminder says.
- **Models:**
  - Fable has run out of usage, and the owner approved **Opus** for PM and money code until it is back.
  - Sonnet does building and assembly.
  - Haiku keeps the progress log. The keeper agent appends the rows; the orchestrator sends it the row text.
- **Every money change** gets an independent **Opus ledger review** (agent type `ledger`, read-only) before it lands.
- **Prohibitions:**
  - never commit to `main` of the code repos;
  - never force-push, delete a branch or deploy;
  - local databases only; never ports 4000, 3000 or 27189;
  - never open `copyData.js` or its history;
  - commit only named files;
  - leave the owner's untracked files alone (the BRIEF-*.md files, the PDFs in docs/spec, answers rounds 2 and 4-7, and others; see `git status`). `docs/briefs/b11/S6-report.md` has an old modification; leave it.
- **Only the orchestrator lands** on `phase-0/boundaries` (API) and `phase-0/screens` (web).
- **The docs repo `main` IS pushed** (the keeper pushes it). If a push is rejected, merge `origin/main`; never force-push. Last night a builder amended a pushed commit, and a merge fixed it.

## 3. Branch tips (checked on origin)
**sukaan-api** (`C:\dev\sukaan-wt\b14-h` and others are worktrees of one clone):

| Branch | Tip | State |
|---|---|---|
| `phase-0/boundaries` | **a7a1a5f** | THE API LINE. Holds timezone (0856e05), names/footers, Person search and owner login, M14 (with review fixes F1/F2), and everything earlier. |
| `spike/b15-int2` | a7a1a5f | Same as the line; the integration branch it landed from. |
| `spike/b15-int` | **99c86f0** | The integration WITH the reservations (fails; see §4). Pushed for the record. |
| `spike/b14-d` | **a3d9f5b** | **RESERVATIONS, NOT LANDED.** |
| `spike/b15-demo-seed` | **5046e25** | **Demo-only, NOT landed and must not land:** the walkthrough's "today" fix plus `scripts/demo/role-logins.ts`. It is the demo worktree's HEAD, not a branch to merge into the line. |
| `spike/b13-guide-seed-2` | 2740c13 | The demo seed (guide extras, Plot 19). The demo worktree merges it. |
| `spike/b15-tz`, `spike/b15-person`, `spike/b15-m14`, `spike/b15-names` | 0856e05, 6ef886f, dceb811, 3cedd91 | All landed. |

**sukaan-web** (clone behind `C:\dev\sukaan-wt\b12-web`; landing worktree `C:\dev\sukaan-wt\b13-land-web`):

| Branch | Tip | State |
|---|---|---|
| `phase-0/screens` | **27f8984** | THE WEB LINE. Holds the Sukaan branding, sidebar rounds 1 and 2, R9-30, the country/phone field and map picker (unwired), the owner menu, Record Deposit, and the handover "Give the buyer an owner login". |
| `spike/b14-hweb` | **2719bec** | **NOT LANDED.** It hides the manager's "Send SMS" (2 PM files) and changes the catalogue and guide wording (docs commit 68aa323 already landed). Its build and harness run were reaped. It needs the guard allowlist for `app/dashboard/admin/notifications/page.tsx` and `app/dashboard/building_manager/notifications/send-sms/page.tsx`, plus one build and compare. |
| `spike/b14-nav2`, `spike/b14-c`, `spike/b15-ownernav`, `spike/b15-person-web` | 802f54e, 0e808f0, 85cc91b, b26d729 | All landed. |

## 4. RESERVATIONS: the one big unlanded piece
- **Branch:** sukaan-api `spike/b14-d` @ **a3d9f5b**, worktree `C:\dev\sukaan-wt\b14-d`, scripts in `C:\dev\sukaan-wt\.b14-d-scripts\` (`batch1.sh`, `batch2.sh <static|char|vitest|mongo|gm|all>`, `batch3.sh --part=1/3..3/3`, `merge-fixture.py`, `mongo-up.sh`). The builder already switched batch2 and gm-run to the timezone hook `scripts/b15-tz-hook.ts`.
- **What it contains:** the R10-R1..R7 defaults:
  - a move-in date (holdFrom) with overlap refusal;
  - a native partial unique index, one HELD reservation per Unit;
  - a per-Unit guard document `pm_unit_letting_guards`, written by every let or reserve transaction, which closes the reservation-vs-lease race;
  - "Convert to lease": the holding deposit becomes a non-cash payment on the lease's deposit invoice (Dr 2070 / Cr Rent Receivable);
  - forfeit to a pooled 2080 "Forfeited Holding Deposits, owed to owners";
  - the lease minimum in whole months only;
  - the describers registered.

  The ledger review and two re-reviews are ACCEPTED WITH FINDINGS. Named, unfixed:
  - F3: conversion refuses without a deposit invoice, "Issue the lease's deposit invoice first, then convert". This is an owner question.
  - F4: there is no reversing document.
  - F5: holding-deposit cash is not in the collected reports.
  - RR1: an inactive reserving Person still counts as a party.
- **What passes on the branch ALONE** (last builder run, at earlier tips; the reaper cut its later runs short):
  - tsc 0 at a3d9f5b (the builder ran tsc only);
  - architecture 139/139;
  - PM route characterisation 437 routes, 0 differ (then +2: convert and forfeit).

  Its full vitest, live mongo, golden master and batch3 have **never completed on a3d9f5b**.
- **The failing state when combined** (orchestrator's foreground run on `spike/b15-int` @ 99c86f0 = the line 0856e05 + names + person + M14 + spike/b14-d; mongod 27255):
  - **tsc 0; npm test 1813 passed, 0 failed** once the route fixture had the 4 person routes appended.
  - **Live mongo: 12 failed, 166 passed.** 2 of the 12 were the M14 fixture, since fixed in dceb811; re-run it to confirm they now pass. **The 10 reservation failures,** all in `src/areas/pm/reservation/reservation.service.mongo.test.ts`, "the PM Reservation service on a real mongod":
    1. received then refunded: the deposit is a liability while held …
    2. two concurrent refunds of one reservation: one wins on real MongoDB …
    3. the real Lease writer: a live hold refuses another person's lease …
    4. two reservations of one Unit at the same instant: the index lets one …
    5. the real Lease writer's update path: another person's PENDING lease …
    6. R10-R3: a reservation and an overlapping lease raced five times …
    7. R10-R4/R5: Convert to lease on real MongoDB: one non-cash Payment …
    8. R10-R4/R5: two concurrent conversions of one reservation: one wins …
    9. ledger review F2: a conversion racing a termination of its Lease …
    10. R10-R6: forfeit on real MongoDB: Dr 2070 / Cr Forfeited Holding Deposits …

    These ran at 17184b9/7360066, which includes a3d9f5b. Every reservation mongo case failed, so suspect a shared set-up cause (e.g. the Books Start Date the timezone change now refuses as a "non-label start": the deal suite and the M14 suite both hit set-up problems after 0856e05), not ten logic bugs. Run that one file alone first.
  - **Golden master (with the hook `scripts/b15-tz-hook.ts`): 14/31 identical, 17 differ.** The expected result is 28/31, the 3 declared booksStartDate files. The 17:
    - 00-setup/actions.json
    - 01-invoice-generation/bulk-preview.json
    - 01-invoice-generation/invoice-delete-m9-probe.json
    - 01-invoice-generation/invoice-details-2025-03.json
    - 01-invoice-generation/invoice-list-2025-03.json
    - 01-invoice-generation/manual-invoice.json
    - 02-payment-allocation/invoices-after.json
    - 02-payment-allocation/owner-invoices-2025-03.json
    - 02-payment-allocation/payments.json
    - 02-payment-allocation/transcript.json
    - 03-owner-statement/owner-khadija-ledger.json
    - 04-trial-balance/books-health-check.json *(declared)*
    - 04-trial-balance/trial-balance-2025-02-28.json *(declared)*
    - 04-trial-balance/trial-balance-2025-03-31.json *(declared)*
    - 05-unit-and-owner-screens/owner-profiles-stored-occupancy.json
    - 05-unit-and-owner-screens/units-and-owner-units.json
    - manifest.json
  - **The theory, half-proven:** the guard document `pm_unit_letting_guards` takes the Unit's id as its own `_id`. The golden master's id normaliser names an id after the FIRST collection it meets it in, so lease lines now show `"unitId": "pm_unit_letting_guards#1"` where the baseline had `"Unit#41"`. That was seen directly in 00-setup/actions.json. Mapping only the two seen labels back did NOT make every file equal, so either the renumbering cascades (every later label shifts), or there is a real behaviour change in invoices and trial balances. **Unproven.** Next steps:
    - (a) give the guard document its own `_id`, with unitId as an indexed field, and re-run the golden master; or
    - (b) teach the normaliser to prefer the Unit collection.

    Option (a) is cleaner: then the golden master must come back 28/31. It needs a ledger re-look, because the guard is part of the race fix.
  - The combined outputs were overwritten by later runs; re-create them by re-running §6's integration on 99c86f0.

## 5. Part-way work when the session ended
- **Nothing is running.** The demo is stopped and the slot is free. No agent is mid-task.
- **Reservations:** see §4. The next action is the single mongo file, then the guard `_id`.
- **The manager SMS web (`spike/b14-hweb`):** code done, gates reaped (§3).
- **The B Person slice:** landed. Existing defect, NOT fixed: deleting an owner soft-deletes a Person shared with a sale or tenant profile (`person.service.ts:140-146` via `OwnerController.ts:444`). B's new path refuses it (`OWNER_LOGIN_OF_EXISTING_PERSON`).
- **Timezone named findings:**
  - F4: the proof is Mogadishu-only.
  - F6: the zone lock is check-then-write, not atomic; it needs a per-Company guard.
  - F7: `booksStartDate` is 00:00Z in one endpoint and 21:00Z in another.
  - F8.
  - R1, R2, R3 (tz-ledger-review.md).
- **Run-book items:**
  - The Books Start re-label script must run before the timezone code meets any database with old 21:00Z starts; otherwise the books refuse with "Contact support".
  - The M14 index cannot be built on a database that already has duplicate charges since the shared cutoff (M14 review F4).
  - The deploy month needs one manual "Run now" of auto-invoice (M13).
- **Open M14 findings:** F3 (exact-start index only), F5 (posting after the transaction), F6, F8; and an older flaw, that a retried `updateInvoice` can lose a concurrent Payment.
- **RUN-DECISIONS E-6** ("periods are whole UTC days") is overridden by the owner and the timezone landing. **The doc itself is NOT yet amended.**
- **Owner's sheet open items:**
  - the footer phone, e-mail and address are "[… to be supplied]";
  - the plan numbers;
  - the logo reads "SUKAAN PRORPERTY L.L.C";
  - the five-unit cause on the live site;
  - "Total Apartments" on the admin dashboard tile;
  - U1, U2, U3.
- **Not built, waiting for owner answers:** A (one owner per building, company-owned flag, moving a building); B beyond its first slice; F (platform credentials). Also C wiring (the country field and the map picker into the PM forms; the pin zoom rule R10-R14 before the title chain) and D's screens.

## 6. The run slot (one heavy job at a time; the machine has 8 GB)
- **The lock** is a directory: `C:\dev\sukaan-wt\.b13-run-slot`.
  - Take it: `until mkdir /c/dev/sukaan-wt/.b13-run-slot 2>/dev/null; do sleep 5; done; trap 'rmdir /c/dev/sukaan-wt/.b13-run-slot' EXIT`.
  - **Heavy (needs the slot):** mongod, the API, next build or dev, puppeteer, a node_modules copy (robocopy), the golden master, live mongo suites, full vitest.
  - **Light (no slot):** tsc on a file, reading, git.
- **Handing it over:** the orchestrator tells one builder "your turn". Builders reply "READY FOR SLOT <tip>" and wait. Never remove the directory unless you created it, or you have proven that no process holds it (last night, a reaped run left it stale twice).
- **The low-memory reaper** stops BACKGROUND shell commands when memory is short. It cut off about 5 runs last night, and the setting that disables it (`CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1`) works only when Claude Code itself starts with it. **What worked:** the orchestrator runs heavy steps in the FOREGROUND, each under 10 minutes. A reaped run can leave orphan children and mongod alive: check with `tasklist` and `netstat`, and kill only what you identify.
- **Scripts that take the slot themselves:**
  - `.b14-d-scripts/batch*.sh`
  - `.b15-tz-scripts/run-gates.sh <compile|full|mongo-gm>`
  - `.b15-m14-scripts/stage-all.sh`
  - `.b15-person-scripts/stage-api.sh` and `stage-web-demo.sh`
  - `.b14-h-scripts/stage-all.sh`
  - `.b14-owner-demo/run.sh` (the demo; holds the slot while running)

  `.b15-int-scripts/run-gates.sh` is the integration copy with the slot-taking removed: hold the slot yourself. Port 27255, dbpath `.mongo-b15-int`, worktree `C:\dev\sukaan-wt\b15-int` (currently on `spike/b15-int2`).
- **The golden master MUST use the hook `scripts/b15-tz-hook.ts` now** (GM_BEFORE_EXERCISE). The expected result on the line is 28/31, the 3 declared booksStartDate files (21:00Z to 00:00Z). The old hook `scripts/phase0-through-step9-with-8.ts` gives a refusal now. **Never set MSYS_NO_PATHCONV=1 on a golden-master run:** it turns /c/dev into C:\c\dev; use it only on robocopy lines.

## 7. The demo
- **API worktree** `C:\dev\sukaan-wt\b14-hweb-api`: HEAD 5046e25 (= `spike/b15-demo-seed`), the line plus the guide seed plus the demo fixes. Before a demo on new code, run `git merge origin/phase-0/boundaries` there.
- **Web worktree** `C:\dev\sukaan-wt\b13-land-web`, on local `phase-0/screens` = 27f8984. `run.sh` rebuilds it.
- **Ports:** mongod 27215, API 4215, web 3215, dbpath `C:\dev\sukaan-wt\.mongo-owner-demo`.
- **Start** (reset, guide-extras, guide-messages, role-logins, web build, API start, walkthrough; about 8 minutes; foreground): `timeout 580 bash /c/dev/sukaan-wt/.b14-owner-demo/run.sh`. Then open http://localhost:3215.
- **Stop:** `bash /c/dev/sukaan-wt/.b14-owner-demo/stop.sh`. It kills the processes on 3215, 4215 and 27215 and frees the slot.
- **Reset only:** reset is part of run.sh. Reset alone is `npm run demo:reset`, with `DEMO_MONGO_PORT=27215 DEMO_API_PORT=4215 DEMO_WEB_PORT=3215 DEMO_MONGO_DBPATH='C:\dev\sukaan-wt\.mongo-owner-demo' CORS_ORIGIN=http://localhost:3215` in the API worktree.
- **Sign-in check:** `node C:\dev\sukaan-wt\.b14-owner-demo\signin.cjs` (admin and owner; screenshots in that folder) and `check-deposit.cjs`.
- **Logins** (password `12345678`):
  - ahmed@gmail.com
  - yusuf.admin@hamarhomes.test
  - platform.staff@sukaan.test
  - hassan.manager@hamarhomes.test
  - abdirahman.owner@hamarhomes.test
  - hodan.tenant@hamarhomes.test
  - sucaad.buyer@hamarhomes.test
  - warsan.water@hamarhomes.test (UTILITY_ADMIN; added by role-logins.ts)
- **Known demo trap:**
  - The seed's `demoCalendar` uses the UTC month (`src/prisma/demo-company.ts:98-100`). On the first day of a month, re-seeding between 00:00 and 03:00 Mogadishu builds the wrong month.
  - The walkthrough's "today" was fixed in 5046e25.
  - **Always check the seeded business dates** (e.g. `sales_title_holds.resolvedOn`, the new `Ownership.startDate`) against today's Mogadishu date after a re-seed.

## 8. Expensive-to-rediscover facts
- **The web guard** (`npm run guard`, `harness/allowlist.json`):
  - The guard is protected; only the orchestrator edits it.
  - Accepted groups: "Brief 13: the modules' own screens" (17 files) and "Brief 14: the owner's sidebar restructure and the Service rename" (61 files, overriding Appendix B A.1 for SidebarRoutes and managerRoutes).
  - Add each newly allowed path with its reason at landing.
- **The harness baseline is day-bound:** re-seed on the day you compare. Fresh-seed record ids and the email-template port always differ: that is noise.
- **The PM route characterisation fixture** is `src/routes/admin/__fixtures__/pm-routes-at-b12-integration.json`. Append new routes only, with `merge-fixture.py`; edit its two paths (the `fx` and `now_p` lines) with Python, not sed, because the backslashes defeat sed. It refuses if an existing entry differs. At a7a1a5f it has 434 entries.
- **The sales "seller" and the owner Person:** the handover refuses `BUYER_HAS_NO_OWNER_LOGIN` unless the buyer's Person has an owner login. Since B, the admin can create one from the handover dialog.
- **SkyProperty strings:** none remain in user-visible API text. 63 "utility" strings remain in the API: account names and journal texts are DATA recorded by the golden master and must not be renamed (owner, U3). The four fixture-pinned "utility" refusals are U2.
- **A builder's report** is uncommitted, in `docs/briefs/b1x/`. Its 15-line reply carries the numbers; the progress log carries the summary.
