# Brief 13 run 2, agent A: the six residual page differences and the Sukaan branding

**Date:** 2026-11-10. **Worktree:** `C:\dev\sukaan-wt\b13-brand-web`, branch `spike/b13-brand` cut from `origin/phase-0/screens` @ `8bd15bc`. **Scripts and logs:** `C:\dev\sukaan-wt\.b13-brand-scripts\`. **API for the comparison:** `C:\dev\sukaan-wt\b13-hist-api` (detached at `5ec0066`, the baseline's commit, started by the integration's `start-api.sh` with the rate-limiter pass-through), mongod 27195 on the baseline's own seed (`.mongo-b13-harness`, same calendar month), web 3100. Commits by `abdimalik`, no attribution line.

**Tip:** TIP_PLACEHOLDER.

## 1. Job 1: the six accepted residuals

### 1.1 The four head-order pages (`owners/[id]@first`, `@plot-owner`, `reports/communication/sms-delivery`, `pos/products/[productId]/edit`)

**Cause.** Only `<meta>` elements change place: `<meta name="next-size-adjust">` and the two `theme-color` entries (from the layout's `viewport` export) swap. Next 16 streams the layout's metadata and React hoists each `<meta>` into `<head>` in the order it resolves, so from one build to the next a few pages emit them in another order; the set of head elements is identical (the integration already showed 0 diff lines once the head lines were sorted). The pages' own code is not involved, and nothing a person sees changes.

**Closed in the harness, rule N25** (`harness/dom-snapshot.mjs`, `normalise`): the `<meta>` elements inside `<head>` are sorted among themselves, each keeping a meta slot; `<link>` and `<style>` are not reordered (stylesheet order is cascade order). Why it is safe: a `<meta>` is a name/property plus content declaration read by key; the HTML specification attaches no semantics to the relative order of metas (the only ordering rule, charset within the first 1024 bytes, is about the served document, not this snapshot). The set is still compared exactly: a meta added, removed or changed still differs.

**Proof before the slot was taken** (`node harness/normalise-check.mjs --current harness/.compare/current`, the integration's re-capture copied in): the baseline's stored hashes match its LF text on all 316 pages (0 mismatches, so re-hashing the baseline is sound), N25 changes 306 of 316 baseline pages (meta order canonicalised), and against the integration's capture the four head-order pages are **identical or masked-only** (23 identical, 25 masked-only of the 52 pages that capture holds; the 4 pages the check still listed are the two flakes below and the two `owners/[id]/edit@plot-owner` crash-at-baseline pages, which have no comparable baseline). Then the full compare (section 3).

Compare mode no longer needs a `renormalise` of the protected baseline for a new rule: it re-applies `normalise` to the baseline page (every rule is idempotent) and strips the CRLF a Windows checkout adds before hashing, which also fixes the CRLF-polluted diffs the integration report mentions.

### 1.2 The two flakes, pinned as known defects

- **R9-33** (committed first as R9-22, renumbered at the orchestrator's request) `admin/reports/meter-readings`: `GET /admin/financial/utility-charges/report` answers 500 on the seed, `TypeError: Cannot read properties of null (reading 'name')` at `UtilityChargeController.ts:460` (`u.building!.name`; the four plots have no Building, the API-side twin of R9-1). Pre-existing: the baseline shows the error card. The manager mirror answers 200 (units scoped to buildings).
- **R9-34** (first R9-23) `manager/notifications/sms-logs`: the manager portal re-exports the admin page; `api-client.ts` rewrites `/api/v1/admin` to `/api/v1/manager`; `Manager.Routes.ts` mounts no `/sms` router, so the API answers 404 `Route not found` every time. Pre-existing: the baseline shows `Route not found`.

Both entries are appended after the orchestrator's R9-32 in `docs/questions/PHASE-0-questions-round-9.md` (uncommitted there, as asked; the numbers R9-22/R9-23/R9-28 are in docs commits `8b71402` and `5739813` from before the renumbering), with the log lines (`.b13-int-scripts/api.log` 85755/86094/86156 and 61432/61567) and the baseline behaviour. No default is applied (neither the API nor `managerRoutes` is edited in Brief 13).

**Harness change** (so the compare stops reporting them): the post-error quiet window is 8 s (was 5 s) for 20 s after the last error response (was 10 s), and the readiness deadline becomes 90 s (was 40 s) once any request has failed, so a slow failing report (the meter report took ~200 ms per attempt under load, the retry chain 7 s plus four round trips) reaches its final error state before the page is taken. Pages with no failed request are unchanged (40 s, 1 s quiet).

### 1.3 The other harness follow-ups

- **Id resolver for `associations/[id]`:** `FAMILIES` gains `associations/[id]` (first association by id from `GET /admin/associations`) and `associations/[id]/levy-payments/[paymentId]` (its first levy payment from `GET /admin/associations/:id/levy-payments`; unfillable with the reason when the association has none). The capture result for the five routes is in section 4.
- **GlobalRoutes marker:** what is built is `platform-modules` (S9). The code stays; the other side now agrees: Appendix B A.1 of `PATTERN-CATALOGUE.md` and the rule text in `harness/allowlist.json` say `platform-modules`; RUN-DECISIONS decision 2 carries the note (decision 21).

## 2. Job 2: the Sukaan branding

### 2.1 What changed (visible only), 51 existing files + the allowlist entry

Text, `SkyProperty` -> `Sukaan` (59 occurrences in 27 files): `app/layout.tsx` (BRAND.name, so the `<title>` default and template, `application-name`, `apple-mobile-web-app-title`; the description, keywords, authors, creator), `app/manifest.ts`, `public/manifest.json`, `app/sidebar/_components/SidebarLogo.tsx` (2 alts), `app/auth/components/SignInHeroPanel.tsx` (alt, wordmark line), `app/auth/sign-in/_components/AuthShell.tsx` (2 alts, wordmark line, two copyright lines), `app/loading.tsx`, `app/not-found.tsx`, `app/sidebar/app-sidebar.tsx`, `app/dashboard/shadcn_components/app-sidebar.tsx`, both `team-switcher.tsx`, `PWAOfflineIndicator.tsx`, `global/(pages)/setting/page.tsx` (appName default, copy), `EmailTemplatesPage.tsx` (`PLATFORM_NAME`), `IntegrationSetupCards.tsx` (4 test-message defaults), `WhatsAppWebPanel.tsx` (2), `exportMeterReadingsExcel.ts` (creator fallback), `components/pdf/financial/InvoicePdf.tsx`, `PaymentReceiptPdf.tsx`, `shared/PdfFooter.tsx`, `pdf/invoice/document.tsx`, `pdf/receipt/document.tsx`, `pdf/test-document.tsx` ("SkyProperty Travel" -> "Sukaan"), `templetes/boardingPass.tsx`, `app/api/notifications/otp/route.ts` (template, from-name, subject), `booking-confirmation/route.ts`. The tagline "Smart Property & Payment Platform" and the brand colours `#0078f0` / `#002888` are not part of the change.

