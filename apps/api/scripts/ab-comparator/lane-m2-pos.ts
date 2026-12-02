/*
 * M2 lane `m2-pos` - PORTED ONTO MAIN BY TICKET 66 from origin/m2-pos (6627d3de),
 * scripts/ab-comparator/lanes.ts lines 998-1100 (the lane's comment block and its `Lane` object),
 * UNCHANGED except `const m2Pos` -> `export const`. Rules: rules-pos.ts, byte-for-byte.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { POS_MONEY_POINTERS, POS_RULES } from "./rules-pos";

const id = (v: unknown) => String(v);

// =============================================================================================
// m2-pos - THE SHOP: SALES, LINES, SHOP-ACCOUNT PAYMENTS, VOIDS AND STOCK BATCHES.
//
// Two groups, 22 read routes: admin/pos (11) and manager/pos (11) - ONE Pos.Routes.ts instance
// under two middleware chains, so the eleven handlers are identical and only the chain differs.
//
// THE PLAN IS EVERY ROW of the shop's own records: every sale (10, one VOIDED), every product (4),
// every tenant who has a sale or a shop-account payment, each asked for by id; plus, on every :id
// route, a real id of the WRONG kind (the Company's) so the refusal is compared too.
//
// The manager half is asked as the FIRST manager only: no POS handler reads req.user.buildingIds
// (measured: 0 mentions in controller/admin/pos), so a second manager would repeat the first.
//
// The money pointers and the order narrowing are in rules-pos.ts, generated from this lane's own
// runs.
// =============================================================================================
export const m2Pos: Lane = {
  name: "m2-pos",
  fixtureModels: [
    "Company", "Building", "Unit", "User", "Account", "AccountTransaction", "PaymentMethod", "Tenant", "Lease", "LeaseTenant", "Supplier",
    "StaffAssignment", "UnitOfMeasure", "SaleProductCategory", "SaleProduct", "StockBatch", "PosSale", "PosSaleLineItem",
    "PosTenantPayment", "StockAdjustment", "StockBatchDraw", "SaleProductStockReceipt", "InventoryItem", "InventoryUsage",
  ],
  rules: POS_RULES,
  moneyPointers: { ...POS_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const col = (name: string) => ctx.db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const sales = await col("PosSale");
    const payments = await col("PosTenantPayment");
    const products = await col("SaleProduct");
    const categories = await col("SaleProductCategory");
    const tenants = await col("Tenant");
    const users = await col("User");
    const assignments = await col("StaffAssignment");
    const tail = (v: unknown) => id(v).slice(-6);
    const WRONG = "{Company:" + id(ctx.companies[0]._id) + "}";
    const wrongWhy = "THE NOT-FOUND BRANCH: a real id of the wrong kind (the Company's), resolved per side. Compares the refusal, and says nothing about a record.";

    const shopTenantIds = [...new Set([...sales.map((s) => id(s.tenantId)), ...payments.map((p) => id(p.tenantId))])].sort();
    const otherTenant = tenants.find((t) => !shopTenantIds.includes(id(t._id)));

    const manager = users.find((u) => u.role === "MANAGER" && !u.isDeleted);
    const principals: Array<{ base: string; who: string; as?: Principal }> = [{ base: "/api/v1/admin/pos", who: "admin" }];
    if (manager) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(manager._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      principals.push({ base: "/api/v1/manager/pos", who: "manager " + String(manager.email), as: { userMongoId: id(manager._id), role: "MANAGER", buildingMongoIds: mine } });
    }

    for (const { base: P, who, as } of principals) {
      const push = (route: string, name: string, template: string, reason: string) =>
        out.push({ route: P + route, name: who + ": " + name, template: P + template, reason, ...(as ? { as } : {}) });

      // ---- the till ------------------------------------------------------------------------
      push("/catalog", "catalog", "/catalog", "The till's catalogue: categories with their active products. MONEY: sellingPrice. STOCK: quantityOnHand.");
      if (categories[0]) push("/catalog", "catalog of one category", "/catalog?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "The catalogue narrowed by a relation-backed id.");
      for (const t of shopTenantIds) push("/tenant-units/:tenantId", "units of tenant " + tail(t), "/tenant-units/{Tenant:" + t + "}", "The units a shop tenant can be rung up on: LeaseTenant -> Lease -> Unit.");
      if (otherTenant) push("/tenant-units/:tenantId", "units of a tenant with no shop record " + tail(otherTenant._id), "/tenant-units/{Tenant:" + id(otherTenant._id) + "}", "A tenant the shop has never sold to.");
      push("/tenant-units/:tenantId", "units of a tenant that does not exist", "/tenant-units/" + WRONG, wrongWhy);

      // ---- sales ---------------------------------------------------------------------------
      push("/sales", "sales, default", "/sales", "MONEY: grandTotal, subtotal, discountAmount, amountPaid, amountOwed and every line's unitPrice and lineTotal. PAGED (skip/take), ordered soldAt desc with NO id tiebreak.");
      push("/sales", "sales, status=VOIDED", "/sales?status=VOIDED", "The one voided sale.");
      push("/sales", "sales, status=COMPLETED", "/sales?status=COMPLETED", "NOT_VOIDED_SALE: an OR carrying status: { isSet: false }, a MongoDB-only filter.");
      for (const ps of ["PAID", "PARTIAL_PAID", "CUSTOMER_ACCOUNT"]) push("/sales", "sales, paymentStatus=" + ps, "/sales?paymentStatus=" + ps, "An enum filter.");
      for (const sb of ["grandTotal", "amountOwed"]) push("/sales", "sales, sortBy=" + sb + " asc", "/sales?sortBy=" + sb + "&sortOrder=asc", "ORDERED BY A MONEY FLOAT with no tiebreak.");
      push("/sales", "sales, skip=2 take=3", "/sales?skip=2&take=3", "The same read paged: skip/take are translated by the database.");
      push("/sales", "sales, search=POS-00005", "/sales?search=POS-00005", "A case-insensitive contains across five ORed paths, three of them through relations.");
      push("/sales", "sales, search=water", "/sales?search=water", "The search reaching a line item's name through a some filter.");
      if (categories[0]) push("/sales", "sales of one category", "/sales?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "lineItems.some.product.categoryId: a filter two relations deep.");
      if (shopTenantIds[0]) push("/sales", "sales of tenant " + tail(shopTenantIds[0]), "/sales?tenantId={Tenant:" + shopTenantIds[0] + "}", "A filter on a relation-backed id.");
      push("/sales", "sales, September 2026", "/sales?dateFrom=2026-09-01&dateTo=2026-09-30", "A date range on soldAt.");
      for (const s of sales) push("/sales/:saleId", "sale " + String(s.saleNumber), "/sales/{PosSale:" + id(s._id) + "}", "Every sale in the fixture, one request each" + (s.status === "VOIDED" ? " - THE VOIDED ONE." : "."));
      push("/sales/:saleId", "sale that does not exist", "/sales/" + WRONG, wrongWhy);

      // ---- the shop account (ledger) -------------------------------------------------------
      push("/ledger", "shop accounts", "/ledger", "MONEY IN NO COLUMN: each tenant's balance = sum(amountOwed of not-voided sales) - sum(payments), by groupBy. Reads NOT_VOIDED_SALE (isSet).");
      push("/ledger", "shop accounts, hasBalance=true", "/ledger?hasBalance=true", "The same, keeping only tenants who owe.");
      for (const t of shopTenantIds) push("/ledger/:tenantId", "shop account of tenant " + tail(t), "/ledger/{Tenant:" + t + "}", "MONEY IN NO COLUMN: outstandingBalance, totalOwedOnSales, totalPayments, over the tenant's sales and payments.");
      if (otherTenant) push("/ledger/:tenantId", "shop account of a tenant with no shop record " + tail(otherTenant._id), "/ledger/{Tenant:" + id(otherTenant._id) + "}", "Zero sales, zero payments: the sums over nothing.");
      push("/ledger/:tenantId", "shop account of a tenant that does not exist", "/ledger/" + WRONG, wrongWhy);

      // ---- products and their stock --------------------------------------------------------
      push("/products/categories", "product categories", "/products/categories", "Active categories, by name.");
      push("/products/categories", "product categories, includeInactive=true", "/products/categories?includeInactive=true", "The other branch of the where clause.");
      push("/products", "products", "/products", "MONEY: sellingPrice, unitCost. STOCK: quantityOnHand and the stock status computed from the product's batches.");
      push("/products", "products, sortBy=sellingPrice desc", "/products?sortBy=sellingPrice&sortOrder=desc", "Ordered by a price with no tiebreak.");
      if (categories[0]) push("/products", "products of one category", "/products?categoryId={SaleProductCategory:" + id(categories[0]._id) + "}", "A filter on a relation-backed id.");
      for (const p of products) {
        const t = "/products/{SaleProduct:" + id(p._id) + "}";
        push("/products/:productId", "product " + String(p.name), t, "Every product, with its stock receipts.");
        push("/products/:productId/batches", "batches of " + String(p.name), t + "/batches", "THE POLYMORPHIC COLUMN: StockBatch where itemKind = SHOP_PRODUCT and itemId = this product's id. MONEY: costPerUnit, totalCost. STOCK: quantityLeft.");
        push("/products/:productId/history", "history of " + String(p.name), t + "/history", "BOTH POLYMORPHIC COLUMNS: batches and draws by itemId, and each draw's sourceId followed to its sale line (SHOP_SALE_LINE, SHOP_SALE_VOID) or adjustment.");
      }
      push("/products/:productId", "product that does not exist", "/products/" + WRONG, wrongWhy);
      push("/products/:productId/batches", "batches of a product that does not exist", "/products/" + WRONG + "/batches", wrongWhy);
      push("/products/:productId/history", "history of a product that does not exist", "/products/" + WRONG + "/history", wrongWhy);
    }
    return out;
  },
};
