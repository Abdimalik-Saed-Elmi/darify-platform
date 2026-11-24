# Brief 14, web builder C: report (not committed)

Branch: sukaan-web `spike/b14-c` (worktree `C:\dev\sukaan-wt\b14-c-web`), cut from `phase-0/screens` @ ab1e71a. Ports 27244 / 4244 / 3244. Demo API: `spike/b13-guide-seed-2` @ 2740c13, own worktree `C:\dev\sukaan-wt\b14-c-api`, own dbpath `C:\dev\sukaan-wt\.b14-c-scripts\mongo`.

Commits (none pushed from here; author abdimalik, no attribution line):
- `1a88f1d` new files: country and phone field, map picker, rules, tests.
- `06c3474` R9-30 in files the guard already accepts.
- `0e808f0` R9-30 in files NOT yet on the guard's accepted list (see "Guard").

## 1. R9-30: hide the write controls at read_only

Check used: `useAssociationUse()` and `useSalesUse()` from `app/dashboard/admin/module-access/_components/module-access-api.ts` (`readOnly`), exactly as `associations/_components/List.tsx` and `real-estate/listings/_components/List.tsx` already do. No new check.

The three named controls:
- "Cancel payment" and "Correct payment" on the levy payment receipt: `associations/[id]/_components/LevyPaymentDetailView.tsx`.
- "New offer" on the deals list: `real-estate/deals/_components/DealList.tsx`.

Driven at `read_only` (platform staff set both modules to read_only for Hamar Homes through the entitlements PUT; signed in as `ahmed@gmail.com`). Every association and real estate screen listed below was opened and its visible buttons and links read out (`C:\dev\sukaan-wt\.b14-c-scripts\{ro,full}-controls.json`). Further write controls that still showed, now hidden with the same check:

| Screen | Control hidden | File |
|---|---|---|
| Levy payments register | "Record Payment", empty-state "Record first payment", the per-row Cancel icon | `LevyPaymentList.tsx`, `LevyPaymentColumns.tsx` |
| Budgets | "Add Budget", "Run levies" link, empty-state "Add first budget", per-row Run levies and Cancel budget icons | `BudgetList.tsx`, `BudgetColumns.tsx` |
| Levy run | "Run levies" (sticky footer), "Exclude units" | `levy-runs/_components/RunLevies.tsx` |
| Reconciliation | "Run reconciliation" and its period controls | `LevyReconciliationPanel.tsx` |
| Deal detail | every action button (Take deposit, Start closing, Close sale, Correct deposit, Hand over unit, Withdraw, Fall through, Forfeit deposit) | `DealDetailView.tsx` |
| Hold detail | "Clear hold", "Uphold hold" | `holds/_components/HoldDetailView.tsx` |
| Title detail | "Edit location", "Add owner", the "Add evidence" upload section, "Open title chain" | `titles/_components/TitleDetailView.tsx`, `titles/[id]/page.tsx` |

Already correct before this pass (no change): association list and detail, listings list and detail.

Screens driven at read_only: association list, detail, owners, levies, flat payments, budgets, levy run, arrears, reconciliation, statements; three levy receipts; real estate listings, five deals (every state), the hold, two titles. After the changes the only controls left are read ones (View, Print, Download PDF, Notice, Back, filters, Exclude is gone). Not changed and not a button: the write screens reached by typing a URL directly (`/deals/new`, `/deals/[id]/reserve`, `/associations/new`, `/levy-payments/record`, `/listings/new`). Those are forms, not controls on a read screen; the API still refuses. Say if they should redirect at read_only.

