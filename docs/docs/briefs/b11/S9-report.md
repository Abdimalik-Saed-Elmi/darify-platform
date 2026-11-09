# Brief 11, section 9: the runnable demo

**Branch** `spike/b11-demo` from `origin/spike/b9-integration` @ `4c4008d`; worktree `C:\dev\sukaan-wt\b11-s9`; scripts in `C:\dev\sukaan-wt\.b11-s9-scripts\`; port 27189. Commits as abdimalik, no co-author line, pushed. Model: Fable (no subagents were started).

**Output for the owner:** `docs/DEMO.md` (this repo, written, not committed: docs commits are the orchestrator's).

## 1. What was built (sukaan-api, `spike/b11-demo`)

| Commit | What |
|---|---|
| `f1f4244` | `scripts/demo/{env,reset,start,stop,seed-three-lines}.ts`, `scripts/demo/tsconfig.json`; npm scripts `demo:reset`, `demo:start`, `demo:stop`, `demo:walkthrough`, `demo:typecheck`; `.gitignore` `.demo/`; `src/lib/digitalocean-spaces.ts` local storage driver; `src/index.ts` rate limit reads `RATE_LIMIT_MAX_REQUESTS` |
| `8dccdf2` | `scripts/demo/walkthrough.ts`: the scripted HTTP walkthrough |
| `7473e65` | `scripts/demo/mongo-check.ts`: the demo refuses a MongoDB on its port that serves another data folder; `DEMO_MONGO_DBPATH` override |

**One command to reset, one to start** (contract §5): `npm run demo:reset` (about 3 to 3.5 minutes on this machine), `npm run demo:start`; plus `npm run demo:walkthrough` and `npm run demo:stop`. Defaults for the owner: MongoDB on 127.0.0.1:27127 with its files under `<repo>/.demo/mongo`, API on port 4000, uploads under `<repo>/.demo/uploads`. All overridable (`DEMO_MONGO_PORT`, `DEMO_MONGO_DBPATH`, `DEMO_API_PORT`). No Atlas, no credentials, no Spaces: the signing key is a fixed, labelled, non-secret string; every provider variable is pinned empty so a `.env` on the machine cannot reach past it.

**The demo's own mongod.** `scripts/demo` reuses `scripts/golden-master/local-mongo.ts` (untouched) by pointing its `GM_*` settings at the demo's port, folder and database name. `ensureReplicaSet` reuses any server that answers on the port, so `reset` and `start` now ask that server (`getCmdLineOpts`) which `dbPath` it serves and refuse if it is not the demo's own folder (`mongo-check.ts`). See §6 for why.

**The seed goes through the Module services, not raw inserts** (contract §5):

- **Property management:** `seedDemoCompany` from `src/prisma/demo-company.ts`, called, not changed (it is the golden master's seed path): Hamar Homes, 3 Buildings, 42 Units, 6 Owners, 32 Tenants, 3 months of rent runs, payments, Owner Ledgers, Owner Invoices, payouts.
- **Entitlements:** a platform-staff login (`GLOBAL_ADMIN`) and `setEntitlement` for `assoc` and `sales`, `active`, with reasons and `EntitlementChange` rows. `ENABLED_MODULES=assoc,sales` is set by the demo environment (layer 0).
- **Users:** the admin gets a core Person linked to his login (so his attempt to clear a hold meets the real "nobody clears their own hold" rule, not "this login has no Person"); a second admin, Yusuf, with his own Person, who touches no deal.
- **Association:** `createAssociation` on Waberi Heights' twelve flats (three different Owners), quotas by flat size 700/850/950 bp summing to 10,000, a dedicated Cash & Bank Account as `moneyAccountId`; `createAssocBudget` ($2,400, last month), `runLevyRun` (12 levies, `LVY-2026-00001..00012`), `recordLevyPaymentNow` ($300 part payment, oldest first, `LRC-2026-00001`), `getAssocOwnerStatement`, `runAssocReconciliation`. The reconciliation prints `MATCHED` and all four terms (bank = fund − arrears + owner credit) plus its twelve checks, every one `ok`.
- **Real estate:** a Property "Jazeera Beach Plots" with four Units of type PLOT. Plot 14: `createTitleChain` (plot and parcel number, description, Address, coordinates to 4 decimals with `coordinateDecimals: 4`, accuracy 5 m), `addTitleLink` ×2 (a prior owner 2009–2017 and the seller, both with identity numbers), `addTitleEvidence` ×7 (sale deed, two witnesses with identity numbers and identity papers, elders' and municipal approvals, a tax receipt since acquisition, a coordinate survey), each paper stored through `uploadFile` (the local driver) and `recordDocument` as a private `TITLE_*` Document. Completeness **100/100**. Then `attachInventoryItem`, `createListing` (LISTED, $85,000), `openOffer` ($82,000), `reserve` ($5,000 into Salaam Bank), `startClosing`, `close` (CLOSED; the chain gains the buyer), and `handOverUnit` through `UNIT_HANDOVER_PORTS` (the route's composition root) into pm: sales role detached, Ownership moved, PM rental role attached, disclosure recorded.
- **Refused double sale:** Plot 14A, a second Unit record for the same land: same plot and parcel number, same Address, 11 m away, its own 100/100 chain with a different prior owner and seller; listed, offered, deposit taken, closing started, `close` → **refused**, `DoubleSaleHold` with `SAME_ADDRESS, SAME_COORDINATES, SAME_PLOT`. Not `NO_TITLE_CHAIN`. The hold stays open in the seed for the owner to look at.
- **Handover gates:** the buyer has a `PROPERTY_OWNER` login with a Person (`ensureOwnerPerson`) and an identity number; the plot has no Lease and no Invoices, so no pre-transfer rent is open; one buyer. The handover went through on the first try in every run.
- Plots 15 and 15A are prepared (owners with logins, buyers with logins, Plot 15's chain) for the walkthrough.

**Local storage stub.** The existing seam in `src/lib/digitalocean-spaces.ts` was the "not configured" fallback, which stores nothing and returns `fallback://` URLs. The demo needs the files to exist, so a dev-only local driver was added behind `LOCAL_STORAGE_DIR` (set only by `scripts/demo`): public and private uploads are validated as before, keyed exactly as before (`generateFileKey` / `generatePrivateFileKey`, so a private key still carries no filename), written to disk under the key, and stored as `local://<key>`; `generateSignedUrl` returns a `file://` URL; `deleteFile` removes the file. It takes precedence over Spaces so a developer's shell cannot send demo files to a real bucket. The private-storage test still passes (§4).

