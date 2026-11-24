> **Superseded 2026-11-07 (ADR-049):** this describes what serves the **predecessor system's** web app (`property.skynova.dev`, `property.elitews.so`, the droplet's hand-run `next start`). The current system has no production and no hosted web app.

# What serves the SkyProperty web app in production

**Date:** 2026-11-06
**Method:** observed only from outside, plus read-only `git` and `gh`. I used DNS-over-HTTPS, HTTPS GET/HEAD of public pages and static assets, TLS handshakes, certificate-transparency logs (crt.sh, certspotter) and ipinfo. About 45 requests went to the production hosts in total. There were no logins, no POSTs and no external URL sent to `/api/proxy-image`; I made one parameterless GET per host. I didn't touch the server or any database.
**Evidence key:** **[O]** = observed (command and output quoted). **[I]** = inferred.

## Question

The GitHub deploy workflow of `aksitsinc/fr-skyproperty` has failed 27 times out of 27. So what actually serves the web app, and how does the S2 fix (`/api/proxy-image`) reach users?

## Answer

The web app is a **self-hosted `next start` process behind nginx/1.24.0 (Ubuntu) on a DigitalOcean droplet, `188.166.79.112` (AS14061, Amsterdam)**. The public hostname is **`property.skynova.dev`**, fronted by **Cloudflare** (proxied DNS, `Server: cloudflare`). It is not Vercel or Netlify.

- The same droplet also serves a **second, separately built copy** of the same frontend at **`property.elitews.so`**. That hostname is not behind Cloudflare. It has its own buildId and was built 2026-10-11.
- The API is **`propertyapi.skynova.dev`**, on the same droplet and also behind Cloudflare.
- The GitHub workflow has never deployed anything: the repo has **no secrets**, so every run stops at `missing server host`. The served build was therefore produced **by hand on the droplet**.
- Its static files are dated **2026-10-10 15:01:33 UTC**, 16 minutes after `72fd83c` ("fix: deploy restarts the property pm2 app") was pushed. Its CSS matches the source at **`72fd83c`** (identical app code to `304e093`) and does **not** match `39836bb` or `04602d2`.
- So **S2's branch base `04602d2` is not what is served.** The S2 pair cherry-picks cleanly onto `72fd83c`.

**Confidence:**
- High for the host, the droplet, the Cloudflare front and "not Vercel/Netlify".
- High for "built by hand from `72fd83c`/`304e093` on 2026-10-10".
- Unknown: which directory and pm2 process serve each hostname.

`skyport.so`, the domain the code defaults to, **does not exist** (NXDOMAIN). It and the `skypos.so` names are leftovers from other products this code was cloned from.

## Evidence

### E1. The frontend workflow never had credentials [O]

```
$ gh secret list -R aksitsinc/fr-skyproperty
(empty)
$ gh secret list -R aksitsinc/server-skyproperty
DO_HOST          2026-06-14T12:01:51Z
DO_SSH_PASSWORD  2026-06-14T12:02:11Z
```

Every run log that is still kept (2026-09-02, 09-30, 10-06, 10-15) ends the same way. The logs of the June and early-August runs have expired (HTTP 410):

```
2026/10/15 11:43:25 Error: missing server host
##[error]Process completed with exit code 1.
```

- `gh api repos/aksitsinc/fr-skyproperty/deployments` → `[]`, and `.../environments` → none.
- The commit statuses and check runs on the last 8 `main` commits show only `github-actions SSH deploy (fr-skyproperty) failure`. There is **no Vercel or Netlify status** on any of them. A Git-integrated Vercel or Netlify project would post one.
- [I] The workflow has failed since its first run (2026-06-14). Every frontend build in production was made by hand.

### E2. The hostname in the code is dead; the real ones come from CT logs [O]

```
$ curl -s 'https://dns.google/resolve?name=skyport.so&type=A'
{"Status":3, ... "Authority":[{"name":"so","type":6,"data":"d.nic.so. hostmaster.nic.so. ..."}]}
```

