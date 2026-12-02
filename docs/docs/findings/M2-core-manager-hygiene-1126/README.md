# M2 `m2-core-manager` - declaration hygiene, 26 Nov 2026

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-core-manager-hygiene-run1-comparator-report.json`, `m2-core-manager-hygiene-run2-comparator-report.json`,
and the control `before-the-fix-old-declarations-FAIL-comparator-report.json`.

**27 of 27 read routes compared, 0 UNREACHED, verdict PASS twice (exit 0 and the report's `verdict`
field agreeing). PASS means every difference is declared by name and content. 23 of the 27 are
DECLARED and go to a reviewer.**

| | routes |
|---|---|
| identical, both sides 200 with records (reviewer-free) | **3** - `manager/owners`, `owners/:ownerId/summary`, `owners/:ownerId/units` |
| identical, matched error only | 0 |
| identical, never a record on either side | 1 - `manager/units/:unitId/fee-settings`: 38 requests 500 on BOTH sides, 4 requests 200 and empty |
| declared -> reviewer | **23** |
| of which MongoDB 200 / PostgreSQL 500 on `isSet` | **2** - `manager/buildings/:buildingId/report`, `manager/units-of-measure` |
| UNREACHED | 0 |

(`probe-identical-bodies.json`: every request of every identical route re-issued as its manager;
the statuses it got equal the judged pass's on all 72.)

## What the FAIL was

Three `(order)` classes on the owner reads whose membership had moved: recorded 2, 2, 1 members
(khadija.owner only), found 4, 4, 2 (abdirahman.owner too). The 06:18 control recovered the recorded
members and showed the plan and the data had not moved. The declaration named one owner and the
class it matches holds two.

## What was changed, and only this

`scripts/m2/expected-differences-core-manager.json`, those three classes: `reason` restated to name
both owners and to say what the declaration does NOT claim, `cause` named, `membersSha`/`members`
re-pinned to what was found. **No keyPattern changed, no class added or removed, the other 44
classes byte-identical.** Before re-pinning, the run FAILed on exactly these three and nothing else
(`before-the-fix-...`), with the same three `foundSha` the 05:18 and 06:18 runs returned - a third
PostgreSQL database built from empty.

**The cause is measured per member, not asserted.** `scripts/m2/prove-order-is-a-tie.mjs` reads all
10 members out of the report and passes only if left and right hold the same rows and BOTH are
non-increasing in `startDate`: `prove-order-is-a-tie.json`, PASS exit 0, 10 of 10 "only tied rows
moved". Its negative control (one 2026-11-01 row moved below a 2025-08-01 row) is FAIL exit 1.

## What a reviewer should disagree with, if anything

- **Which tied rows swap is not a property of the two systems.** abdirahman.owner's sixteen fully
  tied rows agreed on 25 Nov and have not in three builds since. Nobody has explained what was
  different on 25 Nov. The pin holds for what the current migration produces and can move on a
  rebuild with no code change; the declaration says so in its own reason.
- One of the three routes is the owner ledger. What differs there is the order of `ownerships`, not
  an amount: `money.comparedExactly` true, `epsilonUsed` false.
- `fee-settings` answers 500 on BOTH sides for 38 of 42 requests. It is "identical" and it is not an
  answer. Not investigated here.

## Not changed

`isSet` is not fixed here (branch `m2-isset-translation`). Nothing was widened: the three
keyPatterns are the ones the lane recorded.

## Resources (all new)

mongod 27233 rs `m2hyg`, MongoDB db `m2_core_manager_mongo_hyg`; PostgreSQL db
`m2_core_manager_pg_hyg1126` from empty; harness 4761/4762. Migration by the lane's own
`run-core-manager.sh`: exit 0, run 1 = run 2, `measure-run2.txt` sorted byte-identical to 05:18's.