**Scripted walkthrough** (`npm run demo:walkthrough`): logs in as Ahmed and Yusuf over `/api/v1/auth/login`, then over the admin API: this month's budget, levy run, a $200 part payment, the owner statement, the reconciliation; Plot 15 into inventory, listing, offer, deposit, closing, close, handover to pm, unit history; Plot 15A's chain recorded over the title API with seven multipart uploads (completeness 100/100), inventory, listing, offer, deposit, closing, **close refused** with the hold's reasons in words and the first lines of `GET /holds/:id/print`; Ahmed's `CLEARED` refused (worked on the deal), Yusuf's `UPHELD` accepted, Ahmed's second close refused. Every step is narrated in plain words. `DEMO_WALKTHROUGH_FROM=hold` restarts at the double sale after a stopped run. It is meant to run once per reset and says so when run twice.

**PM on its existing screens:** sukaan-web is out of scope (contract §5); `DEMO.md` says where to point it and what it will show, and that the Owner Ledger is the owner statement.

## 2. The run output

**Two clean end-to-end cycles count** (`.b11-s9-scripts/cycle.sh`: stop any API, `demo:reset` from empty, `demo:start`, `demo:walkthrough`, stop the API), both on S9's own mongod (`DEMO_MONGO_PORT=27189`, `DEMO_MONGO_DBPATH=C:\dev\sukaan-wt\.mongo-b11-s9`, `DEMO_API_PORT=4189`), both with the data-folder check logged before anything was written:

