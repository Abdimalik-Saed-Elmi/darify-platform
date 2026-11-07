# Review A4: section A's operator-document edits (commit 93beb9e)

The reviewer was independent and read-only. **Nothing from the runbook was executed**, and `copyData.js` and its history were not opened. The reviewer had no file-writing tool, so the orchestrator saved this file verbatim from its hand-back on 2026-11-07.

**What was read:**
- `CONTEXT.md`;
- `docs/decisions/`: ADR-019, ADR-036, ADR-037, ADR-041, ADR-047 and ADR-048;
- `git show 93beb9e` for the five paths it changed;
- `docs/briefs/b8/A-report.md`;
- `DROPLET-RUNBOOK-review.md`, as the standard to judge against;
- round 5: R5-D-5, R5-D-7 and R5-B-6.

**Code checked:**
- **sukaan-api `bb33179`** (the production baseline copy): `prisma/schema.prisma`, `src/middlewares/auth.ts`, `AuthController.ts`, `CompanyUsers.Controller.ts`, `seed.ts`, `demo-company.ts`;
- **`spike/three-lines-integration` (`9fad621`):** `scripts/indexes-up.ts`, `src/config/uniqueness-cutoff.ts`, `src/lib/partial-unique-indexes.ts`, `package.json`, `tsconfig.json`, `scripts/deploy.sh`, `validate-database-url.js`;
- **`36ed122`:** `ruled-edge-decision.ts` and the files of the frozen crossings.

## Verdicts

| # | Item | Verdict |
|---|---|---|
| 1 | N2.0, demo logins off | READY WITH FIXES (R-1, R-2, R-5, R-9, R-10, R-11) |
| 2 | Vercel pre-flight | READY WITH FIXES (R-3, R-4, R-14, R-15) |
| 3 | Cutover §7.1 | READY WITH FIXES (R-12, R-13) |
| 4 | ADR-019 / ADR-041 amendments | READY WITH FIXES (R-7) |
| 5 | Consistency | READY WITH FIXES (R-6, R-8) |

## What holds

- **Fields and collection.** In `bb33179:prisma/schema.prisma`, model `User` has `id … @map("_id") @db.ObjectId`, `email String @unique`, `isActive Boolean @default(true)` and `isDeleted Boolean @default(false)`. It has no `@@map`, so the collection is `User`.
- **Who is refused.** `auth.ts:117` (`if (!user.isActive)`) gives 403 `USER_INACTIVE` on every `authenticate` route. Login refuses at `AuthController.ts:285` and `:716`.
- **N2.0's filter cannot touch a non-demo user.**
  - `:1251` selects `{ email: { $regex: "@(skydemo|hamarhomes)\\.test$" }, isActive: true, isDeleted: { $ne: true } }`. That is identical to step 7's "of which active" query at `:913`.
  - `:1256` updates `updateMany({ _id: { $in: ids }, isActive: true }, …)`, and `ids` come only from that query.
  - `.test` is a reserved top-level domain, and the regex is anchored with `$`.
- **The ids round-trip exactly.** `:1255` prints `ids.map((i) => i.toHexString())`, and the rollback at `:1870` reads them back with `ids.map((h)=>ObjectId(h))`.
- **The rollback restores exactly what changed.** It sets `isActive:true` on the printed ids only, and every one of them was `isActive:true` before. The ids are printed before the update (`:1255`), so they survive a failed update.
- **The expected output is stated** (`:1270`), and every "Bad" line has a pre-made action (`:1272-1275`).
- **The pre-flight is read-only.** `:32` says "Change nothing, and never click 'reveal' on a value". The answer is copied into 6.1 (`:753`), 6.4's row (`:801`) reads 6.1, and 10S.4 (`:1192`) reads 6.4.
- **§7.1's command matches the script's own header** (`indexes-up.ts:6`).
  - `ts-node` and `tsconfig-paths` are devDependencies. `deploy.sh` runs a plain `npm ci`, and the same pattern already runs `db:phase0:*` and `db:seed:demo`.
  - A's correction is right on each point:
    - `tsconfig.json` has `rootDir ./src`, so `dist/scripts/indexes-up.js` is never built;
    - `indexes-up.ts:66` refuses a missing `DATABASE_URL`;
    - `:69-70` refuses a missing `--confirm-database`;
    - `validate-database-url.js:7` loads `.env` itself, so `deploy.sh`'s environment doesn't have it.
  - The script enforces its variables:
    - `uniqueness-cutoff.ts` has no default, requires a zone and applies `assertCutoffNotInFuture`;
    - the equality of the two values is enforced before connecting, and under `--dry-run` too;
    - `--down` needs neither value;
    - a `CONFLICT` gives `ok:false` (`partial-unique-indexes.ts:174-176`), which exits 1.
