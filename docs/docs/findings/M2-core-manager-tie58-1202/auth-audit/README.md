# Lane 52 (auth-audit) re-run on ticket 58's tree: `/auth/profile` buildingIds ORDER now compared

**Verdict: `RETAKE-AUTH-AUDIT-PASS`, driver exit 0** (`retake-verdict.log`), every step from nothing: mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift moneytables images stop.

- **Why it was run:** ticket 58 changed `rules-m2-auth-audit.ts`. The `/auth/profile` `/data/user/buildingIds` rule now sets `reportOrder: true`, because resolveStaffBuildingIdsForUser is ordered (createdAt, id) and the web takes `buildingIds[0]` as the manager's default building. A rule change is not shipped unrun.
- **Comparator runs 1 and 2:** PASS, exit 0 both (`run/comparator-report-run{1,2}.json`). Stable: 159 comparisons each, 474 declared differences identical by key and content sha (`run/11-stability.txt`).
- **Not stale:** 0 stale normalisation rules, so the reportOrder rule matched.
- **The user-visible case:** 0 differences under `buildingIds` on all 14 profile requests, including hassan.manager's (two buildings, the user that flaked in `M2-auth-audit-1202/buildingids-flake/`). MongoDB and PostgreSQL now return the same default building, in the same order, on both runs.
- **Money tables:** PASS, 13 models, 670 values, 0 different.

Resources: mongod 27433 (replset m2tie58aud; dbpath set aside as `C:/dev/m2-tie58aud-mongo.set-aside-ticket58-1202`), PostgreSQL `m2_tie58aud_pg`, harness 4935/4936, through the driver's new env overrides.
