# Brief 13 phase 2: diff guard, DOM-snapshot harness, R9-1 null guards

**Date:** 2026-11-10. **Branch:** sukaan-web `spike/b13-harness` (from `origin/phase-0/screens` @ `9349fe3`). **Spec:** `docs/briefs/b13/RUN-DECISIONS.md` decision 5; `docs/ui/PATTERN-CATALOGUE.md` Appendix B (confirmed, docs repo `2a7833b`).

## 1. How to run

Everything lives in the web repo under `harness/` (new files, exempt from the guard by name) plus three entries in `package.json` `scripts`.

### The diff guard

```
npm run guard                       # = node harness/diff-guard.mjs
node harness/diff-guard.mjs --base origin/phase-0/screens
```

- Reads `harness/allowlist.json` (the only place the allowlist lives; it is a copy of Appendix B with the rule label per file). Never hard-coded.
- Compares the working tree (committed **and** uncommitted) against the merge base with the base ref (`git diff --name-status --no-renames <merge-base>`).
- A new file (`A`, or untracked) is always allowed. A modified or deleted file must be on the allowlist, or under an exempt prefix (`harness/`, `scripts/demo/`, `docs/demo/`). Two paths inside the exempt prefix are guard-protected and may not change on a section branch: `harness/allowlist.json` and `harness/baseline/` (a section may not widen its own allowlist or re-baseline).
- `package.json` is parsed on both sides, the `scripts` key removed, and the rest compared as JSON: any change outside `scripts` fails. A deletion of an allowlisted file fails.
- Exit 0 green, 1 violations (each printed with its status and the reason), 2 the guard could not run.

### The DOM-snapshot harness

Prerequisites: the demo seed on a local MongoDB, the API, and the web app **built and served** (`next build` then `next start`, not `next dev`). The harness ports used for this report: mongod 27195 (dbpath `C:\dev\sukaan-wt\.mongo-b13-harness`), API 4100, web 3100. The scripts that start them without editing sukaan-api are in `C:\dev\sukaan-wt\.b13-harness-scripts\` (`reset-b13.ts`, `start-api-b13.ts`, `web-b13.mjs build|start`; they pin `DEMO_MONGO_PORT`, `DEMO_MONGO_DBPATH`, `DEMO_API_PORT`, `DEMO_WEB_PORT`, point `DEMO_WEB_DIR` at a non-existent folder so the demo never starts `next dev`, and override `LOCAL_STORAGE_DIR` and `FRONTEND_URL` after `applyDemoEnv`). The web build bakes `NEXT_PUBLIC_API_URL=http://localhost:4100` in.

```
npm run harness:capture             # = node harness/dom-snapshot.mjs capture  -> harness/baseline/
npm run harness:compare             # = node harness/dom-snapshot.mjs compare  -> harness/.compare/current, diffs in harness/.compare/diffs
node harness/dom-snapshot.mjs compare --shots harness/r9-1-shots   # also screenshots every page that was crash-at-baseline
node harness/dom-snapshot.mjs capture --roles owner,tenant --out harness/.compare/trial
node harness/dom-snapshot.mjs compare --allow-crash                # a page still crashing is reported, not a failure
node harness/dom-snapshot.mjs ... --fresh-login                    # ignore the cached sessions
```

