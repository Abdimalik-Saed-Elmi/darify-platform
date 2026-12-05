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

## F19, fixed in the same PR (6 Dec 2026, after the coordinator un-scoped it)

Same private mongod, recreated for this round. Each fix is proven both ways.

| fix | file | exit | what it shows |
|---|---|---|---|
| 1 control | `f19-1-count-only-CONTROL-writes.{json,exit}` | **1** | `--count-only` on the code before: collection sha256 CHANGED (`isVoided set on 1 cancelled bill(s); cleared on 1`) |
| 1 fixed | `f19-1-count-only-FIXED-read-only.{json,exit}` | **0** | same plant, same script, after the fix: sha256 byte-identical; it reports `withoutIsVoided: 2` |
| 2+3 control | `f19-2-legacy-CONTROL.{json,exit}` | **1** | `measure-legacy-bills-count-and-backfill.ts` on the code before: legacy duplicate counted 0, legacy bills left with no key, a second live bill ACCEPTED after "CREATED" |
| 2+3 fixed | `f19-2-legacy-FIXED.{json,exit}` | **0** | counted 1; no false duplicate from a legacy CANCELLED bill; every bill has `isVoided === (status === "CANCELLED")`; second live bill refused E11000. Informational: `isVoided: { $ne: true }` gives 1 FALSE duplicate group on the same plant, which is why the live count reads `status` |
| 4 | `f19-4-down-round-trip.{json,exit}` | **0** | from start "none" and start "previous" the index set is identical after the round trip; the corrected up script meets the previous index with CONFLICT first; a planted wrong way back (`--to none` where `previous` was due) is reported DIFFERENT. Before this PR there was no down script at all |
| 4 CLI | `f19-4-down-cli-without-to.exit` | **2** | `utility-bill-index-down.ts` without `--to` refuses |
| suite | `f19-suite-GREEN.{json,exit}` | **0** (13/13) | the utility mongo suite, no timeout flag, with two new cases: legacy bills, and the down script |
| gate | `f19-gate.{json,exit}` | **0** | the partial-filter gate stays green (the previous definition lives in `scripts/`, outside its walk of `src/`, on purpose) |
