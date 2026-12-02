# Ticket 60: the m2-associations lane re-run on the merged tree, 2 December 2026

**Verdict: exit 0.** Merged tree `origin/main` `8f8a8b50`. Comparator run 1 and run 2 each give PASS and exit 0, and the report and exit code agree on both. The two runs are stable: 93 comparisons each, and the 23 differences are identical by key and content sha. The money tables pass both arms: 15 models and 5,881 numeric values compared exactly. The red arm, with declarations withheld, fails on the one known value, and the green arm passes with it declared. Result: **16 of 16 routes, 93 requests, 0 status disagreements, 0 5xx** (`route-summary.txt`).

## What changed, and why

| step | artifact | result |
|---|---|---|
| retired BEFORE the first contact, on the ticket-54 handoff (PR #42), **not named by the judge** | the expected and reasons diffs in this commit | **16 classes**: statement, owners/:personId/statement, reconciliations and reconciliations/unresolved, each × `/(http status)`, `/data`, `/error`, `/success`. Also the `objectid-shape-refusal-on-postgresql` reason |
| first contact, from nothing | `first-contact/` (`retake-verdict.log`, `first-contact-FAIL-comparator-report-run1.json`) | FAIL, exit 1: **5 stale classes, 150 undeclared**. All 16 routes were already status-clean |
| the 5 stale classes retired, exactly the judge's list | `first-contact/classes-stale-retired.txt` | 5 `legacyId` classes (budgets, levies, levy-exclusions, levy-payments ×2): ticket 55's shim omits `legacy_id`. The `legacy-id-field-added-by-the-migration` reason is deleted |
| the 150 undeclared | `first-contact/derived-rules.txt`, `derived-rules.err` | 149 are id spellings on the three routes ticket 54 opened: **17 resolve-id rules** (`rules-m2-associations.ts`, 61 → 78). 1 is `reconciliations /data/#/bookRef` = `assoc:<associationId>`. That is a composite string, not an id column, so it is **declared** as one class with its own hand-written reason (`book-reference-embeds-the-association-id`). Not money. `declare-differences.mjs --check` exits 0 |
| the re-run from nothing | this directory | PASS ×2, exit 0 |

**Who named what:** the judge's `classesStale` named only the **5** legacyId classes. The **16** ticket-54 records were removed beforehand, on PR #42's handoff, and no judge named them stale. That is harmless, because removal only makes the judge stricter: all four routes then measured 200/200, with every difference resolved or declared. The wording here must not suggest the judge named all 21.

The 9 `(order)` classes (`order-by-an-id`) matched unchanged. They are orders that end on an id, so they are not ticket 58 tie classes. No new order class was declared.

**Money:** the statement bodies hold levy amounts, arrears, shortfalls and payment allocations. They were compared exactly for the first time on PostgreSQL, and no money difference appeared.

**Routes entering COVERED** (cause B of BROKEN-81-CAUSES.md): `admin/associations/:associationId/statement`, `…/owners/:personId/statement`, `…/reconciliations`, `…/reconciliations/unresolved`.

## Resources

mongod 27443 (replica set `rrwasc`). dbpaths `C:/dev/m2-rrw-asc-a1-mongo` and `C:/dev/m2-rrw-asc-a2-mongo`. PostgreSQL `rrw_asc_a1_pg` / `rrw_asc_a2_pg`. Harness 4843/4844. The scripts that ran are the committed `retake-associations.sh` with only the resource lines renamed (`as-run/`). Steps: `mongod replset dropdbs source seeddelta pgdb ddl lane serve compare compare2 moneytables stop`. The lane mongod was shut down after the run (`mongod-stop.txt`). Harness logs for both sides are in `serve/`.
