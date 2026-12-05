# Step 3: the mechanism for the 16, and a cheaper shape than the one the ruling named

The owner's ruling accepted: *keep the column at `C` for ordering, add a folded companion column for
search, and have the search sites compare folded-to-folded with a plain `contains`.* The fold is now
measured (`measure-case-fold.json`, exit 0) and so is the scope. Both say something about the
mechanism that is worth settling before it is built.

## What is measured and settled

- **The fold agrees with MongoDB.** 397 case pairs over Latin-1 Supplement, Latin Extended-A/B,
  Greek, Cyrillic, Letterlike Symbols and twelve named hard cases, asked of a real mongod in the
  application's own query shape. Candidate **F** (`src/lib/case-fold.ts`) diverges on **0**.
  Today's `lower()`/`ILIKE` path diverges on **4**, so the fold is strictly closer to MongoDB than
  what main does now.
- **PostgreSQL can compute the SAME fold.** Candidate **G** — ICU `upper`/`lower` with the four
  full-vs-simple characters protected by private-use sentinels — also diverges on 0, and
  `theApplicationFoldAndTheDatabaseFoldAreTheSameString` reports **0 differing of 397**: not merely
  the same yes/no, the same STRING. That is the property a companion column actually needs, since
  the column holds the database's fold and the needle carries the application's.
- **The scope.** 16 columns on 16 tables; **30** insensitive-search sites across **22** files touch
  them; 8 of the 16 are ordered on a paged read, so they are a membership risk in both directions.

## The shape the ruling named, priced

A companion column maintained by the APPLICATION needs, for 16 columns on 16 models: the column
added to **both** Prisma schemas, every write path that sets one of the 16 also setting its fold, the
lane fixture loader populating it on **both** arms, a backfill for existing rows, and the new field
hidden from responses on both arms or the Mongo arm's answers change — which the house rule for this
family forbids (the Mongo arm is pinned byte-identical). It also means 30 call-site edits.

## The same shape, maintained by the database instead

`ALTER TABLE x ADD COLUMN <col>_folded text GENERATED ALWAYS AS (sukaan_case_fold(<col>)) STORED`,
on PostgreSQL only, with `sukaan_case_fold` being candidate G. Then the ticket-53 translation
extension — which already rewrites `where` on the PostgreSQL arm and nothing else — rewrites
`{ col: { contains: s, mode: "insensitive" } }` into `{ col_folded: { contains: caseFold(s) } }`.

| | application-maintained | database-generated |
|---|---|---|
| Prisma schemas changed | both | PostgreSQL only |
| write paths changed | every create/update on 16 models | **none** |
| backfill needed | yes | **no** (the database computes it) |
| MongoDB arm's documents | gain a field | **untouched** |
| call sites changed | 30, in 22 files | **none** — one extension seam |
| what the search compares | folded vs folded | folded vs folded, identically |

It is the same mechanism in the same shape — a folded companion column compared with a plain
`contains`, no `mode: "insensitive"` and no collation anywhere in the path. What changes is only
*who maintains the column* and *who rewrites the query*, and both changes remove work rather than
add it. The risky part — whether the database's fold and the application's fold are the same string
— is the part already measured, at 0 differing of 397.

**It needs confirming rather than assuming**, because the ruling named a shape and this is a
variation on it, and because two things about it are worth a second opinion:

1. A column Prisma can SELECT but must never INSERT. Prisma 6.12 has no `@generated`, so the column
   is declared in `schema.postgres.prisma` and must be stripped from every write by the same
   extension that hides the translation-added columns today (`translation-added-omit.ts` already
   does exactly this for `legacyId` and the ADR-054 `companyId`). That machinery exists; it has not
   been pointed at a generated column before.
2. `sukaan_case_fold` must be IMMUTABLE for a stored generated column to be legal, and it depends on
   an ICU collation. That is a property to prove on the real container, not to assert — if ICU makes
   it non-immutable, the fallback is an expression index plus a rewritten predicate, which Prisma
   cannot express, and the mechanism falls back to the application-maintained column above.

## Not yet done, and not claimed

Steps 4 and 5 — the lane going green from nothing twice on the non-ASCII search with the plant, and
the gate — are untouched. The lane currently FAILS on exactly the case this mechanism exists to fix
(`review-pr61/lane-sees-the-class/`, 3 undeclared, `/data/length` among them), and that failure is
the regression test the mechanism has to turn green.