- **The ADRs carry all three statements round 5 required:**
  - the only platform → core edge the check can see and permit (ADR-019:22, ADR-041:29);
  - 8 frozen edges that may only shrink (ADR-019:24, ADR-041:30), matching `DECIDED_PRE_PORT_PLATFORM_TO_CORE` at `36ed122` (6 code, 2 schema);
  - the 3 unseen `include` reads (ADR-019:25, ADR-041:31).
- **The totals still add up:**
  - Part A: 2 h 30.
  - Part B, with step 17: 3 h 45.
  - Night 2: 2 h 45.
  - Overall: 6 h 40.
  
  Both insertions are marked as not in the totals.
- **The cross-references resolve:** N2.1, 7.2, 7.4's "Bad" list, 5.3, 6.1 and 10S.4.

## Defects, most severe first

### R-1 · Medium · touches the live server
**Where:** `DROPLET-RUNBOOK.md:1272-1275`.

Every "Bad" branch of N2.0.3 says "go on to N2.1", but N2.0.4 ("Remove the user now", `:1277`) comes after them. So on any Bad path, a `readWrite` user on production stays live for up to six hours, with its password on the clipboard.

**Fix:** make each Bad line read "do N2.0.4, then N2.1".

### R-2 · Medium · touches the live server (exposure)
**Where:** `:1241`, which grants role `readWrite` on database `<<APP DB>>` with the collection left empty.

That is write access to every production collection, including `FinancialPayment`, `Invoice` and `User`.

**Fix:** set the collection to `User`.

### R-3 · Medium · touches the live server
**Where:** `:28-30` and `:38-43`.

The check covers only Vercel accounts he can log into. It ignores the case R5-D-7 exists for: a project owned by someone else, such as a former developer. `vercel.json` and `"vercel-build"` were committed by somebody.

**How it fails:** he has no account, so P1 answers no. 10S.4 then kills the password on night 1, and a third-party copy breaks. That is a guess at night.

**Fix:** add a read-only GitHub check of the `server-skyproperty` repository: Settings → GitHub Apps / Integrations, and the Deployments and Environments lists. If Vercel appears there with no matching project of his, the answer is "don't know".

### R-4 · Medium · fails closed, but defeats R5-D-7
**Where:** `:40-41`.

"Any project" that has `DATABASE_URL`/`MONGO` variables, or whose repo matches `*server*`, `*api*` or `*backend*`, gives "yes". He runs many unrelated projects.

**How it fails:** an unrelated match skips 10S.4, and the leaked password stays live.

**Fix:** count only projects connected to `server-skyproperty` or `sukaan-api`, or on the `skynova.dev` or `elitews.so` domains. Any other match is "don't know (other project ____)".

### R-5 · Medium · evidence
**Where:** `:1263`, "use the `read -rs` form from 7.4's 'Bad' list, with `runbook-demo-off` in place of `runbook-ro`".

This makes the operator compose a command. 7.4's form runs `scheduler-check.js` and tees into `07-scheduler.txt`, so changing only the username overwrites night 1's evidence and never runs N2.0. That breaks rule 2.

**Fix:** write out the full fallback block.

### R-6 · Medium · an omission
**Where:** `:18`.

