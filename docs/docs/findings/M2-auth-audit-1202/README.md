# M2 lane `m2-auth-audit` (ticket 52): 11 read routes, 2 December 2026

**Verdict: PASS on both runs, and the two runs agree. Every request agrees on status, and no request answers 5xx on either side. Seven routes are identical on data. Two token routes are reached only on their refusals: an empty premise for the invitation route, and refusals only for the reservation link. Two routes carry declared classes. One of them is a NEW cause with no ticket yet: where NULL sorts on `sortBy=userName` changes which records page 1 shows.**

Both reports say `"verdict": "PASS"` and both runs exited 0. `retake-verdict.log` records "report verdict PASS and exit code 0 - the two channels agree" for runs 1 and 2. To recompute, run `bash apps/api/scripts/m2/retake-auth-audit.sh <outdir> mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift moneytables stop` from the monorepo root in Git Bash. The mongod step refuses an existing dbpath (C:/dev/m2-aud-mongo).

## The four numbers

| | count | routes |
|---|---|---|
| routes compared | 11 of 11 | `coverage.unplanned = []`, `coverage.foreign = []`, 159 comparisons per run (`route-summary.txt`) |
| identical, ON DATA | 7 | auth/check, auth/profile (each tried as all 14 logins: GLOBAL_ADMIN, ADMIN, 2 MANAGER with their StaffAssignment buildings, 7 PROPERTY_OWNER, 3 TENANT), global/audit-logs/:id (all 60 rows plus not-found), global/audit-logs/entity/:entityType/:entityId (25 pairs plus empty), global/audit-logs/user/:userId (14 logins plus empty), admin/audit-logs (7 queries), admin/audit-logs/stats |
| identical on the refusals only (differences on the success arm predicted, not measured) | 2 | **auth/invitation/:token**: **reached on an empty premise. Differences are predicted, not measured.** The source holds 0 UserInvitation rows, so only the two 404 refusals are compared (a malformed token and a well-formed token that matches no row). **auth/reservation-link/:token**: 1 ReservationLink row exists, but only its sha256 is stored. No raw token is requested or manufactured (the lane 50 precedent), so only the two 404 refusals are compared and the 200 arm (the offer page) is not measured |
| declared to a reviewer | 2 | global/audit-logs (2 causes, 120 classes, 472 differences), global/audit-logs/stats (1 class, ticket 58). See below |
| unreached | 0 routes | No 5xx, no ObjectId-regex 400, no inline-isSet 500. **These branches are unreached:** the success arms of the two token routes (above); the anonymous arm of auth/check (the harness always sets req.user, and that arm reads no database); and the membership branch of auth/profile's companyAccess (see Decisions) |

## Opening proof: the comparator bites (`plant/`)

On PostgreSQL only, one AuditLog's `description` (legacy `6b0327b2616ad62493fb78df`) was changed by appending ` [PLANT]`.

- **The plant landed.** The UPDATE returned the row and the value read back with the suffix. Exactly one table checksum moved, `audit_log` (`plant/plant-landed.txt`).
- **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named the planted value at 14 leaves on 5 routes: global/audit-logs (8), :id, entity, user, and admin/audit-logs (3) (`plant/comparator-report-planted.json`, `plant/planted-retake.log`).
- **The plant was reverted.** The description was set back to the literal original. The full in-PostgreSQL measurement then matched `measure-run2.txt` byte for byte (`cmp` exit 0, `plant/plant-reverted.txt`).
- **Ticket 58, measured directly.** Even with the bytes restored, the next run answered **FAIL, exit 1, `1 class(es) moved`**: the tied-order class `GET /api/v1/global/audit-logs /data/(order)` (`plant/reverted-retake.log`, `plant/comparator-report-after-revert-before-rebuild.json`). The UPDATE moved the row within PostgreSQL's heap, so rows that tie came back in a new order. The checksum is computed over sorted rows and does not see order. This is the mechanism behind ticket 58, reproduced with one UPDATE.
- **PASS after rebuilding from nothing.** `pgdb ddl lane serve compare` answered **PASS, exit 0**. Its measurement matched the original build byte for byte (`plant/rebuild-retake.log`, `plant/comparator-report-after-rebuild.json`).

