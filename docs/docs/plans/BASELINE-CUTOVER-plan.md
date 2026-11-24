> **Superseded 2026-11-07 (ADR-049):** this plan moves the predecessor system's production droplet from `aebf690` to the Sukaan baseline. The current system has no production, so the cutover is void (ADR-049 V9). Its **data machinery is dormant, not deleted**: §2 surveys, §3 cutoff, §4 remediation, §7.1 `UNIQUENESS_CUTOFF`/`RELEASE_WINDOW_START` (ADR-049 D1–D6, D8, D11), reactivated by the first import of real data or the first deploy to a machine with existing records.

# Baseline cutover plan: from `aebf690` to the Sukaan baseline

**Date:** 2026-11-06 · **Status:** plan. Nothing in it runs until the human says go. **Decision:** ADR-037 (round 2 Q3, as amended).
**Evidence:**
- `docs/findings/DEPLOY-PATH.md` (the repos, what production runs, the process name)
- `docs/findings/UNIQUE-INDEX-cutover-check.md` (all 11 new unique indexes, how `db push` behaves, the partial-index proof)
- `docs/findings/M2-M3-historical-survey.md`

**Ordering:** survey → decide the cutoff → data remediation as its own operation → code step one (pull forward, staged) → code step two (switch origin, a no-op) → the baseline release (Tier 2, S6, partial indexes) → bake across one month-end → the step 1b snapshot (ADR-039).

---

## 0. What the evidence changed in this plan

1. **All 11 new unique indexes build on production as they are** [E].
   - Each sits on a collection that doesn't exist at `aebf690`, and arrives on the first-parent line in the same commit as its model.
   - Every key field is a required string, so there is no null-collision case.
   - The only condition: production really is at `aebf690`, with none of those collections present. Survey A2 checks this.
   - **None needs a cutoff, and none is dropped.** The code depends on all of them: the owner-invoice number retry, the `periodKey` guard, the find-then-create-then-catch-P2002 helpers and the journal catch-up's idempotency.
2. **DEPLOY-PATH §2 was wrong on one point**, now corrected there. `Invoice @@unique([companyId, invoiceNumber])` isn't new. It has been in the schema since `ed65b86` (2026-06-08) and in production since at least the 2026-10-01 push ("already in sync"). So M3 collisions in production are **failed creates** (P2002 after 20 retries), not duplicate rows.
3. **The duplicates that can't be indexed live in Tier 2, not in this cutover.** `FinancialPayment.receiptNumber` has no unique index at either commit. The M2 fix adds one, and history almost certainly holds duplicate receipt numbers that customers hold (count+1 races; a deposit settlement giving every invoice it covers the same number). **That index is the one that needs the partial-by-cutoff design**, and it is where hole one (remediation) and hole two (the circularity) actually apply. §3, §4 and §7 handle it.
4. **A hole in step one that the round-2 answer didn't name.** After Tier 1, the droplet is checked out on `aebf690` **plus the `-live` fix commits**, not on `main`. A plain `git pull` of `aksitsinc` `main`, which doesn't contain the Tier 1 fixes, would either refuse (diverged) or, if merged carelessly, **regress the security fixes**. Each stage of step one must carry the Tier 1 fixes. See §5.
5. **`db push` drops every non-partial index that isn't in the schema, silently** [E, local]. If anyone ever hand-made an index on production (a performance index, for example), the first push of step one removes it. Survey A2 lists every index on every collection first.
6. **`deploy.sh` has no step between `db push` and `pm2 restart`** where an index script can run. The release in §6 adds one.

---

## 1. Preconditions

| # | Precondition | Owner |
|---|---|---|
| 1.1 | The Tier 1 bake has passed (`TIER-1-bake-log.md` §4) | human |
| 1.2 | Q1 answered: the real API pm2 id, the checkout HEAD, what serves the web app | human |
| 1.3 | Q4 answered: a read-only production user, and the operator who runs the surveys | human |
| 1.4 | **Which database is production?** `scripts/upgrade-xamar-demo.ts` refuses the database name `skyproperty` as "the production database". `M2-M3-historical-survey.md` looked at a `skyproperty` database with 1 Company and 2 Invoices and called it development. Settle this before any survey: cluster host and database name, with no credentials in the answer | human |
| 1.5 | The `aksitsinc/server-skyproperty` deploy workflow is **disabled**. Every stage runs by hand, by id. Otherwise, if the SSH secret is ever fixed, a push to `main` triggers `git pull --ff-only origin main` on the droplet in the middle of the staging | human |
| 1.6 | **The Tier 2 code exists and has been reviewed** (M1, M2, M3, M9 and the M4 alarm; ADR-034). It isn't built yet. It is pre-Phase-0 defect work, built on its own branches, red/green, like Tier 1 | builder, ledger |
| 1.7 | No cutover day falls between the 1st and the 3rd of a month | human |

