# Ticket 60: the m2-global-platform lane re-run on the merged tree, 2 December 2026

**Verdict: exit 0.** Merged tree `origin/main` `8f8a8b50`. Comparator run 1 and run 2 each give PASS and exit 0, and the report and exit code agree on both. The two runs are stable: 71 comparisons each, with 5 differences identical by key and content sha. The reads wrote nothing to either side. The money tables PASS: 45 models, 3,827 numeric values compared exactly. Result: **25 of 25 routes, 71 requests, 0 status disagreements, 0 5xx** (`route-summary.txt`).

## What changed, and why

| step | artifact | result |
|---|---|---|
| retired BEFORE the first contact, on the ticket-54 handoff (PR #42), **not named by the judge** | the expected and reasons diffs in this commit | **4 classes**: `global/entitlements/companies/:companyId` × `/(http status)`, `/data`, `/error`, `/success`, plus the `objectid-regex-refuses-a-postgresql-id-ticket-54` reason |
| first contact, from nothing | `first-contact/` | FAIL, exit 1: **0 stale, 20 undeclared**, all of them id spellings on the entitlements route. That route is now reachable and answers 200/200. The deriver proposed 6 resolve-id rules |
| second attempt with the 6 rules | `second-attempt/` | FAIL, exit 1: **4 undeclared**. `/data/#/changes/#/id` came back `UNRESOLVED` because `EntitlementChange` is deliberately absent from this lane's `fixtureModels` (ADR-043's area-register gate, `lane-m2-global-platform.ts:35`). The comparator cannot resolve that model even though the deriver can |
| that one rule removed and the pointer **declared** | `rules-m2-global-platform.ts` (58 → 63 rules), `expected-differences-global-platform.json` (+1 class, 4 members) | The reason (`entitlement-change-id-not-in-the-comparator-fixture`): the sibling pointers `entitlementId`, `companyId` and `actorUserId` resolve to the records MongoDB names, so the change rows are the right rows. Not money. `declare-differences.mjs --check` exits 0 |
| the re-run from nothing | this directory | PASS ×2, exit 0 |

**Who named what:** the judge named **0** stale classes in this lane. The **4** entitlements records were removed beforehand, on PR #42's handoff. That is harmless, because removal only makes the judge stricter, and the route then measured 200/200 with every difference resolved or declared.

**A known stale comment (not touched here):** `lane-m2-global-platform.ts:40-41` still calls global/entitlements "UNREACHED (ticket 54)". It is reached and compared now. Noted for ticket 66's porter.

The ticket-58 tie class `property-owner/dashboard /data/ownerships/(order)` was already declared on main. It matched unchanged across three rebuilds (first contact, second attempt, final). No new tie class was declared.

**Route entering COVERED:** `global/entitlements/companies/:companyId`. Before ticket 54 it was UNREACHED, and this run brings it into the union.

## Resources

mongod 27445 (replica set `rrwglp`). dbpaths `C:/dev/m2-rrw-glp-a{1,2,3}-mongo`. PostgreSQL `rrw_glp_a{1,2,3}_pg`. Harness 4845/4846. The as-run scripts are in `as-run/`: the committed `retake-global-platform.sh` with only the resource lines renamed.
