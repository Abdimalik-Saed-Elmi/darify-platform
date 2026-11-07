> **Superseded 2026-11-07 (ADR-049):** the deploy path, Actions history, droplet and pm2 facts here are the **predecessor system's**. The current system has no production and nothing to deploy to. What remains true and useful: the code lineage (`sukaan-api` = `server-skyproperty` at `14553b0` minus `copyData.js`), and the `copyData.js` credential leak, which stays on the owner's list (ADR-049 U13).

# Deploy path: sukaan-api versus server-skyproperty

**Date:** 2026-11-06
**Method:** read-only `git` on both repos, bare clones of the current `aksitsinc` remotes into a scratch folder, and `gh run list` / `gh run view --log` for GitHub Actions history. I did not touch the server or any database.
**Evidence key:** [E] = observed in git or Actions logs. [I] = inference.

## One-line answer

**They share no git history, but they hold the same code.** `sukaan-api` is one squashed commit (`bb33179`). Its file tree is identical to `aksitsinc/server-skyproperty` `main` at `14553b0` (2026-10-15), except that `copyData.js` was deleted. A `git pull` from one into the other can never fast-forward. The real gap is between what production last deployed and the baseline, and it is large.

## Findings

### 1. The repositories [E]

| | sukaan-api | aksitsinc/server-skyproperty |
|---|---|---|
| Root commit | `bb33179` (2026-11-06, "Initial commit: Sukaan API baseline") | `f91a1c1` (2026-05-09) |
| Commits | 1 on `main` | 68 on `main` (the local clone at `c:\dev\property-management-system` has stopped at `6c14c74`, 31 commits; it is **stale**) |
| Shared commits | **none**. `git merge-base` has nothing to work with, and neither repo contains any object from the other's history. | |
| Content | `git diff --no-index` of `14553b0` against `bb33179`: **1 file changed, 285 deletions** (`copyData.js` only) | |

`copyData.js` holds a hard-coded `mongodb+srv://user:password@…` connection string, and it is **still in `aksitsinc/server-skyproperty` history and at `main`**. I didn't print the value. → round 2, F4.

The frontends are the same. `sukaan-web` `09a6374` equals `aksitsinc/fr-skyproperty` `main` `04602d2` (2026-10-15), minus 14 files under `.cursor/`.

### 2. What production last deployed [E]

These come from GitHub Actions on `aksitsinc/server-skyproperty`, the workflow "Deploy server to DigitalOcean":

| When (UTC) | Commit | Result | Where it stopped |
|---|---|---|---|
| 2026-06-14 | `9c5d7fe`, `b94a9c6` | success | — |
| 2026-06-15 → 2026-09-28 | 20 pushes | **all failed** | e.g. 09-02 and 09-28: `validate DATABASE_URL`. Its error message was "password contains "@" and must be URL-encoded" |
| 2026-09-30 | `3ddd551` | **success** | — |
| **2026-10-01 14:15** | **`aebf690`** | **success: the last successful deploy** | `prisma db push` reported "already in sync"; build; **`pm2 restart 14`** |
| 2026-10-06 → 2026-10-15 | `2d2348c`, `e168202`, `5b95517`, `14553b0` | **all failed** | `ssh: handshake failed: unable to authenticate`. The deploy credentials stopped working |

- **[I]** So the droplet checkout is probably at **`aebf690`** (2026-10-01), unless someone pulled by hand since then.
- **Gap from `aebf690` to the Sukaan baseline:** 20 commits, **218 files, +36,362 / −3,923 lines**. They include the whole books engine (T11–T16), stock batches, Owner Invoices, the posting of invoices and payments to the books, and "cancel/reverse replaces delete".
- **Schema gap:** 79 → 96 models, +1,428/−569 schema lines. There are 11 new unique indexes, among them `OwnerInvoice @@unique([companyId, invoiceNumber])`, `OwnerInvoicePayment @@unique([companyId, receiptNumber])`, `JournalEntry.postingKey @unique` and `@@unique([ownerId, periodKey])`.