---

## 2. Surveys (read-only, run by the operator; aggregates only come back)

| # | Survey | Script / query | Decides |
|---|---|---|---|
| A1 | Droplet: `git log -1`, `git status`, and `pm2 jlist` (DEPLOY-PATH S1 and S3) | DEPLOY-PATH | The real starting point |
| A2 | For the 11 indexes: `collectionExists`, `dupGroups` and `nullKeyDocs`. **Plus a full `getIndexes()` listing of every collection**, names and keys only | `UNIQUE-INDEX-cutover-check.md` §3 (script in full), extended by a loop over `db.getCollectionNames()` | Whether step one's pushes are safe; which hand-made indexes a push would drop |
| A3 | **M2 receipts:** group `FinancialPayment` by `{companyId, receiptNumber}` with more than one row. Per Company: the number of groups, the rows involved, `firstDupCreatedAt`, `lastDupCreatedAt`, how many groups span several Invoices (deposit settlement) and how many fall within one day (races). **Also the highest numeric receipt sequence per Company per year prefix.** Count rows whose `createdAt` is missing or isn't a Date | M2-M3 survey query 1, extended | The cutoff; the counter floors; whether there are any partial-index escapes |
| A4 | **M3 invoice number space:** per Company per year, the count of `INV-YY-NNNN` numbers used, out of 10,000 | M2-M3 survey query 2 | The M3 fix's number space (§3, decision D3) |
| A5 | Production API logs: P2002 on `Invoice_companyId_invoiceNumber_key` per day | grep | How often M3 bites today |
| A6 | Did the pre-`aebf690` migration scripts ever run on production? (`migrate-owner-ledger-types`, `backfill-warehouse-kind-and-retail-stock`, `migrate-business-type-to-pm`) A count query for each script's "not yet migrated" predicate | the scripts' own `--dry-run` | Whether step one must run them first |

The operator pastes back counts and dates only. No ids or names leave production.

**A3/A4 floor bound (brief 6, round 4 Q4-3).** Run `scripts/counter-floor-survey.ts` (read-only; explicit `DATABASE_URL` and `--confirm-database`, like `indexes-up`). It prints, per Company and year, the floor M2 and M3 would derive and the counts, and flags any floor `> 2 × count + 10` (receipt count = all the Company's payments, the old count+1 base; invoice count = that year's `INV-YY-` invoices). It exits 1 while a flagged floor has no reviewed entry in the operator's explanations file (`--explanations <file>`; Company id, kind, year, floor, reason, reviewer; kept off the repo like R1's id-level list). Exit 0 is a release precondition. Decision: round 5 R5-A3-1.

**A7: rent credited twice on gateway-paid Invoices (round 5 R5-A2-2, changed default; brief 8 A).** Run `scripts/gateway-overpayment-survey.ts`. It is read-only, and it takes an explicit `DATABASE_URL` and `--confirm-database` like the two above. **It runs in the same session as A3 and the counter-floor survey. The three run together, before the release, not after it.** For each Company it prints the Invoices whose Payments' splits put rent over what was billed and that have at least one gateway (WaafiPay) payment (`rentOverGateway`), with the rent paid over (`rentOverGatewayExcess`). It also prints them in the split report's two groups:
- `RENT_OVER_WITHIN_TOTAL`: rent taken twice inside the Invoice's total. This is the defect, and staff clear it with "Fix split".
- `OVER_TOTAL`: the payer paid more than the Invoice billed. This is expected, and it waits for the row 11 fix (R5-A2-1a).

It also counts `overTotalWithinOver`: OVER_TOTAL Invoices where a charge is also over *inside* the total, beyond what the excess explains. Each hit line names the Invoice by its number and amounts only. **Exit 0 means it ran. It is a count for the release decision, not a gate.** The operator pastes back counts and amounts only, as for every survey in this section: the summary line and each COMPANY line's numbers, with no Company id and no Invoice number. **Why it runs before the release:** every row credited an Owner with rent the tenant never owed, and that rent may already have been paid out. Twelve is a correction exercise. Four hundred is a conversation with the client, and possibly with Owners, so the number goes to the human before he decides to release.

---

## 3. Decisions taken before the cutover (not during it)