The same lookup gives NXDOMAIN (Status 3) for `www.`, `app.`, `api.` and `admin.skyport.so`, for `skypos.so` and its subdomains, and for `skyproperty.so`. Cloudflare's resolver agrees.

- `skyport.so` is the default in `AuthOptions.ts:93` and `AuthController.ts:26`.
- The `skypos.so` names came out of the API CORS list in `337d6fc`.

The S2 commit calls `skynova.dev` the "legacy app domain". CT for `skynova.dev` (crt.sh plus certspotter, summarised: name, count, first, last, issuers) gives:

```
property.skynova.dev     5  2026-05-13  2026-09-11  ["Let's Encrypt"]
propertyapi.skynova.dev  6  2026-05-13  2026-09-11  ["Let's Encrypt"]
skysafar.skynova.dev     7  2026-05-23  2026-09-21  ["Let's Encrypt"]
skysafar-api.skynova.dev 7  2026-05-23  2026-09-21  ["Let's Encrypt"]
*.skynova.dev           19  2026-02-25  2026-10-20  ['Google Trust Services', "Let's Encrypt", 'Sectigo Limited']
... about 60 other *.skynova.dev hosts (bus, hajj, zamzam, skypos, ridwan, ...)
```

- [I] Two kinds of certificate appear here. The wildcard certs, from several CAs, are Cloudflare's edge certificates. The per-host Let's Encrypt certs, renewed about every 60 days, are certbot on the origin.
- [I] Many products share `skynova.dev`, so `skysafar-api.skynova.dev` belongs to the product whose pm2 name (`skysafar-server`) the property API is running under (DEPLOY-PATH §3).

### E3. DNS and IP ownership [O]

```
property.skynova.dev     A 188.114.97.2 188.114.96.2   AAAA 2a06:98c1:3120::2 2a06:98c1:3121::2
propertyapi.skynova.dev  A 188.114.96.2 188.114.97.2   AAAA 2a06:98c1:3120::2 2a06:98c1:3121::2
skynova.dev              NS olivia.ns.cloudflare.com. leonidas.ns.cloudflare.com.
                         MX route{1,2,3}.mx.cloudflare.net   TXT v=spf1 include:_spf.mx.cloudflare.net ~all
188.114.96.2 / .97.2     ipinfo: "org": "AS13335 Cloudflare, Inc."

property.elitews.so      A 188.166.79.112              (no CNAME; zone at Hostinger: lunar/solar.dns-parking.com)
propertyapi.elitews.so   NXDOMAIN
elitews.so               MX 1 SMTP.GOOGLE.COM.
188.166.79.112           ipinfo: "city": "Amsterdam", "org": "AS14061 DigitalOcean, LLC"
                         PTR: none (NXDOMAIN, SOA ns1.digitalocean.com)
```

None of the hostnames point at Vercel (`76.76.21.21`, `cname.vercel-dns.com`), Netlify, Cloudflare Pages (`*.pages.dev`) or the DO App Platform (`*.ondigitalocean.app`).

### E4. Response headers [O]

**`curl -I https://property.skynova.dev/`:**

```
HTTP/1.1 200 OK
Server: cloudflare
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
X-Powered-By: Next.js
Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate
cf-cache-status: DYNAMIC
CF-RAY: a5657664e9ec9a42-MRS
```

**`curl -I https://property.elitews.so/`:**

```
HTTP/1.1 200 OK
Server: nginx/1.24.0 (Ubuntu)
X-Powered-By: Next.js
Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate
```

- Neither host sends an `x-vercel-*`, `x-nf-request-id`, `via` or `x-nextjs-*` header, and neither sets a cookie on `/`.
- [I] `X-Powered-By: Next.js` with no `x-vercel-id` is what `next start` sends.

### E5. TLS [O]