**What this means for Tier 1:** a deploy of the S1/S4 branches is not a four-line change. **It is a cutover carrying six weeks of money code**, and `deploy.sh` runs **`prisma db push`** against the production database. ~~If the existing invoices already hold duplicate `(companyId, invoiceNumber)` pairs, building that unique index fails part-way through `db push` [I].~~ **Corrected 2026-11-06 [E]:** that index isn't new. It has been in the schema since `ed65b86` (2026-06-08) and in production since at least 2026-10-01. All 11 new unique indexes sit on collections that don't exist at `aebf690`, so they build as they are (`UNIQUE-INDEX-cutover-check.md`). The index that history can break is Tier 2's receipt-number unique (`BASELINE-CUTOVER-plan.md` §0). There is also the M2/M3 survey that couldn't be run. Behaviour on this path changes for every user, not just for the security fix.

### 3. Which process serves production [E, with an I]

The pm2 table printed by the 2026-10-01 deploy shows:

| pm2 id | name | status |
|---|---|---|
| 11 | `property-server` | **stopped** |
| 12 | `property` (frontend) | **stopped** |
| 14 | `skysafar-server` | **online**, restarted by that deploy |

- That deploy used `PM2_ID=14`, the default at the time.
- On 2026-10-10, `5b95517` changed the default to `PM2_ID=property-server`. That is **id 11, which is stopped**.
- The Sukaan baseline carries `PM2_ID=property-server`.

**[I]** Possibly the live API is pm2 id 14, misnamed `skysafar-server`, running from `/root/server-skyproperty`. If so, the baseline `deploy.sh` would **restart the wrong process**:
- It would start id 11, which may bind the same port or fail on it, and it may start with its own environment.
- It would leave id 14 serving the old code.

**The Tier 1 fix would not reach users, even though the deploy reports success.** Only the server can confirm which process listens on the API port (S3 and S4 below).

### 4. Frontend [E]

- `aksitsinc/fr-skyproperty`'s deploy workflow has **27 runs since 2026-06-14, all failed**. pm2 `property` (id 12) is stopped.
- So whatever serves the web app is **not** this workflow: possibly Vercel's Git integration or a manual build.
- That affects S2, which is in the frontend. → round 2.

### 5. sukaan-api and sukaan-web already tried to deploy [E]

- Pushing the baseline to `main` on 2026-11-05 triggered both repos' "Deploy … to DigitalOcean" workflows.
- Both failed in 8–9 s with `missing server host`, because those repos have no secrets.
- **If someone adds `DO_HOST` and the SSH secret to sukaan-api, the next push to `main` will SSH in and `git pull` the droplet checkout's own `origin`.** That is `aksitsinc/server-skyproperty`, not sukaan-api. So it would deploy `aksitsinc` `main` (`14553b0`, the six-week gap above) and **not the Tier 1 fix**. [E: deploy.yml; I: the droplet's origin]

### 6. The scheduler (correction to `SCHEDULER-in-production.md`)

- That finding said the predecessor had the scheduler live through 2026-08-18. That was **based on the stale local clone**.
- The current remote shows **`337d6fc` (2026-09-02) commented `startAutomationScheduler()` out**. It is also commented out at `aebf690` (`src/index.ts:339`), the last commit deployed.
- **[I]** So if production runs `aebf690`, **the scheduler is off**, and it has been off since the 2026-09-30 deploy.
- The 2026-06-14 build had it **live** (daily at 02:00). It ran from mid-June to 2026-09-30, unless pm2 was restarted on other code.

## The cutover

The first Tier 1 deploy has to be planned as a **repo cutover with a schema push**, or deliberately avoided. Two options, for the human to choose (round 2):

