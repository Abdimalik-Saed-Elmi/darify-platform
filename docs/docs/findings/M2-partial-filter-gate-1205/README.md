# A gate for F14's class: no partial index may filter on a field its model lacks

**This gate is RED on main on purpose, and ticket 81 owns turning it green.** It is written down
here so it is never a *silently* red gate — the failure ticket 67 existed to fix.

## Why

F14: `one_live_bill_per_unit_period` (`apps/api/src/areas/utility/bill-index.ts:46-52`) filters on
`isDeleted: false`, and `UtilityBill` has no `isDeleted` field. A `partialFilterExpression` naming
an absent field matches no document, so the unique index is built over an empty set and enforces
nothing. The money guard guards nothing, and `countLiveBillDuplicates` repeats the same clause, so
it answers 0 whatever the collection holds.

## What was measured — the class is NARROW

`node apps/api/scripts/m2/prove-partial-filters-name-real-fields.mjs` (run from `apps/api`):
**5 declaration sites found, 5 registered, 6 filter fields checked, exactly 1 absent.**

| site | model | fields | verdict |
|---|---|---|---|
| `areas/utility/bill-index.ts` | UtilityBill | unitId, billingPeriodStart, billingPeriodEnd, **isDeleted** | **isDeleted ABSENT** |
| `areas/pm/mandate/mandate-index.ts` | ManagementMandate | isActive, isDeleted | both present |
| `lib/partial-unique-indexes.ts` | — (library: builds filters from a caller's spec) | — | registered, no fixed field list |
| `config/uniqueness-cutoff.ts` | — (prose example) | — | registered |
| `controller/utility/UtilityBillController.ts` | — (a comment on what Mongo cannot express) | — | registered |

So F14 is a **single-site defect, not a systemic one**. The mandate index — the one that looked
most likely to share the defect, having the same `isActive/isDeleted` shape — is sound.

## Proven both ways, three arms (outputs committed beside this file)

| arm | what it proves | exit |
|---|---|---|
| `arm-1-red-on-main.json` | the real defect reddens it, naming `UtilityBill.isDeleted` | **1** |
| `arm-2-green-when-field-exists.json` | with the registration pointing at `isVoided` (a field that exists) it goes green — so it distinguishes present from absent rather than always failing | **0** |
| `arm-3-red-on-unregistered-site.json` | a NEW file declaring a `partialFilterExpression` reddens it until someone reads its fields | **1** |

The second arm's edit was reverted immediately; the plant file in the third was deleted. The gate's
final state on this branch is **exit 1**, which is the truth about main today.

## Two notes for whoever maintains it

- **Do not wire this into CI until ticket 81's fix lands.** A gate that is red before the fix is
  evidence; a red gate in CI is noise that teaches people to ignore it.
- The gate's model parser reads the schema **line by line**. A `^model … ^}` regex looked correct
  and matched nothing (this schema is CRLF), and the gate then answered "model not in schema" —
  a gate that could not answer, dressed as an answer. That is recorded in the script's own comment
  so the next person does not reintroduce it.
