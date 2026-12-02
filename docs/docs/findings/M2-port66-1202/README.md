# Ticket 66 - the Nov-26 lane harnesses, ported onto main and re-run (2 December 2026)

**Status: PARTIAL.** All eight lanes are ported, plus the m1c driver. **One lane (m2-accounting) has crossed
from nothing.** m2-core-admin reached first contact. The rest are ported but not run, because the machine's
environment failed during the run (see "Stuck").

Every port is keyed on the lane's **own** branch files (branches stack and carry their siblings' files):
accounting `m2-accounting-hygiene-1126` (8044d740), financial-admin `m2-financial-admin-hygiene-1126` (43cb50c4),
financial-manager `m2-financial-manager-retake-0818` (d76831b1), admin-reports `m2-reports-admin` (a4585f77),
reports-manager `m2-reports-manager` (1653688e), hrm-branches `m2-hrm-branches` (dd2d600b), pos `m2-pos` (6627d3de),
core-admin `m2-core-admin-retake-0735` (6002c6a3).

## What "ported" means here

- **Lane definition:** moved out of the branch's `lanes.ts` into `ab-comparator/lane-m2-<lane>.ts`, which is main's
  convention. It is byte-for-byte the branch's block, except `const` became `export const`. core-admin predates
  `lanes.ts`, so a marked adapter is appended below its byte-for-byte file.
- **Rules and declarations:** `rules-*.ts`, `expected-differences-<lane>.json` and `difference-reasons-<lane>.json`
  are copied forward unchanged. There are two marked rule adaptations into main's shapes:
  - reports-manager: `models` became `model: [...]`.
  - financial-manager: `naturalKey` became `by type, byValue, reportOrder, tiesBy [type]`. The handler now orders
    that include (`orderBy type asc`), and main refuses a value sort that does not report order.
- **Mounts:** one block per lane in `postgres-boot/lane-mounts.ts`, using the branch's routers at main's
  re-read paths. The branches' coverage-plant hooks in `serve-aggregate.ts` are not ported, because this ticket
  runs retakes, not plants.
- **Loader:** each lane gets its own copy of its branch's `migrate-core-manager.mjs`, as `migrate-<lane>.mjs`.
  This follows main's precedent (migrate-inventory/-settings, and the fixture-lane.ts note). There are two
  marked changes:
  1. main's ticket-53 Mongo-client line;
  2. an opt-in, measured embedded-id rewrite (`P66_EMBEDDED_IDS`, `embedded-ids-<lane>.json`,
     `measure-embedded-ids-port66.mjs`). This is BROKEN-81-CAUSES F2.

  core-admin and m1c use main's own loaders (`fixture-lane.ts`, and M1c's `ab-comparator/fixture.ts`).
- **Drivers:**
  - `retake-port66-lane.sh` is the exemplar's steps and verdicts, called through per-lane `retake-<lane>.sh`
    wrappers: mongod, replset, dropdbs, source, pgdb, ddl, lane (money gate, load-order gate, two loads,
    in-PostgreSQL measure, cmp, legacy_id coverage), serve, compare, compare2, drift, moneytables (money lanes),
    stop.
  - `retake-core-admin.sh` and `retake-m1c.sh` are the exemplar itself, adapted.
  - core-admin runs **one** comparator pass per from-nothing retake, because its reads write. Measured: a
    second pass hits `UnitEvent mongo=109 postgres=202` and cannot answer.
- **Shared edits:**
  - `render-measure.mjs` gains the branches' `--set`. Its default output was proved unmoved (same sha256).
  - `prove-load-order.mjs` is ported (one blob on every branch).
  - New: `retire-stale-classes.mjs`, which removes exactly a report's `judgement.classesStale` and nothing
    else, and `declare-new-classes-port66.cjs`.
- **Parked in code:** `GET /reports/communication/sms-by-building` (admin and manager) is not mounted
  (`routerParking`) and not planned (`park-routes-port66.ts`). Issue #32.