```
$ openssl s_client -connect property.skynova.dev:443 -servername property.skynova.dev | openssl x509 -noout -issuer -subject -dates -ext subjectAltName
issuer=C=US, O=Let's Encrypt, CN=YE1   subject=CN=skynova.dev
notBefore=Oct 20 03:16:09 2026 GMT   notAfter=Jan 18 03:16:08 2027 GMT
DNS:*.skynova.dev, DNS:skynova.dev          <- Cloudflare edge cert (same for propertyapi.)

$ openssl s_client -connect 188.166.79.112:443 -servername property.elitews.so ...
issuer=Let's Encrypt YE1   subject=CN=property.elitews.so   SAN DNS:property.elitews.so
notBefore=Oct 11 20:29:57 2026 GMT   notAfter=Jan  9 20:29:56 2027 GMT
```

CT for `elitews.so` (certspotter) shows the host first appearing on 2026-10-11:

```
2026-09-11 Let's Encrypt elitews.so
2026-10-11 Let's Encrypt property.elitews.so
```

### E6. The droplet is the Cloudflare origin for property.skynova.dev and propertyapi.skynova.dev [O]

Each request below sends the public hostname to the droplet IP directly (`curl --resolve host:443:188.166.79.112`), one GET each.

**Web, `property.skynova.dev` forced to `188.166.79.112`:**

```
200   Server: nginx/1.24.0 (Ubuntu)   X-Powered-By: Next.js
\"b\":\"_ZO6CghszFE63Bd4A1NBL          <- same buildId as via Cloudflare
cert: subject=CN=property.skynova.dev  issuer=Let's Encrypt YE1  notBefore=Sep 11 12:47:14 2026  (matches CT 2026-09-11)
```

**API, `/health`:**

```
CF:      {"status":"OK","timestamp":"2026-11-06T16:32:44.107Z","uptime":204613.356510291}
droplet: {"status":"OK","timestamp":"2026-11-06T16:32:45.804Z","uptime":204615.053010127}
cert: subject=CN=propertyapi.skynova.dev  notBefore=Sep 11 12:47:28 2026
```

- **Web:** a Next.js buildId is generated at random by each `next build`. The same buildId on both paths means it is the same build.
- **API:** the uptime moves forward by 1.697 s, exactly the 1.697 s between the two timestamps. So it is the same process.
- [I] The API process started at about **2026-11-04 03:42 UTC** (now − 204,613 s). That is after the last CI deploy (2026-10-01), so the API has been restarted since, by hand, by pm2 or by a reboot.

### E7. Two separate frontend builds on the droplet [O]

```
property.skynova.dev (via CF):  \"b\":\"_ZO6CghszFE63Bd4A1NBL     (re-fetched 5 min apart: stable)
property.elitews.so (direct):   \"b\":\"TgZOoF5LI5F3YP-ZZDjDO     (stable)
diff of /_next/static chunk lists:      IDENTICAL
diff of HTML with the buildId removed:  identical
```

Next's static server sends the file mtime as `Last-Modified`. Built `.next/static` files carry the build time, and `public/` files carry the checkout time.

```
                         /_next/static/chunks/turbopack-04rk.w~ilyeap.js   /icons/icon-72x72.png
property.skynova.dev     Last-Modified: Sat, 10 Oct 2026 15:01:33 GMT      Wed, 09 Sep 2026 15:27:05 GMT
property.elitews.so      Last-Modified: Sun, 11 Oct 2026 21:32:59 GMT      Sun, 11 Oct 2026 20:58:34 GMT
```

- [I] There are two checkouts and two `next start` processes on one droplet.
  - `property.elitews.so` is a fresh clone made 2026-10-11 20:58 UTC, with its TLS cert at 20:29, built 21:32.
  - `property.skynova.dev` is an older checkout. Its `public/` was last written 2026-09-09, but that icon last changed in git on 2026-08-02, so the date suggests a clone or reset on 09-09. It was rebuilt 2026-10-10 15:01.