| # | Decision | Default |
|---|---|---|
| D1 | **The cutoff instant `T`**, for the M2 receipt index. It must be later than A3's `lastDupCreatedAt`, and no later than the start of the release window (§6), so the data written under the old generator before the release can't fall after it | The minute the release window opens, written into this plan beforehand. Payment entry is paused for the window |
| D2 | **The receipt counter floors.** For each Company and year prefix, the new M2 counter starts **above** the highest historical sequence (A3). A new receipt can then never reuse a historical number. The partial index alone wouldn't stop that (UNIQUE-INDEX §6, gap b4) | Floor = historical maximum + 1 |
| D3 | **The M3 number space.** Random 4-digit numbers are spread across 0000–9999, so a counter that starts above the historical maximum would overflow at once. Options: (a) a counter in a new, wider format, such as `INV-YY-NNNNNN`; (b) a counter that skips numbers already taken. Issued numbers are never changed | **(a)**, a wider format for new numbers only. The ledger agent checks the PDF and statement layouts. To be confirmed by the human |
| D4 | Hand-made indexes found by A2: move each one into `schema.prisma`, make it partial, or accept that it is dropped | Into the schema, so the push keeps it |
| D5 | The stage boundaries for step one (§4). The human may approve a single move instead | Five stages |

---

## 4. Data remediation: its own operation, before any code changes

It is reversible on its own, and it changes no existing row.

| # | Action | Reverse |
|---|---|---|
| R1 | **The duplicate register.** A3's duplicate receipt groups are recorded in `docs/findings/M2-duplicate-register.md` as counts and dates per Company, by pseudonymous Company label. The operator keeps the id-level list off the repo. **No receipt is renumbered**, because customers hold them | — (documentation) |
| R2 | **Seed the receipt counters** at the D2 floors, one counter document per Company and year prefix, in the counter collection the Tier 2 M2 fix reads. The old code doesn't read it, so seeding it changes no behaviour | Delete the seeded counter documents |
| R3 | **Fix `createdAt` escapes, if A3 finds any** (missing, or stored as a string). These are historical, so they fall before `T`; the partial filter `createdAt: {$gte: T}` excludes them, and nothing needs changing. **Record them** instead: a document missing `createdAt` would also escape any later check | — |
| R4 | Re-run A3 after R2. Expect the same groups and the floors in place | — |

**R4 note (brief 6).** With the lazy floor (round 4 Q4-3), "floors in place" is checked by the floor survey in §2 (A3/A4 floor bound): it must exit 0 before the release, and after the release its `counter` column shows each created counter next to the floor it started from.

The data operation is finished, and checked, before step one starts. If step one is abandoned, R2 is reversed by its delete, and nothing else was touched.

---

## 5. Code step one: move production forward on the repository it already has

**The mechanism.** `deploy.sh` honours `BRANCH`. It runs `git fetch`, `git pull origin $BRANCH`, `npm ci`, the URL check, `prisma generate`, `db push`, the build, then `pm2 restart $PM2_ID`. Each stage is a branch on `aksitsinc/server-skyproperty`, pushed by the builder (not to `main`), and run by the root holder:

```bash
cd /root/server-skyproperty
git status --short          # must be clean
git log -1 --format=%H      # record it: the stage's rollback point
BRANCH=cutover/stage-N PM2_ID=<id from Q1> bash scripts/deploy.sh
```

**The stage branches carry the Tier 1 fixes (hole four, §0 item 4).**
- `cutover/stage-0` is the deployed Tier 1 head, `release/tier1-live` (`aebf690` plus the S1 and S4 pairs).
- Each `cutover/stage-N` is `cutover/stage-(N-1)` with the stage's last `main` commit **merged in**, so each is a fast-forward of the one before. Conflicts with the Tier 1 fixes are resolved once, in that merge, and tested there (red/green tests from the `-live` branches, plus the suite).
- By the last stage, the tree equals `14553b0` plus the Tier 1 fixes. That is exactly sukaan-api `main` once the baseline versions of S1 and S4 are merged there, minus `copyData.js`.

**The proposed stages** (D5; first-parent commits from `aebf690` to `14553b0`):

| Stage | Commits (first-parent) | What arrives | Run after `deploy.sh` |
|---|---|---|---|
| 1 | `282d61a`, `a710d6b` | T02 cash & bank foundation; T03 units of measure and stock batches. New collections: UnitOfMeasure and others | `migrate-units-of-measure-and-stock-batches.ts --dry-run`, then for real |
| 2 | `bb6fdaa`, `d9a41ca` | Owner Invoices, service charge rates, per-charge billing periods; T04 | — |
| 3 | `11f06a1` … `df80bb9` | T05–T08: suppliers, stock usage and adjustments, shop on stock batches, shop payments | `open-shop-product-stock-batches.ts --dry-run`, then for real |
| 4 | `c969375` … `81f1cd8` | T11–T15: **the books engine**, with postings from invoices, payments, owner money, stock and shop; opening balances and reports | `migrate-books-chart-of-accounts.ts --dry-run`, then for real |
| 5 | `0cdb683` … `14553b0` | T16 seeds (demo only); System Start and catch-up; the over-split payment block | The books catch-up and the health check (the ledger agent writes the runbook) |

