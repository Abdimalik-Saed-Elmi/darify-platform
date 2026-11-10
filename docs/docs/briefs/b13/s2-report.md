# Brief 13 section 2 report: the association and its owners

Branch `spike/b13-s2` (web), commit `a589844`, pushed. Worktrees `C:\dev\sukaan-wt\b13-s2-web`, `b13-s2-api`. Scripts `C:\dev\sukaan-wt\.b13-s2-scripts\`.

**Status: built and committed; evidence (tsc, build, screenshots, refusal) PENDING the run slot** (see Evidence).

## Route paths chosen (sections 3 and 4 must match)
Built by me:
- `/dashboard/admin/associations` list; `/associations/new`; `/associations/[id]` detail with the unit roster; `/associations/[id]/owners` owners register.

Menu entries (all in `SidebarRoutes.tsx`, section "Association", `dataModule: "assoc"`), flat routes that take the association as `?association=<id>`; sections 3 and 4 build these pages and each needs its own in-page association picker:
- `/dashboard/admin/associations/budgets` (Levies > Budgets), section 3
- `/dashboard/admin/associations/levy-runs` (Levies > Levy Run), section 3
- `/dashboard/admin/associations/payments` (Levies > Payments), section 4 (receipt: `payments/[paymentId]` suggested)
- `/dashboard/admin/associations/arrears` (Levies > Arrears), section 4
- `/dashboard/admin/associations/statements` (Statements > Owner Statements), section 4
- `/dashboard/admin/associations/reconciliation` (Statements > Reconciliation), section 4

Static segments win over `[id]`, so no clash. Until sections 3 and 4 land, those six menu links 404 on this branch.
Menu ids: 810, 811 (8111-8114), 812 (8121-8122). Entry shows only when `GET /admin/module-access` gives `currentUse.use !== "none"` and the signed-in user's own `access.assoc.granted` is true (`users[].id === session.user.id`); `read_only` sets `readOnly` via `useAssociationUse()`, which hides New Association and Edit. Hook is `associations/_components/module-access-api.ts` (exports `useModuleAccess`, `moduleUseFor`, `useAssociationUse`) for the other sections to reuse once merged (same file path on every branch would conflict; section 3/4 may import it after integration).

## Per screen
| Route | Row | Follows | Endpoints |
|---|---|---|---|
| `/associations` | 1 | `buildings/page.tsx`, `_components/List.tsx`, `Column.tsx` | `GET /admin/associations` |
| `/associations/[id]` | 2, 4 | `buildings/[id]/page.tsx`, `BuildingDetailView.tsx`; roster table with `<tfoot>` total as `TenantReceivablePanel.tsx` | `GET /admin/associations/:id` |
| `/associations/[id]/owners` | 3 | `tenants/page.tsx`, `tenants/_components/List.tsx` | same read, grouped by person |
| `/associations/new` | 1 | `financial/expenses/_components/ExpenseForm.tsx` in `FinancialFormShell` | `POST /admin/associations`, `GET /admin/units` (existing `fetchAllUnits`) |
| edit dialog on detail | 2 | `expense-categories/_components/List.tsx` dialog | `PATCH /admin/associations/:id` |
| menu | 38 | `withInHouseUtilityRoutes` / `bulk-bill-api.ts` | `GET /admin/module-access` |

Screenshots: `C:\dev\sukaan-wt\.b13-s2-scripts\shots\` (pending).

## Component count
- reused: `DataTable`, `DataTableSkeleton`, `data-table-cells` (StackedCell, StatusPill, ActionIconBtn, columns), `FinancialFormShell`, `fetchAllUnits`, `Dialog`, `Select`, `Checkbox`, `DateInput`, `Input`, `Label`, `Button`, `Badge`, business-kit `surface/td/th/tr/num/StatusPill`, `formatPercent`, `formatOwnerInvoiceDate`, `adminToast`.
- extended: none. (`SidebarRoutes.tsx` gains optional `SectionType.dataModule`, the one named extension, plus a pure `withAssociationSection`.)
- local-following (all under `app/dashboard/admin/associations/`): `page.tsx` (buildings/page.tsx), `_components/List.tsx` (buildings List), `Column.tsx` (buildings Column), `[id]/page.tsx` (buildings/[id]/page.tsx), `AssociationDetailView.tsx` (BuildingDetailView), `[id]/owners/page.tsx` + `OwnersList.tsx` (tenants), `AssociationForm.tsx` + `new/page.tsx` (ExpenseForm), `EditAssociationDialog.tsx` (expense-categories dialog), `types.ts` (buildings types), `association-api.ts`, `module-access-api.ts` (bulk-bill-api.ts).
- new patterns: 0.

## Refusals
Create with quotas not adding to 100%: API sentence "Participation Quotas refused: {reasons}" via `adminToast` red toast, no new component. Capture pending.

## Round 9
Applied: R9-2 (owners come from `owners[]`, no ids shown), R9-7 (no property shown), R9-8 (no Contact column), R9-12 (one-decimal `formatPercent`, total from `quotaSum`), R9-13 (owner-invoice date formatters). No new candidates, except notes:
- Candidate: `GET /associations/:id` returns `buildingId` only, so the roster shows "Unit N / Floor n" with no building name (same class as R9-9).
- Candidate: the web lint script is broken at baseline (`next lint` is gone in Next 16 and `eslint` crashes on the legacy config); I linted with `eslint-config-next` flat config from the scripts folder.
- Not built: membership change (attach, detach, new quota schedule) UI; `POST /associations/:id/membership` has no screen yet.

## Evidence
- Name-status check: only `M app/sidebar/_components/SidebarRoutes.tsx`; everything else is new files. Green.
- Lint (flat config workaround): clean on my files after fixing a set-state-in-effect finding; one pre-existing unused `Layers` warning in `SidebarRoutes.tsx`.
- tsc, `next build`, click-through screenshots, refusal capture, harness: pending (waiting for the run slot).
