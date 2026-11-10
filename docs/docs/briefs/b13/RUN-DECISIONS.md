# Brief 13: run decisions

Agreed with the owner in the opening grilling (2026-11-10), before any section started.

1. **Order.**
   - Section 1 (the pattern catalogue) and its Opus review run first and alone.
   - The web integration line is `phase-0/screens`, cut from `spike/b12-demo-web` @ `9349fe3`.
   - The screen sections build against sukaan-api `phase-0/boundaries` @ `fcf7f55` (Brief 12's green tip). They start only once the DOM-snapshot harness exists.
2. **A switched-off module is hidden,** following `withInHouseUtilityRoutes` (`SidebarRoutes.tsx`).
   - read_only shows the section with no write actions.
   - The departure from ADR-008's "shown locked" is recorded in ADR-008 itself.
3. **The unit's whole life is a "History" section** on `app/dashboard/admin/units/_components/UnitDetailView.tsx`.
   - It reads `GET /admin/units/:unitId/history` and uses the page's own `Section` component.
   - It renders **only when the unit has an association or sale role**, so every rental-only unit renders exactly as today.
   - Built by Fable and proven by the harness.
4. **Portals.**
   - Admin gets everything.
   - Platform gets the switch screen.
   - The owner portal gets the association levy statement and receipts, following the owner rent statement.
   - Manager and tenant are unchanged (round-9 note).
5. **The PM proof.**
   - A **diff guard** runs on every section branch. It fails if any existing file outside the catalogue's allowlist is touched.
   - A **DOM-snapshot harness** (puppeteer, already installed) signs in as each PM role on the seeded demo and visits every PM route. It normalises the HTML and requires an exact match against the baseline from `spike/b12-demo-web`. It runs at every landing of a shared or PM file.
   - `tsc`, `next build` and lint must be green per section.
   - Fable builds the harness after the catalogue review.
6. **The demo by clicking** is `npm run demo:click`.
   - It is a headless puppeteer walk of the real screens.
   - It saves a screenshot per step to `docs/demo/screens/`.
   - It fails on a missing button or on refusal wording that differs from the catalogue.
   - `DEMO.md` follows the same sequence.
7. **The component count** uses four classes:
   - **reused:** imported unchanged;
   - **extended:** a new prop that leaves every existing usage identical, harness-proven;
   - **local, following:** a new file in the route's own `_components`, whose header comment names the PM file it follows;
   - **new pattern:** any new file in a shared folder, or a local file with no named analogue.

   **The target is zero new patterns.** Each one is a round-9 question. Opus checks every "local, following" file against the analogue it names.
8. **Coordinate entry sends `coordinateDecimals`,** counted from the raw text as typed, not from the parsed number. The API already takes it (`double-sale.ts`).

## Decisions taken during the run
(one line each: two safe options, the smaller taken)