It still says night 2 begins at "Night 2: resume here", but N2.0 sits above that heading (`:1231`). So he skips the same-day item R5-D-5 put at the top of night 2.

**Fix:** start night 2 at N2.0.

### R-7 · Medium · the ADR overclaims
**Where:** ADR-019:24 says "6 code crossings (all model reads)", and ADR-041:30 says the same. At `36ed122`, two of the six are writes:
- `CompanyProfileController.ts:256`, `prisma.document.create`;
- `CompanyController.ts:244`, `tx.document.create`.

**Fix:** say "6 code crossings (4 reads, 2 Document writes)".

### R-8 · Low
**Where:** `:18` and `:1285`.

The 22:00 rule doesn't allow for N2.0's 20 minutes. If N2.0 starts at 21:50, N2.1 begins at 22:10, the rule says stop, and night 2 is lost.

**Fix:** "With N2.0, start by 21:40."

### R-9 · Low · daylight only
**Where:** `:1870`, `… \| tee …` inside a table code span.

It is the only `\|` in the runbook. Copied from the raw file, it passes a literal `|` and `tee` to mongosh as script files. The rollback also has no grey block and no password-prompt fallback.

**Fix:** move it into a fenced block under the table.

### R-10 · Low
**Where:** `:1254`, `if (ids.length !== EXPECTED) … quit(3)`.

The exact-count check aborts on any drift between nights and leaves every demo login active. The script prints `db.getName()` but never checks it.

**Fix:** guard on `db.getName() === "<<APP DB>>"`, and proceed when 0 < found ≤ EXPECTED plus a small margin. Or accept the abort and say so in the runbook.

### R-11 · Low · accuracy
**Where:** `:1237`, "so is every token it already holds".

`optionalAuth` (`bb33179:auth.ts:254-291`, `/auth/check`) does not check `isActive`. S4 arrives only with step 14. So an inactive demo token still gets a "logged-in" answer there, while its API calls are refused.

### R-12 · Low · fails closed
**Where:** `BASELINE-CUTOVER-plan.md:179-180`.

The two values are equal only because the operator types the same instant twice. The script refuses a mismatch (exit 2).

**Fix:** `export UNIQUENESS_CUTOFF="$RELEASE_WINDOW_START"`.

### R-13 · Low · fails closed
**Where:** `BASELINE-CUTOVER-plan.md:175` and `:183`.
- **(a)** "would have exited 2" is wrong: a missing `dist` file gives node's `Cannot find module`, which exits 1.
- **(b)** "every later deploy sets it again" has no route for the re-enabled Actions workflow (§6). Every automated deploy would stop at the index step, after `prisma db push` has already run.

**Fix:** flag (b) beside the undecided `DATABASE_URL` question.

### R-14 · Low
**Where:** `:28`.

With no Vercel account, "Continue with GitHub" may lead into sign-up or an OAuth grant.

**Fix:** "If it offers to create an account, stop: the answer is no."

### R-15 · Low
- The step 17 send list doesn't name `n2-0-demo-off.txt`. The tarball includes it anyway.
- Item 10 still asks about Vercel without pointing to the pre-flight.
- If N2.0 runs alone on the next evening, no step 17 runs to send the ROLLBACK-IDS.

## Not counted: older, or outside the diff

- `:16` says "3 h 40 min (4 h 10 min)", where the table says 3 h 45 (4 h 15). This predates 93beb9e.
- The architecture test's failure messages still say "The Person identity port is the only platform -> core edge" (`ARCHITECTURE-TEST-report.md:421-468`). That is code, outside A's diff.
- **`bb33179:src/prisma/seed.ts:245-256` upserts `global@gmail.com` (GLOBAL_ADMIN) with password `12345678`, written in the repository.** It is a repository-password login of the same kind as R5-D-5, but **N2.0's regex does not cover it.** Raise it with the human.

**Count: 15 defects (7 Medium, 8 Low).** Three are relevant to the live server: R-1, R-2 and R-3.
