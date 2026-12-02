# Ticket 60: the m2-inventory lane re-run on the merged tree, 2 December 2026

**Verdict: exit 0.** Merged tree `origin/main` `8f8a8b50` (tickets 53, 54, 55, 57, 59 all landed). Comparator run 1 and run 2 each give PASS and exit 0, and the report and exit code agree on both. The reads wrote nothing to either database (`reads-wrote-nothing.txt`). Result: **18 of 18 routes, 96 requests, 0 status disagreements, 0 5xx** (`route-summary.txt`).

## What changed, and why

| step | artifact | result |
|---|---|---|
| first contact, from nothing, nothing retired | `first-contact/` (`retake-verdict.log`, `first-contact-FAIL-comparator-report-run1.json`) | FAIL, exit 1: **24 stale classes, 465 undeclared** |
| the 24 stale classes retired by hand, exactly the judge's list | `first-contact/classes-stale-retired.txt` | 16 isSet 500 classes on `items` and `items/:itemId` (admin and manager). Ticket 59, PR #41, fixed `units-of-measure.service.ts`. Plus 8 `legacyId` classes: ticket 55's shim omits `legacy_id` |
| the 465 undeclared differences | `first-contact/derived-rules.txt`, `derived-rules.err` | All of them are id spellings on the 4 routes that used to 500. `derive-resolve-id-rules.mjs` gives **68 (route, pointer) groups = 68 resolve-id rules**: every PostgreSQL value resolves through `legacy_id` to the row MongoDB names, with nothing left over and nothing extra. They are added to `rules-m2-inventory.ts` (54 → 122) |
| the re-run from nothing (fresh dbpath, fresh PostgreSQL database) | this directory | PASS ×2, exit 0 |

Three `difference-reasons-inventory.json` rules are deleted along with their classes: the `legacy_id` rule and the two isSet rules. Four classes remain, all on `items/:itemId/history` (`/data/rows/[]/id` is a composite `KIND:<id>`; `/data/rows/[]/sourceId` is polymorphic). They matched unchanged.

**Money:** this is the first time the items bodies were compared. They hold the stock batches' `totalCost`/`costPerUnit` and usages' `totalCost`, compared exactly with no epsilon, and no money difference appeared.

**Routes entering COVERED:** `admin/inventory/items`, `admin/inventory/items/:itemId`, `manager/inventory/items`, `manager/inventory/items/:itemId` (cause A2 of BROKEN-81-CAUSES.md).

## Resources (this ticket's own, nothing shared written)

mongod 27441 (replica set `rrwinv`), dbpaths `C:/dev/m2-rrw-inv-a1-mongo` (first contact) and `C:/dev/m2-rrw-inv-a2-mongo` (the PASS run), PostgreSQL `rrw_inv_a1_pg` / `rrw_inv_a2_pg`, harness 4841/4842. The scripts that ran are the committed `retake-inventory.sh` with only those resource lines renamed (`as-run/`, produced by `as-run/make-as-run-copy.sh`). The harness logs, both sides, are in `serve/`.