- [I] The CSP evidence below suggests the API treats `property.skynova.dev` as `FRONTEND_URL` and `property.elitews.so` as `ADMIN_URL`.

### E8. Which source version is served [O, with the dating from git]

Inputs:

- The served root page is `<title>SkyProperty — Smart Property &amp; Payment Platform</title>`. It contains `NEXT_REDIRECT;replace;/auth/sign-in;307;`, which matches `app/page.tsx`.
- Its description text ("…tenant Messages in one place.") was added in **`d323824` (2026-09-28)** (`git log -S`). This gives the lower bound.
- `next` is 16.2.1 both in the served chunk (`version:"16.2.1"`) and in the lockfile at `72fd83c`.

CSS test:

- **The served CSS has no `scroll-nice` rule and no `*::-webkit-scrollbar-button` rule.** Both were added to `app/globals.css` in **`39836bb` (2026-10-15)**. The rule just before them (`background-size:40%`) is present. This gives the upper bound: earlier than `39836bb`.
- Tailwind v4 emits an arbitrary-value class only if the source contains it. I compared the 358 arbitrary-value classes in the served CSS with the source at each commit (`git grep -P` of app/, components/, lib/, hooks/, contexts/):

```
commit    src  css  inSrcNotCss  inCssNotSrc
d323824   269  358      31          120
4b8d2e1   293  358      27           92
839f091   313  358      27           72
4fa9ed7   323  358      29           64
454fd13   338  358      34           54
8b5b93b   364  358      26           20
304e093   371  358      26           13   <- minimum
72fd83c   371  358      26           13   <- minimum (only deploy.sh differs from 304e093)
39836bb   380  358      37           15   (its 11 new classes, e.g. lg:grid-cols-[220px_minmax(0,1fr)], are absent)
04602d2   381  358      38           15
```

At the minimum, all 13 "inCssNotSrc" entries are prefix-truncation artifacts of my regex (`data-[state=open]:…`, `group-data-[…]:…`). The 26 "inSrcNotCss" entries are the same at every commit, so they are not version-specific.

Timing:

```
72fd83c  committed 2026-10-10T17:45:07+03:00 (14:45:07 UTC)
run 38060869758 (72fd83c)  2026-10-10T14:45:18Z → failure (missing server host)
served static build mtime  2026-10-10T15:01:33Z
```

- **[I] The served source is `72fd83c` (identical app code to `304e093`).** Someone ran the build on the droplet about 16 minutes after the failed workflow, most likely `bash scripts/deploy.sh` by hand, which is what that commit edited (`PM2_ID` 15 → `property`).
- `property.elitews.so` has the same chunk hashes and CSS, so it is the same source. [I] On 2026-10-11, `origin/main` was `72fd83c`.

### E9. `/api/proxy-image` exists and is the unfixed version [O]

```
$ curl -s https://property.skynova.dev/api/proxy-image
{"error":"URL parameter is required"}            (HTTP 400, application/json, 37 bytes)
$ curl -s -o /dev/null -w '%{http_code}' https://property.elitews.so/api/proxy-image
400
$ curl ... https://property.skynova.dev/api/zz-nonexistent-route
404 text/html                                    (baseline: unknown routes are 404)
```

- The pre-fix route checks `url` first: `if (!imageUrl) return …'URL parameter is required'…400`.
- The S2 route checks the session first: `proxyImageGate` → `401 "Authentication required"` before any URL check.
- So **today, an unauthenticated parameterless GET gets 400. After S2 it gets 401.** This is a harmless observable that tells the two versions apart.

### E10. The API host [O]

```
$ curl -sS -D - https://propertyapi.skynova.dev/
HTTP/1.1 404   Server: cloudflare   (helmet headers, RateLimit-Policy: 100;w=900)
Content-Security-Policy: ... connect-src 'self' https://property.skynova.dev https://property.elitews.so; ...
{"error":"Route not found","path":"/"}
```

