> **Superseded 2026-11-07 (ADR-049):** this reviews a runbook whose server sections describe the predecessor system's production server; the current system has no production. Its findings on the credential-rotation steps (5, 6, 10, 11) remain useful; everything about the droplet, pm2, the hot-fix deploy and the bake does not apply.

# Review: `docs/ops/DROPLET-RUNBOOK.md`

**Date:** 2026-11-06. **Reviewer:** an independent verifier who didn't write the runbook. Nothing was run against the droplet, Atlas, a bucket or a database.
**Checked against:** `BRIEF-6.md` §D; round 2 Q1 (`PHASE-0-questions-round-2.md`); round 4 "Still waiting" (`PHASE-0-answers-round-4.md`); ADR-036 and ADR-047; `DEPLOY-PATH.md`; `SCHEDULER-in-production.md`; `WEB-APP-HOSTING.md`; the code at `C:\dev\sukaan-wt\live-api` (`aebf690` and `release/tier1-live` = `dd51458`) and `C:\dev\sukaan-wt\live-web` (`fix/s2-proxy-image-served` = `79e1274`).

**Counts:** 5 BLOCKER · 21 MUST-FIX · 13 NIT.

## What was verified and holds

- **Syntax.** All 46 `bash` blocks pass `bash -n` once placeholders are filled. The two embedded Python programs parse. The 87-line mongosh script passes `node --check`.
- **S1–S7 match `DEPLOY-PATH.md` "Commands to run on the droplet" command for command.** Only the S5 heading comment differs (N1).
- **Refs and commits.** These exist locally and on the `aksitsinc` remotes (`git ls-remote`):
  - `release/tier1-live` = `dd51458e…`, which is `aebf690` + `560e79f` + `54729e5` + `48a5599` + `dd51458`. It touches 7 files, with no `package*.json` or `prisma` change.
  - `fix/s2-proxy-image-served` = `79e1274…`, which is `72fd83c` + `669e23f` + `79e1274` and touches 3 files. `304e093` is an ancestor of `72fd83c`, so the bundle range in 15.1 is valid.
- **Step 8.** On `Abdimalik-Saed-Elmi/sukaan-api`, `b795bf7` and `410ff9d` are exactly as stated, and `branch -r --contains` matches.
- **Step 9.** All four workflow names are exact, and all four are `active`.
- **Neither ship uses `scripts/deploy.sh`.** Both restart by pm2 id.
- **`membership-expiry` is never used as a probe** (L1051).
- **The S1-0 discriminator works.** Before the fix, `companyId=runbook-not-an-id` goes to `prisma.company.findMany` and returns a 500 with "Malformed ObjectID". After the fix, the parameter is ignored (`getCompanyIdOrRespond`).
- **Markers.** `runJobNowForCompany` and `verifyTokenAndLoadActiveUser` exist only at `dd51458`. `validate-database-url.js` exists at `aebf690`.
- **The secret sweep (5.3) prints file names only.** I re-ran it on both local histories and got its "Expected" block exactly: 76 and 69 commits, the same files, and the same four cluster hosts.
- **Scheduler query: every model and field exists** in `live-api/prisma/schema.prisma`, with no `@@map`:
  - `Company`: `isDeleted`, `isActive`, `createdAt`
  - `Invoice`: `notes`, `status`, `balance`, `dueDate`, `companyId`
  - `Lease`: `status`, where `ACTIVE` is in `LeaseStatus`, and `endDate`
  - `CompanySettings`: `automationEnabled`, `autoInvoiceEnabled`, `autoInvoiceDayOfMonth`, `autoInvoiceHour`, `autoInvoiceLastRunAt`
  - `NotificationDelivery`: `dedupeKey`
  - `AuditLog`: `action`
  - `User`: `email`, `isActive`, `isDeleted`

  The note strings match `auto-invoice.service.ts:129` and `bulk-invoice-generate.service.ts`. The dedupe prefixes match `invoice-reminder-rules.ts:134-150`, `lease-expiry.job.ts:14` and `maintenance-idle.job.ts:71`.
- **The runbook holds no credential value.** None of the four leaked passwords occurs in it. The leaked usernames occur only as cluster names or incidental substrings. The only connection string is masked (L987).
- **Coverage.** All 7 brief items and all 6 round-4 "still waiting" items are present. Q5 is correctly left out as a non-terminal decision.

---

## BLOCKER

### B1. Droplet outputs that get sent can carry a GitHub token or other secrets (L142, L155, L310, L348–353)
**What's wrong.** Several blocks write raw lines into files that step 17 sends:
- S1 `git remote -v` (L142)
- S5 `crontab -l` (L155)
- 3.2 `git reflog` (L310)
- 3.3 `git remote get-url origin` (L348), `git reflog` (L350) and the `.bash_history` grep for `git (pull|checkout|reset|clone)` and `pm2 (start|…)` (L353)

`aksitsinc/server-skyproperty` is private and has **no deploy keys** (5.1, observed 2026-11-06). So an https checkout on the droplet can only pull with a token stored somewhere: often inside the remote URL (`https://ghp_…@github.com/…`), or typed in a `git clone https://<token>@…` that sits in `.bash_history`. A `pull <url>` reflog entry keeps the URL too. Likewise, a `DATABASE_URL=… pm2 start` history line or a cron `curl -H "Authorization: Bearer …"` would be copied verbatim.

**Failure scenario.** `03-3-builds.txt` contains `git clone https://ghp_XXXX@github.com/aksitsinc/…`. Step 17 tars it, and he sends the tarball.

**Fix text.** Add this line to step 1.2's helper block, and run it on the droplet at the top of step 2:
```bash
redact() { sed -E 's#(://)[^/@[:space:]]+@#\1***@#g; s#((PASSWORD|SECRET|TOKEN|KEY|DATABASE_URL|_URI)[A-Z_]*=)[^[:space:]]+#\1***#Ig; s#(Bearer )[A-Za-z0-9._-]+#\1***#g; s#(gh[pousr]_|github_pat_)[A-Za-z0-9_]+#\1***#g'; }
```
Then change every droplet `| tee /root/runbook/<file>` in steps 2, 3.1, 3.2 and 3.3 to `| redact | tee /root/runbook/<file>`. Add to the step 2 header: "The commands are unchanged; only their saved output is redacted."

### B2. The step 7 verdict calls the live cron of 2–30 September "pressed by hand" (L707–708, L760–763, L783, L843–849)
**What's wrong.** `SINCE` is 2026-09-02, and `ran` is true if `autoInvoiceLastRunAt`, the last auto invoice, **or any job reminder** is dated on or after `SINCE`. But `DEPLOY-PATH.md` §6 and `SCHEDULER-in-production.md` (correction) say the scheduler was **live until the 2026-09-30 deploy**. 2 September is only when the call was commented out in source.

So the daily reminder jobs and the cron all write traces between 2 and 30 September. Section 6 prints `YES` for every active Company. The 7.5 table, with S2 = OFF, then reads: "**Yes, by hand** for that Company (Run now, or a direct call to the API)." The script computes `ranAfterOff`, but the reading table never uses it.

**Failure scenario.** Every Company shows `YES`. He records "Run now was pressed for C01–C07", and the round-4 question gets the opposite of the true answer.

**Fix text.**
- In the script, replace L783 with:
  ```js
  const ran = (la && la >= OFFDAY) || (li && li >= OFFDAY) || (NafterOff[k] || 0) > 0;
  ```
- In the L760–763 aggregate, compute `NafterOff` the same way as `Nsince`, but with `s: { $gte: ["$createdAt", OFFDAY] }`.
- Change the printed label to `MANUAL RUN SINCE THE SCHEDULER WENT OFF (2026-09-30)`.
- Replace the 7.5 Question 1 table with:

  | S2 said | Section 6 says | Answer |
  |---|---|---|
  | OFF | `NO` for every Company | "No trace of a manual run since 2026-09-30" |
  | OFF | `YES` for a Company | "Run now (or a direct API call) for that Company after 2026-09-30; section 3 gives the minutes" |
  | LIVE | anything | "Not answerable from data; record and send" |

  Add one line under the table: "Activity between 2 and 30 September was the scheduler, not a person."

### B3. Step 7 reports "invoices went out" when a single invoice exists (L787–788, L853–856; the example at L836)
**What's wrong.** `ok(n)` is printed whenever `A+B+O > 0`, and L854 tells him that `ok(n)` means "invoices went out both months for that Company". The runbook's own example shows `C01 … 212` active leases with `2026-09 ok(4)`, which is about 208 invoices missing, labelled ok.

**Failure scenario.** The automation stopped, and staff hand-made a few deposit invoices. Every Company reads `ok`, and he records "no silent gap". That is exactly the case ADR-047 asks about.

**Fix text.**
- Replace the expression in L787–788 with a comparison against the June–August mean:
  ```js
  const base = ["2026-06","2026-07","2026-08"].map((m) => { const x = row[m] || {A:0,B:0,O:0}; return x.A + x.B + x.O; });
  const mean = base.reduce((a, b) => a + b, 0) / 3;
  ```
  Then label each month `ok(t)` if `t >= 0.8*mean`, `LOW(t of ~Math.round(mean))` if `0 < t < 0.8*mean`, and `MISSING` if `t === 0`.
- Change L854–855 to: "`LOW` or `MISSING` in 2026-09 or 2026-10 for a Company with active leases means invoices did not go out as before. Record the label and both numbers."
- Fix the example at L836 so that it matches.

### B4. Step 10's path table has no row for an output step 3.4 prints, and the obvious guess locks the app out (L386–389, L411–417)
**What's wrong.** 3.4 has three outcomes. The third, `same username as the app, different cluster` (L387), matches no row of the decision table:
- Row 1 needs "different user from the app".
- Row 2 needs "SAME USER AND CLUSTER".
- Row 3 needs "any **other** file". The app's own `.env` will be listed, because the username matches.

Atlas database users belong to a **project**, not a cluster. If that cluster is in the app's project, it is **the app's own user**. This outcome also appears whenever `.env` uses a non-SRV seed list (`ac-…-shard-00-00….:27017,…`), because `APPH` then never equals `cluster0.sth5l7s.mongodb.net`.

**Failure scenario.** A tired reader reads "different cluster" as the DIFFERENT path and changes the password. The live API keeps its pooled connections, then fails on the next reconnect or restart. That is the lockout the brief forbids.

**Fix text.** Add a fourth row to the L413 table:

| `same username as the app, different cluster` (any files) | **ABORT step 10 for that credential.** Record it. Send me `03-4-database.txt`. Don't change this user's password: in Atlas a user belongs to a project, and it may be the live app's own user. |

### B5. Without a root shell the runbook still allows "the Atlas half of 10", with no path decision (L121)
**What's wrong.** L121 skips step 3 and then says "5, 6, 8, 9 and **the Atlas half of 10** still work". The Atlas half is the DIFFERENT path. Only 3.4 decides whether a leaked user is the live app's user, and 3.4 has been skipped. Step 7 also needs 3.4's host, and nothing says what to do without it.

**Failure scenario.** No root shell. He rotates the `cluster0` leaked user in Atlas, it is the app's user, and production loses its database.

**Fix text.** Replace L121 with: "**ABORT if you cannot get a root shell at all:** skip steps 2, 3, 7, 10, 11, 14 and 15. Steps 4 (the four known buckets only), 5, 6, 8 and 9 still work. Send me `01-ssh.txt`. Rotation waits for step 3.4, because without it you can't tell whether a leaked user is the live app's."

---

## MUST-FIX

### M1. The date check silently uses UTC in Git Bash (L65, L102)
Git for Windows ships no `/usr/share/zoneinfo`, so `TZ=Africa/Mogadishu date` falls back to UTC without an error. Verified on this machine: at 22:58 EAT it printed `19:58 GMT`. The 1st-to-3rd rule happens to fail safe in most hours, but "(Mogadishu)" in 01-prepare.txt is wrong, and the check isn't what it claims to be.

**Fix text.** In L65 and L102, replace every `TZ=Africa/Mogadishu date` with `date -u -d '+3 hours'`, and `TZ=Africa/Mogadishu date -d tomorrow` with `date -u -d '+27 hours'`.

### M2. "Another night" doesn't say which steps to repeat (L16)
pm2 ids, the HEAD and the date can all change between nights, and the shell variables are gone.

**Fix text.** Append to L16: "On that night, before step 12: run block 1.2, block 1.3 (it must say GO), step 2's S1 and S3 lines, and step 3.1. Re-take the GATE with the new values. If `API_ID`, `WEB1_ID` or `WEB2_ID` changed, use the new ones."

### M3. The S2 OFF/LIVE reading rule doesn't match what `tsc` emits (L175, L195–197)
The live tsconfig has `"removeComments": true` and CommonJS output.
- **Scheduler off:** `dist/index.js` has **no** line naming `startAutomationScheduler`. The unused import is elided too. The "Expected" `<a few lines from dist/index.js>` (L175) is wrong.
- **Scheduler live:** the line is `(0, scheduler_1.startAutomationScheduler)();`. That contains no `startAutomationScheduler()`, so the L197 rule doesn't fire. Reproduced with the repo's `tsc`.

**Fix text.**
- Change L175 to `<nothing from dist/index.js>   [dist: no line at all when the call is commented out]`.
- Replace L196–197 with:
  - "`dist/index.js` printed **no** line → scheduler **OFF**."
  - "`dist/index.js` printed a line containing `startAutomationScheduler)()` → scheduler **LIVE**."

### M4. The "Expected" line count in 7.3 is wrong (L797)
The heredoc writes 87 lines, but "Expected" says `saved: 1xx lines`. A literal reader stops here.

**Fix text.** Change it to "**Expected:** `saved: 87 lines`."

### M5. Step 7 counts months in UTC, but invoicing runs at local night-time (L732, L757, L762, L769)
The job runs at `autoInvoiceHour` (default 2) local time. For UTC+3, 02:00 on the 1st is 23:00 UTC on the last day of the previous month, so each run is counted one month early.

**Fix text.** Add `timezone: "+03:00"` to every `$dateToString` in the script. For example: `{ $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "+03:00" } }`. Also change the section 1 heading to "Mogadishu months (UTC+3)".

### M6. A failed S1 discriminator is followed by "carry on", and the bake clock starts anyway (L1132, L1377)
If S1a shows `0` before the deploy, then `0` after proves nothing about the cross-Company hole. The bake rule at L1377 still counts it as expected.

**Fix text.**
- Replace L1132's last cell with: "`0` → open 12.2 again (B: both switches ON, Save changes). Re-run only the S1a line. Still `0` → **do not do step 14 tonight**. Record and send `13-before.txt`."
- Add to L1377: "and `13-before.txt` showed S1a `companiesProcessed: 1`."

### M7. `COMPANY_B` is never checked before a job runs on it (L1070–1072, L1111)
Before the fix, S1a runs `auto-generate-invoices` on whatever id is pasted. If that id is a real client with auto-invoices on, it generates that client's invoices.

**Fix text.** Insert before step 13's block: "As platform admin, open `https://property.skynova.dev/dashboard/global/companies/<<COMPANY_B>>`. The page must show `ZZ RUNBOOK TEST B`. If it shows anything else, ABORT step 13 and redo 12.1's 'Get B's id'."

### M8. Steps 13 and 16 are labelled READ-ONLY, but both write (L42, L45, L1102, L1331)
- Each runs `auto-generate-invoices` for test Companies, which writes `CompanySettings` and `autoInvoiceLastRunAt` through `getOrCreateCompanySettings`.
- Each blacklists a token.

The brief requires one of the two labels.

**Fix text.** Label both "**CHANGES SOMETHING** (test Companies A/B only: a job run and one logged-out token; no client data)". Add a rollback row: "13/16: nothing to undo; test data only".

### M9. The disk-space abort in 15.2 can't be obeyed (L1253, L1283)
`df` runs inside the same pasted block as `cp` and `npm run build`. "Stop before the cp" is impossible.

**Fix text.** Make `df` its own block before 15.2's main block:
```bash
WEB_DIR=<<WEB1_DIR>>; a=$(df --output=avail -BG "$WEB_DIR" | tail -1 | tr -dc 0-9); echo "avail ${a}G"; [ "$a" -ge 2 ] && echo DISK-OK || echo "DISK-LOW: stop step 15"
```
Then: "Go on only if it prints `DISK-OK`."

### M10. In 15.2, a failed checkout still builds and ships the old code (L1256–1258, L1283)
The lines aren't chained. If `git bundle verify`, `git fetch` or `git checkout` fails (for example, the dir isn't an `fr-skyproperty` clone, or an untracked file is in the way), `npm run build` builds the **old** code. Every abort check still passes: new BUILD_ID, API host present.

**Fix text.**
- After the checkout line, add: `echo "HEAD now: $(git rev-parse HEAD)"`.
- Add to L1283's abort list: "`HEAD now:` isn't `79e1274439910b7b39d7e0334dbe07d30d3462b5`".

### M11. The sudo-user alternative breaks every `root@` copy (L120, L134, L1158, L1239, L1390)
L120 allows a non-root login with `sudo -i`. Steps 14.1, 15.1 and 17 still `scp … root@$DROPLET:/root/runbook/`, and step 2 says `ssh root@…`.

**Fix text.** Replace L120's bullet with: "If you can log in only as another user with sudo, do Parts A and B (step 2 onward: `ssh <user>@188.166.79.112`, then `sudo -i`). **Skip Part C**: its copy commands need root ssh. Record it."

### M12. A "Record" line invites a written password, and record lines are sent (L123, L1396)
**Fix text.** Replace L123 with: "**Record:** How I log in: `ssh ______@188.166.79.112` · method: password / key (tick one; **never write the password**) · Who else holds root: ______."

### M13. Visibility *history* isn't checked, only today's visibility (L511, L533–538)
ADR-047 (a) asks for "its visibility". A repository that was briefly public exposed the credential to everyone, and `private=true` today doesn't show that.

**Fix text.** Add to the 5.2 B search list:
- `repo:aksitsinc/server-skyproperty action:repo.access`

Then add a record item: "Visibility ever changed (repo.access events): none / dates ____".

### M14. The DIFFERENT path can break another live product, and its rollback is a judgement (L415, L963, L1033, L1421)
The 3.4 "other files" scan only covers the droplet. A product on another host, such as K4, that uses one of the three older users breaks at midnight. L1033 then says "Don't restore the old password", and L1421 says "change that thing to a **new** user". Neither says which thing or how.

**Fix text.**
- Add to 6.4's reading table: "Any **successful** login by the leaked user in the window from K1 or K4 → that credential's step 10 path is **ABORT** (something of yours uses it). Record it."
- Replace L1421's undo with: "Something of yours broke: re-run step 6.4 for that user. Record the failing IP and time. Send. Leave it broken until daylight. Don't restore the old password."

### M15. The known-IP list asks him to classify IPs (L623–624)
"Every other server you yourself run" and "IPs from 3.3 that are yours or a named colleague's" are judgements. A wrongly whitelisted ssh IP (an intruder who logged in as root) would then hide Atlas use.

**Fix text.**
- K4: "IPs of other servers that are in Atlas's IP Access List with a comment you wrote (else 'none')."
- K5: "IPs from 3.3 that also appear as K2 or in the Atlas IP Access List. Write every other 3.3 IP in the Record line as 'unclassified' and don't add it to K."

### M16. 3.1's upstream case asks for hand tracing (L294)
**Fix text.** Replace L294 with: "A row with `?` as port means nginx uses an `upstream`. Treat that host as 'not exactly one' (no step 14 or 15 for it). Send me `03-1-nginx-raw.txt`."

### M17. 7.5's November rule is a judgement (L856)
"…which is the same signal if that Company is normally invoiced on the 1st" leaves him to decide.

**Fix text.** "2026-11: write down `MISSING`, `LOW` or `ok` as printed, with the word `in-progress`. Draw no conclusion from November."

### M18. S2c has no outcome for a failure (L1374)
**Fix text.** Append: "Not the image (403, 415 or 404) → record 'S2c: <status>'. This doesn't stop the bake clock; send it."

### M19. Before and after probes have no row for 000, 5xx or 502 (L1134–1135, L1306)
Next takes a while to come up after a 20 s sleep, so a 502 is likely. "The page won't load" then rolls back a good deploy.

**Fix text.**
- Add to both S2 tables and to L1306: "`HTTP 000`, `502`, `503` or `52x` → wait 60 s and run the same block once more. Same again → treat as 'page won't load' (roll back)."