**After every stage:**
1. The pm2 uptime postdates the deploy.
2. Re-run the Tier 1 outside probes (`TIER-1-bake-log.md` §3), so a stage can't quietly lose a security fix.
3. Smoke-test that stage's feature on a test Company.
4. Watch the error log for one working day before the next stage.

**Rollback of a stage:**
1. `git reset --hard <recorded rollback point>`, rebuild, `pm2 restart <id>`.
2. Collections and indexes the stage created stay. They're new and unread by the older code, so they're harmless.
3. Rows those collections gained are listed for the ledger agent before any re-run.
4. `db push` never drops a collection. Its index drops are limited to the A2 list, by D4.

**Before stage 4 (a hazard the ledger agent must clear).**
- From stage 4, the books engine posts every new document. From stage 5, **reading the books settings starts a background catch-up** (known-bugs row 14), which re-posts history.
- On production that is a large, unattended write, triggered by whoever first opens the page.
- The runbook decides who triggers the catch-up, when, and how its output is checked (the trial balance and the books health check) before users see the books.

**Single move instead of stages.** Approving D5 as "one stage" runs `cutover/stage-5` straight from stage 0. Staging stays available as the fallback: if the single move fails, roll back to stage 0 and stage it.

---

## 6. Code step two: switch the origin to `sukaan-api` (a no-op)

Preconditions:
- The final stage has baked for at least one working day.
- `sukaan-api` `main` holds the baseline plus the S1/S4 fix commits, merged by the human.
- `git diff --stat` between the droplet's HEAD tree and `sukaan-api` `main` shows **only** the deletion of `copyData.js`. Unrelated histories still diff by tree. If anything else differs, stop.

```bash
cd /root/server-skyproperty
git branch pre-origin-switch                                   # keep the old history reachable
git remote rename origin aksitsinc
git remote add origin https://github.com/Abdimalik-Saed-Elmi/sukaan-api.git
git fetch origin
git diff --stat HEAD origin/main                               # expect: copyData.js | 285 ---
git reset --hard origin/main                                   # tree changes by one deleted file
npm run build && pm2 restart <id>                              # rebuild to prove it; behaviour unchanged
```

- `.env` is untracked, so it is unaffected.
- `copyData.js` isn't imported at run time. Check that with `grep -rn copyData src dist` before the switch.
- **Rollback:** `git reset --hard pre-origin-switch`, and restore the old remote.
- Then: deploy secrets go on `sukaan-api` only, its workflow is re-enabled with `PM2_ID` set to the real id, and the `aksitsinc` workflow stays disabled.

---

## 7. The baseline release: Tier 2, S6 and the partial receipt index

This runs from `sukaan-api`, on a release branch merged to `main` by the human. Payment entry is paused for the window (D1).