- `src/index.ts:154-158` builds `connectSrc` as `[self, FRONTEND_URL, ADMIN_URL]`.
- [I] So production has `FRONTEND_URL=https://property.skynova.dev` and `ADMIN_URL=https://property.elitews.so`. That confirms both are the owner's own web hosts.
- The API is on the same droplet (E6).

### E11. Vercel and Netlify probes [O]

```
fr-skyproperty.vercel.app   DNS 216.198.79.195 64.29.17.195; HTTPS: connection timed out (15 s) from this network
skyproperty.vercel.app / sky-property.vercel.app: timed out
fr-skyproperty.netlify.app  404 Server: Netlify (no such site)
skyproperty.netlify.app     200 Server: Netlify, <title>Home | SKY CONSTRUAL  (unrelated site)
```

Vercel couldn't be reached from here. That doesn't matter: E3 and E6 show the production hostnames resolve to Cloudflare, and the Cloudflare origin is the DO droplet, which serves the same buildId.

## What could NOT be determined

- **The directory and pm2 process behind each hostname.**
  - [I] `property.skynova.dev` is probably `/root/fr-skyproperty`. Its pm2 name and id are unknown: the deploy logs show `property` (id 12) stopped on 2026-10-01, and before 72fd83c the script restarted id 15.
  - The location of the `property.elitews.so` checkout is unknown.
- **Who ran the 2026-10-10 and 2026-10-11 builds, and how.** Only the timing points to `deploy.sh` being run by hand.
- **Whether the served tree has local edits.** The CSS matches `72fd83c` on every version-specific class. That is strong evidence, but CSS can't rule out an uncommitted JS-only change. The dashboard JS chunks need a login, so I didn't fetch them.
- **Which pm2 process serves the API**, and which commit it runs. I didn't fingerprint the API; it was out of scope. Only its start time (about 2026-11-04 03:42 UTC) is known.
- **Whether Cloudflare restricts origin access.** The droplet answers `property.skynova.dev` directly on its public IP, so it doesn't (E6). Also, `property.elitews.so` publishes the origin IP.
- **Whether a Vercel project exists at all.** It can't be reached from this network. But nothing in DNS, headers or GitHub points to one.
- **CT history before 2026-05-13** for these hosts, and **any history of `skyport.so`**. crt.sh returned 502 on the wildcard query once. The data above comes from the retry and from certspotter.

## What it would take to ship S2 through this host

**Who must act:** the droplet operator, with root or SSH access to `188.166.79.112`. CI can't do it: `fr-skyproperty` has no secrets, and adding them would make every push to `main` deploy `origin/main`, which isn't the fix.

1. **Re-base the fix onto what is served.**
   - Cut `fix/s2-proxy-image-live` again from **`72fd83c`**, not `04602d2`. Cherry-pick `0ec50d1` and `51bed6d`.
   - The 3-way merge is clean. `git merge-tree --merge-base 04602d2 72fd83c origin/fix/s2-proxy-image-live` changes 3 files: `app/api/proxy-image/route.ts`, `lib/proxy-image-url.ts`, `lib/proxy-image-url.test.mjs`. `route.ts` is byte-identical at `72fd83c` and `04602d2`.
   - Pushing the `04602d2`-based branch instead would also ship `39836bb` and `04602d2` (the books pages, about 5k lines). That breaks ADR-017's clean bake.
2. **Before anything changes, the operator records:**
   - For each of the two checkouts: `git -C <dir> log -1 --format='%H'` and `git status --short`. Expect `72fd83c`/`304e093` and no edits.
   - `pm2 jlist` (id, name, cwd, status).
   - The nginx `server_name` → `proxy_pass` port map for `property.skynova.dev` and `property.elitews.so`.
   - `ss -ltnp` for those ports.
   - Add these to DEPLOY-PATH's S6 commands.
