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