1. **`deploy.sh` gains an index step** between `db push` and `pm2 restart`. The script's own invocation (its header, `scripts/indexes-up.ts`) is:
   ```bash
   npx ts-node -r tsconfig-paths/register scripts/indexes-up.ts --confirm-database <db name>   # idempotent; prints each index's state
   ```
   It is reviewed with the release. `--dry-run` is supported (ADR-001).
   - *Corrected (brief 8 A).* This line used to read `node dist/scripts/indexes-up.js`. That file is never built: `tsconfig.json` has `rootDir: ./src`, so `npm run build` emits nothing from `scripts/`. The script also refuses to run without `--confirm-database`, and without `DATABASE_URL` set explicitly in its environment: it does **not** read `.env`, and today's `deploy.sh` has `DATABASE_URL` only in `.env` (`validate-database-url.js` loads it from there). **How the release's `deploy.sh` puts `DATABASE_URL` into this step's environment is not decided yet, and the release review must decide it.** **Open with it, and decided by the same review (brief 9 A4, R-13 b):** how the re-enabled Actions workflow (§6) supplies `DATABASE_URL`, `RELEASE_WINDOW_START` and `UNIQUENESS_CUTOFF` to this step. Nothing routes them there today, so every automated deploy would stop at the index step, after `prisma db push` has already run. As written before, the step would have exited 1 on the night: the missing `dist/scripts/indexes-up.js` gives node's `Cannot find module`, which exits 1.
   - **`RELEASE_WINDOW_START` and `UNIQUENESS_CUTOFF` (round 5 R5-A3-3; ledger review condition 6; brief 8 A).** Both are **required environment variables with no default.** A missing value refuses the run (exit 2, nothing changed), and so does a malformed one or one without an explicit zone. **The two must be equal**: the same instant, the minute the release window opens (D1). The script refuses a cutoff before the window start (Q4-6), a cutoff after it (T must equal it, `066e2fb`), and a cutoff later than now (RC3). It applies these checks with `--dry-run` as well. `--down` needs neither value.
     - **What the operator sets.** One instant, written as ISO 8601 with a zone (for example `2026-11-20T19:00:00Z`), recorded here: `RELEASE_WINDOW_START = ____-__-__T__:__:__Z`. Then, in the shell that runs `deploy.sh`, before it starts, he sets the first variable to that text, and the second is copied from it, so the two can't differ by a typing slip:
       ```bash
       export RELEASE_WINDOW_START=<the recorded instant>
       export UNIQUENESS_CUTOFF="$RELEASE_WINDOW_START"
       ```
     - **When.** He may write the instant down beforehand, as the planned opening. He **sets** the two variables and runs `deploy.sh` only **after** that instant has passed and payment entry is paused (D1). Before it has passed, the script refuses, because T would be later than now. If the window opens late, he records the real opening minute instead and uses that in both variables, never the planned one.
     - **Every later deploy.** `deploy.sh` re-runs this step each time. Each run needs the **same two values**, and reports `EXISTS` (there is no maximum age, R5-A3-3). So the recorded instant is kept in the release record for good, and every later deploy sets it again, by the same two `export` lines. That covers a deploy run by hand; for the re-enabled Actions workflow there is no route yet (see the open `DATABASE_URL` question in item 1, R-13 b). If a later deploy sets a different instant, the index already in place no longer matches it. The run reports `CONFLICT`, changes nothing and exits 1 (`src/lib/partial-unique-indexes.ts`). With `set -euo pipefail`, that stops the deploy before `pm2 restart`.
2. The **M2 receipt uniqueness** is **not** an `@@unique` in `schema.prisma`. Prisma can't declare a partial index for Mongo, and a coexisting `@@unique` makes every later push fail (UNIQUE-INDEX §4). It is created by the index script:
   ```js
   createIndex({ companyId: 1, receiptNumber: 1 },
     { unique: true, name: "FinancialPayment_companyId_receiptNumber_key",
       partialFilterExpression: { createdAt: { $gte: T } } })
   ```
   - It uses Prisma's own name, so P2002 handling keeps working.
   - `db push` ignores partial indexes, so later pushes leave it alone [E].
3. **The M2 counter** issues numbers from the R2 floors, by atomic increment. It never issues a number at or below a historical one, which closes gap b4. `createdAt` comes only from `@default(now())` (gaps b6–b8).
4. **The M3 counter** issues numbers in the D3 format. The existing `Invoice` unique stays as it is.
5. S6 (`fix/s6-cancelled-membership`), and Tier 2's M1, M9 and the M4 alarm, go into the same release, with their red/green tests.
6. After the restart:
   - check `getIndexes()` on FinancialPayment;
   - make a test payment on a test Company, and check its number is above the floor;
   - attempt a duplicate insert on a test Company, which must be refused;
   - re-run the Tier 1 probes;
   - run the books health check.
7. **The circularity is gone.**
   - The data the index protects was fixed in §4, before any code moved.
   - The index is created by the same release as the generator that can't collide.
   - It covers only records from `T`, so history can't break it.
   - Each piece reverses on its own: the index by `indexes-down`, the code by the release rollback, and the counters by R2's delete.

---

## 8. Bake

- The bake spans **one month-end invoicing run** (ADR-037).
- Watched daily:
  - the error log, with P2002 broken out by index;
  - the books health check;
  - the trial balance;
  - the over-split report (`64fec5e`);
  - the Tier 1 probes, weekly.
- It passes when the month-end run completes with no new kind of error and the health check is clean.
- **Then the step 1b snapshot is taken** (ADR-039: the one snapshot for Phase 0).

---

## 9. Still open (for the human)

1. §1.4: which database is production.
2. D3: the M3 number format.
3. D5: five stages, or a single move with staging as the fallback.
4. Who writes and runs the books catch-up runbook (§5, before stage 4). The ledger agent drafts it; the human approves it.
