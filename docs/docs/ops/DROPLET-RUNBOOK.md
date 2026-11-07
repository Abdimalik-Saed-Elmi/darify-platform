> **Superseded 2026-11-07 (ADR-049):** this runbook's SERVER sections (the pre-flight Vercel check; steps 1–4, 7 and 12–17; the rollback section; `server-skyproperty`, `188.166.79.112`, `property.skynova.dev`, `property.elitews.so`, pm2, the droplet checkouts) describe the **predecessor system's production server**. The current system has no production, no deploy and no server. **Still live:** steps 5, 6, 10 and 11 (the leaked credentials: four `user:password@cluster` strings in the predecessor repository's history; rotate them, read the access logs, tell the owner of the fourth cluster) and step 9 (disable the deploy workflows). Execute nothing else from this document.

# Droplet runbook: everything waiting on you, as one session of copy-paste

**Date:** 2026-11-06. **Written for:** the owner, alone, at a terminal, late at night.
**Sources:** `BRIEF-6.md` §D; `PHASE-0-answers-round-4.md` ("Still waiting on the human"); round 2 Q1, Q4, Q12 and their answers; R3-4; R5-3; ADR-036; ADR-047; `DEPLOY-PATH.md`; `WEB-APP-HOSTING.md`; `SCHEDULER-in-production.md`; `TIER-1-fixes.md`; `S6-cancelled-membership.md`; `TIER-1-bake-log.md`; `BASELINE-CUTOVER-plan.md`.
**Nobody but you runs any of this.** No agent has touched the droplet, a database or a bucket to write it.

---

## How to use this document (read once, 2 minutes)

1. **Run the steps in order.** Early steps only read. Their output fills the `<<PLACEHOLDERS>>` in later steps.
2. **Copy each grey block whole, paste it, press Enter.** Don't edit a block except to replace a `<<PLACEHOLDER>>`. A placeholder always says which earlier output fills it. If the prompt changes to `>` and waits, a placeholder is still unfilled: press **Ctrl+C**, fill it, paste again.
3. **After every block, compare what you see with "Expected".** If it matches, write the "Record" line and go on. If it matches "Bad" or an **ABORT** line, do exactly what the abort says: usually stop that step, skip the steps that depend on it, and send me the saved output. Never improvise a fix.
4. **Everything is saved.** Laptop blocks write into `~/runbook/` on your laptop. Droplet blocks write into `/root/runbook/` on the droplet. At the end (step 17) you send me both folders. **No block saves a password in any form this runbook knows; crontab lines, process lines and shell-history lines are saved without their arguments** (schedules and command names only), because a password typed as an argument (`-p xyz`, `--password xyz`, `curl -u user:xyz`) has no shape a filter can recognise. **Every droplet output that gets saved also passes through one filter, `redact`** (defined once, in block 1.2, and copied to the droplet at the start of step 2). It masks tokens and passwords inside URLs (`https://<token>@…`, `user:pass@…`, `x-access-token:…`), GitHub tokens (`ghp_…`, `gho_…`, `github_pat_…`), `Bearer`/`Basic`/`token` headers, `PASSWORD=`/`TOKEN=`/`SECRET=`/`KEY=`/`DATABASE_URL=`/`…_URI=` values, JSON `"password":"…"`/`"token":"…"` values and JWTs (`eyJ…`). The commands themselves are unchanged; only what is saved is narrowed or masked. Step 17 checks the final tarball for any `user:password@` string before you send it.
5. **Two terminals:** "LAPTOP" means Git Bash on your Windows laptop (the machine that has `C:\dev\sukaan property`). "DROPLET" means an ssh session on `188.166.79.112` as root (or as your user followed by `sudo -i`, see 1.4). Keep the same Git Bash window open all night. If you close it, re-run block 1.2 before carrying on.
6. **Two nights, always (pre-decided, so you don't have to judge your tiredness or the clock).** Parts A and B take 3 h 40 min (4 h 10 min on the SHARED path), because step 11 must wait 30 minutes after step 10. Part C takes 2 h 15 min more. Both together don't fit in one evening, so:
   - **Night 1: Part A, the GATE, Part B (steps 1–11), then step 17** (send what you have). Stop there. Parts A and B are complete on their own.
   - **Night 2: N2.0 "Demo logins off" first (only if step 7 showed active demo logins above 0), then "Night 2: resume here" (just before step 12), then Part C (steps 12–17).** Night 2 begins at **N2.0**, at the top of Part C, not at the resume heading. Night 2 must not be the 1st, 2nd or 3rd of a month (block 1.3 checks it). **Start night 2 no later than 22:00 (Mogadishu); with N2.0, start by 21:40; later → another night for Part C** (it takes 2 h 45 min, 3 h 05 min with N2.0, and steps 14–16 must not be done half-asleep). N2.0 itself is done even when it is later than that. The resume section is pre-filled: it re-runs every block the GATE needs and keeps night 1's outputs.

**Labels.** **READ-ONLY** steps change nothing anywhere. **CHANGES SOMETHING** steps change exactly what they say, and each has a rollback in "If something goes wrong" at the end.

---

## Pre-flight: before night 1, in daylight (the Vercel check)

**READ-ONLY · 10 min · browser · do it on the day of night 1, before step 1** (round 5 R5-D-7, brief 8 A). It is here so that step 6.1 has a real answer instead of "don't know", and step 10S.4 then either runs on night 1 or is knowingly skipped. It needs no terminal and no output folder.

**P1. Log in to Vercel.** Open `https://vercel.com/login`. Try **Continue with GitHub** first, then every email address you have ever used for a developer account. **If a page offers to create an account, or asks you to authorise Vercel on GitHub, stop on that login: don't click it. That login has no Vercel account.** Then go to P2.
- If no login works and you never made a Vercel account → skip P2. Go to P3 (the GitHub check still runs).
- If an account exists that you cannot get into (lost password, or someone else's) → **answer: don't know**. Write why. Skip P2, P3 and P4.

**P2. Look at every project, in every team.** Click the team name at the top left to see the list of teams, and open each one in turn. In each team, open each project on the dashboard and read three things. **Change nothing, and never click "reveal" on a value.**
- **Settings → Git:** the connected repository's name.
- **Settings → Domains:** the domain names.
- **Settings → Environment Variables:** the **names** only.

**P3. Look for Vercel on the API's GitHub repository (read-only, even if you have no Vercel account).** Someone else (a former developer, for example) may own a Vercel project built from the API: `vercel.json` and `"vercel-build"` were committed by somebody. Open these three pages and read them; **change nothing, and click no "Configure", "Install" or "Delete"**:
- `https://github.com/aksitsinc/server-skyproperty/settings/installations` (Settings → GitHub Apps): is an app named **Vercel** listed?
- `https://github.com/aksitsinc/server-skyproperty/deployments` (the Deployments list): is any deployment made by `vercel[bot]`, or does any link go to a `*.vercel.app` address?
- `https://github.com/aksitsinc/server-skyproperty/settings/environments` (the Environments list): does any environment's name contain "vercel" (any capitals)?

If a Settings page says you don't have access, or shows 404, record "settings not visible" for it and read the others. If you can't open the repository at all → **answer: don't know (no access to server-skyproperty on GitHub)**, and skip P4.

**"Vercel appears on GitHub"** means yes to any of the three questions.

**P4. The answer (first matching row wins).** "Matching project" means a project from P2 whose **Settings → Git** repository is `server-skyproperty` or `sukaan-api`, **or** whose **Settings → Domains** include a name ending `skynova.dev` or `elitews.so`. Projects for anything else you run don't count as matching.

| You saw | Answer |
|---|---|
| A matching project (any environment variables) | **yes** |
| Vercel appears on GitHub (P3), and no matching project of yours in P2 | **don't know (Vercel on server-skyproperty's GitHub, no project of mine)** |
| A project that is **not** matching, but whose environment variable names include `DATABASE_URL` or any name containing `MONGO`, or whose repository is named like an API (`*server*`, `*api*`, `*backend*`) | **Decide it now, in daylight, before night 1:** open that project. If its database variables or its domains point at this platform (`skynova.dev`, `elitews.so`, `server-skyproperty`, `sukaan-api`), the answer is **yes (project ____)**. If it is plainly another business of yours (another repository, another domain), the answer is **no**. Only if you open it and still cannot tell: **don't know (other project ____)**, and say what it is in step 17's item 10 |
| Projects exist, but none matches the rows above, and Vercel doesn't appear on GitHub | **no** |
| No projects in any team (or no Vercel account), and Vercel doesn't appear on GitHub | **no** |

**Record (pre-flight):** Vercel uses the production database: no / yes (project ____, team ____, last deployment date from its Deployments tab ____) / don't know (why ____) · Vercel on server-skyproperty's GitHub (P3): GitHub Apps yes / no / settings not visible · Deployments yes / no · Environments yes / no / settings not visible. **You copy this answer into step 6.1.** If you didn't do the pre-flight, the 6.1 answer is "don't know".

---

## The checklist (one screen)

| ☐ | Step | Brief item | Label | Where | Time |
|---|---|---|---|---|---|
| **Pre-flight (daylight, on the day of night 1, before step 1)** | | | | | |
| ☐ | Pre-flight: the Vercel check (P1–P4) | R5-D-7 | READ-ONLY | browser | 10 min (not in the night totals) |
| **Part A: find out (read-only, plus one temporary user)** | | | | | |
| ☐ | 1. Prepare, and the date check | — | READ-ONLY | laptop | 10 min |
| ☐ | 2. The S1–S7 server probes (outputs redacted) | 2 | READ-ONLY | droplet | 20 min |
| ☐ | 3. The three undetermined facts, which database is production, untracked-secret sweep | 7 (+R3-4, 1) | READ-ONLY | droplet | 20 min |
| ☐ | 4. Bucket anonymous listing | 3 | READ-ONLY (one pre-decided change only if a bucket is open) | laptop (+ DO panel) | 10 min |
| ☐ | 5. Leak exposure: visibility and its history, who had access, who left, secret sweep | 1 | READ-ONLY | laptop + GitHub web | 35 min |
| ☐ | 6. Atlas: the leaked users, your known-IP list, access logs **before** | 1 | READ-ONLY | Atlas web | 20 min |
| ☐ | 7. The scheduler question (one mongosh script) | 4 | CHANGES SOMETHING (a temporary read-only user and IP entry, both self-deleting; the query only reads) | Atlas web + laptop | 30 min |
| ☐ | **GATE** — decides which of Part B and C you may do | — | READ-ONLY | your notes | 5 min |
| **Part B: close the leak and tidy up** | | | | | |
| ☐ | 8. Delete the two obsolete branches | 0 | CHANGES SOMETHING | laptop | 5 min |
| ☐ | 9. Disable the four deploy workflows | (ADR-036, cutover 1.5) | CHANGES SOMETHING | laptop | 5 min |
| ☐ | 10. Rotate the leaked MongoDB credential(s) | 1 | CHANGES SOMETHING | Atlas web (+ droplet on one path) | 20 min (+30 on the SHARED path) |
| ☐ | 11. Access logs **after** the rotation | 1 | READ-ONLY | Atlas web | 10 min + a 30 min wait after step 10 + 10 min tomorrow |
| ☐ | 17. Send me the outputs (end of night 1) | — | READ-ONLY | laptop | 5 min |
| **Part C: ship Tier 1 and S2 (night 2; not on the 1st–3rd)** | | | | | |
| ☐ | N2.0 Demo logins off (**only if** step 7 showed active demo logins above 0; first thing on night 2, and on the next evening at the latest) | R5-D-5 | CHANGES SOMETHING (sets `isActive` false on those logins only) | Atlas web + laptop | 20 min (not in the night totals) |
| ☐ | Night 2: resume here (re-run the GATE's inputs) | — | READ-ONLY | laptop + droplet | 30 min |
| ☐ | 12. Two test Companies and your token | 6 | CHANGES SOMETHING (two new test Companies) | browser | 20 min |
| ☐ | 13. Before-probes (prove the holes are open) | 5, 6 | CHANGES SOMETHING (test Companies A/B only: a job run and one logged-out token; no client data) | laptop + browser | 15 min |
| ☐ | 14. Tier 1 API hot-fix, restart by pm2 id | 6 | CHANGES SOMETHING | laptop + droplet | 30 min |
| ☐ | 15. S2 manual ship, both frontend checkouts | 5 | CHANGES SOMETHING | laptop + droplet | 50 min |
| ☐ | 16. After-probes; the bake clock starts | 5, 6 | CHANGES SOMETHING (test Companies A/B only: a job run and one logged-out token; no client data) | laptop + browser | 15 min |
| ☐ | 17. Send me the outputs | — | READ-ONLY | laptop | 5 min |
| | **Total** | | | | **6 h 40 min over two nights and one daytime look** (7 h 10 min on the SHARED path of step 10). **Night 1:** Part A 2 h 30 min with the GATE + Part B 1 h 10 min (+30), including step 11's 30 min wait + step 17 5 min = **3 h 45 min** (4 h 15 min SHARED). **Night 2:** resume 30 min + Part C 2 h 15 min = **2 h 45 min**. **The next day:** step 11's second look, 10 min |

**What does not depend on what:**
- Step 4 needs step 2 (S7). Step 7 needs steps 2 (S2) and 3 (the API's pm2 id, the database host and name). Step 10 needs steps 3, 5.3 and 6. Steps 12–16 need the GATE.
- Step 8 and step 9 depend on nothing and may be done first if you prefer.

---

# Part A — find out (read-only, plus one temporary user)

## Step 1. Prepare, and the date check

**READ-ONLY · 10 min · LAPTOP (Git Bash)**

### 1.1 Make the output folder and check your tools

```bash
mkdir -p ~/runbook && cd ~/runbook && {
  echo "== started $(date -u +%FT%TZ) (UTC) / $(date -u -d '+3 hours' '+%F %H:%M') (Mogadishu, UTC+3)"
  echo "== tools"; git --version; gh --version | head -1; curl --version | head -1; ssh -V 2>&1
  mongosh --version 2>/dev/null || echo "mongosh: NOT INSTALLED"
  echo "== gh login"; gh auth status 2>&1 | grep -E "Logged in|account|scopes" | head -3
  echo "== my public IP"; curl -s https://api.ipify.org; echo
} 2>&1 | tee ~/runbook/01-prepare.txt
```

**Expected:** a version line each for git, gh, curl, ssh; `mongosh` either a version like `2.3.1` or `mongosh: NOT INSTALLED`; `Logged in to github.com account <you>`; one IPv4 address.

**If mongosh is NOT INSTALLED,** run this once, then close and reopen Git Bash, then run block 1.2:

```bash
winget install --id MongoDB.Shell -e --accept-source-agreements --accept-package-agreements
```

**Bad / ABORT:**
- `gh` says not logged in → run `gh auth login`, choose GitHub.com, HTTPS, browser. Then re-run 1.1.
- No IP printed → your internet is down. Stop.

**Record:** My laptop public IP: `______________` (this goes on the known-IP list in step 6).

### 1.2 Session helpers (re-run this if you ever open a new Git Bash window)

```bash
cd ~/runbook
API=https://propertyapi.skynova.dev
DROPLET=188.166.79.112
probe() { local name="$1"; shift; echo "### $name  $(date -u +%FT%TZ)"; curl -s -w '\nHTTP %{http_code}\n' "$@"; echo; }
bucketcheck() { echo "### $1  $(date -u +%FT%TZ)"; curl -s -m 20 -o ~/runbook/b.xml -w 'HTTP %{http_code}\n' "$1"
  grep -oE '<Code>[^<]*|<ListBucketResult' ~/runbook/b.xml | head -2; echo "keys listed: $(grep -o '<Key>' ~/runbook/b.xml | wc -l)"; rm -f ~/runbook/b.xml; }
cat > ~/runbook/redact.sh <<'EOF'
# The runbook's one redact filter. It is defined here and nowhere else; step 2.1 copies this file to the droplet.
redact() {
  sed -E \
    -e 's#://[^[:space:]]*@#://***@#g' \
    -e 's#(x-access-token[:=])[^@[:space:]]+#\1***#Ig' \
    -e 's#(gh[pousr]_|github_pat_)[A-Za-z0-9_]+#\1***#g' \
    -e 's#((Authorization|Bearer|Basic|token)[:=]?[[:space:]]+)[A-Za-z0-9._~+/=-]{8,}#\1***#Ig' \
    -e 's#("(password|passwd|token|secret|apiKey|api_key)"[[:space:]]*:[[:space:]]*")[^"]*#\1***#Ig' \
    -e "s#('(password|passwd|token|secret|apiKey|api_key)'[[:space:]]*:[[:space:]]*')[^']*#\1***#Ig" \
    -e 's#(hooks\.slack\.com/services/)[^[:space:]"]+#\1***#g' \
    -e 's#eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+#eyJ***#g' \
    -e 's#((PASSWORD|PASSWD|SECRET|TOKEN|KEY|DATABASE_URL|_URI)[A-Za-z_]*[[:space:]]*[=:][[:space:]]*)[^[:space:]]+#\1***#Ig'
}
redact_selftest() {
  local leaks
  leaks=$(printf '%s\n' 'origin https://ghp_AAAAbbbbCCCCdddd1111@github.com/aksitsinc/x.git (fetch)' \
    'git clone https://someone:Pw4ssWord@github.com/a/b' 'https://x-access-token:XAT1234567@github.com/a/b' \
    'x-access-token=XAT7654321' 'DB_PASSWORD=Hunter2222' 'curl -H "Authorization: Bearer BEARER123456789"' \
    'github_pat_PAT_ABCDEFG123456' 'gho_GHOabcdef123456' \
    '{"user":"a","password":"JsonPw3333","token": "JsonTok4444"}' \
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.JWTSIG5555abc' \
    'mongodb://u:pa@ssAtTail6666@h/db' "{'password': 'SqPw7777'}" 'https://hooks.slack.com/services/T000/B000/SLACK8888' \
    | redact | grep -cE 'AAAAbbbb|Pw4ssWord|XAT1234567|XAT7654321|Hunter2222|BEARER123456789|PAT_ABCDEFG|GHOabcdef|JsonPw3333|JsonTok4444|JWTSIG5555|ssAtTail6666|SqPw7777|SLACK8888')
  [ "$leaks" = "0" ] && echo "REDACT-OK" || echo "REDACT-BROKEN ($leaks lines leaked)"
}
EOF
. ~/runbook/redact.sh && redact_selftest
echo "helpers ready: API=$API DROPLET=$DROPLET"
```

**Expected:** `REDACT-OK`, then `helpers ready: API=https://propertyapi.skynova.dev DROPLET=188.166.79.112`.
**ABORT everything if it prints `REDACT-BROKEN`:** stop the night and send me only that line. (Nothing has been saved yet, so nothing has leaked.)

### 1.3 The date check (the "not between the 1st and 3rd" rule)

```bash
{ d=$(date -u -d '+3 hours' +%d); t=$(date -u -d '+27 hours' +%d)
  case "$d" in 01|02|03) echo "NO-GO for Part C: today is day $d of the month";;
    *) if [ "$t" = "01" ]; then echo "NO-GO for Part C: tonight runs into the 1st";
       else echo "GO for Part C: today is day $d, tomorrow is day $t"; fi;; esac; } | tee ~/runbook/01-date.txt
```

**Expected:** `GO for Part C: today is day 06, tomorrow is day 07`.
**If NO-GO:** do Parts A and B tonight. Do not do steps 12–16 tonight.
**Record:** Date check: GO / NO-GO.

### 1.4 Can you reach the droplet as root?

```bash
ssh -o ConnectTimeout=15 root@$DROPLET 'echo "connected as $(whoami) on $(hostname), $(date -u +%FT%TZ)"' 2>&1 | tee ~/runbook/01-ssh.txt
```

**Expected:** `connected as root on <hostname>, 2026-11-...`.
**Bad:** `Permission denied`, `Connection timed out`, or a non-root user.
- **If you can log in only as another user that has sudo:** do Parts A and B. In every droplet step, log in with `ssh <user>@188.166.79.112` and type `sudo -i` as the first command of the session. **Skip Part C (steps 12–16)**: its copy commands need root ssh. Step 17 has a line for this case. Record "sudo user: ______".
- **ABORT if you cannot get a root shell at all (not even with `sudo -i`):** skip steps 2, 3, 7, 10 and 11, and all of Part C (12–16). Steps 4 (the four known buckets in 4.2 only), 5, 6, 8 and 9 still work. Send me `01-ssh.txt`. Rotation (10) and its after-check (11) wait, because only step 3.4 can tell whether a leaked user is the live app's user, and rotating the app's user locks production out of its database. Step 7 waits because it needs 3.4's database host.

**Record:** How I log in to the droplet: `ssh ______@188.166.79.112` · method: password / key (tick one; **never write the password here**) · Who else holds root: ______.

---

## Step 2. The S1–S7 server probes (round 2 Q1, verbatim)

**READ-ONLY · 20 min · DROPLET**

These are `DEPLOY-PATH.md` "Commands to run on the droplet", wrapped so the output is saved. Nothing here restarts, edits or writes anything except the output file. **Only their saved output is narrowed or redacted** (S1's remote URL, and later 3.2's reflog, can hold a GitHub token; S5's crontab can hold a password as a plain argument, so it is saved as schedules and command names only, with the number of hidden arguments).

### 2.1 Copy the redact filter to the droplet, and log in (LAPTOP)

`<<LOGIN>>` is `root`, unless step 1.4 recorded a sudo user; then it is that user.

```bash
scp ~/runbook/redact.sh <<LOGIN>>@$DROPLET:/tmp/runbook-redact.sh && echo "redact copied"
```
**Expected:** `redact copied`. **Bad:** anything else → run it once more. Same again → do the "cannot get a root shell" line of 1.4.

```bash
ssh <<LOGIN>>@188.166.79.112
```
If `<<LOGIN>>` isn't `root`, type `sudo -i` now.

### 2.2 Install the filter on the droplet (DROPLET)

```bash
mkdir -p /root/runbook && cp /tmp/runbook-redact.sh /root/runbook/redact.sh && . /root/runbook/redact.sh && redact_selftest
```
**Expected:** `REDACT-OK`.
**ABORT all droplet work tonight** if it prints `REDACT-BROKEN`, `No such file` or `command not found`: type `exit`, and from here on follow the "cannot get a root shell" line of step 1.4 (skip 2, 3, 7, 10, 11 and Part C). Record "redact failed on droplet".

**Every later droplet block starts with `. /root/runbook/redact.sh &&`.** That reloads the filter in a new session; if the file is missing, the block does nothing at all.

### 2.3 S1–S7 (DROPLET)

Paste this whole block:

```bash
. /root/runbook/redact.sh && mkdir -p /root/runbook && cd /root && {
echo "== S1  Which code is checked out, and from where"
git -C /root/server-skyproperty remote -v
git -C /root/server-skyproperty log -1 --format='%H %ad %s'
git -C /root/server-skyproperty status --short | head -20
echo "== S2  Is the scheduler call live in the checkout that is built?"
grep -n "startAutomationScheduler" /root/server-skyproperty/src/index.ts
grep -n "startAutomationScheduler" /root/server-skyproperty/dist/index.js
echo "== S3  Which pm2 process is the API, and what does it run?"
pm2 jlist | python3 -c 'import json,sys;[print(p["pm_id"],p["name"],p["pm2_env"]["status"],p["pm2_env"].get("pm_cwd"),p["pm2_env"].get("pm_exec_path"),p["pm2_env"].get("pm_uptime"),"watch",p["pm2_env"].get("watch")) for p in json.load(sys.stdin)]'
echo "== S4  Which process owns the API port that nginx/Caddy proxies to?"
grep -rhoE "proxy_pass[^;]+" /etc/nginx/sites-enabled/ 2>/dev/null | sort -u
ss -ltnp | grep -E "node|PM2"
echo "== S5  Is the scheduler running? (run always here; DEPLOY-PATH ran it only if S2 was live. pm2 id 14 first; step 3.2 repeats it on the real API id)"
pm2 logs 14 --lines 3000 --nostream | grep -iE "automation (scheduler|cron)" | tail -5
crontab -l 2>/dev/null | awk '/^[ \t]*(#|$)/{next} $1 ~ /^@/{n=1} $1 ~ /^[0-9*]/{n=5} $1 !~ /^(@|[0-9*])/{v=$1; sub(/=.*/,"",v); print "crontab non-schedule line, first word " v " (rest hidden)"; next} {c=$(n+1); sub(/=.*/,"=(value hidden)",c); s=$1; for(i=2;i<=n;i++) s=s" "$i; print "crontab: " s, c, "(+" (NF>n+1?NF-n-1:0) " args hidden)"}'
echo "crontab lines: $(crontab -l 2>/dev/null | grep -cvE '^[[:space:]]*(#|$)') · with curl or wget: $(crontab -l 2>/dev/null | grep -v '^[[:space:]]*#' | grep -cE 'curl|wget')"; ls -la /etc/cron.d/
echo "== S6  Frontend: what serves the web app?"
ls -la /root/fr-skyproperty 2>/dev/null | head -3; git -C /root/fr-skyproperty log -1 --format='%H %ad' 2>/dev/null
grep -rhoE "server_name[^;]+|proxy_pass[^;]+" /etc/nginx/sites-enabled/ 2>/dev/null | sort -u
echo "== S7  Spaces bucket for S2 (just the hostname, not the keys)"
grep -E "^(DO_SPACES_ENDPOINT|DO_SPACES_BUCKET|SPACES_ENDPOINT|SPACES_BUCKET)=" /root/server-skyproperty/.env | sed 's/=.*\/\//=/'
} 2>&1 | redact | tee /root/runbook/02-s1-s7.txt
```

**Expected, section by section** (values in `[]` are what we expect from outside evidence; yours are the truth):

```
== S1
origin  https://github.com/aksitsinc/server-skyproperty.git (fetch)     [or git@github.com:aksitsinc/..., or https://***@github.com/... if a token was in it]
origin  https://github.com/aksitsinc/server-skyproperty.git (push)
aebf690100b716d078c4fd045b37c4bf3ba86960 Wed Oct 1 ... <subject>          [aebf690…, 2026-10-01]
                                                                          [status: nothing, or only lines starting ??]
== S2
339:      // startAutomationScheduler();                                  [src: commented out]
28:import { startAutomationScheduler } from "./services/jobs/scheduler";
<nothing from dist/index.js>                                              [dist: no line at all when the call is commented out]
== S3
11 property-server stopped /root/server-skyproperty ... None watch False
12 property stopped /root/fr-skyproperty ... watch False
14 skysafar-server online /root/server-skyproperty /root/server-skyproperty/dist/index.js 1762227720000 watch False   [anything but False or None after "watch" on the API's line blocks step 14]
<more lines: one per pm2 process, including the two web processes>
== S4
proxy_pass http://localhost:3000        [one line per distinct target]
LISTEN 0 511 *:3000 *:* users:(("node",pid=1234,fd=23))
== S5
<0 to 5 lines>          [expected: nothing, i.e. no "Automation scheduler registered"]
crontab: 0 2 * * * /root/backup.sh (+3 args hidden)      [one per crontab line, or none]
crontab lines: N · with curl or wget: N
<a listing of /etc/cron.d/>
== S6
<ls of /root/fr-skyproperty>; 72fd83c52b6851e8b017ca55e8bcee586eb16c57 Sat Oct 10 ...
server_name property.skynova.dev   proxy_pass http://localhost:<port>   ... (several)
== S7
DO_SPACES_ENDPOINT=ams3.digitaloceanspaces.com     [region host or bucket host]
DO_SPACES_BUCKET=<bucket name>
```

**How to read S2 (pre-decided; only the `dist/index.js` grep decides, because `dist` is what runs).** The build removes comments, and drops the import when the call is commented out, so:

| The second S2 grep (`dist/index.js`) printed | Write |
|---|---|
| **no line at all** | **OFF** |
| a line containing `(0, scheduler_1.startAutomationScheduler)();` (or any line containing `startAutomationScheduler)()`) | **LIVE** |
| anything else (`No such file or directory`, a `require(...)` line only, any other text) | **UNKNOWN** (step 7 treats UNKNOWN like LIVE) |

Nothing else changes tonight; step 7's answer is read with this word. The `src` line is for me only (it should start with `//`).

**Bad / ABORT:**
- S1 remote is not `aksitsinc/server-skyproperty` → record it. **Do not do step 14.** Send me `02-s1-s7.txt`.
- S1 HEAD is not `aebf690100b716d078c4fd045b37c4bf3ba86960` → record it. **Do not do step 14.** Carry on with everything else.
- S1 status shows any line **not** starting with `??` → record it. **Do not do step 14.**
- S3 prints nothing or a Python traceback → pm2 may run as another user. Run this (it saves user, pid and command name only, never the arguments):
  ```bash
  . /root/runbook/redact.sh && ps -eo user,pid,comm | grep -E "PM2|node" | grep -v grep | redact | tee -a /root/runbook/02-s1-s7.txt
  ```
  **Do not do steps 14 and 15.** Carry on with the read-only steps.
- S7 prints nothing → record "S7 empty". In step 4, check only the four known buckets.

**Record:**
- S1 remote: ______ HEAD: ______ status clean (yes/no): ______
- S2 scheduler: OFF / LIVE / UNKNOWN
- S5 scheduler lines found: yes / no. Crontab lines that contain `curl` or `wget` (the `with curl or wget:` number): ______
- S7 endpoint: `______________` bucket: `______________`

---

## Step 3. The three undetermined facts, and which database is production

**READ-ONLY · 20 min · DROPLET** (same ssh session)

Brief item 7 asks three things: which pm2 process serves which host, who runs the builds, and which commit the API is on. R3-4 asks which database is production. Each block below answers one, with no judgement: the scripts join the facts for you.

### 3.1 Which pm2 process serves which host (nginx → port → pid → pm2 id)

```bash
. /root/runbook/redact.sh && python3 - <<'PY' 2>&1 | redact | tee /root/runbook/03-1-host-map.txt
import json, re, subprocess
def sh(*a):
    try: return subprocess.run(a, capture_output=True, text=True).stdout
    except FileNotFoundError: return ""
cfg = subprocess.run(["nginx", "-T"], capture_output=True, text=True)
rows, f, names = [], None, None
for raw in (cfg.stdout + cfg.stderr).splitlines():
    m = re.match(r"# configuration file (\S+):", raw)
    if m: f = m.group(1); continue
    line = raw.split("#", 1)[0].strip()
    if re.match(r"server\s*\{", line): names = None; continue
    m = re.match(r"server_name\s+([^;]+);", line)
    if m: names = m.group(1).split(); continue
    m = re.match(r"proxy_pass\s+([^;]+);", line)
    if m: rows.append((f, names, m.group(1).strip()))
port_pids = {}
for line in sh("ss", "-ltnpH").splitlines():
    cols = line.split()
    if len(cols) < 4: continue
    port_pids.setdefault(cols[3].rsplit(":", 1)[-1], set()).update(re.findall(r"pid=(\d+)", line))
out = sh("pm2", "jlist"); out = out[out.find("["):] if "[" in out else "[]"
procs = json.loads(out)
by_pid = {str(p.get("pid")): p for p in procs if p.get("pid")}
def ppid(pid):
    try:
        with open(f"/proc/{pid}/stat") as fh: return fh.read().rsplit(")", 1)[1].split()[1]
    except OSError: return None
def pm2_for(pid):
    for _ in range(20):
        if not pid or pid in ("0", "1"): return None
        if pid in by_pid: return by_pid[pid]
        pid = ppid(pid)
    return None
print("HOSTS | nginx file | proxy_pass | port | listening pid | pm2 id | pm2 name | status | cwd | DATABASE_URL in pm2 env")
for f, names, target in rows:
    m = re.search(r":(\d+)", target); port = m.group(1) if m else "?"
    pids = sorted(port_pids.get(port, []))
    pms = [x for x in (pm2_for(p) for p in pids) if x]
    ids = sorted({str(x["pm_id"]) for x in pms}) or ["NONE"]
    p = pms[0] if pms else None
    env = p["pm2_env"] if p else {}
    dburl = ("yes" if ("DATABASE_URL" in env or "DATABASE_URL" in (env.get("env") or {})) else "no") if p else "-"
    print(" | ".join([" ".join(names or ["(no server_name)"]), f or "?", target, port, ",".join(pids) or "NONE",
                      ",".join(ids), p["name"] if p else "-", env.get("status", "-"), env.get("pm_cwd", "-"), dburl]))
print("\nALL PM2 PROCESSES: id | name | status | pid | restarts | cwd | script")
for p in procs:
    e = p["pm2_env"]
    print(" | ".join(str(x) for x in [p["pm_id"], p["name"], e.get("status"), p.get("pid"), e.get("restart_time"), e.get("pm_cwd"), e.get("pm_exec_path")]))
PY
nginx -T 2>/dev/null | grep -nE '^# configuration file|server_name|proxy_pass|^\s*upstream|^\s*server\s+[0-9a-z]' | redact | tee /root/runbook/03-1-nginx-raw.txt
```

**Expected (shape):**

```
HOSTS | nginx file | proxy_pass | port | listening pid | pm2 id | pm2 name | status | cwd | DATABASE_URL in pm2 env
propertyapi.skynova.dev | /etc/nginx/sites-enabled/propertyapi | http://localhost:3000 | 3000 | 1234 | 14 | skysafar-server | online | /root/server-skyproperty | no
property.skynova.dev | /etc/nginx/sites-enabled/property | http://localhost:3001 | 3001 | 2345 | 15 | property-web | online | /root/fr-skyproperty | -
property.elitews.so | /etc/nginx/sites-enabled/elitews | http://localhost:3005 | 3005 | 3456 | 20 | elitews-web | online | /root/<some dir> | -
<rows for other products on the droplet: skysafar..., etc.>
```

**How to read it (pre-decided).** Find the row whose HOSTS column contains each name below. Copy its pm2 id and cwd.

| Host | Must be | If not |
|---|---|---|
| `propertyapi.skynova.dev` | exactly one pm2 id, status `online`, cwd `/root/server-skyproperty` | **Do not do step 14.** Send me the files |
| `property.skynova.dev` | exactly one pm2 id, `online`, a cwd | **Do not do step 15.** |
| `property.elitews.so` | exactly one pm2 id, `online`, a cwd, **and** the id differs from `property.skynova.dev`'s | **Do not do step 15.** |

- A row with `?` as port means nginx uses an `upstream`. Treat that host as "not exactly one" (no step 14 or 15 for it). Send me `03-1-nginx-raw.txt`.
- If a host appears in two rows (port 80 and 443 blocks), use the row with a numeric port.

**Record:**
- `API_ID` = ______ (pm2 id for propertyapi.skynova.dev) · cwd ______ · DATABASE_URL in pm2 env: yes/no · `API_ID` is `14`: yes/no (step 7 needs this)
- `WEB1_ID` = ______ · `WEB1_DIR` = ______ (property.skynova.dev)
- `WEB2_ID` = ______ · `WEB2_DIR` = ______ (property.elitews.so)

### 3.2 Which commit the API is on (and whether `dist` matches it)

Replace `<<API_ID>>` with the id from 3.1, then paste:

```bash
API_ID=<<API_ID>>
. /root/runbook/redact.sh && cd /root/server-skyproperty && {
echo "== HEAD and branch"; git log -1 --format='%H %cI %s'; git rev-parse --abbrev-ref HEAD
echo "== recent checkouts and pulls (reflog)"; git reflog -n 15 --date=iso
echo "== dist build time vs process start"; stat -c '%y %U %n' dist/index.js package.json .env 2>/dev/null
pm2 jlist | python3 -c 'import json,sys,datetime;[print("pm2",p["pm_id"],p["name"],"started",datetime.datetime.fromtimestamp(p["pm2_env"]["pm_uptime"]/1000,datetime.timezone.utc).isoformat(),"restarts",p["pm2_env"].get("restart_time")) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$API_ID"'"]'
echo "== machine boot"; uptime -s; last -x reboot shutdown 2>/dev/null | head -5
echo "== S5 again, on the real API id"; pm2 logs $API_ID --lines 3000 --nostream 2>/dev/null | grep -iE "automation (scheduler|cron)|Server running on port" | tail -5
echo "== automation env"; echo "AUTOMATION_DISABLED=true lines in .env: $(grep -cE '^AUTOMATION_DISABLED=["'"'"']?true' .env)"; grep -E '^AUTOMATION_CRON=' .env
pm2 jlist | python3 -c 'import json,sys;[print("pm2 env AUTOMATION_DISABLED:",(p["pm2_env"].get("env") or {}).get("AUTOMATION_DISABLED",p["pm2_env"].get("AUTOMATION_DISABLED","-"))) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$API_ID"'"]'
echo "== P2002 invoice-number collisions in the API logs (count only, round 2 Q4)"
for f in $(pm2 jlist | python3 -c 'import json,sys;[print(p["pm2_env"].get("pm_out_log_path")+"\n"+p["pm2_env"].get("pm_err_log_path")) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$API_ID"'"]'); do echo "$f: $(grep -c "Invoice_companyId_invoiceNumber_key" "$f" 2>/dev/null) lines; first line dated $(head -c 200 "$f" 2>/dev/null | grep -oE '20[0-9]{2}-[0-9]{2}-[0-9]{2}' | head -1)"; done
} 2>&1 | redact | tee /root/runbook/03-2-api-commit.txt
```

**Expected:**
```
== HEAD and branch
aebf690100b716d078c4fd045b37c4bf3ba86960 2026-10-01T... <subject>
main
== recent checkouts and pulls (reflog)
aebf690 HEAD@{2026-10-01 14:1x:xx +0000}: pull origin main: Fast-forward
...
== dist build time vs process start
2026-10-01 14:1x:xx.xxx +0000 root dist/index.js
pm2 14 skysafar-server started 2026-11-04T03:42:..+00:00 restarts N
== machine boot
2026-11-04 03:4x:xx       [if this matches the pm2 start, the 11-04 restart was a reboot]
```
**Bad:** `dist/index.js` older than the HEAD commit date → the running code may be older than HEAD. Record it; step 14 still rebuilds `dist`, so this does not block step 14.
**ABORT step 14 if:** HEAD is not `aebf690100b716d078c4fd045b37c4bf3ba86960`, or the first line under `== recent checkouts and pulls (reflog)` doesn't start with `aebf690`.
**Expected, automation env:** `AUTOMATION_DISABLED=true lines in .env: 0`, possibly an `AUTOMATION_CRON=` line, and `pm2 env AUTOMATION_DISABLED: -`. Anything else is not an abort here; step 7.5 reads it.
**Record:** API HEAD ______ branch ______ dist built ______ process started ______ machine booted ______ P2002 lines ______ · `AUTOMATION_DISABLED=true lines in .env:` ______ · `pm2 env AUTOMATION_DISABLED:` ______ · any S5-again line containing `Automation scheduler disabled`: yes / no

### 3.3 Who runs the builds

```bash
. /root/runbook/redact.sh && {
echo "== every .next build on the droplet: dir, owner, BUILD_ID, build time, checkout HEAD"
for d in $(find / -xdev -type d -name .next -not -path '*/node_modules/*' 2>/dev/null); do
  r=$(dirname "$d"); echo "-- $r"
  echo "   BUILD_ID $(cat "$d/BUILD_ID" 2>/dev/null)   built $(stat -c '%y' "$d/BUILD_ID" 2>/dev/null)   owner $(stat -c '%U' "$d")"
  echo "   HEAD $(git -C "$r" log -1 --format='%H %cI' 2>/dev/null)   branch $(git -C "$r" rev-parse --abbrev-ref HEAD 2>/dev/null)"
  echo "   status lines: $(git -C "$r" status --short 2>/dev/null | wc -l) (non-?? lines: $(git -C "$r" status --short 2>/dev/null | grep -vc '^??'))"
  echo "   remote $(git -C "$r" remote get-url origin 2>/dev/null)"
  echo "   NEXT_PUBLIC_API_URL: $(grep -hE '^NEXT_PUBLIC_API_URL=' "$r"/.env* 2>/dev/null | tr '\n' ' ')"
  git -C "$r" reflog -n 5 --date=iso 2>/dev/null | sed 's/^/   reflog /'
done
echo "== shell history lines that build, deploy or restart (file, line number and the command words only; arguments are never saved)"
grep -nHoE 'next build|npm run build|deploy\.sh|pm2 (restart|start|reload|delete|save)|git (pull|checkout|reset|clone)' /root/.bash_history /home/*/.bash_history 2>/dev/null | tail -60
echo "== recent logins"
last -F -n 40 2>/dev/null
echo "== ssh logins accepted (who, from where) in the kept auth logs"
zgrep -h 'Accepted ' /var/log/auth.log* 2>/dev/null | awk '{print $1,$2,$3,$9,$11,$(NF-1),$NF}' | sort | uniq -c | sort -k2 | tail -60
} 2>&1 | redact | tee /root/runbook/03-3-builds.txt
```

**Expected:** two or more `-- /root/...` blocks. One should show `BUILD_ID _ZO6CghszFE63Bd4A1NBL` (that is the build served at `property.skynova.dev` on 2026-11-06) and one `BUILD_ID TgZOoF5LI5F3YP-ZZDjDO` (served at `property.elitews.so`). Each HEAD should be `72fd83c52b6851e8b017ca55e8bcee586eb16c57` or `304e093f5478bf8a647e5ae97f2224792b096fc1`.

**How to read it (pre-decided):**
- The dir with BUILD_ID `_ZO6CghszFE63Bd4A1NBL` must equal `WEB1_DIR` from 3.1, and the one with `TgZOoF5LI5F3YP-ZZDjDO` must equal `WEB2_DIR`. If either doesn't match (or neither BUILD_ID appears) → **do not do step 15**; record it.
- For each of the two dirs, step 15 needs: HEAD is `72fd83c…` or `304e093…`; `non-?? lines: 0`; `NEXT_PUBLIC_API_URL` shows exactly one value (it may appear in more than one file only if every copy is identical). If any fails → **do not do step 15** for either host (S2 must land on both or neither).
- Shell history and logins are facts for me; there is nothing to decide.

**Record:** WEB1_DIR BUILD_ID ______ HEAD ______ clean yes/no · WEB2_DIR BUILD_ID ______ HEAD ______ clean yes/no · Builds were run by user(s) ______ from IP(s) ______

### 3.4 Which database is production (R3-4), and is the leaked user the app's user?

This prints the app's database **host and name**, never the password, and compares the app's username with every username ever written in `copyData.js`, without printing either username.

```bash
. /root/runbook/redact.sh && cd /root/server-skyproperty && {
echo "DATABASE_URL lines in .env: $(grep -cE '^DATABASE_URL=' .env 2>/dev/null)"
line=$(grep -E '^DATABASE_URL=' .env | head -1 | sed -E 's/^DATABASE_URL=//; s/^["'"'"']//; s/["'"'"']$//')
APPU=$(printf '%s' "$line" | sed -E 's#^mongodb(\+srv)?://([^:@/]+).*#\2#')
APPH=$(printf '%s' "$line" | sed -E 's#^[^@]*@([^/?]+).*#\1#')
APPDB=$(printf '%s' "$line" | sed -E 's#^[^@]*@[^/?]+/?([^?]*).*#\1#')
echo "APP DATABASE: host=$APPH  db=${APPDB:-<none in URL>}  scheme=$(printf '%s' "$line" | grep -oE '^mongodb(\+srv)?')"
echo "== every credential ever in copyData.js (this checkout's history), compared with the app's"
for c in $(git log --all --format=%h -- copyData.js); do git show "$c:copyData.js" 2>/dev/null; done \
 | grep -oE 'mongodb(\+srv)?://[^:/"'"'"' ]+:[^@"'"'"' ]+@[^"'"'"' /]+' \
 | sed -E 's#^mongodb(\+srv)?://([^:]+):[^@]*@(.*)#\2 \3#' | sort -u \
 | while read u h; do
     if [ "$u" = "$APPU" ] && [ "$h" = "$APPH" ]; then v="SAME USER AND CLUSTER AS THE LIVE APP";
     elif [ "$u" = "$APPU" ]; then v="same username as the app, different cluster";
     else v="different user from the app"; fi
     files=$(grep -rlsF "://$u:" /root /home /var/www /opt /srv --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.next --exclude-dir=dist --exclude-dir=runbook 2>/dev/null | grep -v '/copyData.js$' | sort -u)
     echo "LEAKED on $h : $v : other files using this username: $(printf '%s' "$files" | grep -c .)"
     printf '%s\n' "$files" | grep . | sed 's/^/      file: /'
   done
} 2>&1 | redact | tee /root/runbook/03-4-database.txt
```

**Expected:**
```
DATABASE_URL lines in .env: 1
APP DATABASE: host=cluster0.sth5l7s.mongodb.net  db=skypro  scheme=mongodb+srv     [our guess; yours is the truth]
== every credential ever in copyData.js ...
LEAKED on cluster0.sth5l7s.mongodb.net : SAME USER AND CLUSTER AS THE LIVE APP : other files using this username: 1
      file: /root/server-skyproperty/.env                                                  [or "different user from the app ... : 0"]
LEAKED on ridwan.fgib1sj.mongodb.net : different user from the app : other files using this username: 0
LEAKED on skynova.ekqjsts.mongodb.net : different user from the app : other files using this username: 0
LEAKED on skynova.xh1evmz.mongodb.net : different user from the app : other files using this username: 0
```

**Four credentials, not one.** The git history of `copyData.js` holds four different `user:password@cluster` strings, on four Atlas clusters: `cluster0.sth5l7s` (from 2026-08-16 to today), and `skynova.xh1evmz`, `skynova.ekqjsts`, `ridwan.fgib1sj` (in the 2026-05-09 and 2026-06-15 versions). All four are exposed the same way, so all four are handled in steps 6 and 10. Your checkout may show fewer if it lacks some history; step 5.3 prints the full list from GitHub.

**The decision for step 10 (pre-made). Go down the table for each of the four clusters; the first row that matches decides. Every row not listed as DIFFERENT or SHARED is ABORT, and ABORT is always safe: the credential simply stays as it is tonight.**

| # | What 3.4 (and 3.1) show | Path for that credential in step 10 |
|---|---|---|
| P1 | `DATABASE_URL lines in .env:` is not `1`, or `host=` is empty, or the block printed `No such file` | **ABORT step 10 for all four.** Also skip step 7. Send me `03-4-database.txt` |
| P2 | `scheme=` is anything other than exactly `mongodb+srv` (for example `mongodb`, which lists `ac-…-shard-00-00…:27017,…` hosts that can never match a cluster name) | **ABORT step 10 for all four.** Record "non-SRV URL". Send me `03-4-database.txt` |
| P3 | 3.1 said `DATABASE_URL in pm2 env: yes` | **ABORT step 10 for all four** (the app may log in with a value this block can't see) |
| P4 | That cluster has **no** `LEAKED on <cluster>` line here (your checkout lacks that part of history; compare with 5.3's four hosts) | **ABORT for that cluster.** Record "no 3.4 line" |
| P5 | `same username as the app, different cluster` (whatever the file count) | **ABORT for that cluster.** Don't change this user's password: in Atlas a database user belongs to a **project**, not a cluster, so it may be the live app's own user |
| P6 | `different user from the app` and `other files using this username: 0` | **DIFFERENT path** (but see the 6.4 override below) |
| P7 | `different user from the app` and any number above 0 | **ABORT for that cluster.** Record the `file:` paths |
| P8 | `SAME USER AND CLUSTER AS THE LIVE APP`, `other files using this username: 1`, and that one `file:` is exactly `/root/server-skyproperty/.env` | **SHARED path**: give the app a new user first, then change the old password |
| P9 | `SAME USER AND CLUSTER AS THE LIVE APP` with anything else (0 files, or 2 or more) | **ABORT for that cluster.** Record the `file:` paths |

**Override from step 6.4 (applied there):** a DIFFERENT credential becomes ABORT if 6.4 shows a **successful** login by that user from K1 or K4.

**Record:** App database host ______ db ______ scheme ______ · For each leaked cluster, path DIFFERENT / SHARED / ABORT and the row number: cluster0 ______ ridwan ______ skynova.ekqjsts ______ skynova.xh1evmz ______

### 3.5 Untracked files in the deployed API tree that look like secrets (paths only)

ADR-047 asks for "the same file and its neighbours". The droplet checkout can hold files that never reached GitHub (copies of `copyData.js`, `.env.bak`). This lists every file in the checkout that git doesn't track (ignored ones included; `node_modules`, `dist`, `.next` and `.git` left out) and prints the **path only** of each that contains a secret-shaped string. It never prints a value.

```bash
. /root/runbook/redact.sh && cd /root/server-skyproperty && {
echo "== untracked or ignored files with a secret-shaped string (paths only)"
comm -23 <(find . \( -path ./node_modules -o -path ./dist -o -path ./.next -o -path ./.git \) -prune -o -type f -print | sed 's#^\./##' | sort) <(git ls-files | sort) \
 | while IFS= read -r f; do grep -lIqE 'mongodb(\+srv)?://[^:/ ]+:[^@ ]+@|AKIA[0-9A-Z]{16}|DO00[A-Z0-9]{18}|ghp_[A-Za-z0-9]{20,}|github_pat_|BEGIN [A-Z ]*PRIVATE KEY' "$f" 2>/dev/null && echo "UNTRACKED SECRET-SHAPED: $f"; done
echo "== done"
} 2>&1 | redact | tee /root/runbook/03-5-untracked.txt
```

**Expected:** `UNTRACKED SECRET-SHAPED: .env` (the live settings file; expected), then `== done`.
**Bad:** any other `UNTRACKED SECRET-SHAPED:` line → record the path and send me the file `03-5-untracked.txt`. **Don't open the file it names, and don't delete it tonight.**
**Record:** Untracked secret-shaped files other than `.env`: none / ______

Type `exit` to leave the droplet when step 3 is done.

---

## Step 4. Bucket anonymous listing

**READ-ONLY · 10 min · LAPTOP**

One unauthenticated request to a bucket root says whether anyone on the internet can list every file in it. `public-read` on each file does not by itself make the list public; that is a separate bucket setting. These requests send no credentials and download at most one XML page; the block prints only the status, the error code and **how many** file names came back, never the names.

### 4.1 The production bucket from S7

Fill in the two values from step 2's S7 record:

```bash
EP='<<DO_SPACES_ENDPOINT from S7, e.g. ams3.digitaloceanspaces.com>>'
BK='<<DO_SPACES_BUCKET from S7>>'
REGION=$(echo "$EP" | grep -oE '[a-z]{3}[0-9]\.(cdn\.)?digitaloceanspaces\.com' | cut -d. -f1)
{ echo "endpoint=$EP bucket=$BK region=$REGION"
  bucketcheck "https://$BK.$REGION.digitaloceanspaces.com/"
  bucketcheck "https://$REGION.digitaloceanspaces.com/$BK/"
} 2>&1 | tee ~/runbook/04-bucket-prod.txt
```

### 4.2 The four buckets the repo names (re-check of 2026-11-06)

```bash
{ bucketcheck "https://skynova.ams3.digitaloceanspaces.com/"
  bucketcheck "https://skynova-local.ams3.digitaloceanspaces.com/"
  bucketcheck "https://skylink.ams3.digitaloceanspaces.com/"
  bucketcheck "https://skyport-documents.fra1.digitaloceanspaces.com/"
} 2>&1 | tee ~/runbook/04-bucket-known.txt
```

**Expected (closed, the good case):**
```
### https://skynova.ams3.digitaloceanspaces.com/  2026-11-06T20:..Z
HTTP 403
<Code>AccessDenied
keys listed: 0
```
On 2026-11-06 the repo-named buckets gave: `skynova` 403 AccessDenied, `skynova-local` 403 AccessDenied, `skylink` and `skyport-documents` 404 NoSuchBucket.

**What each result means and what you do (pre-made):**

| You see | Meaning | Do |
|---|---|---|
| `HTTP 403` and `<Code>AccessDenied` | Listing is closed | Nothing. Record "closed" |
| `HTTP 404` and `<Code>NoSuchBucket` | That bucket name doesn't exist at that region | Record it. If this is the production bucket from 4.1 on **both** URLs: the S7 value is wrong or incomplete → send me `02-s1-s7.txt` and `04-bucket-prod.txt` |
| `HTTP 200` and `<ListBucketResult` and `keys listed:` above 0 | **Listing is OPEN: every document in that bucket is enumerable** | Go straight to 4.3, then come back |
| `HTTP 200` with `keys listed: 0` | Open, but empty | Do 4.3 anyway |
| Anything else (timeout, `000`, 5xx) | Unknown | Run the block once more. Same again → record and send me the file |

### 4.3 Only if a bucket is OPEN: close listing (CHANGES SOMETHING, safe)

DigitalOcean's "File Listing" setting controls only the list; each file's own `public-read` stays as it is, so every logo and document link in the app keeps working.

1. Open https://cloud.digitalocean.com/spaces and sign in.
2. Click the bucket's name → **Settings** tab → **File Listing** → **Edit** → choose **Restricted** (the wording may be "Private") → **Save**.
3. Re-run the `bucketcheck` line for that bucket. Expect `HTTP 403` / `AccessDenied`.
4. Record the time you closed it. This makes F1 (ADR-047 b) a "today" item, so it goes in the send-me list.

**Record:** Production bucket: `______` listing: closed / OPEN-then-closed at ______ / unknown. Known buckets: skynova ___ skynova-local ___ skylink ___ skyport-documents ___

---

## Step 5. Leak exposure: visibility, who had access, who left, and a secret sweep

**READ-ONLY · 35 min · LAPTOP + GitHub web**

**Say it plainly first: rotation (step 10) stops future use of the leaked credential. It cannot tell you whether it was used. Only the database's access logs (steps 6 and 11) can, and only for the days those logs still cover.** This step finds out how many people could have seen it.

### 5.1 Repository visibility and current access

```bash
R=aksitsinc/server-skyproperty
{ echo "== visibility"; gh api repos/$R --jq '"private=\(.private) visibility=\(.visibility) owner=\(.owner.login) (\(.owner.type))"'
  gh api repos/aksitsinc/fr-skyproperty --jq '"fr-skyproperty: private=\(.private) visibility=\(.visibility)"'
  echo "== direct collaborators (login, role)"; gh api repos/$R/collaborators --paginate --jq '.[] | "\(.login)\t\(.role_name)"'
  echo "== teams with access"; gh api repos/$R/teams --jq '.[] | "\(.slug)\t\(.permission)"'
  echo "== pending invitations"; gh api repos/$R/invitations --jq '.[] | "\(.invitee.login)\t\(.created_at)"'
  echo "== deploy keys (title, read-only, created)"; gh api repos/$R/keys --jq '.[] | "\(.id)\t\(.title)\t\(.read_only)\t\(.created_at)"'
  echo "== forks"; gh api repos/$R/forks --jq '.[] | .full_name'
  echo "== org members"; gh api orgs/aksitsinc/members --paginate --jq '.[].login'
  echo "== outside collaborators (needs org owner)"; gh api orgs/aksitsinc/outside_collaborators --paginate --jq '.[].login' 2>&1 | head -20
} 2>&1 | tee ~/runbook/05-1-access.txt
```

**Expected:** `private=true visibility=private owner=aksitsinc (Organization)` (observed 2026-11-06), then a few login lines in each section; `forks` and `deploy keys` empty (also observed 2026-11-06).
**Bad:**
- `private=false` or `visibility=public` → **the credential has been public.** Record it, and in Atlas (step 6) assume every IP you don't know is hostile. Do not change visibility tonight unless you are certain nothing public depends on it — you can't be, so leave it and send me the file.
- A fork owned by someone not in "org members" → record its full name.
- "outside collaborators" says `You must be an owner of this organization` → your gh login isn't an org owner. Use the web page in 5.2 instead; record "outside collaborators: checked on web".

### 5.2 People who have left (and anyone who ever had access)

**A. Everyone who ever committed, minus everyone who has access now** (anyone in the first list who had push access saw the file):

```bash
R=aksitsinc/server-skyproperty
gh api "repos/$R/contributors?anon=1&per_page=100" --paginate --jq '.[] | (.login // ("anon:" + .name))' | sort -u > ~/runbook/05-contributors.txt
{ gh api repos/$R/collaborators --paginate --jq '.[].login'; gh api orgs/aksitsinc/members --paginate --jq '.[].login'; } | sort -u > ~/runbook/05-current.txt
{ echo "== committed in the past but have no access now (people who have left):"; comm -23 ~/runbook/05-contributors.txt ~/runbook/05-current.txt
  echo "== have access now but never committed:"; comm -13 ~/runbook/05-contributors.txt ~/runbook/05-current.txt; } | tee ~/runbook/05-2-left.txt
```

**Expected:** two short lists of logins. `Copilot` and `anon:<name>` entries may appear in the first list; they are commit identities without a GitHub account link, not people with access, and are expected.

**B. The audit trail of who was added and removed** (web; the API for this needs GitHub Enterprise, so it returns 404 on this org):
1. Open https://github.com/organizations/aksitsinc/settings/audit-log
2. In the search box paste each line below, press Enter, and photograph or copy the table (actor, user, date):
   - `repo:aksitsinc/server-skyproperty action:repo.add_member`
   - `repo:aksitsinc/server-skyproperty action:repo.remove_member`
   - `action:org.add_member`
   - `action:org.remove_member`
   - `action:team.add_repository repo:aksitsinc/server-skyproperty`
   - `repo:aksitsinc/server-skyproperty action:repo.access` (visibility changes: a repository that was public even for an hour exposed the credential to everyone, and `private=true` today doesn't show that)
3. Scroll to the bottom of the unfiltered log and note the **oldest date shown** (GitHub keeps a limited window).
4. Also open https://github.com/orgs/aksitsinc/people and https://github.com/orgs/aksitsinc/outside-collaborators and https://github.com/aksitsinc/server-skyproperty/settings/access and save each page's list.

**If the audit-log page says 404 or "you don't have access":** you are not an owner of `aksitsinc`. Record "audit log: no access; owner is ______". Nothing else to do.

**Record:** People who have left (logins): ______ · Audit log oldest date: ______ · Anyone added/removed I don't recognise (by name, yes/no): ______ · Visibility ever changed (`repo.access` rows): none / dates ______

### 5.3 Secret sweep of the same tree (all history, both repos)

This clones fresh mirrors (every branch, full history) into `~/runbook/sweep/` and lists **which files in which commits** look like secrets. It never prints a secret value.

```bash
mkdir -p ~/runbook/sweep && cd ~/runbook/sweep
for r in server-skyproperty fr-skyproperty; do [ -d $r.git ] || git clone -q --mirror https://github.com/aksitsinc/$r.git; done
PAT='mongodb(\+srv)?://[^:/"'"'"' ]+:[^@"'"'"' ]+@|AKIA[0-9A-Z]{16}|DO00[A-Z0-9]{18}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{35}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|(secret|password|passwd|api[_-]?key|access[_-]?key|token)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"' ]{12,}["'"'"']'
for r in server-skyproperty fr-skyproperty; do
  echo "== $r: commits $(git -C $r.git rev-list --all | wc -l)"
  echo "-- files with a secret-shaped string (number of commits that contain it):"
  git -C $r.git grep -lIiE "$PAT" $(git -C $r.git rev-list --all) -- . ':!package-lock.json' 2>/dev/null | sed 's/^[0-9a-f]\{40\}://' | sort | uniq -c | sort -rn
  echo "-- .env files ever committed:"; git -C $r.git log --all --diff-filter=A --name-only --format= | grep -E '(^|/)\.env' | sort -u
  echo "-- MongoDB clusters with a password in copyData.js history (host only):"
  for c in $(git -C $r.git log --all --format=%h -- copyData.js 2>/dev/null); do git -C $r.git show $c:copyData.js; done 2>/dev/null | grep -oE 'mongodb(\+srv)?://[^:/"'"'"' ]+:[^@"'"'"' ]+@[^"'"'"' /]+' | sed -E 's#.*@##' | sort -u
done 2>&1 | tee ~/runbook/05-3-sweep.txt
```

**Expected** (I ran the same patterns on the local copies of both histories; your mirror may have a few more commits):
```
== server-skyproperty: commits 76
-- files with a secret-shaped string (number of commits that contain it):
     76 copyData.js
     76 .env.example
     50 src/services/integration/platform-email-template.service.ts
      6 src/prisma/demo-seed-guard.test.ts
      4 src/middlewares/auth.test.ts
      2 src/prisma/demo-company.ts
-- .env files ever committed:
.env.example
-- MongoDB clusters with a password in copyData.js history (host only):
cluster0.sth5l7s.mongodb.net
ridwan.fgib1sj.mongodb.net
skynova.ekqjsts.mongodb.net
skynova.xh1evmz.mongodb.net
== fr-skyproperty: commits 69
     69 COMPANY_DOCUMENTS_IMPLEMENTATION.md
     45 app/dashboard/global/(pages)/settings/email-templates/_components/EmailTemplatesPage.tsx
-- .env files ever committed:
-- MongoDB clusters ...: (none)
```

**What each expected line is (already checked, no action):**
- `copyData.js`: the leak this step is about (four clusters).
- `.env.example`, `COMPANY_DOCUMENTS_IMPLEMENTATION.md`: placeholders like `"your-..."`.
- `platform-email-template.service.ts`, `EmailTemplatesPage.tsx`: a sample password shown in an email-template preview.
- `demo-seed-guard.test.ts`, `auth.test.ts`: fake test values (`127.0.0.1`, `cluster0.abc12`, `test-cluster.xyz`, `test…`).
- **`demo-company.ts`: real-looking demo logins.** The demo seed sets every demo user's password from constants in the repo (logins on `@skydemo.test` and `@hamarhomes.test`). If that seed was ever run against production, anyone who saw the repo can log in to the demo Company. Step 7's script counts those logins in production.

**ABORT / send me:** any file **not** in the expected list above, or a `.env` other than `.env.example`, or a cluster host other than the four above. Record the line(s); don't open or rotate anything else tonight.

The deployed tree on the droplet (files that never reached GitHub) was swept in step 3.5; its result goes in the same send-me item.

**Optional, if you want a second opinion from a dedicated scanner** (5 more minutes):

```bash
winget install --id Gitleaks.Gitleaks -e --accept-source-agreements --accept-package-agreements
# close and reopen Git Bash, re-run block 1.2, then:
cd ~/runbook/sweep && for r in server-skyproperty fr-skyproperty; do gitleaks git $r.git --redact --no-banner -v 2>&1 | grep -E '^(RuleID|File|Commit):|leaks found|no leaks' ; done | tee ~/runbook/05-3-gitleaks.txt
```
If `gitleaks git` says unknown command (older version), use `gitleaks detect --source $r.git --redact --no-banner -v` instead. Same expected files; same abort rule.

**Record:** Unexpected secret files: none / ______ · Clusters in history: ______

---

## Step 6. Atlas: the leaked users, your known-IP list, and the access logs **before** rotation

**READ-ONLY · 20 min · Atlas web UI (https://cloud.mongodb.com)**

### 6.1 Write the known-IP list FIRST (before you look at any log)

Write these down now. Anything later that is not on this list counts as **unrecognised**. Don't add to the list after you have seen the logs.

| # | Known source | IP |
|---|---|---|
| K1 | The droplet | `188.166.79.112` |
| K2 | Your laptop now (step 1.1) | ______ |
| K3 | Every single IP (not a range) in Atlas → **Network Access** / **IP Access List** for that project, with its comment | ______ |
| K4 | IPs of other servers that are in Atlas's IP Access List **with a comment you wrote** (else "none") | ______ |
| K5 | IPs from step 3.3's ssh logins that **also** appear as K2 or in the Atlas IP Access List. Write every other 3.3 IP in the Record line below as "unclassified"; don't add it to K | ______ |

**Record:** Unclassified 3.3 IPs (not on K): ______ · Something of mine on Vercel or any host other than the droplet uses the production database: no / yes / don't know. **Vercel part:** copy the pre-flight answer (P4). If you didn't do the pre-flight, write "don't know". **Other hosts:** answer for any host you run besides the droplet and Vercel. Write **yes** if either part is yes, **don't know** if either part is don't know and neither is yes, otherwise **no** (round 2 Q1, R5-D-7; "don't know" is read as "yes" in 6.4)

### 6.2 See the usernames yourself (laptop; prints cluster and username, never the password)

```bash
cd ~/runbook/sweep && for c in $(git -C server-skyproperty.git log --all --format=%h -- copyData.js); do git -C server-skyproperty.git show $c:copyData.js; done 2>/dev/null \
 | grep -oE 'mongodb(\+srv)?://[^:/"'"'"' ]+:[^@"'"'"' ]+@[^"'"'"' /]+' | sed -E 's#^mongodb(\+srv)?://([^:]+):[^@]*@(.*)#\3   user=\2#' | sort -u
```
**Expected:** four lines, `cluster0.sth5l7s.mongodb.net   user=…` and the three older clusters. **Do not paste this output to anyone** (usernames help an attacker); it isn't saved to a file. In the rest of this runbook, "the leaked user on cluster X" means the username on X's line.

### 6.3 Find each cluster and its leaked user in Atlas

For each of the four clusters:
1. In Atlas, use the **organisation** and **project** switchers at the top left. Open each project's **Clusters** page (left menu: **Database → Clusters**). Look for a cluster named `cluster0`, `skynova` or `ridwan` whose **Connect** dialog shows the same middle code (`sth5l7s`, `xh1evmz`, `ekqjsts`, `fgib1sj`).
2. In that project: left menu **Security → Database & Network Access → Database Users** (older menus: **Security → Database Access**). Find the leaked username.
3. Note its role (for example "Atlas admin", "Read and write to any database").
4. Note the cluster's **region**, shown on the cluster card on the Clusters page (for example `AWS / Frankfurt (eu-central-1)`). Round 2 Q4 asks for it.

**Pre-made outcomes per cluster:**

| You find | Record | Step 10 does |
|---|---|---|
| Cluster found and the user exists | "found, role ____" | Rotates it (path from step 3.4) |
| Cluster found, user does not exist | "user already gone" | Nothing for this one |
| Cluster not found in any Atlas organisation you can open | "not mine / no access" | Nothing. It goes on the send-me list: someone else holds that cluster and must rotate it |

Also record the cluster **tier** shown on the Clusters page (M0, M2, M5, Flex, M10, M20…). It decides 6.4.

### 6.4 Read the access logs (before the rotation)

**Where:** **Database → Clusters** → on the cluster's card click **`…`** → **View Database Access History**. (Atlas offers this on dedicated tiers, M10 and up. On M0/M2/M5/Flex/Serverless the menu item isn't there.)

**What to do:**
1. Note the **oldest date** the page shows. That is how far back you can see. Atlas keeps only a short window; anything before it can never be checked.
2. Filter or sort by **Username** = the leaked user on this cluster.
3. For each row with that username, compare the **IP address** with your known list K1–K5.
4. Count: **unrecognised successful** logins (result "success" from an IP not on K1–K5) and **unrecognised failed** logins.
5. Take a screenshot of the filtered page, save it in `~/runbook/` as `06-access-before-<cluster>.png`. **Before saving, crop the Username column out** (Windows: **Win+Shift+S**, drag a box that starts right of the Username column; or crop in Paint), because step 17 sends these and usernames are on the "Never send" list. The IP, time and result columns are what I need.

**Pre-made reading:**

| You see | Meaning | Do |
|---|---|---|
| Only IPs from K1–K5 | No sign of outside use within the window | Record "clean within window from ____" |
| Any **successful** login from an IP not on K1–K5 | **Someone else used the credential** | Record each IP, first and last time. Carry on with step 10 (rotation is still right). Put "unrecognised use" at the top of the send-me list: under the round 2 Q5 default, this is a possible breach, and you are the first to be told; the client question comes after |
| Only **failed** logins from unknown IPs | Someone tried, did not get in with this user | Record the IPs and counts |
| Any **successful** login by the leaked user from **K1 or K4**, on a cluster whose 3.4 path is **DIFFERENT** | Something of yours uses this "unused" user | That credential's step 10 path becomes **ABORT**. Record the IP and time. (On a SHARED cluster, K1 logins are the app itself and are expected) |
| Any **successful** login by the leaked user from **K2, K3 or K4**, on a cluster whose 3.4 path is **SHARED** | Something of yours other than the live API also logs in as the app's user | On that cluster do 10S.1–10S.3 only, and **skip 10S.4**. Record "SHARED, stopped before 10S.4: IP ____". (The app is then on the new user; the old password stays as it is tonight, and I plan the rest in daylight) |
| Your 6.1 answer "Something of mine on Vercel or any host other than the droplet uses the production database" is **yes** or **don't know**, on a cluster whose 3.4 path is **SHARED** | That other system may log in as the app's user, and 10S.4 would lock it out | The same: on that cluster do 10S.1–10S.3 only, and **skip 10S.4**. Record "SHARED, stopped before 10S.4: other host yes / don't know" |
| The menu item doesn't exist (shared/free tier) | Past use cannot be checked from Atlas at all | Record "no access history on tier ____". Treat the credential as used. Carry on |

**Also read the project activity feed** (who changed users or network rules): left menu **Project Activity Feed** (or the bell/Activity tab). Filter on "Database User" and "IP Access List" events since 2026-05-01. Record anything done by someone you don't know.

**Network access, record only:** if **Network Access / IP Access List** contains `0.0.0.0/0` ("allow access from anywhere"), record it. That means the leaked password alone was enough from any computer. **Do not change the list tonight**: you can't tell from here what else depends on it.

**Record, per cluster:** tier ____ · region (shown on the cluster card, e.g. `AWS / Frankfurt (eu-central-1)`) ____ · access history available yes/no, oldest date ____ · unrecognised successful logins ____ (IPs ____) · successful from K1/K4 on a DIFFERENT cluster: yes/no · unrecognised failed ____ · `0.0.0.0/0` present yes/no

---

## Step 7. The scheduler question: has any job been run by hand since the scheduler went off, and did invoices go out?

**CHANGES SOMETHING (a temporary read-only database user and a temporary IP entry, both deleted by Atlas on their own) · 30 min · Atlas web + LAPTOP**
**The query itself only reads** (`find`, `aggregate`, `countDocuments`). It runs as a read-only user, on a secondary, and prints counts by month and by pseudonymous Company label (`C01`, `C02`…), never names, emails or amounts.

**ABORT step 7 if** step 3.4 was skipped (no root shell), or matched row P1, P2 or P3, or its app database host does not end in `.mongodb.net` (production isn't on Atlas): record the host (or "3.4 skipped") and send me `03-4-database.txt` if it exists.

### 7.1 A temporary read-only user (Atlas UI)

In the project that holds the **app's** cluster (step 3.4 host):
1. **Security → Database & Network Access → Database Users → + Add New Database User**.
2. Authentication method **Password**. Username: `runbook-ro`.
3. Click **Autogenerate Secure Password**, then **Copy**. Don't paste it anywhere except the mongosh prompt in 7.4.
4. **Database User Privileges → Built-in Role → Only read any database**.
5. Turn on **Temporary User** (bottom of the form) and choose **6 hours**.
6. **Add User**.

### 7.2 Let your laptop in, temporarily (only if needed)

**Security → Database & Network Access → IP Access List**. If the list contains `0.0.0.0/0` or your laptop IP (K2), skip this. Otherwise: **+ Add IP Address → Add Current IP Address**, tick **"This entry is temporary and will be deleted in"** → **6 hours** → **Confirm**.

### 7.3 Save the script (laptop)

Paste the whole block. It writes `~/runbook/scheduler-check.js`.

```bash
cat > ~/runbook/scheduler-check.js <<'EOF'
// READ-ONLY. find / aggregate / countDocuments only. Labels Companies C01.. by creation order.
// All months and minutes are Mogadishu local time (UTC+3): the invoice job runs at local night-time.
const TZ = "+03:00";
const OFF = new Date("2026-09-30T07:02:30Z");       // "pm2 restart 14" by the 2026-09-30 deploy (3ddd551): the scheduler stopped here
const FROM = new Date("2026-06-01T00:00:00+03:00"); // June to August is the baseline
const BASE = ["2026-06", "2026-07", "2026-08"];
const NOW = new Date();
const local = (d) => new Date(d.getTime() + 3 * 3600000);
const hx = (id) => (id && id.toHexString ? id.toHexString() : String(id));
const fmt = (d) => (d ? local(d).toISOString().slice(0, 16).replace("T", " ") + " +03" : "never");
const h = db.hello();
print("== 0. Where am I");
print("database: " + db.getName() + " | server " + db.version() + " | replica set " + (h.setName || "none") +
      " | members " + (h.hosts || []).length + " | reading from a secondary: " + (h.secondary === true));
for (const n of db.adminCommand({ listDatabases: 1, nameOnly: true }).databases.map((d) => d.name)) {
  if (["admin", "local", "config"].includes(n)) continue;
  const s = db.getSiblingDB(n), cs = s.getCollectionNames();
  print("  db " + n + ": " + (cs.includes("Company") ? "Company=" + s.Company.countDocuments({}) +
        " Invoice=" + (cs.includes("Invoice") ? s.Invoice.countDocuments({}) : 0) : "no Company collection"));
}
const companies = db.Company.find({ isDeleted: { $ne: true } }, { isActive: 1, createdAt: 1 }).sort({ createdAt: 1, _id: 1 }).toArray();
const L = {}; companies.forEach((c, i) => { L[hx(c._id)] = "C" + String(i + 1).padStart(2, "0"); });
const lab = (id) => L[hx(id)] || "deleted";
const thisMonth = local(NOW).toISOString().slice(0, 7);
const months = []; { const d = new Date(Date.UTC(2026, 5, 1));
  while (d.toISOString().slice(0, 7) <= thisMonth) { months.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() + 1); } }
// 1. invoices per Company per month, by creation path
const T = {};
db.Invoice.aggregate([
  { $match: { createdAt: { $gte: FROM }, isDeleted: { $ne: true } } },
  { $project: { companyId: 1, m: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TZ } },
    p: { $switch: { branches: [
      { case: { $regexMatch: { input: { $ifNull: ["$notes", ""] }, regex: "^Auto-generated from lease rent" } }, then: "A" },
      { case: { $regexMatch: { input: { $ifNull: ["$notes", ""] }, regex: "bulk-generated", options: "i" } }, then: "B" } ],
      default: "O" } } } },
  { $group: { _id: { c: "$companyId", m: "$m", p: "$p" }, n: { $sum: 1 } } }
]).forEach((r) => { const k = lab(r._id.c); T[k] = T[k] || {}; T[k][r._id.m] = T[k][r._id.m] || { A: 0, B: 0, O: 0 }; T[k][r._id.m][r._id.p] += r.n; });
const leases = {}; db.Lease.aggregate([{ $match: { isDeleted: { $ne: true }, status: "ACTIVE" } },
  { $group: { _id: "$companyId", n: { $sum: 1 }, pastEnd: { $sum: { $cond: [{ $and: [{ $gt: ["$endDate", null] }, { $lt: ["$endDate", NOW] }] }, 1, 0] } } } }
]).forEach((r) => { leases[lab(r._id)] = r; });
print("\n== 1. Invoices created per month (A = the job (cron or Run now) or the Invoices > Auto-generate page, B = bulk-generate page, O = other/by hand). Mogadishu months (UTC+3).");
print("company active leases | " + months.join("      | "));
for (const c of companies) { const k = lab(c._id), row = T[k] || {};
  print(k + "  " + (c.isActive ? "yes" : "no ") + "  " + String((leases[k] || {}).n || 0).padStart(5) + " | " +
        months.map((m) => { const x = row[m] || { A: 0, B: 0, O: 0 }; return ("A" + x.A + " B" + x.B + " O" + x.O).padEnd(12); }).join("| ")); }
// 2. settings and the job's own trace
const S = {}; db.CompanySettings.find({}, { companyId: 1, automationEnabled: 1, autoInvoiceEnabled: 1, autoInvoiceDayOfMonth: 1, autoInvoiceHour: 1, autoInvoiceLastRunAt: 1 })
  .forEach((s) => { S[lab(s.companyId)] = s; });
print("\n== 2. Automation settings and last auto-invoice run (set by the job, whether cron or Run now)");
for (const c of companies) { const k = lab(c._id), s = S[k];
  print(k + "  " + (s ? "automation=" + s.automationEnabled + " autoInvoice=" + s.autoInvoiceEnabled + " day=" + s.autoInvoiceDayOfMonth +
        " hour=" + s.autoInvoiceHour + " lastRun=" + fmt(s.autoInvoiceLastRunAt) : "no settings row")); }
// 3. auto-invoice batches since 1 Sep (one line per Company per minute = one run), split at the switch-off
print("\n== 3. Auto-invoice runs since 2026-09-01 (Mogadishu minute, invoices in that run, before/after the scheduler went off at 2026-09-30 10:02 +03)");
db.Invoice.aggregate([{ $match: { createdAt: { $gte: new Date("2026-09-01T00:00:00+03:00") }, notes: { $regex: "^Auto-generated from lease rent" } } },
  { $group: { _id: { c: "$companyId", t: { $dateToString: { format: "%Y-%m-%d %H:%M", date: "$createdAt", timezone: TZ } }, a: { $gte: ["$createdAt", OFF] } }, n: { $sum: 1 } } },
  { $sort: { "_id.t": 1 } }]).forEach((r) => print("  " + lab(r._id.c) + "  " + r._id.t + " +03  " + r.n + "  " + (r._id.a ? "AFTER SWITCH-OFF" : "before switch-off (scheduler)")));
// 4. job-only reminders, per Company per month, and how many came after the switch-off
const N = {}, Nafter = {}, Nbefore = {};
db.NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: FROM }, dedupeKey: { $regex: "^(invoice_due|invoice_overdue|lease_expiring|maint_idle):" } } },
  { $group: { _id: { c: "$companyId", m: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TZ } },
      s: { $gte: ["$createdAt", new Date("2026-09-02T00:00:00+03:00")] }, a: { $gte: ["$createdAt", OFF] } }, n: { $sum: 1 } } }
]).forEach((r) => { const k = lab(r._id.c); N[k] = N[k] || {}; N[k][r._id.m] = (N[k][r._id.m] || 0) + r.n;
  if (r._id.a) Nafter[k] = (Nafter[k] || 0) + r.n; else if (r._id.s) Nbefore[k] = (Nbefore[k] || 0) + r.n; });
print("\n== 4. Reminders that only the jobs send, per Mogadishu month");
for (const c of companies) { const k = lab(c._id); print(k + "  " + months.map((m) => m + ":" + ((N[k] || {})[m] || 0)).join("  ")); }
// 5. membership job, stale state, demo logins
print("\n== 5. Other traces");
db.AuditLog.aggregate([{ $match: { action: { $in: ["MEMBERSHIP_EXPIRED", "COMPANY_AUTO_DISABLED"] }, createdAt: { $gte: FROM } } },
  { $group: { _id: { a: "$action", m: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TZ } }, s: { $gte: ["$createdAt", OFF] } }, n: { $sum: 1 } } }, { $sort: { "_id.m": 1 } }])
  .forEach((r) => print("  audit " + r._id.a + " " + r._id.m + (r._id.s ? " after switch-off" : " before switch-off") + ": " + r.n));
const pend = {}; db.Invoice.aggregate([{ $match: { isDeleted: { $ne: true }, status: "PENDING", balance: { $gt: 0 }, dueDate: { $lt: new Date(NOW - 86400000) } } },
  { $group: { _id: "$companyId", n: { $sum: 1 } } }]).forEach((r) => { pend[lab(r._id)] = r.n; });
print("  demo logins in production (@skydemo.test / @hamarhomes.test): " + db.User.countDocuments({ email: { $regex: "@(skydemo|hamarhomes)\\.test$" } }) +
      ", of which active: " + db.User.countDocuments({ email: { $regex: "@(skydemo|hamarhomes)\\.test$" }, isActive: true, isDeleted: { $ne: true } }));
print("  global admin login from the seed in production: " + db.User.countDocuments({ email: "global@gmail.com" }) +
      ", of which active: " + db.User.countDocuments({ email: "global@gmail.com", isActive: true, isDeleted: { $ne: true } }));
// 6. verdicts
const lastAuto = {}; db.Invoice.aggregate([{ $match: { notes: { $regex: "^Auto-generated from lease rent" } } }, { $group: { _id: "$companyId", t: { $max: "$createdAt" } } }])
  .forEach((r) => { lastAuto[lab(r._id)] = r.t; });
print("\n== 6. VERDICTS (per Company with any active lease or any invoice since June)");
const check = months.filter((m) => m >= "2026-09");
for (const c of companies) { const k = lab(c._id), act = (leases[k] || {}).n || 0, row = T[k] || {};
  if (!act && !Object.keys(row).length) continue;
  const s = S[k] || {}, la = s.autoInvoiceLastRunAt, li = lastAuto[k];
  const ran = (la && la >= OFF) || (li && li >= OFF) || (Nafter[k] || 0) > 0;
  print(k + "  MANUAL RUN SINCE THE SCHEDULER WENT OFF (2026-09-30 10:02 +03): " + (ran ? "YES" : "NO") +
        "  [last auto-invoice run " + fmt(la) + "; last auto invoice " + fmt(li) + "; job reminders after switch-off " + (Nafter[k] || 0) +
        "; scheduler reminders 2 Sep to switch-off " + (Nbefore[k] || 0) + "]");
  const tot = (m) => { const x = row[m] || { A: 0, B: 0, O: 0 }; return x.A + x.B + x.O; };
  const bm = BASE.map(tot).filter((t) => t > 0);
  const base = bm.length ? bm.reduce((a, b) => a + b, 0) / bm.length : 0;
  const label = (m) => { const t = tot(m);
    if (!base) return "NO-BASELINE(" + t + ")";
    if (t === 0) return "MISSING";
    if (t * 5 < base * 4) return "LOW(" + t + " of ~" + Math.round(base) + ")";
    return "ok(" + t + ")"; };
  print("     INVOICES (baseline ~" + Math.round(base) + "/month): " + (act ? check.map((m) => m + " " + label(m) + (m === thisMonth ? " [in-progress]" : "")).join("  ")
        : "no active leases, nothing to invoice") +
        "  | overdue but still PENDING: " + (pend[k] || 0) + " | ACTIVE leases past end date: " + ((leases[k] || {}).pastEnd || 0));
}
print("\n== done " + NOW.toISOString());
EOF
echo "saved: $(wc -l < ~/runbook/scheduler-check.js) lines"
```

**Expected:** `saved: 102 lines`.
**Bad:** any other number → paste the block again. Same again → skip step 7 and record "script did not save".

### 7.4 Run it (laptop)

Fill the cluster host and database name from step 3.4. The password prompt is hidden; paste the `runbook-ro` password from 7.1.

```bash
mongosh "mongodb+srv://<<APP HOST from 3.4, e.g. cluster0.sth5l7s.mongodb.net>>/<<APP DB from 3.4, e.g. skypro>>?readPreference=secondary&appName=runbook-ro" \
  --username runbook-ro --quiet --file ~/runbook/scheduler-check.js 2>&1 | tee ~/runbook/07-scheduler.txt
```

**Bad:**
- `Server selection timed out` or `No suitable servers` → no secondary answered. Run this instead (the same command, reading from a secondary if there is one, else the primary):
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
    --username runbook-ro --quiet --file ~/runbook/scheduler-check.js 2>&1 | tee ~/runbook/07-scheduler.txt
  ```
- `bad auth : authentication failed` → the password didn't paste. Run it again; on a second failure, in Atlas click **Edit** on `runbook-ro` → **Edit Password → Autogenerate → Copy → Update User**, and run again.
- `connection ... closed` / `IP ... not whitelisted` → do 7.2.
- `MongoServerError: not authorized` → the role isn't "Only read any database". Fix in Atlas (Edit user), run again.
- No password prompt appears, or the command exits at once with no output (Git Bash sometimes can't show mongosh's prompt when the output goes to a file) → run these two blocks instead. The first reads the password without showing it, as in 12.3; the second passes it to mongosh and saves only mongosh's output:
  ```bash
  read -rs RO_PW && echo "password length: ${#RO_PW}"
  ```
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondary&appName=runbook-ro" \
    --username runbook-ro --password "$RO_PW" --quiet --file ~/runbook/scheduler-check.js 2>&1 | tee ~/runbook/07-scheduler.txt
  ```
- Any other error, or the same error a third time → skip the rest of step 7. Record the first error line and send me `07-scheduler.txt`.

**Example of good output (made-up numbers, the shape is what matters):**
```
== 0. Where am I
database: skypro | server 7.0.15 | replica set atlas-xxxx-shard-0 | members 3 | reading from a secondary: true
  db skypro: Company=7 Invoice=4123
  db test: no Company collection

== 1. Invoices created per month (A = the job (cron or Run now) or the Invoices > Auto-generate page, B = bulk-generate page, O = other/by hand). Mogadishu months (UTC+3).
company active leases | 2026-06      | 2026-07      | 2026-08      | 2026-09      | 2026-10      | 2026-11
C01  yes    212 | A208 B0 O3  | A209 B0 O1  | A210 B0 O2  | A209 B0 O4  | A0 B0 O2    | A0 B0 O0
C02  yes     38 | A0 B37 O0   | A0 B38 O0   | A0 B38 O1   | A0 B38 O0   | A0 B37 O0   | A0 B38 O0
...
== 2. Automation settings ...
C01  automation=true autoInvoice=true day=1 hour=2 lastRun=2026-09-01 02:00 +03
== 3. Auto-invoice runs since 2026-09-01 (...)
  C01  2026-09-01 02:00 +03  209  before switch-off (scheduler)
== 4. Reminders that only the jobs send, per Mogadishu month
C01  2026-06:812  2026-07:790  2026-08:801  2026-09:774  2026-10:0  2026-11:0
== 5. Other traces
  demo logins in production (@skydemo.test / @hamarhomes.test): 0, of which active: 0
  global admin login from the seed in production: 1, of which active: 1
== 6. VERDICTS ...
C01  MANUAL RUN SINCE THE SCHEDULER WENT OFF (2026-09-30 10:02 +03): NO  [last auto-invoice run 2026-09-01 02:00 +03; last auto invoice 2026-09-01 02:00 +03; job reminders after switch-off 0; scheduler reminders 2 Sep to switch-off 774]
     INVOICES (baseline ~211/month): 2026-09 ok(213)  2026-10 LOW(2 of ~211)  2026-11 MISSING [in-progress]  | overdue but still PENDING: 431 | ACTIVE leases past end date: 9
C02  MANUAL RUN SINCE THE SCHEDULER WENT OFF (2026-09-30 10:02 +03): NO  [...]
     INVOICES (baseline ~38/month): 2026-09 ok(38)  2026-10 ok(37)  2026-11 ok(38) [in-progress]  | ...
```

### 7.5 How to read it as yes/no (pre-made)

**The timeline the reading rests on** (`DEPLOY-PATH.md` §2 and §6, and the 2026-09-30 deploy's own Actions log): the scheduler call was commented out in source on 2026-09-02 (`337d6fc`), but the running process kept the old build, with the scheduler **live**, until the 2026-09-30 deploy restarted pm2 id 14 at **2026-09-30 07:02:30 UTC (10:02 Mogadishu)**. The script calls that moment "switch-off". **Activity between 2 and 30 September was the scheduler, not a person, provided the scheduler was not disabled by setting** (`AUTOMATION_DISABLED=true` makes it do nothing). The first two rows of the table below check that from step 3.2's record and section 6. Only traces after switch-off can be a job run by hand.

**Question 1: has any job been run by hand since the scheduler went off?** Read section 6's `MANUAL RUN SINCE THE SCHEDULER WENT OFF` word, together with step 3.2's automation-env record, step 2's S2 record and step 3.1's `API_ID`. Go down the table; the first matching row wins:

| Step 3.2 / section 6 | S2 said | `API_ID` from 3.1 | Section 6 says | Answer to record |
|---|---|---|---|---|
| `AUTOMATION_DISABLED=true lines in .env:` is not `0`, **or** `pm2 env AUTOMATION_DISABLED:` is `true`, **or** an S5-again line contains `Automation scheduler disabled` | anything | anything | anything | "Not answerable from data (the scheduler may never have run in September); record and send" |
| Section 6 shows `scheduler reminders 2 Sep to switch-off 0` for **every** Company | anything | anything | anything | "Not answerable from data (the scheduler may never have run in September); record and send" |
| — | LIVE or UNKNOWN | anything | anything | "Not answerable from data (scheduler may be running); record and send" |
| — | OFF | not `14` | anything | "Not answerable from data (the 2026-09-30 restart was id 14, so the switch-off time doesn't apply to this process); record and send" |
| — | OFF | `14` | `NO` for every Company | "No trace of a manual run since 2026-09-30 10:02 (Mogadishu)" |
| — | OFF | `14` | `YES` for one or more Companies | "A job was run by hand (Run now, the Invoices → Auto-generate page, or a direct API call) for `<those labels>` after 2026-09-30 10:02 (Mogadishu); section 6's brackets say which trace (auto-invoice run, auto invoice, job reminders), and section 3's `AFTER SWITCH-OFF` lines give the minutes" |

`NO` means no trace, not proof that nobody pressed the button: a Run now on a Company whose automation or auto-invoice switch is off leaves no trace.

Also: if section 0 says `reading from a secondary: false`, that's fine; record it.

**Question 2: have invoices silently not gone out?** Read section 6's `INVOICES:` line for each Company. Each month is compared with that Company's own **baseline: the average number of invoices per month over June, July and August 2026, counting only those of the three months that had at least one invoice** (so a Company that started in July isn't diluted). The script prints one of four labels per month:

| Label | Exact rule | Meaning |
|---|---|---|
| `ok(t)` | `t` is at least 80% of the baseline | Invoices went out as before (however they were made; section 1 says how) |
| `LOW(t of ~b)` | `t` is above 0 but below 80% of the baseline `b` (exactly: `5 × t < 4 × b`) | **Invoices did not go out as before** |
| `MISSING` | `t` is 0 and there is a baseline | **No invoices at all that month** |
| `NO-BASELINE(t)` | the Company had no invoices in June–August | No comparison possible; record the number |

- `LOW` or `MISSING` in **2026-09 or 2026-10** for a Company with active leases → invoices did not go out as before. Record the label and both numbers. That is the case the round-4 answers worried about.
- **2026-11** (`[in-progress]`): write down `MISSING`, `LOW` or `ok` as printed, with the word `in-progress`. Draw no conclusion from November.

**What you do with a LOW or MISSING (pre-made): nothing tonight.** Do **not** press Run now and do not bulk-generate to catch up: back-dating, due dates and what the client has told its tenants are business decisions for daylight, with the client. Record which labels are LOW or MISSING. To see which real Company a label is (for yourself only; don't send it), run:

```bash
mongosh "mongodb+srv://<<APP HOST>>/<<APP DB>>?readPreference=secondaryPreferred" --username runbook-ro --quiet --eval 'db.Company.find({isDeleted:{$ne:true}},{name:1}).sort({createdAt:1,_id:1}).toArray().forEach((c,i)=>print("C"+String(i+1).padStart(2,"0")+"  "+c.name))'
```

**Demo logins line:** record both numbers (the demo password is in the repo, step 5.3). Don't change anything tonight. **If "of which active" is above 0, night 2 starts with N2.0**, ahead of everything else. If night 2 isn't the next evening, do N2.0 alone on the next evening. N2.0 needs neither the date rule nor the droplet (round 5 R5-D-5: a login anyone who has seen the repository can use is same-day, not daylight triage). Put it at the top of the send-me list as well.

**Global admin login line:** record both numbers, worded as printed. `src/prisma/seed.ts` (at `bb33179`) creates or updates the login `global@gmail.com` as **GLOBAL_ADMIN**, with a password written in the repository (not repeated here). Step 7's demo-login filter does not cover it, and N2.0 does not touch it. Don't change anything tonight. **If "of which active" is above 0, it is same-day if found active** (the R5-D-5 rule: a login anyone who has seen the repository may be able to use): put this line at the top of the send-me list with the demo line, and decide with me the same day (the next evening at the latest). **There is no step in this runbook that switches it off or changes its password, on purpose**: it may be the platform admin login you use yourself, and only you can say. The count can't tell whether its password was ever changed from the repository's.

**Record:** Q1 answer (the exact sentence from the table) ______ · Companies with LOW or MISSING in 2026-09/10 (label, month, t, baseline): ______ · 2026-11 labels (in-progress): ______ · demo logins in production ______, of which active ______ · global admin login from the seed (global@gmail.com) ______, of which active ______ · section 0: db ______ Company count ______ secondary yes/no · Atlas region of the app's cluster (from 6.3) ______

---

## GATE — what you may do next

**READ-ONLY · 5 min · your notes.** Tick each line. Each failure blocks only the step named.

| # | Condition (from your records) | If false |
|---|---|---|
| G1 | Step 3.1: `propertyapi.skynova.dev` → one pm2 id, online, cwd `/root/server-skyproperty` | No step 14 |
| G2 | Step 2 S1 / 3.2: API HEAD is `aebf690100b716d078c4fd045b37c4bf3ba86960`, remote is `aksitsinc/server-skyproperty`, status has no line except `??` lines | No step 14 |
| G3 | Step 3.1 and 3.3: both web hosts → one pm2 id each, different ids, BUILD_IDs match the dirs | No step 15 |
| G4 | Step 3.3: both web dirs at `72fd83c…` or `304e093…`, `non-?? lines: 0`, one `NEXT_PUBLIC_API_URL` value each | No step 15 |
| G5 | Step 1.3: GO | No steps 12–16 tonight |
| G6 | Tonight is night 2, and you took this GATE in "Night 2: resume here" (on night 1 this is always false) | Night 1: do Part B and step 17, then stop. Part C is night 2 |
| G7 | Step 1.4: you log in to the droplet **as root** by ssh (not a sudo user, and not "no root shell") | No steps 12–16 tonight |

**Pre-made: if any of G1–G4 is false, skip Part C entirely** (the bake clock starts only when both deploys have landed, ADR-036). Send me the outputs.

---

# Part B — close the leak and tidy up

## Step 8. Delete the two obsolete branches (R5-3, Q4-1)

**CHANGES SOMETHING · 5 min · LAPTOP**

**Why it is safe** (checked 2026-11-06): on `Abdimalik-Saed-Elmi/sukaan-api`, `spike/p0-step3-property` (`b795bf7`) and `spike/p0-step4-address` (`410ff9d`) carry a harness fix superseded by `spike/golden-master-harness-r4`. The rebuilt work is on `spike/p0-step3-property-r4` (`d4660f3`) and `spike/p0-step4-address-r4` (`5f4fd17`). No other remote branch contains either commit (only each other), and no pull request uses them. Both commits stay in your local clone, so the rollback below can restore them exactly.

```bash
. ~/runbook/redact.sh && cd "/c/dev/sukaan property/Backend" && git fetch -q origin && {
  echo "== before"; git ls-remote origin 'refs/heads/spike/p0-step3*' 'refs/heads/spike/p0-step4*'
  echo "== other branches containing them (expect only the two themselves)"; git branch -r --contains b795bf7; git branch -r --contains 410ff9d
} 2>&1 | redact | tee ~/runbook/08-branches-before.txt
```

**Expected:**
```
== before
b795bf77206ca4d81bfca1928ec7eff9a1242fa3	refs/heads/spike/p0-step3-property
d4660f32c77edca42e7edd1ce1acd682d25fd714	refs/heads/spike/p0-step3-property-r4
410ff9dbe06c7777b64dc9fa665c6f82e1bbe089	refs/heads/spike/p0-step4-address
5f4fd1727dfd9316afe1e5fd932e3e2c13f43ca4	refs/heads/spike/p0-step4-address-r4
== other branches containing them (expect only the two themselves)
  origin/spike/p0-step3-property
  origin/spike/p0-step4-address
  origin/spike/p0-step4-address
```

(The order is alphabetical; only the SHAs matter.)

**ABORT step 8 if** either SHA differs from `b795bf77…` / `410ff9db…`, or a third branch appears under "other branches". Record and skip.

Otherwise:

```bash
. ~/runbook/redact.sh && cd "/c/dev/sukaan property/Backend" && git push origin --delete spike/p0-step3-property spike/p0-step4-address 2>&1 | redact | tee ~/runbook/08-branches-delete.txt
git ls-remote origin 'refs/heads/spike/p0-step3*' 'refs/heads/spike/p0-step4*' | tee -a ~/runbook/08-branches-delete.txt
```

**Expected:** `- [deleted]         spike/p0-step3-property` and `- [deleted]         spike/p0-step4-address`, then only the two `-r4` lines.
**Record:** Branches deleted at ______ (UTC).

---

## Step 9. Disable the four deploy workflows

**CHANGES SOMETHING · 5 min · LAPTOP**

**Why:** all four "Deploy … to DigitalOcean" workflows are **active** (checked 2026-11-06). Today they fail for lack of credentials. If anyone ever repairs the SSH secret, a push to `main` would `git pull` the droplet's own origin and ship `aksitsinc` `main` (the six-week gap), not the Tier 1 fix, and would undo step 14 and 15 (DEPLOY-PATH §5; cutover plan precondition 1.5; ADR-036). Disabling keeps the workflow file; it only stops it from running.

```bash
{ gh workflow disable "Deploy server to DigitalOcean" -R aksitsinc/server-skyproperty
  gh workflow disable "Deploy frontend to DigitalOcean" -R aksitsinc/fr-skyproperty
  gh workflow disable "Deploy server to DigitalOcean" -R Abdimalik-Saed-Elmi/sukaan-api
  gh workflow disable "Deploy frontend to DigitalOcean" -R Abdimalik-Saed-Elmi/sukaan-web
  for r in aksitsinc/server-skyproperty aksitsinc/fr-skyproperty Abdimalik-Saed-Elmi/sukaan-api Abdimalik-Saed-Elmi/sukaan-web; do echo "== $r"; gh workflow list -R $r --all | grep -i deploy; done
} 2>&1 | tee ~/runbook/09-workflows.txt
```

**Expected:** four `✓ Disabled Deploy …` lines, then each repo's deploy line showing `disabled_manually`.
**Bad:** `HTTP 403` / `Resource not accessible` → your gh account lacks admin on that repo. Record which repo; the others still count. Nothing else to do.
**Record:** Workflows disabled: server ___ fr ___ sukaan-api ___ sukaan-web ___

---

## Step 10. Rotate the leaked MongoDB credential(s)

**CHANGES SOMETHING · 20 min (+30 on the SHARED path) · Atlas web (+ DROPLET on the SHARED path)**

Do this once for each cluster that step 6.3 recorded as "found, role ____", following the path step 3.4's table chose (rows P1–P9), after the step 6.4 override. Skip clusters recorded "user already gone" or "not mine / no access". **ABORT means: do nothing in Atlas or on the droplet for that cluster tonight**; record "ABORT, row P_" and send me `03-4-database.txt`. If step 3.4 was not run (no root shell), every cluster is ABORT and this step is skipped.

### Path DIFFERENT (the app doesn't use this user)

1. Atlas → the cluster's project → **Security → Database & Network Access → Database Users**.
2. On the leaked user's row click **Edit**.
3. **Password → Edit Password → Autogenerate Secure Password**. Don't copy it; nobody should use this user again.
4. **Update User**. Write down the time (UTC).

Nothing on the droplet changes. If something you didn't know about used this user, it now fails; step 11 shows it as failed logins from a known IP, and the rollback is in "If something goes wrong".

### Path SHARED (the live API logs in as the leaked user)

The order matters: give the app a **new** user, prove the app works with it, and only then kill the old password. The live API never runs without a working credential.

**10S.1 Atlas: create the app's new user.** Database Users → **+ Add New Database User** → Password → username `sukaan-app-2026-11` → **Autogenerate Secure Password → Copy** (keep it in the clipboard only) → Built-in Role **Read and write to any database** → leave **Temporary User** off → **Add User**. Wait until the banner "Deploying your changes" disappears (about 1 minute).

**10S.2 Droplet: put the new user into the API's `.env`** (backs the file up first and writes the backup's name into `/root/runbook/env-rotation-backup.txt`, so no rollback ever needs you to type it; asks for the password without showing it; never prints it). If you paste this block a second time (the `%` case below), it keeps the **first** backup, because by then `.env` already holds the new user. While `.env` still holds the old user, every paste makes a fresh backup:

```bash
. /root/runbook/redact.sh && cd /root/server-skyproperty && if grep -q 'sukaan-app-2026-11' .env && [ -s /root/runbook/env-rotation-backup.txt ]; then echo "backup kept from the first paste: $(cat /root/runbook/env-rotation-backup.txt)"; else STAMP=$(date -u +%Y%m%d-%H%M%S) && cp -a .env /root/runbook/env-before-rotation-$STAMP && echo "/root/runbook/env-before-rotation-$STAMP" > /root/runbook/env-rotation-backup.txt && echo "backup: /root/runbook/env-before-rotation-$STAMP"; fi && [ -s /root/runbook/env-rotation-backup.txt ] && python3 - <<'PY'
import getpass, re, urllib.parse
user = "sukaan-app-2026-11"
pw = urllib.parse.quote(getpass.getpass("Paste the new password for sukaan-app-2026-11 (not shown), then Enter: "), safe="")
s = open(".env").read()
new, n = re.subn(r'^(DATABASE_URL=["\']?mongodb(?:\+srv)?://)[^@\n]*@', lambda m: m.group(1) + user + ":" + pw + "@", s, flags=re.M)
assert n == 1, "expected exactly one DATABASE_URL line, found %d; nothing written" % n
open(".env", "w").write(new)
print("DATABASE_URL now logs in as", user)
PY
node scripts/validate-database-url.js && grep -E '^DATABASE_URL=' .env | sed -E 's#://([^:]+):[^@]*@#://\1:***@#'
```

**Expected:** `backup: /root/runbook/env-before-rotation-2026…` (or, on a second paste, `backup kept from the first paste: …`), `DATABASE_URL now logs in as sukaan-app-2026-11`, the validator's success line (or nothing), and `DATABASE_URL=mongodb+srv://sukaan-app-2026-11:***@<same host>/<same db>…`.
(Atlas's autogenerated passwords are letters and digits only. If the validator complains about `%`, the password had another character: click **Autogenerate** again in Atlas, **Update User**, and paste this block again.)
**ABORT** on `AssertionError`, on any validator `ERROR`, or if no `backup:` line was printed: paste the **10S rollback block** (just below 10S.3, unchanged) and stop step 10 for this cluster. If it says `NO ENV BACKUP FOUND`, the copy never happened and `.env` was never written (the block stops before the password prompt): nothing changed, so there is nothing to restore.

**10S.3 Restart the API by id and prove it reads the database** (replace `<<API_ID>>`):

```bash
API_ID=<<API_ID>>
. /root/runbook/redact.sh && { echo "before: $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"
  pm2 restart $API_ID; sleep 15
  echo "after:  $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"
  pm2 logs $API_ID --lines 40 --nostream 2>&1 | grep -iE "error|prisma|auth|mongo|Server running" | tail -15
} 2>&1 | redact | tee /root/runbook/10-shared-restart.txt
```

**Expected:** `after:` shows `"status":"OK"` with `"uptime":` below 60; the log lines include `Server running on port …` and **no** `Authentication failed` / `bad auth` / `P1000` / `P1001`.
Then, on your laptop browser, sign in at https://property.skynova.dev **with your platform admin account** and open the dashboard. **Expected:** it loads with data. (Login reads the database, so this proves the new user works.)

**ABORT and roll back now** if `after:` isn't OK, or the logs show an auth error, or the dashboard won't load, **or `after:` shows `"uptime":` of 60 or more** (the restart did not reach the public API, which is still on the old password; send me `10-shared-restart.txt` and `03-1-host-map.txt` too). Paste the **10S rollback block** in the same droplet window (`<<API_ID>>` is the same id as in 10S.3). It reads the backup's name from the file 10S.2 wrote, checks that the backup holds a `DATABASE_URL=` line and is **not** already the new user, and only then copies it back and restarts:

```bash
API_ID=<<API_ID>>
. /root/runbook/redact.sh && { B=$(cat /root/runbook/env-rotation-backup.txt 2>/dev/null); if [ -n "$B" ] && grep -q '^DATABASE_URL=' "$B" && ! grep -q 'sukaan-app-2026-11' "$B"; then cp -a "$B" /root/server-skyproperty/.env && pm2 restart $API_ID && sleep 15 && echo "restored from $B; health now: $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"; else echo "NO ENV BACKUP FOUND: change nothing; send me 10-shared-restart.txt"; fi; } 2>&1 | redact | tee /root/runbook/10-shared-rollback.txt
```

**Expected:** `restored from /root/runbook/env-before-rotation-2026…; health now: {"status":"OK",…}`. **`NO ENV BACKUP FOUND`** → change nothing more on the droplet; send me `10-shared-restart.txt` and `10-shared-rollback.txt`. **`restored` but health not OK** → the same: send both files; don't touch Atlas.
Then stop step 10 for this cluster (the old password stays as it was) and send me `10-shared-restart.txt`.

**10S.4 Atlas: kill the old password.** Only if 10S.3's `after:` showed `"status":"OK"` **with `"uptime":` below 60**, its log lines showed no `Authentication failed` / `bad auth` / `P1000` / `P1001`, and the dashboard loaded, and **only if 6.4 did not say "skip 10S.4"** for this cluster (if it did, stop here and record "SHARED, stopped before 10S.4"): do the DIFFERENT path's four clicks on the **old** leaked user.

**10S.5 Prove the API still works** (laptop):
```bash
probe "after-rotation health" "$API/health?t=$(date +%s)" | tee ~/runbook/10-after.txt
```
Expected `"status":"OK"` and HTTP 200, and the dashboard still loads.

**Record per cluster:** path ____ · old password changed at ______ UTC (or "SHARED, stopped before 10S.4") · (SHARED) new user `sukaan-app-2026-11` live at ______ UTC · (SHARED) backup file, as 10S.2 printed it: `env-before-rotation-______` (for me; no block needs you to type it)

---

## Step 11. Access logs **after** the rotation

**READ-ONLY · 10 min, after a 30 min wait (start it at least 30 min after step 10's last change) + 10 min tomorrow · Atlas web**

Same place as 6.4: **Clusters → `…` → View Database Access History**, filtered on the old leaked username.

**Pre-made reading:**

| You see after the rotation time | Meaning | Do |
|---|---|---|
| No rows | Nothing tried the old credential since | Record "none" |
| **Failed** logins from an IP on K1–K5 | Something of yours still uses the old password | Record the IP and the time. If it's the droplet (K1) and the API is healthy, it is another process on the droplet: run `grep -rlsE "<<LEAKED USERNAME>>" /root /home /var/www /opt /srv --exclude-dir=node_modules --exclude-dir=.git` there and send me the paths. Don't restore the old password |
| **Failed** logins from IPs **not** on K1–K5 | Someone outside still holds the old credential and is trying it | Record IPs and counts. Rotation is doing its job. Send |
| **Successful** login with the old username after the rotation time | The change didn't take | Repeat step 10 for that cluster, then check again in 30 minutes |

Tomorrow, repeat once and record. Rotation stops future use; these two looks, and 6.4, are the only evidence about use, and only within Atlas's window.

**Record:** tonight ______ · tomorrow ______

**Night 1 ends here.** Do step 17 now (send what you have), then stop. Part C is night 2.

---

# Part C — ship Tier 1 and S2

Only on night 2, after "Night 2: resume here", and only if that night's GATE allowed it (G1–G7). **N2.0 comes before all of it**, and doesn't depend on the GATE.

## N2.0 Demo logins off (only if step 7 showed active demo logins)

**CHANGES SOMETHING (sets `isActive: false` on the active logins whose email ends `@skydemo.test` or `@hamarhomes.test`, and nothing else) · 20 min · Atlas web + LAPTOP · round 5 R5-D-5, brief 8 A**

**Do this only if** your step 7 Record line says "of which active" **above 0**. If it says 0, or step 7 was skipped, skip N2.0 and go to N2.1.

**The clock (pre-decided).** Start N2.0 by **21:40 (Mogadishu)**: N2.0 takes 20 minutes, and N2.1 stops Part C after 22:00. If it is later than 21:40, do N2.0 anyway (it is same-day and needs no clock rule), then let N2.1 decide; it will usually send you to another night.

**Why it is safe to do without a decision.** `.test` is a reserved name that can never be a real mailbox, so these logins are the demo seed's and nobody else's. A login with `isActive: false` is refused at sign-in, and every API call made with a token it already holds is refused too (the auth middleware checks `isActive` on each request, `auth.ts:117`). **One exception until step 14 ships S4:** `/auth/check` uses `optionalAuth`, which doesn't check `isActive`, so an old demo token still gets a "logged-in" answer there, while every API call it makes is refused. Nothing is deleted, and the rollback below turns them back on. It does not need the 1st–3rd rule, the 22:00 rule or the droplet. **The seed's global admin login (step 7's second line) is not touched here**: switching it off needs your decision (see 7.5).

**N2.0.1 A temporary write user, on the `User` collection only (Atlas UI).** In the project that holds the **app's** cluster (the same project as step 7.1):
1. **Security → Database & Network Access → Database Users → + Add New Database User**.
2. Authentication method **Password**. Username: `runbook-demo-off`.
3. Click **Autogenerate Secure Password**, then **Copy**. Don't paste it anywhere except the mongosh prompt in N2.0.3.
4. **Database User Privileges → Specific Privileges → Add Specific Privilege**: role `readWrite`, database `<<APP DB from 3.4>>`, collection `User`. Nothing else: no other role, no other collection.
5. Turn on **Temporary User** (bottom of the form) and choose **6 hours**.
6. **Add User**.
7. **Security → Database & Network Access → IP Access List**. If the list contains `0.0.0.0/0` or your laptop IP (K2), skip this. Otherwise: **+ Add IP Address → Add Current IP Address**, tick **"This entry is temporary and will be deleted in"** → **6 hours** → **Confirm**.

**N2.0.2 Save the script (laptop).** Replace `<<ACTIVE FROM STEP 7>>` with your step 7 "of which active" number, and `<<APP DB from 3.4>>` with the app database name from step 3.4 (keep the quotes around it), then paste the whole block:

```bash
cat > ~/runbook/demo-off.js <<'EOF'
// CHANGES SOMETHING: isActive=false on active, non-deleted Users whose email ends @skydemo.test or @hamarhomes.test. Nothing else.
const EXPECTED = <<ACTIVE FROM STEP 7>>;
const APP_DB = "<<APP DB from 3.4>>";
const q = { email: { $regex: "@(skydemo|hamarhomes)\\.test$" }, isActive: true, isDeleted: { $ne: true } };
if (db.getName() !== APP_DB) { print("ABORT: connected to database " + db.getName() + ", not " + APP_DB + ". Nothing changed."); quit(4); }
const ids = db.User.find(q, { _id: 1 }).toArray().map((d) => d._id);
print("database: " + db.getName() + " | active demo logins found: " + ids.length + " | expected (step 7): " + EXPECTED + " | accepted: 1 to " + (EXPECTED + 2));
if (ids.length === 0) { print("NOTHING TO DO: no active demo logins now. Nothing changed."); quit(0); }
if (ids.length > EXPECTED + 2) { print("ABORT: found more than step 7's number plus 2. Nothing changed."); quit(3); }
print("ROLLBACK-IDS " + JSON.stringify(ids.map((i) => i.toHexString())));
const r = db.User.updateMany({ _id: { $in: ids }, isActive: true }, { $set: { isActive: false } });
print("deactivated: " + r.modifiedCount + " of " + ids.length + " found");
print("still active demo logins: " + db.User.countDocuments(q));
EOF
echo "saved: $(wc -l < ~/runbook/demo-off.js) lines"
```

**Expected:** `saved: 13 lines`. **Bad:** any other number → paste the block again. Same again → do N2.0.4, record "demo-off script did not save", and go to N2.1.

**Why the count may differ from step 7 (pre-decided).** The filter itself can only match `.test` logins, so the count is a sanity check, not a safety one. A drift of up to 2 between night 1 and tonight (someone ran the demo seed again, or switched one off) is accepted, and the number found is printed and recorded. Above that, the script stops and changes nothing.

**N2.0.3 Run it (laptop).** The password prompt is hidden: paste the `runbook-demo-off` password from N2.0.1.

```bash
mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?appName=runbook-demo-off" \
  --username runbook-demo-off --quiet --file ~/runbook/demo-off.js 2>&1 | tee ~/runbook/n2-0-demo-off.txt
```

**Expected:** `database: <your app db> | active demo logins found: F | expected (step 7): N | accepted: 1 to N+2`, where N is your step 7 number and F is between 1 and N+2; then `ROLLBACK-IDS [...]`, then `deactivated: F of F found` and `still active demo logins: 0`. Then do N2.0.4.
**Expected, also fine:** `NOTHING TO DO: no active demo logins now. Nothing changed.` → do N2.0.4, record found 0, then N2.1.
**Bad (each line ends with N2.0.4; never leave the user in place):**
- `ABORT: connected to database …` → a placeholder was filled differently in the two places. Nothing was changed. Do N2.0.4, send me `n2-0-demo-off.txt`, then go on to N2.1. Don't run it again tonight.
- `ABORT: found more than step 7's number plus 2` → nothing was changed. Don't run it again with another number. Do N2.0.4, send me `n2-0-demo-off.txt`, then go on to N2.1.
- `deactivated:` less than the number found, or `still active` above 0 → don't run it again. Do N2.0.4, send me the file, then go on to N2.1.
- `bad auth : authentication failed` → the password didn't paste. Run the N2.0.3 block again. On a second failure, in Atlas click **Edit** on `runbook-demo-off` → **Edit Password → Autogenerate → Copy → Update User**, and run the N2.0.3 block again. A third failure → do N2.0.4, record "N2.0: bad auth", then go on to N2.1.
- `connection ... closed` / `IP ... not whitelisted` → do N2.0.1 item 7, then run the N2.0.3 block again. Same error again → do N2.0.4, record the error line, then go on to N2.1.
- `MongoServerError: not authorized` → the privilege in N2.0.1 item 4 is wrong. In Atlas click **Edit** on `runbook-demo-off`, set exactly role `readWrite`, database `<<APP DB from 3.4>>`, collection `User`, **Update User**, and run the N2.0.3 block again. Same error again → do N2.0.4, record the error line, then go on to N2.1.
- No password prompt appears, or the command exits at once with no output → run these two blocks instead. The first reads the password without showing it; the second passes it to mongosh and saves only mongosh's output, to the same file:
  ```bash
  read -rs DEMO_OFF_PW && echo "password length: ${#DEMO_OFF_PW}"
  ```
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?appName=runbook-demo-off" \
    --username runbook-demo-off --password "$DEMO_OFF_PW" --quiet --file ~/runbook/demo-off.js 2>&1 | tee ~/runbook/n2-0-demo-off.txt
  ```
  **Expected:** a password length above 0, then the same output as above, read with the same Expected and Bad lines.
- Any other error → nothing more on N2.0. Do N2.0.4, send me the file, then go on to N2.1.

**N2.0.4 Remove the user now** (don't wait the 6 hours), on every path above: Database Users → `runbook-demo-off` → **Delete**. Then clear the password from the shell, whether or not you used the second form:

```bash
unset DEMO_OFF_PW; echo "password variable cleared"
```

**Expected:** `password variable cleared`, and `runbook-demo-off` is gone from the Database Users list.

**Record (N2.0):** found ______ (step 7 said ______) · deactivated ______ · still active ______ · user deleted at ______ UTC. The ROLLBACK-IDS line stays in `n2-0-demo-off.txt` and goes to me with step 17.

**If tonight ends after N2.0** (you are doing N2.0 alone on the next evening, or N2.1's clock or date check stops you), send it tonight: run block **17.2** only (17.1 copies the droplet's outputs, and nothing new is there), and send me the `.tgz` with the N2.0 Record line. Then stop.

## Night 2: resume here

**READ-ONLY · 30 min · LAPTOP + DROPLET.** Every block below is either pre-filled or an earlier block run unchanged. Nothing from night 1 is overwritten: night 1's outputs are kept in a `night1` folder on both machines first.

**N2.1 LAPTOP.** It is 22:00 (Mogadishu) or earlier; later → stop, try another night (if you did N2.0 tonight, first run block 17.2 and send it, as N2.0 says). Open Git Bash. Run block **1.2** (must print `REDACT-OK`). Then:

```bash
mkdir -p ~/runbook/night1 && cp -n ~/runbook/*.txt ~/runbook/night1/ 2>/dev/null; echo "night-1 laptop outputs kept: $(ls ~/runbook/night1 | wc -l) files"
```
**Expected:** a number above 0. Then run block **1.3** (must say `GO`; `NO-GO` → stop, try another night, after block 17.2 if you did N2.0 tonight) and block **1.4** (must say `connected as root`; anything else → stop, Part C needs root ssh).

**N2.2 LAPTOP: copy the filter and log in** (pre-filled for root, which 1.4 just proved):

```bash
scp ~/runbook/redact.sh root@$DROPLET:/tmp/runbook-redact.sh && echo "redact copied"
```
**Expected:** `redact copied`. Then:
```bash
ssh root@188.166.79.112
```

**N2.3 DROPLET: keep night 1's outputs, reinstall the filter:**

```bash
mkdir -p /root/runbook/night1 && cp -n /root/runbook/*.txt /root/runbook/night1/ 2>/dev/null; cp /tmp/runbook-redact.sh /root/runbook/redact.sh && . /root/runbook/redact.sh && redact_selftest && echo "night-1 droplet outputs kept: $(ls /root/runbook/night1 | wc -l) files"
```
**Expected:** `REDACT-OK`, then `night-1 droplet outputs kept:` and a number above 0. `REDACT-BROKEN` or `No such file` → stop; type `exit`; Part C waits.

**N2.4 DROPLET: re-take the GATE's inputs.** Run these earlier blocks again, whole and unchanged, in this order: **2.3** (S1–S7), **3.1** (host map), **3.2** (fill `<<API_ID>>` from tonight's 3.1), **3.3** (builds). They overwrite the files in `/root/runbook/`; night 1's copies are in `night1/`. Write tonight's values:

**Record (night 2):** `API_ID` ______ · `WEB1_ID` ______ `WEB1_DIR` ______ · `WEB2_ID` ______ `WEB2_DIR` ______ · S1 HEAD ______ · BUILD_IDs ______ / ______. **Use tonight's values everywhere in Part C**, even where they differ from night 1's.

**N2.5 The GATE again.** Go through the GATE table above with tonight's records. **G6 is true tonight.** Then type `exit` to leave the droplet and go on to step 12 if G1–G7 allow it.

## Step 12. Two test Companies and your token

**CHANGES SOMETHING (adds two empty test Companies) · 20 min · browser**

**Why test Companies:** a probe must never act on a client's Company. Before the fix, the S1 probe runs a job on the Company it names; after the fix, it runs on the caller's own. Both must be empty test Companies with no Leases, so no job has anything to write. **Never use `membership-expiry` as a probe**: before the fix its Run now processes every Company's memberships and can expire real client memberships.

### 12.1 Create Company A and Company B (as platform admin)

Sign in at https://property.skynova.dev with your **platform (global) admin** account. Go to **Companies → New** (`https://property.skynova.dev/dashboard/global/companies/new`). Create two Companies:

| Field | Company A | Company B |
|---|---|---|
| Business type | Property management | Property management |
| Company name | `ZZ RUNBOOK TEST A` | `ZZ RUNBOOK TEST B` |
| Company email | an address you can read, e.g. `you+runbook-a@yourdomain` | `you+runbook-b@yourdomain` |
| Phone, Country, City, Currency, Timezone | any valid values; Timezone `Africa/Mogadishu` | same |
| Company status | **Active** | **Active** |
| Admin full name | `Runbook Admin A` | `Runbook Admin B` |
| Admin email | `you+runbook-admin-a@yourdomain` (must be new; you must receive mail there for the login code) | `you+runbook-admin-b@yourdomain` |
| Password | a new password; write it in your password manager | another |

(The `+something` trick works on Gmail and Google Workspace. If your mailbox doesn't support it, use two addresses you can read.)

**Get B's id:** Companies list → click `ZZ RUNBOOK TEST B` → the address bar ends `/dashboard/global/companies/<24 hex characters>`. Copy those 24 characters.

**Record:** `COMPANY_B` = ________________________ (24 hex characters)

### 12.2 Configure them so the S1 probe can tell old code from new

- **B:** sign out, sign in as `Runbook Admin B`. **Settings → Automation** (`/dashboard/admin/settings/automation`). Turn **Automation enabled** ON and **Monthly auto-invoices** ON → **Save changes**. Sign out.
- **A:** sign in as `Runbook Admin A`. Settings → Automation: **Monthly auto-invoices OFF** (the default) → if you changed anything, **Save changes**. Stay signed in.

Result: a run that acts on B processes one Company (B; it has no Leases, so it creates nothing). A run that acts on A processes none. That difference is what the probe reads.

### 12.3 Copy A's token into the terminal (never shown, never saved)

In the browser, signed in as Runbook Admin A on property.skynova.dev:
1. Press **F12** → **Application** tab (Firefox: **Storage**) → **Cookies** → `https://property.skynova.dev`.
2. Click the row **`auth_token`**. Double-click its **Value**, press **Ctrl+C**.

In Git Bash (this block also forgets any earlier token check, so a new token is never taken as checked):
```bash
TOKEN_A_VERIFIED=no; read -rs TOKEN_A && echo "token length: ${#TOKEN_A}"
```
Paste with **Shift+Insert** (or right-click → Paste), press **Enter**. **Expected:** `token length:` a number above 100. If it's 0, paste again.

**The token check.** It asks the API whose token this is (`GET /api/v1/auth/profile`, which returns the signed-in user's `company.companyName`) and prints one word. It saves nothing. Every probe block in steps 13, 14 and 16 refuses to run unless this said `yes` for the token now in the terminal:

```bash
TOKEN_A_VERIFIED=no; n=$(curl -s -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/profile" | grep -o '"companyName":"ZZ RUNBOOK TEST A"' | wc -l); [ "$n" -ge 1 ] && TOKEN_A_VERIFIED=yes; echo "token belongs to ZZ RUNBOOK TEST A: $TOKEN_A_VERIFIED"
```

**Expected:** `token belongs to ZZ RUNBOOK TEST A: yes`. **`no` →** you copied someone else's token (your platform admin's, a client admin's) or a logged-out one. In the browser, sign out, sign in as **Runbook Admin A**, copy `auth_token` again, then paste the `read -rs` block and this block again. Never run a probe after a `no`.

```bash
probe "token check" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/check" | tee ~/runbook/12-token.txt
```
**Expected:** `"authenticated":true` … `"role":"ADMIN"`, HTTP 200. **ABORT step 13 if** the role isn't `ADMIN` (for example `GLOBAL_ADMIN`): you copied your platform admin's token. Sign in as Runbook Admin A and redo 12.3.

---

## Step 13. Before-probes: prove each hole is open, from outside

**CHANGES SOMETHING (test Companies A/B only: a job run and one logged-out token; no client data) · 15 min · LAPTOP + browser.** It runs one job on test Company B, which writes B's settings row and "last run" time, and logs out A's token.

Run these **before** steps 14 and 15. A later refusal then proves the deploy changed something, not that the probe was wrong.

### 13.1 Prove `COMPANY_B` is the test Company (before any job runs on it)

Before the fix, the S1a probe runs the invoice job on whatever id you paste. If that id were a real client's Company with auto-invoices on, it would generate that client's invoices. So check it first. Fill `<<COMPANY_B>>` from 12.1:

```bash
COMPANY_B=<<COMPANY_B>>; COMPANY_B_VERIFIED=no
if printf '%s' "$COMPANY_B" | grep -qxE '[0-9a-f]{24}'; then echo "format ok. Now open, as platform admin: https://property.skynova.dev/dashboard/global/companies/$COMPANY_B"; else echo "COMPANY_B-BAD: not 24 hex characters"; fi
```

**Expected:** `format ok. Now open, as platform admin: https://…/companies/<id>`. Open that address in a **private window** signed in with your platform (global) admin account. **The page must show the name `ZZ RUNBOOK TEST B`.**
- It shows `ZZ RUNBOOK TEST B` → paste this, and only then go on:
  ```bash
  COMPANY_B_VERIFIED=yes; echo "COMPANY_B verified: $COMPANY_B"
  ```
- `COMPANY_B-BAD`, or the page shows any other name, or an error → **ABORT step 13.** Redo 12.1's "Get B's id", then run 13.1 again.

(If you open a new Git Bash window later, re-run block 1.2, 13.1, and 12.3's `read -rs` block and token check before any probe block.)

### 13.2 The before-probes

Fill `<<SPACES_HOST>>` (pre-made): take `bucket=` and `region=` from the first line of `~/runbook/04-bucket-prod.txt` and write `<bucket>.<region>.digitaloceanspaces.com`. **If step 2 recorded "S7 empty", or that file doesn't exist, or either value is empty, use `skynova.ams3.digitaloceanspaces.com`.** The S2a probes only need a host the allowlist would accept; the status code is what is read. The block does nothing unless 13.1 said verified **and** 12.3's token check said `yes`.

```bash
SPACES_HOST=<<SPACES_HOST>>
{ [ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ]; } || echo "STOP: run 13.1 and the token check (12.3) first; nothing was sent"
[ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ] && {
probe "S1-0 harmless discriminator (malformed id)" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=runbook-not-an-id"
probe "S1a another Company's id" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=$COMPANY_B"
probe "S1b jobs list" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/jobs"
for H in https://property.skynova.dev https://property.elitews.so; do
  probe "S2-0 $H no params" "$H/api/proxy-image"
  probe "S2a $H with url, no cookies" "$H/api/proxy-image?url=https%3A%2F%2F$SPACES_HOST%2Frunbook-probe.png" -o /dev/null
done
probe "S2-0 origin no params" --resolve property.skynova.dev:443:188.166.79.112 "https://property.skynova.dev/api/proxy-image"
probe "S2a origin with url" --resolve property.skynova.dev:443:188.166.79.112 "https://property.skynova.dev/api/proxy-image?url=https%3A%2F%2F$SPACES_HOST%2Frunbook-probe.png" -o /dev/null
for H in https://property.skynova.dev https://property.elitews.so; do echo "buildId $H: $(curl -sL "$H/auth/sign-in" | grep -oE '\\"b\\":\\"[A-Za-z0-9_-]+' | head -1)"; done
probe "S4 check (fresh token)" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/check"
probe "S4 logout" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/logout"
probe "S4 check with the logged-out token" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/check"
probe "API health (uptime before deploy)" "$API/health?t=$(date +%s)"
} 2>&1 | tee ~/runbook/13-before.txt
```

**Expected BEFORE (old code, holes open):**

| Probe | Expected now | If you see the "after" value instead |
|---|---|---|
| S1-0 | `HTTP 500` and a message containing `ObjectID` | The fix is already live?! Record, send, don't deploy |
| S1a | `HTTP 200`, `"companiesProcessed":1` (it acted on B) | `0` → do **"S1a was 0"** below this table. Still `0` after that → **do not do steps 14, 15 and 16 tonight** (a `0` before the deploy makes the `0` after it prove nothing). Record it and send `13-before.txt` |
| S1b | `HTTP 200`, a `jobs` list | — |
| S2-0 (×3) | `{"error":"URL parameter is required"}` `HTTP 400` | `401` → S2 already live on that path. Record |
| S2a (×3) | any code **except** 401 (often 403, 404 or 500) | — |
| any S2 line | `HTTP 000`, `502`, `503` or `52x` | Wait 60 s, copy a fresh token as in 12.3 (the `read -rs` block and the token check; the block logged the old one out), and run the whole 13.2 block once more. Same again → record it; **no steps 14–16 tonight** (no clean before-value for S2, and the bake clock needs both deploys, ADR-036) |
| buildId (×2) | `\"b\":\"_ZO6CghszFE63Bd4A1NBL` and `\"b\":\"TgZOoF5LI5F3YP-ZZDjDO` (or the BUILD_IDs from step 3.3) | — |
| S4 check (fresh) | `"authenticated":true` | — |
| S4 logout | `HTTP 200` | — |
| S4 check, logged-out token | `"authenticated":true` ← this is the hole | `false` → the S4 fix is already live?! Record |
| health | `"status":"OK"`, a large `uptime` (days, in seconds) | — |

**S1a was 0 (pre-made retry).** The block above logged A's token out, so the retry needs a fresh one:
1. Do 12.2's **B** line again (sign in as Runbook Admin B, both switches ON, **Save changes**, sign out).
2. Sign in as **Runbook Admin A**, copy `auth_token` as in 12.3, and paste 12.3's `read -rs` block and its token check (it must say `yes`).
3. Paste this. It appends to `13-before.txt`, where step 16's bake rule reads it:
```bash
{ [ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ] && probe "S1a retry" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=$COMPANY_B" | tee -a ~/runbook/13-before.txt; } || echo "STOP: run 13.1 and the token check (12.3) first; nothing was sent"
```
**Expected:** `"companiesProcessed":1`, `HTTP 200`. Still `0` → no steps 14–16 tonight, as the table says.

**Record:** COMPANY_B verified by name: yes · token check: yes · S1-0 ___ S1a companiesProcessed ___ (the **last** S1a line; it must be 1 for steps 14–16) S2-0 (skynova/elitews/origin) ___/___/___ S4 after logout ___ uptime ___

A's token is now logged out. In the browser, **sign out and sign in again as Runbook Admin A**; you will copy a fresh token in step 16.

---

## Step 14. Tier 1 API hot-fix (`release/tier1-live`), restart by pm2 id

**CHANGES SOMETHING · 30 min · LAPTOP + DROPLET**
**What ships:** `aebf690` + S1 (`560e79f`, `54729e5`) + S4 (`48a5599`, `dd51458`) = `dd51458e0684c989991869517e8857438b297c97`. Seven files, no schema change, no package change: no `npm ci`, no `prisma db push`. **Do not use `scripts/deploy.sh`**: it pulls `main` and restarts whatever `PM2_ID` names; a green run proves nothing (ADR-036).

### 14.1 Laptop: package the exact commits (no GitHub login needed on the droplet)

```bash
cd /c/dev/sukaan-wt/live-api && git rev-parse release/tier1-live \
 && git bundle create ~/runbook/tier1-live.bundle aebf690100b716d078c4fd045b37c4bf3ba86960..release/tier1-live \
 && git bundle list-heads ~/runbook/tier1-live.bundle && scp ~/runbook/tier1-live.bundle root@$DROPLET:/root/runbook/
```
**Expected:** `dd51458e0684c989991869517e8857438b297c97` from rev-parse, then `dd51458e0684c989991869517e8857438b297c97 refs/heads/release/tier1-live` from list-heads, then the scp progress line.
**ABORT** if the SHA differs. (If `C:\dev\sukaan-wt\live-api` doesn't exist on this laptop, run this instead. The clone goes into `~/runbook/sweep/`, which step 17 never packs, because it holds the leaked credentials' history:
```bash
mkdir -p ~/runbook/sweep && git clone -q --bare https://github.com/aksitsinc/server-skyproperty.git ~/runbook/sweep/ssp.git && cd ~/runbook/sweep/ssp.git && git rev-parse release/tier1-live \
 && git bundle create ~/runbook/tier1-live.bundle aebf690100b716d078c4fd045b37c4bf3ba86960..release/tier1-live \
 && git bundle list-heads ~/runbook/tier1-live.bundle && scp ~/runbook/tier1-live.bundle root@$DROPLET:/root/runbook/
```
Same expected lines.)

### 14.2 Droplet: record, back up, fetch, build (the live process keeps running the old code)

**First, the disk check, on its own.** Nothing changes here:

```bash
a=$(df --output=avail -BM /root/server-skyproperty | tail -1 | tr -dc 0-9); echo "avail ${a}M"; [ "${a:-0}" -ge 2048 ] && echo DISK-OK || echo "DISK-LOW: stop step 14"
```
**Expected:** `DISK-OK`. **Go on only if it prints `DISK-OK`.** `DISK-LOW` → stop step 14 and step 15 (nothing has changed). Record the number and send.
**Also stop here (nothing has changed)** if S3 in step 2.3 (tonight's run) shows anything other than `watch False` or `watch None` on the `API_ID` line: pm2 would restart the API onto a half-built `dist` while `tsc` writes it. Don't paste the build block; no steps 14–16 tonight. Record it and send `02-s1-s7.txt`.

**Then the build.** It changes the checkout only if the `dist` backup succeeded. Right after the backup it writes the old commit, the backup's folder and the pm2 id into `/root/runbook/api-rollback.txt`, which both step 14 rollback blocks read, so no rollback needs you to type anything. It writes the record only while the checkout is still on the old code, so a second paste after the checkout keeps the first record; and it checks nothing out without a record.

```bash
API_ID=<<API_ID>>
. /root/runbook/redact.sh && cd /root/server-skyproperty && STAMP=$(date -u +%Y%m%d-%H%M%S) && {
echo "== before $(date -u +%FT%TZ)"; echo "old HEAD SHA: $(git rev-parse HEAD)"; git rev-parse --abbrev-ref HEAD; git status --short
if cp -a dist /root/runbook/api-dist-before-$STAMP; then
  echo "dist backup: /root/runbook/api-dist-before-$STAMP"
  [ "$(git rev-parse HEAD)" = dd51458e0684c989991869517e8857438b297c97 ] || printf 'OLD_SHA=%s\nBACKUP=%s\nAPI_ID=%s\n' "$(git rev-parse HEAD)" "/root/runbook/api-dist-before-$STAMP" "$API_ID" > /root/runbook/api-rollback.txt
  echo "rollback record:"; cat /root/runbook/api-rollback.txt
  [ -s /root/runbook/api-rollback.txt ] && git bundle verify /root/runbook/tier1-live.bundle && git fetch /root/runbook/tier1-live.bundle release/tier1-live && git rev-parse FETCH_HEAD  && git checkout --detach dd51458e0684c989991869517e8857438b297c97 && git log -1 --format='%H %s'
  echo "HEAD now: $(git rev-parse HEAD)"
  if [ "$(git rev-parse HEAD)" = dd51458e0684c989991869517e8857438b297c97 ]; then
    npm run build 2>&1 | tail -5; echo "build exit: ${PIPESTATUS[0]}"
    echo "S1 fix in dist: $(grep -c runJobNowForCompany dist/services/jobs/runner.js)  S4 fix in dist: $(grep -c verifyTokenAndLoadActiveUser dist/middlewares/auth.js)"
  else echo "BUILD SKIPPED: HEAD is not dd51458"; fi
else rm -rf /root/runbook/api-dist-before-$STAMP; echo "BACKUP FAILED: nothing changed (partial copy removed)"; fi
} 2>&1 | redact | tee /root/runbook/14-api-build.txt
```

**Expected:**
```
== before 2026-11-...
old HEAD SHA: aebf690100b716d078c4fd045b37c4bf3ba86960
main
dist backup: /root/runbook/api-dist-before-2026...
rollback record:
OLD_SHA=aebf690100b716d078c4fd045b37c4bf3ba86960
BACKUP=/root/runbook/api-dist-before-2026...
API_ID=14                                         [your API_ID]
The bundle contains this ref: ... refs/heads/release/tier1-live
The bundle requires this ref: aebf690100b716d078c4fd045b37c4bf3ba86960
... is okay
dd51458e0684c989991869517e8857438b297c97
HEAD is now at dd51458 ...
dd51458e0684c989991869517e8857438b297c97 fix(S4): optionalAuth applies the blacklist and active-user checks
HEAD now: dd51458e0684c989991869517e8857438b297c97
> tsc && tsc-alias
build exit: 0
S1 fix in dist: 2  S4 fix in dist: 3          [any number 1 or more]
```

**Record:** old HEAD SHA (40 characters, from `old HEAD SHA:`) ______ old branch ______ (for me; the rollback blocks read them from `api-rollback.txt`)

**ABORT, nothing to roll back,** if it prints `BACKUP FAILED: nothing changed (partial copy removed)`: stop step 14 (and steps 15 and 16). Send me `14-api-build.txt`.

**ABORT and roll back the files (no restart needed; users never saw anything)** if: the bundle says `error: Repository lacks these prerequisite commits`, or `HEAD now:` isn't `dd51458e0684c989991869517e8857438b297c97`, or `BUILD SKIPPED` appears, or `build exit` is not 0, or either fix count is 0:
```bash
F=/root/runbook/api-rollback.txt; OLD_SHA=$(sed -n 's/^OLD_SHA=//p' $F 2>/dev/null); BK=$(sed -n 's/^BACKUP=//p' $F 2>/dev/null)
if ! printf '%s' "$OLD_SHA" | grep -qxE '[0-9a-f]{40}' || [ ! -f "$BK/index.js" ]; then echo "NO USABLE ROLLBACK RECORD: nothing was touched. Send me 14-api-build.txt. Backups that exist:"; ls -d /root/runbook/api-dist-before-* 2>/dev/null
else cd /root/server-skyproperty && git checkout "$OLD_SHA" && rm -rf dist && cp -a "$BK" dist && echo "files rolled back to: $(git rev-parse HEAD)"; fi 2>&1 | tee /root/runbook/14-rollback.txt
```
**Expected:** `files rolled back to: aebf690100b716d078c4fd045b37c4bf3ba86960`. **`NO USABLE ROLLBACK RECORD`** → the build block stopped before it changed anything (the record is written right after the backup and before the checkout). Touch nothing more; send me `14-api-build.txt` and `14-rollback.txt`.
**After this abort: no step 15 or 16 tonight.** Go to step 17.

### 14.3 Droplet: restart **by id**, prove the public process restarted

```bash
API_ID=<<API_ID>>
. /root/runbook/redact.sh && { echo "uptime before: $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"
  echo "restart at $(date -u +%FT%TZ)"; pm2 restart $API_ID; sleep 15
  pm2 jlist | python3 -c 'import json,sys,datetime;[print("pm2",p["pm_id"],p["name"],p["pm2_env"]["status"],"started",datetime.datetime.fromtimestamp(p["pm2_env"]["pm_uptime"]/1000,datetime.timezone.utc).isoformat(),p["pm2_env"].get("pm_cwd")) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$API_ID"'"]'
  for i in 1 2 3; do echo "uptime after ($i): $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"; sleep 10; done
  pm2 logs $API_ID --lines 30 --nostream 2>&1 | grep -iE "error|Server running" | tail -10
} 2>&1 | redact | tee /root/runbook/14-api-restart.txt
```

**Expected:** `uptime before` large (thousands or more; about 86 400 if the API was last restarted by step 10S.3 the night before); the pm2 line `online`, started at the restart time, cwd `/root/server-skyproperty`; every `uptime after` below 60 and growing; `Server running on port …` in the log; no new errors.

**The pre-made reading of the uptime (this is the proof that the right process restarted):**
- `uptime after` below 60 → **the public API restarted.** Go to step 15 (or 16).
- `uptime after` still large → **you restarted a process that doesn't serve the public API.** Don't restart anything else. Roll back (below) and send me `14-api-restart.txt`, `03-1-host-map.txt`.
- `uptime after` empty / `502` / `error code: 52x` on all three → the API isn't coming up. Roll back now.

### Rollback for step 14 (also in the last section)
It reads `/root/runbook/api-rollback.txt` (written by 14.2) and changes nothing unless that record is complete:
```bash
F=/root/runbook/api-rollback.txt; OLD_SHA=$(sed -n 's/^OLD_SHA=//p' $F 2>/dev/null); BK=$(sed -n 's/^BACKUP=//p' $F 2>/dev/null); RID=$(sed -n 's/^API_ID=//p' $F 2>/dev/null)
if ! printf '%s' "$OLD_SHA" | grep -qxE '[0-9a-f]{40}' || [ ! -f "$BK/index.js" ] || ! printf '%s' "$RID" | grep -qxE '[0-9]+'; then echo "NO USABLE ROLLBACK RECORD: nothing was touched, nothing restarted. Send me 14-api-build.txt. Backups that exist:"; ls -d /root/runbook/api-dist-before-* 2>/dev/null
else cd /root/server-skyproperty && git checkout "$OLD_SHA" && rm -rf dist && cp -a "$BK" dist && pm2 restart "$RID" && sleep 15 && echo "rolled back to $(git rev-parse HEAD); health: $(curl -s "https://propertyapi.skynova.dev/health?t=$(date +%s)")"; fi 2>&1 | tee /root/runbook/14-rollback.txt
```
**Expected:** `rolled back to aebf690100b716d078c4fd045b37c4bf3ba86960; health: {"status":"OK",…"uptime":<below 60>…}`. **`NO USABLE ROLLBACK RECORD`** → touch nothing more on the droplet; send me `14-api-build.txt`, `14-api-restart.txt` and `14-rollback.txt`.

**Then prove the old code is back (laptop).** A's token in the terminal was logged out in step 13, and the API refuses a logged-out token on this route even before the fix, so first copy a fresh one: in the browser signed in as **Runbook Admin A**, copy `auth_token` as in 12.3, paste 12.3's `read -rs` block and the token check (`yes`), then:
```bash
{ [ "$TOKEN_A_VERIFIED" = yes ] && probe "S1-0 after rollback" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=runbook-not-an-id" | tee ~/runbook/14-rollback-check.txt; } || echo "STOP: run the token check (12.3) first; nothing was sent"
```
**Expected:** `HTTP 500` with `ObjectID` (the old code). **Anything else** → record it, touch nothing more, and send me `14-rollback-check.txt` and `14-rollback.txt`. Either way, record the time and reason.

**After any step 14 abort or rollback: no step 15 or 16 tonight.** Go to step 17. (The bake clock needs both deploys, ADR-036, and a step 15 alone would leave S2 to bake against the wrong API.)

---

## Step 15. S2: manual ship in both frontend checkouts

**CHANGES SOMETHING · 50 min · LAPTOP + DROPLET**
**What ships:** `fix/s2-proxy-image-served` = `72fd83c` + `669e23f` + `79e1274` (`79e1274439910b7b39d7e0334dbe07d30d3462b5`). Three files, no package change: no `npm ci`. Built and restarted by hand, **by pm2 id**, in **both** checkouts. **Do not use the frontend `scripts/deploy.sh`**: it pulls `main` (that would ship `04602d2` and the books pages) and restarts whatever is named `property`. **While a host builds (about 3–6 minutes), that host shows errors.** The other host is unaffected.

### 15.1 Laptop: package the exact commits and probe "before"

```bash
cd /c/dev/sukaan-wt/live-web && git rev-parse fix/s2-proxy-image-served \
 && git bundle create ~/runbook/s2-served.bundle 304e093f5478bf8a647e5ae97f2224792b096fc1..fix/s2-proxy-image-served \
 && git bundle list-heads ~/runbook/s2-served.bundle && scp ~/runbook/s2-served.bundle root@$DROPLET:/root/runbook/
```
**Expected:** `79e1274439910b7b39d7e0334dbe07d30d3462b5`, then `79e1274439910b7b39d7e0334dbe07d30d3462b5 refs/heads/fix/s2-proxy-image-served`, then scp's progress line. **ABORT** if it differs. (No `live-web` folder on this laptop: run this instead; the clone goes into `~/runbook/sweep/`, which step 17 never packs:
```bash
mkdir -p ~/runbook/sweep && git clone -q --bare https://github.com/aksitsinc/fr-skyproperty.git ~/runbook/sweep/fr.git && cd ~/runbook/sweep/fr.git && git rev-parse fix/s2-proxy-image-served \
 && git bundle create ~/runbook/s2-served.bundle 304e093f5478bf8a647e5ae97f2224792b096fc1..fix/s2-proxy-image-served \
 && git bundle list-heads ~/runbook/s2-served.bundle && scp ~/runbook/s2-served.bundle root@$DROPLET:/root/runbook/
```
Same expected lines.)

The "before" probes for S2 were taken in step 13 (`13-before.txt`).

### 15.2 Droplet: one checkout at a time — first `property.skynova.dev`

**First, the disk check, on its own** (fill `<<WEB1_DIR>>`/`<<WEB1_ID>>` from tonight's 3.1). It needs room for the `.next` backup, the new build and 2 GB to spare, so it compares with the size of `.next` (which holds a build cache, often 0.5–2 GB). Nothing changes here:

```bash
WEB_DIR=<<WEB1_DIR>>; WEB_ID=<<WEB1_ID>>; LABEL=skynova
a=$(df --output=avail -BM "$WEB_DIR" | tail -1 | tr -dc 0-9); s=$(du -sm "$WEB_DIR/.next" | cut -f1); echo "avail ${a}M, .next ${s}M"; [ "${a:-0}" -ge $(( 3 * ${s:-0} + 2048 )) ] && echo DISK-OK || echo "DISK-LOW: stop step 15"
```
**Expected:** `DISK-OK`. **Go on only if it prints `DISK-OK`.** `DISK-LOW` → stop step 15 for both hosts (nothing has changed). Record the two numbers and send.

**Then the build** (same window, so `WEB_DIR`, `WEB_ID` and `LABEL` are still set). Right after the backup it writes this host's folder, pm2 id, old commit and backup into `/root/runbook/web-<host>-rollback.txt`, which that host's rollback block reads. As in 14.2, it writes the record only while the checkout is still on the old code, and checks nothing out without one:

```bash
. /root/runbook/redact.sh && cd "$WEB_DIR" && STAMP=$(date -u +%Y%m%d-%H%M%S) && {
echo "== $LABEL before $(date -u +%FT%TZ)"; echo "old HEAD SHA: $(git rev-parse HEAD)"; git rev-parse --abbrev-ref HEAD; git status --short | grep -v '^??'
echo "BUILD_ID before: $(cat .next/BUILD_ID)"
API_HOST=$(grep -hE '^NEXT_PUBLIC_API_URL=' .env* 2>/dev/null | head -1 | sed -E 's#.*://([^/"'"'"']+).*#\1#'); echo "API host baked into the build: $API_HOST"
echo "STAMP=$STAMP"
if cp -a .next /root/runbook/web-$LABEL-next-before-$STAMP; then
  echo ".next backup: /root/runbook/web-$LABEL-next-before-$STAMP"
  [ "$(git rev-parse HEAD)" = 79e1274439910b7b39d7e0334dbe07d30d3462b5 ] || printf 'WEB_DIR=%s\nWEB_ID=%s\nOLD_SHA=%s\nBACKUP=%s\n' "$WEB_DIR" "$WEB_ID" "$(git rev-parse HEAD)" "/root/runbook/web-$LABEL-next-before-$STAMP" > /root/runbook/web-$LABEL-rollback.txt
  echo "rollback record:"; cat /root/runbook/web-$LABEL-rollback.txt
  [ -s /root/runbook/web-$LABEL-rollback.txt ] && git bundle verify /root/runbook/s2-served.bundle && git fetch /root/runbook/s2-served.bundle fix/s2-proxy-image-served && git rev-parse FETCH_HEAD \
   && git checkout --detach 79e1274439910b7b39d7e0334dbe07d30d3462b5 && git log -1 --format='%H %s'
  echo "HEAD now: $(git rev-parse HEAD)"
  if [ "$(git rev-parse HEAD)" = 79e1274439910b7b39d7e0334dbe07d30d3462b5 ]; then
    echo "build start $(date -u +%FT%TZ)"; npm run build 2>&1 | tail -12; echo "build exit: ${PIPESTATUS[0]}"
    echo "BUILD_ID after: $(cat .next/BUILD_ID)"
    echo "files naming the API host: $(grep -rl --include=*.js "$API_HOST" .next 2>/dev/null | wc -l)"
    echo "files naming localhost:4000: before $(grep -rl --include=*.js 'localhost:4000' /root/runbook/web-$LABEL-next-before-$STAMP 2>/dev/null | wc -l)  after $(grep -rl --include=*.js 'localhost:4000' .next 2>/dev/null | wc -l)"
  else echo "BUILD SKIPPED: HEAD is not 79e1274 (nothing was built; .next is unchanged)"; fi
else rm -rf /root/runbook/web-$LABEL-next-before-$STAMP; echo "BACKUP FAILED: nothing changed (partial copy removed)"; fi
} 2>&1 | redact | tee /root/runbook/15-$LABEL-build.txt
```

**Expected:**
```
== skynova before ...
old HEAD SHA: 72fd83c52b6851e8b017ca55e8bcee586eb16c57      [or 304e093…]
main                                           [or HEAD]
BUILD_ID before: _ZO6CghszFE63Bd4A1NBL
API host baked into the build: propertyapi.skynova.dev
STAMP=2026...
.next backup: /root/runbook/web-skynova-next-before-2026...
rollback record:
WEB_DIR=/root/...            [your WEB1_DIR]
WEB_ID=..                    [your WEB1_ID]
OLD_SHA=72fd83c52b6851e8b017ca55e8bcee586eb16c57      [or 304e093…]
BACKUP=/root/runbook/web-skynova-next-before-2026...
... is okay
79e1274439910b7b39d7e0334dbe07d30d3462b5
HEAD is now at 79e1274 fix(S2): /api/proxy-image needs a login and an exact host allowlist
HEAD now: 79e1274439910b7b39d7e0334dbe07d30d3462b5
build start ...
  ✓ Compiled successfully ... Route (app) ... ƒ /api/proxy-image ...
build exit: 0
BUILD_ID after: <a new id, different from before>
files naming the API host: 5                                  [1 or more]
files naming localhost:4000: before 1  after 1                [after must not be greater than before]
```

**ABORT, nothing to roll back,** if it prints `BACKUP FAILED: nothing changed (partial copy removed)`: stop step 15 for both hosts (don't do the second checkout). Send me `15-skynova-build.txt` (on the second host, `15-elitews-build.txt`).

**ABORT before the restart (the restart hasn't happened, but this host may already be serving errors because `.next` was rebuilt), and roll back this checkout immediately** if any of: a bundle error, `HEAD now:` isn't `79e1274439910b7b39d7e0334dbe07d30d3462b5`, `BUILD SKIPPED`, `build exit` not 0, `BUILD_ID after` equals before, "files naming the API host" is 0, or the `localhost:4000` **after** number is greater than its **before** number (the code keeps `localhost:4000` as a fallback, so the same number before and after is fine).

**The step 15 rollback** (one pre-filled block per host; paste the one for the host you are rolling back, in any droplet window). It reads that host's `/root/runbook/web-<host>-rollback.txt`, written by the build block, and changes nothing unless the record is complete.

**skynova:**
```bash
LABEL=skynova
F=/root/runbook/web-$LABEL-rollback.txt; D=$(sed -n 's/^WEB_DIR=//p' $F 2>/dev/null); I=$(sed -n 's/^WEB_ID=//p' $F 2>/dev/null); O=$(sed -n 's/^OLD_SHA=//p' $F 2>/dev/null); BK=$(sed -n 's/^BACKUP=//p' $F 2>/dev/null)
if [ ! -d "$D" ] || ! printf '%s' "$I" | grep -qxE '[0-9]+' || ! printf '%s' "$O" | grep -qxE '[0-9a-f]{40}' || [ ! -f "$BK/BUILD_ID" ]; then echo "NO USABLE ROLLBACK RECORD for $LABEL: nothing was touched. Backups that exist:"; ls -d /root/runbook/web-$LABEL-next-before-* 2>/dev/null
else cd "$D" && git checkout "$O" && rm -rf .next && cp -a "$BK" .next && pm2 restart "$I" && echo "rolled back $LABEL to $(git rev-parse HEAD), BUILD_ID $(cat .next/BUILD_ID)"; fi 2>&1 | tee /root/runbook/15-$LABEL-rollback.txt
```
**elitews:**
```bash
LABEL=elitews
F=/root/runbook/web-$LABEL-rollback.txt; D=$(sed -n 's/^WEB_DIR=//p' $F 2>/dev/null); I=$(sed -n 's/^WEB_ID=//p' $F 2>/dev/null); O=$(sed -n 's/^OLD_SHA=//p' $F 2>/dev/null); BK=$(sed -n 's/^BACKUP=//p' $F 2>/dev/null)
if [ ! -d "$D" ] || ! printf '%s' "$I" | grep -qxE '[0-9]+' || ! printf '%s' "$O" | grep -qxE '[0-9a-f]{40}' || [ ! -f "$BK/BUILD_ID" ]; then echo "NO USABLE ROLLBACK RECORD for $LABEL: nothing was touched. Backups that exist:"; ls -d /root/runbook/web-$LABEL-next-before-* 2>/dev/null
else cd "$D" && git checkout "$O" && rm -rf .next && cp -a "$BK" .next && pm2 restart "$I" && echo "rolled back $LABEL to $(git rev-parse HEAD), BUILD_ID $(cat .next/BUILD_ID)"; fi 2>&1 | tee /root/runbook/15-$LABEL-rollback.txt
```
**Expected:** `rolled back skynova to 72fd83c…` (or `304e093…`), with the BUILD_ID from before (`elitews` likewise). **`NO USABLE ROLLBACK RECORD`** → the build block stopped before the checkout (the record is written right after the backup), so this host's code and `.next` were not touched by it; touch nothing more and send me the `15-…-build.txt` and `15-…-rollback.txt` files. After a rollback, do **not** do the second checkout. Send me `15-skynova-build.txt` (on the second host, `15-elitews-build.txt`) and the rollback file.

Otherwise, restart this host by id:

```bash
. /root/runbook/redact.sh && { echo "restart $LABEL at $(date -u +%FT%TZ)"; pm2 restart $WEB_ID; sleep 20
  pm2 jlist | python3 -c 'import json,sys;[print("pm2",p["pm_id"],p["name"],p["pm2_env"]["status"],p["pm2_env"].get("restart_time"),p["pm2_env"].get("pm_cwd")) for p in json.load(sys.stdin) if str(p["pm_id"])=="'"$WEB_ID"'"]'
  pm2 logs $WEB_ID --lines 15 --nostream 2>&1 | tail -8
} 2>&1 | redact | tee /root/runbook/15-$LABEL-restart.txt
```
**Expected:** the pm2 line `online`, cwd = `WEB_DIR`; log shows `Ready in …` / `started server on …`.

**Laptop, immediately:**
```bash
{ probe "S2-0 skynova after" https://property.skynova.dev/api/proxy-image
  probe "S2-0 origin after" --resolve property.skynova.dev:443:188.166.79.112 https://property.skynova.dev/api/proxy-image
  echo "buildId: $(curl -sL https://property.skynova.dev/auth/sign-in | grep -oE '\\"b\\":\\"[A-Za-z0-9_-]+' | head -1)"; } | tee ~/runbook/15-skynova-after.txt
```
**Expected:** both `{"error":"Authentication required"}` `HTTP 401`, and the buildId is the new `BUILD_ID after`. Then in the browser open https://property.skynova.dev, sign in **as Runbook Admin A** (not your platform admin and not a client's login: step 16 copies its token from this browser), and see the dashboard (empty, which is right for a test Company).
**If either shows `HTTP 000`, `502`, `503` or `52x`:** wait 60 s and run the same laptop block once more. Same again → treat it as "the page won't load" (next line).
**If either still says 400 / `URL parameter is required`, or the page won't load:** roll back this checkout ("The step 15 rollback" above, the **skynova** block), do not do the second checkout, send me the files.

### 15.3 Droplet: the second checkout — `property.elitews.so`

**First, this disk check** (fill `<<WEB2_DIR>>`/`<<WEB2_ID>>` from tonight's 3.1). It sets this host's `WEB_DIR`, `WEB_ID` and `LABEL=elitews` for the blocks after it. Nothing changes here:

```bash
WEB_DIR=<<WEB2_DIR>>; WEB_ID=<<WEB2_ID>>; LABEL=elitews
a=$(df --output=avail -BM "$WEB_DIR" | tail -1 | tr -dc 0-9); s=$(du -sm "$WEB_DIR/.next" | cut -f1); echo "avail ${a}M, .next ${s}M"; [ "${a:-0}" -ge $(( 3 * ${s:-0} + 2048 )) ] && echo DISK-OK || echo "DISK-LOW: stop step 15"
```
**Expected:** `DISK-OK`. `DISK-LOW` → don't build this host. skynova is already on the fix: leave it there, record the numbers and send (S2 then counts as not shipped, as in the last paragraph of this step).

**Then, in the same window, 15.2's build block and 15.2's restart block, unchanged** (they use the `WEB_DIR`, `WEB_ID` and `LABEL` this disk check just set). Same expected values, except `== elitews before`, `BUILD_ID before: TgZOoF5LI5F3YP-ZZDjDO` and `web-elitews-…` names. Same abort rules. To roll back this host, use the **elitews** rollback block in 15.2.

**Laptop:**
```bash
{ probe "S2-0 elitews after" https://property.elitews.so/api/proxy-image
  echo "buildId: $(curl -sL https://property.elitews.so/auth/sign-in | grep -oE '\\"b\\":\\"[A-Za-z0-9_-]+' | head -1)"; } | tee ~/runbook/15-elitews-after.txt
```
**Expected:** `HTTP 401`, the new buildId; and https://property.elitews.so signs in **as Runbook Admin A** and loads. `HTTP 000`, `502`, `503` or `52x` → wait 60 s, run it once more; same again → roll back this checkout (the **elitews** rollback block in 15.2).

**If the second checkout fails and you roll it back:** S2 is live on one host only, and S2 counts as not shipped (ADR-036). Leave the first host on the fix (it is correct code); record it and send.

**Record:** skynova: old HEAD SHA ______ new BUILD_ID ______ · elitews: old HEAD SHA ______ new BUILD_ID ______ (the rollback blocks read the rest from the `web-*-rollback.txt` files)

---

## Step 16. After-probes: the observed refusals that start the bake clock

**CHANGES SOMETHING (test Companies A/B only: a job run and one logged-out token; no client data) · 15 min · LAPTOP + browser**

If this is a new Git Bash window, re-run block 1.2 and 13.1 first (13.1 must end with `COMPANY_B verified`).

In the browser, signed in as **Runbook Admin A** on property.skynova.dev (if you have signed in as anyone else since step 13, sign out and sign in as Runbook Admin A now), copy the **new** `auth_token` as in 12.3, then:

```bash
TOKEN_A_VERIFIED=no; read -rs TOKEN_A && echo "token length: ${#TOKEN_A}"
```
Then the token check (the same block as in 12.3):

```bash
TOKEN_A_VERIFIED=no; n=$(curl -s -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/profile" | grep -o '"companyName":"ZZ RUNBOOK TEST A"' | wc -l); [ "$n" -ge 1 ] && TOKEN_A_VERIFIED=yes; echo "token belongs to ZZ RUNBOOK TEST A: $TOKEN_A_VERIFIED"
```

**Expected:** `token belongs to ZZ RUNBOOK TEST A: yes`. **`no` →** sign out, sign in as **Runbook Admin A**, copy the token again, and paste both blocks again. **Why this matters:** after the fix, both S1 probes run the invoice job **at once on the Company the token belongs to**. With a client's token they would invoice that client's tenants tonight. The block below refuses to send anything without `yes`.

`<<SPACES_HOST>>` is the same value you used in 13.2 (the rule is written there).

```bash
SPACES_HOST=<<SPACES_HOST>>
{ [ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ]; } || echo "STOP: run 13.1 and the token check first; nothing was sent"
[ "$COMPANY_B_VERIFIED" = yes ] && [ "$TOKEN_A_VERIFIED" = yes ] && {
probe "S1-0 after" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=runbook-not-an-id"
probe "S1a after (another Company's id)" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/run/auto-generate-invoices?companyId=$COMPANY_B"
probe "S1b after (jobs list)" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/admin/automation/jobs"
for H in https://property.skynova.dev https://property.elitews.so; do
  probe "S2-0 $H after" "$H/api/proxy-image"
  probe "S2a $H after (url, no cookies)" "$H/api/proxy-image?url=https%3A%2F%2F$SPACES_HOST%2Frunbook-probe.png"
done
probe "S2-0 origin after" --resolve property.skynova.dev:443:188.166.79.112 "https://property.skynova.dev/api/proxy-image"
probe "S2a origin after" --resolve property.skynova.dev:443:188.166.79.112 "https://property.skynova.dev/api/proxy-image?url=https%3A%2F%2F$SPACES_HOST%2Frunbook-probe.png"
probe "S4b fresh token" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/check"
probe "S4 logout" -X POST -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/logout"
probe "S4a logged-out token" -H "Authorization: Bearer $TOKEN_A" "$API/api/v1/auth/check"
probe "API health" "$API/health?t=$(date +%s)"
} 2>&1 | tee ~/runbook/16-after.txt
```

**Expected AFTER (the refusals):**

| Probe | Expected now | Meaning if not |
|---|---|---|
| S1-0 | `HTTP 200`, `"success":true`, `"companiesProcessed":0` | Still 500/`ObjectID` → the old API code is serving. Bake clock not started. Re-check 14.3's uptime; send |
| **S1a** | `HTTP 200`, `"companiesProcessed":0` (it ignored B and ran on A, which has auto-invoices off) | `1` → still acting on B. Same as above |
| S1b | `HTTP 200`; the `auto-generate-invoices` entry's `lastRun.errors` is `[]`; no string `company <id>:` anywhere | — |
| S2-0 (×3) | `{"error":"Authentication required"}` `HTTP 401` | 400 → old web code on that path |
| **S2a (×3)** | `HTTP 401` | — |
| any S2 line | `HTTP 000`, `502`, `503` or `52x` | Wait 60 s and run the whole block once more (copy a fresh token first, then paste the `read -rs` block and the token check: the block logged the old one out). Same again → treat that host as "page won't load": roll it back (step 15 rollback) and send |
| S4b | `"authenticated":true` | — |
| **S4a** | `"authenticated":false` | `true` → S4 not live |
| health | `"status":"OK"` | — |

**Then, in the browser, still signed in as A, open each of these in the address bar** (S2b and S2c; logged-in checks):
- `https://property.skynova.dev/api/proxy-image?url=https://digitaloceanspaces.com.evil.com/x.png` → expect `{"error":...}` with status **403** (F12 → Network shows the status).
- `https://property.skynova.dev/api/proxy-image?url=http://169.254.169.254/` → expect **403**.
- S2c: open the platform Companies list as global admin in another browser profile, right-click any Company logo → **Copy image address**; then, as A, open `https://property.skynova.dev/api/proxy-image?url=<paste>` → expect the logo image (200). If no Company has a logo, record "S2c skipped: no logo". Not the image (403, 415 or 404) → record "S2c: <status>". This doesn't stop the bake clock; send it.
Repeat the first two on `https://property.elitews.so` (sign in there as A first).

**The bake clock (pre-made rule, ADR-036):** it starts at the **latest** of the times printed on the `S1a after`, the three `S2a … after`, and the `S4a logged-out token` lines (later than ADR-036's "first", deliberately), **provided all five showed the expected value, and the **last** S1a line in `13-before.txt` (the retry, if you made one) showed `"companiesProcessed":1`**. If any of that is not so, the clock has not started; record which.

**Record in `docs/plans/TIER-1-bake-log.md`** (or send me the files and I fill it): §0 rows, §1 from `13-before.txt`, §2 from `14-api-*.txt` and `15-*.txt`, §3 from `16-after.txt`, and **Bake clock start = ______ UTC**.

**Afterwards (not tonight):** the three daily bake checks in the bake log §4 (three working days). The two test Companies stay; they are the probe accounts for those checks and for every later deploy.

---

## Step 17. Send me these outputs

**READ-ONLY · 5 min · LAPTOP**

**On night 1 you send what Parts A and B produced; on night 2 you run this step again and send everything.** On night 2, `night1/` folders hold night 1's copies; they are included.

### 17.1 Copy the droplet's outputs to the laptop (backups and bundles stay on the droplet)

**If you log in as root** (the usual case):

```bash
mkdir -p ~/runbook/droplet && ssh root@$DROPLET "tar czf - -C /root --exclude='runbook/*-before-*' --exclude='runbook/*.bundle' --exclude='runbook/redact.sh' runbook" | tar xzf - -C ~/runbook/droplet
echo "backups copied by mistake (must be 0): $(ls ~/runbook/droplet/runbook | grep -cE 'before|bundle')"
```

**If you log in as a sudo user** (step 1.4): first, on the droplet after `sudo -i`, with `<<LOGIN>>` your user name:
```bash
tar czf /tmp/runbook-droplet.tgz -C /root --exclude='runbook/*-before-*' --exclude='runbook/*.bundle' --exclude='runbook/redact.sh' runbook && chown <<LOGIN>> /tmp/runbook-droplet.tgz && chmod 600 /tmp/runbook-droplet.tgz && echo "packed"
```
then on the laptop:
```bash
mkdir -p ~/runbook/droplet && scp <<LOGIN>>@$DROPLET:/tmp/runbook-droplet.tgz ~/runbook/droplet.tgz && tar xzf ~/runbook/droplet.tgz -C ~/runbook/droplet && rm ~/runbook/droplet.tgz && ssh <<LOGIN>>@$DROPLET 'rm /tmp/runbook-droplet.tgz'
echo "backups copied by mistake (must be 0): $(ls ~/runbook/droplet/runbook | grep -cE 'before|bundle')"
```

**Expected:** `backups copied by mistake (must be 0): 0`.
**Bad:** a number above 0 → run `rm -rf ~/runbook/droplet/runbook/*-before-* ~/runbook/droplet/runbook/*.bundle`, then go on to 17.2. The backups (including the `.env` backup, which holds every server secret) never leave the droplet; it keeps them for rollback. (Git Bash has no `rsync`, so the copy goes through `tar` over `ssh`.)

### 17.2 Pack, and prove the package holds no clone and no password (LAPTOP)

The package leaves out `~/runbook/sweep/` (the mirrors of both repositories, and any clone made in 14.1 or 15.1: they hold the leaked credentials' history), `~/runbook/after-tier2/` (customer phone numbers, if that procedure has ever been run), every `*.git` folder, every `*.bundle`, and `redact.sh` (its self-test contains dummy `user:password@` samples that would trip the check). Then it reads every file in the package and **counts** `user:password@` strings without printing any of them. A masked `user:***@` (step 10S.2's style) doesn't count.

```bash
T=~/runbook-$(date +%Y%m%d-%H%M).tgz; UPW='[A-Za-z][A-Za-z0-9+.-]*://[^:/@[:space:]"<>]+:[^@[:space:]"<>]+@'
cd ~ && tar czf "$T" --exclude='runbook/sweep' --exclude='runbook/after-tier2' --exclude='*.git' --exclude='*.bundle' --exclude='redact.sh' runbook && ls -la "$T" && {
echo "clone or bundle files in the package (must be 0): $(tar tzf "$T" | grep -cE '(^|/)sweep(/|$)|\.git(/|$)|\.bundle$')"
echo "user:password@ strings in the package (must be 0): $(tar xzf "$T" -O 2>/dev/null | grep -aoE "$UPW" | grep -cvE ':\*\*\*@$')"
}
```

**Expected:** one `runbook-2026….tgz` line, then `clone or bundle files in the package (must be 0): 0` and `user:password@ strings in the package (must be 0): 0`. Send that `.tgz`.
**Bad: either number above 0 → don't send the package.** Paste this, in the same window. It prints **file names only**, then deletes the package:
```bash
tar tzf "$T" | grep -v '/$' | while IFS= read -r f; do tar xzf "$T" -O "$f" 2>/dev/null | grep -aoE "$UPW" | grep -qvE ':\*\*\*@$' && echo "HAS A user:password@ STRING: $f"; done; tar tzf "$T" | grep -E '(^|/)sweep(/|$)|\.git(/|$)|\.bundle$' | sed 's/^/CLONE OR BUNDLE: /' | head -20; rm -f "$T" && echo "package deleted"
```
Send me only the two numbers and the names it printed. Don't open those files.

**Send me the `.tgz`, plus your filled "Record" lines. In particular:**

0. **At the top:** step 7's two login lines (demo logins, and the seed's global admin login `global@gmail.com`), and `n2-0-demo-off.txt` (N2.0, with its ROLLBACK-IDS line) once N2.0 has run, plus `n2-0-rollback.txt` if the N2.0 rollback was ever run.
1. `02-s1-s7.txt` — S1–S7 (round 2 Q1).
2. `03-1-host-map.txt`, `03-1-nginx-raw.txt`, `03-2-api-commit.txt`, `03-3-builds.txt` — the three undetermined facts. `03-5-untracked.txt` — untracked secret-shaped files in the deployed tree.
3. `03-4-database.txt` — which database is production (R3-4), and the DIFFERENT/SHARED/ABORT result per leaked cluster.
4. `04-bucket-prod.txt`, `04-bucket-known.txt` — and whether you closed any listing, and when.
5. `05-1-access.txt`, `05-2-left.txt`, `05-3-sweep.txt` (and `05-3-gitleaks.txt` if run), plus the audit-log tables and its oldest date.
6. Step 6 and 11 records per cluster: tier, oldest log date, unrecognised IPs (successful / failed), `0.0.0.0/0` present, rotation time. The screenshots `06-access-before-*.png`, with the Username column cropped out (6.4 item 5).
7. `07-scheduler.txt` — **without** the label-to-name list.
8. `08-*`, `09-workflows.txt`.
9. `10-*.txt` (SHARED path only), `13-before.txt`, `14-api-build.txt`, `14-api-restart.txt`, `15-*-build.txt`, `15-*-restart.txt`, `15-*-after.txt`, `16-after.txt`, and the bake clock start time.
10. Your answers to the four things the server can't tell (round 2 Q1): **why the deploy SSH login has failed since 2026-10-06 (key rotated on purpose, or lost?), and who holds root; is anything served from Vercel (give your pre-flight Record line, P1–P4, and for a "don't know (other project ____)" say what that project is; if you didn't do the pre-flight, say so); does the client believe invoicing and reminders run automatically, and does anyone have a script or bookmark that passes `?companyId=`; is `skynova.dev` still used for anything besides these hostnames.**

**Never send:** any password, the `auth_token`, the `.env` backup, usernames from 6.2, the label-to-Company-name list, or (after Tier 2) the `refused-*.txt`, `approved-*.txt` and `overpay-*.txt` outputs (the first two hold customer phone numbers).

---

## If something goes wrong: rollback per changing step

| Step | Undo | How you know it worked |
|---|---|---|
| 4.3 Closed bucket listing | DO panel → bucket → Settings → File Listing → Public. (Only if something you rely on needs anonymous listing; nothing in the code does) | `bucketcheck` shows 200 again |
| 13 / 16 Probes | Nothing to undo: test data only (B's settings row and "last run" time; one logged-out token for A) | — |
| 7 Temporary user / IP entry | Nothing: Atlas deletes both after 6 hours. To remove sooner: Database Users → `runbook-ro` → Delete; IP Access List → your entry → Delete | They are gone from the lists |
| N2.0 Demo logins off | Only if a demo login turns out to be needed: **"The N2.0 rollback"** blocks, below this table. Re-enabling puts the repo's password back in use, so it waits for daylight | `modifiedCount` equals the number of ids |
| 8 Deleted branches | `cd "/c/dev/sukaan property/Backend" && git push origin b795bf77206ca4d81bfca1928ec7eff9a1242fa3:refs/heads/spike/p0-step3-property 410ff9dbe06c7777b64dc9fa665c6f82e1bbe089:refs/heads/spike/p0-step4-address` | `git ls-remote origin 'refs/heads/spike/p0-step*'` lists them again |
| 9 Disabled workflows | `gh workflow enable "Deploy server to DigitalOcean" -R aksitsinc/server-skyproperty` (same for the other three). Don't, until the cutover plan says so | `gh workflow list --all` shows `active` |
| 10 DIFFERENT path | Nobody legitimate should use the old user. If something of yours broke: re-run step 6.4 for that user, record the failing IP and the time, and send it to me. **Leave it broken until daylight. Don't restore the old password**; it is public to everyone who ever had the repo | You have recorded the IP and time and sent them |
| 10 SHARED path, before 10S.4 | The **10S rollback block** (step 10S.3, unchanged; it reads the backup's name from `/root/runbook/env-rotation-backup.txt`) | `/health` OK, uptime < 60, dashboard loads |
| 10 SHARED path, after 10S.4 (the new user fails later) | Atlas → `sukaan-app-2026-11` → Edit → Edit Password → Autogenerate → Copy → Update; then re-run 10S.2 and 10S.3 with it | `/health` OK, dashboard loads |
| 12 Test Companies | Leave them: they are needed for the bake checks. To switch them off later: global Companies → the Company → toggle status off | — |
| 14 API hot-fix | "Rollback for step 14" block (end of step 14), unchanged. It reads `/root/runbook/api-rollback.txt` and touches nothing unless the old commit, the backup (with its `index.js`) and the pm2 id are all there; otherwise it prints `NO USABLE ROLLBACK RECORD`. Then the pre-filled "S1-0 after rollback" check. **No step 15 or 16 tonight** | `rolled back to aebf690…`, `/health` uptime < 60 and `"status":"OK"`; `14-rollback-check.txt` shows 500/`ObjectID`. Record time and reason in bake log §5 |
| 15 Web (each host) | That host's pre-filled block in "The step 15 rollback" (15.2), unchanged, in any droplet window. It reads `/root/runbook/web-<host>-rollback.txt` and touches nothing unless the record is complete (no rebuild needed) | That host's `/api/proxy-image` gives 400 again and its buildId is the old one; the site signs in |
| T2.6 Manual payment (after Tier 2) | Wrong notes, wrong amount or wrong invoice → **"T2.6 undo"**: on the payment's page, **Cancel payment** with the reason `WAAFI-REFUSED entered wrongly, re-entered`, then record it again (T2.6 steps 1–5). At most twice; a second failure → cancel that one too and send me the block. If **Cancel payment** shows an error → stop and send | The payment shows **Cancelled**; T2.3 shows `handled already: no` before the re-entry, and `YES, <WaafiPay's amount>` with no `ON ANOTHER INVOICE` after it |
| T4.4 A2 Cancelled duplicate (after Tier 2) | None: a cancel can't be undone. If you cancelled the **system's** payment (the receipt after `| system receipt`) instead of the manual one → stop; send me both receipt numbers from your T4.5 line. Don't record anything new | T4.3 shows the row gone from `RECORDED TWICE`. **Financial → Payments**: the manual receipt is Cancelled and the system receipt is not |

### The N2.0 rollback (daylight only, and only if a demo login turns out to be needed)

**CHANGES SOMETHING (sets `isActive: true` on the ids N2.0 printed, and nothing else) · LAPTOP + Atlas web.**

1. Do **N2.0.1** again, unchanged (user `runbook-demo-off`, role `readWrite` on `<<APP DB from 3.4>>`, collection `User`, Temporary User 6 hours, and item 7 if needed).
2. Read the password without showing it (paste the `runbook-demo-off` password):
   ```bash
   read -rs DEMO_OFF_PW && echo "password length: ${#DEMO_OFF_PW}"
   ```
   **Expected:** a number above 0.
3. Replace `<<APP HOST from 3.4>>` and `<<APP DB from 3.4>>` as in N2.0.3, and `<<ROLLBACK-IDS list>>` with the whole `[...]` list that follows `ROLLBACK-IDS ` in `n2-0-demo-off.txt` (the square brackets and the quotes included), then paste:
   ```bash
   mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?appName=runbook-demo-off" --username runbook-demo-off --password "$DEMO_OFF_PW" --quiet --eval 'const ids=<<ROLLBACK-IDS list>>; print("ids: " + ids.length); printjson(db.User.updateMany({_id:{$in:ids.map((h)=>ObjectId(h))}},{$set:{isActive:true}}))' 2>&1 | tee ~/runbook/n2-0-rollback.txt
   ```
   **Expected:** `ids: N`, then a result whose `modifiedCount` is N. **Bad:** `bad auth : authentication failed` → run blocks 2 and 3 again; a second time → in Atlas click **Edit** on `runbook-demo-off` → **Edit Password → Autogenerate → Copy → Update User**, then blocks 2 and 3 again. `IP ... not whitelisted` → N2.0.1 item 7, then block 3 again. `not authorized` → in Atlas click **Edit** on `runbook-demo-off`, set exactly role `readWrite`, database `<<APP DB from 3.4>>`, collection `User`, **Update User**, then block 3 again. The same error a third time → go to item 4 and send me the file. `modifiedCount` below N → some were already on again; send me `n2-0-rollback.txt`. Any other error → send me the file.
4. Remove the user and clear the password, on every path: Database Users → `runbook-demo-off` → **Delete**, then:
   ```bash
   unset DEMO_OFF_PW; echo "password variable cleared"
   ```
   **Expected:** `password variable cleared`.

**General rule:** if anything happens that this document doesn't describe, stop, don't try to fix it, run `pm2 jlist | python3 -c 'import json,sys;[print(p["pm_id"],p["name"],p["pm2_env"]["status"]) for p in json.load(sys.stdin)]'` and `curl -s https://propertyapi.skynova.dev/health`, and send me those two outputs with the step number.

---

# After the Tier 2 release, not tonight: refused WaafiPay approvals

**Not part of night 1 or night 2. Use this only after Tier 2 (the M1 re-cut) is live in production, and then once a week, and whenever a customer says "I paid by WaafiPay but my invoice still shows the debt".**

**CHANGES SOMETHING (a temporary read-only database user, as in step 7.1; and, for rows D6 and D7 of the table below, one manual payment per transaction) · 20 min, plus WaafiPay's reply time · Atlas web + LAPTOP + browser**

**Why this exists.** After Tier 2, when WaafiPay reports an amount that doesn't match what the customer was asked for, or a late approval that can't be verified, the system **records no payment**. It leaves two traces instead:
- a `PostingFailure` row with operation `WAAFI_APPROVAL_REFUSED`, and
- usually, a WaafiPay transaction in status `AMOUNT_REFUSED`.

The customer may really have paid. Their invoice keeps the debt, and reminders keep running. **The system's own WaafiPay refund can't touch this money** (it needs a COMPLETED transaction). A person has to ask WaafiPay what was taken and record it by hand. This section is that person's procedure.

### T2.1 A temporary read-only user (Atlas UI)

Do step 7.1 (user `runbook-ro`, **Only read any database**, Temporary User 6 hours), and 7.2 if your laptop's IP isn't in the list.

### T2.2 Save the query (laptop)

Paste the whole block. It writes `~/runbook/after-tier2/refused-check.js`.

```bash
mkdir -p ~/runbook/after-tier2 && cat > ~/runbook/after-tier2/refused-check.js <<'EOF'
// READ-ONLY. find only. Refused WaafiPay approvals, per Company.
const MARK = "WAAFI-REFUSED ";
const hx = (id) => (id && id.toHexString ? id.toHexString() : String(id));
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "-");
const ptx = (r) => { if (!r || typeof r !== "object") return "-";
  const p = r.params || (r.mapped && r.mapped.params) || (r.webhook && (r.webhook.params || r.webhook)) || {};
  return p.transactionId != null && String(p.transactionId).trim() ? String(p.transactionId).trim() : "-"; };
const rows = db.getCollection("PostingFailure").find({ operation: "WAAFI_APPROVAL_REFUSED" }).sort({ createdAt: 1 }).toArray();
const refs = new Set(rows.map((r) => r.sourceId).filter(Boolean));
db.waafipay_transactions.find({ status: "AMOUNT_REFUSED" }, { referenceId: 1 }).forEach((t) => refs.add(t.referenceId));
const byCo = {};
for (const ref of refs) {
  const t = db.waafipay_transactions.findOne({ referenceId: ref });
  const rs = rows.filter((r) => r.sourceId === ref);
  const co = hx(t ? t.companyId : rs[0].companyId);
  (byCo[co] = byCo[co] || []).push({ ref, t, rs });
}
print("== Refused WaafiPay approvals: " + refs.size + " transaction(s) in " + Object.keys(byCo).length + " Company(ies), " + rows.length + " refusal row(s)");
for (const co of Object.keys(byCo)) {
  const c = db.Company.findOne({ _id: ObjectId(co) }, { name: 1 });
  const ws = db.company_waafipay_settings.findOne({ companyId: ObjectId(co) }, { merchantUid: 1 });
  print("\n== Company: " + (c ? c.name : "(not found) " + co));
  print("   WaafiPay merchant: this Company's own account" + (ws ? ", merchant UID " + ws.merchantUid + " (configured)" : " (NOT configured)"));
  for (const { ref, t, rs } of byCo[co]) {
    print("-- referenceId: " + ref);
    if (!t) { print("   transaction: NOT FOUND"); print("   NEXT: D8 (send me this block)"); continue; }
    const inv = db.Invoice.findOne({ _id: t.invoiceId }, { invoiceNumber: 1, balance: 1, status: 1 });
    const done = db.FinancialPayment.find({ companyId: t.companyId, isDeleted: { $ne: true }, notes: { $regex: "^" + MARK + ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)" } },
      { amount: 1, paidAt: 1, createdAt: 1, invoiceId: 1 }).toArray();
    const other = done.filter((p) => hx(p.invoiceId) !== hx(t.invoiceId));
    print("   status: " + t.status + " | asked: " + t.amount + " " + t.currency + " | customer phone: " + t.phone + " | requested: " + iso(t.createdAt));
    print("   waafiRequestId: " + (t.waafiRequestId || "-") + " | WaafiPay transactionId: " + ptx(t.rawResponse));
    print("   invoice: " + (inv ? inv.invoiceNumber + " (balance " + inv.balance + ", " + inv.status + ")" : "NOT FOUND"));
    print("   payment recorded by the system on this transaction: " + (t.financialPaymentId ? "YES" : "no"));
    print("   refusal rows: " + rs.length + (rs.length ? " | first: " + rs[0].errorName + " at " + iso(rs[0].createdAt) + " | " + rs[0].errorMessage : ""));
    print("   handled already (a payment whose notes start \"" + MARK + ref + "\"): " +
          (done.length ? "YES, " + done.map((p) => p.amount + " on " + iso(p.paidAt || p.createdAt) + (hx(p.invoiceId) === hx(t.invoiceId) ? "" : " ON ANOTHER INVOICE")).join("; ") : "no"));
    print("   NEXT: " + (other.length ? "T2.6 undo (a payment with this note is on another invoice)" : done.length ? "D0 (nothing to do)" : !inv || !ws ? "D8 (send me this block)" : "ask WaafiPay (T2.4), then the table in T2.5"));
  }
}
print("\n== done " + new Date().toISOString());
EOF
echo "saved: $(wc -l < ~/runbook/after-tier2/refused-check.js) lines"
```

**Expected:** `saved: 41 lines`. **Bad:** any other number → paste the block again. Same again → stop; send me that line.

### T2.3 Run it (laptop)

Fill the host and database from step 3.4's Record line. The password prompt is hidden; paste the `runbook-ro` password from T2.1.

```bash
mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
  --username runbook-ro --quiet --file ~/runbook/after-tier2/refused-check.js 2>&1 | tee ~/runbook/after-tier2/refused-$(date +%Y%m%d).txt
```

**Expected:** a first line `== Refused WaafiPay approvals: N transaction(s) …`. Then, for each Company, one block per transaction:

```
== Company: <name>
   WaafiPay merchant: this Company's own account, merchant UID <uid> (configured)
-- referenceId: <ref>
   status: AMOUNT_REFUSED | asked: 100 USD | customer phone: 2526XXXXXXXX | requested: 2026-12-03 09:14 UTC
   waafiRequestId: <id> | WaafiPay transactionId: <id or ->
   invoice: INV-0042 (balance 100, PENDING)
   payment recorded by the system on this transaction: no
   refusal rows: 1 | first: AMOUNT_MISMATCH at 2026-12-03 09:15 UTC | <message with the two amounts>
   handled already (a payment whose notes start "WAAFI-REFUSED <ref>"): no
   NEXT: ask WaafiPay (T2.4), then the table in T2.5
```

**`N` is 0** → nothing to do. Record "none on <date>" and stop.
**Bad (pre-filled for this step; don't paste 7.4's blocks here, they run the scheduler script):**
- `bad auth : authentication failed` → the password didn't paste. Run it again; on a second failure, in Atlas click **Edit** on `runbook-ro` → **Edit Password → Autogenerate → Copy → Update User**, and run again.
- `connection ... closed` / `IP ... not whitelisted` → do 7.2.
- `MongoServerError: not authorized` → the role isn't "Only read any database". Fix in Atlas (Edit user), run again.
- No password prompt appears, or the command exits at once with no output → run these two blocks instead. The first reads the password without showing it; the second passes it to mongosh and saves only mongosh's output:
  ```bash
  read -rs RO_PW && echo "password length: ${#RO_PW}"
  ```
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
    --username runbook-ro --password "$RO_PW" --quiet --file ~/runbook/after-tier2/refused-check.js 2>&1 | tee ~/runbook/after-tier2/refused-$(date +%Y%m%d).txt
  ```
- Any other error, or the same error a third time → stop. Record the first error line and send me only that line (the file may hold phone numbers).

**This output holds customer phone numbers and Company names. Keep it on your laptop. Never send it to me.** If a row says "send me this block", send that block with the phone number crossed out.

### T2.4 Ask WaafiPay what was actually taken (one message per transaction whose NEXT says "ask WaafiPay")

**The merchant is the Company, not Sukaan.** Each Company takes WaafiPay payments on its own WaafiPay merchant account (the block's `WaafiPay merchant:` line), and WaafiPay merchant support answers the merchant. So you don't write to WaafiPay yourself: send the message below to **that Company's admin**, with this one line above it:

> Please send the message below to WaafiPay merchant support from your WaafiPay merchant account, and forward me their reply unchanged.

Fill each `____` from that transaction's block. For **Merchant**, use the name on the block's `== Company:` line and the merchant UID on its `WaafiPay merchant:` line. Change nothing else.

> **Subject:** Please confirm a payment: reference ____
>
> Hello WaafiPay support,
>
> For the payment request below, please tell us whether money was taken from the customer, and if so the exact amount, the currency, your transaction ID and the date and time it was taken.
>
> - Merchant: ____ (the `== Company:` name), merchant UID ____
> - Our reference (referenceId): ____
> - Request ID (waafiRequestId): ____
> - Your transaction ID, if we have it (`-` means we don't): ____
> - Customer phone: ____
> - Amount we requested: ____ ____ (amount, currency)
> - Date and time of our request: ____ UTC
>
> Please reply with: **amount taken (or "nothing taken")**, **currency**, **your transaction ID**, and **the date and time it was taken**.
>
> Thank you.

**Record when sent:** referenceId ______ · sent to the Company's admin ______ on ______ · WaafiPay's reply forwarded to me on ______

### T2.5 The decision, once WaafiPay has answered (pre-made; first matching row wins)

"Taken" is the amount WaafiPay's reply states. "Asked" is the `asked:` amount in the block.

| # | The block and WaafiPay's reply | Do |
|---|---|---|
| D0 | `handled already: YES` (with no `ON ANOTHER INVOICE`) | Nothing. Record "done earlier" |
| D0b | Your T2.7 Record lines already show a payment recorded for this referenceId (with a receipt number) that you have not cancelled, but the block says `handled already: no` | **Don't record another.** The notes of that payment are wrong: do **"T2.6 undo"** on that receipt (cancel it, then record it again) |
| D1 | WaafiPay hasn't answered yet | Nothing in the system. Record "waiting on WaafiPay since ____". Run T2.3 again when they answer |
| D2 | WaafiPay says **nothing was taken** | **No system action.** Record "no money" |
| D3 | `payment recorded by the system on this transaction: YES`, and taken equals asked | Nothing: the system already recorded the right amount. Record "system payment correct" |
| D4 | `payment recorded by the system on this transaction: YES`, and taken differs from asked | **No system action.** Record both amounts and send me the block. Correcting a recorded payment isn't part of this procedure |
| D5 | The currency WaafiPay states differs from the block's currency, **or** taken is more than the invoice's `balance`, **or** the invoice says `PAID` / `CANCELLED` | **Don't record anything.** Record what WaafiPay said and send me the block |
| D6 | Taken **equals** asked (the full amount) | **Record a new manual payment at that amount** (T2.6) |
| D7 | Taken is **above 0 but different** from asked | **Record a new manual payment at the amount WaafiPay confirms** (T2.6), not the asked amount |
| D8 | Anything else (the block says `NOT FOUND` or `NOT configured`, or WaafiPay's reply doesn't state an amount or "nothing taken") | **Don't record anything.** Send me the block and WaafiPay's reply |

**Refunds happen outside the system.** This procedure never refunds. The system's WaafiPay refund can't reach this money, because the transaction isn't COMPLETED. If a customer asks for their money back, WaafiPay or the Company returns it directly, and that is a daylight business decision: send me the block, and record nothing in the system for it.

### T2.6 Record the manual payment (rows D6 and D7 only)

1. Sign in at https://property.skynova.dev as an **admin of that Company** (the Company named in the block). If you have no admin login for that Company, stop here and send me the block.
2. **Financial → Invoices.** Open the invoice whose number is in the block. Click **Record Payment** (this opens `/dashboard/admin/financial/payments/record?invoiceId=…`).
3. **Don't use the form's Waafi Pay section.** It would send a new payment request to the customer's phone.
4. Fill the manual payment fields exactly like this:

| Field | Value |
|---|---|
| Payment amount | the amount WaafiPay confirmed, exactly |
| Payment method | the first method in the list whose name contains `Waafi`; if none, the first that contains `EVC`; if none, the first that contains `Mobile`. **If none of these matches, stop and send me the block** |
| Receive into (Cash & Bank) | the same rule, applied to the account names: `Waafi`, then `EVC`, then `Mobile`. **None matches → stop and send me the block** |
| Discount | None |
| Payment month | leave what the form fills in. If it is empty, the month of the date WaafiPay says the money was taken |
| Payment date | the date WaafiPay says the money was taken |
| Payment period | leave empty |
| Notes | `WAAFI-REFUSED <referenceId> · WaafiPay txn <their transaction ID> · confirmed by WaafiPay on <date of their reply>`. It must start with `WAAFI-REFUSED `, then the referenceId exactly as in the block. That is how T2.3 knows the transaction is handled |

5. Save. The browser opens the new payment's own page. **Write down its receipt number** (T2.7) and keep this tab open. **Then run T2.3 again.** **Expected:** that referenceId now shows `handled already (…): YES, <the amount WaafiPay confirmed> on <date>`, with no `ON ANOTHER INVOICE`, and `NEXT: D0`.
6. **If it still says `no`, or the amount isn't the one WaafiPay confirmed, or it says `ON ANOTHER INVOICE`:** do "T2.6 undo" below. A payment can't be edited (the system offers only **Cancel payment**), so a wrong one is cancelled and entered again. **Never record a second payment while the first one is not cancelled.**

**T2.6 undo: cancel and re-enter (CHANGES SOMETHING; at most twice per referenceId)**
1. On the payment's page (or **Financial → Payments**, find the receipt number, open it), click **Cancel payment**. In **Reason** write `WAAFI-REFUSED entered wrongly, re-entered`. Click **Cancel payment** in the dialog. This takes the money back out of the Cash & Bank Account and reopens the invoice; the payment stays on record as Cancelled.
2. The page must now show the payment as **Cancelled**. If the dialog shows an error instead (for example, that month's books are closed), **stop**: record nothing more, cancel nothing more, and send me the block with the error text.
3. Run T2.3 again. That referenceId must show `handled already (…): no` (a cancelled payment no longer counts) and the invoice's balance as it was before your payment. Then do T2.6 steps 1–5 again, copying the referenceId from the block character by character.
4. If the second payment also fails step 5's check, cancel it the same way (1–2), and stop: record nothing more for this referenceId. Write "two tries, both cancelled: receipts ____, ____" in T2.7 and send me the block. The invoice then keeps its debt, as before you started, until I fix it in daylight.

### T2.7 What to record (one line per transaction)

**Record:** referenceId ______ · Company (its name is fine here; this line has no phone number) ______ · invoice ______ · asked ______ ______ · refusal reason (`AMOUNT_MISMATCH` / `LATE_APPROVAL_UNVERIFIED`) ______ · asked WaafiPay on ______ · WaafiPay's answer: taken ______ ______ (or "nothing taken"), their transaction ID ______, taken on ______ · decision row D__ · result: payment recorded at ______ on ______ by ______, receipt ______ (cancelled receipts, if any: ______) / "no money" / "sent to you" / "waiting on WaafiPay"

Keep these lines with the outputs. Send me the Record lines (without phone numbers) after each run that ends in D4, D5, D7 or D8, and once a month for the rest.

The temporary user deletes itself after 6 hours. To remove it sooner, see the rollback row for step 7.

---

# After the Tier 2 release, not tonight: WaafiPay overpayments

**Not part of night 1 or night 2. Use this only after Tier 2 (the M1 re-cut) is live in production, and then once a week, in the same session as T2.3, after T4.3 and any A2 cancel (the next section). Run T3 last: a manual payment that the system also recorded makes a false "excess" here, and T4 is where that is found and cancelled.**

**READ-ONLY (in the system, nothing changes; you send one message per overpayment to that Company's admin) · 10 min, plus the Company's reply time · Atlas web + LAPTOP + email**

**Why this exists.** After Tier 2, when WaafiPay takes more than the invoice still owes, the system records the whole payment anyway, because the money is already taken. The excess is recorded as extra rent on that invoice, owed to the unit's Owner (not Company income). The system leaves one trace: a `PostingFailure` row with operation `WAAFI_OVERPAYMENT`. No screen shows these rows. This section is the only place they are read.

The row's message has one of two endings, depending on the Tier 2 build that wrote it. Both start the same way and carry the amounts in the same words (`WaafiPay took <taken> for <invoice>, which owed <owed>. The payment was recorded with the excess <excess> on rent.`), and the query reads both:
- before RC5: "… on rent. Refund the excess to the tenant or settle it."
- from RC5: "… on rent. Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1."

**Don't follow the refund half of the older one, and don't read "hold it as credit" in the newer one as anything you do in the system** (see the last point below). Until the Phase 1 fix of known-bugs row 11:
- **Never click Refund WaafiPay** on that payment's page. A WaafiPay refund of part of a payment cancels the whole payment, takes the Owner's whole rent back, and books the part kept as the Company's Other Income. The Owner's rent becomes Company income.
- **The Company must not refund it from its WaafiPay merchant account either.** WaafiPay reports a refund back to the system, and the system then does the same as the button.
- **Never click Cancel payment** on it. That takes out the whole amount and reopens the invoice, although the money was taken.
- **The system has no way to hold the excess as tenant credit.** (Checked at `352e869`: no credit field on Tenant, Lease or Invoice, and nothing carries an excess to a later invoice.) So nothing is moved to a later invoice, and a later invoice is never recorded as paid with money the tenant didn't hand over.

The only settlement is outside the system: the Company gives the excess back to the tenant in cash or by a separate transfer. In the system, the payment stays as it is and the row stays listed. That is expected until Phase 1.

### T3.1 A temporary read-only user (Atlas UI)

The same as T2.1. If you are running this in the same session as T2.3, the user from T2.1 is still there: skip this.

### T3.2 Save the query (laptop)

Paste the whole block. It writes `~/runbook/after-tier2/overpay-check.js`.

```bash
mkdir -p ~/runbook/after-tier2 && cat > ~/runbook/after-tier2/overpay-check.js <<'EOF'
// READ-ONLY. find only. WaafiPay overpayment alarm rows (WAAFI_OVERPAYMENT), per Company.
const hx = (id) => (id && id.toHexString ? id.toHexString() : String(id));
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "-");
const rows = db.getCollection("PostingFailure").find({ operation: "WAAFI_OVERPAYMENT" }).sort({ createdAt: 1 }).toArray();
const byCo = {};
for (const r of rows) {
  const co = hx(r.companyId), ref = r.sourceId || "(none)";
  byCo[co] = byCo[co] || {};
  (byCo[co][ref] = byCo[co][ref] || []).push(r);
}
const nRefs = Object.values(byCo).reduce((n, m) => n + Object.keys(m).length, 0);
print("== WaafiPay overpayments: " + nRefs + " transaction(s) in " + Object.keys(byCo).length + " Company(ies), " + rows.length + " alarm row(s)");
for (const co of Object.keys(byCo)) {
  const c = db.Company.findOne({ _id: ObjectId(co) }, { name: 1 });
  print("\n== Company: " + (c ? c.name : "(not found) " + co));
  for (const ref of Object.keys(byCo[co])) {
    const rs = byCo[co][ref], m = /recorded with the excess (\d+(?:\.\d+)?) on rent\./.exec(rs[0].errorMessage || "");
    print("-- referenceId: " + ref);
    print("   alarm rows: " + rs.length + " | first: " + iso(rs[0].createdAt) + " | " + rs[0].errorMessage);
    print("   excess (from the alarm): " + (m ? m[1] : "UNREADABLE"));
    const t = db.waafipay_transactions.findOne({ referenceId: ref }, { companyId: 1, status: 1, amount: 1, currency: 1, invoiceId: 1, financialPaymentId: 1, createdAt: 1 });
    if (!t) { print("   transaction: NOT FOUND"); print("   NEXT: O1 (send me this block)"); continue; }
    const p = db.FinancialPayment.findOne(t.financialPaymentId ? { _id: t.financialPaymentId } : { companyId: t.companyId, gatewayReference: ref },
      { receiptNumber: 1, amount: 1, status: 1, isDeleted: 1, cancelledAt: 1, paidAt: 1 });
    const inv = db.Invoice.findOne({ _id: t.invoiceId }, { invoiceNumber: 1, totalAmount: 1, paidAmount: 1, balance: 1, status: 1 });
    const man = db.FinancialPayment.find({ companyId: rs[0].companyId, notes: { $regex: "^WAAFI-REFUSED " + ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)" } }, { receiptNumber: 1, isDeleted: 1 }).toArray();
    const oth = p && t.invoiceId ? db.FinancialPayment.find({ invoiceId: t.invoiceId, isDeleted: { $ne: true }, cancelledAt: null, _id: { $ne: p._id }, createdAt: { $gte: t.createdAt } }, { receiptNumber: 1, amount: 1, createdAt: 1 }).toArray() : [];
    print("   manual WAAFI-REFUSED payments for this referenceId (cancelled ones too): " + (man.length ? man.map((q) => q.receiptNumber + (q.isDeleted ? " (cancelled)" : "")).join("; ") : "none"));
    print("   other payments on this invoice since the request (live ones): " + (oth.length ? oth.map((q) => "receipt " + q.receiptNumber + " " + q.amount + " on " + iso(q.createdAt)).join("; ") : "none"));
    print("   transaction: " + t.status + " | taken: " + t.amount + " " + t.currency + " | requested: " + iso(t.createdAt));
    print("   invoice: " + (inv ? inv.invoiceNumber + " (total " + inv.totalAmount + ", paid " + inv.paidAmount + ", balance " + inv.balance + ", " + inv.status + ")" : "NOT FOUND"));
    print("   payment: " + (p ? "receipt " + p.receiptNumber + " | " + p.amount + " | " + p.status + " | paid " + iso(p.paidAt) + (p.isDeleted || p.cancelledAt ? " | CANCELLED " + iso(p.cancelledAt) : "") : "NOT FOUND"));
    const bad = [man.length ? "recorded twice: a WAAFI-REFUSED payment exists for this referenceId, the excess may not be real" : "",
      oth.length ? "other payments on the invoice since the request: the excess may be a second record" : "", !m || !inv || !p ? "not found or unreadable" : "",
      p && (p.isDeleted || p.cancelledAt) ? "payment cancelled" : "", (p && p.status === "REFUNDED") || t.status === "REFUNDED" ? "REFUNDED" : ""].filter(Boolean).join("; ");
    print("   NEXT: " + (bad ? "O1 (send me this block: " + bad + ")" : "the table in T3.4"));
  }
}
print("\n== done " + new Date().toISOString());
EOF
echo "saved: $(wc -l < ~/runbook/after-tier2/overpay-check.js) lines"
```

**Expected:** `saved: 39 lines`. **Bad:** any other number → paste the block again. Same again → stop; send me that line.

### T3.3 Run it (laptop)

Fill the host and database from step 3.4's Record line, as in T2.3. The password prompt is hidden; paste the `runbook-ro` password from T2.1.

```bash
mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
  --username runbook-ro --quiet --file ~/runbook/after-tier2/overpay-check.js 2>&1 | tee ~/runbook/after-tier2/overpay-$(date +%Y%m%d).txt
```

**Expected:** a first line `== WaafiPay overpayments: N transaction(s) …`. Then, for each Company, one block per transaction:

```
== Company: <name>
-- referenceId: <ref>
   alarm rows: 1 | first: 2026-12-03 09:15 UTC | WaafiPay took 565.40 for INV-0042, which owed 465.40. The payment was recorded with the excess 100.00 on rent. Settle the excess outside the system or hold it as credit; do not use the in-system WaafiPay refund until Phase 1.
   excess (from the alarm): 100.00
   manual WAAFI-REFUSED payments for this referenceId (cancelled ones too): none
   other payments on this invoice since the request (live ones): none
   transaction: COMPLETED | taken: 565.4 USD | requested: 2026-12-03 09:14 UTC
   invoice: INV-0042 (total 465.4, paid 565.4, balance 0, PAID)
   payment: receipt RCP-2026-00123 | 565.4 | PAID | paid 2026-12-03 09:15 UTC
   NEXT: the table in T3.4
```

A row written before RC5 ends "… on rent. Refund the excess to the tenant or settle it." instead. The `excess (from the alarm):` line reads the same number from either text. If it says `UNREADABLE`, the block goes to O1.

**`N` is 0** → nothing to do. Record "no overpayments on <date>" and stop.
**Bad:** the same three errors as T2.3, with the same fixes (`bad auth` → run again, then a new password in Atlas; `not whitelisted` → 7.2; `not authorized` → fix the role). If no password prompt appears, run these two blocks instead:
  ```bash
  read -rs RO_PW && echo "password length: ${#RO_PW}"
  ```
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
    --username runbook-ro --password "$RO_PW" --quiet --file ~/runbook/after-tier2/overpay-check.js 2>&1 | tee ~/runbook/after-tier2/overpay-$(date +%Y%m%d).txt
  ```
Any other error, or the same error a third time → stop. Send me only the first error line.

**This output holds Company names and invoice numbers. Keep it on your laptop. Never send it to me whole.** If a row says "send me this block", send that block.

### T3.4 The decision (pre-made; first matching row wins)

The rows are in the order you check them, top to bottom. Stop at the first that matches.

| # | The block, and the Company's reply | Do |
|---|---|---|
| O1 | `NEXT: O1 (send me this block: …)` | **Nothing in the system. Don't send T3.5.** Send me the block, once per `NEXT: O1 (…)` text: if your T3.6 Record lines already show "sent to you" for this referenceId with exactly the same text in the brackets, do nothing more. (`recorded twice` means the "excess" may be the manual payment, not real money. `other payments on the invoice` means the "excess" may be the same money recorded by hand (cash, or a manual payment with other notes, after the tenant showed the SMS); a genuine second payment by the tenant, or a "Cancel & try again" double charge, also lands here. `REFUNDED` means someone has already used a WaafiPay refund on it. `payment cancelled` means the money taken is now recorded nowhere. I deal with all of these in daylight.) If you already sent T3.5 for this referenceId in an earlier week, also send that Company's admin this line, unchanged: "About invoice ____: please don't give anything back yet. We will write again." |
| O0 | Your T3.6 Record lines already show this referenceId with a final result ("given back …", "left as it is …" or "Owner already paid …"), **and NEXT is not O1** | Nothing. The block comes back every week until Phase 1; that is expected |
| O2 | No T3.5 message sent yet for this referenceId | Send the T3.5 message to that Company's admin. Record "Company told on ____" |
| O3 | The Company hasn't replied | Nothing. Record "waiting on the Company since ____" |
| O7 | The Company says **the Owner has already been paid out** since the alarm date | **Nothing in the system, and nothing given back.** Send me the block and the Company's reply. Record "Owner already paid on ____, sent to you" |
| O4 | The Company says it gave back **exactly the excess**, outside the system | **Nothing in the system.** Record how, the amount, the date, and which account it was paid from |
| O5 | The Company says the tenant agreed to leave it **and won't deduct it from a later rent** | **Nothing in the system.** Record "left as it is, tenant agreed on ____" |
| O6 | Anything else (a different amount given back, a refund through WaafiPay, a request to change or cancel the payment, to move the excess to another invoice, or "tenant wants it off a later rent") | **Nothing in the system.** Send me the block and the Company's reply |

**In no row do you click Refund WaafiPay, Cancel payment, or Record Payment for this money.** O7 is checked before O4: if the Company gave the excess back and also paid the Owner, it is O7.

### T3.5 The message to the Company's admin (one per referenceId)

Fill each `____` from the block. "Taken" and "owed" are the two amounts in the `alarm rows:` message. The alarm date is the date after `first:` on that line. Change nothing else.

> **Subject:** WaafiPay took too much for invoice ____: please don't refund it in the system
>
> Hello,
>
> WaafiPay took ____ for invoice ____, which owed ____ at the time. The excess is ____. The system recorded the whole payment (receipt ____), with the excess as extra rent on that invoice.
>
> 1. Please don't click **Refund WaafiPay** or **Cancel payment** on that payment, and don't refund it from your WaafiPay merchant account. A refund would book part of the Owner's rent as your company's income. Cancel payment would show the tenant owing money they have already paid. We will fix this in a later update.
> 2. First check whether the Owner of that unit has been paid out since ____ (the alarm date). If yes, don't give anything back yet, and reply "Owner already paid on ____". If no, and the tenant wants the excess back, give back exactly ____ in cash or by a separate transfer, not as a WaafiPay refund. Don't record it in the system.
> 3. Until our fix, the Owner's balance in the system includes this excess as rent (less the service fee). Please don't pay that part out to the Owner.
> 4. Don't record a payment on a later invoice for this excess, and don't lower a later invoice. If the tenant wants it taken off a later rent, don't do it; reply "tenant wants it off a later rent".
> 5. Reply with one of: "given back: amount, how, date, paid from which account", "left as it is, the tenant agreed and won't take it off a later rent", "Owner already paid on (date)", or "tenant wants it off a later rent".
>
> Thank you.

### T3.6 What to record (one line per referenceId)

**Record:** referenceId ______ · Company ______ · invoice ______ · receipt ______ · taken ______ · owed ______ · excess ______ · decision row O__ · Company told on ______ · result: given back ______ by ______ on ______ · paid from (account, from the Company's reply) ______ / "left as it is, tenant agreed on ______" / "Owner already paid on ______, sent to you" / "sent to you: (the text in the brackets of NEXT: O1)" / "waiting on the Company"

I need the account to post a correction in Phase 1. If the Company's reply doesn't name one, write "not given".

Keep these lines with the outputs. Send me the Record lines after each run that ends in O1, O6 or O7, and once a month for the rest.

---

# After the Tier 2 release, not tonight: WaafiPay approvals stored but never recorded

**Not part of night 1 or night 2. Use this only after Tier 2 (the M1 re-cut) is live in production, and then once a week, straight after T2.3.**

**CHANGES SOMETHING (only rows A2, A3 and A9 of the table below: a cancel, or a cancel and one manual payment by T2.6) · 15 min, plus WaafiPay's reply time · Atlas web + LAPTOP + browser**

**Why this exists.** Sometimes WaafiPay answers "approved", the system stores that answer on the WaafiPay transaction, and then recording the payment fails (a books or database error). Without RC5, two things can then end the transaction with nothing recorded and no alarm: a staff or tenant **cancel**, or the 5-minute time-out after the signed webhook. The customer has paid. Their invoice keeps the debt.

**If RC5 ships** (`41c904e`..`eda7092`; not on `352e869` alone), this changes:
- A cancel no longer ends a transaction with a stored approval. The cancel is refused, and the transaction stays in flight.
- The time-out no longer ends it either: reconcile and poll try to record the stored approval first, and retry until it records.
- Each failure leaves an alarm: a `PostingFailure` row with operation `WAAFI_APPROVED_NOT_RECORDED`. Its `errorName` is `FINALIZE_FAILED` (recording failed) or `CANCEL_REFUSED` (someone tried to cancel). The script lists these rows too, per Company, after the first list. On `eda7092` their text says "record it by hand"; from `a083872` it says "Do not record it by hand". Either way: **never record by hand while the transaction is in flight** (A6), because the system records it once the cause is fixed, and a manual payment would be a second one.
- Transactions ended before RC5 can still have been ended the old way. The first list still finds them.

On `352e869` alone the alarm rows don't exist, and the alarm list prints `none`.

The stored answer has one of two shapes:
- **the synchronous answer** (and the unsigned legacy callback): `rawResponse.responseCode` is `"2001"` and `rawResponse.params.state` is `APPROVED` or `SUCCESS`;
- **the signed webhook**: `rawResponse.mapped.responseCode` is `"2001"` and `rawResponse.mapped.params.state` is `SUCCESS`.

The query lists every WaafiPay transaction with either shape and no `financialPaymentId`, whatever its status. Each one is handled like a refused approval (T2.4–T2.6). It also lists any `WAAFI-REFUSED` manual payment that the system later recorded itself too (a late signed webhook can still record a cancelled or timed-out transaction). For that reason every transaction waits 24 h after its last change before you act on it (A5), whatever its status.

Two things this list can't show:
- **A later non-approval answer from WaafiPay overwrites the stored one, so this list can miss a payment.** A customer's "I paid" still goes through T2.4. (If RC5 ships, the alarm list still shows such a transaction when recording it had failed first: its `stored approval:` says `none now (a later answer replaced it)`.)
- **The first run may list old `COMPLETED` rows from before the release.** Treat them the same way. A7 stops you if someone already recorded them by hand on that invoice.

### T4.1 A temporary read-only user (Atlas UI)

The same as T2.1. If you are running this in the same session as T2.3, the user from T2.1 is still there: skip this.

### T4.2 Save the query (laptop)

Paste the whole block. It writes `~/runbook/after-tier2/approved-check.js`.

```bash
mkdir -p ~/runbook/after-tier2 && cat > ~/runbook/after-tier2/approved-check.js <<'EOF'
// READ-ONLY. find only. WaafiPay approvals stored on a transaction but never recorded as a payment, per Company.
const MARK = "WAAFI-REFUSED ";
const hx = (id) => (id && id.toHexString ? id.toHexString() : String(id));
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "-");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const okState = (s) => typeof s === "string" && ["SUCCESS", "APPROVED"].includes(s.trim().toUpperCase().replace(/[\s_-]/g, ""));
const st = (r) => (r && typeof r === "object" ? (r.params && typeof r.params.state === "string" && r.params.state.trim() ? r.params.state : r.state) : undefined);
const shape = (r) => { if (!r || typeof r !== "object") return "";
  if (r.responseCode === "2001" && okState(st(r))) return "synchronous answer (or legacy callback)";
  return r.mapped && r.mapped.responseCode === "2001" && okState(st(r.mapped)) ? "signed webhook" : ""; };
const ptx = (r) => { const p = (r && (r.params || (r.mapped && r.mapped.params))) || {}, w = (r && r.webhook && r.webhook.payment) || {};
  const id = p.transactionId != null ? p.transactionId : w.transaction_id; return id != null && String(id).trim() ? String(id).trim() : "-"; };
const hits = db.waafipay_transactions.find({ financialPaymentId: null, $or: [{ "rawResponse.responseCode": "2001" }, { "rawResponse.mapped.responseCode": "2001" }] })
  .sort({ createdAt: 1 }).toArray().filter((t) => shape(t.rawResponse));
const byCo = {};
for (const t of hits) (byCo[hx(t.companyId)] = byCo[hx(t.companyId)] || []).push(t);
print("== Stored approvals with no recorded payment: " + hits.length + " transaction(s) in " + Object.keys(byCo).length + " Company(ies)");
for (const co of Object.keys(byCo)) {
  const c = db.Company.findOne({ _id: ObjectId(co) }, { name: 1 });
  const ws = db.company_waafipay_settings.findOne({ companyId: ObjectId(co) }, { merchantUid: 1 });
  print("\n== Company: " + (c ? c.name : "(not found) " + co));
  print("   WaafiPay merchant: this Company's own account" + (ws ? ", merchant UID " + ws.merchantUid + " (configured)" : " (NOT configured)"));
  for (const t of byCo[co]) {
    const ref = t.referenceId, live = t.status === "PENDING" || t.status === "PROCESSING";
    const inv = db.Invoice.findOne({ _id: t.invoiceId }, { invoiceNumber: 1, balance: 1, status: 1 });
    const sys = db.FinancialPayment.findOne({ companyId: t.companyId, gatewayReference: ref, isDeleted: { $ne: true } }, { receiptNumber: 1 });
    const refused = db.getCollection("PostingFailure").countDocuments({ operation: "WAAFI_APPROVAL_REFUSED", sourceId: ref }) > 0 || t.status === "AMOUNT_REFUSED";
    const done = db.FinancialPayment.find({ companyId: t.companyId, isDeleted: { $ne: true }, notes: { $regex: "^" + MARK + esc(ref) + "( |$)" } }, { amount: 1, paidAt: 1, createdAt: 1, invoiceId: 1 }).toArray();
    const others = db.FinancialPayment.find({ invoiceId: t.invoiceId, isDeleted: { $ne: true }, createdAt: { $gte: t.createdAt }, notes: { $not: /^WAAFI-REFUSED / } },
      { receiptNumber: 1, amount: 1, createdAt: 1 }).toArray().filter((p) => !sys || hx(p._id) !== hx(sys._id));
    const hours = Math.floor((Date.now() - new Date(t.updatedAt).getTime()) / 3600000);
    print("-- referenceId: " + ref);
    print("   status: " + t.status + " | last change: " + iso(t.updatedAt) + " (" + hours + " h ago) | asked: " + t.amount + " " + t.currency + " | customer phone: " + t.phone + " | requested: " + iso(t.createdAt));
    print("   stored approval: " + shape(t.rawResponse) + " | waafiRequestId: " + (t.waafiRequestId || "-") + " | WaafiPay transactionId: " + ptx(t.rawResponse));
    print("   invoice: " + (inv ? inv.invoiceNumber + " (balance " + inv.balance + ", " + inv.status + ")" : "NOT FOUND"));
    print("   payment recorded by the system (by reference): " + (sys ? "YES, receipt " + sys.receiptNumber : "no") + " | in T2.3's list: " + (refused ? "YES" : "no"));
    print("   other payments on this invoice since the request: " + (others.length ? others.map((p) => "receipt " + p.receiptNumber + " " + p.amount + " on " + iso(p.createdAt)).join("; ") : "none"));
    print("   handled already (a payment whose notes start \"" + MARK + ref + "\"): " +
          (done.length ? "YES, " + done.map((p) => p.amount + " on " + iso(p.paidAt || p.createdAt) + (hx(p.invoiceId) === hx(t.invoiceId) ? "" : " ON ANOTHER INVOICE")).join("; ") : "no"));
    const away = done.filter((p) => hx(p.invoiceId) !== hx(t.invoiceId));
    print("   NEXT: " + (sys ? "A0 (nothing to do)" : refused ? "A1 (T2.3 handles it, not this list)" : away.length ? "A3 (T2.6 undo: a payment with this note is on another invoice)"
      : done.length ? "A4 (nothing to do)" : hours < 24 ? "A5 (wait)" : live ? "A6 (send me this block)" : others.length ? "A7 (send me this block)"
      : !inv || !ws ? "A8 (send me this block)" : "A9: ask WaafiPay (T2.4), then the table in T2.5"));
  }
}
// RC5 only: the alarm rows written when an approval could not be recorded (FINALIZE_FAILED) or its cancel was refused (CANCEL_REFUSED). Without RC5: none.
const alarms = db.getCollection("PostingFailure").find({ operation: "WAAFI_APPROVED_NOT_RECORDED" }).sort({ createdAt: 1 }).toArray();
const aByCo = {};
for (const a of alarms) { const m = (aByCo[hx(a.companyId)] = aByCo[hx(a.companyId)] || {}); (m[a.sourceId] = m[a.sourceId] || []).push(a); }
print("\n== APPROVED, NOT RECORDED alarms (operation WAAFI_APPROVED_NOT_RECORDED): " + (alarms.length ? alarms.length + " row(s) in " + Object.keys(aByCo).length + " Company(ies)" : "none"));
for (const co of Object.keys(aByCo)) {
  const c = db.Company.findOne({ _id: ObjectId(co) }, { name: 1 });
  const ws = db.company_waafipay_settings.findOne({ companyId: ObjectId(co) }, { merchantUid: 1 });
  print("\n== Company: " + (c ? c.name : "(not found) " + co));
  print("   WaafiPay merchant: this Company's own account" + (ws ? ", merchant UID " + ws.merchantUid + " (configured)" : " (NOT configured)"));
  for (const ref of Object.keys(aByCo[co])) {
    const t = db.waafipay_transactions.findOne({ referenceId: ref, companyId: ObjectId(co) });
    print("-- referenceId: " + ref);
    print("   alarm rows: " + aByCo[co][ref].map((a) => a.errorName + " on " + iso(a.createdAt)).join("; "));
    if (!t) { print("   transaction: NOT FOUND in this Company\n   NEXT: A8 (send me this block)"); continue; }
    const live = t.status === "PENDING" || t.status === "PROCESSING", inv = db.Invoice.findOne({ _id: t.invoiceId }, { invoiceNumber: 1, balance: 1, status: 1 });
    const sys = db.FinancialPayment.findOne({ companyId: t.companyId, gatewayReference: ref, isDeleted: { $ne: true } }, { receiptNumber: 1 });
    const refused = db.getCollection("PostingFailure").countDocuments({ operation: "WAAFI_APPROVAL_REFUSED", sourceId: ref }) > 0 || t.status === "AMOUNT_REFUSED";
    const done = db.FinancialPayment.find({ companyId: t.companyId, isDeleted: { $ne: true }, notes: { $regex: "^" + MARK + esc(ref) + "( |$)" } }, { amount: 1, paidAt: 1, createdAt: 1, invoiceId: 1 }).toArray();
    const others = db.FinancialPayment.find({ invoiceId: t.invoiceId, isDeleted: { $ne: true }, createdAt: { $gte: t.createdAt }, notes: { $not: /^WAAFI-REFUSED / } },
      { receiptNumber: 1, amount: 1, createdAt: 1 }).toArray().filter((p) => !sys || hx(p._id) !== hx(sys._id));
    const hours = Math.floor((Date.now() - new Date(t.updatedAt).getTime()) / 3600000), away = done.filter((p) => hx(p.invoiceId) !== hx(t.invoiceId));
    print("   status: " + t.status + " | last change: " + iso(t.updatedAt) + " (" + hours + " h ago) | asked: " + t.amount + " " + t.currency + " | customer phone: " + t.phone + " | requested: " + iso(t.createdAt));
    print("   stored approval: " + (shape(t.rawResponse) || "none now (a later answer replaced it)") + " | waafiRequestId: " + (t.waafiRequestId || "-") + " | WaafiPay transactionId: " + ptx(t.rawResponse));
    print("   invoice: " + (inv ? inv.invoiceNumber + " (balance " + inv.balance + ", " + inv.status + ")" : "NOT FOUND"));
    print("   payment recorded by the system (by reference): " + (sys ? "YES, receipt " + sys.receiptNumber : "no") + " | in T2.3's list: " + (refused ? "YES" : "no"));
    print("   other payments on this invoice since the request: " + (others.length ? others.map((p) => "receipt " + p.receiptNumber + " " + p.amount + " on " + iso(p.createdAt)).join("; ") : "none"));
    print("   handled already (a payment whose notes start \"" + MARK + ref + "\"): " +
          (done.length ? "YES, " + done.map((p) => p.amount + " on " + iso(p.paidAt || p.createdAt) + (hx(p.invoiceId) === hx(t.invoiceId) ? "" : " ON ANOTHER INVOICE")).join("; ") : "no"));
    print("   NEXT: " + (sys ? "A0 (nothing to do)" : live ? "A6 (send me this block; don't record by hand, the system retries)" : refused ? "A1 (T2.3 handles it, not this list)"
      : away.length ? "A3 (T2.6 undo: a payment with this note is on another invoice)" : done.length ? "A4 (nothing to do)" : hours < 24 ? "A5 (wait)"
      : others.length ? "A7 (send me this block)" : !inv || !ws ? "A8 (send me this block)" : "A9: ask WaafiPay (T2.4), then the table in T2.5"));
  }
}
const rentOnly = (p) => p.allocatedDeposit === 0 && p.allocatedWater === 0 && p.allocatedElectricity === 0 && p.allocatedWaste === 0;
const twice = db.FinancialPayment.find({ isDeleted: { $ne: true }, notes: { $regex: "^" + MARK } },
  { notes: 1, receiptNumber: 1, amount: 1, companyId: 1, invoiceId: 1, allocatedDeposit: 1, allocatedWater: 1, allocatedElectricity: 1, allocatedWaste: 1 }).toArray().filter((p) => {
  const ref = p.notes.slice(MARK.length).split(" ")[0];
  return db.FinancialPayment.countDocuments({ companyId: p.companyId, gatewayReference: ref, isDeleted: { $ne: true } }) > 0; });
print("\n== RECORDED TWICE (a " + MARK.trim() + " payment whose referenceId the system also recorded): " + (twice.length ? "" : "none"));
for (const p of twice) {
  const ref = p.notes.slice(MARK.length).split(" ")[0];
  const sp = db.FinancialPayment.findOne({ companyId: p.companyId, gatewayReference: ref, isDeleted: { $ne: true } }, { receiptNumber: 1, amount: 1, invoiceId: 1, allocatedDeposit: 1, allocatedWater: 1, allocatedElectricity: 1, allocatedWaste: 1 });
  print("   receipt " + p.receiptNumber + " " + p.amount + " | system receipt " + sp.receiptNumber + " " + sp.amount + " | Company " + (db.Company.findOne({ _id: p.companyId }, { name: 1 }) || { name: hx(p.companyId) }).name
    + " | referenceId " + ref + " | NEXT: " + (sp.amount !== p.amount || hx(sp.invoiceId) !== hx(p.invoiceId) ? "A6 (send me this row: amount or invoice differ)"
      : !rentOnly(p) || !rentOnly(sp) ? "A6 (send me this row: not rent only)" : "A2"));
}
print("\n== done " + new Date().toISOString());
EOF
echo "saved: $(wc -l < ~/runbook/after-tier2/approved-check.js) lines"
```

**Expected:** `saved: 93 lines`. **Bad:** any other number → paste the block again. Same again → stop; send me that line.

### T4.3 Run it (laptop)

Fill the host and database from step 3.4's Record line, as in T2.3. The password prompt is hidden; paste the `runbook-ro` password from T2.1.

```bash
mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
  --username runbook-ro --quiet --file ~/runbook/after-tier2/approved-check.js 2>&1 | tee ~/runbook/after-tier2/approved-$(date +%Y%m%d).txt
```

**Expected:** a first line `== Stored approvals with no recorded payment: N transaction(s) …`. Then, for each Company, one block per transaction, then the `APPROVED, NOT RECORDED alarms` list, and at the end the `RECORDED TWICE` list:

```
== Company: <name>
   WaafiPay merchant: this Company's own account, merchant UID <uid> (configured)
-- referenceId: <ref>
   status: CANCELLED | last change: 2026-12-03 09:40 UTC (98 h ago) | asked: 100 USD | customer phone: 2526XXXXXXXX | requested: 2026-12-03 09:14 UTC
   stored approval: signed webhook | waafiRequestId: <id> | WaafiPay transactionId: <id or ->
   invoice: INV-0042 (balance 100, PENDING)
   payment recorded by the system (by reference): no | in T2.3's list: no
   other payments on this invoice since the request: none
   handled already (a payment whose notes start "WAAFI-REFUSED <ref>"): no
   NEXT: A9: ask WaafiPay (T2.4), then the table in T2.5

== APPROVED, NOT RECORDED alarms (operation WAAFI_APPROVED_NOT_RECORDED): none

== RECORDED TWICE (a WAAFI-REFUSED payment whose referenceId the system also recorded): none
```

When the alarm list is not empty (only if RC5 ships), it shows each Company's name and merchant again, then one block per referenceId, with one extra line for its alarm rows (a referenceId can have several: each failed attempt and each refused cancel writes one):

```
== APPROVED, NOT RECORDED alarms (operation WAAFI_APPROVED_NOT_RECORDED): 2 row(s) in 1 Company(ies)

== Company: <name>
   WaafiPay merchant: this Company's own account, merchant UID <uid> (configured)
-- referenceId: <ref>
   alarm rows: FINALIZE_FAILED on 2026-12-03 09:15 UTC; CANCEL_REFUSED on 2026-12-03 09:20 UTC
   status: PROCESSING | last change: 2026-12-03 09:15 UTC (2 h ago) | asked: 100 USD | customer phone: 2526XXXXXXXX | requested: 2026-12-03 09:14 UTC
   stored approval: synchronous answer (or legacy callback) | waafiRequestId: <id> | WaafiPay transactionId: <id or ->
   invoice: INV-0042 (balance 100, PENDING)
   payment recorded by the system (by reference): no | in T2.3's list: no
   other payments on this invoice since the request: none
   handled already (a payment whose notes start "WAAFI-REFUSED <ref>"): no
   NEXT: A6 (send me this block; don't record by hand, the system retries)
```

A referenceId can be in both lists. Handle it once, by the first list's block when it is there; the alarm list's `NEXT:` doesn't contradict it (a payment → A0, in flight → A6 or A5's wait, ended → the same rows as above).

When `RECORDED TWICE` is not empty, each row looks like this (the first receipt is the manual one, the second the system's):

```
   receipt RCP-2026-00130 100 | system receipt RCP-2026-00131 100 | Company <name> | referenceId <ref> | NEXT: A2
```

**`N` is 0, the alarm list says `none` and `RECORDED TWICE` says `none`** → nothing to do. Record "none on <date>" and stop.
**Bad:** the same three errors as T2.3, with the same fixes (`bad auth` → run again, then a new password in Atlas; `not whitelisted` → 7.2; `not authorized` → fix the role). If no password prompt appears, run these two blocks instead:
  ```bash
  read -rs RO_PW && echo "password length: ${#RO_PW}"
  ```
  ```bash
  mongosh "mongodb+srv://<<APP HOST from 3.4>>/<<APP DB from 3.4>>?readPreference=secondaryPreferred&appName=runbook-ro" \
    --username runbook-ro --password "$RO_PW" --quiet --file ~/runbook/after-tier2/approved-check.js 2>&1 | tee ~/runbook/after-tier2/approved-$(date +%Y%m%d).txt
  ```
Any other error, or the same error a third time → stop. Send me only the first error line (the file may hold phone numbers).

**This output holds customer phone numbers and Company names. Keep it on your laptop. Never send it to me.** If a row says "send me this block", send that block with the phone number crossed out.

### T4.4 The decision (pre-made; first matching row wins)

Read the block's `NEXT:` line. A block in the alarm list is read the same way. Each row under `RECORDED TWICE` has its own `NEXT:` at the end: `A2`, `A6 (send me this row: amount or invoice differ)`, or `A6 (send me this row: not rent only)`.

| # | NEXT says | Do |
|---|---|---|
| A0 | `A0 (nothing to do)` | Nothing: the system recorded this payment. Record "system recorded it" |
| A1 | `A1 (T2.3 handles it, not this list)` | Nothing here. The transaction is in T2.3's output; handle it there only |
| A2 | a row under `RECORDED TWICE`, `NEXT: A2` | The system recorded this money, and so did a manual `WAAFI-REFUSED` payment, at the same amount, on the same invoice, and **both payments rent only** (neither the manual payment nor the system's payment put anything on a deposit, water, electricity or waste; the script checks both). First write both receipt numbers from the row in T4.5. **Cancel the manual one only**: the receipt **before** `| system receipt`. Use "T2.6 undo" steps 1 and 2, with the reason `WAAFI-REFUSED recorded by the system too`. Don't do steps 3 and 4 (no re-entry). Never cancel the system's payment (the receipt after `| system receipt`). Then run T4.3 again: the row is gone from `RECORDED TWICE`. If **Cancel payment** shows an error → stop and send me the row. Then do T3 (overpayments) for that week, not before |
| A3 | `A3 (T2.6 undo: …)` | "T2.6 undo" on the payment that is on the other invoice, with these differences. In undo step 3, run **T4.3** instead of T2.3: after the cancel, expect `handled already (…): no` and `NEXT: A9`. Re-enter with T2.6 steps 1–5, at the amount WaafiPay confirmed (your T4.5 Record line for this referenceId). In T2.6 step 5, run **T4.3** instead of T2.3: after the re-entry, expect `NEXT: A4` with no `ON ANOTHER INVOICE`. Write the receipts in T4.5, not T2.7. Any other `NEXT:` at either point → stop, record nothing more, and send me the block |
| A4 | `A4 (nothing to do)` | Nothing. Record "done earlier" |
| A5 | `A5 (wait)` | Nothing. The system can still record it by itself (in flight, or a late signed webhook). Look again at the next weekly run |
| A6 | `A6 (send me this block)`, `A6 (send me this block; don't record by hand, the system retries)` in the alarm list, or `A6 (send me this row: …)` under `RECORDED TWICE` | **Don't record or cancel anything** (an in-flight alarm row: the system retries it by reconcile and poll, and records it once the cause is fixed, whatever the row's text says; if the system finishes it later, a manual payment would be a second one; under `RECORDED TWICE`, the two payments differ in amount or invoice, or the manual payment covered a deposit or a utility, or the system's payment covered a deposit or a utility (part of the rent would stay booked as water or power), or a split isn't stored). On a mixed invoice, cancelling the manual one would leave the deposit or utility money booked as the Owner's rent; which payment to cancel is decided in daylight. Send me the block or the row |
| A7 | `A7 (send me this block)` | **Don't record anything.** Someone may already have recorded this money by hand. Send me the block |
| A8 | `A8 (send me this block)` | **Don't record anything.** The invoice or the Company's WaafiPay settings are missing (in the alarm list, also: the transaction is not found in that Company). Send me the block |
| A9 | `A9: ask WaafiPay (T2.4), then the table in T2.5` | Do T2.4 with this block, unchanged. When WaafiPay has answered, use T2.5's table (D0–D8), unchanged. For D6 or D7, do T2.6 with these differences. In T2.6 step 5 and in undo step 3, run **T4.3** instead of T2.3, and read this transaction's block there. After the payment (step 5), expect `handled already (…): YES, <the amount WaafiPay confirmed> on <date>` and `NEXT: A4` (where T2.6 says `NEXT: D0`). After a cancel (undo step 3), expect `handled already (…): no` and `NEXT: A9`. After the re-entry, expect `NEXT: A4`. Any other `NEXT:` → stop, record nothing more, and send me the block. Write the receipts in T4.5, not T2.7 (also undo step 4's line). The notes still start `WAAFI-REFUSED <referenceId>` |

### T4.5 What to record (one line per transaction)

**Record:** referenceId ______ · Company ______ · invoice ______ · asked ______ ______ · status ______ · stored approval (`synchronous answer` / `signed webhook`) ______ · decision row A__ · asked WaafiPay on ______ · WaafiPay's answer: taken ______ ______ (or "nothing taken"), their transaction ID ______, taken on ______ · T2.5 row D__ · result: payment recorded at ______ on ______ by ______, receipt ______ (cancelled receipts, if any: ______) / "no money" / "sent to you" / "waiting on WaafiPay" / "waiting on the system" / "duplicate receipt ______ cancelled, system receipt ______ kept"

Keep these lines with the outputs. Send me the Record lines (without phone numbers) after each run that ends in A2, A6, A7, A8, or T2.5's D4, D5, D7 or D8, and once a month for the rest.

The temporary user deletes itself after 6 hours. To remove it sooner, see the rollback row for step 7.

---

## Waiting on you, not in this runbook (and why)

- **Round 2 Q5: which data-protection law applies, and whether client contracts allow an anonymised test copy.** It is a legal and commercial decision, not a terminal step. It is still the only default that waits: no snapshot is taken until you answer.
- **Round 2 Q4, the rest:** who approves and who operates the anonymisation run, a second person for the spot-check, whether membership rows are edited directly in the database. Step 7 answers only the hosting part (host, version, secondary, which database).
- **The other queued production queries** (the M2/M3 survey, S6 Q1–Q4, M6-E1..E3, M10-E1, L4, §4.3 owner counts, the cutover A2–A6 surveys). They need the read-only user and the operator role from Q4 and belong to the cutover's survey session, not this one.
- **The three pre-release surveys, which run together in that same session** (round 5 R5-A2-2; `BASELINE-CUTOVER-plan.md` §2): the **A3 duplicate-receipt survey**, the **counter-floor survey** (`scripts/counter-floor-survey.ts`) and the **gateway rent-over survey** (`scripts/gateway-overpayment-survey.ts`, cutover A7). All three are read-only, and all three come back as counts before the release is decided, not after. The third gives the size of the rent credited to Owners that tenants never owed, which may already have been paid out.
- **Network access `0.0.0.0/0`, public repository, unknown users in the audit log:** each is recorded tonight and decided in daylight with the outputs in hand. **Demo logins in production are not on this list any more:** active ones are switched off by N2.0, first thing on night 2 (R5-D-5).
- **The seed's global admin login (`global@gmail.com`), if step 7 found it active.** Same-day if found active (R5-D-5's rule), but it needs your decision, not a runbook step: it may be your own platform admin login. Step 7 only counts it.
