# Ticket 81 — the live-bill guard, made to guard (6 Dec 2026)

Every run here used a private single-node replica set on `127.0.0.1:27481` (dbpath under
`C:/dev/t81-dbs`, deleted at the end). Nothing ran against production, and the shared fixture on
27017 was not touched. Verdicts come from the `.exit` files and the vitest JSON reporter files.

| step | file | exit | what it shows |
|---|---|---|---|
| 0 control | `step0-control-original-helper-with-isDeleted.{json,exit}` | **0** (10/10) | main's test file, helper still planting `isDeleted: false` by hand: green |
| 1 RED | `step1-realistic-helper-RED.{json,exit,txt}` | **1** (4 failed / 6 passed) | the helper planting what Prisma writes (no `isDeleted`), code unchanged: the PLANTED second live bill is **accepted**, `countLiveBillDuplicates` returns `[]` over a real duplicate, the up script's refusal finds 0 |
| 2 OLD counter | `step2-OLD-counter.{json,exit}` | **0** | two bills created through `prisma.utilityBill.create` for one unit and period; the code's counter at commit `246ad2c6` reports 0 duplicate groups (truth: 1). Neither stored document carries an `isDeleted` key |
| 2 NEW counter | `step2-NEW-counter.{json,exit}` | **1** | the same script after the fix: 1 group, count 2 |
| 4 suite GREEN | `step4-utility-mongo-suite-GREEN.{json,exit}` | **0** (11/11) | the whole utility-area mongo suite after the fix, with a new 11th case that writes through Prisma |
| 4b | `step4b-new-suite-on-OLD-code-RED.{json,exit}` | **1** (5 failed) | the new suite against the OLD `bill-index.ts`: the new Prisma case fails too, so it bites |
| 7 gate before | `step7-gate-BEFORE-registration-update.{json,exit}` | **1** | the partial-filter gate, `bill-index.ts` registered with `isDeleted` |
| 7 gate after | `step7-gate-GREEN.{json,exit}` | **0** | registered with `isVoided`; 5 sites, 6 fields, 0 absent |
| F19 | `measure-legacy-bills-without-isvoided.{json,exit}` | **1** | the brief's premise that the up script backfills `isVoided` on legacy documents is FALSE for documents with no `isVoided` key: two legacy live bills for one unit and period are counted 0 before and after `utilityBillIndexUp({ countOnly: true })`, and none gains the key. `BROKEN-81-CAUSES.md` §11 F19 |
| probe | `probe-new-spec-over-an-existing-OLD-index.json` | — | on a database that already holds the OLD index, the corrected `createIndexes` fails with **86 IndexKeySpecsConflict** |

Script for step 2: `apps/api/scripts/m2/measure-live-bill-counter-on-prisma-shaped-duplicate.ts` —
its exit code is the number of duplicate groups the code's own counter reports.

**Timeouts.** Steps 0, 1, 2 and 4b ran with `--testTimeout=60000`. Without it, the first
`createIndexes` through a cold Prisma engine took 4.7–5.0 s and timed out at vitest's 5 s default
at random, and because the cases share one database in order, a timeout cascaded into unrelated
failures later in the file. The suite file now sets `{ timeout: 60_000 }` itself, and step 4 ran
**without** the flag.

**What the probe means for production.** If production already holds the old index, the up script
now (a) counts duplicates correctly and refuses if there are any, and (b) if there are none, fails
LOUDLY at `createIndexes` with IndexKeySpecsConflict rather than silently keeping the empty-set
index. Rebuilding means `dropOneLiveBillPerUnitPeriodIndex` (`apps/api/src/areas/utility/bill-index.ts`;
there is no down script under `apps/api/scripts/`, despite the test case's name) and then
`apps/api/scripts/utility-bill-index-up.ts` — only after the owner has seen the count.
