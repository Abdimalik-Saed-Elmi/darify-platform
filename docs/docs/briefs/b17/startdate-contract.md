# Contract: change the start date of a building's Property Management period

For the web builder. API branch `spike/b19-startdate` (worktree `C:\dev\sukaan-wt\b16-sa`). Written before the code and checked against it afterwards. Nothing here was run: the worktree has no `node_modules`, so every sentence below is read from the code, not observed from a response. The two `VALIDATION_FAILED` sentences for `reason` depend on how the validation library words a missing field; the orchestrator's first run of the tests confirms them.

No existing route, body or response changed.

## Where the screen reads the current start

`GET /admin/pm/buildings/:buildingId/attachments` (unchanged). Answer: `{ success: true, data: { periods: [{ id, effectiveFrom, effectiveTo, unitCount, unitIds }] } }`. The open period is the one whose `effectiveTo` is `null`; its `effectiveFrom` (an ISO string at UTC midnight, for example `"2026-12-01T00:00:00.000Z"`) is the current start. Show its first ten characters as the date. If no period has `effectiveTo: null`, there is nothing to change: do not offer the action.

The shape of this read is the same after a change. It does not say that a start was corrected; that is in the Unit History of each unit (an entry of type `CORRECTION`) and in the audit log.

## The route

`POST /admin/pm/buildings/:buildingId/attachment/start`

