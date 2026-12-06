# Issue #117 - the live patch: a facility name is at most 200 characters

**For the owner to apply to the live Express app.** Owner ruling, 6 December 2026: the name is capped
at **200 characters on both systems**, refused with the module's existing 400 validation shape and the
message **`Name must be 200 characters or fewer`**. A deliberate, recorded behaviour change.

Read against `C:\dev\sukaan property\Backend` at `main` `bb33179` (not edited). The new system carries
the same change in `apps/api/src/validation/admin/building/BuildingValidation.ts` (PR for #103).

## Why

The write comparator (PR #116) sent `POST /admin/facilities` a 3,005-character name: **201 on MongoDB,
500 on PostgreSQL** (`index row size 3048 exceeds btree version 4 maximum 2704`, the
`(company_id, name)` unique index). The live app runs on MongoDB, so today it stores such a name; after
the move it would answer 500. The cap makes both systems refuse it the same way, now.

## The patch - one file, three lines changed, two added

File: `src/validation/admin/building/BuildingValidation.ts` (around lines 269-298 at `bb33179`).

```diff
+export const FACILITY_NAME_MAX = 200;
+export const FACILITY_NAME_TOO_LONG = `Name must be ${FACILITY_NAME_MAX} characters or fewer`;
+
 export const facilityCreateSchema = z.object({
-  name: z.string().trim().min(1, "Name is required"),
+  name: z.string().trim().min(1, "Name is required").max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG),
   description: optionalTrimmed,
 });

 export const facilityUpdateSchema = z
   .object({
-    name: z.string().trim().min(1).optional(),
+    name: z.string().trim().min(1).max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG).optional(),
     description: optionalTrimmed,
     isActive: z.boolean().optional(),
   })

 const facilityBulkItemSchema = z.object({
-  name: z.string().trim().min(1, "Name is required"),
+  name: z.string().trim().min(1, "Name is required").max(FACILITY_NAME_MAX, FACILITY_NAME_TOO_LONG),
   description: optionalTrimmed,
 });
```

No controller changes: all three handlers (`FacilityCompanyController.ts` `createCompanyFacility`,
`createCompanyFacilitiesBulk`, `updateCompanyFacility`) already answer a failed parse with
`res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors })`. The routes are
shared by `/api/v1/admin/facilities` and `/api/v1/manager/facilities`, so both mounts get the cap.

## What a client sees over the cap

| request | status | body |
|---|---|---|
| `POST /facilities` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":{"name":["Name must be 200 characters or fewer"]}}` |
| `PUT /facilities/:id` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":{"name":["Name must be 200 characters or fewer"]}}` |
| `POST /facilities/bulk` an item with a 201-char name | 400 | `{"success":false,"error":{"items":["Name must be 200 characters or fewer"]}}` |

Exactly 200 characters is accepted. Nothing is written on a refusal.

## Three facts to know before applying it

1. **Counted after trimming**, so spaces around a name never refuse it.
2. **Counted after `sanitizeAll`.** The app's sanitiser runs before validation and escapes `& < > " '`
   (`&` becomes `&amp;`, five characters), so the cap applies to the **stored** text: a 199-character
   name containing one `&` is 203 characters by then and is refused. This is the same order the
   existing "Name is required" check already runs in, and the stored text is what the index holds.
3. **"Characters" are JavaScript string units (UTF-16).** A name of emoji counts two per emoji. 200
   units is at most about 800 bytes of UTF-8, far under PostgreSQL's btree limit.

## Existing data

Applying it changes no stored row. A facility already stored with a name over 200 characters keeps it
and still reads; only a create, or an update **that sends a name**, is refused. To see whether any exist
before applying (read-only, MongoDB shell):

```js
db.Facility.countDocuments({ $expr: { $gt: [{ $strLenCP: "$name" }, 200] } })
```

(`$strLenCP` counts code points, so it can only under-count against the UTF-16 rule above - a non-zero
answer is certainly a name the patch would refuse on update.)

## How to check it is live

Signed in as a company administrator, `POST /api/v1/admin/facilities` with a 201-character name must
answer the 400 above, and with a 200-character name must answer 201.

## Not in this patch

The ruling extends to "every name field under the same uniqueness check". This patch is the facility
name only. The census of the other name columns behind a btree unique index (#117's first criterion)
is not done here.
