# Can a Property Management start date be back-dated? (the owner's question, 13 November 2026)

Read-only. API: `C:\dev\sukaan-wt\b15-int` at ef04a06. Web: `C:\dev\sukaan-wt\b13-land-web` at f012f5a (`b16-webfix` is at f736abc, not the landed tip, so I did not use it). API paths are under `src/`; web paths under `app/dashboard/admin/buildings/_components/`. Nothing was run.

## The answer in plain words

**There is half a door: a door at tick time, and none afterwards.**

- The door that exists: when the Property Management tick is first made, the "Starts on" date may be any past day. Nothing limits it. For a unit added later to a building already in Property Management, its role may be dated as far back as the building's own start, and no further.
- What is missing: once a period or a role exists, nothing moves its start. Not a screen, not a route. And "end it and tick again from an earlier date" is refused by the overlap rule. So a building ticked from 1 December can never be billed for November. The only escape is to date the first tick correctly in the first place.

By clicks, the existing door: Buildings, open the building, Edit, last step "Businesses", tick "Property Management", set "Starts on" to the past day, choose units, save the building.

## A. Creating

**Screen.** `BusinessesStep.tsx:679`: `<DateInput id="pm-from" value={pm.from} ... required />` under the label "Starts on" (`:677`). No `min` and no `max` is passed. The default is today (`businesses-state.ts`, `emptyDraft(toDateInput(new Date()))`). So the user can pick any day, past or future. Client check (`businesses-state.ts`, `problem()`): a date is required; in edit mode at least one unit must be ticked. Create mode (a brand-new building): the units do not exist yet. The step says all of them join once the building is saved, and `bodyFor` sends the units found after the save, which for a new building is an empty list. The API then answers 400 "Choose at least one unit to bring into Property Management". That is a real limit but not about dates.

**API.** `POST /admin/pm/buildings/:buildingId/attachment` (`routes/admin/building/PmBuildingAttachment.Routes.ts:13`, mounted at `routes/admin/index.ts:153`), handler `areas/pm/building-attachment.controller.ts:73-87`. The body is checked by `pmBuildingAttachSchema` (`areas/pm/building-attachment.validation.ts:28-31`): `effectiveFrom` must be a real "YYYY-MM-DD" day, and `unitIds` must hold at least 1 ObjectId. There is no earliest or latest date in the schema or in the service (`attachPmBuilding`, `building-attachment.service.ts:205-233`).

**Earliest date allowed: no limit.** I searched the whole attach path. It does not compare against the Books Start Date (no reference in `building-attachment.service.ts`, `core/building-role.service.ts` or `core/unit-role.service.ts`), the building's creation date, any Ownership start date, or today. Past and future are both accepted.

**Refusals that do exist** (409 with a `code`; validation is 400 `VALIDATION_FAILED`; see `building-attachment.controller.ts:32-44`):
- `BUILDING_NOT_FOUND` (404).
- `UNIT_NOT_IN_BUILDING` (`building-attachment.service.ts:97-106`).
- `ALREADY_ATTACHED`: a period is already open (`core/building-roles.ts:95-97`), also held by the unique index on `openSlot`.
- `ATTACH_INSIDE_PAST_PERIOD`: the date is before the end of an earlier closed period of the same building (`core/building-roles.ts:99-100`). For a unit's own role the same rule applies to that unit's earlier closed roles (`core/unit-roles.ts:62-68`). One clash on any unit rolls back the whole tick.
- `UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT`: a unit not named in the tick has an active or pending lease or a held reservation and no role of its own (`building-attachment.service.ts:211-224`).
- Not a refusal: a unit that already holds an open role (for example from a sale handover) is skipped and counted "already attached" (`:210`, `:228`). Its start stays what it was.

## B. Changing the start afterwards

