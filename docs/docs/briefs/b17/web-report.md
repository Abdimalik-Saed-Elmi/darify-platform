# Builder WEB report (branch spike/b17-web, worktree b16-w2)

Branch tip: 647e841 (pushed). Commits: 2dffd84 (job 1), a448fcf (job 2), 647e841 (job 4). Job 3 has no commit.
Nothing was compiled or run (no node_modules). Everything below is from reading.

## Job 1: New person dialog (2dffd84)
- Created `app/dashboard/admin/buildings/_components/NewPersonDialog.tsx`. Follows `financial/expense-categories/_components/List.tsx` (catalogue row 22, shape 3, the small "add" Dialog). Fields: name, phone (the shared `CountryPhoneField`), national ID. Calls only `POST /api/v1/admin/persons` with `{name, phone, nationalId?}`. No role, password, owner, tenant, user or login.
- The API needs a name plus a phone or an email. Phone is required in the form, email is not offered. A phone that is only the dial code is treated as empty (6 digits minimum).
- Duplicate warning: the API saves the person first and then returns `warnings.possibleDuplicates` (same phone or ID number). The dialog shows an amber block "This may be someone already on record", lists them, and offers "Use {name}" or "Close". With no duplicates it selects the new person at once. Because the person is already saved when the warning appears, the text says "is saved".
- Changed `buildings/_components/PersonSelect.tsx`: new optional prop `allowNew` puts a "New person" button beside the picker and, on save, selects the new person (also stored as the picked option so its name shows even if a search does not return it).
- `allowNew` switched on at the three PersonSelect call sites, which are every buyer and committee picker in the web: `real-estate/deals/_components/OfferForm.tsx` (buyer, ~line 145), `buildings/_components/OpenAttachmentEditors.tsx` (committee, line 269), `buildings/_components/BusinessesStep.tsx` (committee, ~line 514). The sales deal screens have no other buyer picker.
- Components: created 1 (NewPersonDialog, a dialog; no existing person-creation dialog existed). Reused: Dialog, Button, Input, Label, CountryPhoneField, PersonSelect, adminToast, formatApiError.

## Job 2: R10-A10 (a448fcf)
Finding: no screen shows a blank building-level owner slot. The building page has no owner field at all; the association building block has none; the association roster's "No owner" is per unit (a unit with no owner), which is true and is left alone. So the sentence was added as an "Owner" row where an owner would be read:
- `buildings/_components/BuildingBusinessesTable.tsx`: exported `NO_SINGLE_OWNER` ("This building has no single owner: its flats are owned separately and the association runs the shared parts.") and `hasActiveAssociation(rows)` (an ACTIVE assoc row in the businesses rows the page already loads).
- `buildings/_components/BuildingDetailView.tsx` "Building details" section: an "Owner" DetailRow, shown only when `hasActiveAssociation(businessRows)`. A building not in an association shows exactly what it showed before (DetailRow hides null). This is the one touch to a PM screen file; for a non-association building nothing renders differently. Uses the existing `GET /admin/buildings/:id/businesses` data the page already loads, no new call.
- `associations/_components/AssociationBuildingBlock.tsx` "Building details" section: an "Owner" row with the sentence (the block only renders for an open attachment).
- Components created: none. Reused: DetailRow (local copies).

## Job 3: broken building and association photos (no commit)
Web side diagnosis, nothing wrong found in the web:
- Detail and association pages draw photos with a plain `<img src={url}>` (`AssociationBuildingBlock.tsx:164`, `BuildingDetailView`, gallery items), so `next.config.ts` remotePatterns and next/image do not apply. The wizard previews use `next/image` with `unoptimized`, so remotePatterns do not apply there either. No base-URL env var or path prefix is added by the web; it uses the URL the API returns as is (`building-media.ts`).
- Likely cause is on the API side: in the demo API (`b12-demo/src/lib/digitalocean-spaces.ts:25-44`) the local storage driver (LOCAL_STORAGE_DIR) returns the stored URL as `local://<key>`. A browser cannot load `local://`, and I found nothing in b12-demo/src that serves the folder (`localStorageFolder()` has no caller). I could not confirm on the live demo because a building GET needs a token and I sent no login (a POST).
- `docs/briefs/b17/photo-web-fix.md` did not exist when I finished, so no web fix was applied. If the API builder writes it later, a web follow-up is needed.

## Job 4: map pin and country (647e841)
Contract `pin-contract.md` was present. There is one wizard (`BuildingFormWizard.tsx`), used for create (`buildings/new`) and edit (`buildings/[id]/edit`, re-exported by the building manager edit route). There is no second copy of the wizard (the building_manager `types.ts` is a separate copy of the types but is not used by the wizard; not touched).
- `BuildingFormWizard.tsx`: Location step now has the country as the shared `CountrySelect` (replaces the 14-name Select) and an optional "Map pin" field with the existing `MapPicker` (typed latitude, longitude and accuracy stay, so a failed map can still be typed), plus a "Clear pin" button. No search was added. On an existing building it calls `GET /admin/buildings/:id/location` (query `building-location`), fills the pin, and fills the country from `country`, else `defaultCountry`. A failed read leaves the pin empty and untouched. The `pin` is sent only when the person touched it (placed, typed or cleared); a cleared pin sends `pin: null` on edit, nothing on create. `decimals` is counted from the typed text with the existing `typedDecimals`.
- `types.ts`: form fields `pinLatitude/pinLongitude/pinAccuracy/pinTouched`, `BuildingLocation` type, the `pin` body in `formToApiPayload`. `buildingToFormData` now gives `country: ""` (was "Somalia") when the building has none, so the read can fill the Company default.
- `building-validation.ts`: error key `pin` (both axes together, range, accuracy 0 or more), on the Location step.
- Components created: none (MapPicker, CountrySelect, CoordinateFields reused unchanged).

## Not verified
- No compile, no tests, no browser. MapPicker and CountrySelect were written earlier and have never been wired in; they are untested in the wizard.
- The new-person duplicate warning reads `res.warnings` through a cast, because `ApiResponse` has no `warnings` field (apiFetch spreads the whole body, so it should be there).
- The first-error focus for a pin error uses id `pin` on the wrapper div.

## Questions
1. Create mode cannot learn the Company's default country: the read needs a building id. Create starts on "Somalia" (the contract's fallback and the old default). Is there an existing Company-level source of the country to read, or should this stay as is until the building exists?
2. Manager phone on the wizard was left as a plain input; the ruling named the country/phone field but the building stores only a country. Say if the manager phone should become a `CountryPhoneField`.
3. Photos: see job 3, the fault looks like `local://` URLs from the demo storage driver, an API/demo matter.

## Files for the allowlist
Changed (existing): 
- app/dashboard/admin/buildings/_components/PersonSelect.tsx
- app/dashboard/admin/real-estate/deals/_components/OfferForm.tsx
- app/dashboard/admin/buildings/_components/OpenAttachmentEditors.tsx
- app/dashboard/admin/buildings/_components/BusinessesStep.tsx
- app/dashboard/admin/buildings/_components/BuildingBusinessesTable.tsx
- app/dashboard/admin/buildings/_components/BuildingDetailView.tsx
- app/dashboard/admin/associations/_components/AssociationBuildingBlock.tsx
- app/dashboard/admin/buildings/_components/types.ts
- app/dashboard/admin/buildings/_components/building-validation.ts
- app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx

Created:
- app/dashboard/admin/buildings/_components/NewPersonDialog.tsx