Administrator only (the admin router's chain, as the other four routes; the service checks the role again).

Body:

```json
{ "effectiveFrom": "2026-11-01", "reason": "The tick was typed as 1 December; the agreement began on 1 November." }
```

- `effectiveFrom`: the new start, a calendar day as `YYYY-MM-DD`. The field is named as on the other three POST routes of this group (not `startsOn`). A timestamp is refused. Past and future days are both accepted.
- `reason`: required text. It is trimmed; it must not be empty after trimming; at most 500 characters.

## Success

`200`

```json
{
  "success": true,
  "data": {
    "attachment": { "id": "...", "companyId": "...", "buildingId": "...", "effectiveFrom": "2026-11-01T00:00:00.000Z", "effectiveTo": null, "openSlot": "OPEN", "attachedByUserId": "...", "detachedByUserId": null, "createdAt": "...", "updatedAt": "..." },
    "correction": true,
    "direction": "EARLIER",
    "previousEffectiveFrom": "2026-12-01T00:00:00.000Z",
    "effectiveFrom": "2026-11-01T00:00:00.000Z",
    "reason": "The tick was typed as 1 December; the agreement began on 1 November.",
    "moved": ["<unitId>", "..."],
    "kept": ["<unitId>", "..."],
    "recordedOn": ["<unitId>", "..."],
    "warnings": []
  }
}
```

**Changed after the ledger review (commit 2):** `recordedOn` and `warnings` are new, and `warnings` must be shown when it is not empty.

- `recordedOn`: the units whose history now holds the correction of the building's period. The screen need not show it.
- `warnings`: always present, almost always `[]`. It is filled only for a LATER move, when a document was raised by someone else at the very moment of the change on a day the change closed. **The change is made all the same** (status 200). Show each entry's `message` to the administrator after the success, as a warning that needs action. Entries:
  - `{ "code": "DOCUMENTS_STRANDED", "message": "The start date was changed, but a document was raised at the same moment on days that are no longer in Property Management: the owner-charged expense \"Plumbing\" of 2026-11-03 (Unit 7). Cancel or reverse it.", "count": 1, "documents": [ ...as in the refusal's details... ] }` (several: `... but 3 documents were raised at the same moment ...: A, B, C. Cancel or reverse them.`; more than five: `... and 2 more.`)
  - `{ "code": "STRANDING_RECHECK_FAILED", "message": "The start date was changed, but the days it closed could not be read again for documents raised at the same moment. Check those days by hand." }`

- `attachment` is the period row as the other routes return it, with the new `effectiveFrom`.
- `direction` is `"EARLIER"` or `"LATER"`.
- `moved`: the units whose own start moved to the new date, in unit-number order.
- `kept`: the units of the building that are in Property Management now (an open role) and whose own date did not move: a unit added later that the new start does not pass, or a unit that came in before the building did. A unit that has already left Property Management is in neither list unless its ended role moved (then it is in `moved`).
- `previousEffectiveFrom` and `effectiveFrom` are ISO strings at UTC midnight, as every date of this group.

After a success, read `GET .../attachments` again.

## Refusals

Every refusal is `{ success: false, error, code }`, some with `details`. Nothing is written by a refused call. Show `error` as it is.

| Status | `code` | `error` (exact) | When |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` | an object of field messages, see below | the body is wrong |
| 400 | (none) | `Company ID required` | the token names no company (as every route of the group) |
| 403 | `NOT_COMPANY_ADMIN` | `Only the company's administrator can change the start date of a period in Property Management.` | the caller is not this company's administrator. Through the web the admin router answers first, with its own body, as for every `/admin` route |
| 404 | `BUILDING_NOT_FOUND` | `Building not found` | no such building in this company |
| 409 | `NOT_ATTACHED` | `This building is not in Property Management.` | the building has no period |
| 409 | `ALREADY_DETACHED` | `This building's period in Property Management has already ended.` | every period is closed: only an open period can be corrected |
| 409 | `START_DATE_UNCHANGED` | `This building's period in Property Management already starts on 2026-12-01. Nothing was changed.` | the date sent is the current start (the date in the sentence is the current start) |
| 409 | `ATTACH_INSIDE_PAST_PERIOD` | `This building was in Property Management until a later date. Choose a date on or after that period ended.` | EARLIER: the new start is before the end of an earlier, closed period of this building |
| 409 | `ATTACH_INSIDE_PAST_PERIOD` | `Unit 107 was in Property Management until a later date. Choose a date on or after that period ended. Nothing was changed.` (several: `Units 107 and 108 were in Property Management until a later date. ...`) | EARLIER: a unit that would move has an earlier role of its own that ended after the new start |
| 409 | `START_MOVE_STRANDS_DOCUMENTS` | see below | LATER: something already raised stands on the days that would be closed |
| 409 | `START_MOVE_CLOSES_ENDED_ROLE` | see below (new after the ledger review) | LATER: a unit of this period was in Property Management, and has already left, on days before the new start. Refused even when nothing was raised on those days |
| 409 | `START_CHANGE_CANNOT_BE_RECORDED` | `This building has no unit, so the correction could not be recorded in any unit's history. Nothing was changed.` (new after the ledger review) | the building has no live unit at all |
| 409 | `REASON_REQUIRED` | `Give the reason for changing the start date (at most 500 characters).` | only when the service is called without the route's validation (a job); the web gets `VALIDATION_FAILED` instead |
| 409 | `CONCURRENT_CHANGE` | `Someone else changed this building or one of its units at the same moment. Nothing was changed. Reload and try again.` | a write conflict with another change at the same moment |
| 4xx | `PM_RULE_REFUSED` | the rule's own sentence | a rule read on the way (as the other routes of the group) |
| 500 | `INTERNAL_ERROR` | `Failed to change the start date of the building's period in Property Management` | anything else |

### `VALIDATION_FAILED`

`error` is an object keyed by field, each an array of messages (the group's existing shape):

- `effectiveFrom`: `The new start date must be a date, as YYYY-MM-DD`, or `The new start date must be a real date, as YYYY-MM-DD` (for example 2026-02-31).
- `reason`: `Give the reason for changing the start date` (missing, not text, or empty after trimming), or `The reason must be 500 characters or fewer`.

### `START_MOVE_STRANDS_DOCUMENTS`

The sentence names up to five documents and counts the rest. **Its last part changed after the ledger review**, and has two forms.

When some later start is still possible (the earliest document stands after the current start):

`The start date cannot be moved later, to 2026-12-15: a document already stands on days before it that would no longer be in Property Management: the lease on Unit 107 from 2026-12-05. Cancel or reverse it first where that is possible, or choose a start date on or before 2026-12-05. Nothing was changed.`

`The start date cannot be moved later, to 2026-12-15: 7 documents already stand on days before it that would no longer be in Property Management: invoice INV-26-000001 (Unit 107), the lease on Unit 107 from 2026-12-05, the reservation on Unit 108 from 2026-12-06 to 2026-12-09, the owner-charged expense "Plumbing" of 2026-12-03 (Unit 107), the supply usage charged to the owner on 2026-12-04 (Unit 108) and 2 more. Cancel or reverse them first where that is possible, or choose a start date on or before 2026-12-03. Nothing was changed.`

When a document stands on the current start itself, so no later start is possible:

`The start date cannot be moved later, to 2026-12-15: a document already stands on days before it that would no longer be in Property Management: Owner Invoice OSC-2026-0003 (Unit 107, 2026-12). No later start date is possible unless it is cancelled or reversed. Nothing was changed.` (several: `... unless they are cancelled or reversed. ...`)

The date in the first form is the latest start that those documents allow; it is also `details.latestAllowed`.

The documents named now include those standing on the days of a unit that was ticked with the period and has since left it.

How each kind is worded:

| Kind (`details.documents[].kind`) | Words |
|---|---|
| `OWNER_INVOICE` | `Owner Invoice OSC-2026-0003 (Unit 107, 2026-12)` |
| `RENT_INVOICE` | `invoice INV-26-000001 (Unit 107)` |
| `LEASE` | `lease LC-0042 (Unit 107, from 2026-12-05)`, or with no contract number `the lease on Unit 107 from 2026-12-05` |
| `RESERVATION` | `the reservation on Unit 108 from 2026-12-02 to 2026-12-09` |
| `OWNER_CHARGED_EXPENSE` | `the owner-charged expense "Plumbing" of 2026-12-03 (Unit 107)` |
| `OWNER_CHARGED_SUPPLY_USAGE` | `the supply usage charged to the owner on 2026-12-03 (Unit 107)` |
| `OWNER_CHARGE` | `an owner charge of 2026-12-03 (Unit 107)` (a charge whose source is neither of the two above) |
| `RENT_SCHEDULE` | `the rent schedule for 2026-12-01 to 2026-12-31 (Unit 107)` |

`details`:

```json
{
  "effectiveFrom": "2026-12-01T00:00:00.000Z",
  "requested": "2026-12-15T00:00:00.000Z",
  "latestAllowed": "2026-12-01T00:00:00.000Z",
  "count": 7,
  "documents": [
    { "kind": "OWNER_INVOICE", "id": "...", "number": "OSC-2026-0003", "unitId": "...", "unitNumber": "107", "firstDay": "2026-12-01T00:00:00.000Z", "label": "Owner Invoice OSC-2026-0003 (Unit 107, 2026-12)" }
  ]
}
```

`documents` holds at most 50 entries, in the order of the table above and then by unit number; `count` is the full number. `number` is `null` for kinds that have no number.

### `START_MOVE_CLOSES_ENDED_ROLE`

Answered only when no document stands (otherwise `START_MOVE_STRANDS_DOCUMENTS` comes first).

No later start possible (the unit came in on the current start):

`The start date cannot be moved later, to 2026-11-10: Unit 8 (in from 2026-11-01, out on 2026-11-06) was in Property Management on days before it. A unit's ended time in Property Management is never deleted or shortened to make room. No later start date is possible for this period. Nothing was changed.`

A later start is possible up to the day the unit came in:

`The start date cannot be moved later, to 2026-11-20: Unit 10 (in from 2026-11-12, out on 2026-11-15) was in Property Management on days before it. A unit's ended time in Property Management is never deleted or shortened to make room. Choose a start date on or before 2026-11-12. Nothing was changed.`

Several units: `... Unit 8 (in from ..., out on ...) and Unit 10 (in from ..., out on ...) were in Property Management on days before it. ...`

`details`: `{ "effectiveFrom", "requested", "latestAllowed", "units": [{ "unitId", "unitNumber", "effectiveFrom", "effectiveTo" }] }`, dates as ISO strings.

This refusal is a holding rule until the owner decides what should become of such a unit's ended time.

## For the screen

- A date field (no minimum, no maximum) and a required reason, beside "Change units" on the open Property Management row.
- Earlier is always worth trying: it is refused only by an earlier closed period.
- Later is refused whenever something was raised on the days in between, or a unit of the period has already left on those days; the sentence says what, and the date that would be accepted when there is one.
- After a success, if `data.warnings` is not empty, show each `message`. The change was made; the warning asks for a document to be cancelled or reversed.
- A 500 on this route now means nothing was changed (the audit row is written with the change or not at all), so trying again is safe.