Environment: `HARNESS_WEB_URL` (default `http://localhost:3100`), `HARNESS_API_URL` (default `http://localhost:4100`), `HARNESS_PASSWORD` (default `12345678`, the seed's password; no other credential is written anywhere).

What one run does:

1. Enumerates every `app/dashboard/**/page.tsx` (route groups dropped) and assigns each to a portal by its first segment.
2. For each role (company admin `ahmed@gmail.com`, manager `hassan.manager@`, owner `abdirahman.owner@`, **plot owner** `faadumo.buyer@` (the buyer of Plot 14, whose only unit has no Building), tenant `hodan.tenant@`, platform staff `platform.staff@sukaan.test`) opens its own incognito context, signs in through the real sign-in form (`#email`, `#password`, submit, wait for `/dashboard/...`), and takes the API bearer token from `/api/auth/session` (no second login). Sessions are cached in `harness/.sessions/` (gitignored) because the API's login endpoint allows 10 attempts per 15 minutes per IP (`src/routes/authRoutes.ts`) and a full run signs six roles in; a cached session is verified by loading the role root and replaced when it has expired.
3. Fills dynamic segments from real seeded ids through the role's API (`FAMILIES` table in `dom-snapshot.mjs`: list endpoint + parameter; the first item **by id** so a re-seed picks the same relative entity). Unit routes get two instances, `@flat` (first unit with a building) and `@plot` (first unit without); owner routes get `@first` and `@plot-owner`. The manager portal re-exports the admin pages and rewrites `/api/v1/admin` to `/api/v1/manager`; where the manager API has no list the id is taken from the admin API and the manifest records `idSource`. A route that cannot be filled is recorded as `unfillable` with the reason.
4. Visits each page: `goto` until `load`, then **readiness** = no non-prefetch `fetch`/XHR in flight for 1 s, then the DOM unchanged over three serialisations 400 ms apart; if any request started while the DOM was settling (a dependent query, a client-side redirect) both are repeated; bounded at 40 s. In-flight requests are counted *inside the page* (`window.fetch` and `XMLHttpRequest` wrapped by `evaluateOnNewDocument`, router prefetches with the `Next-Router-Prefetch` header excluded), because the app's API calls are cross-origin (3100 -> 4100) and Chromium reports each CORS fetch twice to DevTools, one of which never finishes, so puppeteer's `networkidle0` / `waitForNetworkIdle` timed out on every admin page (40 s a page) before this was found. Viewport 1440x900, `prefers-reduced-motion: reduce` (framer-motion settles instantly), timezone `Africa/Mogadishu`, `Accept-Language: en-US`. Typical page: 3 to 10 s; chart pages up to ~25 s while recharts finishes animating (reduced motion does not stop it; the settle loop waits it out).
5. Classifies the page: `ok`; `crash` (Next 16's client-exception screen `<html id="__next_error__">`, "This page couldn't load"); `not-found` (HTTP 404); `redirected` / `redirected-to-sign-in` (final path differs; the landing page is still snapshotted and the final path recorded); `capture-error`.
6. Masks every element carrying `data-module` (replaced in the DOM clone by `<masked data-module="x">`), normalises, hashes (sha256) and writes `harness/<out>/<role>/<route>.html` plus `manifest.json` (per page: pattern, url, params, label, idSource, status, httpStatus, hash, file).

Compare mode captures into `harness/.compare/current`, then for every baseline page: `unfillable` must still be unfillable; `crash-at-baseline` must now render (fails unless `--allow-crash`); any other status must be unchanged and the hash equal, otherwise a unified diff is printed (first 60 lines) and written to `harness/.compare/diffs/<role>/<route>.diff`. New pages not in the baseline are listed as informational. `harness/.compare/report.json` holds the machine-readable result.

## 2. Normalisation rules (all in `normalise()` in `harness/dom-snapshot.mjs`)

| # | Rule | Why |
|---|---|---|
| N1 | `<script>`, `<noscript>`, `<template>` elements removed | RSC payload, inline data, nonces |
| N2 | `nonce` attributes removed | per-response |
| N3 | `/_next/static/<buildId>/` -> `HASH/`; chunk names -> `CHUNK.js|css`; font files -> `FONT.woff2` | build artefacts |
| N4 | React/Radix ids `«r1a»`, `:r1a:`, React 19.2's `_r_1a_` / `_R_1ccnpfbb_` -> `«RID»` | `useId` counters depend on hydration order |
| N5 | Mongo ObjectIds (24 hex) -> `OID_n`, numbered by first appearance per page | a re-seed produces new ids; the page's structure is what is compared |
| N6 | ISO timestamps -> `ISO_TS` | |
| N7 | relative times (`just now`, `5m ago`, `3 hours ago`, `in 2 days`) -> `REL_TIME` | `lib/format-compact-updated-at.ts` |
| N8 | today's date in every format the app prints (`MMM d, yyyy`, `d MMM yyyy`, `d MMM`, `yyyy-MM-dd`, `dd/MM/yyyy`, `M/d/yyyy`, `PPP`, long weekday form) -> `TODAY`, and a clock time right after it -> `HH:MM` | records created by the seed carry the capture day |
| N9 | sidebar skeleton random width (`components/ui/sidebar.tsx`) -> `N%` | `Math.random()` |
| N10 | elements with `data-module` -> `<masked data-module="x">` | Appendix B A1 harness rule; nothing else is masked |
| N11 | a newline between adjacent tags (no text between them) | diffs per element; whitespace text nodes untouched |
| N12 | HTML comments removed | React hydration markers (`<!--$-->`, `<!-- -->`) appear only when a boundary re-rendered on the client |
| N13 | inline `style` re-serialised canonically (`prop: value;`) | server writes `top:var(--x)`, the browser rewrites `top: var(--x);` once React touches it |
| N14 | attributes sorted by name per element | server JSX order vs client property-set order (`style` moves); same element |
| N15 | clock times (`11:07:16`, `11:29 AM`) -> `HH:MM` | the admin dashboard has a live clock; several pages print the capture time |
| N16 | `recharts<n>-` ids -> `rechartsN-` | recharts' global counter depends on how many charts mounted first (hydration order) |
| N13' | every inline `style` is re-serialised through the CSSOM (`el.style.cssText`) before the string rules | the server writes `#dbeafe` / `ellipse 120% 80%`, the browser rewrites `rgb(219, 234, 254)` / `120% 80%` once React touches the element |
| N6' | `datetime-local` values (`2026-11-10T12:02`, no seconds) also -> `ISO_TS` | stock-in and usage forms default to "now" |
| N17 | `<n> days` -> `N days` | ages and overdue counts computed from the seed's own timestamps tick over within the hour |
| N18 | `selected=""` dropped | React sets the property; the attribute appears only when the `<select>` re-rendered on the client |
| N19 | uptime `0d 0h 2m` -> `UPTIME`, `156.88 MB` -> `N MB` | the platform system page prints the API process's counters |
| N20 | `<style id="_goober">` (react-hot-toast CSS) emptied | its keyframes come out in insertion order |
| N21 | sonner's injected `<style>` emptied | two of them swap order between loads |

| N22 | hidden streamed Suspense segments (`<div hidden id="S:n">`) dropped (tag-balanced scan) | when hydration beats the stream, React client-renders the boundary and leaves the hidden copy behind (2 of 322 pages, once) |

**Readiness after an error.** React Query retries a failed request three times with 1 s, 2 s and 4 s pauses. A one-second quiet window took two report pages between attempts ("Loading report…" in one capture, the final "Internal Server Error" in the other). After any response with status 400 or more the quiet window is five seconds for the next ten seconds. Two admin reports (`reports/occupancy`, `reports/occupancy-vacancy`) answer 500 on the seed, and `GET /api/v1/manager/tenants` and `/manager/users` answer 500 for the manager; those error states are deterministic and are part of the baseline.

Added later: a `renormalise` mode (`node harness/dom-snapshot.mjs renormalise --out harness/baseline`) re-applies `normalise()` to an existing capture and refreshes the hashes; every rule is an idempotent transform of the serialised page (running it twice reports `0 changed`), so adding a rule does not require a 35-minute re-capture. Sessions: the API token behind `auth_token` lives two hours, and one determinism capture lost the admin half-way (24 pages `redirected-to-sign-in`, 14 `unfillable`, and the pages just before it showing "Loading…" where the API had started answering 401); a cached session is now restored only with 90 minutes left, and a page that lands on `/auth/sign-in` triggers one re-sign-in and a retry.

N12 to N14 were added after the first determinism trial (owner portal captured twice: 4 of 7 pages differed only by hydration markers, style serialisation and attribute order). N15, N16 and N13' were added after the first full double capture (41 of 322 pages differed: clock times, recharts ids, gradient colour forms, and data-dependent sections that turned out to be the API's general rate limiter answering 429 to the harness's thousands of calls, see section 3).

Not normalised on purpose: visible text, money, dates other than today, table order, hrefs (apart from ids), class names, SVG. A shared-component change to any of those is exactly what the harness exists to catch.

**The API rate limiters.** sukaan-api has three: the general one (`src/index.ts`, `RATE_LIMIT_MAX_REQUESTS`, 2000 per 15 minutes per IP in the demo environment), the login limiter (`src/routes/authRoutes.ts`, 10 per 15 minutes, hard-coded) and the `/auth/profile` limiter (same file, 100 per 15 minutes, hard-coded; the web shell calls `/auth/profile` on every page). A full capture makes thousands of calls in half an hour: the first double capture logged 4,772 general `429`s and, after the general limit was lifted by environment, 1,952 profile `429`s, each turning a page section into an empty or error state at random (the platform settings page showed "Member" instead of "GLOBAL_ADMIN", the owner dashboard lost its receivables card, a tenant list stayed a skeleton). The harness's API start script (`start-api-b13.ts`, outside the repository) therefore replaces `express-rate-limit` with a pass-through middleware through a `require` hook; sukaan-api is not edited. Anyone running the harness against an API started another way will see 429 noise. The session cache remains useful (six sign-ins per fresh run are still six).

Not normalised on purpose: visible text, money, dates other than today, table order, hrefs (apart from ids), class names, SVG. A shared-component change to any of those is exactly what the harness exists to catch.

Known limit: the seed places its months relative to the capture date ("last month", "current month"), so a baseline is comparable only against a seed reset in the same calendar month; a new month needs a re-baseline on `phase-0/screens`.

## 3. The baseline (`phase-0/screens` @ `9349fe3`, unchanged web code, fresh seed)

Committed as sukaan-web `f41d377` on `spike/b13-harness` (`harness/baseline/`, 316 page files + `manifest.json`).

| Login | Pages | ok | redirected | unfillable | crash-at-baseline |
|---|---|---|---|---|---|
| admin (`ahmed@gmail.com`) | 170 | 154 | 7 | 1 | 8 |
| manager (`hassan.manager@`) | 111 | 107 | 2 | 1 | 1 |
| owner (`abdirahman.owner@`) | 7 | 7 | 0 | 0 | 0 |
| plot owner (`faadumo.buyer@`) | 7 | 4 | 0 | 2 | 1 |
| tenant (`hodan.tenant@`) | 10 | 9 | 0 | 1 | 0 |
| platform (`platform.staff@`) | 17 | 16 | 0 | 1 | 0 |
| **total** | **322** | **297** | **9** | **6** | **10** |

Route files under `app/dashboard/**`: 319 `page.tsx`. The utility portal's 10 routes have no seeded `UTILITY_ADMIN` login and are listed in the manifest under `unfillablePortals`. The admin tree has 165 routes, captured as 170 pages because unit routes get `@flat` and `@plot` instances and owner routes `@first` and `@plot-owner`.

**Redirected (recorded with their landing path, compared like any page):** `admin/accounting`, `admin/accounting/opening-balances`, `admin/accounting/settings`, `admin/financial/payments/record`, `admin/leases/archive`, `admin/property-owners`, `admin/reports/profit-and-loss`, `manager/financial/payments/record`, `manager/leases/archive`.

**Unfillable (the seed has no such record):** `admin|manager facilities/[id]/edit` (no facilities), `platform audit-logs/[id]` (no audit logs), `tenant utility-bills/[billId]` (no tenant utility bills), `plotOwner maintenance/[id]` and `owner-invoices/[id]` (the plot owner has neither).

**Crash at baseline (Next's "This page couldn't load" client-exception screen), all R9-1:**

| # | Page | Why (file) |
|---|---|---|
| 1 | admin `/units` (Apartments list) | `floor-utils.ts:33` `unit.building.id` on the 4 plots |
| 2 | admin `/units/[id]` @plot (Plot 14) | `UnitDetailView.tsx:223` |
| 3 | admin `/units/[id]/edit` @plot | `UnitFormWizard.tsx:268` |
| 4 | admin `/unit-assignments` | `unit-assignments/_components/Column.tsx:80` |
| 5 | admin `/unit-assignments/[unitId]` @plot | `unit-assignments/[unitId]/page.tsx:82` |
| 6 | admin `/leases/new` | `LeaseForm.tsx:408` (`GET /units?forLeaseAssignment=true` includes the plots) |
| 7 | admin `/leases/[id]/edit` (HH-2026-001) | same `unitOptions` |
| 8 | admin `/owners/[id]/edit` @plot-owner | `owners/[id]/edit/page.tsx:507` |
| 9 | manager `/owners/[id]/edit` @plot-owner | same file through the manager portal |
| 10 | plotOwner `/my-unit/[unitId]` (Plot 14) | `property_owner/my-unit/[unitId]/page.tsx:137` |

The manager's `/units` and `/unit-assignments` do not crash: the manager API scopes units to the manager's buildings, so the plots never reach that portal. Also deterministic error states that are part of the baseline, not crashes: `admin/reports/occupancy` and `occupancy-vacancy` ("Internal Server Error", the API answers 500 on the seed), and the manager pages that call `GET /api/v1/manager/tenants` or `/manager/users` (500).

## 4. R9-1 null guards and option filters (step 4)

Applied by one replay script (`C:\dev\sukaan-wt\.b13-harness-scripts\apply-r9-1.mjs`, 56 exact once-only replacements in 22 files; it refuses to write if any anchor is missing or ambiguous) and committed as one revertible commit. Files, exactly the confirmed Appendix B section B list plus the two the orchestrator added (`OwnerLedgerTab.tsx`, `property_owner/my-unit/[unitId]/page.tsx`):

- `units/_components/`: `types.ts` (comment on `building` + `unit.building?.id ?? ""` in `unitToFormData`; the type stays non-null so files outside Appendix B keep type-checking), `floor-utils.ts`, `List.tsx`, `FloorColumn.tsx`, `FloorUnitsView.tsx`, `Column.tsx`, `UnitFormWizard.tsx`, `UnitDetailView.tsx`
- `unit-types/_components/AssignUnitTypeToUnitsDialog.tsx`
- `unit-assignments/_components/Column.tsx`, `List.tsx`, `AssignDialog.tsx` (option filter), `unit-assignments/[unitId]/page.tsx`
- `leases/_components/LeaseForm.tsx` (option filter + display), `ChangeUnitDialog.tsx` (option filter)
- `owners/_components/BulkAssignUnitsDialog.tsx` (option filter + display), `owners/new/page.tsx` (option filter), `owners/[id]/edit/page.tsx` (option filter + display), `owners/[id]/_components/OwnerUnitsTab.tsx`, `ServiceChargeDialog.tsx`, `OwnerLedgerTab.tsx`
- `property_owner/my-unit/[unitId]/page.tsx`

The pattern for a display read is `${u.building ? `${u.building.name} — ` : ""}${u.unitNumber}`: a unit with a building produces the identical string; a plot shows its number alone. A building link or a Building section is rendered only when there is a building (`UnitDetailView` header link and "Building" section; `UnitFormWizard` building banner; the owner portal's building card). `DetailRow` already hides a null value. Option filters are `.filter((u) => u.building)` before the `.map`.

Two judgment calls, both the smaller of two safe options, recorded for the owner:
1. `units/_components/Column.tsx`: the row's Delete action is rendered only when the unit has a building. Its mutation calls `DELETE /api/v1/admin/buildings/${unit.building.id}/units/${unit.id}`, which has no meaning without a building; hiding the button is the alternative to a request with `undefined` in its path. Rows with a building are unchanged (harness-proven).
2. `unit-assignments/[unitId]/page.tsx`: the row object passes `data.unit.building` through instead of rebuilding `{id, name}` from it, because the row type in `unit-assignments/_components/types.ts` is not on the allowlist and could not be widened; every read is guarded at the display site.

Gates: `tsc --noEmit` green; `next build` green (compile 5.3 min, its TypeScript pass 3.2 min); `npm run guard` green (22 allowlisted files + `package.json` scripts). **Lint could not be run on this tree at all, before or after the change:** `npm run lint` is `next lint`, which Next 16 no longer has (it treats `lint` as a directory name), and `npx eslint` crashes in `@eslint/eslintrc` ("Converting circular structure to JSON") on the unchanged `spike/b12-demo-web` tree too (checked in `C:\dev\sukaan-wt\b12-web`). This is a pre-existing repository defect, not one this branch introduced; it should go to the orchestrator as a repo issue.

### The identical proof after R9-1 (`npm run harness:compare --shots harness/r9-1-shots`)

Full compare of the R9-1 build against the committed baseline: **305 of 306 comparable pages identical**, all 10 crash-at-baseline pages now `ok` (screenshots committed under `harness/r9-1-shots/<role>/<route>.png`), 6 unfillable both times, no status change, no missing page. The one difference, `manager/notifications/sms-logs`, was a readiness flake under machine load (the API answers 404 four times with growing pauses; the page was taken between the third and fourth attempt showing "Loading…" where the baseline has "Route not found"); re-captured twice afterwards it was identical to the baseline both times (hash equal), and the page has no R9-1 file in it. Two normalisation rules were found by this run and added before the commit: N24 (recharts' draw-animation `stroke-dasharray`) and the cleanup of a placeholder an earlier version of N21 had left in the baseline (`platform/companies/new`, `platform/setting`, `platform/user/new`). The baseline was re-normalised (11 pages) and committed with them (`591ced1`), before the R9-1 commit (`32da758`).

## 5. The catch proof (step 5)

A throwaway one-character change on a PM table header, `app/dashboard/admin/tenants/_components/Column.tsx:219` `header: "Tenant"` -> `"Tenants"`, then `next build` (green) and `node harness/dom-snapshot.mjs compare --roles admin --only admin/tenants`: **FAIL**, one page different (`admin/tenants`, the diff is exactly `-<span>Tenant</span>` / `+<span>Tenants</span>`), its four sibling pages (`tenants/[id]`, `/create-user`, `/edit`, `/new`) identical. `npm run guard` on the same change: **FAIL** (`Column.tsx exists on origin/phase-0/screens and is not on the allowlist`). The change was reverted with `git checkout` and never committed; the tree was verified clean before the merge.

## 6. Commits and the merge (step 6)

On sukaan-web `spike/b13-harness` (all by abdimalik, no attribution lines):

| Commit | What |
|---|---|
| `24fd53d` | diff guard (`harness/diff-guard.mjs`, `harness/allowlist.json`), `npm run guard` |
| `86904a9` | DOM-snapshot harness (`harness/dom-snapshot.mjs`), allowlist from the confirmed Appendix B |
| `133edc2` | first baseline (superseded; it carried the rate-limiter noise) |
| `f5f1f67` | harness: in-page readiness, session cache and renewal, N15 to N22, renormalise, `--only` |
| `f41d377` | the proven baseline (322 pages, 306/306 deterministic) and the harness flags `--keep`, `--skip-existing`, `--parallel` |
| `591ced1` | N24 and the sonner placeholder cleanup; baseline re-normalised (11 pages) |
| `32da758` | **R9-1, one revertible commit**: the 22 files of Appendix B section B plus `harness/r9-1-shots/` (10 screenshots) |
| `e92d777` | **merge commit on `phase-0/screens`** (`git merge --no-ff spike/b13-harness`, pushed; `phase-0/screens` moved from `9349fe3` to `e92d777`) |

A section branch that merges `phase-0/screens` now gets the guard, the harness and the baseline; `npm run guard` on it uses `origin/phase-0/screens` as the base, so the R9-1 files and the harness files count as existing files from now on (the R9-1 files stay on the allowlist for the owner's confirm-or-revert).

Shutdown: web 3100, API 4100 and mongod 27195 were stopped at the end (clean `shutdown` to mongod) and `netstat` shows none of the three listening; no orphan headless Chrome of this run remains. The temporary integration worktree used for the merge was removed; `C:\dev\sukaan-wt\b13-harness` stays for the next harness run. The demo database folder `C:\dev\sukaan-wt\.mongo-b13-harness` is kept (a `start-api-b13.ts` start reuses it; a reset re-seeds). One API process of this run was started before the require-hook change and was later stopped by the system's memory reaper together with the web server and a capture; nothing of that is in the committed results.

## 7. What the brief got wrong, and what is next

- "waits for network idle" cannot be done with puppeteer's network idle on this app: the API is cross-origin and Chromium double-reports CORS fetches, and the production build prefetches every link. Readiness had to be measured inside the page (section 2).
- "run capture TWICE and require the two captures identical" found real faults each time and is the right rule; but the first failures were the API's three rate limiters and a two-hour session, not the pages. A harness run needs the API started with rate limiting off (`start-api-b13.ts`), or every run is noise.
- The brief lists the PM roles as five logins; a sixth (`faadumo.buyer@`, an owner whose only unit is a plot) was needed to see R9-1 in the owner portal at all, and unit and owner routes needed two instances each (`@flat`/`@plot`, `@first`/`@plot-owner`). Without those the baseline would have pinned zero owner-portal crashes.
- "lint green" is not achievable on this repository as it stands (section 4): `next lint` is gone in Next 16 and the ESLint flat config crashes on the unchanged tree. A repository fix is needed before any section can claim a lint gate.
- The seed places its months relative to the run date; a baseline is good for the calendar month it was captured in. The next re-baseline (on `phase-0/screens`, by the orchestrator, never by a section) is due on 1 December or when a shared-component change is accepted.
- Harness runtime: ~35 minutes for a full capture with all roles in parallel, ~55 with `--parallel 2`; a section can run `--roles admin --only <its routes>` in minutes for its own loop and the full compare once before landing.

### Determinism proof

Two full captures of the same build and seed, run one after the other (the second under the memory-pressure reaper, which killed it at page 307; the remaining 15 pages and 4 pages re-captured afterwards with `--skip-existing` / `--keep`): **306 of 306 comparable pages identical by sha256** (322 minus 6 unfillable minus 10 crash pages, which the compare excludes by design). Three earlier double captures were not identical and each fault was traced and fixed rather than tolerated: 41 differences (clock, recharts ids, gradient colour forms, and the API's rate limiters answering 429), 61 (profile limiter 429s plus the admin session expiring mid-run), 5 (clock in `datetime-local` inputs, `selected`, sonner/goober style order, uptime, React Query retry windows, a hidden streamed Suspense segment). Rules N15 to N23 and the readiness changes in section 2 are the result.