- **(a) Hot-fix on what is live.** Cherry-pick the S1, S2 and S4 diffs onto `aebf690` in `aksitsinc/server-skyproperty` (or onto the droplet's actual HEAD), and deploy only that. The bake then measures the security fix alone.
  - The S1 diff touches `services/jobs/*`. ~~Its `membership-expiry` part doesn't exist at `aebf690`, so it must be re-cut and re-tested there.~~ **Corrected 2026-11-06 [E]:** every file S1 and S4 touch has the same blob at `aebf690` and `bb33179`, so the fix code applies unchanged. Only the tests were re-cut, because `src/test-support/fake-prisma.ts` doesn't exist there. See TIER-1-fixes.md, "Ported to aebf690".
  - The cutover to sukaan-api happens later, as its own change, with the M2/M3 duplicate survey first.
- **(b) Cut over now.** Re-point the droplet to sukaan-api with a fresh clone (not a pull, because the histories are unrelated), fix `PM2_ID`, and run the duplicate-number survey before `db push`. This ships six weeks of money code inside the "security" bake, which is what ADR-017's clean bake is meant to avoid.

**Recommendation: (a).** It keeps the bake clean and the rollback simple, the same reasoning as decision D3.

## Commands to run on the droplet

These are read-only, apart from nothing; they are narrowed by the findings above. Paste the output back.

```bash
# S1  Which code is checked out, and from where
git -C /root/server-skyproperty remote -v
git -C /root/server-skyproperty log -1 --format='%H %ad %s'      # expect aebf690… (2026-10-01)
git -C /root/server-skyproperty status --short | head -20         # local edits? (the 06-15 → 09-28 failures and the
                                                                  #  "diverged" guard suggest someone has worked by hand there)
# S2  Is the scheduler call live in the checkout that is built?
grep -n "startAutomationScheduler" /root/server-skyproperty/src/index.ts
grep -n "startAutomationScheduler" /root/server-skyproperty/dist/index.js

# S3  Which pm2 process is the API, and what does it run?
pm2 jlist | python3 -c 'import json,sys;[print(p["pm_id"],p["name"],p["pm2_env"]["status"],p["pm2_env"].get("pm_cwd"),p["pm2_env"].get("pm_exec_path"),p["pm2_env"].get("pm_uptime")) for p in json.load(sys.stdin)]'
#   (prints id, name, status, cwd, script, start time. It doesn't print env values.)

# S4  Which process owns the API port that nginx/Caddy proxies to?
grep -rhoE "proxy_pass[^;]+" /etc/nginx/sites-enabled/ 2>/dev/null | sort -u
ss -ltnp | grep -E "node|PM2"

# S5  Is the scheduler running? (only if S2 shows it live)
pm2 logs 14 --lines 3000 --nostream | grep -iE "automation (scheduler|cron)" | tail -5
crontab -l 2>/dev/null; ls -la /etc/cron.d/

# S6  Frontend: what serves the web app?
ls -la /root/fr-skyproperty 2>/dev/null | head -3; git -C /root/fr-skyproperty log -1 --format='%H %ad' 2>/dev/null
grep -rhoE "server_name[^;]+|proxy_pass[^;]+" /etc/nginx/sites-enabled/ 2>/dev/null | sort -u

# S7  Spaces bucket for S2 (just the hostname, not the keys)
grep -E "^(DO_SPACES_ENDPOINT|DO_SPACES_BUCKET|SPACES_ENDPOINT|SPACES_BUCKET)=" /root/server-skyproperty/.env | sed 's/=.*\/\//=/'
```

Also needed, though not from the server: **why the deploy SSH credentials stopped working on 2026-10-06.** Was the key rotated on purpose, which is fine and means CI can't deploy until it is re-set, or was it lost? And who holds the root credentials?

## What changes in the docs

- `SCHEDULER-in-production.md`: superseded by §6 for the dates. B1 to B5 in round 2 are replaced by S1 to S5 here.
- Round 2 gains these questions: the cutover choice (a)/(b); the `PM2_ID` and process question; the copyData credential in `aksitsinc` history; what hosts the frontend; and the SSH credential loss.
