# W1 report: the registration screen (Brief 16 item 5)

Branch `spike/b16-w1` @ 0a2ba69 (cut from phase-0/screens 27f8984), pushed. Not type-checked or built (no node_modules, by instruction): tsc, lint and the guard still have to run in the slot.

## Existing files modified (guard allowlist reasons)
- `app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx` (+23/-1): the STEPS entry "Businesses", the state hand-off (`useBusinessesStep`), one call at the end of `uploadMedia` (`businesses.saveAll`), one `problem()` check in `handleSave`, one render line, and `onSuccess` does not redirect while a business failed. No existing step, field or handler changed.
- `app/dashboard/admin/buildings/_components/building-validation.ts` (+4): `"businesses"` added to `BuildingStepId`, `STEP_FIELD_KEYS` (empty list) and `STEP_ORDER`. Needed because `STEP_FIELD_KEYS` is `Record<BuildingStepId,...>` and the wizard indexes it by step.

## Files created (all under `buildings/_components/`, each with a `// Follows:` header)
- `BusinessesStep.tsx` (follows the wizard's step bodies and Switch rows; LockedStep; CreateInvoiceForm FeedbackBlock; AssociationForm quota list; BulkAssignUnitsDialog unit table)
- `businesses-state.ts` (follows AssociationForm's state-beside-mutation and floor-utils `fetchAllUnits`), `businesses-api.ts` (follows `title-api.ts`), `businesses-types.ts` (follows `title-types.ts`)
- `EndAttachmentDialog.tsx` (follows `cancel-with-reason-dialog.tsx`, pattern 11 row 3)
- `PersonSelect.tsx` (follows the Building picker in `BulkAssignUnitsDialog`)
- `TitleChainDialog.tsx` (follows `TitleLocationDialog.tsx`)

## Components: created versus reused
Created: 4 UI components (`BusinessesStep`, `EndAttachmentDialog`, `PersonSelect`, `TitleChainDialog`), 3 non-UI files, plus local copies inside `BusinessesStep.tsx` of `Field`, `SectionHeader`, `FeedbackBlock`, `Detail` (DetailRow), `LockedRow`, `Row`, `EndedList` (7 small local helpers; Field, SectionHeader, FeedbackBlock, DetailRow, LockedStep are declared-local copies as the catalogue prescribes). New patterns: 0 (PersonSelect is the "persons picker" the catalogue says has never existed; it is the nearest following version).
Reused unchanged: Switch, Checkbox, Input, Textarea, Label, Select, Button, Dialog, SearchableSelect, DateInput, CurrencyIcon, `CoordinateFields` + `coordinateError` + `typedDecimals` (title form pieces), `useModuleAccess` / `moduleUseFor`, `useMoney`, `minorToMajor`, `formatOwnerInvoiceDate` / `formatOwnerInvoicePeriod` (the UTC-day formatters), `fetchAllUnits`, `sortByUnit`, `adminToast`, `formatApiError`, `apiFetch` (about 22).

## What is built
Three Switch rows: Real Estate (all fields; defaults to all units, no `unitIds` sent), Association (dates, voting rule, quorum percent to basis points, shared-parts checklist with "other" name, committee rows of person + office + term, per-unit quota list with running total, refused unless exactly 100%), Property Management (start date + unit multi-select; hint pointing to Owners fee settings and Users manager assignment). Locked at Current Use none (Lock icon, "This needs the {name} module.", switch disabled, nothing fetched); read_only shows what is in force with no write controls. Edit mode loads `GET .../attachments`, shows each open attachment's fields, lists ended periods read-only with both dates; clearing a tick opens the end-date dialog and calls `.../attachment/end`; a refusal shows the API's sentence in the red FeedbackBlock and as a toast. Businesses save after the building; a failed business leaves the building saved, shows a red block per failed business, and blocks the redirect.

## Left out, with exact reason
1. Title chain owners (links) and evidence: the contract says "the body of the existing unit chain create plus its links and evidence document ids" but names no field for them, and evidence upload (`POST /chains/:chainId/evidence`) needs a chain id that does not exist before the building-level call. Only the chain's own fields (plot, parcel, description, coordinates) are sent. QUESTION for the orchestrator: the body keys for links and evidence ids, and the pre-chain upload path.
2. Title chain form reused "unchanged": `TitleLocationDialog`'s `Form` is not exported and is bound to one unit, so it is copied locally (as the brief allows); its exported `CoordinateFields` is imported unchanged.
3. Committee members offered from the building's unit owners: the contract's association read returns no owners, so only the Companys Persons list is offered.
4. Editing an open attachment (PATCH descriptive fields, shared-parts and committee add/end, PM `attachment/units`): not asked for in W1's brief; open attachments are shown, and can be ended, not edited.
5. Map pin: none (C5 default).
6. No fields needing the building-level owner or the trading profit-and-loss were added.

## What the contract got wrong or left open
- The "Person picker of the Brief 15 handover dialog" does not exist: `GiveOwnerLoginDialog` takes a `personId` from the refusal and has no search. `PersonSelect` is new (SearchableSelect over `GET /admin/persons?limit=50`, ADMIN only; it shows at most the first 50 Persons, typing filters those, not the server).
- PM at Current Use: `useModuleAccess` returns no pm entry, so the PM row can never be locked (by ADR-027 it is never switched); the contract's "locked" language applies to sales and assoc only.
- On create the building has no units, so an Association tick on create sends `quotas: []`; if `changeMembership` refuses an empty schedule ("needs at least one Unit") the API must either allow a building attachment with no units yet or the web must hide the tick on create. A PM tick on create sends the building's own units, read through `fetchAllUnits` after the save (contract says `unitIds` is required and the picker is edit-only; "all units" is my choice, flag if wrong).
- `GET /admin/units` is fetched whole and filtered by `building.id` (the AssociationForm precedent); a large company pays that cost on the edit page.
- The attachment dates on the read are assumed to be ISO day strings (`YYYY-MM-DD` or an ISO datetime); the formatter reads the UTC day.
- The tick for sales/assoc on a building the signed-in user has no grant for is shown LOCKED through `moduleUseFor` (company use and the user's own grant), as the sidebar does.