## Data, idempotency, drift, money

- **Load.** 13 models were loaded twice. Row counts, `legacy_id IS NOT NULL` counts and sha256 over `to_jsonb(row)` were computed **inside PostgreSQL** after each load and were identical (`cmp` exit 0, `byte-identical-cmp.txt`). Every row of every table has a legacy_id (`measure-run2.txt`: rows = legacy_id_not_null for all 13 tables).
- **Nulled foreign keys** (`load1-report.json`): Building.addressId and propertyId (1), Unit.propertyId (6), Company.currentMembershipId (1) and Company.currentPlanId (1). **No AuditLog column was nulled.** Every AuditLog userId and companyId resolved to a loaded row, so no audit record was changed by a missing target.
- **Drift.** The comparator's reads wrote nothing. PostgreSQL `cmp` gave exit 0, and 0 of 13 MongoDB collections moved (`reads-wrote-nothing.txt`).
- **Money.** `compare-money-tables.mjs` answered PASS over 13 models: 670 numeric values compared exactly, 0 different, 0 unpaired, 0 declared (`money-tables.json`). No money pointer of this lane is on an arm that was reached.

## Declared differences (`expected-differences-auth-audit.json`, which started EMPTY)

1. **`null-placement-decides-page-membership`: NEW, NO TICKET, needs a ruling.** The request is `GET /global/audit-logs?sortBy=userName&sortOrder=asc`, page 1 of 20. 43 of the 60 AuditLog rows have no userName (measured on both sides). MongoDB sorts null first on ascending and PostgreSQL sorts it last. So **page 1 shows different records**: 20 nameless rows on MongoDB, against 17 named rows plus 3 nameless ones on PostgreSQL. That accounts for 119 leaf classes and 472 differences. This is a behaviour change a GLOBAL_ADMIN would see. It is not fixed here. Preserving MongoDB's order needs `nulls: 'first'` on the orderBy, or the shim, which is a product-code change and is not made in a lane. The same cause applies by construction to `sortOrder=desc`, which was not requested.
2. **`one-key-orderby-ties-and-null-placement-order`: ticket 58, plus cause 1.** This is the `(order)` class on the global list. `sortBy=action` and `sortBy=entityType` produce ties (ticket 58). `sortBy=userName` (limit 100, and page 1) is the null-placement order. Before comparing members, the list is sorted by resolved id with the order still reported, so on the limit-100 requests all 60 records are compared field by field and are identical. The default list (timestamp desc) is not in this class: its 60 timestamps are distinct (measured), and its order is identical.
3. **`stats-count-ties-first-seen-order`: ticket 58.** getAuditLogStats counts the result of a findMany with no orderBy and sorts by count only, so entity types with equal counts keep the engine's row order. They are compared by value, and every count is identical.

**Shim gap: none.** No translation artifact appeared in any body.

## Security rulings (ticket 52, section 4)

- **An invitation link is never returned to an administrator.** Both invitation requests were made as the ADMIN. Both sides answered the same 404 `{"success":false,"error":"This invitation link is no longer valid...","code":"INVITATION_NOT_VALID"}`, with no link and no token. The success body (`checkInvitation`, InvitationController.ts:38-41) is `{ email, expiresAt }`: no link, by construction. **No leak found in the old system on these routes.**
- **A reservation link reserves nothing until the deposit is recorded; the token is redacted.** Both refusals are identical, with `Cache-Control: no-store` on both sides. No raw token was requested, and none exists to request: only sha256 hashes are stored. **The stored hash appears in no committed artifact** (grep of this directory: 0 hits). The only 64-hex token-shaped string in any URL is the planned literal `000…0` (64 zeros), which matches no row. No bcrypt hash appears anywhere in this directory. A reviewer may challenge the decision to leave the 200 arm unmeasured.
- **The audit images carry no token, link or URL.** All 60 rows were scanned (oldData, newData, metadata, description): 0 token, link, secret or hash keys holding a value, 0 hex strings of 40 or more characters, 0 `http`.

