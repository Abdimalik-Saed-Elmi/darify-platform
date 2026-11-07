> **Superseded 2026-11-07 (ADR-049)** as cutover evidence: there is no `aebf690` production to build the indexes on. The index facts (11 new uniques, all buildable; the receipt-number index is the one history could break) stay correct and are **dormant** (ADR-049 D2), reactivated by the first import of real data.

# Unique indexes in the aebf690 → 14553b0 cutover: can they be built on production data?

**Date:** 2026-11-06
**Method:** `git` on `C:\dev\property-management-system\server-skyproperty` (aebf690 and 14553b0 and the history between them). Prisma 6.12.0, the version in that repo's lockfile, the same as `C:\dev\sukaan-wt\harness\node_modules`. A local throwaway mongod (harness, 127.0.0.1:27117, scratch database `uidx_scratch_1106`, dropped afterwards, mongod stopped). No production access was used or tried.
**Evidence key:** [E] = observed in git or on the local mongod. [I] = inference.

## One-line answer

**All 11 new unique indexes can be built as they are.** They sit on 10 collections that don't exist at aebf690, and every key field is required. The M2/M3 duplicates can't break this `db push`. The invoice index already exists in production, and the receipt index on `FinancialPayment` isn't in this cutover. **Don't drop any of the 11.** The 14553b0 code depends on each of them to handle races and to number documents correctly.

## 1. The new uniqueness constraints [E]

Method: every `@unique`, `@@unique` and `@id` in both schemas, compared line by line. `@id`: no changes, because every model keeps the standard `_id` ObjectId. Models: 79 → 96. No model was removed or renamed, and no `@@map` changed.

**Count: 11 added and 1 removed.**

| # | Model | Fields | Prisma index name | Model in history |
|---|---|---|---|---|
| 1 | BooksSettings | `companyId` | `BooksSettings_companyId_key` | c969375 (2026-10-07) |
| 2 | BulkUtilityBill | `utilityCompanyId, buildingId, periodKey` | `BulkUtilityBill_utilityCompanyId_buildingId_periodKey_key` | 5119990 (10-07) |
| 3 | JournalEntry | `postingKey` | `JournalEntry_postingKey_key` | c969375 (10-07) |
| 4 | LedgerAccount | `uniqueKey` | `LedgerAccount_uniqueKey_key` | c969375 (10-07) |
| 5 | OwnerInvoice | `companyId, invoiceNumber` | `OwnerInvoice_companyId_invoiceNumber_key` | 2d2348c (10-07) |
| 6 | OwnerInvoice | `ownerId, periodKey` | `OwnerInvoice_ownerId_periodKey_key` | 2d2348c (10-07) |
| 7 | OwnerInvoicePayment | `companyId, receiptNumber` | `OwnerInvoicePayment_companyId_receiptNumber_key` | 2d2348c (10-07) |
| 8 | PosSaleCounter | `companyId` | `PosSaleCounter_companyId_key` | 48ce18a (10-07) |
| 9 | Supplier | `name, companyId` | `Supplier_name_companyId_key` | 11f06a1 (10-07) |
| 10 | SupplierBill | `companyId, billNumber` | `SupplierBill_companyId_billNumber_key` | cf19eb7 (10-15) |
| 11 | UnitOfMeasure | `name, companyId` | `UnitOfMeasure_name_companyId_key` | a710d6b (10-04) |
| removed | Employee | `companyId, email` | `Employee_companyId_email_key` is dropped, and `Employee_companyId_email_idx` (not unique) is created | email becomes optional in 2d2348c |

**Correction to `DEPLOY-PATH.md` §2.** That section lists `Invoice @@unique([companyId, invoiceNumber])` as new, but it is **already in aebf690**. The 2026-10-01 deploy's `db push` reported "already in sync", so production has had it ever since [E]. The "receipt" unique in 14553b0 is on the new `OwnerInvoicePayment`. **`FinancialPayment.receiptNumber` (M2) has no unique index at either commit** [E].

## 2. Classification

Checks for every index:
- **Nullable fields:** none. Every key field is a required `String`. All the rows come from Prisma, which always writes required fields [E].
- **Collection at aebf690:** none of the 10 models exists at aebf690. Each was added in a commit that isn't an ancestor of aebf690 (`git merge-base --is-ancestor`). Every CI deploy after aebf690 failed (DEPLOY-PATH §2) [E].
- **Born with its index:** every unique was added in the same commit as its model (`git log -S`). So no build of the code could create one of these collections without also creating its unique index [E].

