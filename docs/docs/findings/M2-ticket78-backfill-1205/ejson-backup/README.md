# The EJSON backup the shared-fixture run takes first — and the two defects its own proof found

The ticket's criterion 4 asks for an **EJSON backup** before the backfill touches
`sukaan_b23_test`. This machine has **no `mongodump`** (only `mongosh` and the server are
installed), so `apps/api/scripts/m2/ejson-backup-database.mjs` takes it: one file per collection,
canonical (`relaxed: false`) Extended JSON, one document per line, ordered by `_id` so two dumps of
the same data are byte-identical. Canonical EJSON is the point — a plain JSON dump turns an
`ObjectId` into `{}`, a `Date` into a string and a `Decimal128` into a lossy number, and this
ticket learned the `ObjectId` half of that from its own journal.

**A backup nobody has restored is not a backup.** `prove-ejson-backup.sh` plants one document of
every awkward BSON shape, dumps, restores into an empty database, and compares the two with
`sha256-collections.mjs`:

```
00 plant every awkward BSON shape        exit 0 (expected 0)
01 sha256 the source                     exit 0 (expected 0)
02 dump                                  exit 0 (expected 0)
03 restore into an EMPTY database        exit 0 (expected 0)
04 restore REFUSES a non-empty one       exit 2 (expected 2)
05 restore REFUSES the shared fixture    exit 2 (expected 2)
06 sha256 the restored copy              exit 0 (expected 0)
07 source and restored sha256 equal      exit 0 (expected 0)
```

→ **`BACKUP FAITHFUL`: 2 collections, 0 differing** (`07-verdict.json`). The plant is synthetic on
purpose: what breaks a backup is **type shapes**, not row counts, and three documents can hold an
`ObjectId`, a `Date`, a `Decimal128`, a `Long` past 2^53, a `Binary`, a `Timestamp`, `MinKey`,
`MaxKey`, a non-`ObjectId` `_id`, a nested document, an array, an **explicit null**, and an
**ABSENT** field — plus one **empty collection**.

## The two defects this proof found in its own tooling, and both are the shape this programme hunts

**1. A pass about a run that never happened.** The first run's plant **failed** (it lived outside
the worktree, so `mongodb` did not resolve) and every step below it then passed about nothing: the
dump wrote a manifest naming **0** collections and the comparison answered
**"BACKUP FAITHFUL: 0 collections, 0 differing", exit 0**. Four scripts now **refuse an empty
answer** — `ejson-backup-database.mjs` in both directions, `sha256-collections.mjs`,
`compare-collection-sha256.mjs` and this proof's own judge — and the plant lives in `scripts/m2`
where its imports resolve. (The plant's assertion was also wrong, not the plant: it demanded three
explicit nulls where the three documents deliberately hold one SET, one EXPLICIT NULL and one
ABSENT field. Two, not three.)

**2. The restore silently dropped an empty collection.** `insertMany` of nothing creates nothing,
so the second run restored **1 of the 2** collections it had dumped and the proof answered
**`BACKUP NOT FAITHFUL … differing: ["Empty"]`, exit 1**. The restore now calls `createCollection`
for every collection the manifest names. **An empty collection is not nothing**: it can carry
indexes, and a lane reading one gets "collection does not exist" rather than an empty answer. It is
also why a lane copy taken by `copy-source-collections.mjs` makes an empty source collection show
up as `noCollection` instead of `emptyCollection` in the audit.

**And the dump now records the INDEXES**, replayed on restore and counted back from
`listIndexes` (`_id_` excepted, the server makes that one). A restore that hands back the rows
without the unique indexes hands back a different database, and this backup is the safety net for a
write to the reference fixture of the whole of Phase 1.

## Its limit, stated rather than assumed

The backup carries **documents and index specifications**. It does not carry views, collation
defaults declared at collection level, capped-collection settings, or server-side JS — none of
which `sukaan_b23_test` uses, and all of which a restore would silently omit if it did.