Images, same canvases and file names, so no `src`, `width`, `height` or layout changes anywhere:
- `public/logo.png` 1262x445 opaque white (the SkyProperty file is opaque white and the sidebar shows it as a white box on the dark rail): the key mark (`logo-mark.png`) at the left and the word **SUKAAN** cropped from the owner's wordmark line in `logo-cover.png` (columns 0-296, rows 680-742; no new typography) to its right. The whole cover scaled into this 2.84:1 slot would make the wordmark about 5 px tall at the sidebar's 36 px; the plain-scale alternative is kept at `C:\dev\sukaan-wt\.b13-brand-scripts\logo-plain-scale-alternative.png` if the owner prefers it (one-file swap). **Note for the owner:** the cover's wordmark reads "SUKAAN PRORPERTY L.L.C" (a typo in the prepared asset); it is not used in the product images.
- `public/sky-logo.png` 863x789 opaque white: the mark alone, contained at 86% height.
- Every icon regenerated by the repository's own `scripts/generate-pwa-icons.mjs` from `sky-logo.png`: `public/favicon.ico`, `favicon.png`, `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `public/icons/*` (13 files), `app/icon.png`, `app/apple-icon.png`, `app/favicon.ico` (its content hash appears in `<link rel="icon" href="/favicon.ico?favicon.<hash>.ico">` on every page: declared to the compare).
- `public/sw.js`: only `CACHE_NAME` `skyproperty-v3` -> `skyproperty-v4`, so an installed PWA re-installs the worker and drops the precached SkyProperty images (`/logo.png`, `/sky-logo.png`, the icons are cache-first). Script: `C:\dev\sukaan-wt\.b13-brand-scripts\make-logos.mjs`.

