/**
 * #117 (owner ruling, 6 Dec 2026): "names are capped at 200 characters on both systems ... a maximum name length with
 * a clear validation error, on both databases - a deliberate product change, applied to every name field under such an
 * index". An inventory (supply) category's and a shop category's name sit under a (name, company_id) unique btree on
 * PostgreSQL, whose entry holds about 2704 bytes: an uncapped name of ~3000 incompressible characters was stored on
 * MongoDB (201) and refused by PostgreSQL (500). Made at #189's pin, on Express first (InventoryController,
 * ProductController), then carried by the NestJS port. Counted after trim, on the body sanitizeAll has rewritten -
 * as the facility name cap is (#117's first application).
 */
export const CATEGORY_NAME_MAX = 200;
export const CATEGORY_NAME_TOO_LONG = `Name must be ${CATEGORY_NAME_MAX} characters or fewer`;