## Audit-log images are verbatim records (`audit-images.txt`, ticket 62)

**Four routes return the raw image:** global/audit-logs, /:id, /entity/..., /user/... and admin/audit-logs each return whole AuditLog rows, including oldData, newData and metadata, exactly as stored. Measured row by row via legacy_id with `scripts/m2/measure-audit-images-auth-audit.mjs` (exit 0):

- **Content: identical in every image.** 85 images have a value, and none differs in content once key order is ignored.
- **Key order: NOT preserved.** 66 of 85 images were reordered by `jsonb` (old_data 6 of 8, new_data 19 of 26, metadata 41 of 51), on 55 of 60 rows. The routes therefore send these images with a different key order on the wire. The comparator cannot see that, because it compares JSON by name and content. This is recorded under **ticket 62** (AuditLog is in its scope and still `jsonb` at `origin/main`). Nothing is parked.
- **An absent image became JSON `null`.** Where the MongoDB document has no field (oldData 50, newData 34, metadata 9 rows), PostgreSQL stores the JSON value `null`, not SQL NULL (0 SQL NULLs in any image column). The API answers `null` either way, so no route sees it. It is recorded here for ticket 62, as a second way the stored fact changed.

## Decisions (one line each)

- Chose to leave **CompanyMembership out** of the model set because it and Company point at each other (a cycle the loader cannot order). Loading it would resolve the membership on MongoDB and null it on PostgreSQL, a fixture artifact. Left out, both sides answer `currentMembership = null`, and the membership branch of companyAccess is unreached on both sides.
- Chose **not to mount the three rate limiters** because a limiter reads no database and answers the same on both sides. Mounted, at 10 per 15 minutes, it would make run 2's answers depend on how soon run 1 finished (declared in the lane-mounts.ts block).
- Chose to replace **`optionalAuth`** with the harness header middleware, as `authenticate` is replaced in every lane, because both are the JWT check. As a result auth/check's anonymous arm is unreached.
- Chose to carry **AuditLog.entityId unchanged** (`(not a reference to a row)`) because an audit row is a verbatim record and entityId is a free string. AuditLog.userId and companyId are translated like every other lane's ObjectId columns, with 0 nulled.
- Chose **not to request or manufacture a token** for either token route because only hashes are stored, and the lane 50 precedent forbids requesting stored secrets. Their 200 arms are therefore not measured.
- Chose to **declare the null-placement class rather than park the route**: status agrees on every request, the other 14 requests of the route compare identically, and fixing it is a product-code change outside a lane. It goes to a reviewer as a new cause with no ticket.

## What a reviewer should attack

1. **The null-placement class.** Does a declared change in which records appear on page 1 belong in COVERED? `coverage-across-refs.mjs` counts the route, because every status agrees. Should a ticket (NULLS FIRST, through the orderBy or the shim) be filed before Phase 2 reads the number?
2. **The two token routes are counted on refusals only.** Is a route whose success arm was never reached "compared"? The invitation route has an empty premise. The reservation-link route has one real row that is unreachable without a raw token.
3. **The CompanyMembership omission.** It hides auth/profile's `companyAccess.membershipStatus` arm on both sides.
4. **jsonb key order on the audit routes' wire bodies** (ticket 62). The comparator is blind to it by design.
5. **The ticket-58 reproduction in `plant/`.** One UPDATE moved a declared tied-order class with every byte unchanged. That is direct evidence for ticket 58's premise.