3. **For each checkout:**
   - `git fetch origin && git checkout <the 72fd83c-based S2 branch>`.
   - `npm ci && npm run build`.
   - `pm2 restart <the id serving that port>`.
   - Do **not** use `scripts/deploy.sh` as it stands. It runs `git pull origin main`, which would deploy `04602d2`, and it restarts whatever is named `property`.
   - Both hosts must be rebuilt. If only one is, S2 stays open on the other.
4. **Rollback:** check out `72fd83c` again, rebuild and restart. Keep a copy of `.next` first (`cp -a .next .next.72fd83c`) so a rollback doesn't need a rebuild.
5. **Verify from outside** (next section).

## Implications for ADR-036's "observed from outside" check

- **The public web URLs are `https://property.skynova.dev` and `https://property.elitews.so`.** The API is `https://propertyapi.skynova.dev`. The bake log's "Public web URL" and "Public API base URL" rows can be filled in from E2–E6, as observations rather than assumptions.
- **There are three web paths to check, not one:**
  - `property.skynova.dev` through Cloudflare
  - `property.elitews.so` direct
  - [I] the origin IP with `--resolve`, which also reaches the app because Cloudflare isn't enforced at the origin.

  S2 is live only when all of them refuse.
- **A safe extra observable for S2:**
  - A parameterless, cookieless `GET /api/proxy-image` returns **400 `URL parameter is required`** today and must return **401 `Authentication required`** after the fix.
  - This shows the new code is running without sending any URL to the proxy.
  - The bake log's S2a check (`?url=<logo>` with no cookies → 401) remains the real proof of the refusal. Run it after this check.
- **Use a buildId as a deploy receipt.** Record each host's `\"b\":\"…\"` and the `Last-Modified` of `/_next/static/chunks/turbopack-*.js` before and after. Both must change, and the new `Last-Modified` must be the deploy time.
  - Cloudflare caches `/_next/static/*` (`cf-cache-status: HIT`, `Age: 304815`). Read the HTML buildId, which comes back `DYNAMIC`, and not a cached chunk. Or check the origin with `--resolve`.
- **Use API uptime as a restart receipt.** `GET https://propertyapi.skynova.dev/health` returns `uptime`. After the S1/S4 deploy it must drop to near zero. That proves the process serving the public API was restarted, which answers the `PM2_ID` doubt in DEPLOY-PATH §3 from outside. If it doesn't drop, the wrong process was restarted.
- **A green CI run is meaningless for the web app.** It has never deployed anything (E1). And `deploy.sh`'s `git pull origin main` would ship `04602d2`, not the S2 branch.

---

## Orchestrator check and follow-up (2026-11-06)

**Re-checked independently:**
- `property.elitews.so` resolves to `188.166.79.112`.
- Its headers are `Server: nginx/1.24.0 (Ubuntu)` and `X-Powered-By: Next.js`.
- `GET https://property.skynova.dev/api/proxy-image` with no parameters returns `400 {"error":"URL parameter is required"}`, so the unfixed route is served.
- `72fd83c` exists in `aksitsinc/fr-skyproperty`.

**S2 is re-cut onto the served commit:** branch `fix/s2-proxy-image-served` on `aksitsinc/fr-skyproperty`, which is `72fd83c` plus:
- `669e23f`, the test;
- `79e1274`, the fix.

Both are cherry-picks of `0ec50d1` and `51bed6d`, they change only 3 files, and they are pushed. Red/green on that base:
- at `669e23f`, 21 tests pass and 15 fail;
- at `79e1274`, 36/36 pass (`node --experimental-strip-types --test lib/proxy-image-url.test.mjs`);
- `tsc --noEmit` is clean.

The push triggered no workflow run, because the workflow runs only on `main`. **`fix/s2-proxy-image-served` is the S2 branch to deploy.** `fix/s2-proxy-image-live` (base `04602d2`) is superseded, because it would also ship `39836bb` and `04602d2`. Nothing was deployed.
