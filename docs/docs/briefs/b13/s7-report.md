# Brief 13 section 7 report (s7): title evidence and double-sale holds

Branch `spike/b13-s7` (web worktree `C:\dev\sukaan-wt\b13-s7-web`), pushed; API worktree `C:\dev\sukaan-wt\b13-s7-api` (never edited). Ports 27207/4207/3207, all closed. Shots: `C:\dev\sukaan-wt\.b13-s7-scripts\shots\`. Logs in `C:\dev\sukaan-wt\.b13-s7-scripts\`.

## 1. Screens (all new files under `app/dashboard/admin/real-estate/`; `SidebarRoutes.tsx` untouched)
| Route | Row | Follows | Endpoints (under `/api/v1/admin`) | Shot |
|---|---|---|---|---|
| `titles` | 27 | `units/_components/List.tsx` | `GET units` (existing `fetchAllUnits`) | 01 |
| `titles/[id]` (id = unit id) | 27-30 | `units/[id]/page.tsx`, `UnitDetailView`, `ScheduleTable` | `GET sales/title/units/:unitId/chain`, `GET units/:id`, `PATCH/POST sales/title/chains/:id`, `POST .../links`, `POST .../evidence` (multipart) | 06, 07, 08 |
| `holds` | 31 | `financial/payments/_components/List.tsx` | `GET sales/title/holds` | 02 |
| `holds/[id]` | 31 | `UnitDetailView` (detail framing), `CreateInvoiceForm` FeedbackBlock | `GET holds/:id`, `GET holds/:id/print?format=json`, `POST holds/:id/resolve` | 03, 04, 05, 09, 10 |

Completeness (row 30): `CompletenessPanel` follows the account-balances HealthCheckPanel: grade pill and score in the title, a weighted segment bar, one tick or cross row per check, unmet rows in rose with the API's own "missing" sentence. Rows 29 and 32 (NONE): nearest-block versions as the catalogue names (signed `url` rendered as given, null or `file://` reads "not available to preview"; `CoordinateFields` follows the AutoGenerate reading input).

## 2. Component count
- Reused: `DataTable` + cells, `DataTableSkeleton`, `StatCard` (financial), business-kit `Section`/`StatusPill`, shadcn `Dialog`, `AlertDialog`, `Select`, `Input`, `Textarea`, `DateInput`, `fetchAllUnits` and `UnitRow` from units.
- Extended: none. Existing files modified: none (guard: 18 new files, OK).
- Local, following (each with a `// Follows:` header): titles: `TitleUnitList`, `TitleDetailView` (local `Section`/`DetailRow`), `CompletenessPanel`, `TitleEvidenceUpload` (LeaseAttachmentsSection), `TitleLocationDialog`, `AddOwnerDialog`, `CoordinateFields` (row 32), `title-types.ts`, `title-api.ts`; holds: `HoldList`, `HoldDetailView`, `ResolveHoldDialog` (hard-delete-confirm-dialog + cancel-with-reason, ruling 3), `hold-types.ts`, `hold-api.ts`; five `page.tsx` wrappers.
- New patterns: 0.

## 3. Refusals exercised (admin ahmed, seeded Plot 14A hold, SAME_ADDRESS, SAME_COORDINATES, SAME_PLOT)
Clear attempt inside the dialog (shot 04), the API's sentence in a red block plus a "Why" line:
"Hold <id> cannot be cleared by a user who raised or worked on deal <id>. Another user, who has not, must clear it." Why: a hold cannot be cleared by anyone who opened the deal, moved it, raised this hold, or is its buyer or seller ... Another administrator who has not touched this deal must clear it. Upholding is open to anyone, because it keeps the deal blocked.
The Clear button carries the rule beside it before any click (`clear-rule`). Uphold dialog (shot 05): red weight statement, note of at least 20 characters with a live counter, typed `UPHOLD`. Second admin yusuf.admin: held, then Upheld on my own database (shot 10: "Upheld: the sale stays blocked for good.").
The hold screen states each match with the API's summary sentence and the other unit's deal buyer (shot 03).

## 4. Coordinates
Typed 2.0469 / 45.3182: PATCH body carried `"coordinateDecimals":4` (latitude and longitude sent as the typed strings). Typed 2.0300 / 45.3100: `"coordinateDecimals":4` (trailing zero kept, from raw text). The larger of the two axes' places is sent, as the API's `typedDecimals` does. A saved reading is shown padded to its recorded decimals so an edit does not shorten it.

## 5. Round 9
Applied: R9-2 (no names beyond what the record carries; no person picker, new owners and witnesses are given by identity), R9-14 (refetch on open, `staleTime: 0`; null and `file://` urls handled; demo previews empty).
New candidates:
- C1. No endpoint lists title chains. `titles` lists units and `[id]` is the unit id. A chain list (or chain id on the unit read) would let the register show score and holder.
- C2. Holds return ids only for `raisedByUserId` and `resolvedByUserId`; the screen shows no "raised by" or "resolved by" name.
- C3. The clear refusal cannot be predicted from the data (deal events are not on the hold read), so it is explained after the API refuses, plus the standing rule note.
- C4. No latitude or longitude input precedent (row 32 NONE).

## 6. Evidence
- tsc: exit 0 (whole app). eslint (direct config): first run 1 error (unescaped apostrophe, fixed); re-run exit 0.
- `next build`: exit 0 (run before the apostrophe fix and the merge; the change is one entity).
- Guard: `npm run guard` OK after merging `origin/phase-0/screens` @ `e92d777` (18 new files, no M or D). Full harness:compare not run, per instruction.
- Click-through: all four routes plus the dialogs, shots 01-10 (puppeteer, ahmed and yusuf).
- Not exercised: evidence upload to a real file (no file picker driven), add-owner dialog, the printable record. Typed code paths only.
- Commits: `102adfa` (screens), `83326d6` (apostrophe), merge `2f01e0d`; pushed.