**No screen and no route moves a start.** The only writes to `pmBuildingAttachment` are `create` (`building-attachment.service.ts:48`) and a close that sets only `effectiveTo` and `openSlot` (`:58`). The only writes to `rentalUnit` are `create` (`rental-unit.service.ts:29`) and a close that sets only `effectiveTo` (`:36`). A grep of all non-test code for update, updateMany, upsert, delete on those two tables finds only those two closes. The route file has four routes: `GET /attachments`, `POST /attachment`, `POST /attachment/units`, `POST /attachment/end`. There is no PATCH and no DELETE (comment at `PmBuildingAttachment.Routes.ts:7-8`).

- The building's period: cannot be moved earlier.
- Each unit's role: cannot be moved earlier.

**End and tick again from an earlier date: does not work.**
1. Ending is `POST /attachment/end` (`endPmBuilding`, `building-attachment.service.ts:300-320`). The end may not be before the period's start (`DETACH_BEFORE_ATTACH`, `core/building-roles.ts:112`). For a period begun 1 December the earliest end is 1 December.
2. Ending must first pass `BUILDING_HAS_OPEN_LETTINGS` (`:309-312`): any unit with an active or pending lease, an unpaid invoice, or an owner balance not paid out blocks it. Then it closes every unit role on the end date and closes the period.
3. Ticking again from 1 November: `assertMayAttach` sees the closed period ended 1 December, later than the new start, and refuses `ATTACH_INSIDE_PAST_PERIOD`: "This building was in Property Management until a later date. Choose a date on or after that period ended." (`core/building-roles.ts:99-100`; test `building-attachment.bulk.test.ts:224`). Each unit role has the same refusal (`core/unit-roles.ts:66-67`).
4. So a new tick can only start on or after the old end. The back-dating is never available this way.

What ending and re-creating would lose, were it allowed: nothing is written to Mandates, leases, fee settings or manager assignments by the tick or the end (header of `building-attachment.service.ts:23-24`, controller `:23`). But in the gap every unit of the building counts as outside Property Management (an ended period still governs: `pm-unit-scope.ts:20-24`), so billing and lease-making stop in the gap.

**Bulk unit change on an open period** (`POST /attachment/units`, `changePmBuildingUnits`, `:243-289`; web: "Change units" button, `OpenAttachmentEditors.tsx`, `PmUnitsEditor`, field "Change effective from", default today, no `min`). It adds or removes units; it never re-dates one. See D.

## C. Effect if the start were back-dated to 1 November

The run would bill the unit for November. Trace:
- `generateOwnerInvoices` (`services/owner-invoice/owner-invoice.service.ts:650`) goes through the preview (`:579-647`) and `unitsHeldOnFirstDay` (`:306-320`).
- `monthPeriod("2026-11")` gives `start = Date.UTC(2026, 10, 1)` (`owner-invoice-rules.ts:39`). The date compared is the first day of the month, never the work date or today.
- Title test first: `unitsOwnedOnFirstDay` (`:238-284`) keeps owners who held the unit on 1 November (`ownershipHeldOn`, `owner-invoice-rules.ts:81-87`).
- Then the predicate: `unitsOutsidePmOnFirstDay` (`:296-299`) calls `unitIdsOutsidePm(prisma, companyId, null, period.start, unitIds)`. In `pm-unit-scope.ts:61-67` the unit is in when the role's `effectiveFrom <= 1 Nov` and the role is open. A role starting 1 November passes (equal is in). A role starting 1 December fails, so the unit is outside and dropped (`owner-invoice.service.ts:314-318`).
- The hand-made owner invoice has the same test and refuses by name with 409 `UNIT_NOT_IN_PROPERTY_MANAGEMENT` (`:463-475`). The consequence is written up as F2 in `pmscope-report.md` ("What a Company loses").

What else could refuse a back-dated November run:
- Ownership: if the unit's owner did not hold it on 1 November, the unit is not billed to them (dropped by the title test, or refused as "not owned ... on 2026-11-01" for a hand-made line, `:457-462`). A back-dated role gives nobody a title.
- An existing invoice for that owner and month: `OWNER_INVOICE_EXISTS` (`:444-451`).
- A missing rate: the row is `MISSING_RATES` and generate skips it.
- Books Start Date and closed periods: no refusal. The invoice date defaults to today (`:504`) and the journal is posted on the invoice date (`services/books/owner-postings.service.ts:28-31`). `postJournalEntry` only skips, never refuses, when that date is before the Books Start Date (`books.service.ts:551-555`). `assertBooksOpenFor` guards owner invoice payments (`owner-invoice.service.ts:918`, `:1069`) but not issuing. I found no month-closing concept. So a November invoice raised today posts in the books today.