### M20. The secret sweep skips the deployed tree on the droplet (L546–561)
ADR-047 asks for "the same file and its neighbours". The droplet checkout can hold untracked files (S1's `??` lines) that never reached GitHub: copies of `copyData.js`, `.env.bak`.

**Fix text.** Add a droplet block to 5.3 that prints file paths only:
```bash
cd /root/server-skyproperty && git ls-files --others --exclude-standard | grep -v '^node_modules/' | while read f; do grep -lIqE 'mongodb(\+srv)?://[^:/ ]+:[^@ ]+@|AKIA|DO00|ghp_|BEGIN [A-Z ]*PRIVATE' "$f" 2>/dev/null && echo "UNTRACKED SECRET-SHAPED: $f"; done | tee /root/runbook/05-3-droplet-untracked.txt
```
Then: "Any line → record the path and send it. Don't open the file."

### M21. Q4's hosting answer is missing the region (L649, L675)
Round 2 Q4 asks "in which region". Neither 6.3 nor 7 records it.

**Fix text.** In 6.3 point 3 and in the L675 Record line, add: "region (shown on the cluster card, e.g. `AWS / Frankfurt (eu-central-1)`) ____".

---

## NIT

- **N1 (L153).** The S5 heading comment differs from `DEPLOY-PATH.md` ("only if S2 shows it live"). The commands are verbatim. Write "S5 (run always here; DEPLOY-PATH ran it only if S2 was live)".
- **N2 (L1377).** ADR-036 says the clock starts "at the first observed refusal". The runbook uses the **latest** of five. That is more conservative and makes no difference within one block. Say so in a parenthesis: "(later than ADR-036's 'first', deliberately)".
- **N3 (L761).** `owner_invoice_overdue:` doesn't exist at `aebf690`. It is harmless; drop it, or note "(not in live code)".
- **N4 (L843–847).** A Run now on a Company with `automationEnabled` or `autoInvoiceEnabled` off leaves no trace (`auto-invoice.job.ts:31-33`). Add: "`NO` means no trace, not proof that nobody pressed the button."
- **N5 (L312, L1208).** `datetime.utcfromtimestamp` prints a DeprecationWarning on Python 3.12+, and that looks like an error. Use `datetime.datetime.fromtimestamp(x/1000, datetime.timezone.utc).isoformat()`.
- **N6 (L307, L993, L1107, L1166, L1205, L1250, L1339).** An unreplaced `X=<<X>>` parses as a heredoc, and the terminal waits on `>`. Add to "How to use" item 2: "If the prompt changes to `>`, a placeholder is unfilled: press Ctrl+C and fill it."
- **N7 (L905–908).** `git ls-remote` sorts refs, so `spike/p0-step3-property` comes before `-r4`. The expected order is wrong. The SHA check still works.
- **N8 (L1198, L1223, L1285, L1425–1426).** Roll back to the recorded old **SHA** (`git checkout <old HEAD SHA>`), not "old branch". The SHA restores the state exactly in every case, including a detached HEAD.
- **N9 (L1390–1391).** `scp -r` briefly copies the full `.env` backup, which holds every server secret, to the laptop before `rm`. Use `rsync -a --exclude 'env-before-*' --exclude '*-before-*' --exclude '*.bundle' root@188.166.79.112:/root/runbook/ ~/runbook/droplet/`.
- **N10 (L1260, L1280, L1283).** `lib/config.ts:3-4` keeps the literal `"http://localhost:4000"` as a fallback, so a non-zero count is possible even in a good build. Also count it in the `.next` backup, and abort only if the after count is greater than the before count.
- **N11 (L977, L984).** The validator rejects `%`, so any password character that `quote()` encodes causes an ABORT. That is safe, but explain it: "Atlas autogenerated passwords are letters and digits; if the validator says `%`, click Autogenerate again."
- **N12 (L969, L632).** The runbook warns that usernames help an attacker, then publishes the new app username `sukaan-app-2026-11` in a file kept in the repo. Name it in Atlas only, or accept this knowingly.
- **N13 (L33, L55).** "Part A — find out (read-only)" contains step 7, which is labelled CHANGES SOMETHING. Rename it "Part A — find out (read-only, plus one temporary user)".

---

## Resolution of the review

**Applied:** 2026-11-06, 23:34 EAT. **Result:** 25 FIXED, 13 FIXED DIFFERENTLY, 1 SKIPPED (a NIT).
**Checks:** All 54 `bash` blocks pass `bash -n` (Git Bash) with placeholders filled with dummy values. Both embedded Python programs compile. The 100-line mongosh script passes `node --check`. The label rule was unit-tested in node. The 3.4 and 3.5 loops were run against a fake repo. `redact` was tested on token, password and header samples, and on the non-secret lines the runbook depends on. Nothing was run against the droplet, Atlas, a bucket or a database. The only external read was `gh run view` on the 2026-09-30 Actions run.
**New totals:** 5 h 25 min (5 h 55 min on the SHARED path). Part A 2 h 30 min, Part B 40 min (+30), Part C 2 h 15 min.

| Finding | Resolution | Reason (for FIXED DIFFERENTLY and SKIPPED) |
|---|---|---|
| B1 | FIXED DIFFERENTLY | **Where it is defined:** `redact` lives once, in `~/runbook/redact.sh`, written by block 1.2. Step 2.1 copies that file to the droplet, and every droplet block starts `. /root/runbook/redact.sh &&`, so a missing filter makes the block do nothing. The review's fix would have retyped the function on the droplet, which means two copies. **Patterns added:** `x-access-token`, `gho_`/`ghu_`/`ghs_`/`ghr_`, `Basic` and `token` headers, and passwords containing `/`. **Self-test:** `redact_selftest` must print `REDACT-OK` on the laptop and on the droplet, or the night stops. **Coverage:** it is applied to every droplet `tee` (2, 3.1–3.5, 10S, 14, 15), not only steps 2–3, and to the laptop's step 8 (`git push` echoes the remote URL). |
| B2 | FIXED DIFFERENTLY | **Switch-off time:** the exact moment, **2026-09-30T07:02:30Z** (`pm2 restart 14` in that deploy's Actions log, run 36680898448, commit `3ddd551`, where the call is commented out), not `2026-09-30T00:00Z`. The scheduler cron is hourly (`AUTOMATION_CRON` default `0 * * * *`), so midnight would have counted about seven hours of automatic reminders on the 30th as "by hand". **Split everywhere:** sections 3, 4, 5 and 6 now separate before from after. **Reading table:** it also requires `API_ID` = 14, because the switch-off time is a fact about pm2 id 14. S2 `UNKNOWN` reads as LIVE. |
| B3 | FIXED DIFFERENTLY | **Baseline:** the mean of the June–August months that have at least one invoice. A Company that started in July isn't diluted, and the plain mean errs toward no flag. **Rule:** exact in integers, `LOW` when `5t < 4b`. **New label:** `NO-BASELINE(t)` for a Company with no baseline months. **Example:** updated to match. |
| B4 | FIXED DIFFERENTLY | **Full table:** rows P1–P9, first match wins, and every unlisted case is ABORT. **Fourth row, as asked:** `same username, different cluster` → ABORT. **Further rows:** a non-SRV URL → ABORT all; a `DATABASE_URL` count other than 1 or an empty host → ABORT all; `DATABASE_URL` in the pm2 env → ABORT all; a cluster with no 3.4 line → ABORT. **Per-credential files:** the old "other files" list was pooled across all usernames, so the DIFFERENT row couldn't be checked one credential at a time. 3.4 now prints a file count and paths for each credential. |
| B5 | FIXED DIFFERENTLY | Skip 2, 3, 7, 10, 11 **and all of Part C (12–16)**. The review's list skipped 14 and 15 but left 12, 13 and 16, which serve no purpose without them. 4.2 still works because `bucketcheck` moved into block 1.2. Before, only 4.1 defined it, so the no-root path couldn't run 4.2. |
| M1 | FIXED | |
| M2 | FIXED | Also re-checks the WEB dirs and the droplet's redact file. |
| M3 | FIXED DIFFERENTLY | **Reproduced:** confirmed with the live-api `tsc` (`removeComments`, CommonJS). LIVE emits `(0, scheduler_1.startAutomationScheduler)();` and OFF emits no line. **Added:** a third outcome, `UNKNOWN` (missing `dist`, or any other line), treated as LIVE. That leaves no unclassified output. |
| M4 | FIXED | The script changed, so the expected count is now `saved: 100 lines`, measured from the block. |
| M5 | FIXED | **Covered:** every `$dateToString` has `timezone: "+03:00"`, and `FROM`, section 3's start and the in-progress month are local. **Also correct for UTC Companies:** a Company set to UTC runs at 02:00 UTC, which is still the 1st in UTC+3. |
| M6 | FIXED DIFFERENTLY | The brief says Part C aborts, so S1a still `0` → no steps 14, 15 **and 16** (the review said only 14). The bake rule requires S1a = 1 in `13-before.txt`. |
| M7 | FIXED DIFFERENTLY | New block 13.1: a 24-hex format check, then the name on the global Company page (private window, platform admin). The operator then pastes `COMPANY_B_VERIFIED=yes`. The 13.2 and 16 blocks refuse to send anything without it. |
| M8 | FIXED | |
| M9 | FIXED | |
| M10 | FIXED DIFFERENTLY | **Added as asked:** the `HEAD now:` line and the abort condition. **Also a guard:** the build runs only if HEAD equals the target SHA. Otherwise it prints `BUILD SKIPPED`, leaving `.next` untouched and the host serving. **Step 14.2 too:** it had the same unchained checkout. |
| M11 | FIXED DIFFERENTLY | Applied as written, plus G7 in the GATE. **Gap fixed:** step 17 copied `/root/runbook` with `root@`, so with the review's fix a sudo user couldn't send Part A/B outputs. Step 17 now has a sudo path: `tar` to `/tmp`, owned by the user, mode 600, removed after copying. |
| M12 | FIXED | |
| M13 | FIXED | |
| M14 | FIXED DIFFERENTLY | **Scope:** the 6.4 override applies only to clusters on the DIFFERENT path. On the SHARED cluster, K1 successes are the live app itself and are expected. Applying it to every cluster would have blocked the SHARED path every time. **Rollback:** text replaced as written. |
| M15 | FIXED | |
| M16 | FIXED | |
| M17 | FIXED | |
| M18 | FIXED | |
| M19 | FIXED | **Step 13 differs:** the before table has nothing to roll back, so "same again" there means "no step 15 tonight". **Step 16:** the retry first takes a fresh token, because the block logs the old one out. |
| M20 | FIXED DIFFERENTLY | **Placement:** the sweep is step 3.5, inside the existing droplet session, which keeps dependency order and avoids a second login. **Ignored files included:** `--exclude-standard` hides gitignored files, so `.env.bak` and `.env.*` copies would have been missed. 3.5 lists every file git doesn't track (except `node_modules`, `dist`, `.next`, `.git`) and expects only `.env`. |
| M21 | FIXED | Recorded in 6.3 (point 4), the 6.4 Record line and the 7.5 Record line. |
| N1 | FIXED | |
| N2 | FIXED | |
| N3 | FIXED | Dropped from the regex. |
| N4 | FIXED | |
| N5 | FIXED | Both places. |
| N6 | FIXED | |
| N7 | FIXED | |
| N8 | FIXED | Every rollback checks out the recorded `old HEAD SHA:` (now printed by 14.2 and 15.2). The checkout stays detached, which is harmless because step 9 disables the deploy workflows. |
| N9 | FIXED DIFFERENTLY | Git for Windows ships no `rsync`. Step 17 uses `tar` over `ssh` with `--exclude='runbook/*-before-*' --exclude='runbook/*.bundle'`, so no backup reaches the laptop, and a check line must print 0. |
| N10 | FIXED | |
| N11 | FIXED | |
| N12 | SKIPPED | The new username on its own isn't a credential. The warning in 6.2 is about usernames that pair with already-leaked passwords. Making it a placeholder would put hand-typed text into the 10S.2 Python, on the one path where a typo locks the app out. Accepted knowingly. |
| N13 | FIXED | |

**Not resolvable from here:**
- **Switch-off time.** It assumes pm2 id 14 ran the 2026-06-14 build until the 09-30 restart. The reading table returns "not answerable" when `API_ID` isn't 14, but a restart of id 14 onto other code in between can't be seen from GitHub.
- **Redact coverage.** `redact` masks known shapes only. A bare password typed as a command argument (for example `mongosh -p xyz`) isn't caught; masking `-p` would destroy ordinary lines such as `mkdir -p`.
- **Username search.** 3.4 finds other uses of a username only in `://user:` form. Other uses rely on the 6.4 K1/K4 override.

---

## Second review (brief 6)

**Date:** 2026-11-06, 23:45 EAT. **Reviewer:** a second independent verifier. I didn't write the runbook, the first review or the resolution. I read the whole runbook (1610 lines), the first review and its resolution table, ADR-036, ADR-037 and ADR-047, and the live code at `C:\dev\sukaan-wt\live-api` (`aebf690`, `3ddd551`, `337d6fc`) and `live-web` (`79e1274`).
**External reads, all read-only:** `gh run view 36680898448 --log`, `gh run list`, and `gh run view --log-failed` on the six September deploy runs of `aksitsinc/server-skyproperty`. Nothing was run against the droplet, Atlas, a bucket or a database. The runbook was not edited.
**Counts:** 1 BLOCKER · 9 MUST-FIX · 6 NIT. Of the first review's 26: **24 RESOLVED, 2 PARTLY (B1, M2), 0 NOT.**

### What I re-verified and holds
- **Syntax.** All 54 `bash` blocks pass `bash -n` once placeholders are filled with dummy values. Both Python programs compile. The mongosh heredoc is exactly **100 lines** (so the "Expected" in 7.3 is right) and passes `node --check`.
- **`redact`.** Its self-test prints `REDACT-OK`. I ran it locally on the lines the runbook reads (3.1 header, 3.4 lines, S7 values, `NEXT_PUBLIC_API_URL`, the 14.2 counts), and it doesn't damage any of them.
- **No credential values.** None of the four leaked passwords from `copyData.js` history occurs in the runbook or in this review (exact-string count: 0 each). The only token-shaped string is the self-test dummy `ghp_AAAAbbbbCCCCdddd1111` (L108). The only connection string is masked (L1099).
- **Time totals in the checklist.** Part A 150 min, B 40 (+30) and C 135 add up to 5 h 25 (5 h 55 SHARED). But see NM9: real elapsed time is longer.

### B2, checked against GitHub run 36680898448
- **The time is confirmed.** Run `36680898448` ("Deploy server to DigitalOcean", push, `3ddd551`, success) logs:
  - `2026-09-30T07:02:29.05Z ==> [server] pm2 restart 14`
  - `07:02:30.11Z [PM2] Applying action restartProcessId on app [14]`
  - `07:02:30.26Z [PM2] [skysafar-server](14) ✓`

  The build (`tsc && tsc-alias`) ran from 06:58:07 to 07:02:29. At `3ddd551`, `src/index.ts:339` is `// startAutomationScheduler();`. So `OFF = 2026-09-30T07:02:30Z` is correct to the second.
- **Nothing switched it off earlier.** All six deploy runs between 2 and 28 September (`337d6fc`, `db189cf`, `07d723c`, `140ca6d`, `f87e3fc`, `fc03d69`) fast-forwarded the checkout and then failed at `==> [server] validate DATABASE_URL`, before the build and before `pm2 restart`. None of them restarted id 14 onto the commented-out code. `337d6fc~1` still has the live call (`src/index.ts:367`).
- **The query logic is right.** `ran` (L871) uses only traces on or after `OFF`. Sections 3, 4 and 5 split at `OFF`. `Nbefore` counts only 2 Sep → `OFF`. The Q1 table (L944–949) reads LIVE or UNKNOWN as not answerable, and so does an `API_ID` other than 14.
- **The premise is not checked.** See NM1 and NM2.

### Verdicts on the first review

| Finding | Verdict | Note |
|---|---|---|
| B1 | **PARTLY** | **What holds:** every droplet block that saves through `tee /root/runbook/…` begins with `. /root/runbook/redact.sh &&`, and `&&` binds the whole pipeline, so a missing filter means the block doesn't run. **Two gaps:** L255's `ps aux … \| tee -a /root/runbook/02-s1-s7.txt` bypasses `redact` entirely, and the S5 crontab (L201) is saved with password arguments that `redact` doesn't mask (NB1). |
| B2 | RESOLVED | The time is verified (above). New issues NM1 and NM2 concern the premise and the wording, not the time. |
| B3 | RESOLVED | L876–882: the baseline is the mean of the June–August months that have invoices, and `LOW` is when `5t < 4b`. The example (L933, L935) matches the rule: 211 → ok(213), LOW(2 of ~211); 38 → ok. |
| B4 | RESOLVED | **P1–P9:** first match wins. Every path to a password change needs either (a) P6: a different username (in Atlas, a different user from the app's) with 0 other files and no K1/K4 success, or (b) P8: the app's own user, moved to a new user first, with the dashboard checked. **The `?` host case:** if a `copyData.js` host carried `?…`, P5 would ABORT, which is safe. I found no row that sends the app's own user down DIFFERENT. |
| B5 | RESOLVED | L145 skips 2, 3, 7, 10, 11 and Part C, and 4.2 still works (`bucketcheck` is in block 1.2). L177 sends a failed `redact` install to the same path. |
| M1 | RESOLVED | L65, L126 |
| M2 | **PARTLY** | See NM5. |
| M3 | RESOLVED | L241–247 |
| M4 | RESOLVED | Measured: 100 lines. |
| M5 | RESOLVED | Every `$dateToString` has `timezone: TZ` (L818, L843, L848, L857). |
| M6 | RESOLVED | L1267, L1534 |
| M7 | RESOLVED | 13.1. The guard `[ … ] && { … } \| tee` sends nothing unless `COMPANY_B_VERIFIED=yes`. |
| M8 | RESOLVED | L42, L45, L1590 |
| M9 | RESOLVED | L1389–1392 for step 15. Step 14 has no disk check (NM3). |
| M10 | RESOLVED | 14.2 and 15.2 build only when HEAD is the target SHA. |
| M11 | RESOLVED | L144, G7, and step 17's sudo path |
| M12 | RESOLVED | L147 |
| M13 | RESOLVED | L614, L620 |
| M14 | RESOLVED | L750, L1594 |
| M15 | RESOLVED | L701–704 |
| M16 | RESOLVED | L346 |
| M17 | RESOLVED | L965 |
| M18 | RESOLVED | L1531 |
| M19 | RESOLVED | L1271, L1459, L1475, L1523 |
| M20 | RESOLVED | 3.5 (L486–496) |
| M21 | RESOLVED | L720, L757, L975 |

### New findings

#### BLOCKER

**NB1. Two droplet outputs can still carry a password into the tarball (L201, L255; L14 claims otherwise).**
- **L201, S5 `crontab -l`.** `redact` masks `://user:pass@`, `KEY=`/`PASSWORD=` forms and `Bearer`. It does not mask a space-separated or flag-form secret. Checked locally:

  | Input line | After `redact` |
  |---|---|
  | `mongodump --username u --password Hunter…` | unchanged |
  | `mongosh -u admin -p Hunter4444 host` | unchanged |
  | `curl -u user:Pw5555 https://x` | unchanged |
  | `{"password":"Hunter2222x"}` | unchanged |

  A nightly `mongodump` or `curl -u` backup line in root's crontab is ordinary on a droplet that hosts about 20 pm2 apps. The resolution table admits the `-p` gap, but only in the review file. The runbook itself still tells him (L14) "No block prints a password".
- **L255.** `ps aux | grep -E "PM2|node" | grep -v grep | tee -a /root/runbook/02-s1-s7.txt` has no `redact` at all. Any node or mongo process with a URI or a password in its arguments is saved verbatim.

**Failure scenario.** Root's crontab holds `0 2 * * * mongodump --uri … --password XYZ`. `02-s1-s7.txt` keeps `XYZ`, step 17 tars it, and he sends it.

**Fix text.**
- In S5, replace `crontab -l 2>/dev/null;` with:
  ```bash
  crontab -l 2>/dev/null | grep -v '^#' | awk 'NF{print $1,$2,$3,$4,$5,$6,"(+" (NF>6?NF-6:0) " args hidden)"}'; echo "crontab lines with curl or wget: $(crontab -l 2>/dev/null | grep -cE 'curl|wget')";
  ```
  The command is unchanged; only what is saved is narrowed.
- In L255, use instead:
  ```bash
  . /root/runbook/redact.sh && ps -eo user,pid,comm | grep -E "PM2|node" | grep -v grep | tee -a /root/runbook/02-s1-s7.txt
  ```
  This saves the command names only.
- Change L14's "No block prints a password" to "No block saves a password in any form this runbook knows; crontab and process arguments are saved without their arguments."

#### MUST-FIX

**NM1. The "Activity between 2 and 30 September was the scheduler" premise is never checked (L940, L946–949, L874).**
`scheduler.ts:13-16` does nothing when `AUTOMATION_DISABLED=true`. `SCHEDULER-in-production.md` Q5 asks whether it is set, and the runbook never looks. If it was set in September, every pre-switch-off trace in sections 3 and 6 is labelled "(scheduler)" but was a person.

**Fix text.**
- Add to step 3.2's block:
  ```bash
  echo "== automation env"; grep -cE '^AUTOMATION_DISABLED=true' .env; grep -E '^AUTOMATION_CRON=' .env
  pm2 jlist | python3 -c 'import json,sys;[print("pm2 env AUTOMATION_DISABLED:",(p["pm2_env"].get("env") or {}).get("AUTOMATION_DISABLED",p["pm2_env"].get("AUTOMATION_DISABLED","-"))) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$API_ID"'"]'
  ```
- Add a first row to the 7.5 Q1 table: "`AUTOMATION_DISABLED` count is not `0`, or pm2 env shows `true` → 'Not answerable from data (the scheduler may never have run in September); record and send'."
- Add a second row: "section 6 shows `scheduler reminders 2 Sep to switch-off 0` for **every** Company → the same 'Not answerable' sentence."

**NM2. A `YES` is reported as "Run now", but the Invoices page's Auto-generate button leaves the identical trace (L828, L949).**
`POST /api/v1/admin/financial/invoices/auto-generate` (`InvoiceController.ts:1071`, linked from `invoices/_components/List.tsx:293`) calls the same `autoGenerateInvoicesForCompany`. It writes `notes: 'Auto-generated from lease rent'`, so `li >= OFF` gives `YES`.

**Failure scenario.** Staff used the Invoices → Auto-generate page in October. He records "Run now was pressed" in answer to ADR-047.

**Fix text.**
- In L828, replace "A = auto-generate job or Run now" with "A = the job (cron or Run now) or the Invoices → Auto-generate page".
- In L949, use the answer sentence: "Invoices were generated by hand (Run now, the Invoices → Auto-generate page, or a direct API call) for `<labels>` after 2026-09-30 10:02; section 3's `AFTER SWITCH-OFF` lines give the minutes".
- Leave the label `MANUAL RUN …` as it is.

**NM3. Step 14's rollback can delete the only `dist` (L1305, L1335–1337, L1362, L1598).**
- Step 14 has no disk check.
- `cp -a dist /root/runbook/api-dist-before-$STAMP && echo …` can fail silently, because the next lines run anyway.
- Every rollback then does `rm -rf dist && cp -a <missing backup> dist`. `rm` succeeds, `cp` fails, and `dist` is gone. L1362 and the L1598 row then `pm2 restart`, and the API doesn't start.

**Failure scenario.** The disk is nearly full. The backup copy fails, and `tsc` fails with ENOSPC. He pastes the rollback, and the API goes down.

**Fix text.**
- Put M9's disk-check block before 14.2, with `WEB_DIR=/root/server-skyproperty`.
- In 14.2, wrap the fetch, checkout and build in `if [ -d /root/runbook/api-dist-before-$STAMP ]; then … else echo "BACKUP FAILED: nothing changed"; fi`, and add `BACKUP FAILED` to L1335's abort list (no rollback needed).
- In L1337, L1362 and the L1598 row, change `rm -rf dist && cp -a …` to `[ -d /root/runbook/api-dist-before-<<STAMP>> ] && rm -rf dist && cp -a …`.
- Apply the same guard to `.next` in L1438 and the L1599 row.

**NM4. Step 15.3's rollback needs a hand-edit of a literal, and the unedited block restores the wrong host's build (L1438, L1468).**
L1438 hard-codes `web-skynova-next-before-<<STAMP>>`, and L1468 says "with `WEB2_*` and `elitews`". That edits text that isn't a placeholder, which L12 forbids. Pasted unedited for elitews, it copies skynova's `.next` into `WEB2_DIR`. G4 allows the two dirs to be on different commits (`72fd83c` or `304e093`), so elitews then serves another checkout's build.

**Fix text.** Replace L1438 with this, run in the same window where `WEB_DIR`, `WEB_ID` and `LABEL` are set:
```bash
cd "$WEB_DIR" && git checkout <<old HEAD SHA>> && [ -d /root/runbook/web-$LABEL-next-before-<<STAMP>> ] && rm -rf .next && cp -a /root/runbook/web-$LABEL-next-before-<<STAMP>> .next && pm2 restart $WEB_ID
```
In L1468, delete "(with `WEB2_*` and `elitews`)".

**NM5. Resuming on another night isn't paste-able, and the GATE can't be taken (L16, L990).**
- "Step 2's S1 and S3 lines" are lines inside the 2.3 block. Running them alone means editing a block, and they would run without `redact` and `tee`.
- 3.2 and 3.3 aren't re-run, yet G2–G4 rest on them (HEAD, reflog, BUILD_IDs). Re-running 2.3 and 3.1 overwrites night 1's `02-s1-s7.txt` and `03-1-host-map.txt`, which haven't been sent yet.
- On night 2, G6 ("when you finish step 11") can't be evaluated.

**Fix text.** Replace L16's "On that other night…" with: "**On that other night, before step 12:** block 1.2; block 1.3 (must say GO); 2.1 and 2.2; then on the droplet `cd /root/runbook && mkdir -p night1 && cp -n 0*.txt night1/`, then the whole 2.3 block and 3.1, 3.2 and 3.3 again. Take the GATE again with the new values. **G6 is true on this night.** If `API_ID`, `WEB1_ID`, `WEB2_ID`, `WEB1_DIR` or `WEB2_DIR` changed, use the new ones."

**NM6. Step 7 runs even when 3.4's host may not be the app's database (L766).**
Row P3 (`DATABASE_URL` in the pm2 env) means the `.env` host may not be what the app uses. Step 7's ABORT lists only P1 and P2, so it can query the wrong database, and he records the result as fact.

**Fix text.** In L766, change "matched row P1 or P2" to "matched row P1, P2 or P3".

**NM7. The sent tarball can include a full clone holding the four leaked credentials (L1297, L1380, L1551, L1562).**
The fallbacks clone bare repos into `~/runbook/ssp.git` and `~/runbook/fr.git`. Step 17's laptop `tar` excludes only `runbook/sweep` and `*.bundle`, so `ssp.git` (the `copyData.js` history) goes into `runbook-YYYYMMDD.tgz`.

**Fix text.**
- In L1297 and L1380, clone into `~/runbook/sweep/ssp.git` and `~/runbook/sweep/fr.git`, which are already excluded.
- Also add `--exclude='runbook/*.git'` to both `tar czf runbook-…` lines.

**NM8. `SPACES_HOST` can't be filled when S7 was empty (L256, L1239, L1242, L1495).**
L256 allows "S7 empty". Then 13.2 and 16 need `<<BK>>.<<REGION>>`, and nothing says what to type, which is a judgement.

**Fix text.** Add under L1239: "If step 2 recorded 'S7 empty', use `skynova.ams3.digitaloceanspaces.com`. The S2a probes only need a host the allowlist would accept; the status code is what is read."

**NM9. The time totals leave out step 11's 30-minute wait, and the stop rule then always fires (L39, L47, L1137).**
- Step 11 must start "at least 30 min after step 10", and that wait isn't in any total. The real minimum is **5 h 55 min** (6 h 25 min SHARED).
- Part A + B with the wait is 3 h 40 min. Started at 23:00, step 11 ends at about 02:40. So G6 always stops him before Part C, and Part C is always a second night.

**Fix text.**
- Change L39's time to "10 min + a 30 min wait after step 10 + 10 min tomorrow". Use it in the L47 total: **5 h 55 min (6 h 25 min SHARED); Part B 1 h 10 min (+30)**.
- Add to L16: "If you start after 22:00, Part C will be on another night; plan for it."

#### NIT

- **N-a (L153).** Step 2's header says 15 min; the checklist (L28) says 20. Make both 20.
- **N-b (L98–105).** `redact` doesn't mask JSON-quoted secrets (`"password":"…"`, `"token":"…"`) or a bare JWT (`eyJ…`). The pm2 log tails at L1110, L1349 and L1447 are the exposure. **Fix:** add these patterns:
  - `-e 's#("(password|passwd|token|secret|apiKey|api_key)"[[:space:]]*:[[:space:]]*")[^"]*#\1***#Ig'`
  - `-e 's#eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+#eyJ***#g'`

  Add a sample of each to `redact_selftest`.
- **N-c (L993).** "you may still do the other deploy" contradicts the pre-made "skip Part C entirely" in the same paragraph. Delete the first sentence.
- **N-d (L452, L900).** The example says `db=skyproperty`. The 2026-09-30 Actions log shows Prisma's datasource as database `skypro` at `cluster0.sth5l7s.mongodb.net`. Change the example to `skypro`, so that a copied example isn't wrong.
- **N-e (L900–901).** Unverified: `mongosh`'s hidden password prompt, run in Git Bash's mintty with stdout piped to `tee`, may not see a TTY. Add to the Bad list: "No password prompt appears, or the command exits at once → run the same command prefixed with `winpty `."
- **N-f (L1009, L1032).** The laptop blocks pipe to `redact` without `. ~/runbook/redact.sh &&`. In a new window without block 1.2, the push still runs, but its output is lost (nothing leaks). Prefix them as on the droplet.

### Judgement leaks still in the text
- **L16 and L990:** "step 2's S1 and S3 lines", and G6 on another night (NM5).
- **L1468:** "Same abort and rollback (with `WEB2_*` and `elitews`)" (NM4).
- **L1242 and L1495:** `<<BK>>.<<REGION>>` when "S7 empty" (NM8).
- **L993:** "you may still do the other deploy" (N-c).

Everything else I read is pre-decided, or is recording-only.

### Note on my own scratch work
- **Overwritten files.** My syntax checks wrote `redact.sh`, `p1.py`, `p2.py` and `sc.js` into the shared session scratchpad, which may have overwritten another agent's same-named copies. They were extracts of the same runbook lines.
- **Credential list deleted.** A temporary list of the leaked credentials, used for the exact-string count, was deleted straight after use.

---

## Resolution of the second review

**Applied:** 2026-11-07, 00:02 EAT. **Result:** 23 ids (the review's 22, plus M1-L4 added by the orchestrator). 13 FIXED, 10 FIXED DIFFERENTLY, 0 SKIPPED.
**Checks:** All 69 `bash` blocks pass `bash -n` (Git Bash), with every placeholder filled with a dummy value. Both embedded Python programs compile. The mongosh script is still exactly 100 lines (so 7.3's "Expected" holds) and passes `node --check`. The following were run locally on made-up lines only:
- `redact_selftest`, which prints `REDACT-OK` with the new JSON and JWT samples. The lines the runbook reads came through intact.
- The crontab `awk`, tested on comment lines, env lines, `X = y` lines, `--password`, inline `PGPASSWORD=`, `@daily curl -u` and `@reboot`. No dummy secret survived.
- The history `grep -o`.
- The step 17 pack and check, against a fake tree with a leaking `sweep/*.git`, another `*.git`, a bundle, `redact.sh`, a masked `user:***@` and a planted dummy `user:pass@`. Counts were 0 and 0, then 1 with the file named.
- The `AUTOMATION_DISABLED` lines, tested on fake pm2 JSON and a fake `.env`.

**Also fixed in passing (not in the review):** 7.4's "Server selection timed out" retry asked him to edit the block (`secondary` → `secondaryPreferred`). It is now a pre-filled block.

Nothing was run against the droplet, Atlas, a bucket or a database. No credential value was written to any file. The scratch extracts were deleted.
**New totals:** **6 h 40 min** (7 h 10 min SHARED), split over two nights and one daytime look:
- **Night 1:** Part A 2 h 30 min + Part B 1 h 10 min (+30 SHARED), including step 11's 30 min wait, + step 17 5 min = **3 h 45 min** (4 h 15 min SHARED).
- **Night 2:** resume 30 min + Part C 2 h 15 min = **2 h 45 min**.
- **The next day:** step 11's second look, 10 min.

| Finding | Resolution | Reason (for FIXED DIFFERENTLY) |
|---|---|---|
| NB1 | FIXED DIFFERENTLY | **The review's `awk` would still leak.** It prints `$1..$6`, but an `@daily`/`@reboot` line has one schedule field, so `$2..$6` are the command and its arguments (for example `@daily curl -u user:pw`). The new `awk` prints a schedule (1 or 5 fields), then the command's first word, with any `VAR=value` cut to `VAR=(value hidden)`, then the count of hidden arguments. A non-schedule line prints only its variable name. It uses `[ \t]`, not `[[:space:]]`, so old `mawk` also works. **L255:** fixed as given (`ps -eo user,pid,comm`), and it also goes through `redact`. **Wider than asked:** 3.3's shell-history grep now saves only file, line number and the matched command words (`grep -nHoE`), because a history line can carry `-p xyz` as well. **L14 now says:** "No block saves a password in any form this runbook knows; crontab lines, process lines and shell-history lines are saved without their arguments". It also mentions the step 17 check. |
| NM1 | FIXED DIFFERENTLY | **Added as given:** the 3.2 lines and the two "not answerable" rows. **The `.env` count also matches `AUTOMATION_DISABLED="true"`:** dotenv strips the quotes, and `scheduler.ts:13` compares `=== 'true'`. **A third signal:** an S5-again log line `Automation scheduler disabled` (`scheduler.ts:14`), which the existing grep already catches. **Other changes:** the 7.5 timeline sentence now states the premise and its condition, and the Q1 table gained a first column. |
| NM2 | FIXED DIFFERENTLY | The section 1 legend is changed as given, and the label is unchanged. **The answer sentence is reworded:** "A job was run by hand (Run now, the Invoices → Auto-generate page, or a direct API call) for `<labels>` after 2026-09-30 10:02 (Mogadishu); section 6's brackets say which trace…". The review's "Invoices were generated by hand" would be false when `YES` comes from job reminders after switch-off, which no invoice page makes. The step 7 title and the Q1 question are reworded to match. |
| NM3 | FIXED DIFFERENTLY | **Disk check:** a separate 14.2 block (`DISK-LOW` → stop 14 and 15). **14.2:** fetch, checkout and build run only `if cp -a dist <backup>` succeeded. That uses cp's exit status, not `[ -d ]`, because a copy that fails on a full disk still leaves a partial directory. Otherwise it prints `BACKUP FAILED: nothing changed`, which is in the abort list with no rollback. **Rollbacks** (14.2, end of step 14, table row): they `rm -rf dist` only if `<backup>/index.js` exists. Otherwise they print `NO BACKUP AT THAT STAMP` and the list of backups that exist, which covers the realistic cause, a mistyped STAMP. **`.next`:** the same treatment in 15.2 (`if cp -a .next …`, `BACKUP FAILED`) and in its rollback (`<backup>/BUILD_ID`). |
| NM4 | FIXED DIFFERENTLY | **One rollback block for both hosts,** using `$WEB_DIR`, `$WEB_ID` and `$LABEL`, as the review proposed. **Two guards added:** (1) any of the three unset prints `NOT SET`, because `cd ""` stays in the current directory and the checkout would act there; (2) no `BUILD_ID` in the backup prints `NO BACKUP AT THAT STAMP` and lists them. **Other changes:** 15.3's "(with `WEB2_*` and `elitews`)" is replaced by "the same rollback block, unchanged", and the rollback table's row 15 points to the block. |
| NM5 | FIXED DIFFERENTLY | **A whole section, "Night 2: resume here"** (N2.1–N2.5), before step 12, instead of one sentence:<br>• **Laptop:** block 1.2. Night-1 laptop outputs are kept with `cp -n` into `~/runbook/night1/`. Then 1.3 (GO) and **1.4 (root, for G7)**, which the review's list left out.<br>• **Droplet:** a pre-filled `scp` and `ssh` as root; night-1 droplet outputs kept with `cp -n` into `/root/runbook/night1/`; the filter is reinstalled and self-tested. Then 2.3, 3.1, 3.2 and 3.3 are re-run whole and unchanged (only 3.2's `<<API_ID>>`, from tonight's 3.1).<br>• **Then:** a night-2 Record line, and the GATE again.<br>**G6 is redefined** as "tonight is night 2", which is true on night 2 by construction. |
| NM6 | FIXED | |
| NM7 | FIXED DIFFERENTLY | **Clones:** the 14.1 and 15.1 fallback clones go into `~/runbook/sweep/ssp.git` and `fr.git`, written out as full pre-filled blocks (the old text said "the same command without the `cd`", which is an edit). **Excludes:** step 17 excludes `runbook/sweep`, `*.git` (unanchored, so any depth, not just `runbook/*.git`), `*.bundle` and `redact.sh`. `redact.sh` is excluded because its self-test holds dummy `user:password@` samples that would trip the check. **New check, 17.2:** it counts clone or bundle members and `scheme://user:password@` strings in every file of the package, `grep -o` piped to `grep -c`, so nothing is printed. A masked `user:***@` doesn't count. The password part allows `/`. **The package name carries `%H%M` and is held in one variable,** so the check can't read a different file after midnight. **On a non-zero count:** a pre-made block prints the offending file names only and deletes the package. |
| NM8 | FIXED DIFFERENTLY | **A new placeholder, `<<SPACES_HOST>>`,** with one rule written in 13.2 and referenced in 16. Take `bucket=`/`region=` from `04-bucket-prod.txt`. If S7 was empty, the file is missing, **or either value is empty** (4.1's region regex can return nothing), use `skynova.ams3.digitaloceanspaces.com`. |
| NM9 | FIXED DIFFERENTLY | **Corrected totals:** the review's own figures leave out step 11's "10 min tomorrow", so honest Part B is 1 h 10 min tonight plus 10 min the next day. The new totals are above. **No stop rule:** the 01:30 rule is replaced by "two nights, always". By the review's own arithmetic, the rule fired for any start after 21:50, so it was a judgement that always had one answer. **Night 1** is Part A, the GATE, Part B and step 17. **Night 2** is the resume section and Part C. Step 11's time is now "10 min + a 30 min wait after step 10 + 10 min tomorrow". The checklist, item 6 of "How to use", step 11's header, the end of step 11, the head of Part C, G6 and step 17's introduction all say this. |
| N-a | FIXED | |
| N-b | FIXED | Both patterns, plus a JSON sample and a JWT sample in `redact_selftest`. |
| N-c | FIXED | |
| N-d | FIXED | Also the 7.4 made-up output (`database: skypro`). |
| N-e | FIXED DIFFERENTLY | **Why not `winpty`:** it refuses to run when stdout is piped ("stdout is not a tty"), and 7.4 pipes to `tee`. **The fallback instead:** two pre-filled blocks, `read -rs RO_PW` (as in 12.3) and the same `mongosh` command with `--password "$RO_PW"`. The value stays in the shell and goes into no file. |
| N-f | FIXED | |
| B1 (PARTLY) | FIXED | By NB1: the crontab lines, L255's `ps`, and the shell history. |
| M2 (PARTLY) | FIXED | By NM5 (the night-2 resume section). |
| Leak L16/L990 | FIXED | By NM5 and G6. |
| Leak L1468 | FIXED | By NM4. |
| Leak L1242/L1495 | FIXED | By NM8. |
| Leak L993 | FIXED | By N-c. |
| M1-L4 | FIXED | **The source:** the ledger's M1 review (`TIER-2-deltas.md`, "Ledger review: M1 re-cut (brief 6)", release condition 4). **The new section:** "After the Tier 2 release, not tonight: refused WaafiPay approvals" (T2.1–T2.7), placed before "Waiting on you".<br>• **The read-only query** lists, per Company, every transaction with a `WAAFI_APPROVAL_REFUSED` row (matched by `sourceId` = `referenceId`, as `recordRefusedApproval` writes it) or in status `AMOUNT_REFUSED`. For each it prints the asked amount, the ids, the invoice and balance, whether the system already recorded a payment, and whether a manual payment carrying the `WAAFI-REFUSED <referenceId>` note exists. That note is what makes a re-run show "handled" and prevents a double payment.<br>• **A pre-written message to WaafiPay**, with the fields to fill from the block.<br>• **The decision table D0–D8:**<br>&nbsp;&nbsp;– full amount → a new manual payment at that amount;<br>&nbsp;&nbsp;– a different amount → the same, at WaafiPay's amount;<br>&nbsp;&nbsp;– nothing taken → "no money", no system action;<br>&nbsp;&nbsp;– refunds only outside the system.<br>The table also covers the cases where recording would need judgement: already system-paid, a different currency, an amount over the balance, an invoice that is PAID or CANCELLED, or no clear answer. All of these are "don't record; send".<br>• **The exact form fields,** with a fixed rule for choosing the payment method and the account, and a warning not to use the form's Waafi Pay section.<br>• **A Record line.**<br>**Checked:** the query passes `node --check` and was run against a stubbed `db` (unhandled, handled, and missing-transaction cases). Field and collection names were checked against `sukaan-wt/tier2` (`60e6e24`) `schema.prisma`. The form labels were checked against `live-web` `RecordPaymentForm.tsx`. Step 17 now also excludes `runbook/after-tier2`, and its outputs are on the "Never send" list (they hold customer phone numbers). |

**Not resolved from here:**
- **`AUTOMATION_DISABLED` is read as it is today.** The `.env` and pm2 env are today's, not September's. The "zero scheduler reminders for every Company" row is the only check on September itself. 3.2 also prints the `.env` modification time.
- **The `mawk` behaviour is assumed, not tested.** The crontab `awk` was tested with gawk only, and `mawk` isn't installed here.
- **The `winpty` refusal is from known behaviour,** not reproduced here (no `mongosh` was run).
- **Some lines are still masked, not stripped.** Reflog lines (3.2, 3.3) and `remote -v`/`get-url` still save git's own URL argument, masked by `redact`. A git URL has no other place to hold a password, so they were left.
- **The 17.2 check covers one shape.** It counts only `scheme://user:password@`. Other secret shapes in saved output rely on `redact`.
- **M1-L4 rests on unconfirmed assumptions.** The payment-method and account names are assumed to contain `Waafi`, `EVC` or `Mobile`; if none does, the procedure stops and sends. The form's Notes field is assumed to be saved to `FinancialPayment.notes`. That was not confirmed end to end, and T2.6 step 5's re-run catches it if it isn't.
- **Night 2 has no late-start rule.** Part C is 2 h 45 min with the resume; nothing stops a night-2 start at, say, 01:00.

---

## Third review (brief 6)

**Date:** 2026-11-07, 00:27 EAT. **Reviewer:** a third independent verifier. I didn't write the runbook, either earlier review or either resolution. I read all 1900 lines of the runbook, this whole file, `CONTEXT.md`, ADR-034 to ADR-039, ADR-047 and ADR-048, and the code at:
- `C:\dev\sukaan-wt\live-api` (`dd51458` = `release/tier1-live`, and `aebf690`);
- `live-web`, `rc4-web` and `tier2-web`;
- `tier2` (`60e6e24`).

Nothing was run against the droplet, Atlas, a bucket or a database. No credential value was written to any file. Every scratch test used made-up values, such as `FakeC1`, and the scratch extracts live under the session scratchpad's `r3/` folder.

**Counts:** **1 BLOCKER · 9 MUST-FIX · 10 NIT.**
- Of the second review's NB1 and NM1–NM9: **10 RESOLVED, 0 PARTLY, 0 NOT.**
- Of T2.1–T2.7: **4 RESOLVED, 3 PARTLY (T2.3, T2.4, T2.6), 0 NOT.**

### What I re-verified and holds
- **Syntax.** All **69** `bash` blocks pass `bash -n` (Git Bash) with every `<<…>>`, `<STAMP>` and `<API_ID>` filled with a dummy value. The two `python3 - <<'PY'` programs and all **6** inline `python3 -c` programs parse; I checked the inline ones through a stub that parses the argument bash actually passes. `scheduler-check.js` is **100** lines and `refused-check.js` is **38** lines; both match their "Expected" and pass `node --check`.
- **`redact`.** `redact_selftest` prints `REDACT-OK`. **23 lines the runbook reads** come through byte-identical, among them the 3.4 lines, the 3.1 header, `AUTOMATION_*`, `UNTRACKED SECRET-SHAPED: .env`, S7, `NEXT_PUBLIC_API_URL`, the 14.2 and 15.2 lines, a crontab summary and `/health`. On 14 made-up secret shapes it masks `*_URI=`, `*_SECRET=`, `newPassword: '…'`, YAML `password:`, `?access_token=`, `?api_key=`, `Basic …` and JSON `"secret":`. What it misses is in N2.
- **NB1's crontab `awk`** (run with gawk 5.0) hides every made-up value: comments; `MAILTO=`; `X = y`; `DB_PASSWORD=`; `@daily curl -u u:p`; `@reboot TOKEN=…`; `*/5 … PGPASSWORD=…`; `mongodump --uri …:p@ --password p`; tab-separated fields; leading spaces. **0** values survive.
- **The 17.2 package check**, on a fake `~/runbook`:
  - `sweep/ssp.git`, another `*.git`, a `.bundle`, `redact.sh` and `after-tier2/` are all left out.
  - Masked `user:***@` and `://***@` don't count.
  - A planted dummy `jdbc:mysql://root:Fake@h` in `droplet/runbook/night1/` gives a count of **1**, and the names block names the file. Removed, the count is **0**.
- **Totals.** Part A = 10+20+20+10+35+20+30+5 = **150**. Part B = 5+5+20+(10+30) = **70** (+30). Night 1 = 150+70+5 = **225 = 3 h 45** (4 h 15). Part C = 20+15+30+50+15+5 = **135**. Night 2 = 30+135 = **165 = 2 h 45**. Grand total = 225+165+10 = **400 = 6 h 40** (7 h 10). Item 6's "3 h 40" is 150+70, and its "2 h 15" is Part C without the resume. Every figure is consistent.
- **Night 2's GATE inputs are all fresh.**
  - G1 comes from 3.1, re-run at N2.4.
  - G2 comes from 2.3 S1 and 3.2, both re-run.
  - G3 and G4 come from 3.1 and 3.3, both re-run.
  - G5 and G7 come from 1.3 and 1.4, re-run at N2.1.
  - G6 is true by construction.
  - Part C's other inputs (`04-bucket-prod.txt` for `SPACES_HOST`, and 12.1's `COMPANY_B`) are either kept on the laptop or made that same night. 3.4 isn't needed by Part C.
  - The step references in item 6, the checklist, step 11's end, the head of Part C, G6 and 17's intro all agree.
- **Step 7 against the code at `dd51458`.**
  - `invoice_due:`, `invoice_overdue:`, `lease_expiring:` and `maint_idle:` are written only by the jobs.
  - `NotificationDelivery.companyId` exists.
  - `autoInvoiceLastRunAt` is set by the job (`auto-invoice.job.ts:61`).
  - Q1 row 2 also catches the vacuous case of a database with no Companies.
- **The T2 query against `tier2` `60e6e24`.**
  - `recordRefusedApproval` writes `sourceId: tx.referenceId` and `errorName` = `AMOUNT_MISMATCH` / `LATE_APPROVAL_UNVERIFIED`.
  - `waafipay_transactions` is the `@@map` of `WaafiPayTransaction`, and every field read exists.
  - `amount` is a `Float` in major units, so there is no ×100 trap.
  - **The resolution's open assumption is now confirmed:** `PaymentController.ts:549` and `:868` store `notes: body.notes`. `sanitizeInput` only trims and HTML-escapes, and the referenceId format (`INV-<8>-<base36>`, `[A-Za-z0-9._-]`) survives it, so the `WAAFI-REFUSED <ref>( |$)` match works.
  - The form labels match `RecordPaymentForm.tsx`, which is identical in `live-web`, `rc4-web` and `tier2-web`.

### Verdicts on the second review

| Finding | Verdict | Note |
|---|---|---|
| NB1 | RESOLVED | **The crontab line (L209) and its count line (L210)** were tested as above. **L268** is `ps -eo user,pid,comm` through `redact`. **3.3 (L423)** uses `grep -nHoE`, so only command words are saved. **L14** now states what is and isn't saved. |
| NM1 | RESOLVED | **3.2 (L382–383):** `.env` count (quoted forms too) and pm2 env, both re-checked by hand on a fake `.env`. **Q1 table (L976–977):** rows 1 and 2 come first. |
| NM2 | RESOLVED | L846 legend, L981 sentence. |
| NM3 | RESOLVED | **Disk check:** a separate block (L1378). **Backup:** `if cp -a dist …` (L1388). **Rollback guard:** `index.js` (L1424, L1449). A new, smaller gap is in TM3. |
| NM4 | RESOLVED | One rollback block, L1537–1539, with `NOT SET` and `NO BACKUP` guards. The disk-check edit in 15.3 is new (TM6). |
| NM5 | RESOLVED | N2.1–N2.5; G6 redefined (L1022). |
| NM6 | RESOLVED | L784. |
| NM7 | RESOLVED | **Fallback clones:** L1367 and L1469 go into `sweep/`. **Excludes:** L1679. Tested. |
| NM8 | RESOLVED | L1307, L1595. |
| NM9 | RESOLVED | Arithmetic above. "Two nights, always" removes the stop-rule judgement. |

### Verdicts on "After the Tier 2 release, not tonight: refused WaafiPay approvals"

| Item | Verdict | Note |
|---|---|---|
| T2.1 | RESOLVED | Reuses 7.1 and 7.2. |
| T2.2 | RESOLVED | The schema, field names, the `sourceId` link and the 38-line count all hold (see above). When `t` is null, `rs[0]` always exists, because such a ref can only come from a refusal row. |
| T2.3 | **PARTLY** | **The fallback is an edit** (TM7). |
| T2.4 | **PARTLY** | **The message assumes the wrong merchant** (TM9). |
| T2.5 | RESOLVED | The order of D0–D8 is sound. D3 and D4 catch a later system payment, which covers the ledger review's status-write race, because the query also lists refs from refusal rows. Its only weak point is inherited from T2.6 (TM8). |
| T2.6 | **PARTLY** | **What holds:** the fields and labels are right, and the notes are stored. **The gap:** its failure branch can't be done, and the step has no rollback row (TM8). |
| T2.7 | RESOLVED | N7 is a NIT on what may be sent. |

### New findings

#### BLOCKER

**TB1. After the S1 fix, step 16 runs the invoice job on whatever Company the browser's token belongs to, and nothing checks which Company that is (L1588–1602; also L1270–1277, L1313, L1559).**
- **How the fix behaves.** At `dd51458`, `AutomationController.ts:35–39` takes the Company from the token only (`getCompanyIdOrRespond` → `req.user.companyId`). `auto-invoice.job.ts:40–42` says a Run now with a `companyId` "skips day/hour and month gates". So both `S1-0 after` and `S1a after` run `auto-generate-invoices` **on the token's own Company, at once**.
- **What step 16 checks.** It reads a fresh token (L1593) and fires both S1 probes with no check. Its only `auth/check` (`S4b`) comes after them. 12.3's check (L1277) accepts any `role: ADMIN`, and a real client's admin is also `ADMIN`. 13.1 verified B's id, but nothing verifies A's token.
- **How the browser ends up as someone else.** Between 13 and 16, step 15.2 says "open https://property.skynova.dev, **sign in**, see the dashboard" (L1559), without saying as whom. 10S.3 expects the dashboard to "load with data", and test Company A has none. T2.6 assumes he holds admin logins for client Companies.

**Failure scenario.** At 01:30 he signs in for 15.2's dashboard check with a client's admin login, to see real data. At step 16 he copies `auth_token` as told. `S1-0 after` runs the auto-invoice job on that client, and November's rent invoices are created and sent to its tenants. That is exactly what 7.5 forbids ("Do not press Run now"). The probe then reads `companiesProcessed: 1` as "still acting on B".

**Fix text.**
- In 12.3 and step 16, right after each `read -rs TOKEN_A …` block, add this block (it saves nothing and prints one word):
  ```bash
  TOKEN_A_VERIFIED=no; n=$(curl -s -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/profile" | grep -o '"companyName":"ZZ RUNBOOK TEST A"' | wc -l); [ "$n" -ge 1 ] && TOKEN_A_VERIFIED=yes; echo "token belongs to ZZ RUNBOOK TEST A: $TOKEN_A_VERIFIED"
  ```
  **Expected:** `yes`. **`no` →** sign out, sign in as Runbook Admin A, copy the token again, and re-run both blocks. (`/auth/profile` returns `company.companyName`; see `AuthController.ts:157`.)
- In 13.2 (L1311–1312) and 16 (L1599–1600), change both guards to `[ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ]`, and the STOP text to "run 13.1 and the token check first; nothing was sent".
- In L1559 and L1147, write "sign in **as Runbook Admin A**" (L1147, on night 1: "with your platform admin account").
- In L1303 and L1588, add "and the token check" after "13.1".

#### MUST-FIX

**TM1. On the SHARED cluster, a successful login by the app's user from one of *your other* known IPs doesn't stop 10S.4, which then breaks that system (L768, L1155; L1703).**
- **The override.** 6.4's override covers DIFFERENT clusters only. On SHARED, K1 successes are the app, but K2–K4 successes aren't. A K4 success (another server of yours, logged in as the app's user) means that server breaks at 10S.4.
- **The open question.** Round 2 Q1's "is anything served from Vercel" is asked only in step 17 (L1703), after the rotation. Yet `Backend/vercel.json` exists, and `SCHEDULER-in-production.md` Q6 is still open.

**Fix text.**
- Add a 6.4 row: "Any **successful** login by the leaked user from **K2, K3 or K4** on a cluster whose 3.4 path is **SHARED** → on that cluster do 10S.1–10S.3 only, and **skip 10S.4**. Record 'SHARED, stopped before 10S.4: IP ____'. (The app is then on the new user; the old password stays as it is tonight.)"
- Add to the 6.1 Record line: "Something of mine on Vercel or any host other than the droplet uses the production database: no / yes / don't know." Add to the 6.4 table: "**yes** or **don't know** → the same: skip 10S.4 on the SHARED cluster."

**TM2. The SHARED rollbacks, which are the only way back when the app is down, use a STAMP that is named nowhere, saved nowhere, and not guarded (L1133, L1151, L1719).**
- **Where STAMP appears.** 10S.2 prints `backup: …-$STAMP` to the terminal only; that block has no `tee`. The 10S Record line (L1163) doesn't ask for it.
- **The placeholders.** L1133 writes `<STAMP>`, and L1151 and L1719 write `<<STAMP>>`, so the rule "a placeholder always says which output fills it" (L12) is broken.
- **What a mistyped STAMP does.** `cp` fails, `&&` skips the restart, and the API stays on a `.env` whose new user doesn't work. Nothing pre-made covers this.

**Failure scenario.** 10S.3 shows `bad auth`, so the app is down. The terminal has scrolled, he types the minute wrong, gets `cp: cannot stat`, and has no next step.

**Fix text.** Replace L1151 (and the L1133 and L1719 commands) with a block that needs no typing, run in the same droplet window as 10S.2:
```bash
B=$(ls -t /root/runbook/env-before-rotation-* 2>/dev/null | head -1); if [ -n "$B" ] && grep -q '^DATABASE_URL=' "$B"; then cp -a "$B" /root/server-skyproperty/.env && pm2 restart <<API_ID>> && echo "restored from $B"; else echo "NO ENV BACKUP FOUND: change nothing; send me 10-shared-restart.txt"; fi
```
Add `STAMP ______` to L1163.

**TM3. A failed backup copy can leave the droplet's disk full, yet the runbook says "nothing changed" (L1388/L1396, L1495/L1506, L1420, L1531).**
- **Why it happens.** `cp -a` that fails on ENOSPC leaves the partial copy behind. `.next` usually holds `cache/` (often 0.5–2 GB), and the disk check only asks for 2 GB, rounded up (N5).
- **What it hurts.** "ABORT, nothing to roll back" then leaves a full disk under the ~20 pm2 apps for the rest of the night.

**Fix text.**
- In both `else` branches, use `else rm -rf /root/runbook/api-dist-before-$STAMP; echo "BACKUP FAILED: nothing changed (partial copy removed)"; fi`. For 15.2, use `web-$LABEL-next-before-$STAMP`.
- In 15.2's disk check, compare with the size of `.next`:
  ```bash
  WEB_DIR=<<WEB1_DIR>>; WEB_ID=<<WEB1_ID>>; LABEL=skynova
  a=$(df --output=avail -BM "$WEB_DIR" | tail -1 | tr -dc 0-9); s=$(du -sm "$WEB_DIR/.next" | cut -f1); echo "avail ${a}M, .next ${s}M"; [ "${a:-0}" -ge $(( 3 * ${s:-0} + 2048 )) ] && echo DISK-OK || echo "DISK-LOW: stop step 15"
  ```

**TM4. After a step 14 abort or rollback, nothing says whether step 15 still happens (L1420–1426, L1444–1451).**
- Only `BACKUP FAILED` says "(and step 15)".
- "Then run step 13's S1-0 and S4 lines again: they must show the old values" means running lines cut out of a guarded block. Running S4 logs the token out again, and no outcome is given if the values aren't the old ones.

**Fix text.**
- After L1426 and at the end of L1451, add: "After any step 14 abort or rollback: **no step 15 or 16 tonight.** Go to step 17."
- Replace "Then run step 13's S1-0 and S4 lines…" with a pre-filled block:
  ```bash
  probe "S1-0 after rollback" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=runbook-not-an-id" | tee ~/runbook/14-rollback-check.txt
  ```
  Then say: "Expected: `HTTP 500` with `ObjectID`. Anything else → record it and send `14-rollback-check.txt`." Under TB1, guard this block with `[ "$TOKEN_A_VERIFIED" = yes ] &&`.

**TM5. The S1a retry isn't saved, so the bake rule can never see it (L1335, L1637).**
L1335 says "Re-run only the S1a line". That line, cut out of the block, has no `tee`, and `13-before.txt` keeps the `0`. L1637 then requires "`13-before.txt` showed S1a `companiesProcessed: 1`". A good retry therefore leaves the bake clock "not started", and running a single line is an edit of the block.

**Fix text.** In L1335, replace "Re-run only the S1a line" with:
```bash
[ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ] && probe "S1a retry" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=$COMPANY_B" | tee -a ~/runbook/13-before.txt
```
In L1637, write "the **last** S1a line in `13-before.txt`".

**TM6. 15.3 asks for an edit: "with the disk check's first line replaced by" (L1565).**
Pasting 15.2's disk block unchanged, as rule L12 says, sets `WEB1` again. The build then rebuilds skynova, and the elitews laptop check fails, which sends him into a rollback of the wrong host. The NM7 resolution removed the same pattern elsewhere.

**Fix text.** In 15.3, write out the full disk-check block pre-filled with `<<WEB2_DIR>>`, `<<WEB2_ID>>` and `LABEL=elitews` (the TM3 version), then say "then 15.2's build block and restart block, unchanged".

**TM7. T2.3's error fallback is an edit: "the `RO_PW` blocks there work here too, with this file name" (L1819).**
Pasted unchanged, 7.4's block runs `scheduler-check.js` and overwrites `07-scheduler.txt`. He sees scheduler output and no refusals.

**Fix text.** Replace L1819 with two pre-filled blocks: `read -rs RO_PW && echo "password length: ${#RO_PW}"`, and the T2.3 command with `--password "$RO_PW"` and `refused-check.js` / `after-tier2/refused-$(date +%Y%m%d).txt`.

**TM8. T2.6's fallback can't be done, and a wrong manual payment has no rollback, which leads to a double payment (L1883; L20; L1709–1723).**
- **No edit exists.** There is no payment update route in `tier2` (`Financial.Routes.ts:129–134`: list, bulk, create, get, cancel). No web worktree has an edit either (only **Cancel payment**). "Open the payment, correct the Notes, save" is impossible.
- **What follows.** A payment saved with a mistyped note stays "handled already: no" forever. The next weekly T2.3 then says "ask WaafiPay, then T2.5", and T2.5 leads to D6, a second payment for the same money.
- **The label rule.** L20 promises a rollback row for every CHANGES SOMETHING step. T2.6 has none.

**Fix text.**
- Replace L1883's "If it still says `no` … run T2.3 again" with: "If it still says `no`: **don't cancel it and don't record another.** Write in T2.7 'recorded, notes wrong: receipt ____' and send me the block. Payments can't be edited; I correct it in daylight."
- Add D0b after D0: "**Your T2.7 Record lines already show a payment for this referenceId** → nothing; send me the block."
- Add a rollback row: "T2.6 manual payment | Wrong amount, wrong invoice or wrong notes → don't cancel, don't edit, don't record again. Send me the receipt number and the block | —".

**TM9. T2.4 has him write to WaafiPay as the merchant, but each Company is its own WaafiPay merchant (L1825–1843).**
`waafi-invoice-payment.service.ts:1094` reads `companyWaafiPaySettings` for the invoice's Company, which holds its own `merchantUid`, `apiUserId` and API key. "Merchant: ____ (your merchant name, as on your WaafiPay contract)" is therefore not his to fill. WaafiPay merchant support normally answers only the merchant, and whom to ask becomes a judgement.

**Fix text.**
- Add to the T2.2 block, per Company: `print("   WaafiPay merchant: the Company's own account (" + (db.CompanyWaafiPaySettings.countDocuments({ companyId: t.companyId }) ? "configured" : "NOT configured") + ")");`. Update "Expected: saved: 39 lines".
- Reword T2.4's first line: "**The merchant is the Company, not Sukaan.** Send this message to that Company's admin and ask them to send it to WaafiPay from their merchant account and forward the reply to you. Fill 'Merchant' with the Company's name."
- Add a D-row: "`NOT configured` → D8."

#### NIT

- **N1 (L404).** "or the reflog's newest line is a … dated after 2026-10-01 that moved HEAD to another commit" can never be true once HEAD is `aebf690`, because the newest reflog entry is always the current HEAD. As written, it reads as a judgement. Delete it, or write "or the newest reflog line's SHA isn't `aebf690`".
- **N2 (L104–110).** `redact` misses three shapes (tested):
  - an unencoded `@` in a URL password, `://u:pa@ss@h` → `://***@ss@h`, which leaks the tail;
  - a single-quoted key, `'password': 'x'`;
  - path-borne webhook secrets (`hooks.slack.com/services/…`).

  Add `-e "s#('(password|passwd|token|secret)'[[:space:]]*:[[:space:]]*')[^']*#\1***#Ig"` and `-e 's#://[^[:space:]]*@#://***@#g'` (greedy to the last `@`), plus a sample of each to the self-test. All three only matter in the pm2 log greps.
- **N3 (L1688).** `for f in $(tar tzf …)` splits on spaces. A leaking file whose name has a space (for example a screenshot saved as `06 access before.png`) is counted but not named. Tested: count 1, no name. The package is still deleted, so this is safe. Use `tar tzf "$T" | grep -v '/$' | while IFS= read -r f; do …; done`.
- **N4 (L203, L1422).** pm2 `watch` isn't checked. If the API runs under watch, 14.2's in-place `tsc` restarts it onto half-built `dist`, and "users never saw anything" is false. Add `p["pm2_env"].get("watch")` to S3's print, and add to 14.2's ABORT list "S3 shows `watch` True for `API_ID` → no step 14".
- **N5 (L1378, L1483).** `df -BG` rounds **up**, so 1.1 GB free prints `2` and passes. Use `-BM` and compare with 2048 (TM3 does this for 15).
- **N6 (L1440).** "`uptime before` ~ hundreds of thousands". On night 2 after a SHARED night 1, it is about 86 400 (one day). It isn't a rule, but it looks like a mismatch. Write "`uptime before` large (thousands or more)".
- **N7 (L1821, L1887–1889).** T2.3 says "Company names … Never send it to me", but T2.7's Record line, which he does send, carries "Company ______". Say "Company (name is fine in the Record line)", or label Companies there too.
- **N8 (L18).** As the second resolution noted, night 2 has no latest start. Pre-decide it: "Start night 2 no later than 22:00; later → another night."
- **N9 (L759, L1699, L1705).** The `06-access-before-*.png` screenshots, which are filtered on the leaked username, are sent. "Never send: usernames from 6.2" says the opposite. Either crop the Username column or drop the item from "Never send".
- **N10 (L1339 vs L1025).** S2 before-probes failing twice gives "no step 15 tonight", but step 14 may still ship alone. The GATE's rationale is "the bake clock starts only when both deploys have landed". Say "no steps 14–16 tonight".

### Judgement leaks still in the text
- **L1559:** "open https://property.skynova.dev, sign in, see the dashboard". As whom? This feeds TB1.
- **L1147:** "it loads with data". Signed in as whom? (TB1 fix)
- **L1133 / L1151 / L1719:** `<STAMP>` / `<<STAMP>>`, with no source and no guard (TM2).
- **L1426–1451:** after a step 14 rollback, is step 15 still on? And "run step 13's S1-0 and S4 lines again: they must show the old values", with no outcome otherwise (TM4).
- **L1335:** "Re-run only the S1a line" (TM5).
- **L1565:** "with the disk check's first line replaced by" (TM6).
- **L1819:** "with this file name" (TM7).
- **L1883:** "open the payment, correct the Notes, save" (TM8).
- **L1832:** "Merchant: ____ (your merchant name, as on your WaafiPay contract)" (TM9).
- **L404:** "that moved HEAD to another commit" (N1).

Everything else I read is pre-decided, or is recording-only.

### Verdict
**Not ready to hand over until TB1 is fixed.** It is one block and two guard edits. With TB1 fixed, night 1 (Parts A and B, and step 17) can be handed over as it stands: TM1 and TM2 affect only the SHARED path, and their failure is recoverable (TM2) or limited to a system other than the live API (TM1). They should still be fixed first, because the SHARED path is the expected one (3.4's guess). TM3–TM6 affect night 2. TM7–TM9 affect only the after-Tier-2 procedure, which isn't run until Tier 2 is released.

---

## Resolution of the third review

**Applied:** 2026-11-07, 00:55 EAT. **Result:** 20 findings (1 BLOCKER, 9 MUST-FIX, 10 NIT): **13 FIXED, 7 FIXED DIFFERENTLY, 0 SKIPPED.** The 3 PARTLY items (T2.3, T2.4, T2.6) and all 10 quoted judgement leaks are closed by those fixes.
**Checks:**
- **Syntax.** All **76** `bash` blocks pass `bash -n` (Git Bash), with every `<<…>>` filled with a dummy value. That is 69 plus the new ones: two token checks, the S1a retry, the post-rollback check, the second step 15 rollback, 15.3's disk check and T2.3's two fallback blocks. No `<<…>>` is left unfilled, and the 6 inline `python3 -c` programs are unchanged.
- **Scripts.** `scheduler-check.js` is still **100** lines. `refused-check.js` is now **41** lines (the T2.2 "Expected" says so). Both pass `node --check`.
- **Tests on made-up data only:**
  - `redact_selftest` prints `REDACT-OK` with the three new samples. 17 lines the runbook reads came through byte-identical, among them the new `rollback record:` lines (`OLD_SHA=`, `BACKUP=`, `API_ID=`, `WEB_DIR=`, `WEB_ID=`), S3 with `watch False`, `BACKUP FAILED: … (partial copy removed)` and `/health`.
  - The token check, against a stubbed `curl`, gives `yes` for Company A's profile JSON and `no` for a client's name, a revoked token and `ZZ RUNBOOK TEST AB`. The 13.2 block and the retry print `STOP` and send nothing when `TOKEN_A_VERIFIED=no`.
  - 10S.2's backup logic, against a fake `.env`:
    - the first paste makes a backup;
    - a second paste while `.env` still holds the old user makes a fresh one;
    - a paste after the switch keeps the first.
  - The 10S rollback restores from the record. It refuses (`NO ENV BACKUP FOUND`) when there is no record, and when the backup already holds `sukaan-app-2026-11`.
  - Step 14, against a fake root with stubbed `git`, `pm2`, `npm` and `curl`:
    - both rollbacks refuse with no record;
    - the build writes the record;
    - a second paste keeps it;
    - both rollbacks restore `aebf690` and the old `dist`;
    - a `cp` that fails with "No space left" leaves no partial copy and no record, and nothing is checked out.
  - Step 15: the build writes the skynova record and the skynova rollback restores the old `BUILD_ID`. The elitews rollback, with no record, touches nothing.
  - `refused-check.js` against a stubbed `db`, four cases:

    | Made-up case | Output |
    |---|---|
    | Handled correctly | `NEXT: D0` |
    | The right note, but on another invoice | `ON ANOTHER INVOICE`, then `NEXT: T2.6 undo` |
    | A cancelled payment (`isDeleted`) | Not counted: `no`, then "ask WaafiPay" |
    | A Company with no WaafiPay settings | `NOT configured`, then `NEXT: D8` |

Nothing was run against the droplet, Atlas, a bucket or a database. No credential value was written to any file. The test fakes (`FAKEOLD`, `FAKEUID1`, `FAKEPHONE` and so on) live under the session scratchpad's `r4*` folders.

**Totals: unchanged. 6 h 40 min (7 h 10 min SHARED); night 1 3 h 45 min (4 h 15 min), night 2 2 h 45 min, plus 10 min the next day.** The token checks add about a minute each, inside step 12's and step 16's existing time. The rollback records add no step. TM1 can only shorten the SHARED path.

| Finding | Resolution | Reason (for FIXED DIFFERENTLY) |
|---|---|---|
| TB1 | FIXED DIFFERENTLY | **The endpoint was checked in `live-api`.** At both `dd51458` and `aebf690`, `GET /api/v1/auth/profile` (`authRoutes.ts:94`, mounted at `index.ts:245`) takes a Bearer header (`auth.ts:117`). It returns `data.user.company.companyName` (`AuthController.ts:157`, `formatCompanyForClient`). Express's default `res.json` has no spaces, and no `json spaces` setting exists in `src`, so the exact grep matches.<br>**Added as given:** the check block after both `read -rs TOKEN_A` blocks (12.3, 16), and both guards in 13.2 and 16 with the new STOP text. 10S.3 now says "**with your platform admin account**". 15.2 and 15.3 now say "sign in **as Runbook Admin A**", and say why: step 16 copies the token from that browser.<br>**What is different:** each `read -rs TOKEN_A` block now starts with `TOKEN_A_VERIFIED=no`. Otherwise a `yes` left over from 12.3 would let step 16's probes run on a new, unchecked token if the check block were skipped. The same guard also covers the new S1a retry and the post-rollback check (TM4, TM5). The check also prints `no` for a logged-out token, because `authenticate` refuses blacklisted tokens. |
| TM1 | FIXED | Both 6.4 rows and the 6.1 Record question are added. Because the repo has a `Backend/vercel.json`, "don't know" counts as an honest answer and is read as yes. 10S.4 now begins "only if 6.4 did not say 'skip 10S.4'". The step 10 Record line gains "SHARED, stopped before 10S.4". |
| TM2 | FIXED DIFFERENTLY | **The backup's name is written to a file.** 10S.2 writes it into `/root/runbook/env-rotation-backup.txt`, and the one 10S rollback block reads it from there. The 10S.2 abort, the 10S.3 abort and the rollback table all use that block.<br>**Guards:** the rollback runs only if the backup has a `DATABASE_URL=` line **and does not contain `sukaan-app-2026-11`**. Otherwise it prints `NO ENV BACKUP FOUND`.<br>**Why not the review's `ls -t … \| head -1`:** after a second paste of 10S.2 (the `%` case), the newest backup is the `.env` that already holds the new user. Restoring it fixes nothing. 10S.2 therefore keeps the first backup once `.env` holds the new user, and makes a fresh one while it still holds the old user.<br>**Wider than asked:** steps 14 and 15 had the same typed `<<STAMP>>` and `<<old HEAD SHA>>`. The build blocks now write `api-rollback.txt` and `web-<host>-rollback.txt`, with the old SHA, the backup, the pm2 id and the folder. They write it only while the checkout is still on the old code, and check nothing out without it. All four rollback blocks are now pre-filled. They touch nothing unless the record is complete (`NO USABLE ROLLBACK RECORD`). STAMPs now carry seconds, because a second paste within the same minute used to `cp` into the first backup. |
| TM3 | FIXED | Both `else` branches now remove the partial copy and print `(partial copy removed)`. The abort lines match. 15.2's disk check compares free space with `3 × .next + 2048` MB. |
| TM4 | FIXED DIFFERENTLY | **The review's check block would print `HTTP 401`, not `500`/`ObjectID`.** At `aebf690`, `authenticate` already refuses blacklisted tokens (`auth.ts:73`; the S4 hole is `optionalAuth` on `/auth/check` only), and 13.2 logged `TOKEN_A` out.<br>**What it does instead:**<br>• The check runs after a fresh token, the `read -rs` block and the token check. It is guarded by `TOKEN_A_VERIFIED` and saved to `14-rollback-check.txt`.<br>• "Anything else" leads to a pre-decided step: record it and send.<br>• "**After any step 14 abort or rollback: no step 15 or 16 tonight.** Go to step 17." is added after both rollback blocks, and to the rollback table. |
| TM5 | FIXED DIFFERENTLY | **The same token problem: the retry as given would get `401`.** It is now three numbered steps:<br>1. Redo 12.2's B line.<br>2. Get a fresh A token and run the token check.<br>3. Paste the guarded block, which appends to `13-before.txt`.<br>The bake rule and the 13.2 Record line now read the **last** S1a line. |
| TM6 | FIXED | 15.3 has the full disk-check block, pre-filled with `<<WEB2_DIR>>`, `<<WEB2_ID>>` and `LABEL=elitews` (the TM3 version), then "15.2's build block and restart block, unchanged". A `DISK-LOW` on elitews has a pre-decided outcome: skynova stays on the fix, and S2 counts as not shipped. Its rollback is the pre-filled **elitews** block. |
| TM7 | FIXED | T2.3 has its own pre-filled Bad list: auth, IP, role, and the two `RO_PW` blocks running `refused-check.js` into `after-tier2/refused-<date>.txt`. It warns not to paste 7.4's blocks. On a third failure he sends only the error line, because the file holds phone numbers. |
| TM8 | FIXED DIFFERENTLY | **Cancel and re-enter, as the brief asked, not the review's "don't cancel".**<br>**Checked in `tier2`:** **Cancel payment** exists (`POST /payments/:id/cancel`, `PaymentController.ts:948`, `payment-delete.service.ts`). It needs a reason, refuses only non-refunded gateway payments (a manual payment isn't one), and sets `isDeleted: true` plus `cancelledAt`/`cancelReason`. The T2.2 query already excludes `isDeleted`. In `tier2-web`, Save opens the new payment's page (`RecordPaymentForm.tsx:194`), with the receipt number and **Cancel payment** (`PaymentDetailView.tsx`, reason field "Reason", status "Cancelled").<br>**T2.6 changes:**<br>• Step 5 records the receipt number.<br>• A new step 6 (still `no`, a wrong amount, or `ON ANOTHER INVOICE`) leads to **"T2.6 undo"**:<br>&nbsp;&nbsp;– cancel, with a fixed reason;<br>&nbsp;&nbsp;– it must show Cancelled, and any error means stop and send (for example, closed books, which `assertBooksOpenFor` refuses);<br>&nbsp;&nbsp;– T2.3 must show `no`;<br>&nbsp;&nbsp;– record again;<br>&nbsp;&nbsp;– at most twice; a second failure is cancelled too, then stop. The invoice keeps its debt, as before.<br>**The query** prints `ON ANOTHER INVOICE`, and `NEXT: T2.6 undo` for a correctly noted payment on the wrong invoice. Before, it showed `YES`/D0, so a wrong-invoice payment passed as handled.<br>**D0b** is reworded to fit: a Record line shows an uncancelled receipt but the block says `no`, so do "T2.6 undo" on that receipt.<br>**Rollback row** added: "T2.6 Manual payment". T2.7 records the receipt and any cancelled receipts. |
| TM9 | FIXED DIFFERENTLY | **The review's line would always print `NOT configured`.** The collection is `company_waafipay_settings` (`@@map`, `schema.prisma`), not `CompanyWaafiPaySettings`.<br>**Per Company:** after `== Company: <name>`, the query prints `WaafiPay merchant: this Company's own account, merchant UID <uid> (configured)` or `(NOT configured)`. `NOT configured` leads to `NEXT: D8` and is in D8's text.<br>**T2.4** says "The merchant is the Company, not Sukaan". It gives a pre-written one-line cover note to the Company's admin. The Merchant field is the `== Company:` name and the merchant UID from the output. The Record line says who it was sent to and when the reply was forwarded. |
| N1 | FIXED | "or the first line under `== recent checkouts and pulls (reflog)` doesn't start with `aebf690`". |
| N2 | FIXED | The greedy `://[^[:space:]]*@`, the single-quoted keys, and `hooks.slack.com/services/…`, with a sample of each in the self-test. |
| N3 | FIXED | `tar tzf … \| grep -v '/$' \| while IFS= read -r f`. |
| N4 | FIXED | S3 prints `watch <value>`. A stop line before 14.2's build block: anything but `watch False`/`watch None` on the API's line means no steps 14–16. The wording allows for pm2 storing a path list. |
| N5 | FIXED | 14.2 uses `-BM` against 2048. 15 uses TM3's check. |
| N6 | FIXED | "large (thousands or more; about 86 400 if …10S.3 the night before)". |
| N7 | FIXED | "Company (its name is fine here; this line has no phone number)". |
| N8 | FIXED | "Start night 2 no later than 22:00 (Mogadishu); later → another night", in item 6 and as N2.1's first check. |
| N9 | FIXED DIFFERENTLY | **The screenshots are kept but cropped:** 6.4 item 5 says to crop the Username column out (Win+Shift+S), and step 17 item 6 repeats it. "Never send: usernames" stays true. The IP, time and result columns are the evidence; the username isn't. |
| N10 | FIXED | "no steps 14–16 tonight", with ADR-036 as the reason. The retry also takes a fresh token, because the block logged the old one out. |
| T2.3 / T2.4 / T2.6 (PARTLY) | FIXED | By TM7, TM9 and TM8. |
| Leaks L1559, L1147 | FIXED | By TB1. |
| Leak L1133/L1151/L1719 | FIXED | By TM2 (and the step 14 and 15 records). |
| Leaks L1426–1451, L1335, L1565, L1819, L1883, L1832, L404 | FIXED | By TM4, TM5, TM6, TM7, TM8, TM9 and N1. |

**Not resolved from here:**
- **TM1 means the leaked password may stay live on the SHARED path.** `Backend/vercel.json` exists and `SCHEDULER-in-production.md` Q6 is open, so the 6.1 answer will likely be "don't know". On the SHARED cluster that means 10S.1–10S.3 only. The app moves to the new user, but **the leaked password stays valid until a daylight decision**. That is the price of not breaking an unknown system at night.
- **Tier 2 code moved on.** `tier2` is now at `1ac88ff`, a descendant of `60e6e24`. Cancel and the schema were read there. The released build must still have **Cancel payment** for manual payments, and `isDeleted` on cancel, for "T2.6 undo" and the query to hold.
- **"T2.6 undo" needs his own Record line** when he skipped step 5's re-run on the day. D0b catches it only if the receipt was written down.
- **The token check rests on the company name.** It assumes nobody renames test Company A, and no client Company is called `ZZ RUNBOOK TEST A`.
- **Carried over from the second resolution, still open:** `mawk` is untested; a few lines are masked rather than stripped; 17.2 checks one secret shape; `AUTOMATION_DISABLED` is read as it is today.

---

## Final blocker check (brief 6)

**Date:** 2026-11-07, 01:05 EAT. **Reviewer:** a fourth independent verifier, blockers only. I didn't write the runbook or any review or resolution. I read all 2005 lines of the runbook, the third review and its resolution, `CONTEXT.md` and `docs/decisions/`. In `C:\dev\sukaan-wt\live-api` I read `AuthController.ts` (`getProfile`, `checkAuth`, `formatCompanyForClient`), `company-access.ts`, `authRoutes.ts` and the `/health` handler in `src/index.ts`, at `aebf690` and `dd51458`. Nothing was run against the droplet, Atlas, a bucket or a database. No credential was written to any file. The runbook wasn't edited.

### Verdict: **NOT READY TO HAND OVER**: one BLOCKER, on the SHARED path of step 10 (night 1)

#### FB1. In 10S.3, a restart that misses the public API still reads as "passed", and 10S.4 then kills the password the live process is still using (L1142–1149, L1151, L1154, L1164)
- **What the block shows.** 10S.3 restarts `pm2 restart <<API_ID>>`, a typed placeholder. `/health` (`src/index.ts:228–233`) returns `"status":"OK"` and `process.uptime()` and **never touches the database**. So `after:` is `OK` whichever process was restarted. The only sign that the restart hit the public API is `"uptime":` below 60, and that is in **Expected** (L1151) only.
- **What the ABORT line checks.** The ABORT line (L1154) checks only "`after:` isn't OK, the logs show an auth error, or the dashboard won't load". 10S.4 (L1164) says "Only after 10S.3 passed". Unlike 14.3 (L1478–1481), 10S.3 has no pre-made reading of the uptime.
- **Failure scenario.** He types `<<API_ID>>` wrong, for example `11` (`property-server`, which S3 shows with the same cwd) or `41` for `14`. Some other process restarts.
  - `after:` shows `"status":"OK"` with uptime in the hundreds of thousands.
  - The other process's log lines show no `bad auth`.
  - The dashboard loads, because the **untouched** live API still holds the old password in memory.
  - Nothing matches ABORT, so he does 10S.4 and changes the old password.
  - 10S.5 checks `/health` only, which is `OK`.
  - From then on, every new database connection the live API opens (pool growth, an Atlas failover or maintenance, a dropped idle connection) fails authentication. The API serves errors until someone restarts the right id. Nothing in the runbook connects that outage to tonight. The rollback row "SHARED, after 10S.4" assumes the *new* user is failing. It sends him to re-run 10S.2/10S.3, which works only if this time he types the right id.
- **Rubric:** item 7 (a placeholder whose wrong value leads to 2), and item 6 (a safety check, the uptime, that is skipped without notice).
- **Fix text** (two sentences, no block change):
  - In L1154, after "or the dashboard won't load", add: "**, or `after:` shows `"uptime":` of 60 or more** (the restart did not reach the public API, which is still on the old password; send me `10-shared-restart.txt` and `03-1-host-map.txt` too)".
  - In L1164, replace "Only after 10S.3 passed" with: "Only if 10S.3's `after:` showed `"status":"OK"` **with `"uptime":` below 60**, its log lines showed no `Authentication failed` / `bad auth` / `P1000` / `P1001`, and the dashboard loaded".

  The 10S rollback block then restores the old `.env`, so the file again matches what the live process holds. It is safe even if the wrong id is passed again.

### TB1 and TM2: verified resolved, by reading the blocks
- **TB1 is RESOLVED.**
  - **Reset on every new token.** Every `read -rs TOKEN_A` block (L1279, L1661) starts with `TOKEN_A_VERIFIED=no`.
  - **The check block** (L1286, L1666) sets `yes` only if `/auth/profile` returns `"companyName":"ZZ RUNBOOK TEST A"`.
  - **Every probe block is guarded:** 13.2 (L1328–1329), the S1a retry (L1368), the post-rollback check (L1494) and step 16 (L1675–1676).
  - **In code:** `getProfile` returns only the caller's own `company` (`formatCompanyForClient`, `companyName: company.name`), and `companyAccess` for a GLOBAL_ADMIN is `{ readOnly: false }` with no names. So no platform-admin or client token can match. `/profile` is behind `authenticate`, so a logged-out token gets `no`.
  - **Stub test** (made-up JSON): `ZZ RUNBOOK TEST AB` → `no`, and step 16 sent **0** probes and printed `STOP`. The right name → `yes`, and all 13 probes ran and were saved.
  - L1152, L1623 and L1644 now say whom to sign in as.
- **TM2 is RESOLVED.**
  - **10S.2** (L1123) writes the backup's path to `/root/runbook/env-rotation-backup.txt`. Once `.env` holds the new user, it keeps the first backup.
  - **The 10S rollback** (L1158) reads that file. It refuses unless the backup has `DATABASE_URL=` and does **not** contain `sukaan-app-2026-11`.
  - **Step 14:** 14.2 (L1417) writes `api-rollback.txt` only while HEAD isn't `dd51458`, and checks nothing out without a record (L1419). Both step 14 rollbacks (L1457–1459, L1486–1488) read it and refuse an incomplete record.
  - **Step 15:** the build (L1544) writes `web-<label>-rollback.txt` on the same rule, and both host rollbacks (L1593–1603) read it.
  - No `<STAMP>`, `<<STAMP>>` or typed SHA is left in any block.

### Checked and found no blocker
- **Syntax.** All **76** `bash` blocks pass `bash -n` (Git Bash) with every `<<…>>` filled with a dummy value. No placeholder is left unfilled.
- **Secrets in sent files.**
  - Every saved droplet output passes through `redact`, or saves only paths, counts or command words.
  - 17.1 excludes `*-before-*` (which covers `env-before-rotation-*`), bundles and `redact.sh`, and counts what slipped through.
  - 17.2 excludes `sweep/`, `after-tier2/`, `*.git` and bundles, and counts `user:password@` strings.
  - The label-to-name list (L1007) and 6.2's usernames are terminal-only.
  - `/auth/check` (saved in `12-token.txt`, `13-before.txt`, `16-after.txt`) returns `userId` and `role` only, and no token.
- **Real-client jobs.** S1 runs only with both guards. `membership-expiry` is forbidden. 7.5 forbids Run now and bulk-generate.
- **Scheduler yes/no.** The Q1 table's first two rows catch a disabled scheduler and an empty September. The API_ID-is-14 row catches the wrong process. LOW/MISSING use exact rules, and November draws no conclusion.
- **Database lockout, apart from FB1.** P1–P9 make every unclear case ABORT. TM1's two 6.4 rows skip 10S.4 when another system may share the user.

**Not a blocker, noted:** 10S.2 accepts an empty password (Enter with nothing pasted). The 10S.3 dashboard check then fails and the 10S rollback restores the old `.env`, so the API is down for about a minute at most.

**With FB1's two sentences applied, the runbook is ready to hand over.** Nothing else I found meets the blocker bar.

## Resolution of the final blocker check (brief 6)

| Id | Resolution |
|---|---|
| FB1 | **FIXED** by the orchestrator, using the reviewer's exact fix text:<br>• 10S.3's ABORT line now also aborts when `after:` shows an uptime of 60 or more.<br>• 10S.4 now runs only when 10S.3 showed OK with uptime below 60, no auth errors in the logs, and the dashboard loaded.<br>No block changed. |

With FB1 fixed, the final check's verdict becomes **READY TO HAND OVER**. That is what the reviewer said would follow from these two edits. The edits weren't reviewed again.

## N1/N2 procedures added (brief 6)

Two after-release procedures for the ledger review's AT-RELEASE items N1 and N2 (`TIER-2-deltas.md` § "Ledger review: release candidate (brief 6)"), placed after T2.7 in `DROPLET-RUNBOOK.md`. Names were checked against the release candidate `352e869` (`prisma/schema.prisma`, `waafi-invoice-payment.service.ts`, `waafipay.service.ts`, `WaafiPayWebhookController.ts`). Not reviewed yet.

- **N1: "After the Tier 2 release, not tonight: WaafiPay overpayments" (T3.1–T3.6), read-only.**
  - T3.2 saves `overpay-check.js` (33 lines, `find` only): every `PostingFailure` row with operation `WAAFI_OVERPAYMENT`, per Company and referenceId, with the excess read from the row's message, the transaction, the invoice and the recorded payment. `NEXT: O1` when the payment is cancelled, REFUNDED, or not found.
  - T3.4 decision table O0–O6. No row uses Refund WaafiPay, Cancel payment or Record Payment, and the Company must not refund through its WaafiPay merchant account either, because the refund webhook reaches the same code (known-bugs row 11, R5-A2-1a). The only settlement is the Company giving the excess back outside the system. **No tenant-credit mechanism exists** at `352e869`: there is no credit field on Tenant, Lease or Invoice, and nothing carries an excess forward.
  - T3.5 is a pre-written message to the Company's admin. It includes "don't pay the excess out to the Owner": the Owner's balance includes it as rent, less the fee.
  - T3.6 is the Record line.
- **N2: "After the Tier 2 release, not tonight: WaafiPay approvals stored but never recorded" (T4.1–T4.5).**
  - T4.2 saves `approved-check.js` (51 lines, `find`/`countDocuments` only): `waafipay_transactions` with no `financialPaymentId`, whatever the status, whose `rawResponse` is an approval in either stored shape. The two shapes are the synchronous answer or legacy callback (`responseCode "2001"` with `params.state`, or a top-level `state`, of SUCCESS/APPROVED), and the signed webhook (`mapped.responseCode "2001"` with `mapped.params.state` SUCCESS). States are normalised as `isWaafiPaymentCompletedState` does.
  - It sends T2.3's own transactions to T2.3 (A1), and skips ones that already have a gateway payment (A0). Rows still in flight wait, or are sent to me after 24 h (A5/A6), because a manual payment there would be recorded twice. It refuses when other payments landed on the invoice after the request (A7).
  - It also lists `RECORDED TWICE`: a `WAAFI-REFUSED` manual payment whose referenceId the system later recorded itself, which a late signed webhook can do on a CANCELLED or FAILED row. A2 cancels the manual one only, using T2.6 undo steps 1–2. This also covers T2.6 payments.
  - A9 reuses T2.4, T2.5 (D0–D8) and T2.6 unchanged, with T4.3 run in place of T2.3. T4.5 is the Record line.
- **Other edits:** the "Never send" line now names `approved-*.txt` and `overpay-*.txt`. The rollback table has a row for the A2 cancel.
- **Checks:** both JS files pass `node --check`. All 8 new `bash` blocks pass `bash -n` with the placeholders filled. Running the two save blocks into a scratch `HOME` printed `saved: 33 lines` and `saved: 51 lines`, and the files they wrote are byte-identical to the sources. The approval-shape and excess parsing were unit-checked in node on sample answers. Nothing was run against any server or database. No credential value was added.

## Ledger review of T3/T4 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't write T3 or T4. I judged them against the release candidate `352e869` (`C:\dev\sukaan-wt\tier2`, clean apart from the two untracked probes): `prisma/schema.prisma`, `src/services/financial/waafi-invoice-payment.service.ts`, `src/services/waafipay.service.ts` and `src/controller/public/WaafiPayWebhookController.ts`. I also checked them against the ledger review's N1 and N2 (`TIER-2-deltas.md`, lines 2282–2283) and known-bugs row 11. Nothing was run against any server or database, and the runbook wasn't edited. Line numbers are `DROPLET-RUNBOOK.md` lines.

### Verdict: **NOT READY. 2 BLOCKERS, both in T3.** T4 has no blocker but needs 5 MUST-FIX items before it is used.

N1 stays AT-RELEASE until LB1 and LB2 are fixed. N2 is met by T4's query, but LM3–LM6 must land before the owner runs it alone.

### The scripts (check 2)

- **Names, all correct at `352e869`.**
  - Collections: `PostingFailure`, `Company`, `Invoice` and `FinancialPayment` have no `@@map`. `waafipay_transactions` and `company_waafipay_settings` match their `@@map`.
  - The operation strings `WAAFI_OVERPAYMENT` and `WAAFI_APPROVAL_REFUSED` match `posting-failure.service.ts:45,52`.
  - The fields match the schema: `sourceId` = `tx.referenceId` (`:96`, `:124`), `errorMessage`, `financialPaymentId`, `gatewayReference`, `isDeleted`, `cancelledAt`, `status` (PAID/PARTIAL/REFUNDED), and `totalAmount`/`paidAmount`/`balance`.
  - The excess regex matches `recordOverpayment`'s `toFixed(2)` text (`:127`).
- **Both stored approval shapes are detected correctly.**
  - **The synchronous answer** (`:1296`, stored as PROCESSING) and **the legacy callback** (`WaafiPayWebhookController.ts:112`, `{responseCode, responseMsg, params:{referenceId, state}}`) are both caught by the top-level test. That test reproduces `isPaymentSuccessful` exactly: strict `"2001"`; `params.state`, then top-level `state`; normalised as `normalizeWaafiPaymentState` does (`waafipay.service.ts:431`).
  - **The signed webhook** (`:1714`, `{webhook, mapped}`) is caught by the `mapped` branch, since `mapHppPaymentStatusToWaafiResponse` gives `"2001"` with `params.state "SUCCESS"`.
  - The stale branch, poll's failure branch and cancel all pass the stored `raw` back to `markWaafiTransactionTerminal` (`:441`, `:1469`, `:801`). So the approval survives the moves to CANCELLED and FAILED that N2 names. The blind spots are in LM6.
- **Read-only: yes.** The only database calls are `find`, `findOne`, `countDocuments`, `sort` and `toArray`. Nothing calls insert, update, delete, aggregate, `$out`/`$merge`, `runCommand` or `findOneAnd*`. `replace` is used on strings only.
- **`node --check`** (v22.13.0) passes on both, extracted from the heredocs. The line counts are 33 and 51, as the `Expected:` lines say.

### Money (check 1), row by row

| Rows | Double-recorded payment | Owner rent → Company income (row 11) | Excess paid out twice | Wrong invoice |
|---|---|---|---|---|
| O0 | no | **yes, hidden: LM1** | no | no |
| O1, O3, O6 | no | no | no | no |
| O2 (the T3.5 message) | no | no (the refund prohibitions are right and complete; the merchant-portal refund does reach `reverseFinancialPaymentForRefund`, `:1605`) | **yes: LB1, LB2** | no |
| O4 | no | no | **yes: LB2** | no |
| O5 | **yes: LM2** (excess counted again on a later invoice) | no | no | no |
| A0, A1, A4–A8 | no | no | no | no |
| A2 | no (it removes one) | no | no | **possible: LM3** |
| A3 | no | no | no | no, but the re-entry steps leak (LM5) |
| A9 → T2.5 → T2.6 | **yes, in a window: LM4** (and LB1 follows from it) | no (T2.5 never refunds) | via LB1 | no (`away` check, D5) |

### BLOCKER

**LB1 (L2043–2056, L2101–2111; session order L2003/L2142). T3 can tell the Company to refund an "excess" that is really the rent.**
- **How it happens.** A T2.6 manual `WAAFI-REFUSED` payment (from T2.3 D6/D7, or T4 A9) settles the invoice. Later the signed webhook records the same money: finalize accepts a late signed approval on a CANCELLED or FAILED row (`:853–895`, gate at `:874`). Finalize doesn't look at manual payments, and it allows overpayment (`:986`). So the system's payment is an overpayment by construction, and `recordOverpayment` writes a `WAAFI_OVERPAYMENT` row whose "excess" is the whole amount.
- **What the procedures then do.** T3 runs first in the weekly session (T4 is "straight after T2.3", T3 is "in the same session"), and it sends O2's message: "give back exactly ____". Then T4 A2 cancels the manual payment, so the real excess is 0.
- **The result.** The tenant is refunded money they owed. The books still credit the Owner with that rent. Nothing in T3 sees it, because the alarm row is append-only and T3 never looks for `WAAFI-REFUSED` payments.
- **Fix, in `overpay-check.js`.** After the `inv` line (L2051), add the two lines below. Then make `bad`'s first test `man.length ? "recorded twice: a WAAFI-REFUSED payment exists for this referenceId, the excess may not be real" : …`, and change `Expected:` to `saved: 35 lines`.
  ```js
    const man = db.FinancialPayment.find({ companyId: rs[0].companyId, notes: { $regex: "^WAAFI-REFUSED " + ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)" } }, { receiptNumber: 1, isDeleted: 1 }).toArray();
    print("   manual WAAFI-REFUSED payments for this referenceId (cancelled ones too): " + (man.length ? man.map((q) => q.receiptNumber + (q.isDeleted ? " (cancelled)" : "")).join("; ") : "none"));
  ```
  The query deliberately includes cancelled payments, because after A2 the manual payment is cancelled.
- **Fix, in the runbook.** Add to O1's text: "`recorded twice` means the excess may be the manual payment. Don't send T3.5." At L2003, write "in the same session as T2.3, **after T4.3 and any A2 cancel**".

**LB2 (L2123–2128, O4 at L2109). The excess is paid out twice when the Owner has already been paid.**
- **How it happens.** The excess sits in Owner Funds Payable as rent less the fee. Up to a week (the weekly run) plus the Company's reply time can pass before T3.5's item 3 ("don't pay that part out") arrives. Owner payouts exist (`OwnerFinanceController`). If the Owner was paid out in that time, item 2 still says "give back exactly ____".
- **The result.** The excess goes out twice, once to the Owner and once to the tenant. O4 then records "Nothing in the system".
- **Fix, in T3.5.** Make item 2 start: "First check whether the Owner has been paid out since ____ (the alarm date). If yes, don't give anything back yet; reply 'Owner already paid on ____'." Add that reply to item 4.
- **Fix, in T3.4.** Insert a row before O4: "**The Company says the Owner has already been paid** → **Nothing in the system, and nothing given back.** Send me the block and the reply."

### MUST-FIX

**LM1 (L2105–2106). O0 wins before O1.**
- **The problem.** Once a referenceId has a final result, a later **Refund WaafiPay** or **Cancel payment** on it turns the block into `NEXT: O1 (… REFUNDED / payment cancelled)`, but O0 says "Nothing". That is exactly the known-bugs row 11 movement (Owner rent into Other Income), and T3 is the only reader that would catch it.
- **Fix.** Make O1 the first row, and O0 the second, reading "Your T3.6 Record lines already show … **and NEXT is not O1**".

**LM2 (L2110, L2128). "Left as it is" isn't defined.**
- **The problem.** A tenant who overpaid will often pay less next month. With no credit mechanism (L2013), the Company admin then either records a full payment on the later invoice that the tenant didn't hand over, which counts the excess as rent twice and credits the Owner twice, or leaves the invoice owing and the reminders running.
- **Fix, in T3.5.** Add an item: "Don't record a payment on a later invoice for this excess, and don't lower a later invoice. If the tenant wants it taken off a later rent, reply 'tenant wants it off a later rent'."
- **Fix, in O5.** "The Company says the tenant agreed to leave it **and won't deduct it from a later rent**". Add "tenant wants it off a later rent" to O6's list.

**LM3 (L2207–2211, L2266, rollback row L1801). A2 cancels the manual payment without comparing it with the system's.**
- **The problem.** The `RECORDED TWICE` line doesn't show the system's receipt, amount or invoice. Under D7 the manual payment is at WaafiPay's confirmed amount, while the signed webhook records only an amount equal to "asked" (`:1658`). The two can differ, and they can sit on different invoices. Cancelling the manual one then leaves a figure WaafiPay contradicted. And the rollback row's check ("you cancelled the system's payment instead") can't be made from the output.
- **Fix, in `approved-check.js`.**
  - Fetch the twin: `const sp = db.FinancialPayment.findOne({ companyId: p.companyId, gatewayReference: ref, isDeleted: { $ne: true } }, { receiptNumber: 1, amount: 1, invoiceId: 1 })`. Add `invoiceId: 1` to the `twice` projection.
  - Print `| system receipt ` + `sp.receiptNumber` + ` ` + `sp.amount` on each line.
  - Print `NEXT: A2` only when `sp.amount === p.amount && hx(sp.invoiceId) === hx(p.invoiceId)`. Otherwise print `NEXT: A6 (send me this row)`.
- **Fix, in the runbook.** In A2: "Cancel the receipt **before** `| system receipt`."

**LM4 (L2203–2204, A9 at L2273). A9 is offered at once on a CANCELLED or FAILED row.**
- **The problem.** The runbook itself says (L2150) that a late signed webhook can still record these. The webhook handler re-throws non-`WaafiPayInvoiceError` finalize errors (`:1740`), so the provider retries. A manual payment made in that window is recorded twice. That credits the Owner twice until next week's A2, and it creates LB1's false excess.
- **Fix.** Use the same 24 h rule as A5 for every status. Replace `live ? (hours < 24 ? "A5 (wait)" : "A6 (send me this block)") :` with `hours < 24 ? "A5 (wait)" : live ? "A6 (send me this block)" :`. The line count is unchanged. In A5's row, write "Nothing. The system can still record it by itself (in flight, or a late signed webhook)".

**LM5 (L2267, L2273, via L1982 and L1988). "T2.6 undo, unchanged" sends the reader to T2.3.**
- **The problem.** A T4 transaction never appears in T2.3, so undo step 3 ("that referenceId must show `handled already: no`") can't be done. At night, the reader either stops with nothing to check, or re-enters blind. T2.6 step 5 also says to record the receipt in T2.7, not T4.5.
- **Fix, for A3 and A9.** Append: "In T2.6 step 5 and in undo step 3, run **T4.3** instead of T2.3. After the cancel, expect `handled already: no` and `NEXT: A9`. After the re-entry, expect `NEXT: A4`. Write the receipt in T4.5, not T2.7."

**LM6 (L2146–2150). Two blind spots are not stated, so the owner will read "none" as "no stranded payment".**
1. **An approval that a later write overwrote is invisible.** The legacy callback writes `rawResponse` on any status (`WaafiPayWebhookController.ts:112`). The signed webhook's pre-finalize write (`:1714`) does too. A later CANCELED, DECLINED or empty answer therefore erases the stored approval (R-RC-2).
2. **The first run will also list COMPLETED rows with no payment.** The live code wrote COMPLETED whatever finalize did (F-W1).

**Fix.** Add both to "Why this exists".
- (1): "A later non-approval answer from WaafiPay overwrites the stored one, so this list can miss a payment. A customer's 'I paid' still goes through T2.4."
- (2): "The first run may list old `COMPLETED` rows from before the release. Treat them the same way. A7 stops you if someone already recorded them by hand on that invoice."

Recommended, not required: also list `PostingFailure` rows with operation `WAAFI_RECONCILE_FINALIZE` whose transaction has no `financialPaymentId`. Those rows survive an overwrite.

### NIT

- **LN1 (L2047, L2049).** The transaction projection omits `companyId`, so the `gatewayReference` fallback filters on `companyId: undefined`. That is safe: it ends in `payment: NOT FOUND` → O1. Fix: add `companyId: 1` to the projection.
- **LN2 (L2080).** The example shows `WaafiPay took 565.4`, but the message uses `toFixed(2)`. Fix: `WaafiPay took 565.40`.
- **LN3 (L2144).** The header says "only rows A3 and A9" change something, but A2 is also a cancel. Fix: "only rows A2, A3 and A9 …: a cancel, or a cancel and one manual payment by T2.6".
- **LN4 (L2125).** "Each of these would book the Owner's rent as your company's income" is true of the two refunds, not of Cancel payment. Fix: "A refund would book part of the Owner's rent as your company's income. Cancel payment would show the tenant owing money they have already paid."
- **LN5 (L2134).** An off-system give-back leaves the Cash & Bank Account overstated by the excess, and the fee on it in Service Fee Income. Phase 1 must post that as a dated correction document. Fix: add `· paid from (account) ______ · fee on the excess ______` to the T3.6 Record line, so the correction can be posted from the record.

### Judgement leaks and blocks that need editing (check 3)

These are LM5 (A3/A9 re-entry), LM2 (O5) and LM6 (what "none" means). LB1 needs `overpay-check.js` edited, and LM3 and LM4 need `approved-check.js` edited. After the edits, re-run `node --check` and correct the `saved: N lines` lines (T3 becomes 35; T4 changes by LM3's lines).

### Secrets (check 4)

- **No credential values.** The connection strings are `<<APP HOST from 3.4>>` placeholders, the password is read with `read -rs` or prompted, and neither script prints a key or secret.
- `company_waafipay_settings` is projected to `merchantUid` only, which is an identifier. `apiKeyEncrypted` and `webhookSigningSecretEncrypted` are never read.
- The `--password "$RO_PW"` fallback is visible in the laptop's process list while mongosh runs. It is the same as T2.3, accepted before.

## Resolution of the T3/T4 review

All 13 findings are applied in `DROPLET-RUNBOOK.md`: 2 BLOCKER, 6 MUST-FIX and all 5 NITs (LN5 in part). Names were checked against `352e869`, and no code was changed. Where my fix differs from the review's text, the reason is given.

**BLOCKER**
- **LB1: fixed.** `overpay-check.js` now reads the `WAAFI-REFUSED` payments for the referenceId, cancelled ones included, and prints them on a `manual WAAFI-REFUSED payments …` line. Any of them sends the block to O1 (`recorded twice: …`). The T3 header now says to run T3 **after T4.3 and any A2 cancel**, and A2 ends with "Then do T3". O1 now says "Don't send T3.5". If T3.5 went out in an earlier week, O1 also gives a fixed hold line to send to the Company ("please don't give anything back yet").
  - *Better fix, and why:* `bad` now joins **every** reason that applies (`recorded twice`, `not found or unreadable`, `payment cancelled`, `REFUNDED`) and doesn't stop at the first. With the review's chain, a permanent `recorded twice` would have hidden a later `REFUNDED`, which is the row 11 movement LM1 exists to catch. O1 asks for the block once per bracket text, so a new reason is always sent, and an unchanged one isn't sent again every week.
- **LB2: fixed.** T3.5 item 2 now starts with the Owner check against the alarm date (the `first:` date). If the Owner has been paid, nothing is given back and the reply is "Owner already paid on ____". The new row **O7** ("Owner already paid out → nothing in the system, nothing given back, send me the block and the reply") comes before O4. I added it as O7, not by renumbering, so `NEXT: O1` and the existing Record lines stay valid. The table states that its rows are checked top to bottom.

**MUST-FIX**
- **LM1: fixed.** O1 is the first row. O0 now reads "… **and NEXT is not O1**", and it also counts "Owner already paid …" as a final result.
- **LM2: fixed.** There is a new item 4 in T3.5: no payment on a later invoice, no lowering of a later invoice, and the reply "tenant wants it off a later rent". O5 now says "**and won't deduct it from a later rent**". O6 lists that reply.
- **LM3: fixed as written.** The `twice` projection now includes `invoiceId`. Each row fetches the system's payment by `gatewayReference` and prints `receipt <manual> <amount> | system receipt <sys> <amount>`. It says `NEXT: A2` only when the amount and invoice match, and `A6 (send me this row)` otherwise. `amount` is `Float` in the schema, so strict equality compares the stored values. A2 says to cancel the receipt **before** `| system receipt`, and to write both receipts in T4.5 first. T4.3 shows an example row. The rollback row's check is now made in **Financial → Payments** against those two receipts. After the cancel the row is no longer listed, so it can't be checked from T4.3's output. A6 covers the mismatched row ("don't record or cancel anything").
- **LM4: fixed in the runbook script only** (no code change, as briefed). The `NEXT` chain is now `hours < 24 ? "A5 (wait)" : live ? "A6 …" : …`. A5's text names the late signed webhook. "Why this exists" states the 24 h rule for every status. The code-side retry window (the `:1740` re-throw) is unchanged and is still open (see below).
- **LM5: fixed.** A3 and A9 now say to run T4.3 in place of T2.3 in T2.6 step 5 and in undo step 3, with the expected lines. After a payment: `handled already: YES, <amount> …` and `NEXT: A4`. After a cancel: `handled already: no` and `NEXT: A9`. After the re-entry: `NEXT: A4`. Any other `NEXT` means stop and send the block. Receipts go in T4.5, not T2.7, and that includes undo step 4's line. A3 takes the re-entry amount from the T4.5 line.
- **LM6: fixed as written.** Both blind spots are in T4's "Why this exists". The recommended extra (`WAAFI_RECONCILE_FINALIZE` rows) was **not** added. It is a new query, outside this fix's scope.

**NIT**
- **LN1:** `companyId: 1` was added to the transaction projection. **LN2:** the example now says `565.40` (checked: `toFixed(2)` at `:126`). **LN3:** the header now says "only rows A2, A3 and A9 …: a cancel, or a cancel and one manual payment by T2.6". **LN4:** item 1 now has the review's two sentences.
- **LN5: partly applied.** The T3.6 line has `paid from (account, from the Company's reply)`, and T3.5's "given back" reply asks for the account. I left out the "fee on the excess" field: the owner can't fill it without working it out, and it can be computed in daylight from the receipt and the fee setting.

**Checks**
- **`node --check`** passes on both scripts, extracted from the heredocs. **Line counts:** `overpay-check.js` **36** (was 33: +2 for `man`, +1 because `bad` is split over two lines), `approved-check.js` **56** (was 51: the `RECORDED TWICE` loop went from 1 line to 6). The `Expected:` lines now say `saved: 36 lines` and `saved: 56 lines`.
- **`bash -n`** passes on all 8 `bash` blocks in T3/T4, with the placeholders filled. Both save blocks were run into a scratch `HOME`. They printed 36 and 56, and the files are byte-identical to the extracted sources.
- **Mock run.** The logic was exercised in node against an in-memory fake `db`. An alarm with a manual twin gives `NEXT: O1 (… recorded twice …)`. A fresh CANCELLED approval gives `A5 (wait)`. Equal twins give `A2`. Different amounts give `A6 (send me this row)`.
- **Incident (mine), recorded honestly.** While running the save blocks, I also ran one T3.3 `mongosh` block by mistake. Its host was the dummy placeholder `host.example`. It stopped at the hidden password prompt (nothing was entered), and was stopped. It failed `querySrv ENOTFOUND _mongodb._tcp.host.example`. No server or database was reached, and no credential was used. The stray output file in the scratch `HOME` was deleted.
- No credential values were added.

**Still open**
- **Code (not changed here):** a late signed webhook can still record a CANCELLED or FAILED row after 24 h if the provider keeps retrying (the `:874` gate and the `:1740` re-throw). The runbook's 24 h wait narrows that window but does not close it. LB1's O1 routing and A2 are the backstop.
- The `WAAFI_RECONCILE_FINALIZE` extra query (LM6's recommendation) has not been added.
- The fee-on-excess figure (LN5) is left to daylight.
- T3/T4 haven't been re-reviewed since these edits.

## Ledger re-check of T3/T4 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't write T3, T4 or the fixes. I read the blocks and scripts as they stand in `DROPLET-RUNBOOK.md` (T3 at L2001–2148, T4 at L2152–2308, the rollback row at L1801), and checked names and behaviour against `352e869` (`C:\dev\sukaan-wt\tier2`, clean apart from the two untracked probes): `prisma/schema.prisma`, `src/services/financial/waafi-invoice-payment.service.ts`, and, to follow the money, `payment-allocation.service.ts`, `charges.ts` and `books/rent-postings.service.ts`. Nothing was run against any server or database. I didn't run `mongosh` at all, and I didn't edit the runbook. Line numbers are `DROPLET-RUNBOOK.md` lines.

### Verdict: **NOT READY. All 8 findings are RESOLVED, but there are 2 NEW BLOCKERS: RB1 in T4 A2 and RB2 in T3.**

N1 and N2 stay AT-RELEASE until RB1 and RB2 are fixed. Both fixes are small script edits plus one routing line each.

### Verdicts on the T3/T4 review

| Finding | Verdict | What I read |
|---|---|---|
| LB1 | **RESOLVED** (for `WAAFI-REFUSED` payments only; see RB2) | `man` (L2052) matches `^WAAFI-REFUSED <ref>( \|$)` with the referenceId escaped. It includes cancelled payments and uses the alarm row's `companyId` (an ObjectId, the same type as `FinancialPayment.companyId`). `bad` (L2057–2058) joins every reason, so `recorded twice` can't hide a later `REFUNDED`. O1 is the first row, says "Don't send T3.5", and has the fixed hold line for an earlier T3.5. The order is consistent: T4 runs straight after T2.3 (L2154), T3 runs after T4.3 and any A2 cancel (L2003), and A2 ends with "Then do T3". The check doesn't depend on A2 having run: a manual twin that isn't cancelled is caught too. |
| LB2 | **RESOLVED** | T3.5 item 2 asks about an Owner payout since the `first:` date before any give-back. Item 3 still says not to pay the excess out. O7 comes before O4, and the note under the table makes "gave back and Owner paid" an O7. O0 counts "Owner already paid …" as final. |
| LM1 | **RESOLVED** | O1 is first. O0 reads "**and NEXT is not O1**". |
| LM2 | **RESOLVED** | T3.5 item 4 (no payment on a later invoice, no lowering of a later invoice, the reply "tenant wants it off a later rent"). O5 adds "**and won't deduct it from a later rent**", and O6 lists the reply. |
| LM3 | **RESOLVED** as specified, but it doesn't go far enough: see RB1 | `twice` projects `invoiceId`. `sp` is fetched with the same filter as the `twice` count, so it can't be null. The line prints both receipts and amounts. `NEXT: A2` needs `sp.amount === p.amount` and the same invoice; otherwise it's A6. Both amounts are `Float`, so a mismatch goes the safe way (A6). A2 names "the receipt **before** `\| system receipt`", and the rollback row (L1801) is checked in Financial → Payments against the two receipts written in T4.5. |
| LM4 | **RESOLVED** (in the runbook; the code-side window stays open, as declared) | L2219: `hours < 24 ? "A5 (wait)" : live ? "A6 …" : …`, after `sys`, `refused`, `away` and `done`. A5's text names the late signed webhook, and "Why this exists" states the 24 h rule for every status. |
| LM5 | **RESOLVED** | A3 and A9 both say to run T4.3 instead of T2.3 in T2.6 step 5 and undo step 3. They give the expected `NEXT:` after a payment (A4), after a cancel (A9) and after the re-entry (A4). Any other `NEXT:` means stop. Receipts go in T4.5, including undo step 4's line. A3 can only come from a T4-originated payment (T2.3's own transactions stop at A1 first), so "your T4.5 Record line" exists. |
| LM6 | **RESOLVED** | Both blind spots are stated at L2164–2166. The optional `WAAFI_RECONCILE_FINALIZE` query isn't added; it was declared optional. |

The NITs: LN1–LN4 were applied as written. LN5 was applied in part, and I accept the reason (the fee on the excess can be computed in daylight from the receipt and the fee setting).

### Scripts

- **Extracted from the heredocs:** `overpay-check.js` is **36** lines and `approved-check.js` is **56** lines, which matches the `Expected:` lines. **`node --check` (v22.13.0) passes on both.**
- **Still read-only:** the only database calls are `find`, `findOne`, `countDocuments`, `sort` and `toArray`. A scan for insert, update, delete, aggregate, `$out`, `$merge`, `runCommand`, `findOneAnd*`, drop and bulkWrite finds only the field name `updatedAt`.
- **Names correct at `352e869`:** `FinancialPayment.notes`, `gatewayReference`, `receiptNumber`, `isDeleted`, `cancelledAt`, `invoiceId`, `amount`; `PostingFailure.companyId`, `operation`, `sourceId`, `errorMessage`; `waafipay_transactions` (`@@map`), including `updatedAt`, `phone`, `waafiRequestId`, `rawResponse`, `financialPaymentId`; and `company_waafipay_settings.merchantUid`. The excess regex matches `recordOverpayment`'s `toFixed(2)` text (`:126–127`).
- **No credential values.** The scripts print no key or secret, and `company_waafipay_settings` is still projected to `merchantUid` only.

### NEW BLOCKER

**RB1 (A2 at L2293, `twice` at L2223–2231). Cancelling the manual twin can leave deposit and utility money booked as the Owner's rent.**
- **How it happens.** When the system records the late signed approval, the manual `WAAFI-REFUSED` payment has already covered the invoice. `resolveNewPaymentAllocation` then allocates the system payment against the earlier payments (`payment-allocation.service.ts:42–61`). Nothing is left to cover, so `fillInOrder` puts the whole amount on RENT (`charges.ts:169`). The stored split is used as recorded (`chargeSplitsForPayments`). `recordPaymentInBooks` posts `allocation.RENT` through `postOwnerRentCollection` (`rent-postings.service.ts:209–217`): the whole amount, less the fee, is credited to the Owner. The manual payment, by contrast, was split deposit → rent → utilities.
- **What A2 then does.** It cancels the manual payment and keeps the system's. The cancel reverses the manual payment's deposit and utility parts. The system's all-rent split stays.
- **The result.** The invoice total is settled, but its Security Deposit and utility charges show unpaid, and rent shows overpaid by the same amount. The tenant's deposit (a liability to the tenant) and the utility collections now sit in Owner Funds Payable as rent. The Owner can be paid them out, and at move-out the books hold no deposit for this tenant. That breaks "deposits are liabilities, not income" in the opposite direction from row 11. Neither A2's checks nor T3 will see it: T3 routes the referenceId to O1, which is correct, but it never looks at the split.
- **When.** Any invoice with a deposit (first month) or a utility line (water, electricity, waste), which is common. A2's "same amount and same invoice" is true in exactly this case.
- **Fix, in `approved-check.js`.** Add `allocatedDeposit: 1, allocatedWater: 1, allocatedElectricity: 1, allocatedWaste: 1` to the `twice` projection. Print `NEXT: A2` only when, in addition, each of the four is exactly `0` on the manual payment (`=== 0`, not `|| 0`: a missing split is unknown, so it goes to A6). Otherwise print `A6 (send me this row: not rent only)`. Correct the `Expected:` line count.
- **Fix, in the runbook.** In A2's first sentence, add "**rent only**". In A6, under `RECORDED TWICE`, add "or the manual payment covered a deposit or a utility". Which payment to cancel on a mixed invoice is a daylight decision. It may be the system's, which A2 currently forbids, so it can't be pre-made here.

**RB2 (L2049–2059, O2 at L2115). T3 still tells the Company to refund a false excess when the duplicate is a hand-recorded payment that isn't a `WAAFI-REFUSED` one.**
- **How it happens.** Finalize computes the excess against `invoice.balance` at the moment it records (`waafi-invoice-payment.service.ts:982–985`, `allowOverpayment: true` at `:994`). It doesn't check how the invoice got paid. LB1's fix catches only payments whose notes start `WAAFI-REFUSED <ref>`. Two common cases are missed:
  1. Company staff record the WaafiPay money by hand (cash, or a manual "Waafi" payment with free-text notes) after the tenant shows the SMS, and later the poll, reconcile or a late signed webhook records it as well.
  2. T4's own A7 case ("Someone may already have recorded this money by hand", L2298), once the system then records it.
- **Why T3 misses it.** The transaction now has a `financialPaymentId`, so it leaves T4's list. `RECORDED TWICE` only reads `WAAFI-REFUSED` notes. The `WAAFI_OVERPAYMENT` row's "excess" is the duplicated amount, `man` is empty, `bad` is empty, and the block goes to O2. T3.5 then says "give back exactly ____".
- **The result.** The same harm as LB1: the tenant is refunded money they paid only once, and the Owner keeps credit for the same rent twice.
- **Fix, in `overpay-check.js`.** After `man`, add a read of the other live payments on the invoice since the request. This is the same rule T4's `others` uses:
  ```js
  const oth = p ? db.FinancialPayment.find({ invoiceId: t.invoiceId, isDeleted: { $ne: true }, _id: { $ne: p._id }, createdAt: { $gte: t.createdAt } }, { receiptNumber: 1, amount: 1, createdAt: 1 }).toArray() : [];
  ```
  Print the list, and add `oth.length ? "other payments on the invoice since the request: the excess may be a second record" : ""` to `bad`. Then correct the `Expected:` line count.
- **Fix, in the runbook.** In O1's bracket explanations, add that `other payments on the invoice` means the excess may be the same money recorded by hand. A genuine second payment by the tenant, or a "Cancel & try again" double charge (RC5's note), also lands in O1. That is the safe side: I sort those in daylight.

### NIT

- **RN1 (L2107–2109).** T3.4 has a stray empty table header (`| # | The block … |` and its `|---|` row) before the "rows are in the order you check them" sentence. It renders as an empty table, then the real one. Delete L2107–2108.
- **RN2 (L2003).** The bold `**after T4.3 and any A2 cancel**` sits inside an outer bold span, so the markdown breaks it into three spans. The words are still right. Drop the inner `**`.
- **RN3 (not a finding on `352e869`).** RC5 (`603dded`) changes the `WAAFI_OVERPAYMENT` message, and the progress log notes that L2009 and L2083 quote the old one. If Tier 2 ships with RC5, re-check the `excess (\d+…)` regex and the quoted text against the RC5 message before T3 is used.

### Checked and found no new blocker

- **Double record:** A0, A1, A4–A9 as before. A9's re-entry always waits 24 h, and `done` catches any live `WAAFI-REFUSED` payment before A9 is offered.
- **Owner rent → Company income:** no row refunds or cancels a gateway payment. The prohibitions in T3 (L2009–2013) and T3.5 item 1 are complete, and O1 still catches a later `REFUNDED` or cancel.
- **Excess paid out twice:** O7 and item 3 cover the Owner payout. O4 needs "exactly the excess". O0 doesn't silence a new O1 reason.
- **Wrong invoice:** A2 needs the same invoice. A3 handles `ON ANOTHER INVOICE`, and A9 → T2.5 D5 refuses PAID or CANCELLED invoices and amounts over the balance.
- **Rollback row L1801:** correct for A2 as it stands. After RB1, it still applies unchanged to rent-only A2 rows.

## Resolution of the T3/T4 re-check

**Applied to `DROPLET-RUNBOOK.md` T3 and T4.** I checked the code at `352e869` (`C:\dev\sukaan-wt\tier2`, read-only) and the RC5 message at `TIER-2-deltas.md`, "RC5: unrecorded approvals alarm, overpayment message (brief 6)". No code changed.

| Finding | Status | What changed |
|---|---|---|
| RB1 | **FIXED** | `approved-check.js`: the `twice` projection adds `allocatedDeposit`, `allocatedWater`, `allocatedElectricity` and `allocatedWaste`. These are the exact `FinancialPayment` names in `schema.prisma`, and `chargesToPaymentFields` (`charges.ts`) writes all four on every new payment. A new `rentOnly(p)` needs each one `=== 0`, so a missing or null split goes to A6. Routing: if the amount or invoice differs, `A6 (send me this row: amount or invoice differ)`. Otherwise, if the payment isn't rent only, `A6 (send me this row: not rent only)`. Otherwise `A2`. T4.4's lead line lists the three endings. A2 now says "**rent only**" and names the four parts. A6 adds "or the manual payment covered a deposit or a utility, or its split isn't stored", and says that on a mixed invoice the choice of which payment to cancel is made in daylight. |
| RB2 | **FIXED** | `overpay-check.js`: `oth` holds the other live payments on `t.invoiceId` since `t.createdAt`, excluding the system payment. "Live" means `isDeleted ≠ true` and `cancelledAt` null. It is guarded by `p && t.invoiceId`. A new line prints them (`other payments on this invoice since the request (live ones): …`), and `bad` adds "other payments on the invoice since the request: the excess may be a second record", which routes to O1. O1's bracket explanation now says the excess may be the same money recorded by hand, and that a genuine second payment or a "Cancel & try again" double charge also lands in O1. The T3.3 sample block shows the new line. |
| RN3 (message) | **FIXED** | T3's "Why this exists" quotes the shared opening and both endings: before RC5, "Refund the excess to the tenant or settle it."; from RC5, "Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1." It says not to read "hold it as credit" as an in-system action. The regex is tightened to `/recorded with the excess (\d+(?:\.\d+)?) on rent\./`, the sentence both versions share. The sample output shows the RC5 text, with a note under it giving the old ending. |
| RN1 | **FIXED** | The stray empty header before "The rows are in the order…" in T3.4 is deleted. |
| RN2 | **FIXED** | The inner `**` around "after T4.3 and any A2 cancel" is dropped, so the paragraph is one bold span. |

**Expected lines:** `overpay-check.js` **39** (was 36), `approved-check.js` **59** (was 56). Both were confirmed by running the two save blocks in a scratch `HOME`; the saved files are byte-identical to the heredoc text.

**Checks (node v22.13.0):**
- `node --check` passes on both scripts.
- The read-only scan (insert, update, delete, aggregate, `$out`, `$merge`, `runCommand`, `findOneAnd*`, drop, bulkWrite) finds nothing. No credential values: the only setting still read is `merchantUid`.
- `bash -n` passes on all 8 T3/T4 bash blocks.
- **Routing test on in-memory JS objects** (a fake `db` with `find`, `findOne`, `countDocuments`, `sort`, `toArray` and `$ne`, `$gte`, `$regex`, `$not`, `$or`; no database, no `mongosh` library): **17/17 pass.**
  - T3: the old and the new message both read excess `100.00` and route to T3.4. An unreadable message goes to O1. A hand-recorded cash payment on the invoice after the request goes to O1 with the new reason. A cancelled payment, a payment from before the request, and a payment on another invoice are not counted. A `WAAFI-REFUSED` twin gives O1 with both reasons.
  - T4: rent-only → A2. A deposit, water, electricity or waste part → A6 not rent only. A null or missing split → A6 not rent only. A different amount or invoice → A6 amount or invoice differ. A cancelled system twin is not listed.
  - The same harness on the pre-fix scripts fails the RB1 and RB2 cases, so the tests catch the blockers.

**Incident (mine).** While extracting the bash blocks for `bash -n`, I ran the T4.3 `mongosh` block once by mistake, in a scratch `HOME`. It still held the `<<APP HOST from 3.4>>` placeholders and failed at URL parsing (`TypeError: Invalid URL`) before any connection. No password was entered and no server was reached. Its error output is in the scratch directory only. After that I ran only the two save blocks. This is the second time this has happened here (see the 02:19 resolution), so from now on, extracting blocks for `bash -n` should never execute them, only parse them.

**Open:** T3/T4 haven't been re-reviewed after these fixes. N1 and N2 stay AT-RELEASE until the ledger confirms RB1 and RB2.

## Final ledger check of T3/T4 (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't write T3, T4 or the fixes. I read T3 (L2001–2156) and T4 (L2160–2319) as they stand. I checked them against `352e869` (`C:\dev\sukaan-wt\tier2`):
- `prisma/schema.prisma` (`FinancialPayment`, `Invoice`)
- `src/services/financial/charges.ts` and `payment-allocation.service.ts`
- `waafi-invoice-payment.service.ts` (`recordOverpayment`, finalize at `:969–994`, initiate at `:1223–1225`)
- `src/services/books/rent-postings.service.ts` (`recordPaymentInBooks`, `cancelPaymentInBooks`)

I read the RC5 message in `git show 603dded`. **Nothing from the runbook was executed.** The only command I ran on its content was `node --check` on the two scripts, after extracting them with `sed` into the scratchpad. I ran no `mongosh`, no bash block and no script.

### Verdict: **NOT READY. RB1 and RB2 are RESOLVED, and the regex is correct for both message versions, but there is 1 NEW BLOCKER: FB1, in T4 A2, the mirror of RB1.**

N2 (T4) stays AT-RELEASE until FB1 is fixed. T3 (N1) has no open blocker of its own.

### RB1 and RB2

| Finding | Verdict | What I read |
|---|---|---|
| RB1 | **RESOLVED** for the direction it names | L2231: `rentOnly(p)` needs `allocatedDeposit`, `allocatedWater`, `allocatedElectricity` and `allocatedWaste` each `=== 0`. These are the only non-rent charge types (`CHARGE_TYPES`, `charges.ts:13–18`), and the schema has no other `allocated*` field, so the check is complete. A null or missing split fails `=== 0` and goes to A6. L2233 projects all four on the manual payment. L2241–2242 route in this order: amount or invoice differ → A6, then not rent only → A6, then A2. A2 says "**rent only**", and A6 names the mixed-invoice case. A deposit or utility part of a manual payment can no longer be cancelled out from under an all-rent system split. |
| RB2 | **RESOLVED** | L2057: `oth` is the live payments (`isDeleted ≠ true`, `cancelledAt` null) on `t.invoiceId` with `createdAt ≥ t.createdAt`. It excludes the system payment `p` and is guarded by `p && t.invoiceId`. L2064 adds its reason to `bad`, which routes to O1. O1's text explains it and says "Don't send T3.5". A duplicate recorded by hand, whatever its notes, now reaches O1 and not O2. That includes the A7 case. A hand record comes after the request (the tenant shows the SMS for that payment), so the `$gte t.createdAt` bound doesn't miss it. |

### The regex (check 3): correct for both versions

- **Before RC5** (`352e869`, `:126–127`): `… The payment was recorded with the excess ${excess.toFixed(2)} on rent. Refund the excess to the tenant or settle it.`
- **From RC5** (`603dded`): `… The payment was recorded with the excess ${excess.toFixed(2)} on rent. ` + `Settle the excess outside the system or hold it as credit; …`
- **The match.** L2047's `/recorded with the excess (\d+(?:\.\d+)?) on rent\./` matches the sentence both versions share, with the same case. The excess is always positive here, because the row is written only when `tx.amount > outstanding + 0.02`. `toFixed(2)` gives no sign, separator or exponent at any rent amount, so `m[1]` is the two-decimal excess in both versions.
- **If it doesn't match,** the block goes to O1 as `not found or unreadable`, which is the safe side.
- The T3.3 sample and the endings quoted at L2010–2011 match the code text word for word.

### NEW BLOCKER

**FB1 (A2 at L2304, `sp` at L2239, routing at L2241–2242). On a partly paid invoice with a utility line, A2 cancels a rent-only manual payment and keeps a system payment whose split moved Owner rent onto the utility.**

**How it happens.** A WaafiPay request can be for less than the balance (`:1224`, `Math.min(input.amount, invoice.balance)`). The default split is deposit → rent → utilities, and overflow goes to rent (`fillInOrder`, `charges.ts`). Take an invoice of rent 400 + water 50 with no deposit owing, and a WaafiPay payment of 300 that T2.6 records by hand:
- **The manual payment** is rent 300, so `rentOnly(p)` is true.
- **The system's late record** of the same 300 is split after the manual one (`resolveNewPaymentAllocation`, with the manual payment as prior). It takes rent 100, then water 50, then puts the overflow of 150 on rent. Its stored split is **rent 250 + water 50** (`chargesToPaymentFields`, `:1048`).
- **What A2 does.** The amount and invoice are the same and the manual payment is rent only, so the row says `NEXT: A2`. A2 cancels the manual payment. `cancelPaymentInBooks` reverses its rent of 300 (`reverseOwnerRentCollection`, `:347`). The system's split stays as stored, because `chargeSplitsForPayments` uses stored splits.

**The result.**
- The tenant paid 300 once, and the correct split is rent 300 (the manual payment's split). The books keep rent 250 + water 50.
- So 50 of the Owner's rent goes to the water collection instead of Owner Funds Payable, and the invoice shows water paid and rent owing. This is the reverse of RB1: Owner rent becomes utility money. It is permanent, and nothing reads it afterwards.
- T3 routes the referenceId to O1 when there is an alarm, but it never looks at the split.
- With rent 400 + water 200 and a payment of 300, the system's split is rent 100 + water 200. There is no overpayment, so there is no alarm at all.

**When.** Any partial WaafiPay payment that covers more than half the rent still owing on an invoice that also has a utility line. A deposit can't be involved, because a rent-only manual payment means no deposit was owing.

**Fix, in `approved-check.js` (the line count doesn't change).**
- At L2239, add `allocatedDeposit: 1, allocatedWater: 1, allocatedElectricity: 1, allocatedWaste: 1` to `sp`'s projection.
- At L2242, change `!rentOnly(p)` to `!rentOnly(p) || !rentOnly(sp)`.
- A2 is then offered only when both splits are rent only. Two rent-only splits of the same amount are identical, so cancelling either payment leaves the booking one payment would have made.

**Fix, in the runbook.**
- In A2, write "**both payments rent only** (neither put anything on a deposit, water, electricity or waste; the script checks this)".
- In A6, add "or the system's payment covered a utility".
- The T4.4 lead line and the `not rent only` ending stay as they are.

### Checked and found no new blocker

- **Double record.**
  - T4 A0, A1 and A4–A9 are unchanged. A9 waits 24 h for every status, and `done` catches any live `WAAFI-REFUSED` payment first.
  - In T3, `man` (cancelled payments included) and `oth` both route to O1. A2 runs before T3, and T3 still sees the cancelled manual twin.
- **Deposit or utility turned into Owner rent:** RB1 closes this on the manual payment's side. The reverse direction is FB1. No T3 row records, cancels or refunds anything.
- **Excess paid out twice:** O7 comes before O4, and T3.5 items 2 and 3 cover a payout to the Owner. Item 4 and O5 stop the excess being counted again on a later invoice.
- **Wrong invoice:** A2 needs the same invoice. A3 handles `ON ANOTHER INVOICE`. A9 → T2.5 D5 refuses PAID or CANCELLED invoices and amounts over the balance.
- **Scripts.**
  - Extracted with `sed`, `overpay-check.js` is **39** lines and `approved-check.js` is **59**, which match the `Expected:` lines. `node --check` (v22.13.0) passes on both.
  - A text scan finds no insert, update, delete, aggregate, `$out`, `$merge`, `runCommand`, `findOneAnd*`, drop or bulkWrite. The only hit is the field `updatedAt`.
  - The names match `352e869`.
  - There are no credential values, and `company_waafipay_settings` is projected to `merchantUid` only.

## Resolution of the final T3/T4 check (brief 6)

| Id | Resolution |
|---|---|
| FB1 | **FIXED** by the orchestrator, using the reviewer's fix:<br>• `sp`'s projection now includes the four `allocated*` fields.<br>• The A2 test is now `!rentOnly(p) \|\| !rentOnly(sp)`.<br>• The A2 text says "both payments rent only".<br>• The A6 text adds "or the system's payment covered a utility".<br>`approved-check.js` is still 59 lines and passes `node --check` (extracted, not executed). |

## FB1 confirmation (brief 6)

**Reviewer:** the ledger agent (money correctness). I didn't make the FB1 fix. I read `approved-check.js` (L2201–2259), T4.4 (L2296–2312) and the FB1 resolution above. I checked names against `352e869` (`C:\dev\sukaan-wt\tier2`, HEAD confirmed) in `prisma/schema.prisma` (`FinancialPayment`) and `src/services/financial/charges.ts` (`chargesToPaymentFields`), read only. **Nothing from the runbook was executed.** I ran no `mongosh`, no bash block and no script. The only command run on runbook content was `node --check` (v22.13.0), on a copy extracted with `awk` into the session scratchpad.

### Verdict: **READY for T3/T4. FB1 is RESOLVED. No new money blocker. 1 NIT, which doesn't block.**

| Check | Result | What I read |
|---|---|---|
| `sp` projects the split | **Yes** | L2239: `sp`'s projection holds `allocatedDeposit`, `allocatedWater`, `allocatedElectricity` and `allocatedWaste`, with `receiptNumber`, `amount` and `invoiceId`. Without them, `rentOnly(sp)` would always be false. |
| A2 needs both payments rent only | **Yes** | L2241–2242, in this order: amount or invoice differ → `A6 (… amount or invoice differ)`. Then `!rentOnly(p) \|\| !rentOnly(sp)` → `A6 (… not rent only)`. Otherwise `A2`. So A2 needs `rentOnly(p) && rentOnly(sp)`. `rentOnly` (L2231) needs each of the four fields `=== 0`, so a null or missing split goes to A6, which is the safe side. |
| Fields complete | **Yes** | Schema `FinancialPayment` has exactly five `allocated*` fields: `allocatedRent` plus the four checked. `chargesToPaymentFields` (`charges.ts:137–145`) writes all five on every system payment, so a rent-only system split stores real zeros and A2 can be reached. |
| FB1 case | **Now A6** | Rent 400 + water 50, paid 300. The manual split is rent 300 and the system split is rent 250 + water 50. `rentOnly(sp)` is false, so the row goes to A6 and nothing is cancelled. Rent 400 + water 200 (no alarm) goes the same way. |
| A2 is safe when it fires | **Yes** | Two payments of the same amount on the same invoice, both with zero deposit and zero utility, hold the same booking (rent = amount, overflow included). Cancelling the manual one leaves exactly what one payment would book. `twice`'s filter uses the same query as `sp`'s `findOne`, so `sp` exists. |
| A2 text | **Matches** | L2304: "**both payments rent only** (neither the manual payment nor the system's payment put anything on a deposit, water, electricity or waste; the script checks both)". It still says to cancel only the receipt before `\| system receipt`, never the system's, then re-run T4.3, then T3. |
| A6 text | **Matches** | L2308 adds "or the system's payment covered a utility (part of the rent would stay booked as water or power)". "Don't record or cancel anything" is unchanged. |
| Lead line | **Matches** | L2298 lists `A2`, `A6 (send me this row: amount or invoice differ)` and `A6 (send me this row: not rent only)`. These are the script's strings exactly. |
| Script | **OK** | It extracts to **59** lines, which matches `Expected: saved: 59 lines`. `node --check` passes. A text scan finds no insert, update, delete, aggregate, `$out`, `$merge`, `runCommand`, `findOneAnd*`, drop or bulkWrite. The only hit is the field `updatedAt`. The other names (`waafipay_transactions`, `company_waafipay_settings`, `Company`, `Invoice`, `FinancialPayment`, `PostingFailure`) match `352e869`. |

### No new money blocker

- **Only the A2 test and the `sp` projection changed in the script.** The `hits` block, `done`, `others`, `away`, the A0–A9 routing and the `twice` filter are as the final check read them.
- **The fix only narrows A2.** Every case that now leaves A2 goes to A6, and A6 records and cancels nothing. No path cancels the system's payment, records a payment, or moves deposit or utility money into Owner rent.
- **T3 is unaffected.** It still runs after T4.3 and any A2 cancel, and it still sees the cancelled manual twin (`man`, cancelled payments included), so it routes to O1.

### NIT

- **FN1 (A6 text, L2308).** The parenthetical names only "the system's payment covered a utility". The script also sends a system split with a deposit part to A6, for example after a manual payment with a custom allocation while a deposit was owing. The routing is correct and the A2 text already names deposits for both payments, so this is wording only. Optional: "covered a deposit or a utility".

## N3 applied (brief 6)

**Source:** `TIER-2-deltas.md`, "Ledger review: RC5 and RC6 (brief 6)", condition N3 (AT-RELEASE, runbook only). Names checked read-only against `C:\dev\sukaan-wt\tier2-rc5` at `eda7092`: operation `WAAFI_APPROVED_NOT_RECORDED` (`posting-failure.service.ts`), `errorName` `FINALIZE_FAILED` / `CANCEL_REFUSED` (`waafi-invoice-payment.service.ts:102-105`), `sourceType` `WAAFI_PAY_TRANSACTION`, `sourceId` = the referenceId; `PostingFailure` has no `@@map`, fields `companyId` (ObjectId), `operation`, `sourceId`, `errorName`, `createdAt`. **Nothing from the runbook was executed.** Only `node --check` on an extracted copy in the session scratchpad, and `bash -n` on the extracted T4.2 block.

| Where | Change |
|---|---|
| T4 "Why this exists" | States the old behaviour as "without RC5". New block "If RC5 ships (`41c904e`..`eda7092`; not on `352e869` alone)": cancel is refused and the transaction stays in flight; the time-out no longer ends it, because reconcile and poll record the stored approval first; each failure leaves a `WAAFI_APPROVED_NOT_RECORDED` row (`FINALIZE_FAILED` / `CANCEL_REFUSED`), listed by the script; its "record it by hand" text must never be followed while in flight (A6); transactions ended before RC5 may still have been ended the old way. On `352e869` alone the alarm list prints `none`. The overwrite blind-spot bullet adds that the alarm list still shows such a transaction if recording had failed first (`stored approval: none now (a later answer replaced it)`) |
| T4.2 `approved-check.js` | New section after the first list, before `RECORDED TWICE`: `PostingFailure` rows with operation `WAAFI_APPROVED_NOT_RECORDED`, grouped per Company and per referenceId, each joined to its transaction (by `referenceId` and `companyId`). Header `== APPROVED, NOT RECORDED alarms (…): N row(s) in M Company(ies)`, or `none`. Each block prints the same lines as the first list (so T2.4 can be filled from it), plus `alarm rows:` (each row's `errorName` and time). `NEXT:` order: transaction not found → A8; a system payment by reference → **A0**; PENDING/PROCESSING → **`A6 (send me this block; don't record by hand, the system retries)`**; otherwise the existing ladder A1, A3, A4, **A5 (24 h wait)**, A7, A8, then **A9**. Every line of the existing script is unchanged. Read-only (find / findOne / countDocuments only) |
| T4.2 Expected | `saved: 59 lines` → `saved: 93 lines` |
| T4.3 | The expected output names the alarm list and shows its `none` line; an example block for an in-flight alarm (A6); a referenceId in both lists is handled once, by the first list. "Nothing to do" now also needs the alarm list to say `none` |
| T4.4 | Lead line: alarm-list blocks are read the same way. A6 lists the new `NEXT:` string and says an in-flight alarm row is retried by reconcile and poll, whatever its text says. A8 also covers "transaction not found in that Company" |

**Deviation from N3's wording, for the ledger to confirm.** N3 says a row whose transaction ended with no stored approval goes to "send me this block". The brief for this change says an ended transaction with no payment takes the existing A9 path after the existing 24 h wait, and that is what the script does (subject to A1/A3/A4/A7/A8 first, as in the first list). If the ledger prefers N3's wording, the change is one string: replace the final `"A9: …"` in the alarm list's `NEXT:` with `"A8 (send me this block)"` (or a new label); the line count does not change.

**Checks:** extracted script **93** lines, `node --check` OK; `bash -n` OK on the T4.2 block; no credential values added. Not reviewed yet.

## Brief 9 A4 fixes

**Source:** `docs/briefs/b9/REVIEW-A4-runbook.md` (R-1 to R-15). Docs only. **Nothing from the runbook was executed.** The only checks run were `node --check` on extracted copies of `demo-off.js` (13 lines) and `scheduler-check.js` (102 lines), in the session scratchpad. Line numbers below are in `DROPLET-RUNBOOK.md` after the fixes, unless another file is named.

- **R-1:** every Bad line of N2.0.3 now ends with "do N2.0.4, then N2.1", retries included (L1300–1316). N2.0.4 applies "on every path" and clears the password variable too (L1318).
- **R-2:** N2.0.1 item 4 is now role `readWrite`, database `<<APP DB from 3.4>>`, collection `User`, and nothing else (L1261). The `not authorized` fix and the rollback restate the same values.
- **R-3:** new P3 is a read-only GitHub check of `aksitsinc/server-skyproperty`: GitHub Apps, Deployments and Environments (L37–44). If Vercel appears there with no matching project of his, the answer is "don't know" (P4, L51). It runs even with no Vercel account. The Record line carries the three answers (L56), and 6.1 now reads P4.
- **R-4:** P4 counts as "matching" only projects connected to `server-skyproperty` or `sukaan-api`, or with a domain ending `skynova.dev` or `elitews.so` (L46). A DB-like variable or an API-like repository name on any other project gives "don't know (other project ____)" (L52). P2 now also reads Settings → Domains (L34).
- **R-5:** the no-prompt fallback is written out in full as two blocks, `read -rs DEMO_OFF_PW` and then mongosh with `--password`, saved to `n2-0-demo-off.txt` (L1308–1314). N2.0.1 is written out in full too, instead of "7.1 with these differences".
- **R-6:** item 6 now says night 2 begins at N2.0, not at the resume heading (L18).
- **R-7:** ADR-019:24 and ADR-041:30 now read "6 code crossings (4 reads, 2 Document writes, at `36ed122`: `CompanyProfileController.ts:256` `prisma.document.create` and `CompanyController.ts:244` `tx.document.create`)".
- **R-8:** "with N2.0, start by 21:40" was added to L18, with a pre-made clock rule in N2.0 (L1253): N2.0 is done even when late, and N2.1's 22:00 check then decides Part C. Night 2 reads "2 h 45 min, 3 h 05 min with N2.0". The totals are unchanged, because N2.0 stays outside them.
- **R-9:** the rollback row now points to a new section, "The N2.0 rollback" (L1932). It has fenced blocks: user, `read -rs`, mongosh `--eval … | tee`, delete and `unset`, each with Expected and Bad. No `\|` is left in the file.
- **R-10, option taken: the guard, not "accept the abort".** `demo-off.js` refuses unless `db.getName()` equals the filled-in `APP_DB` (exit 4). It proceeds when 0 < found ≤ EXPECTED + 2, and prints the found count and the accepted range. Found 0 is "NOTHING TO DO". Found above EXPECTED + 2 aborts with nothing changed (L1272–1278). The expected output and Record line now use found F (L1298, L1326). Expected `saved: 13 lines`.
- **R-11:** "Why it is safe" now says API calls on old tokens are refused (`auth.ts:117`). It names the exception: until step 14 ships S4, `/auth/check` (`optionalAuth`) still answers "logged-in" (L1255).
- **R-12:** `BASELINE-CUTOVER-plan.md:180` is now `export UNIQUENESS_CUTOFF="$RELEASE_WINDOW_START"`, and the lead-in at L177 was reworded to match.
- **R-13:** (a) `BASELINE-CUTOVER-plan.md:175` now says "would have exited 1: node's `Cannot find module`". (b) is flagged as open beside the undecided `DATABASE_URL` question (L175): how the re-enabled Actions workflow supplies `DATABASE_URL` and the two cutoff values. L183 points back to it.
- **R-14:** P1 now says: if a page offers to create an account or to authorise Vercel on GitHub, stop on that login, because it has no account (L28).
- **R-15:**
  - The send list has a new item 0 at the top: step 7's two login lines, `n2-0-demo-off.txt` and `n2-0-rollback.txt` (L1897).
  - Item 10's Vercel question points to the pre-flight Record line (L1907).
  - N2.0 ends with "If tonight ends after N2.0, run block 17.2 only and send" (L1328). N2.1's clock check and its 1.3 date check both repeat this (L1334).
- **Not from R-n (the review's "not counted" note): the seed's global admin login.**
  - Step 7's script has a new read-only count, worded like the demo-login line: "global admin login from the seed in production (global@gmail.com): N, of which active: M" (L925). It is named by email only, and the password is not repeated.
  - Expected becomes `saved: 102 lines` (L956), and the example output has the line.
  - 7.5 has a "Global admin login line" paragraph (L1054): same-day if found active, as R5-D-5. It adds no deactivation step, on purpose, because it may be the owner's own login.
  - The step 7 Record line (L1056), send-list item 0 and "Waiting on you" (L2546) carry it.
  - The pre-flight is now 10 min (P1–P4). It is outside the night totals, so 6 h 40 min, 3 h 45 min and 2 h 45 min are unchanged.

### Brief 9 A4 re-check follow-ups (orchestrator, 2026-11-07)
- **R-4 (PARTLY on re-check):** the "other project" row now has the operator decide in daylight, before night 1, by opening the project. Yes if it points at this platform's database or domains, no if it is plainly another business. "Don't know" survives only if he still can't tell, so 10S.4 isn't skipped on an unrelated match.
- **N-1 (new, Low):** step 7's print and its expected output no longer name the email address, so the header's promise ("never names, emails or amounts") holds. The query still matches the address.
- **For the owner, from the re-check:** `global@gmail.com` is an ordinary Gmail address a stranger may own. If the app has an email password reset, whoever holds that mailbox could take over a GLOBAL_ADMIN login. Not verified whether a reset path exists.
