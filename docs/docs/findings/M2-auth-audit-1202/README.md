# M2 lane `m2-auth-audit` (ticket 52): 11 read routes, 2 December 2026

**Verdict: PASS on both runs, and the two runs agree, re-taken from nothing after the PR #36 review. Every request agrees on status, and no request answers 5xx on either side. Six routes are identical on data. auth/check is reached but reads no database under the harness. Two token routes are reached only on their refusals. Two routes carry declared classes. One of them, global/audit-logs, is HELD out of COVERED on ticket 63, because where NULL sorts on `sortBy=userName` changes which records page 1 shows.**

The committed reports come from a retake from nothing at the review-fix commit: the lane dbpath was removed, then every default step ran. **`retake-verdict.log` ends `RETAKE-EXIT-CODE 0`.** Runs 1 and 2 each exited 0, and each report says `"verdict": "PASS"`. The log records "report verdict PASS and exit code 0 - the two channels agree" for both runs. To recompute, run `bash apps/api/scripts/m2/retake-auth-audit.sh <outdir>` from the monorepo root in Git Bash. The default steps are `mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift moneytables images stop`. The mongod step refuses an existing dbpath (C:/dev/m2-aud-mongo).

## The four numbers

| | count | routes |
|---|---|---|
| routes compared | 11 of 11 | `coverage.unplanned = []`, `coverage.foreign = []`, 159 comparisons per run (`route-summary.txt`) |
| identical, ON DATA | 6 | auth/profile (tried as all 14 logins: GLOBAL_ADMIN, ADMIN, 2 MANAGER with their StaffAssignment buildings, 7 PROPERTY_OWNER, 3 TENANT; a manager's buildingIds are compared as a set, see Decisions), global/audit-logs/:id (all 60 rows plus not-found), global/audit-logs/entity/:entityType/:entityId (25 pairs plus empty), global/audit-logs/user/:userId (14 logins plus empty), admin/audit-logs (7 queries), admin/audit-logs/stats (see the stats note) |
| reached; reads no database under the harness | 1 | auth/check: 14 of 14 logins status-agree and are identical. checkAuth only echoes req.user, which the harness sets from headers (`optionalAuth` is replaced), so this compares the handler, not either database |
| identical on the refusals only (differences on the success arm predicted, not measured) | 2 | **auth/invitation/:token**: **reached on an empty premise. Differences are predicted, not measured.** The source holds 0 UserInvitation rows, so only the two 404 refusals are compared (a malformed token and a well-formed token that matches no row). **auth/reservation-link/:token**: 1 ReservationLink row exists, but only its sha256 is stored. No raw token is requested or manufactured (the lane 50 precedent), so only the two 404 refusals are compared and the 200 arm (the offer page) is not measured |
| declared to a reviewer | 2 | global/audit-logs (2 causes: 119 leaf classes holding 468 members, plus 1 (order) class of 4 members, so 472 on the route), global/audit-logs/stats (1 class, 2 members, ticket 58). See below |
| unreached | 0 routes | No 5xx, no ObjectId-regex 400, no inline-isSet 500. **These branches are unreached:** the success arms of the two token routes (above); the anonymous arm of auth/check (the harness always sets req.user, and that arm reads no database); and the membership branch of auth/profile's companyAccess (see Decisions) |

## Coverage: +10 COVERED, with global/audit-logs held on ticket 63

`scripts/held-routes.json` on this branch is main's 7 entries plus one: `{"route":"/api/v1/global/audit-logs","ticket":"63","note":"NULL placement on sortBy userName (lane 52)"}`.

**Re-quoted after the final merge round** (origin/main `6e528adc`, PR #38, contained). `node scripts/coverage-across-refs.mjs` was run with the ref at `origin/m2-auth-audit` = `0bda59d6`, and the gate printed:

```
origin/m2-auth-audit                       118    FAIL/PASS    429       429
held on fix tickets (excluded):                8  of 8 listed (scripts/held-routes.json; declared enum/NULL/collation semantics - tickets 57/63/64)
COVERED (identical + owner-ruled - held):      358  <- the coverage number
```

**Control, run in the same cycle.** I put main's held-routes.json (7 entries) in the working copy and ran the same gate against the same refs. It printed `held on fix tickets (excluded): 7 of 7 listed` and `COVERED (identical + owner-ruled - held): 359`, the number main prints. The file was then restored (`git status` clean). So this branch's one entry removes exactly one route from COVERED (359 to 358), and that route is global/audit-logs. The lane's other 10 routes count. (The branch now contains main, so the gate lists it first and its "new" count is the whole union. The lane's own +10 is measured by this control, not by that line.)

**First round, for the record** (ref `eb1e7ff7`, before main grew): `+ 11 new (383 in lane)`, held 4 of 4, COVERED 362. The control without the entry gave 3 of 3 and 363.

## Opening proof: the comparator bites (`plant/`)

The plant was run on the first build (commit 2ed048bd). The review fixes do not touch the comparison of any field, only the lane's model-count list, one sort rule and the held list. On PostgreSQL only, one AuditLog's `description` (legacy `6b0327b2616ad62493fb78df`) was changed by appending ` [PLANT]`.

- **The plant landed.** The UPDATE returned the row and the value read back with the suffix. Exactly one table checksum moved, `audit_log` (`plant/plant-landed.txt`).
- **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named the planted value at 14 leaves on 5 routes: global/audit-logs (8), :id, entity, user, and admin/audit-logs (3) (`plant/comparator-report-planted.json`, `plant/planted-retake.log`).
- **The plant was reverted.** The description was set back to the literal original. The full in-PostgreSQL measurement then matched `measure-run2.txt` byte for byte (`cmp` exit 0, `plant/plant-reverted.txt`).
- **Ticket 58, measured directly.** Even with the bytes restored, the next run answered **FAIL, exit 1, `1 class(es) moved`**: the tied-order class `GET /api/v1/global/audit-logs /data/(order)` (`plant/reverted-retake.log`). The UPDATE moved the row within PostgreSQL's heap, so rows that tie came back in a new order. The checksum is computed over sorted rows and does not see order.
- **PASS after rebuilding from nothing.** `pgdb ddl lane serve compare` answered **PASS, exit 0** (`plant/rebuild-retake.log`).

## A run-to-run flake, found by the re-take (`buildingids-flake/`)

The first retake after the review fixes answered **run 1 PASS, exit 0, and run 2 FAIL, exit 1** on two undeclared differences: `auth/profile` for hassan.manager, `/data/user/buildingIds/0` and `/1`, the same two buildings in the opposite order (`buildingids-flake/`). resolveStaffBuildingIdsForUser (src/utils/staff-assignment.ts:7-15) is a findMany with no orderBy. I made 12 repeated reads of that one database: **PostgreSQL** answered one order 11 times and the other once, while MongoDB answered one order all 12 times. The fix is a sort-array rule keyed on resolved identity **without reportOrder** (see Decisions). The retake from nothing that followed is the committed one: exit 0, both runs PASS.

## Data, idempotency, drift, money

- **Load.** 13 models were loaded twice, EntitlementChange included: it is loaded and measured, and it is only left out of the lane's comparator entry (ADR-043, see Decisions). Row counts, `legacy_id IS NOT NULL` counts and sha256 over `to_jsonb(row)` were computed **inside PostgreSQL** after each load and were identical (`cmp` exit 0, `byte-identical-cmp.txt`). Every row of every table has a legacy_id (`measure-run2.txt`: rows = legacy_id_not_null for all 13 tables).
- **Nulled foreign keys** (`load1-report.json`): Building.addressId and propertyId (1), Unit.propertyId (6), Company.currentMembershipId (1) and Company.currentPlanId (1). **No AuditLog column was nulled.**
- **Drift.** The comparator's reads wrote nothing. PostgreSQL `cmp` gave exit 0, and 0 of 13 MongoDB collections moved (`reads-wrote-nothing.txt`).
- **Money.** `compare-money-tables.mjs` answered PASS over 13 models: 670 numeric values compared exactly, 0 different, 0 unpaired, 0 declared (`money-tables.json`).

## Declared differences (`expected-differences-auth-audit.json`, which started EMPTY)

1. **`null-placement-decides-page-membership`: ticket 63, route HELD.** The request is `GET /global/audit-logs?sortBy=userName&sortOrder=asc`, page 1 of 20. 43 of the 60 AuditLog rows have no userName (measured on both sides). MongoDB sorts null first on ascending and PostgreSQL sorts it last. So **page 1 shows different records**: 20 nameless rows on MongoDB, against 17 named rows plus 3 nameless ones on PostgreSQL. That is 119 leaf classes holding 468 members; the route's total of 472 adds the 4 members of the (order) class below. It is not fixed in a lane. The same cause applies by construction to `sortOrder=desc`, which was not requested. (The class reason text still says "no ticket yet". It was recorded before ticket 63 existed, and it is left unedited so that the content pin holds.)
2. **`one-key-orderby-ties-and-null-placement-order`: ticket 58, plus cause 1.** This is the `(order)` class on the global list, with 4 members. `sortBy=action` and `sortBy=entityType` produce ties (ticket 58). `sortBy=userName` (limit 100, and page 1) is the null-placement order. On the limit-100 requests all 60 records are compared field by field and are identical. The default list (timestamp desc) is not in this class: its 60 timestamps are distinct (measured).
3. **`stats-count-ties-first-seen-order`: ticket 58, 2 members.** getAuditLogStats counts the result of a findMany with no orderBy and sorts by count only, so entity types with equal counts keep the engine's row order. They are compared by value, and every count is identical.

**Stats note, not declared because it agreed on this build:** `actionStats` and `topUsers` on global/audit-logs/stats are built by the same mechanism as class 3: a findMany with no orderBy, counted in first-seen order, sorted by count alone (`topUsers` then cut to 10). They agreed on this build, but ties may order differently on another (ticket 58). admin/audit-logs/stats does the same, with top-5 cuts, so a tie at the cut could change which members appear. **All of these reads use `take: 1000`, which the 60-row fixture cannot exercise.** With more than 1000 rows, the two engines could count different subsets.

**Shim gap: none.** No translation artifact appeared in any body.

## Security rulings (ticket 52, section 4)

- **An invitation link is never returned to an administrator.** Both invitation requests were made as the ADMIN. Both sides answered the same 404 `INVITATION_NOT_VALID`, with no link and no token. The success body (`checkInvitation`, InvitationController.ts:38-41) is `{ email, expiresAt }`: no link, by construction. **No leak found in the old system on these routes.**
- **A reservation link reserves nothing until the deposit is recorded; the token is redacted.** Both refusals are identical, with `Cache-Control: no-store` on both sides. No raw token was requested, and none exists to request. **The stored hash appears in no committed artifact** (grep of this directory after the re-take: 0 hits). The only token-shaped string in any URL is the planned literal of 64 zeros, which matches no row. No bcrypt hash appears anywhere in this directory. A reviewer may challenge the decision to leave the 200 arm unmeasured.
- **The audit images carry no token, link or URL.** All 60 rows were scanned (oldData, newData, metadata, description).

## Audit-log images are verbatim records (`audit-images.txt`, ticket 62)

**Five routes return the raw image:** global/audit-logs, /:id, /entity/..., /user/... and admin/audit-logs each return whole AuditLog rows, including oldData, newData and metadata. The images are measured row by row via legacy_id with `scripts/m2/measure-audit-images-auth-audit.mjs`, now the retake's own `images` step (exit 0):

- **Content: identical in every image.** 85 images have a value, and none differs in content once key order is ignored.
- **Key order: NOT preserved.** 66 of 85 images were reordered by `jsonb` (old_data 6 of 8, new_data 19 of 26, metadata 41 of 51), on 55 of 60 rows. The routes send these images with a different key order on the wire, which the comparator cannot see. This is recorded under **ticket 62**. Nothing is parked.
- **An absent image became JSON `null`.** Where the MongoDB document has no field (oldData 50, newData 34, metadata 9 rows), PostgreSQL stores the JSON value `null`, not SQL NULL. The API answers `null` either way. It is recorded for ticket 62.

## Decisions (one line each)

- Chose to take **EntitlementChange out of the lane's comparator entry** (fixtureModels and mongoCollections) but keep it in the model set. This follows the m2-associations precedent exactly: naming its collection outside the area register trips ADR-043's append-only gate (`entitlement-change-append-only.test.ts`), and no route of this lane reads it.
- Chose to compare **auth/profile buildingIds as a set, without reportOrder**, because the route specifies no order and PostgreSQL's order was measured to vary between reads of one database. A reported (order) class would come and go between runs. Members are still compared by identity. The precedent is M1c's rule for includes with no orderBy (normalisation.ts:152-157).
- Chose to leave **CompanyMembership out** because it and Company point at each other, a cycle the loader cannot order. Both sides answer `currentMembership = null`. **Follow-up after PR #35 lands:** CompanyMembership can be loaded with #35's backfill mechanism, but it also needs SubscriptionPlan in the model set (CompanyMembership.planId is required).
- Chose **not to mount the three rate limiters** because a limiter reads no database. At 10 per 15 minutes it would make run 2 depend on timing.
- Chose to replace **`optionalAuth`** with the harness header middleware, as `authenticate` is replaced in every lane, because both are the JWT check.
- Chose to carry **AuditLog.entityId unchanged** because it is a free string in a verbatim record. userId and companyId are translated, with 0 nulled.
- Chose **not to request or manufacture a token** for either token route because only hashes are stored (the lane 50 precedent).
- Chose to **hold global/audit-logs on ticket 63** (`scripts/held-routes.json`), as the review ruled, rather than claim it in COVERED.

## What a reviewer should attack

1. **The buildingIds rule** sorts away an order that PostgreSQL itself does not keep from one read to the next. Is a set comparison right for a route with no orderBy, or should ticket 58 cover it?
2. **The two token routes are counted on refusals only.** Is a route whose success arm was never reached "compared"?
3. **The CompanyMembership omission** hides auth/profile's `companyAccess.membershipStatus` arm (follow-up above).
4. **jsonb key order on the audit routes' wire bodies** (ticket 62) is a blind spot of the comparator.
5. **The stats routes' `take: 1000`** and their tie-ordered siblings that agreed this build.
