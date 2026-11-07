> **Superseded 2026-11-07 (ADR-049):** this bake log is for a hot-fix deploy to the predecessor system's production server (`release/tier1-live` on `aebf690`). The current system has no production, so no bake happens (ADR-049 V7). The template is dormant (D10): "a fix is live only when observed from outside" returns, re-pointed at this system's own URL, on its first real deploy.

# Tier 1 bake log (template)

**Rule (ADR-036):** a green deploy proves nothing. The deploy script's `PM2_ID=property-server` names a stopped process, and the last real deploy restarted `skysafar-server` (DEPLOY-PATH §3). **Each fix counts as live only when its refusal is observed from outside, against the public URL.** **The ADR-017 bake clock starts at the first observed refusal of the last fix to land**, not at any deploy.

**Branches deployed:**
- API: **`release/tier1-live`** (`aksitsinc/server-skyproperty`) = `aebf690` + S1 (`560e79f`, `54729e5`) + S4 (`48a5599`, `dd51458`). The suite is 159/159 and `tsc` is clean.
- Web: **`fix/s2-proxy-image-served`** (`aksitsinc/fr-skyproperty`) = `72fd83c`, the commit actually served, + `669e23f` + `79e1274` (`docs/findings/WEB-APP-HOSTING.md`). It is built and restarted by hand in **both** frontend checkouts on the droplet, not by `scripts/deploy.sh`. `fix/s2-proxy-image-live` (on `04602d2`) is superseded.
- **WEB is three paths, and every S2 row is run on each:**
  - `https://property.skynova.dev` (through Cloudflare);
  - `https://property.elitews.so` (direct);
  - the origin, with `curl --resolve property.skynova.dev:443:188.166.79.112`.
  - **Its base is unconfirmed:** no frontend deploy has ever succeeded from GitHub (27/27 failed, missing server host).
  - The fix also applies cleanly to `4b8d2e1` and `71351d2`. It conflicts on anything before 2026-08-17 (`e10cb59`), where it must be re-cut.

## 0. Before the deploy (from Q1)

| Item | Value |
|---|---|
| Public API base URL | |
| Public web URL | |
| pm2 id and name actually serving the API (S3/S4 output) | |
| Droplet checkout HEAD before deploy (expect `aebf690`) | |
| What serves the web app | |
| Date (not the 1st to the 3rd of a month) | |
| Who deploys | |

**Test accounts (set up before the deploy, without touching client data):**
- Two **test Companies**, A and B, each with no Leases, Units or Tenants, so that no automation job has anything to write. These are created by platform staff.
- A **company ADMIN of A** (not platform staff).
- B's id.

Never run a job against a client Company to prove a fix. **Never use `membership-expiry` as a probe.** Before the fix, its Run-now processes *every* Company's memberships, so the probe itself would expire real client memberships. Use `auto-generate-invoices`, which has nothing to do for an empty test Company.

## 1. Pre-deploy: prove each vulnerability is still open, from outside

The same three probes are run before the deploy, so a later refusal means the deploy changed something, not that the probe was wrong.

| # | Probe | Expected before | Observed (paste the status line and the body, trimmed) | Time (UTC) |
|---|---|---|---|---|
| S1 | As A's ADMIN: `POST {API}/api/v1/admin/automation/run/auto-generate-invoices?companyId={B}`, then `GET {API}/api/v1/admin/automation/jobs` | The run reports Company B (it has nothing to invoice, so nothing is written), or the jobs list shows another Company's summary | | |
| S2 | No cookies (private window or curl): `GET {WEB}/api/proxy-image?url=<a logo URL>` | 200 and the image | | |
| S4 | Log in as A's ADMIN, then `POST /api/v1/auth/logout`, then `GET {API}/api/v1/auth/check` with the old token | `authenticated: true` | | |

## 2. Deploy

| Step | Output (paste) |
|---|---|
| `git -C /root/server-skyproperty log -1 --format='%H %s'` after the checkout | |
| `pm2 restart <id from §0>` (**by id**, not the script's `PM2_ID`) | |
| `pm2 jlist` line for that id: status, `pm_uptime` and cwd | |
| The uptime is **after** the deploy time (proves the right process restarted) | yes / no |
| Web deploy output | |

## 3. Post-deploy: observed refusals (each starts that fix's clock)

| # | Probe (same as §1) | Expected after | Observed | Time (UTC) |
|---|---|---|---|---|
| S1a | `run/auto-generate-invoices?companyId={B}` as A's ADMIN | The summary covers Company A only. B is unchanged | | |
| S1b | `GET …/automation/jobs` as A's ADMIN | Only A's own last runs; no `company <id>:` strings naming other Companies | | |
| S2-0 | `GET {WEB}/api/proxy-image` with **no parameters** and no cookies (harmless; it tells you which code is running) | **401** (it was `400 URL parameter is required` before) | | |
| S2a | `GET {WEB}/api/proxy-image?url=<logo>` with no cookies | **401** | | |
| S2b | Logged in: `?url=https://digitaloceanspaces.com.evil.com/x.png`, and `?url=http://169.254.169.254/` | **403** for both | | |
| S2c | Logged in: `?url=<a real logo URL>` | 200 (legitimate use still works) | | |
| S4a | After logout, `GET /api/v1/auth/check` with the old token | `authenticated: false` | | |
| S4b | Fresh login, `/auth/check` | `authenticated: true` | | |

**If any probe in §3 shows the old behaviour, the deploy didn't reach users.** Stop and check which process serves the port (DEPLOY-PATH S4). The bake clock has not started.

**Bake clock start** = the latest of the S1a, S2a and S4a times: ______

## 4. Daily bake checks (three working days, ADR-017)

| Day | Date | pm2 restarts or crashes since the last check | Error-log lines new since the deploy (count, and any new kind) | §3 probes re-run (all pass?) | Client-reported issues | Signed |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |

**The bake passes** when three working days show no new kind of error, no unexplained restart, and §3 still passes on day 3. It fails on any rollback. On a failure, the clock restarts from the next observed refusal after the fix.

## 5. Rollback

`git -C /root/server-skyproperty checkout aebf690`, rebuild, then `pm2 restart <id>`. Then re-run §1 to confirm the old behaviour is back. Record it here, with the time and the reason.
