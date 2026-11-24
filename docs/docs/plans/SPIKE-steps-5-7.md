# Spike: Phase 0 steps 5, 6 and 7 (Person, Ownership, Unit History)

**Date:** 2026-11-06
**Repo:** `sukaan-api`, worktree `C:\dev\sukaan-wt\steps57`
**Rules applied:** ADR-048 (spike branches, stacked, nothing merged, golden master on every commit, the architecture test checked without merging).
**Status:** all three steps are committed, gated and pushed. Steps 8 and 9 were not started.

## Branches and commits

The branches are stacked. Each one was created from the tip of the one before, and none was merged.

| Branch | Commit | What it is |
|---|---|---|
| `spike/p0-step5-person` | `a5f87bf` | Harness-only commit: ids for a migration hook, and for new models, come from a side range (see §0) |
| | `330aaf2` | Step 5: core Person |
| `spike/p0-step6-ownership` | `c78ddbb` | Step 6: Ownership becomes core, `ownerShare`, one writer |
| `spike/p0-step7-unit-history` | `9696ac6` | Step 7: Unit History as core Unit Events |

Base: `676528b` (tip of `spike/golden-master-harness`). Every commit has the author `abdimalik`. No commit carries a co-author or attribution line.

## How every step was gated

- **Mongod.** Each run used its own `mongod`: `GM_MONGO_PORT=27120`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-steps57`. It was stopped at the end. No other database was touched.
- **Baseline.** The baseline was taken once, on unchanged `676528b`:
  `npm run -s golden-master:run -- --save-seed golden-master-out/s57-seed --out golden-master-out/s57-base`
  It saved 3423 documents. The manifest sha256 is `37de1812…be918`, the same as the harness proof's runs A, B and C.
- **Each step.** Each step ran as
  `GM_BEFORE_EXERCISE=<hook> npm run -s golden-master:run -- --from-seed golden-master-out/s57-seed --out golden-master-out/s57-stepN`
  and was then compared:
  `npm run -s golden-master:compare -- golden-master-out/s57-base golden-master-out/s57-stepN`
  The compare reports are `golden-master-out/s57-step{5,6,7}.compare.txt`, and the run logs are `s57-step{5,6,7}.log`.
- **`GM_ALLOW_EXISTING_INSERTS`.** It was never needed. The backfills insert only into new collections (`core_persons`, `core_unit_events`). They update existing rows with raw `$set` and insert nothing into them.
- **Round trip.** `scripts/phase0-roundtrip.ts` is new. It uses the harness mongod only, in a separate database, `sukaan_p0_roundtrip`. It:
  1. restores the seed;
  2. hashes every collection;
  3. runs the ups;
  4. runs the ups again, which must change no document;
  5. runs the downs in reverse;
  6. requires every collection to be byte-identical to its pre-up state.

  The reports are `golden-master-out/s57-step{5,6,7}.roundtrip.txt`.
- **Dry runs.** Every up and down script ran with `--dry-run` against the round-trip database (`golden-master-out/s57-dry-runs.txt`).
- **Tests and types.** Every commit passed the full `vitest`, `tsc --noEmit`, `golden-master:typecheck` and the new `phase0:typecheck`, which covers `scripts/phase0-*.ts`.
- **Architecture test.** For each step tip:
  1. a throwaway worktree, `C:\dev\sukaan-wt\tmp-arch57`, was created detached;
  2. `git merge --no-commit --no-ff spike/architecture-test` (`dfd3459`) was run;
  3. `node_modules` was junctioned to this worktree's;
  4. the register entries were added;
  5. `vitest run src/architecture` was run;
  6. `git merge --abort` was run, the junction removed and the worktree removed.

  Nothing was committed there.

## §0 A harness change: the gate itself changed (needs the ledger agent's review)

**Commit `a5f87bf`, harness only, landed before any product code (R2.1).**

The first step 5 trial runs differed in 3 of 28 files with no behaviour change: `invoices-after.json`, `payments.json` and `waafipay.json`. The cause is the WaafiPay reference, `INV-${invoiceId.slice(-8)}-…` (`waafi-invoice-payment.service.ts:62`). It embeds a raw piece of the harness's global id counter. R1 masks ids only as whole values. So any extra insert moved that counter, and with it the string:
- the backfill's 39 Persons in the hook moved it by 0x27;
- 2 Persons that the step 5 code creates at runtime moved it by 0x02.

The fix: `engineDefaults` gains a side id range. It uses the same scheme with a timestamp prefix one second before the frozen instant, which is still outside the leak-check window. The side range is used for:
- every insert inside `GM_BEFORE_EXERCISE` (`withHookIds`);
- on `--from-seed` runs only, every insert into a model whose collection doesn't exist in the seed (`setSideRangeModels`). That means models the base code never wrote, and `run.ts` prints them: `UnitEvent, Person`.

Side-range ids are strictly increasing, and hook rows sort before scenario rows. A run without a hook on a fresh seed is unchanged, so the `s57-base` baseline stays valid.

**Unproven, and for review:** the effect of this commit alone, without a hook, was not run as a separate golden-master comparison. The argument is that without a hook and without new models, the code path is unchanged. Each step's identical compare then shows the masked outputs are unaffected.

**A second harness touch, inside step 5's commit.** `scripts/golden-master/run.ts` now builds its client with `omit: FROZEN_RESPONSE_OMIT`, the same ADR-018 shim as `src/lib/prisma.ts`. Without it, the harness would test a client configuration that production doesn't run.

## Step 5: Person (`spike/p0-step5-person`, `330aaf2`)

**What changed**
- **Schema.** A new core model, `Person`, in collection `core_persons`. It has:
  - `kind` (INDIVIDUAL or ORGANISATION);
  - `origin`, which records provenance only (`BACKFILL_TENANT`, `BACKFILL_OWNER_USER`, `BACKFILL_COMPANY`, `RECORDED`);
  - `isCompanySelf`;
  - the ADR-026 identity fields: name, title, gender, email, phone, idType, nationalId, passportNumber, nationality, dateOfBirth and photoUrl;
  - **`emailNeedsReview`**, the ADR-038 fallback flag;
  - `isDeleted`, `companyId` and `userId`.

  `Tenant.personId` is added beside `Tenant.userId`. The User→Person link is stored on Person, because platform reads nothing.
- **Links are plain `@db.ObjectId` scalars with no declared Prisma relation.** The first architecture run with declared relations failed: Prisma's mandatory back-relations created two new platform mirror lists, `Company.persons` and `User.persons` (ADR-020, ADR-041(i)).
- **Indexes.** The up script creates two partial unique indexes: `core_persons_userId_unique` (at most one Person per login) and `core_persons_companySelf_unique` (one self Person per Company).
- **ADR-018 shim.** `src/lib/frozen-responses.ts` is the one named place. It is the client-wide Prisma `omit` that hides `Tenant.personId` from every existing response. Code that needs the field selects it explicitly. This works in practice: the backfill reads `personId` through `select`, and the reconciliation depends on it.
- **The Person service.** `src/areas/core/person.service.ts` is core and imports no module.
- **The pm link helpers.** `src/areas/pm/person-links.ts` holds them. The pm writers keep the Person current after every write:
  - Tenant create, bulk create, update, create-login, delete, and the passport-photo upload;
  - owner create, bootstrap, update and delete.

  The owner-occupier flow (`lease.service.ts`, two call sites) links a profile the flow itself created to the Owner's Person. After creation, `User.email` is never copied to `Person.email`, and `Person.email` is never copied to `User.email` (ADR-026).
- **The rules.** `src/areas/pm/person-backfill-rules.ts` is pure and has 22 tests. It covers:
  - the four ADR-024 conditions, each failing on its own;
  - a fabricated domain;
  - case and whitespace in emails;
  - email flagging;
  - a login with one profile, with several (deleted ones included), and an owner's login;
  - deleted flags;
  - owners without a Company;
  - idempotence;
  - each reconciliation failure.

**Backfill on the demo seed** (`scripts/phase0-step5-person-up.ts`):

| Persons created | Live | Deleted |
|---|---|---|
| Company (organisation) | 1 | 0 |
| Owner Users | 6 | 0 |
| Tenants | 32 | 0 |
| Owner-occupier profiles linked to the Owner's Person | 0 | 0 |

The counts reconcile by role. Every equation holds:
- company Persons = Companies;
- owner Persons = owner Users with a Company;
- tenant Persons = Tenants − owner-linked Tenants;
- all Persons = company + owner + tenant Persons;
- no Tenant is without a Person;
- deleted flags match.

During the scenario, the step 5 code created 2 further Persons (`RECORDED`).

**Logs produced:**
- `step5-candidate-log.json`;
- `step5-unlinked-login-log.json`, which also lists owners with no Company.

They are written to `PHASE0_LOG_DIR`, which defaults to `phase0-logs/` and is git-ignored because the logs hold personal data. Under the harness they go to `golden-master-out/phase0-logs/`. On the demo seed **both logs are produced and empty**: the seed has no owner-occupied lease and no login with two profiles.

**Golden master:** 28/28 identical, exit 0. Hook: `scripts/phase0-step5-person-up.ts`.
**Round trip:** idempotent and reversible. The up changes `Tenant` (32 docs) and `core_persons` (0 → 39 docs).
**Architecture test:** 55/55 pass. Register entry: `e("Person", "core", "ADR-003 (Person is core identity); CONTEXT.md", { collection: "core_persons" })`.

**Not done in step 5. Say this plainly to the reviewer:**
- **Readers aren't repointed to Person.** Every reader still reads `Tenant.displayName` and the other old fields, and owners' `User.name`. The writers keep the Person in step, so the copy stays valid, but ADR-026's "repoint readers" is still open. It is about 36 files that read `displayName` alone.
- **Platform-area writers don't maintain Person.** These are the company user screens (`src/controller/admin/user/**`), including linking or unlinking a login to a tenant profile, and the global user screens. Calling core from there would be a new platform→core crossing that the architecture test forbids. An owner created there gets a Person lazily, when an Ownership is opened for them (core `ensureOwnerPerson`). A tenant login linked there doesn't update `Person.userId` until the next pm write to that profile.

## Step 6: Ownership becomes core (`spike/p0-step6-ownership`, `c78ddbb`)

**What changed**
- **`Ownership.ownerShare Int?` is in basis points, and 10000 = 100%.**
  - **Why an integer:** ADR-042 requires the concurrent Owner's Shares of a Unit to sum to *exactly* 100%. MongoDB through Prisma has no Decimal, and a Float can't guarantee an exact sum. That is the same reason ADR-010 stores money in integer minor units, so the check is plain integer arithmetic.
  - **Why basis points:** they are the usual resolution for shares.
  - **Why optional:** only so the field is additive.

  Every row is backfilled to 10000, and the only writer always sets it. The limitation is in Open questions.
- **`Ownership.personId`** is the Owner's Person, beside `ownerId`. It is a plain ObjectId. Both fields are added to the ADR-018 omit.
- **The only writer.** `src/areas/core/ownership.service.ts` has:
  - `openOwnership`, which keeps today's behaviour: opening an active Ownership closes the other active one at its start date;
  - `changeOwnership`;
  - `writeOwnershipOccupancyCache`, which writes pm's cache until step 9.

  These callers were repointed to it:
  - `createOwnershipRecord`;
  - `OwnershipController` update and delete;
  - `UnitAssignmentController` clear and end-date;
  - `syncUnitOccupancy`.
- **The proof of one writer.** `src/areas/core/ownership-single-writer.test.ts` scans `src/` and `scripts/` for:
  - Prisma writes on the `ownership` delegate;
  - nested writes through `ownerships`;
  - raw commands naming `"Ownership"`;
  - mongodb-driver access.

  It has three exceptions, each with a reason: the purge tool, and the step 6 up and down scripts. It also fails if an exception goes stale. It **was proven to fail** on a deliberately added writer (a temporary file, removed afterwards).

**Backfill on the demo seed** (`scripts/phase0-step6-ownership-up.ts`):
- 40 Ownerships, 40 live and 0 deleted;
- `ownerShare` set on 40 (40 live, 0 deleted);
- `personId` set on 40 (40 live, 0 deleted);
- 0 Ownerships whose owner has no Person;
- the check passes: every row has `ownerShare` 10000 and its owner's Person, and no Unit has two active Ownerships.

The log is `step6-ownership-without-person.json`, and it is empty.

**Golden master:** 28/28 identical, exit 0. Hook: `scripts/phase0-through-step6.ts`, which runs step 5 then step 6.
**Round trip:** idempotent and reversible across steps 5 and 6.
**Architecture test:** 55/55 pass. Register entry: Person (as above). Ownership was already registered core.

## Step 7: Unit History (`spike/p0-step7-unit-history`, `9696ac6`)

**What "the existing Unit History screen" was taken to be.** No screen or endpoint is titled Unit History today. A search of the backend routes and the `Frontend/app` pages found none. The per-Unit history the API already exposes is two endpoints:
- `GET /units/:unitId/ownerships`;
- `GET /units/:unitId/leases`.

Both return non-deleted rows in startDate descending order. The view rebuilt from events is their *history*:

| Period | Fields |
|---|---|
| Ownership | ownership id, owner login id, startDate, endDate, isActive |
| Lease | lease id, tenant ids, startDate, contract endDate, terminatedAt |

Lease status, money and names are current state, not history, and are left out. **This is an interpretation, and it is open question 1.**

**What changed**
- **Schema.** A new core model, `UnitEvent`, in collection `core_unit_events`. It has:
  - `type`, `occurredOn`, `module` and `summary` (`{text, names, facts}`, self-contained);
  - `sourceKind` + `sourceRef`, which are opaque strings and never a module link;
  - `sourceDeleted` (ADR-030);
  - `personIds`, the optional `authorisedByPersonId` (ADR-044), `unitId`, `companyId` and `createdAt`.

  It has no `updatedAt`, because events are appended and never edited.
- **The rules.** `src/areas/core/unit-history-rules.ts` is pure and has 11 tests. It decides which events bring a Unit's events level with its rows. `src/areas/core/unit-history.service.ts` is the only writer of events. Writers hand it the current periods on a Unit, and the backfill is the same call, made once per Unit.
- **The writers.**
  - The core Ownership service emits after every write.
  - pm's `syncUnitOccupancy` now also hands over the Unit's lease periods (`src/areas/pm/lease-history.ts`). Every Lease writer already calls it after every Lease change: create, status change, terminate, expire, unit change or swap, delete.
  - Co-tenant add and remove call it directly, because they don't touch occupancy.
- **`authorisedByPersonId`** is null in the backfill, as ADR-044 requires. It is also null in live writes, because the acting staff User has no Person in Phase 0.

**Event types, and why each is needed.** The backfill writes only the first four.

| Type | Written by | Needed because (rebuilding without it breaks…) | Demo seed backfill | After the whole scenario |
|---|---|---|---|---|
| `OWNERSHIP_BEGAN` | backfill, live | every Ownership period | 40 written, needed by 40 Units | 43, needed by 41 |
| `OWNERSHIP_ENDED` | backfill (ended rows), live | an ended period's endDate and isActive | none in the seed | 2 (the two changes of Owner), needed by 2 |
| `LEASED` | backfill, live | every Lease period | 32, needed by 32 | 34, needed by 34 |
| `LEASE_TERMINATED` | backfill (terminated rows), live | terminatedAt, and the move-out end date the termination writes | none in the seed | 1 (Hodan Towers 403), needed by 1 |
| `CORRECTION` | live only | any other change, a soft delete (which withdraws the period) or a restore | never (checked: the backfill fails if it writes one) | none occurred |

All events on the demo seed are live, with 0 source-deleted.

**The rebuild test.** It is `checkUnitHistory`, run inside the hook (the run fails on a mismatch), and `scripts/phase0-step7-verify.ts` on the run's database after the scenario.
- After the backfill, the rebuilt view equals the rows' view on **42 of 42 Units**.
- After the whole scenario, which runs through the real handlers, it equals the rows' view on **42 of 42 Units** (`golden-master-out/s57-step7.post-scenario-verify.txt`).

**Golden master:** 28/28 identical, exit 0. Hook: `scripts/phase0-through-step7.ts`, which runs steps 5, 6 and 7.
**Round trip:** idempotent and reversible across steps 5, 6 and 7. The up changes `Ownership`, `Tenant`, `core_persons` (39) and `core_unit_events` (72).
**Architecture test:** 55/55 pass. Register entries:
```ts
e("Person", "core", "ADR-003 (Person is core identity); CONTEXT.md", { collection: "core_persons" }),
e("UnitEvent", "core", "ADR-012 (Unit History is a core timeline; source record refs opaque)", { collection: "core_unit_events" }),
```
No other model was added.

## Proven only by unit tests, not by data

The demo seed has none of the following, so each rests on unit tests alone:
- **ADR-024 linking:** an owner-occupied lease, the four-condition link, a candidate, a login with several profiles.
- **ADR-030 rows:** a soft-deleted Tenant, owner, Ownership or Lease.
- **A Correction:** a live `CORRECTION`, meaning an edit, soft delete or restore of an Ownership or Lease after the backfill.
- **A gap in the dates:** an Ownership ended without an end date, and a lease moved between Units.

The real logs, and the counts of deleted rows, will only be seen on the anonymised production snapshot.

Also not covered by the golden master: the Tenant create-login handler. It was restructured into update, sync and re-read, and its response shape is unchanged by construction, but no scenario exercises it.

## Assumptions production data could contradict (ADR-048 condition 4: if contradicted, redo, don't patch)

1. **ADR-024 condition 1** ("created by the system's own flow") is read as: the profile has no login and is a party to a Lease with `occupantType` OWNER. A flow-created profile whose lease rows were hard-removed would fail it and be logged as a candidate.
2. **Condition 4** is read as: the notes *contain* "Owner-occupied profile for ". If staff have edited or cleared those notes, the profile becomes a candidate instead of being linked.
3. **Email comparison** is trimmed and case-insensitive. One owner per email relies on `User.email` being globally unique.
4. **Logins with several profiles count soft-deleted profiles.** Production may have many logins with one live profile and one deleted one, and all of them would be left unlinked.
5. **Owner Users without a Company** get no Person, and their Ownerships no `personId`. There are 0 in the demo. The real number is unknown.
6. **No domain is marked fabricated.** Every owner Person is flagged `emailNeedsReview`, and so is every tenant Person whose email equals an owner's login email. When the domain report arrives, the human may want to clear flags on real domains. The flag is a field, so nothing needs redoing.
7. **`Tenant.displayName` may be null.** `Person.name` is then null, copied as it is.
8. **At most one active Ownership per Unit** is checked, and the step 6 check fails on a violation (reported, not corrected). If production has such Units, the step 6 run stops until a human decides.
9. **Unit History:**
   - an Ownership that is inactive but has no endDate gets `OWNERSHIP_ENDED` dated at its startDate, with `dateUnknown: true`;
   - a lease's moves between Units before the backfill aren't recorded anywhere, so its history starts on its current Unit;
   - a terminated lease's contract end before termination isn't recorded, so `LEASED` carries the end as it stands.
10. **Events are ordered by `createdAt`, then id.** Two events in the same millisecond in production are ordered by ObjectId, which is not guaranteed monotonic across processes.
11. **Index survival is unverified.** The partial unique indexes are created by the up script. Whether a later `prisma db push` in production keeps indexes it doesn't know about wasn't checked.
12. **Scale is unmeasured.** The backfills write row by row (Persons in one transaction per Tenant). Run time on production volumes is unknown.
13. **Lease writer coverage relies on them all calling `syncUnitOccupancy`,** as its contract says. This was confirmed by reading for create, status, terminate, expire, unit change, swap and delete, and by the scenario for create and terminate. The general lease-edit path wasn't exercised.

## Open questions

1. **Which screen is "the existing Unit History screen"?** None exists by that name. Is the ownership and lease history view above the right reference? If the human means something else (for example, including lease status), the event set changes, and step 7 is redone.
2. **`ownerShare` in basis points** can't represent a legal fraction such as 1/3 exactly; that would be 3333, 3333 and 3334. Should title shares be stored as a rational (numerator and denominator) instead? Nothing uses the field yet. Today every row is 10000.
3. **Renewals and extensions** that change a lease's contract end are written as `CORRECTION`, which ADR-012 reserves for errors. Should a lease change have its own type when PM asks for it? ADR-032 kept the set minimal.
4. **Should staff Users get a Person,** so that live events can set `authorisedByPersonId` (ADR-044)? Today it is always null.
5. **Platform-area writers of Tenant links and owner Users** can't maintain Person without a platform→core crossing. Should those writes move to pm or core, in step 11 or Phase 1?
6. **Owner-occupier identity.** When the owner-occupier profile shares the Owner's Person, should edits to the profile's name and phone flow to that Person, as they do now (email excluded)?
7. **The §0 harness change** needs the ledger agent's review before it is relied on by other steps. Steps 3 and 4 will hit the same embedded-id issue as soon as they insert anything.
8. **ADR-026's reader repointing** is the remaining work of step 5, and is large. It is needed before the step 13 drop of Tenant identity fields.

## What remains

- Step 5: repoint readers to Person (ADR-026), and make the platform-area writers maintain Person (open question 5).
- A ledger review of §0.
- Running all three backfills on the anonymised production snapshot, to see the real candidate and unlinked-login logs and the counts of deleted rows.
- Steps 8 and 9 were not started, as instructed.

---

## Orchestrator's independent checks (2026-11-06)

**The harness change is its own branch.** `a5f87bf` (side-range ids) is now on its own branch, `spike/golden-master-harness-r4`. It is `676528b` plus `a5f87bf`, it is pushed, and it is the base for every later step branch. Steps 5 to 7 already stack on it.

**The harness change does not weaken the gate.** Each check used its own `mongod` (port 27121):
1. **Without a hook, nothing changes.** A fresh run on `a5f87bf` (`orch-r4-fresh`) was compared with `s57-base`, which was made by the old harness `676528b`: **28/28 identical.** The agent had argued this but not run it.
2. **A real fault is still caught.** A hook (`orch-fault-hook.ts`, uncommitted) did two things:
   - inserted a row into a new collection, so it got a side-range id;
   - raised one Lease's rent from 350 to 350.01.

   The gate failed twice over:
   - **compare: 14 of 28 files differ.** They span invoice generation, payments, owner invoices and the owner ledger, plus the trial balance, journal lines, Cash & Bank and the health check. `350.01` appears in them.
   - **the leak check also failed the run,** because the raw insert carried a wall-clock `_id`.

   So the side range hides id shifts and nothing else.
3. **Step 7's gate reproduces.** It was re-run on `9696ac6` with `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed s57-seed`:
   - **28/28 identical**;
   - Person counts 1/6/32, all live;
   - 72 Unit Events (40 `OWNERSHIP_BEGAN`, 32 `LEASED`);
   - the rebuilt history matches on every Unit.

## Rehearsal replay (brief 6)

**Date:** 2026-11-06, 22:15–23:41 EAT.
**Branch and worktree:** `sukaan-api` `spike/p0-boundaries-rehearsal`, worktree `C:\dev\sukaan-wt\rehearsal`. It starts from `a5f87bf` (`spike/golden-master-harness-r4`) and is pushed with normal pushes only. Nothing was merged, and `phase-0/boundaries` was not cut (R5-2).
**Mongod:** its own, at `127.0.0.1:27126` with dbpath `C:\dev\sukaan-wt\.mongo-rehearsal`. It was stopped at the end.
**How it was built:**
- The conflicts were resolved in a second, detached worktree (`C:\dev\sukaan-wt\rehearsal-prep`, removed at the end).
- Each commit was then cherry-picked onto the rehearsal and gated there, one at a time.
- Each commit message was amended with its results before it was pushed. No pushed commit was rewritten.

**Every gate:**
- **Architecture test:** `vitest run src/architecture`.
- **Full suite:** `vitest run`, plus `tsc --noEmit`, `golden-master:typecheck`, and from step 5 `phase0:typecheck`.
- **Golden master:** `GM_BEFORE_EXERCISE=<cumulative hook> golden-master:run --from-seed golden-master-out/reh-seed`, compared with `reh-base`. The compare reports are `golden-master-out/reh-<x>.compare.txt`.
- **Round trip:** from step 5, `scripts/phase0-roundtrip.ts` runs every up from step 3 onward twice, then every down in reverse.

**Baseline.** `reh-base` was run on `a364644` with `--save-seed golden-master-out/reh-seed`.
- Against a plain run (`reh-plain`): **28/28 identical**.
- Against the earlier `s57-base`: **28/28 identical**.
- Manifest sha256: `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918`, the same as the harness proof.

| Commit | From | What | Architecture test | Golden master vs `reh-base` | vitest (files / tests) | Round trip |
|---|---|---|---|---|---|---|
| `13c87b6` | `ddfbd54` | area register and architecture test | gated with the next commit (as a pair) | gated with the next commit | gated with the next commit | — |
| `a364644` | `dfd3459` | ADR-041 rules | **55/55** | base, and plain run: 28/28 identical | 67 / 760 | — |
| `2ecbedf` | `a923c2c` | shared Prisma client options (the `FROZEN_RESPONSE_OMIT` mechanism) | 55/55 (with the next commit) | no hook: **28/28 identical** (`reh-harness`) | 67 / 760 | — |
| `f505908` | `fbff519` | harness types allow a null Building | **55/55** | as above | 67 / 760 | — |
| `1242356` | `d4660f3` | **step 3** Property, plus the register entry | **55/55** | `p0-step3-property-up.ts`: **28/28 identical** | 68 / 772 | proven in step 5's run |
| `9ff3a87` | `5f4fd17` | **step 4** Address, plus the register entry | **55/55** | `p0-step4-address-hook.ts` (3+4): **28/28 identical** | 69 / 784 | proven in step 5's run |
| `7aae176` | `330aaf2` | **step 5** Person, **with the one-shim fold**, plus the register entry and `phase0-through-step5.ts` | **55/55** | `phase0-through-step5.ts` (3–5): **28/28 identical** | 70 / 806 | 3–5: idempotent, reversible |
| `976a57b` | `c78ddbb` | **step 6** Ownership; its omit entries go in `FROZEN_RESPONSE_OMIT` | **55/55** | `phase0-through-step6.ts` (3–6): **28/28 identical** | 71 / 810 | 3–6: idempotent, reversible |
| `b48b525` | `9696ac6` | **step 7** Unit History, plus the register entry | **55/55** | `phase0-through-step7.ts` (3–7): **28/28 identical**; post-scenario verify 42/42 Units | 72 / 821 | 3–7: idempotent, reversible |
| **`1f32eac`** | new | **`LEASE_RENEWED`** (Q4-12), with the renewal proof | **55/55** | `phase0-through-step7.ts`: **28/28 identical**; renewal proof passes | 72 / 827 | 3–7: idempotent, reversible |

**No step failed, so the replay ran to the end.**

**Backfill counts, the same as on the original branches:**
- Properties 3, Units linked 42;
- Addresses 3;
- Persons 1/6/32, with 0 candidates and 0 unlinked logins;
- Ownerships 40;
- Unit Events 72 (40 `OWNERSHIP_BEGAN`, 32 `LEASED`).

After the scenario there are 43 `OWNERSHIP_BEGAN`, 2 `OWNERSHIP_ENDED`, 34 `LEASED` and 1 `LEASE_TERMINATED`, each needed.

**What the replay changed, against the source commits:**
1. **One shim (Q4-8).** The fold is in step 5's own commit (R5-C-3).
   - `src/lib/frozen-responses.ts` is never created.
   - `Tenant.personId` (step 5) and `Ownership.personId` and `ownerShare` (step 6) are in `FROZEN_RESPONSE_OMIT` in `src/lib/prisma-client-options.ts`.
   - `src/lib/prisma.ts`, `scripts/golden-master/run.ts` and `scripts/phase0-roundtrip.ts` all build their clients from `sharedPrismaClientOptions`.

   The address *rebuild* (`building-address-compat.ts`, "shim, part 2") is still a second file, because platform can't import core. That is R5-C-2.
2. **Area register entries** for Property, Address, Person and UnitEvent, as given in the SPIKE docs. They are in `src/architecture/area-register.ts` (`AREA_REGISTER`). `areas.ts` holds only the read rules (R5-C-1).
3. **Cumulative hooks.** `phase0-through-step5.ts` is new. The step 6 and 7 hooks now run step 4's hook (steps 3 and 4) first (R5-C-4).
4. **`LEASE_RENEWED`** (Q4-12, R5-C-5).
   - It is written when a running lease's contract end moves later or becomes open-ended, and nothing else changes.
   - The fold applies it to the end date only. The backfill never writes it, and the step 7 check fails if it does.
   - It is justified as the other types are. There are 6 unit tests. There is also `scripts/phase0-step7-renewal-proof.ts`, which drives `lease.update` → `syncUnitOccupancy` on the golden-master database after a run. The proof gave: `LEASE_RENEWED` written 1, needed by 1; `CORRECTION` (the shortening) written 1, needed by 1; history rebuilt on 42/42 Units.

**Not done in the replay:**
- **Step 5's readers are still not repointed.** `docs/plans/STEP-5-remainder.md` gives the count:
  - **37 files, about 43 hours**, repointable now;
  - plus 6 platform readers and 3 writers that wait on Q4-14.
- **The step 3 and step 4 round trips** are proven inside the step 5–7 round trips, which run their up and down scripts. Neither step was re-run alone with `GM_STEP4_ROUNDTRIP=1`.
- **Under machine load, each golden-master run took 7 to 10 minutes** (537 s for the base).

## Independent review of the rehearsal (brief 6)

**Reviewer:** an independent verifier who did not build the rehearsal. **Date:** 2026-11-06, 23:44–23:58 EAT.
**Read first:** `CONTEXT.md`, ADR-001 to ADR-048, `PHASE-0-plan.md` steps 3–7, round 5 (R5-C-1 to R5-C-8), `STEP-5-remainder.md`.
**Mongod:** my own, `GM_MONGO_PORT=27131`, `GM_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-review`. It is stopped. The worktree is back on `spike/p0-boundaries-rehearsal` at `1f32eac`, clean, with the client regenerated there. My outputs are in the git-ignored `golden-master-out/rev-*`. No commit and no code edit.

**Verdict: ACCEPTED WITH NOTES.** Every gate I re-ran reproduces. The one-shim fold is real. No response leaks a new field. Every replayed step is faithful to its source, apart from the differences the doc describes. The step 5 remainder is undercounted by 2 to 3 files, and it leaves out the writers that ADR-026 also requires. None of this blocks the rehearsal.

### 1. The gates, re-run
| Gate | Commit | Hook | Result |
|---|---|---|---|
| (a) golden master vs `reh-base` | `1f32eac` | `scripts/phase0-through-step7.ts`, `--from-seed reh-seed` (`rev-tip`) | **28/28 identical**, exit 0. Counts as the doc gives them: Properties 3, Units linked 42, Addresses 3, Persons 1/6/32, Ownerships 40, 72 events (40 `OWNERSHIP_BEGAN`, 32 `LEASED`), rebuilt 42/42 |
| (a) repeated, plus post-scenario verify and renewal proof | `1f32eac` | the same (`rev-tip2`) | 28/28 identical. Verify: 42/42 Units, 43/2/34/1. Renewal proof: `LEASE_RENEWED` written 1, needed by 1; `CORRECTION` (the shortening) written 1, needed by 1; 42/42 Units |
| (b) golden master vs `reh-base` | `7aae176` (detached, `prisma generate`) | `scripts/phase0-through-step5.ts` (`rev-step5`) | **28/28 identical**, exit 0. Side-range models: Property, Address, Person |
| Architecture test | `1f32eac` | none | **55/55** |
| Full vitest | `1f32eac` | none | **72 files / 827 tests**, all pass |

**The baseline is genuine.** The per-file sha256 of all 28 files in my tip run appear in the table in `PHASE-0-harness-proof.md`, so `reh-base` equals the original harness proof file by file, not only by its manifest hash. The manifest doesn't contain file hashes, so the manifest hash alone wouldn't prove this.

**Undescribed, harmless:** the seed records its code as `d64803b`, not `a364644` as the doc says. `d64803b` is the copy before the commit message was amended; `git diff d64803b a364644` is empty.

### 2. The shim
- `src/lib/frozen-responses.ts` is in no commit of `a5f87bf..1f32eac`: `git log` is empty and no tree in the range contains it. It exists only on the source branches (`330aaf2`, `c78ddbb`).
- `FROZEN_RESPONSE_OMIT` (`src/lib/prisma-client-options.ts`) holds every field Phase 0 adds to an existing model. I checked this against the schema diff for the range: `building.propertyId`, `building.addressId`, `unit.propertyId`, `tenant.personId` (step 5), and `ownership.personId` and `ownership.ownerShare` (step 6).
- **No leak was found.**
  - `src` has no `$queryRaw`, `$runCommandRaw`, `aggregateRaw` or `findRaw`. The mongodb driver is used only in a one-off backfill.
  - The only PrismaClient in `src` is `src/lib/prisma.ts`, built from the shared options.
  - The explicit selects of hidden fields are all internal (backfills, person-links, lease-history, unit-history).
  - The six `omit: BUILDING_ADDRESS_ID_OMIT` sites in `BuildingController.ts` (:217, :306, :499, :691, :852, :906) each call `rebuildBuildingAddressFields`, which deletes `addressId`, before the response and before the audit-log write, with no early return in between. The same holds for the `BUILDING_ADDRESS_ID_SELECT` sites in the Manager, PropertyOwner and UnitCompany controllers.
  - Unit create (`BuildingUnitController.ts:468`, :789) returns and audits the created row. The global omit hides `propertyId` there.
- **A note on coverage.** `src/test-support/fake-prisma.ts` ignores `omit`, so no unit test can see a leak. Only the golden master's 28 outputs on real MongoDB can. An endpoint outside those outputs is protected by Prisma's global omit alone.

### 3. Cherry-pick fidelity (`git range-diff`, source patch against replay patch)
| Source to replay | Differences | Described? |
|---|---|---|
| `d4660f3` to `1242356` (step 3) | + the Property register line; the message | yes |
| `5f4fd17` to `9ff3a87` (step 4) | + the Address register line; the message | yes |
| `330aaf2` to `7aae176` (step 5) | `frozen-responses.ts` isn't created; `tenant.personId` goes into `FROZEN_RESPONSE_OMIT`; the `run.ts` and `prisma.ts` hunks are dropped (`2ecbedf` already did them); `phase0-roundtrip.ts` uses `sharedPrismaClientOptions`; + `phase0-through-step5.ts`; + the Person register line | yes (R5-C-3, R5-C-4, R5-C-1) |
| `c78ddbb` to `976a57b` (step 6) | the `ownership` omit goes into `FROZEN_RESPONSE_OMIT`; the hook runs step 4's hook first | yes |
| `9696ac6` to `b48b525` (step 7) | the hook runs step 4's hook first; + the UnitEvent register line | yes |

The four non-step cherry-picks (`ddfbd54`, `dfd3459`, `a923c2c` and `fbff519`, to `13c87b6`, `a364644`, `2ecbedf` and `f505908`) are patch-identical. **No undescribed code difference.** One cosmetic point: the step 6 and step 7 hook headers still begin "the stacked Phase 0 spike". There is no new dependency in the range.

### 4. The step 5 remainder, recounted
**Method.** In the schema, eight of the eleven ADR-026 fields exist only on Tenant (and Person): `displayName`, `contactEmail`, `contactPhone`, `idType`, `nationalId`, `passportNumber`, `nationality` and `photoUrl`. The other three are shared with other models: `title` (Expense, MaintenanceRequest, Notification), and `gender` and `dateOfBirth` (Employee).
1. `git grep -w` at `1f32eac` for those eight fields plus `tenantWithUserSelect`, in non-test `src/**` and `scripts/**`, finds **55 files**.
2. A second search finds whole-row Tenant reads that name no field: `tenant: true`, `tenantProfiles`, `tenant.find*`, and nested includes, including multi-line ones. It adds 7 files.
3. A multi-line search for `title`, `gender` or `dateOfBirth` inside a `tenant` select finds nothing more.
4. I read and classified every hit by hand.

**Result: every one of the doc's 37 + 6 files is in my set, and each one is a real Tenant identity read.** The differences:

| File | Doc | Mine | Why |
|---|---|---|---|
| `src/areas/pm/lease-history.ts:28` | not listed | **reader** | Step 7 code (`b48b525`). It selects `tenant.displayName` and writes it into every lease Unit Event's `summary.names`. So the doc's statement "readers are unchanged since `330aaf2`" is wrong for this branch. Owner names come from `User.name` (`unit-history.service.ts:172`), not `Person.name` |
| `src/controller/admin/unit/UnitCompanyController.ts:67` | "covered by #18" | **reader** | A select constant can't rebuild anything. This response needs its own rebuild call, as each `BUILDING_ADDRESS_ID_SELECT` site has |
| `src/utils/tenant-access.ts:7` | not listed | borderline | It returns the whole Tenant row, which `getTenantById` spreads into its response (`...tenant`). It is counted only if the rebuild is placed here rather than in TenantController (#1) |
| `shop-account-rules.ts` (#36), `utility-customer-rules.ts` (#30) | readers | borderline | Pure functions over objects of Tenant shape. Under the doc's own design (rebuild the old keys at the read), they need no edit |
| validation, seed, scenario, step 5 copy code, other models, `TenantDocumentController.ts` | excluded | excluded | Agreed |

**My count: 39 repointable reader files** (the doc's 37, plus `lease-history.ts` and `UnitCompanyController.ts`). The range is 37 to 40, depending on the three borderline files. **The 6 platform readers agree.**

**What the count leaves out.** ADR-026 says "repoint readers **and writers**", and step 13 can't drop the fields until all of these are done:
- **pm writers of the old Tenant fields:** TenantController create, update and bulk; the owner-occupier profile create in `lease.service.ts`; `TenantDocumentController.ts:150`, which writes `photoUrl`. The doc deliberately excludes them as "pure writers", but they still write the old fields.
- **Step 5's own copy code** (`person-links.ts`, `person.service.ts`), which must be retired.
- **The demo seed and the scenario** (`src/prisma/demo-company.ts`, `scripts/golden-master/scenario.ts`). Both write the old fields, so changing them changes the golden-master seed itself.
- **Owner identity on User** (for example `User.phone`, which ADR-026 moves to Person). It isn't counted anywhere.

**Is the estimate method sound?** As an order of magnitude, yes. It is a per-file judgement plus a 4.5 h foundation, with tests included. But it isn't calibrated against the one repointing actually done (step 4's Address readers), and it covers readers only. **43 h is a lower bound for "step 5 finished", not an estimate of it.** Add about 2 to 3 h for the missed readers, plus the writer, seed and copy-code work listed above.

### 5. LEASE_RENEWED
It is justified. The rule (`unit-history-rules.ts`, `planSourceEvents`) is exactly R5-C-5: the lease isn't terminated, only `endDate` changes, and the end moves later or becomes open-ended. It is dated on the day it is recorded. The fold changes `endDate` only, and the backfill check refuses the type. The real-writer proof reproduces on my own database (section 1). The rebuild test shows that the type's information is needed. Its *meaning*, a renewal rather than a correction, rests on the ADR-012 amendment, as it should.

### Findings, most severe first
1. **The step 5 remainder is undercounted, and it leaves out the writers** (section 4). *Failure scenario:* step 13 is planned from the list of 37. `src/areas/pm/lease-history.ts:28` and `UnitCompanyController.ts:67` aren't repointed, so the identity drop breaks the build or the response there. The pm writers and the seed haven't been planned at all. *Fix in the doc:* add the two files, list the writers and the seed, and call 43 h a floor.
2. **The step 7 down script hard-deletes Unit History that no backfill can recreate.** `scripts/phase0-step7-unit-history-down.ts:17` deletes every `core_unit_events` row unconditionally. That includes the live-only `LEASE_RENEWED` and `CORRECTION` events, which the up script can't regenerate. Its header says nothing about this; step 5's down script does say the equivalent for Persons. *Failure scenario:* after the cutover, step 7 is reverted and re-applied. Every renewal and correction recorded in between is gone for good, against ADR-012 ("never deleted"). This was carried over unchanged from `9696ac6`; it is not a replay defect. *Suggest:* the down script refuses when it finds events with `createdAt` after the backfill, unless forced, or at least it says plainly that they will be lost.
3. **Low.** The test double ignores `omit` (section 2), so leak detection rests on the golden master's 28 outputs alone.
4. **Low.** `scripts/phase0-step7-verify.ts:17` builds a PrismaClient without `sharedPrismaClientOptions`, which differs from the stated pattern. It is harmless, because the script only reads.
5. **Low.** The seed's code is `d64803b`, not `a364644` as the doc says. They are tree-identical (section 1).
