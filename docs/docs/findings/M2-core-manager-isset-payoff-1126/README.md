# M2 `m2-core-manager` - the payoff of the `isSet` translation, 26 Nov 2026

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-core-manager-isset-run1-comparator-report.json`, `m2-core-manager-isset-run2-comparator-report.json`,
and the first-contact control `first-contact-old-declarations-FAIL-comparator-report.json`.

`m2-isset-translation` (`0d33822a`) merged; PostgreSQL rebuilt from empty, migrated twice by the lane's own
`run-core-manager.sh` (exit 0, run 1 = run 2, `measure-run2.txt` sorted byte-identical to the hygiene lane's).
Each judged run has its own database, cloned by `CREATE DATABASE ... TEMPLATE` from the one built from empty.

**Verdict: PASS twice - exit 0 and the report's `verdict` field both read and agreeing, the same 1,027
differences by key and content in both runs. 27 of 27 compared, 0 UNREACHED. PASS means every difference is
declared; 22 routes are still declared and go to a reviewer.**

## The two routes that answered 500 on PostgreSQL until today

| route | status | result |
|---|---|---|
| `manager/buildings/:buildingId/report` (3 requests, 2 managers, 3 buildings) | 200 / 200 | **IDENTICAL, with an answer on both sides** |
| `manager/units-of-measure` (2 requests) | 200 / **500** | still `isSet`; the old declaration is still valid |

**1 of 2 answers identically.** Identical routes: 4 -> 5 (reviewer-free with records: 3 -> 4).

### The building report - `probe-both-sides.txt`, `bodies/`

Re-issued to both sides as the manager after the judged passes. The body is an object of KPIs with no list in
it, so "records" is the wrong word: 25 numeric leaves per request, non-zero on both sides, **every one equal**.

Classified by hand, this route, by pointer:

- **computed money, in no column (4):** `/data/metrics/outstanding`, `overdueAmount`, `rentCollectedMTD`,
  `rentExpectedMTD` - 1780.2 / 6500.2 / 27180.8 / 28961 for Hodan Towers, the same on both sides, exactly.
  **The lane's money map tags 0 of the 4** (its 8 pointers are all column money).
- **rates, not amounts (2):** `collectionRateMTD`, `occupancyRate`.
- **not money (19):** `floors` twice, unit / lease / user / maintenance counts and their breakdowns,
  `overdueCount`.

Three of the four money figures are month-to-date: they depend on the day the request is made. Both sides were
asked seconds apart and agree; nothing is pinned, because nothing is declared.

The first pass after the merge showed two differences per request, `/data/building/id` and `/data/branch/id` -
ids this route had never shown. Two `resolve-id` rules (model `Building`, read from the data) were added and
both resolve. The four `isSet` classes of this route went stale, as their reason said they would, and are removed.

### `units-of-measure` - 4 classes kept, not removed

`Unknown argument 'isSet'` from `baseUnitNotSet` at `services/stock/units-of-measure.service.ts:56`, used in
`mapLegacyItemUnits` at `:95`: written inline, never calling the helpers, one of the two inline sites the
translation named as remaining. The four classes still match member for member; removing them would have
turned a true declaration into an undeclared difference. Their reason is extended to say so. So this lane
removed 4 classes, not 8.

## Checksums

No measured table moved during either judged pass (`measure-after-comparator-run{1,2}.txt` = `measure-run2.txt`,
28 tables). No plant was run today, and no money column of this route's tables was checked against the source
bit for bit (the financial-admin lane found one stored balance that differs in its last bit while both bodies
agree).

## Resources

mongod 27234 replica set `m2pay`, db `m2_core_manager_mongo_isset`; PostgreSQL `m2_core_manager_pg_isset1126`
(from empty, never served) and clones `_r0`, `_r1`, `_r2`, `_probe`; harness 4771/4772.