### 2.2 Identifiers and non-visible hits left as they are

| Hit | Class | Why left |
|---|---|---|
| `components/providers/company-currency-provider.tsx:8` `STORAGE_KEY = "skyproperty.companyCurrency"` | identifier (localStorage key) | renaming it would reset every user's chosen currency |
| `public/sw.js:2` cache-name prefix `skyproperty-` | identifier (cache name) | the version suffix was bumped; the prefix is invisible |
| `.github/workflows/deploy.yml:14,29`, `scripts/deploy.sh:2,5,8,12` `/root/fr-skyproperty` | identifier (server paths, workflow name) | deploy configuration of the predecessor host (ADR-049) |
| `components/business-kit/index.ts:2`, `components/pdf/financial/theme.ts:1`, `components/pwa-registration.tsx:6`, `public/sw.js:1` | code comments | not visible |
| `PWA_SETUP.md:1,19` | developer notes | not product-visible |
| `public/sky-logo.png`, `public/logo.png` file names | identifier (URL paths precached by the service worker, referenced by `generate-pwa-icons.mjs`, `PdfBrandingEditorColumn.tsx`) | kept so no `src` changes and the layout proof is exact |

No hit for `sky property` or `sky-property` apart from the deploy paths above.

### 2.3 The allowlist and the catalogue

- `harness/allowlist.json`: new `accepted` group named "Brief 13 run 2: product name and logo, SkyProperty to Sukaan, visible text and images only" with the 51 paths and the rule; the guard (`diff-guard.mjs`) reads `accepted` groups the way it reads the r91 groups. The A.1 rule text now says `platform-modules`.
- `docs/ui/PATTERN-CATALOGUE.md` Appendix B: item A.4 (the same entry), the A.1 marker correction, the counts line.
- `docs/briefs/b13/RUN-DECISIONS.md`: decisions 20 (harness changes), 21 (marker), 22 (branding accepted and re-baselined).

### 2.4 `harness:compare --expect-rename`

`node harness/dom-snapshot.mjs compare --expect-rename "SkyProperty=>Sukaan,favicon.<old>.ico=>favicon.<new>.ico"` applies exactly the declared substitutions to the baseline text (after re-normalising it), hashes, and compares with the current page; the report prints how many baseline pages each substitution touched. A page whose only remaining difference is the `<masked data-module="…">` / `</masked>` placeholders (the baseline predates the module sections) is classed **masked-only**, not a failure; anything else is DIFFERENT with the diff. `report.json` carries `renames`, `identicalRenormalised`, `maskedOnly`.

## 3. Gates on the tip

GATES_PLACEHOLDER

## 4. The one full compare and the re-baseline

COMPARE_PLACEHOLDER

## 5. Commits

COMMITS_PLACEHOLDER

## 6. What the brief got wrong, and what is next

- "Prove all four identical": under N25 they are, but N25 reorders metas on 306 of 316 baseline pages, so the proof had to re-normalise the baseline on the fly in compare mode rather than touch the protected `harness/baseline/` on a branch; the re-baseline at the end makes the point moot.
- The branding compare cannot be "the one declared substitution" alone: the favicon's content hash is in every page's head, so a second, mechanical substitution (old hash to new hash) is declared with it. Nothing else was needed.
- The meter-readings 500 is not only a flake class: it is the server-side R9-1 (`u.building!.name`), now R9-22 for the API line.
- `npm run guard` on this branch reports the two guard-protected paths (`harness/allowlist.json`, `harness/baseline/`) as violations by design; both are changed under the orchestrator's authority for this landing and are green again once `phase-0/screens` moves (the guard measures from the merge base).