| # | Index | Class | Why |
|---|---|---|---|
| 1–11 | all | **SAFE** | The collection is absent at aebf690, so the index builds on an empty collection [E for the code, I for production]. |

**The one condition [I].** Production really is at aebf690, and nobody ran `prisma db push` or a migration script from a later commit against it by hand. DEPLOY-PATH S1 (the droplet's HEAD) is still unanswered. Even in that case, a collection would have been created together with its index, except after a `db push` that failed part-way (§4). The survey (§3) checks this directly with `collectionExists`.

### What wrote these fields, and could it duplicate them [E, 14553b0]

Before 14553b0 nothing wrote them, because the collections didn't exist at aebf690. At 14553b0:

| Index | Writer | Duplicate risk |
|---|---|---|
| 1 BooksSettings | `ensureBooksSettings`: find, then create, then catch P2002 | Race-safe **only because of the index** |
| 2 BulkUtilityBill | Bill create. Cancel renames `periodKey` to `<key>:cancelled:<id>` | Re-entering a period relies on the index |
| 3 JournalEntry | `postingKey = companyId:type:sourceId`, or `…:randomUUID()`. Reversal renames it to `…:reversed:<id>`. Find-then-create in `postJournalEntry` | Unique by construction. The index is what makes a concurrent catch-up idempotent |
| 4 LedgerAccount | `uniqueKey` from `systemKey`, the cash account id, `category-<id>` or `randomUUID()` | Unique by construction |
| 5, 7 OwnerInvoice number / receipt | `nextNumber`: max existing with the prefix, plus 1, **retry on P2002** | **Without the index, two concurrent issues get the same number** |
| 6 OwnerInvoice period | Find-then-create. `isUniqueViolation(err, "periodKey")` reads `meta.target`. Cancel renames `periodKey` | Relies on the index |
| 8 PosSaleCounter | `ensureSaleCounter`: find, create, catch P2002 ("safe … from two requests at once") | Relies on the index |
| 9 Supplier | `assertNameFree` (case-insensitive key), then create, then P2002 | The app check has a race window. The index closes it |
| 10 SupplierBill | `nextSupplierBillNumber`(all numbers) inside a transaction | Relies on the index under concurrency [I] |
| 11 UnitOfMeasure | `seedUnitsOfMeasure` and `mapLegacyItemUnits` (lazy, on first read) plus `scripts/migrate-units-of-measure-and-stock-batches.ts`. Both catch P2002 | The script header says "Run `npx prisma db push` first so the new collections and indexes exist" |

**So "drop from cutover" is the wrong remedy for all 11.** Without the index, the code's P2002 handling never fires, and duplicates are written silently. Examples are owner invoice and receipt numbers, a second BooksSettings, and a double catch-up journal [I, from the code above].

## 3. Read-only survey (for the operator)

Run it before the cutover, with a read-only user, on a secondary if possible. It prints one JSON line per index: counts and min/max `createdAt` only, no ids or values. It uses only `getCollectionInfos`, `countDocuments`, `getIndexes` and `aggregate`. It refuses any stage other than `$match`, `$group`, `$project` and `$count`. Groups are formed the way a unique index forms them: a missing field and `null` are the same key. With `UIDX_CUTOFF` set, `groupsBreakingCutoffIndex` counts groups that would still break a `{createdAt: {$gte: cutoff}}` index. Three context rows are included (Invoice, FinancialPayment for M2, Employee).

**Expected production result:** `"collectionExists": false` for rows 1–11. Any other answer means the droplet isn't at plain aebf690 (§2), and that row needs the §6 design.

```bash
UIDX_CUTOFF=2026-12-01T00:00:00Z mongosh "<read-only URI>/<db>?readPreference=secondaryPreferred" --quiet --file unique-index-survey.js
```

```js
// unique-index-survey.js - READ-ONLY survey for the aebf690 -> 14553b0 cutover's unique indexes.
// Prints aggregates only: counts and min/max createdAt. No ids, names, numbers or other values.
const CUTOFF = (typeof process !== "undefined" && process.env.UIDX_CUTOFF) ? new Date(process.env.UIDX_CUTOFF) : null;
if (CUTOFF && isNaN(CUTOFF.getTime())) throw new Error("UIDX_CUTOFF is not a date");
const SPECS = [
  ["BooksSettings", ["companyId"], "new"],
  ["BulkUtilityBill", ["utilityCompanyId", "buildingId", "periodKey"], "new"],
  ["JournalEntry", ["postingKey"], "new"],
  ["LedgerAccount", ["uniqueKey"], "new"],
  ["OwnerInvoice", ["companyId", "invoiceNumber"], "new"],
  ["OwnerInvoice", ["ownerId", "periodKey"], "new"],
  ["OwnerInvoicePayment", ["companyId", "receiptNumber"], "new"],
  ["PosSaleCounter", ["companyId"], "new"],
  ["Supplier", ["name", "companyId"], "new"],
  ["SupplierBill", ["companyId", "billNumber"], "new"],
  ["UnitOfMeasure", ["name", "companyId"], "new"],
  ["Invoice", ["companyId", "invoiceNumber"], "context: exists at aebf690"],
  ["FinancialPayment", ["companyId", "receiptNumber"], "context: M2, no unique index in 14553b0"],
  ["Employee", ["companyId", "email"], "context: unique dropped by 14553b0"],
];
const READ_ONLY_STAGES = new Set(["$match", "$group", "$project", "$count"]);
const agg = (coll, pipeline) => {
  for (const st of pipeline) for (const k of Object.keys(st)) if (!READ_ONLY_STAGES.has(k)) throw new Error("refusing stage " + k);
  return db.getCollection(coll).aggregate(pipeline, { allowDiskUse: true }).toArray();
};
const existing = new Set(db.getCollectionInfos({}, { nameOnly: true }).map((c) => c.name));
const iso = (d) => (d instanceof Date ? d.toISOString() : d === null || d === undefined ? null : "non-date:" + typeof d);
print(JSON.stringify({ survey: "unique-index-survey", db: db.getName(), at: new Date().toISOString(), cutoff: CUTOFF && CUTOFF.toISOString() }));
for (const [coll, keys, role] of SPECS) {
  const index = coll + "_" + keys.join("_") + "_key";
  const out = { index, role, collectionExists: existing.has(coll) };
  if (!out.collectionExists) { print(JSON.stringify(out)); continue; }
  out.docs = db.getCollection(coll).countDocuments({});
  out.keyFields = {};
  for (const k of keys) out.keyFields[k] = {
    missing: db.getCollection(coll).countDocuments({ [k]: { $exists: false } }),
    explicitNull: db.getCollection(coll).countDocuments({ [k]: { $type: "null" } }),
    emptyString: db.getCollection(coll).countDocuments({ [k]: "" }),
  };
  const span = agg(coll, [{ $group: { _id: null, minCreatedAt: { $min: "$createdAt" }, maxCreatedAt: { $max: "$createdAt" },
    noDateCreatedAt: { $sum: { $cond: [{ $eq: [{ $type: "$createdAt" }, "date"] }, 0, 1] } } } }])[0] || {};
  out.createdAt = { min: iso(span.minCreatedAt), max: iso(span.maxCreatedAt), docsWithoutDateCreatedAt: span.noDateCreatedAt || 0 };
  const id = {}; for (const k of keys) id[k] = { $ifNull: ["$" + k, null] };          // missing == null, as in the index
  const anyNull = { $or: keys.map((k) => ({ $eq: ["$_id." + k, null] })) };
  const afterCutoff = CUTOFF ? { $sum: { $cond: [{ $and: [{ $eq: [{ $type: "$createdAt" }, "date"] }, { $gte: ["$createdAt", CUTOFF] }] }, 1, 0] } } : { $sum: 0 };
  const g = agg(coll, [
    { $group: { _id: id, n: { $sum: 1 }, nAfter: afterCutoff, minC: { $min: "$createdAt" }, maxC: { $max: "$createdAt" } } },
    { $match: { n: { $gt: 1 } } },
    { $group: { _id: null, dupGroups: { $sum: 1 }, docsInDupGroups: { $sum: "$n" }, largestGroup: { $max: "$n" },
      nullKeyDupGroups: { $sum: { $cond: [anyNull, 1, 0] } }, nullKeyDupDocs: { $sum: { $cond: [anyNull, "$n", 0] } },
      groupsBreakingCutoffIndex: { $sum: { $cond: [{ $gt: ["$nAfter", 1] }, 1, 0] } },
      firstDupCreatedAt: { $min: "$minC" }, lastDupCreatedAt: { $max: "$maxC" } } },
  ])[0];
  out.duplicates = g
    ? { dupGroups: g.dupGroups, docsInDupGroups: g.docsInDupGroups, largestGroup: g.largestGroup,
        nullKeyDupGroups: g.nullKeyDupGroups, nullKeyDupDocs: g.nullKeyDupDocs,
        groupsBreakingCutoffIndex: CUTOFF ? g.groupsBreakingCutoffIndex : "set UIDX_CUTOFF",
        firstDupCreatedAt: iso(g.firstDupCreatedAt), lastDupCreatedAt: iso(g.lastDupCreatedAt) }
    : { dupGroups: 0 };
  out.indexesPresent = db.getCollection(coll).getIndexes().map((i) => i.name + (i.unique ? "(unique)" : "") + (i.partialFilterExpression ? "(partial)" : ""));
  out.verdict = out.duplicates.dupGroups === 0 ? "plain unique index builds" : out.duplicates.nullKeyDupGroups === out.duplicates.dupGroups ? "NULL-COLLISION only" : "HAS DUPLICATES";
  print(JSON.stringify(out));
}
```

Note: the `missing`/`null` counts scan the whole collection, because those fields aren't indexed. That is fine at today's sizes [I].

## 4. How `prisma db push` behaves on MongoDB (Prisma 6.12.0) [E, local]

| Question | Observed |
|---|---|
| Order | The changes are applied **in schema-file order**, not alphabetical (models Zzz, Mmm, Ddd were built in that order). **Drops run before creates.** |
| A build fails part-way | It **stops at the first failure and exits 1**, with E11000 "Index build failed". **Nothing is rolled back.** Indexes built earlier stay, later ones aren't built, and drops already made stay made (a failed push had already removed `Bbb_companyId_idx`). Re-running continues from where it stopped. |
| What `deploy.sh` does then | `set -euo pipefail`, so it stops before `npm run build` and `pm2 restart`. **The old code keeps running against a half-changed schema** [I, from the script]. |
| Indexes not in the schema | **Dropped**, with exit 0 and no `--accept-data-loss`. Tested on a plain index, a plain unique index and a sparse index. So the push will drop `Employee_companyId_email_key`. |
| Indexes with `partialFilterExpression` | **Ignored completely.** They aren't listed, compared or dropped, whether unique or not. A script-created partial index survives every later `db push`. |
| Partial index in the schema | **Not supported.** `@@unique([...], where: …)` fails validation with P1012 ("not a valid field or attribute definition"), and the `partialIndexes` preview feature is "not known" in 6.12.0. |
| `@@unique` kept next to a script partial index | **Every push fails from then on.** With the same name, Mongo returns code 86 IndexKeySpecsConflict. With another name, Prisma tries a plain unique build and gets E11000. **The `@@unique` must come out of `schema.prisma`.** |
| Errors from a script partial index | Prisma Client throws **P2002 with `meta.target` = the index name** (`OwnerInvoice_ownerId_periodKey_key`). Keeping Prisma's own name keeps `isUniqueViolation(err, "periodKey")` working. |
| Losing the `@@unique` in the client | The compound selectors (`ownerId_periodKey` …) go away. No code at 14553b0 uses them for these 11 (grep for each name and for `findUnique`/`upsert` on these models: only `{ id }`). |

## 5. Local proof [E]

Run on mongod 8.2.5 (rs0) at 127.0.0.1:27117, scratch database `uidx_scratch_1106`, cutoff `2026-11-01T00:00:00Z`. Output condensed:

```
(a) plain unique {companyId,receiptNumber} over 2 historical dup groups   FAIL 11000 Index build failed
(b) UP: partial unique, {createdAt: {$gte: cutoff}}                        OK
(b1) new RCP-5005 after cutoff                                             OK
(b2) second RCP-5005 after cutoff                                          FAIL 11000   <- rejected as it should be
(b3) RCP-5005 in another company                                           OK
(b4) GAP: new doc reusing historical number RCP-3003                       OK           <- accepted
(b5) a second new RCP-3003                                                 FAIL 11000
(b6) GAP: back-dated createdAt, duplicating RCP-5005                       OK           <- accepted
(b7) GAP: no createdAt, duplicating RCP-5005                               OK           <- accepted
(b8) GAP: createdAt stored as a string, duplicating RCP-5005               OK           <- accepted
(b9) update moving the b6 doc to after the cutoff                          FAIL 11000   <- caught on update
(b10) DOWN: dropIndex                                                      OK
(b11) UP again after DOWN / (b12) UP twice with the same spec              OK / OK (idempotent)
(b13) UP with a different cutoff under the same name                       FAIL 86 IndexKeySpecsConflict
stored: {"key":{"companyId":1,"receiptNumber":1},"name":"OwnerInvoicePayment_companyId_receiptNumber_key",
         "unique":true,"partialFilterExpression":{"createdAt":{"$gte":"2026-11-01T00:00:00.000Z"}}}

Null case: {companyId, email}; email missing x2, null x2, "" x1, one real address
(c1) plain unique                                FAIL 11000 (missing and null are the same key)
(c2) sparse unique                               FAIL 11000 (compound: companyId is present, so every doc is indexed)
(c3) partial {email: {$exists: true}}            FAIL 11000 (explicit nulls still collide)
(c4) partial {email: {$ne: null}}                FAIL 67 CannotCreateIndex ($ne isn't allowed in a partial filter)
(c5) partial {email: {$type: "string"}}          OK. Missing and null accepted, a dup address rejected, a 2nd "" REJECTED
(c6) partial {email: {$gt: ""}}                  OK. A 2nd "" accepted, a dup address rejected
(c7) {createdAt: {$gte: cutoff}, email: {$type: "string"}}   OK (the two filters combine)

db push: 3 new uniques, the middle one over dups   -> Aaa built, Bbb failed, Ccc not attempted, exit 1
db push: schema without the index, script indexes present -> plain/unique/sparse dropped; partial ones kept
```

(d) The survey found every synthetic group: OwnerInvoice `companyId_invoiceNumber` 2 groups, 1 breaking the cutoff. `ownerId_periodKey`: 1 group, 0 breaking. OwnerInvoicePayment: 2 groups, 5 docs, largest 3. Employee: 1 group, `nullKeyDupGroups: 1`, verdict "NULL-COLLISION only". Absent collections reported `collectionExists: false`.

## 6. The design, for any index the survey shows can't be built

None of the 11 is expected to need it. It is also the design for the later M2 fix (a `FinancialPayment` receipt uniqueness rule that covers only new records).

1. **Remediation (its own operation, before the code cutover):** the survey, then the human chooses `CUTOFF` later than the survey's `lastDupCreatedAt`. Historical duplicates are listed and left alone, never renumbered.
2. **Schema:** remove that `@@unique` from `schema.prisma` (§4: it can't coexist), with a comment that points to the script.
3. **Index script:** an up/down pair with `--dry-run` (ADR-001), in the `scripts/` style of `dedupe-units.ts` (raw `MongoClient`, `DRY_RUN=1`).
   - **Up:** `createIndex(keys, { unique: true, name: <Prisma's own name>, partialFilterExpression: { createdAt: { $gte: CUTOFF } } })`. For an optional field, add `field: { $type: "string" }`, or `{ $gt: "" }` if empty strings must also be exempt.
   - **Down:** `dropIndex(<name>)`.
   - Proven both ways in §5 (b10–b12). It must run after `db push` and **before `pm2 restart`**. Today's `deploy.sh` has no step for that.
4. **What the partial index does not cover, and what must hold instead:**
   - **(b4) A new record can reuse a historical number.** The number generator must never issue a number at or below the historical maximum, for example a counter seeded above it.
   - **(b6–b8) Escapes.** A record with a back-dated, missing or string `createdAt` escapes the index. `createdAt` must come only from Prisma's `@default(now())`, never from code or imports.
   - **(b13) Changing the cutoff later** means drop and rebuild under the same name.

## 7. Recommendation per index

| # | Index | Recommendation |
|---|---|---|
| 1–11 | all | **Build as-is with `db push`**, provided the survey shows `collectionExists: false` (or `dupGroups: 0`). Run `db push` before the app and before the backfill scripts. |
| any | if the survey shows duplicates | Partial by cutoff, filter `{createdAt: {$gte: CUTOFF}}`, with the §6 steps. Not dropped, because the code depends on the index. |
| — | `Employee_companyId_email_key` (removed) | Nothing to build. Expect the push to drop it. That is intended in 14553b0, where email becomes optional. |

## Surprises

- **The M2/M3 risk isn't in this cutover.** The Invoice unique already exists in production, so M3 collisions show as failed creates (P2002), never as rows. FinancialPayment has no receipt unique at either commit. DEPLOY-PATH §2's "if invoices hold duplicates, `db push` fails" can't happen on this path [E].
- **`db push` ignores partial indexes but drops every other unknown index** [E]. Any hand-made index on production that isn't partial (a performance index, say) disappears silently at cutover. The survey's `indexesPresent` shows only the surveyed collections. A full `getIndexes()` listing of production before cutover would catch the rest.
- **A failed `db push` leaves a half-applied schema with the old code still running**, and drops run first [E].
- **Which database is production?** `scripts/upgrade-xamar-demo.ts` (14553b0) refuses the database `skyproperty` and calls it "the production database". `M2-M3-historical-survey.md` described a `skyproperty` database (1 Company, 2 Invoices) on the cluster in the old `.env` as **development**. Either production lives on another cluster under the same name, or that survey looked at production. This needs the human's answer. I didn't connect to anything to check.
