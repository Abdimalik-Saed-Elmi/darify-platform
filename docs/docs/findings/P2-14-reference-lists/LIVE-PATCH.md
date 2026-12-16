# Issue #117 at #189 - the live patch: a category name is at most 200 characters

**For the owner to apply to the live Express app.** This is the owner ruling of 6 December 2026 (#117): names are
capped at **200 characters on both systems**. A name over the cap is refused with **400** and the message
**`Name must be 200 characters or fewer`**. It is a deliberate, recorded behaviour change, applied here to the two
category names that #189 moves:
- the inventory (supply) category;
- the shop (POS product) category.

Read against `C:\dev\sukaan property\Backend` at `main` `9eda8f0` (not edited). The new system carries the same
change: pin commit `53f3c1cc` put it in the Express controllers, and the NestJS port carries it
(`apps/api/src/areas/stock/reference-lists`, `apps/api/src/areas/shop/product-category`).

## Why

The write comparator sent `POST /admin/inventory/categories` a name longer than a btree entry (dry run at the pin,
`dry-uncapped/admin-icat-post`, scenario `refuse-name-longer-than-a-btree-entry`): **201 on MongoDB, 500 on
PostgreSQL**. The `(name, company_id)` unique index holds about 2704 bytes per entry. The live app runs on MongoDB, so
today it stores such a name; after the move it would answer 500. The shop category has the same index and the same
handlers. The cap makes both systems refuse such a name the same way, now.

## The patch - one new file, two files changed (four checks, two imports)

### 1. New file `src/services/stock/category-name.ts`

```ts
/** #117 (owner ruling, 6 Dec 2026): a category name is at most 200 characters on both systems. */
export const CATEGORY_NAME_MAX = 200;
export const CATEGORY_NAME_TOO_LONG = `Name must be ${CATEGORY_NAME_MAX} characters or fewer`;
```

### 2. `src/controller/admin/inventory/InventoryController.ts`

Import, after line 38 (`import { stockStatusesFor } from "@/services/stock/stock-status.service";`):

```diff
 import { stockStatusesFor } from "@/services/stock/stock-status.service";
+import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";
```

`createInventoryCategory` (line 163): after the "Category name is required" check (lines 169-174):

```diff
     if (!name?.trim()) {
       return res.status(400).json({
         success: false,
         error: "Category name is required",
       });
     }
+    // #117 (owner ruling, 6 Dec 2026): a name is at most 200 characters on both systems.
+    if (name.trim().length > CATEGORY_NAME_MAX) {
+      return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
+    }

     const category = await prisma.inventoryCategory.create({
```

`updateInventoryCategory` (line 204): after the "Category name cannot be empty" check, before
`data.name = String(name).trim();` (line 230):

```diff
       if (!String(name).trim()) {
         return res.status(400).json({
           success: false,
           error: "Category name cannot be empty",
         });
       }
+      // #117: a name is at most 200 characters on both systems.
+      if (String(name).trim().length > CATEGORY_NAME_MAX) {
+        return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
+      }
       data.name = String(name).trim();
```

### 3. `src/controller/admin/pos/ProductController.ts`

Import, after line 28 (`import { stockStatusesFor } from "@/services/stock/stock-status.service";`):

```diff
 import { stockStatusesFor } from "@/services/stock/stock-status.service";
+import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";
```

`createSaleProductCategory` (line 91): after the "Category name is required" check (lines 97-102):

```diff
     if (!name?.trim()) {
       return res.status(400).json({
         success: false,
         error: "Category name is required",
       });
     }
+    // #117 (owner ruling, 6 Dec 2026): a name is at most 200 characters on both systems.
+    if (name.trim().length > CATEGORY_NAME_MAX) {
+      return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
+    }

     const category = await prisma.saleProductCategory.create({
```

`updateSaleProductCategory` (line 132): after the "Category name cannot be empty" check, before
`data.name = String(name).trim();` (line 158):

```diff
       if (!String(name).trim()) {
         return res.status(400).json({
           success: false,
           error: "Category name cannot be empty",
         });
       }
+      // #117: a name is at most 200 characters on both systems.
+      if (String(name).trim().length > CATEGORY_NAME_MAX) {
+        return res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
+      }
       data.name = String(name).trim();
```

(The other `data.name = String(name).trim();` lines in these files, at 776 and 611, are the supply's and the shop
product's own names. They are not in this patch; see below.)

These routers are shared by `/api/v1/admin` and `/api/v1/manager` (`/inventory` and `/pos/products`), so both mounts
get the cap.

## What a client sees over the cap

| request | status | body |
|---|---|---|
| `POST /inventory/categories` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":"Name must be 200 characters or fewer"}` |
| `PUT /inventory/categories/:categoryId` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":"Name must be 200 characters or fewer"}` |
| `POST /pos/products/categories` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":"Name must be 200 characters or fewer"}` |
| `PUT /pos/products/categories/:categoryId` `{ "name": <201 chars> }` | 400 | `{"success":false,"error":"Name must be 200 characters or fewer"}` |

- The error is a plain string, the same shape as these handlers' existing "Category name is required" answer.
- Exactly 200 characters is accepted: 201 on create, 200 on update.
- Nothing is written on a refusal.

## Three facts to know before applying it

1. **Counted after trimming**, so spaces around a name never refuse it.
2. **Counted after `sanitizeAll`** (`src/index.ts:227`). The sanitiser runs before the handler and escapes
   `& < > " '` (`&` becomes `&amp;`, five characters), so the cap applies to the **stored** text: a 199-character
   name containing one `&` is 203 characters by then and is refused. This is the facility cap's order too
   (`ISSUE-117-name-cap/LIVE-PATCH.md`).
3. **"Characters" are JavaScript string units (UTF-16).** A name of emoji counts two per emoji. 200 units is at most
   about 800 bytes of UTF-8, far under PostgreSQL's btree limit.

## Existing data

Applying the patch changes no stored row. A category already stored with a name over 200 characters keeps it and
still reads; only a create, or an update **that sends a name**, is refused. To see whether any exist before applying
(read-only, MongoDB shell):

```js
db.InventoryCategory.countDocuments({ $expr: { $gt: [{ $strLenCP: "$name" }, 200] } })
db.SaleProductCategory.countDocuments({ $expr: { $gt: [{ $strLenCP: "$name" }, 200] } })
```

(`$strLenCP` counts code points, so it can only under-count against the UTF-16 rule above. A non-zero answer is
certainly a name the patch would refuse on update.)

## How to check it is live

Signed in as a company administrator:
- `POST /api/v1/admin/inventory/categories` and `POST /api/v1/admin/pos/products/categories` with a 201-character
  name must answer the 400 above;
- the same requests with a 200-character name must answer 201.

## Not in this patch

The supply (`inventory_item`) and shop product (`sale_product`) names are also uncapped. Their writes are money and
stay on Express for Phase 3; their cap belongs with that port.