## D. A unit added later

Yes. Its role can be dated earlier than today, down to the building's period start and no further.
- Screen: Edit building, step Businesses, "Change units", set "Change effective from" (`OpenAttachmentEditors.tsx`, `PmUnitsEditor`; default today, no `min`), tick the unit, "Save units".
- API: `POST /attachment/units` (`validation.ts:34-41`). The only date rule is that the date is not before the building's period start; earlier gives `CHANGE_BEFORE_ATTACHMENT` (409): "A unit change cannot be dated before the building's period in Property Management began." (`building-attachment.service.ts:254-259`; test `building-attachment.bulk.test.ts:263`). With the building in Property Management since September, the unit may be dated 1 September or any later day, including the past. Not 31 August.
- The unit's own earlier closed roles can still refuse it (`ATTACH_INSIDE_PAST_PERIOD`). Nothing checks ownership, leases or invoices on adding. A unit that already holds an open role is skipped, not re-dated (`:276`, `:284`).

## E. Is the back-dating recorded?

Partly. Who and when are recorded. "Old date to new date" does not exist, because no date is ever changed.
- An audit row after each call (`building-attachment.controller.ts:54-57`, `:82`, `:102`): action CREATE or UPDATE, entity type `PM_BUILDING_ATTACHMENT`, user id, email, role and name, company, and `newData` = the whole result, including the period's `effectiveFrom`. Descriptions: "Building brought into Property Management with N units", "Units of the building changed in Property Management: N added, N taken out".
- The period row carries `attachedByUserId` and `detachedByUserId` (`building-attachment.service.ts:49`, `:58`); each unit role row carries `attachedByUserId` (`rental-unit.service.ts:29`).
- Each unit gets a Unit Event "Attached as Property Management, from YYYY-MM-DD" with `occurredOn` equal to the effective date and the dates in `summary.facts` (`core/unit-history.service.ts:220-262`). The event does not store the user (the role row does), and nothing marks it as back-dated. A reader must compare the event's creation time with `occurredOn`.
- Nothing is flagged, no reason is asked, and nothing stops back-dating when invoices already exist.

## If the owner wants a proper door: smallest change

Not built. A "correct the start" action on the open period, with the units' roles moving with it.
- API: one new route, `POST /admin/pm/buildings/:buildingId/attachment/start` with `{ effectiveFrom, reason }` in `PmBuildingAttachment.Routes.ts` and `building-attachment.controller.ts`, and one service function (say `movePmBuildingStart`) in `building-attachment.service.ts`. It would: (1) be the only code that updates a period's `effectiveFrom` (the single-writer test `building-attachment-single-writer.test.ts` must be adjusted); (2) refuse a date on or before a closed period's end; (3) move the `effectiveFrom` of the unit roles that began on the old start, and only those; (4) refuse where a unit's own earlier closed role overlaps; (5) write a Unit Event per unit and an audit row carrying old date, new date and a required reason; (6) decide whether to refuse when owner invoices, leases or reservations already exist in the moved-over days. Item 6 is an owner decision.
- Screen: in the open Property Management row of the Businesses step, beside "Change units", a "Change start date" field and button with a required reason (a dialog like `EndAttachmentDialog.tsx`). About 80 lines and one mutation.
- Rough size: 1 to 1.5 days for one builder (about 150 lines of service, 40 of controller, 40 of validation, 80 of web), plus tests in the style of `building-attachment.bulk.test.ts`.
- A lighter option with no new route is to relax `assertMayAttach` (`core/building-roles.ts:95-101`) so an empty or zero-length closed period does not block a re-tick. It is a few lines, but it rewrites history and the rule is shared by Real Estate and Association, so I do not recommend it.