| Cycle | Reset | Database check | API up | Walkthrough | Logs |
|---|---|---|---|---|---|
| 5 (Sun 01:07–01:12) | exit 0, 260 s | "serves C:\dev\sukaan-wt\.mongo-b11-s9 (the demo's own folder)" | ~26 s | exit 0, all 5 steps | `cycle-5-{reset,server,walkthrough}.log` |
| 6 (Mon 19:01–19:04) | exit 0, 153 s | same | ~20 s | exit 0, all 5 steps | `cycle-6-{reset,server,walkthrough}.log` |

Earlier runs (reset-1, reset-2, walkthrough-1, -2, -2b, cycles 3 and 4) are not evidence: see §8 (they reached section 11's mongod, or were interrupted, or hit the "not primary" race that `1bf2056` fixes). Their logs are kept under those names.

**What the reset prints** (cycle 6, verbatim apart from trimming):

```
Property Management: Hamar Homes, books from 2026-08-01, history August 2026, September 2026, October 2026
Entitlement: assoc is active for Hamar Homes (current use: full)
Entitlement: sales is active for Hamar Homes (current use: full)
Second admin: Yusuf Omar Geedi (yusuf.admin@hamarhomes.test); he touches no deal, so he may clear or uphold a hold
Association: Waberi Heights Owners' Association, 12 flats, 3 different Owners, quotas sum to 10000 basis points, effective 2026-08-01
Budget: $2,400.00 for October 2026
Levy run (CREATED): 12 levies, $2,400.00 in total, due 2026-10-05; numbers LVY-2026-00001 to LVY-2026-00012
Levy payment: Abdirahman Warsame Ali paid $300.00 on 2026-10-12, receipt LRC-2026-00001, applied part to 2 levy(ies) oldest first; owed before: $672.00
Owner statement (Abdirahman Warsame Ali, October 2026): 5 lines, arrears $372.00, credit $0.00, ties: true
Reconciliation (October 2026): MATCHED; bank $300.00, fund $2,400.00, owners owe $2,100.00, books net $0.00, difference $0.00
  ok  bank 300.00 = fund 2400.00 - arrears 2100.00 + owner credit 0.00 (= 300.00); difference 0.00
  ok  THREE_WAY / RECEIVABLE / OWNER_CREDIT / BOOK_BALANCE / FUND_LEVIED / BANK_RECEIVED / CASH / FOREIGN_CASH / OVER_APPLIED / RUN_TOTAL / LEVY_NUMBERS  (12 checks, every one ok)
Plot 14: title chain 100/100 (well evidenced): Cali Maxamed Nuur 2009-03-10 to 2017-06-20, then Warsame Dahir Guled; coordinates to 4 decimals, two identified witnesses, deed, approvals, tax receipt
Plot 14: listed at $85,000.00, Faadumo Cabdi Xasan offered $82,000.00, deposit $5,000.00 into Salaam Bank, closing, CLOSED; the chain now ends with the buyer
Plot 14: handed over into Property Management on 2026-11-09: sales role detached, Ownership moved to Faadumo Cabdi Xasan, PM role attached; disclosure recorded (subject to tenancy: false)
Plot 14A: title chain 100/100, listed, offer by Hodan Cumar Shire, deposit $4,000.00, closing; CLOSE REFUSED, hold raised: SAME_ADDRESS, SAME_COORDINATES, SAME_PLOT
Plots 15 and 15A: prepared for the walkthrough (Plot 15's chain 100/100; Plot 15A has an owner and a buyer, and no chain yet)
Done in 153s.
```

**What the walkthrough prints** (cycle 6, the load-bearing lines; the full 108-line narration is in `cycle-6-walkthrough.log`):

- Step 2: budget $2,500.00 for November 2026; levy run CREATED, 12 levies, $2,500.00 (Abdirahman 4 levies $700, Fadumo 2 levies $425, Khadija 6 levies $1,375), `LVY-2026-00013..00024`, due 2026-11-05; Abdirahman pays $200.00, fit "part", 2 levies touched, receipt `LRC-2026-00002`; his statement from 2026-10-01 to today: 10 lines, arrears $872.00, ties true; reconciliation for November **MATCHED**: bank 500.00 = fund 4900.00 − arrears 4400.00 + owner credit 0.00, 12 checks ok.
- Step 3: Plot 15 chain 100/100; inventory (dated from last month, see §5 item 2), listed $90,000 (`VACANT_POSSESSION`), offer $87,000 (seller defaulted to the one recorded owner), deposit $6,000 into Salaam Bank (RESERVATION), CLOSING, **CLOSED**, chain ends with the buyer; handover to pm on the day: detached / Ownership moved / attached, disclosure recorded; unit history 18 entries listing sales, core and pm lines in order.
- Step 4: Plot 15A chain recorded over the API (2 links, 7 multipart uploads), 100/100; inventory, listing $84,000, offer $81,000, deposit $5,000, CLOSING; **THE CLOSE IS REFUSED**: `SAME_ADDRESS`, `SAME_COORDINATES`, `SAME_PLOT`; the printable hold's first 14 lines shown (deal, buyer and seller with identity numbers, chain, plot).
- Step 5: Ahmed's `CLEARED` → "cannot be cleared by a user who raised or worked on deal …; another user, who has not, must clear it"; Yusuf's `UPHELD` accepted; Ahmed's second close → "Sale refused: possible double sale, hold … (upheld)".

## 3. Gates

| Gate | Result | Where |
|---|---|---|
| Golden master on `1bf2056` vs `three-base/golden-master-out/base-steps`, hook `scripts/phase0-through-step7.ts`, `--from-seed` a fresh copy of `t2-seed` | **31/31 files identical**; run exit 0, compare exit 0; slot 2 taken 19:05:56, released 19:07:56; mongod 27189 checked first ("serves dbPath C:\dev\sukaan-wt\.mongo-b11-s9") | `.b11-s9-scripts/gm-1.txt`, `b11-s9/golden-master-out/s9-1bf2056{,.log,.compare.txt}` |
| The demo seed does not change the golden-master seed path | `src/prisma/demo-company.ts` untouched (`git diff 4c4008d..1bf2056 -- src/prisma` is empty); the demo calls it and adds on top; the GM result above is the proof | |
| tsc (`npx tsc --noEmit`) on `1bf2056` | exit 0 | `tsc-2.txt` (and `tsc-1.txt` on `f1f4244`) |
| Demo scripts typecheck (`npm run demo:typecheck`, `scripts/demo/tsconfig.json`, strict, includes `local-mongo.ts`) | exit 0 | `demo-typecheck-2.txt` |
| Mongo suites live, all three gates set (`TIER2_INDEX_TEST_URL`, `TITLE_TEST_URL` = 127.0.0.1:27189; `ASSOC_MONGO_TEST_URL` = `.../b11_s9_assoc_test`), on S9's mongod, checked first | **12/12 files, 114/114 tests passed, 0 failed, 0 skipped.** Per suite: association 4, assoc-statements-fund 11, levy-payments 2, levy-run 7, unit-handover 28, hidden-traces 2, deal.service 4, double-sale 24, role-tables 3, counter-floor-survey 4, partial-unique-indexes 22, gateway-overpayment-survey 3 (the same counts as the b9 integration report) | `mongo-1.txt` |
| Demo end to end from a clean reset, twice | cycles 5 and 6, §2 | `cycle-5*.log`, `cycle-6*.log` |

## 4. Checks on every commit

- **Architecture test** (`src/architecture`) plus `module-switch-proof.test.ts` (the static scan that only the switched route files, the handover and the Unit's history import assoc or sales code: the demo seed lives under `scripts/`, outside the scan, by design) plus `digitalocean-spaces.private.test.ts`: **8 files, 138/138 passed** on `f1f4244`'s src tree (`arch-1.txt`) and again on `1bf2056` (`arch-2.txt`). src changed only in `f1f4244` (`digitalocean-spaces.ts`, `index.ts`); the three later commits touch `scripts/demo` only.
- **Crash-zeroed files:** every staged file was scanned for all-NUL content before each of the four commits; none found.
- **Check-without-merge** against the other pushed tips at the time (`git merge-tree --write-tree`): `origin/phase-0/boundaries` (merge-base `9043585`) clean; `origin/spike/b11-r7` (merge-base `4c4008d`) clean. No other b11 branch was pushed when checked (Sun 00:58). Section 9 is in no row of the contract's shared-files table; its src footprint is two files no other section names.
- **Full vitest** was not run (not a section-9 gate; the integration pass runs it). The suites that cover the two src files I touched were run (above).
- **No secrets:** every name, number, identity number, account number and e-mail in the seed and walkthrough is invented (`*.test` and `*.invalid`-style domains; the signing key is a labelled constant). No `.env` is read or written.

## 5. What doesn't work yet (for the owner, also in DEMO.md)

1. **No web screens for Association Management or Real Estate.** The walkthrough is the stand-in. sukaan-web was out of scope this run.
2. **A Unit put into sales inventory "now" cannot be handed over "today".** `attachInventoryItem` defaults `effectiveFrom` to the current instant; the handover's transfer date is a UTC day; `detachUnitRole` refuses `DETACH_BEFORE_ATTACH` ("The sales inventory role cannot end before it began"). Found by the first walkthrough run (which attached with no date); the demo now dates the role from the first of last month. Suggested fix (not made: it is module behaviour): the sales inventory controller should default `effectiveFrom` to the start of the business day, or the role rules should compare days. Either is small.
3. **No PM owner-statement PDF**: the Owner Ledger is the statement (as S3 warned).
4. **Title papers stay on disk** in the demo; cloud storage with signed links is built but needs an account.
5. **No SMS, WhatsApp, e-mail or OTP** in the demo (`LOGIN_ENV=development`; providers pinned empty).
6. **Handover into an association** is not demonstrated (the pm handover is).
7. **The hard-coded rate limit** was 100 requests per IP per 15 minutes; `.env.example` documents `RATE_LIMIT_MAX_REQUESTS` but `src/index.ts` ignored it. It now reads it (default unchanged, 100); the demo sets 2000 so the walkthrough (about 50 requests) can be run more than twice in a quarter of an hour.
8. **Coordinate precision from the web form** (spec 4.4.4) remains a release gate; the API and the demo pass `coordinateDecimals` explicitly.

## 6. RUN-DECISIONS

- **RD-S9-1. Seed and walkthrough both do a full cycle, on different months and plots.** The brief lists the levy run, payment, statement, reconciliation, closing, handover and refused double sale under the seed, and also asks for a scripted API walkthrough of the same flows. The seed does last month and Plots 14/14A through the services; the walkthrough does the current month and Plots 15/15A through HTTP. Nothing is done twice on the same records, and the owner sees both the services and the API exercised.
- **RD-S9-2. The walkthrough records Plot 15A's chain over the API, after Plot 15 has closed.** The same-coordinates and same-plot checks compare chains, not deals: had the seed created 15A's chain, Plot 15's own close would have been held. This also exercises the title API and the upload stub over HTTP.
- **RD-S9-3. The third user upholds the hold rather than clears it.** The brief says "so they can clear a hold". Clearing would let the second sale of the same land close, which is the wrong story for a demo; Yusuf upholds, and the narration says he could have cleared exactly the matched keys instead. The refusal of the admin's own clear is shown either way.
- **RD-S9-4. Staff Persons for the two admins.** A login with no Person "cannot clear at all"; linking the admin to a Person makes his refusal the real self-clearance rule, which is what the owner should see. (The golden-master seed path is untouched: these Persons are created only by the demo seed.)
- **RD-S9-5. The owner-facing defaults are 27127 / 4000 / `<repo>/.demo`,** not S9's 27189: the contract's port is for this run's scripts, and the owner's machine should not inherit it. My own runs used 27189 and `C:\dev\sukaan-wt\.mongo-b11-s9` through the overrides.
- **RD-S9-6. `NODE_ENV=test` for the seed, `development` for the API.** Under `development`, `src/lib/prisma.ts` logs every query; the seed makes tens of thousands. `test` is also the environment the golden master runs the same PM seed under.
- **RD-S9-7. Local storage driver rather than relying on the `fallback://` seam.** The brief allows "the existing seam if there is one"; the existing seam drops the file, so a `file://` link would open nothing. Dev-only, behind one variable, keys unchanged.
- **RD-S9-8. `src/index.ts` reads `RATE_LIMIT_MAX_REQUESTS`.** A one-line src change outside the demo folder; the documented variable was ignored and the default is unchanged.

## 7. Where the brief or contract was wrong, or thin

1. **The seed-vs-walkthrough overlap** (RD-S9-1): the brief puts every flow under the seed and then asks for a walkthrough of the same flows; it does not say whether the walkthrough re-does, reads, or extends. Extending was taken.
2. **"Both units need title chains with qualifying evidence, so that the refusal is a real DoubleSaleHold, not NO_TITLE_CHAIN"** is right, but incomplete: the chains must also be created in the right **order**, because the location and plot checks compare chains, not deals. A second chain created before the first sale closes holds the first sale. The S3 warning about `NO_TITLE_CHAIN` did not mention this.
3. **"Use the existing seam if there is one"**: there is one, and it is not enough (RD-S9-7).
4. **Port 27189 was not mine alone** (§6 below): the contract's port table is only as good as every section honouring it; the demo scripts now check the data folder of whatever answers, which the contract did not ask for and should.
5. **S3's demo warnings** were exact on the handover gates (owner login, open rent, joint buyers) and on the Owner Ledger; nothing in them was wrong.

## 8. The port collision (orchestrator note, 01:05)

Section 11 ran its own mongod on 27189 (dbpath `.mongo-b11-s11`) from 00:15 until the orchestrator stopped it at about 01:05. `ensureReplicaSet` reuses any server answering on the port, so my runs between 00:36 and 01:05 (reset-1, reset-2, walkthrough-1, -2, -2b, and the interrupted cycle 3) wrote their `sukaan_demo` database into section 11's server. They are **discarded** as evidence: the logs are kept in `.b11-s9-scripts/` under those names but nothing in §2 or §3 rests on them. From cycle 4 on, every run first asks the server on 27189 which `dbPath` it serves and refuses unless it is `C:\dev\sukaan-wt\.mongo-b11-s9`: the demo scripts do it themselves (`mongo-check.ts`, logged as "database check: ... serves ..."), and `.b11-s9-scripts/common.sh` does it for the golden master and the mongo suites (`assert_own_mongod`). The stray mongod that the interrupted cycle 3 had started on 27189 (dbpath `b11-s9\.demo\mongo`, the then-default) was shut down before cycle 4.

## 9. Eight lines

1. `spike/b11-demo` @ `1bf2056` (4 commits on `4c4008d`, abdimalik, pushed): `npm run demo:reset` / `demo:start` / `demo:walkthrough` / `demo:stop`, local mongod, no credentials, no Spaces.
2. The seed goes through the Module services: PM (the untouched Hamar Homes seed), Entitlements for assoc and sales, an admin plus a second admin with Persons, an association with quotas, budget, levy run, part payment, statement and a MATCHED four-term reconciliation, a 100/100 title chain, listing, offer, deposit, closing, handover into PM, and a refused same-plot double sale (`SAME_ADDRESS, SAME_COORDINATES, SAME_PLOT`, not `NO_TITLE_CHAIN`).
3. The walkthrough does the same two stories over the HTTP API for the current month and two more plots, narrated in plain words, ending with the admin refused to clear his own hold and the second admin upholding it.
4. Run end to end from a clean reset twice on S9's own mongod with the data-folder check logged (cycles 5 and 6: reset 260 s / 153 s, walkthrough exit 0 both times); earlier runs that reached section 11's mongod are discarded (§8).
5. Gates: golden master 31/31 identical vs base-steps (`src/prisma/demo-company.ts` untouched); tsc exit 0; demo typecheck exit 0; mongo suites 12/12, 114/114, 0 skipped; architecture + switch proof + private storage 138/138 on both src states.
6. src changes outside the demo folder: a dev-only local storage driver behind `LOCAL_STORAGE_DIR` in `digitalocean-spaces.ts` (keys unchanged, private test green) and `index.ts` reading the documented `RATE_LIMIT_MAX_REQUESTS` (default unchanged).
7. Found and not fixed (module behaviour; §5 item 2): a Unit added to sales inventory "now" cannot be handed over "today" (`DETACH_BEFORE_ATTACH`); the demo dates the role from last month. Also: chains compare by location and plot regardless of deals, so the order of chain creation matters (RD-S9-2).
8. `docs/DEMO.md` written for the owner (plain language, no identifiers, what each command prints, what no screen can do yet); not committed to the docs repo (orchestrator's).