## Per lane

| lane | ported | stale named (report) | retired | runs | routes entering COVERED |
|---|---|---|---|---|---|
| m2-accounting | yes | 32 (contact-2) + 4 (contact-3); first-contact named 27 under the broken loader, not acted on | 36 | `pass-a`: comparator PASS x2 (exit 0), retake exit 1 on moneytables (the known `Account.balance` BSON ulp; m2-associations' declaration copied forward, then re-checked PASS); **`pass-b`: retake exit 0**, comparator PASS x2, stability identical (210 comparisons, 188 declared), drift none, money tables PASS (53 models, 10,873 values) | **+15** (377 -> 392 at `894fc8fb`); all 27 routes status-clean, none 5xx |
| m2-core-admin | yes | 49 (first-contact) | 49 | first-contact FAIL (63 undeclared, all id spellings on the routes ticket 54 repaired -> 13 derived resolve-id rules); pass-a FAIL, an order flake on `/buildings/:buildingId /data/units` (M1c's own no-orderBy rule copied); pass-a retry stopped by the fixture outage, then by the Docker hang | 0 (no PASS) |
| m2-financial-admin | yes | - | - | not run (environment) | 0 |
| m2-financial-manager | yes | - | - | not run | 0 |
| m2-admin-reports | yes (sms-by-building parked, #32) | - | - | not run | 0 |
| m2-reports-manager | yes (sms-by-building parked, #32) | - | - | not run | 0 |
| m2-hrm-branches | yes | - | - | not run | 0 |
| m2-pos | yes | - | - | not run | 0 |
| m1c (from-nothing driver) | `retake-m1c.sh` written | - | - | not run: its 5 location classes' staleness is **still unmeasured** | 0 |
| m2-core-manager re-run | (already on main) | - | - | not run | 0 |

`buildings/:buildingId/businesses` and `units/:unitId/reservations/links` are carried by the ported
m2-core-admin lane. Its first contact compared both: they answer 200/200, and their ids resolved under the
derived rules. They do not enter COVERED until core-admin has a PASS.

Second defects are appended to `BROKEN-81-CAUSES.md` section 3, dated:
- **F1:** Float sums in an engine-dependent order. Four accounting chart totals differ by 3, 2, 1 and 1 ulps (measured; first written as "one ulp", corrected on review); they are
  declared at the leaf pointers.
- **F2:** ids embedded in string keys (`uniqueKey`, `postingKey`). This is a migration finding for the import.

## Coverage gate

`node scripts/coverage-across-refs.mjs`:
- baseline before this ticket: COVERED **377**;
- after the accounting pass-b commit: **392** at `894fc8fb`;
- final: see the line below, re-measured at this branch's head.

Final, re-measured at `6c178a7d` (this branch, all refs): `COVERED (identical + owner-ruled - held): 392`, with the gate exiting 0.

## Parked routes

- `GET /api/v1/admin/reports/communication/sms-by-building` and `GET /api/v1/manager/reports/communication/sms-by-building`:
  cause E. MongoDB itself answers 500. Parked on **issue #32**: not mounted, not planned, not declared.
- The 4 agreed-5xx routes await **issue #33** and were left untouched:
  - `global/company/analytics` and `global/company/analytics/:id`, carried by m2-core-admin;
  - `manager/units/:unitId/fee-settings` and `manager/units/:unitId/assignment`, carried by m2-core-manager.

## Stuck

1. **The shared fixture mongod died.** The Windows service `MongoDB` on 27017 (`sukaan_b23_test`) terminated
   unexpectedly at 16:46:29 (System event 7034), with C: at about 98 MB free.
   - This ticket's own set-aside dbpaths were about 2.1 GB of that disk use. They have been removed, and so has
     every other dbpath of this ticket.
   - The service cannot be started without elevation (`Start-Service`: "Cannot open MongoDB service").
   - As a read-only workaround, its stopped dbpath was copied and served on 27452 (`P66_SOURCE_MONGO_URI`). Its
     counts were re-verified as equal to the accounting pass-b source copy (53 of 53; `fixture-copy.verify.txt`).
     The copy has since been removed to give the disk back.
   - **Someone with admin rights needs to restart the service.**
2. **The Docker Desktop backend is hung.** `docker exec`/`docker cp` and `docker version` do not return, while
   PostgreSQL on 5432 still answers directly. Every driver's pgdb and measure steps go through `docker exec`,
   so no lane can run until Docker is restarted.
   - core-admin `pass-a` is the run that hung, at pgdb.
   - This ticket's scratch databases were dropped over a direct connection; none remain.
3. **Remaining work, in order, once 1 and 2 are cleared:** core-admin pass-a/pass-b, m1c, financial-admin,
   financial-manager, reports-manager, admin-reports, hrm-branches, pos, core-manager. Run each with
   `bash apps/api/scripts/m2/retake-<lane>.sh <outdir>`. Retire only on a report's `classesStale`
   (`retire-stale-classes.mjs`). Derive id rules with `derive-resolve-id-rules.mjs`.

## Landing as a PARTIAL, and the follow-up contract

PR #47's review verdict: **land with fixes, as a PARTIAL**. That means accounting's +15 and the ported harnesses.
The remaining runs go in a follow-up PR, under this contract (the reviewer's per-lane instructions):

1. **Boot first.** Each unrun lane (core-admin, m1c, financial-admin, financial-manager, admin-reports,
   reports-manager, hrm-branches, pos, and the core-manager re-run) BOOTS before any comparator runs:
   `mongod -> serve -> stop`. The route table and a BOOT-EXIT-CODE log are committed per lane, following the
   auth-audit precedent.
2. **Tee every verdict.** Every retake's verdict lines and its exit code are teed into its own outdir and
   committed. Nothing is read back from a scratch log.
3. **Held, not COVERED.** If financial-manager's enum-order route appears (an `(order)` difference on the
   `utilityCharges` byValue sort that is enum semantics, not a tie), it goes into `scripts/held-routes.json` in
   the same commit, citing ticket 57. It does not go into COVERED.
4. **A tie rule that never ties fails stale.** A `tiesBy` that never matches a tied group in a run is a stale
   rule, and the run fails on it.
5. **Accounting again.** Accounting ideally gets one more clean from-nothing exit-0 retake in the follow-up.
   Its pass-a exited 1 on moneytables before the copied-forward declaration; pass-b is the only full exit 0.
6. **Harden the embedded-id rewrite** with a named-column guard. It must refuse any column on ADR-056
   amendment 3's verbatim-record list, so a verbatim record can never be rewritten by declaration.

## Review fixes applied (PR #47)

- **CI.** The objectid sweep had 11 unclassified sites in copied text and loaders; each is now classified with
  its own reason in `apps/api/scripts/objectid-sweep/verdicts.json`. `ownership-single-writer.test.ts` now
  admits lane-m2-core-admin.ts's read-only Ownership `find()` by name.
- **Money wording.** The chart differences are 3, 2, 1 and 1 ulps (measured), not one ulp each. The
  declaration still pins exact values; there is no epsilon.
- **postingKey wording.** 7 of the 19 postingKeys in the pass-b comparison keep their source id's MongoDB spelling on both sides,
  because the source table is outside the 53-model set (the loader counts 30 leftUnresolved tokens). The
  review said 6; ticket 66 measured 7 from the pass-b comparator log, and that figure is stated
  (report: `docs/docs/findings/M2-accounting-port66-1202/pass-b/comparator-report-run1.json`).
- **Small fixes.** The real core-admin `pass-a/05-pgdb.log` (the Docker-pipe error) is committed. The loader
  comment now says there are two marked changes. retake-core-admin.sh notes that the second-pass refusal is
  structural (run.ts:453-457), not a committed measurement.

Not merged by this branch's author: the coordinator merges.