Screenshots (`C:\dev\sukaan-wt\.b14-c-scripts\shots\`):
- read_only: `ro-payment-0.png` (receipt, no Cancel or Correct), `ro-re-deals.png` (no New offer), also `ro-deal-0..4`, `ro-hold-0`, `ro-title-0`, `ro-assoc-*`, `ro-re-listings`.
- full use, for contrast: `full-payment-0.png`, `full-re-deals.png`. Control lists confirm Cancel payment, Correct payment and New offer are present at full use and absent at read_only.

## 2. Shared country and phone field (new files, not wired)

- `lib/countries.ts`: 190+ countries, keyed by ISO-2 internally, stored as the English name (C2 default (a), no "Other"). Somalia first and the default. Dial code and map centre per country.
- `lib/country-phone.ts`: `phoneAfterCountryChange` (the code follows the country only while the number is empty or is only the previous code, C4) and `normalizePhone` (full international form, `0615 123 456` becomes `+252615123456`; an existing `+254...` keeps its own code).
- `components/ui/country-phone-field.tsx`: `CountrySelect` (existing `SearchableSelect`) and `CountryPhoneField`. Choosing Somalia fills +252; focusing an empty phone fills the country's code.
- Stores what the forms store today: country name string, phone string (now `+...` form).
- Follows: `searchable-select.tsx`, and the Input/Label pairing of `BuildingFormWizard.tsx`.

## 3. OpenStreetMap map picker (new files, not wired)

- `components/ui/map-picker.tsx` (client wrapper) and `map-picker-canvas.tsx` (leaflet and react-leaflet, loaded with `next/dynamic` ssr false), rules in `lib/map-picker-rules.ts`.
- Opens on the selected country (centre and zoom per country); follows the country when it changes and no pin is set.
- Tap places the pin; drag moves it. A pin writes six decimals as text.
- Typed coordinates (C10): the picker reuses `CoordinateFields.tsx` unchanged beside the map (latitude, longitude, accuracy, today's precision rules and note). Typed text is held as typed and moves the pin; a map that fails to load shows "The map could not load. Type the latitude and longitude below instead."
- Tiles from the OpenStreetMap tile server with attribution; the URL is configuration (`NEXT_PUBLIC_MAP_TILE_URL`).
- **Search is left out.** There is no search or geocoding endpoint on the API (`grep` for nominatim, geocode in `src` finds nothing), and C9's default says search goes through the API. The browser never calls Nominatim.
- `centre` prop opens the map on a Building's pin without placing a pin (C8). `onPinZoom` reports the zoom a pin was placed at, so the C6 precision rule can be applied by whoever wires the title chain.

**Defect to flag for C6.** `CoordinateFields` says "Counts as location evidence" for any reading of four or more decimals, so a pin dropped on a country-wide map (six decimals, kilometres off) shows that message. This is exactly the C6 concern. Nothing in this build records it as evidence (nothing is wired), but the picker must not be wired into the title chain before C6 is decided.

Proof: no non-PM demo route or story pattern exists in the app, so (a) component and rule tests: `lib/country-phone.test.ts`, `components/ui/country-phone-field.test.tsx` (10 tests passing under vitest), and (b) a temporary page `app/dashboard/admin/b14c-demo/page.tsx`, never committed, driven in a real browser (production build). Results (log `demo.log`, `demo2.mjs`):
- initial: Somalia selected, map on Somalia (`c-1-somalia-default-map.png`);
- focus on empty phone: `+252` (`c-2-...`);
- choose Kenya with only a code in the phone: `+254` and the map recentres (`c-3-...`);
- type `0615123456`, leave the field: `+252615123456`; change country to Kenya: number untouched;
- tap on the map: pin and `latitude 5.134715 / longitude 47.548828`; a second tap moves it (`c-4-tap-places-pin.png`);
- type `2.0300` / `45.3100`: kept exactly as typed, "Recorded to 4 decimal places, as typed" (`c-5-typed-coordinates-kept.png`).
- Drag of the pin was not driven: this machine's headless Chrome delivers no synthetic mouse input (see below); drag uses leaflet's `draggable` marker and `dragend`.

Environment note: puppeteer mouse and keyboard events were not delivered to the page on this machine (window not focused). Fixed in my script with `Emulation.setFocusEmulationEnabled`, DOM-dispatched clicks and `keyboard.sendCharacter`. Not an app defect.

## 4. Gates

- `tsc --noEmit`: clean on the new files and the first R9-30 edits; the later edits (RunLevies, hold, title, budgets) are covered by `next build`'s TypeScript pass.
- `next build` (production, as the harness): compiled successfully, TypeScript finished, no errors.
- vitest (the two new test files): 10/10.
- lint: `npx eslint` cannot start in this repo (a circular-JSON error in the eslint config, present on `phase-0/screens`); not run.
- `npm run guard`: **FAILS on 7 files**, all Brief 13 module files that the brief said the guard allows. The guard's "Brief 13: the modules' own screens" group lists 10 files, not every module file, so these exist on `phase-0/screens`, are not listed and are reported `M`:
  `associations/[id]/_components/LevyPaymentColumns.tsx`, `associations/budgets/_components/BudgetColumns.tsx`, `associations/budgets/_components/BudgetList.tsx`, `associations/levy-runs/_components/RunLevies.tsx`, `real-estate/holds/_components/HoldDetailView.tsx`, `real-estate/titles/[id]/page.tsx`, `real-estate/titles/_components/TitleDetailView.tsx`.
  They are all in commit `0e808f0`. `harness/allowlist.json` is protected, so I could not add them; the orchestrator must add these 7 paths to the accepted group at landing (or drop that commit). The other five edited files (LevyPaymentDetailView, LevyPaymentList, LevyReconciliationPanel, DealDetailView, DealList) pass.
- `harness:compare`: see "Harness" below.

## 5. Harness

Fresh seed on the day (plain `demo:reset`, no guide extras, same seed as the baseline; baseline `9e99c1a` captured 2026-11-11), production build, rate limiter pass-through, `node harness/dom-snapshot.mjs compare --parallel 2` on ports 4244/3244, all six logins. Log `C:\dev\sukaan-wt\.b14-c-scripts\compare.log`.

Result: identical 328, unfillable both times 12, status changes 0, missing 0, crash 0, new page 1 (`admin/b14c-demo`, the temporary page, since deleted), different 9. Verdict line "FAIL" is the 9 differences, none of which is a change to a PM page's markup:
- `admin/leases/[id]`, `manager/leases/[id]`, `admin/owners/[id]@first`, `manager/owners/[id]@first`, `manager/owners/[id]@plot-owner`, `platform/user/[view]`: a truncated record id printed on the page (`6af3d65d1726...` vs `6af4195e9e95...`, `ID 749F1DB0` vs `ID E3351096`, `6AF3D69F` vs `6AF4199F`). Different ObjectIds from a fresh seed; the harness only normalises full 24-hex ids.
- `admin/reports/maintenance-summary`: two chart bars swap order (Waberi Heights / Bakara Plaza), a seed-order artifact of the fresh reset.
- `platform/settings/email-templates`: the web origin in a template preview (`localhost:3100` vs `localhost:3244`), my port.
- `admin/real-estate/deals`: "Buyer name not available" now "Hodan Cumar Shire": Brief 13 run 2's deal-names change, landed on `phase-0/screens` after the baseline; not PM, not my change.
None of my changed files renders on any of these pages. A re-seed in the same month changes ids; the other 328 pages including every PM page I could affect are byte-identical, so no PM page changed because of this branch.

## 6. Notes for the orchestrator

- Money code: none touched. No ledger review needed.
- Guard: 7 paths to add (above).
- The login limiter (10 per 15 minutes) stalled my first click-through; restarting the API clears it. The harness API in `.b14-c-scripts\h\` uses the pass-through hook.
- What the brief got wrong: (1) "These are Brief 13 module files, so the guard allows them" is true for only 5 of the 12 files that needed the change. (2) "Cancel payment" and "Correct payment" were not the only write controls the deal detail, hold, title, budget, levy run and reconciliation screens showed at read_only; the list in section 1 is the complete result of the pass.
- Wiring (waits for the Fable builder, C5, C6): the field is `CountryPhoneField` (props `country`, `phone`, `onChange({country, phone})`); the picker is `MapPicker` (props `country`, `value: {latitude, longitude, accuracy}`, `onChange`, `centre`, `onPinZoom`). The temporary demo page is deleted before landing.
