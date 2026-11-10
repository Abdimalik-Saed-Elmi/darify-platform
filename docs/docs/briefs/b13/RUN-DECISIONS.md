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
1. (Catalogue review) Ruling 1: PM files that dereference `building` unconditionally get null guards; units with a building render byte-identically (harness-proven); the baseline records today's crashes as "crash at baseline" and they must render after the fix. File list in catalogue Appendix B section B.
2. (Catalogue review) Ruling 2: new menu entries are additive and carry `data-module` markers (`assoc`, `sales`, `platform`, `module-access`, `history`); the harness masks exactly those elements. (Run 2: the platform marker as built is `platform-modules`; Appendix B and the allowlist text now say so, decision 21.)
3. (Catalogue review) Ruling 3: shared dialogs are not extended; Dialogs that need other wording or fields (exclusion, deposit correction, module switch, hold uphold) are local dialogs following `CancelWithReasonDialog` / `HardDeleteConfirmDialog`, named in a header comment.
4. (Catalogue review) Ruling 4 and review 16: the levy run's analogue is `GenerateOwnerInvoices.tsx`, not the rent run; where they differ the owner run wins (period-only commit, success toast, "Last result" button, `preventAutoClose` and `loadingLabel`). Inputs are shown before the confirm; nothing is apportioned in the browser.
5. (Catalogue review) Ruling 5: the owner-portal levy statement and menu entry are deferred (R9-5).
6. (Catalogue review) Ruling 6: no id is shown as a display; names are resolved from existing endpoints or the column is marked a round-9 gap (R9-2).
7. (Catalogue review) Ruling 7: the acknowledged-shortfall 400 shows the API sentence in the standard red toast; the acknowledged path waits for R9-16.
8. (Catalogue review) Ruling 8: no Delete row action and no hard-delete dialog on association or sales records; edits use PATCH.
9. (Catalogue review 10) A new menu `SectionType` built by a pure function is a small extension of `withInHouseUtilityRoutes` (which only appends sub-items); the section shows when `currentUse.use` is not `none` and the user's own module access is granted; `read_only` uses a `readOnly` prop as `property_owner/owner-invoices/page.tsx:30-45` does.
10. (Catalogue review 24) An excluded unit's shortfall takes the amber tone ("waiting or owed"), not the red of a failed skip.
11. (Catalogue review 15) `package.json` (scripts block only) is on the allowlist for `demo:click` and the harness; harness, diff-guard and demo files are new files exempt by name.
12. (Re-check N1) The `LeaseForm` guard and the other unit-offering forms and dialogs (`ChangeUnitDialog`, `AssignDialog`, `BulkAssignUnitsDialog`, `owners/new`, `owners/[id]/edit`) omit building-less units from their options, so a plot cannot be leased from the web this run; display guards cover only the files in catalogue Appendix B section B.
13. (Re-check N2) Platform screens toast through `adminToast`, not `sonner` (no sonner Toaster is mounted); row 36's analogue is the Switch saved with the form.
14. (Re-check N3) New menu entries are top-level sections only; `SectionType` gains an optional `dataModule?: string`, emitted as `data-module` on the section wrapper only when set (the one named extension of `SidebarRoutes.tsx`).
15. (Re-check N4) R9-1's null guards are an exception to the brief's "no PM screen file is edited", taken under section 1's shared-component rule, as one revertible commit, for the owner to confirm or revert.
16. (Re-check N6, N7, N9) R9-12 uses the existing one-decimal `formatPercent` plus the `quotaSum` total; R9-17 rests on ADR-008; business-kit analogue blocks (rows 17, 23, 30) are used unchanged inside `ui/` screens, and `ProgressRail` is followed as it is (hidden below `lg`, R9-20).
17. (Re-check 2, orchestrator) An existing assignment can still be edited on a plot, because the edit-mode `AssignDialog` takes its unit from the row. So `owners/[id]/_components/OwnerLedgerTab.tsx` and the owner portal's `property_owner/my-unit/[unitId]/page.tsx` join the display guards, the second because it crashes on the seed today for every plot owner. **The catalogue is CONFIRMED** (Opus, re-check 2, both additions applied by the orchestrator as the reviewer allowed).
18. (The owner, during the run) **Lint is not a gate in Brief 13.** `next lint` was removed in Next.js 16, and the repo's eslint config crashes on the base branch (`phase-0/screens` and its parent), so lint has never been runnable as a gate this run. Requiring it produced only false blockers. Sections that ran a substitute flat config report it as information, not a gate. The gates are the diff guard, tsc, `next build` and the PM comparison. The broken config is a pre-existing defect, filed as Phase 1 task P1-LINT.
19. (The owner, during the run) **The per-section verification queue is stopped.** Every section has pushed its code. The remaining screenshots and refusals (S4's money exercise, S2's quota-sum refusal, the S5, S6 and S9 walks, the History shots) move into the integration pass, as the PM comparison did. Whatever is still unverified after that is listed in `docs/DEMO.md`.
20. (Run 2, agent A) The harness gains N25 (the `<meta>` elements of `<head>` sorted among themselves: Next 16 streams metadata and the relative order of metas carries no meaning), an 8 s post-error quiet window over 20 s with a 90 s readiness deadline once a request has failed (the two retry-window flakes, R9-22 and R9-23, are now captured in their final error state), an id resolver for `associations/[id]` and `[id]/levy-payments/[paymentId]`, and `compare --expect-rename "A=>B"` (a declared substitution applied to the baseline text only; compare also re-normalises the baseline with the current rules and classes a page that differs only by `<masked data-module>` placeholders as masked-only). Offline check: `harness/normalise-check.mjs`.
21. (Run 2, agent A) The `GlobalRoutes` marker is `platform-modules` as S9 built it; Appendix B A.1 and the allowlist rule text were corrected to match (the code was not changed: both values are masked alike, and the built value is the more descriptive one).
22. (Run 2, agent A) The Sukaan branding (Appendix B A.4) is an accepted shared change: proven by one full compare under the declared substitution `SkyProperty=>Sukaan` (plus the favicon content hash), then re-baselined on the branded tip with the orchestrator's authority; later work compares against the Sukaan baseline.
