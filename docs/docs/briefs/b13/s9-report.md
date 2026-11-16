# Brief 13 section 9, part one: the switch screens (rows 36 and 37)

Status: built, merged with `phase-0/screens` @ `e92d777`, pushed. **Not yet proven in a browser.** The click-through, refusal, lint and `next build` batches (`C:\dev\sukaan-wt\.b13-s9-scripts\batch.sh`, `batch2.sh`) never got the run slot (another agent held it) and the wait-loops were reaped for low memory. Nothing was restarted.

Branch `spike/b13-s9`, tip `d5f253c` (screens commit `ed2542c` + merge of `e92d777`). Web worktree `C:\dev\sukaan-wt\b13-s9-web`.

## 1. Per screen
| Screen | Route | Row | Follows | Endpoints | Screenshot |
|---|---|---|---|---|---|
| Platform module switch | `/dashboard/global/modules` | 36 | `global/(pages)/companies/(pages)/[id]/edit/page.tsx` (header, breadcrumb, "Company Status" Switch block) | `GET /api/v1/global/company/get`, `GET /api/v1/global/entitlements/companies/:id`, `PUT .../:id/:capability {status, reason}` via server `apiFetch` | none yet |
| Company module access | `/dashboard/admin/module-access` | 37 | `admin/users/_components/UserFormPage.tsx` and `UserForm.tsx` "Assigned buildings" checkboxes | `GET /api/v1/admin/module-access`, `PUT .../users/:userId/:capability {granted}` | none yet |

Menu: `SidebarRoutes.tsx` gains `SectionType.dataModule` (identical to `origin/spike/b13-s2`) and `data-module` on the section wrapper; "Modules" (`platform-modules`, id 880) added to `GlobalRoutes`; "Module Access" (`module-access`, id 881) added before "System" by a pure function when any module is on.

## 2. Component count
- reused: Breadcrumb, Button, Card, Label, Switch, Badge, Select, Table, Checkbox, Dialog, Textarea (`components/ui`), `adminToast`, `formatApiError`, `apiFetch` (both), `portal-link`.
- extended: `SidebarRoutes.tsx` (optional `dataModule`; guard-allowed).
- local-following: `ModuleSwitchPage.tsx`, `modules-api.ts`, `ModuleReasonDialog.tsx` (follows `components/cancel-with-reason-dialog.tsx`), `ModuleAccessPage.tsx`, `module-access-api.ts` (follows `bulk-bill-api.ts`), two `page.tsx`.
- new pattern: none.

## 3. Refusals
Designed, not yet exercised. Company screen toasts (`adminToast`, title "Could not update module access") the API sentence "Your company is not entitled to this module, so its access cannot be granted. Contact Sukaan to add it." Platform refusals use `adminToast` with the API sentence. The walk (`walk.mjs`) was written to drive this against an unsold Real Estate entitlement.

## 4. Round 9
Defaults applied: R9-18 (switched-off module hidden, not locked); R9-5 owner portal deferred. Candidates: (a) Phase 0 writes only active/read_only (ADR-043), so the platform Switch is Active vs Read only and cannot withdraw a module; (b) the unsold refusal is unreachable from the web, only by deleting the entitlement in the database.

## 5. Evidence
- tsc (whole app): exit 0, no errors.
- Guard: `npm run guard` OK (7 new files; one allowed modification, `SidebarRoutes.tsx`).
- NUL scan: clean. `harness:compare`: not run (integrator runs it).
- Lint, `next build`, click-through, screenshots: pending.
- Duplicate to merge at integration: `module-access-api.ts` vs section 2's hook under `associations/_components`.
- Processes: none of mine started; ports 27209, 4209, 3209 not listening. Run slot `.b13-run-slot` exists but is not mine (my scripts never acquired it).
