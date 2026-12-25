/**
 * THE SAVE ROUTES OF THE SHOP AND STOCK STILL ON EXPRESS, ON A REAL POSTGRESQL: Supplies (made, changed, removed, Stock
 * In, used, adjusted, costed), Shop Products (the same) and their categories, Shop sales (sold, voided, removed) and
 * Supplier Bills and payouts.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. Every case and every run of `also` also proves the stock rules of `stockFaults`: each item holds
 * what its Stock Batches hold, and each batch what came in less what was drawn. After the cases, `also` proves what
 * takes more than one request: the same request twice at once, and a sale voided, then removed.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, proveSaveRoutes, said, type Actor, type Answer, type Changes, type Row, type SaveRouteApp, type SaveRouteCase, type Snapshot } from "@/test-support/pg-save-routes";

const C = hexId(0xc0e); // Hamar Homes
const D = hexId(0xd0e); // another Company
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa600 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const TENANT_USER = person(6, "Amina", "TENANT", C);
const OWNER = person(7, "Nimco", "PROPERTY_OWNER", C); // owns h1

const HODAN = hexId(0xb61);
const BAKARA = hexId(0xb62);
const D_BUILDING = hexId(0xb63);
const KEYS = ["h1", "h2", "b1", "foreign"] as const;
type Key = (typeof KEYS)[number];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
const UNIT = ids(0x1601);
const TENANT = ids(0x2601);
const LEASE = ids(0x4601);
const companyOf = (k: Key) => (k === "foreign" ? D : C);
const buildingOf = (k: Key) => ({ h1: HODAN, h2: HODAN, b1: BAKARA, foreign: D_BUILDING })[k];

const CASH = { bank: hexId(0x8061), till: hexId(0x8062), empty: hexId(0x8063), foreign: hexId(0x8064), safe: hexId(0x8065) };
const METHOD = { cash: hexId(0x8161), foreign: hexId(0x8162) };
const UOM = { pcs: hexId(0x8261), box: hexId(0x8262), litre: hexId(0x8263), foreign: hexId(0x8264) };
/** `empty` has no product and is switched off, so the list of what is for sale does not show it; `removed` was removed. */
const SHOP_CATEGORY = { own: hexId(0x8361), foreign: hexId(0x8362), empty: hexId(0x8367), removed: hexId(0x8368) };
const SUPPLY_CATEGORY = { own: hexId(0x8363), foreign: hexId(0x8364) };
const EXPENSE_CATEGORY = { own: hexId(0x8365), foreign: hexId(0x8366) };
/** Juba Wholesale is owed 210.60 of utility share; Hiiraan Hardware is owed nothing; Old Port Traders is switched off. */
const SUPPLIER = { own: hexId(0x8461), foreign: hexId(0x8462), idle: hexId(0x8463), inactive: hexId(0x8464) };
/** Still water: 10 at 0.80 on 1 December (2 sold, 1 on credit): 7 left. Last: one tin left. Legacy: 5, cost not known (2 sold). */
const PRODUCT = { water: hexId(0x5601), last: hexId(0x5602), legacy: hexId(0x5603), spare: hexId(0x5604), foreign: hexId(0x5605) };
/** Gloves: 40 at 0.50 on 1 December, 3 used. Bleach: 2 litres left. Legacy: 6, cost not known. */
const SUPPLY = { gloves: hexId(0x5701), bleach: hexId(0x5702), legacy: hexId(0x5703), spare: hexId(0x5704), foreign: hexId(0x5705) };
const made = {
  waterBatch: "", lastBatch: "", legacyProductBatch: "", foreignProductBatch: "", glovesBatch: "", bleachBatch: "", legacySupplyBatch: "", foreignSupplyBatch: "",
  salePaid: "", saleCredit: "", saleSettled: "", saleVoided: "", saleForeign: "", saleRemoved: "",
  bill: "", billPaid: "", billCancelled: "", billForeign: "",
};
const madeId = (param: string, of: keyof typeof made) => ({ get [param]() { return made[of]; } }) as Record<string, string>;
const madeIds = (params: Record<string, keyof typeof made | string>) =>
  Object.defineProperties({}, Object.fromEntries(Object.entries(params).map(([k, v]) => [k, { enumerable: true, get: () => (v in made ? made[v as keyof typeof made] : v) }]))) as Record<string, string>;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), utility_supplier_version: 1, ...at });
    for (const capability of ["pm", "pos"]) await add("platform_entitlements", { id: `${id.slice(0, -2)}${capability}`, company_id: id, capability, source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  }
  for (const u of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, TENANT_USER, OWNER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  for (const [id, company_id, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER]] as const) {
    await add("building", { id, company_id, name, ...at });
    await add("staff_assignment", { id, company_id, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  for (const key of KEYS) {
    const [company_id, id] = [companyOf(key), UNIT[key]];
    await add("unit", { id, company_id, building_id: buildingOf(key), unit_number: key.toUpperCase(), floor_number: 1, status: "OCCUPIED", ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id, status: "OCCUPIED", ...at });
    await add("pm_unit_letting_guards", { id, company_id });
    await add("core_persons", { id: TENANT[key], company_id, kind: "INDIVIDUAL", origin: "RECORDED", name: `Tenant of ${key}`, phone: "+252615550101", ...at });
    await add("tenant", { id: TENANT[key], company_id, person_id: TENANT[key], display_name: `Tenant of ${key}`, contact_phone: "+252615550101", is_active: true, ...at });
    await add("lease", { id: LEASE[key], company_id, unit_id: id, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2027-10-31"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });
    await add("lease_tenant", { id: LEASE[key], company_id, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });
  }
  // h1 is Nimco's: a Supply used on it may be charged to her.
  await add("core_persons", { id: hexId(0x3601), company_id: C, user_id: OWNER.id, kind: "INDIVIDUAL", origin: "RECORDED", name: OWNER.name, ...at });
  await add("ownership", { id: UNIT.h1, company_id: C, unit_id: UNIT.h1, owner_id: OWNER.id, person_id: hexId(0x3601), start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });

  for (const [id, company_id, name] of [[CASH.bank, C, "Main bank"], [CASH.till, C, "Shop till"], [CASH.empty, C, "Petty cash"], [CASH.foreign, D, "Other bank"], [CASH.safe, C, "Office safe"]] as const) {
    await add("account", { id, company_id, name, type: "BANK", balance: 0, ...at });
  }
  await add("payment_method", { id: METHOD.cash, company_id: C, name: "Cash", ...at });
  await add("payment_method", { id: METHOD.foreign, company_id: D, name: "Cash", ...at });
  for (const [id, company_id, name] of [[UOM.pcs, C, "pcs"], [UOM.box, C, "box"], [UOM.litre, C, "litre"], [UOM.foreign, D, "pcs"]] as const) await add("unit_of_measure", { id, company_id, name, ...at });
  await add("sale_product_category", { id: SHOP_CATEGORY.own, company_id: C, name: "Drinks", ...at });
  await add("sale_product_category", { id: SHOP_CATEGORY.foreign, company_id: D, name: "Drinks", ...at });
  await add("sale_product_category", { id: SHOP_CATEGORY.empty, company_id: C, name: "Stationery", is_active: false, ...at });
  await add("sale_product_category", { id: SHOP_CATEGORY.removed, company_id: C, name: "Phone cards", is_active: false, is_deleted: true, ...at });
  await add("inventory_category", { id: SUPPLY_CATEGORY.own, company_id: C, name: "Cleaning", ...at });
  await add("inventory_category", { id: SUPPLY_CATEGORY.foreign, company_id: D, name: "Cleaning", ...at });
  await add("expense_category", { id: EXPENSE_CATEGORY.own, company_id: C, name: "Shop fittings", ...at });
  await add("expense_category", { id: EXPENSE_CATEGORY.foreign, company_id: D, name: "Shop fittings", ...at });
  await add("supplier", { id: SUPPLIER.own, company_id: C, name: "Juba Wholesale", ...at });
  await add("supplier", { id: SUPPLIER.foreign, company_id: D, name: "Lido Wholesale", ...at });
  await add("supplier", { id: SUPPLIER.idle, company_id: C, name: "Hiiraan Hardware", ...at });
  await add("supplier", { id: SUPPLIER.inactive, company_id: C, name: "Old Port Traders", is_active: false, ...at });

  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const { createManualJournal } = await import("@/services/books/accounting.service");
  // The partners put 1000 in the bank, 50 in the till and 400 in the safe; D's bank holds 500.
  for (const [company, account, amount] of [[C, CASH.bank, 1000], [C, CASH.till, 50], [C, CASH.safe, 400], [D, CASH.foreign, 500]] as const) {
    const cash = await prisma.ledgerAccount.findFirstOrThrow({ where: { cashAndBankAccountId: account } });
    const capital = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId: company, systemKey: "CAPITAL" } });
    await withCashAndBankTransaction((tx) => createManualJournal(tx, company, { date: "2026-01-02", memo: "Put in by the partners", lines: [{ ledgerAccountId: cash.id, debit: amount }, { ledgerAccountId: capital.id, credit: amount }] }, company === C ? ADMIN.id : D_ADMIN.id));
  }

  // The items, each opened with its first Stock Batch; the legacy ones hold stock from before batches, at no known cost.
  const stock = await import("@/services/stock/stock.service");
  const { planOpeningBatch } = await import("@/services/stock/stock-rules");
  const open = async (kind: "SHOP_PRODUCT" | "SUPPLY", companyId: string, itemId: string, quantity: number, cost: number) =>
    (await withCashAndBankTransaction((tx) => stock.openStock(tx, { companyId, kind, itemId, plan: planOpeningBatch({ openingStock: quantity, openingCostPerUnit: cost, openingDate: "2026-12-01", now: day("2026-12-02") }), recordedById: ADMIN.id }))).id;
  const product = (id: string, company_id: string, name: string, price: number, extra: object = {}) =>
    add("sale_product", { id, company_id, name, category_id: company_id === C ? SHOP_CATEGORY.own : SHOP_CATEGORY.foreign, base_unit_id: company_id === C ? UOM.pcs : UOM.foreign, unit_of_measure: "pcs", selling_price: price, quantity_on_hand: 0, minimum_stock_level: 0, is_active: true, created_at: day("2026-11-01"), ...extra, ...at });
  await product(PRODUCT.water, C, "Still water", 1.5);
  await product(PRODUCT.last, C, "Tomato paste", 2.75);
  await product(PRODUCT.legacy, C, "Matches", 0.25, { quantity_on_hand: 5 });
  await product(PRODUCT.spare, C, "Old biscuits", 1);
  await product(PRODUCT.foreign, D, "Still water", 1.5);
  made.waterBatch = await open("SHOP_PRODUCT", C, PRODUCT.water, 10, 0.8);
  made.lastBatch = await open("SHOP_PRODUCT", C, PRODUCT.last, 1, 1.9);
  await open("SHOP_PRODUCT", C, PRODUCT.spare, 0, 0);
  made.foreignProductBatch = await open("SHOP_PRODUCT", D, PRODUCT.foreign, 10, 0.8);
  const supply = (id: string, company_id: string, name: string, extra: object = {}) =>
    add("inventory_item", { id, company_id, name, category_id: company_id === C ? SUPPLY_CATEGORY.own : SUPPLY_CATEGORY.foreign, base_unit_id: company_id === C ? UOM.pcs : UOM.foreign, quantity_on_hand: 0, minimum_stock_level: 0, is_active: true, created_at: day("2026-11-01"), ...extra, ...at });
  await supply(SUPPLY.gloves, C, "Gloves", { buying_unit_id: UOM.box, buying_unit_size: 10 });
  await supply(SUPPLY.bleach, C, "Bleach", { base_unit_id: UOM.litre });
  await supply(SUPPLY.legacy, C, "Mop heads", { quantity_on_hand: 6 });
  await supply(SUPPLY.spare, C, "Old brooms");
  await supply(SUPPLY.foreign, D, "Gloves");
  made.glovesBatch = await open("SUPPLY", C, SUPPLY.gloves, 40, 0.5);
  made.bleachBatch = await open("SUPPLY", C, SUPPLY.bleach, 2, 3);
  await open("SUPPLY", C, SUPPLY.spare, 0, 0);
  made.foreignSupplyBatch = await open("SUPPLY", D, SUPPLY.foreign, 10, 0.5);
  await withCashAndBankTransaction(async (tx) => {
    await stock.ensureStockOpened(tx, { companyId: C, kind: "SHOP_PRODUCT", itemId: PRODUCT.legacy });
    await stock.ensureStockOpened(tx, { companyId: C, kind: "SUPPLY", itemId: SUPPLY.legacy });
  });
  const batchOf = async (itemId: string) => (await prisma.stockBatch.findFirstOrThrow({ where: { itemId } })).id;
  made.legacyProductBatch = await batchOf(PRODUCT.legacy);
  made.legacySupplyBatch = await batchOf(SUPPLY.legacy);

  // Three pairs of gloves used on h2's Building.
  const { recordSupplyUsage } = await import("@/services/stock/supply-usage.service");
  await withCashAndBankTransaction((tx) => recordSupplyUsage(tx, { companyId: C, itemId: SUPPLY.gloves, quantity: 3, usedAt: day("2026-12-03"), unitId: UNIT.h2, recordedById: ADMIN.id }));

  // The sales: two of water paid into the bank, one on credit, 3 on credit since paid off, two of the legacy matches, one voided; D's.
  const { ensureSaleCounter } = await import("@/services/shop/sale-number.service");
  const { recordShopSale } = await import("@/services/shop/shop-sale.service");
  const shop = await import("@/services/shop/shop-account.service");
  for (const company of [C, D]) await ensureSaleCounter(prisma, company);
  const sell = async (key: Key, lines: Array<{ productId: string; quantity: number }>, paid: boolean, date: string, time = "00:00") =>
    (await withCashAndBankTransaction((tx) =>
      recordShopSale(tx, {
        companyId: companyOf(key), tenantId: TENANT[key], unitId: UNIT[key], cashierId: key === "foreign" ? D_ADMIN.id : ADMIN.id, soldAt: new Date(`${date}T${time}:00.000Z`), canDiscount: false,
        sale: paid ? { lines, paymentStatus: "PAID", paidIntoAccountId: key === "foreign" ? CASH.foreign : CASH.bank, paymentMethodId: key === "foreign" ? METHOD.foreign : METHOD.cash } : { lines, paymentStatus: "CUSTOMER_ACCOUNT" },
      }),
    )).sale.id;
  made.salePaid = await sell("h1", [{ productId: PRODUCT.water, quantity: 2 }], true, "2026-12-04");
  // Not at the same moment as the next one: the lists are sorted by this time alone, and PostgreSQL gives a tie in any order.
  made.saleCredit = await sell("h1", [{ productId: PRODUCT.water, quantity: 1 }], false, "2026-12-05", "00:30");
  made.saleSettled = await sell("h2", [{ productId: PRODUCT.legacy, quantity: 2 }], false, "2026-12-05");
  made.saleVoided = await sell("h2", [{ productId: PRODUCT.water, quantity: 1 }], true, "2026-12-06");
  made.saleForeign = await sell("foreign", [{ productId: PRODUCT.foreign, quantity: 1 }], true, "2026-12-04");
  await withCashAndBankTransaction(async (tx) => {
    await shop.recordShopAccountPayment(tx, { companyId: C, tenantId: TENANT.h2, unitId: UNIT.h2, amount: 0.5, paidIntoAccountId: CASH.bank, paymentMethodId: METHOD.cash, paidAt: "2026-12-06", recordedById: ADMIN.id });
    await shop.voidShopSale(tx, { companyId: C, saleId: made.saleVoided, reason: "Rung up twice", voidedById: ADMIN.id });
  });

  // Supplier Bills: one owed, one part paid, one cancelled, D's; and 210.60 the tenants paid of the power the Supplier sells.
  const suppliers = await import("@/services/supplier/supplier-bill.service");
  const { postJournalEntry } = await import("@/services/books/books.service");
  const { JOURNAL_SOURCE } = await import("@/services/books/posting-plans");
  const { postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  await withCashAndBankTransaction(async (tx) => {
    const bill = async (companyId: string, supplierId: string, categoryId: string, amount: number) =>
      (await suppliers.createSupplierBillTx(tx, { companyId, supplierId, bill: { description: "Shelving", amount, categoryId, billDate: "2026-12-01" } })).id;
    made.bill = await bill(C, SUPPLIER.own, EXPENSE_CATEGORY.own, 120.4);
    made.billPaid = await bill(C, SUPPLIER.own, EXPENSE_CATEGORY.own, 80);
    made.billCancelled = await bill(C, SUPPLIER.own, EXPENSE_CATEGORY.own, 15);
    made.billForeign = await bill(D, SUPPLIER.foreign, EXPENSE_CATEGORY.foreign, 60);
    await suppliers.recordSupplierPaymentTx(tx, { companyId: C, billId: made.billPaid, amount: 30, accountId: CASH.bank, paymentMethodId: METHOD.cash, paidAt: day("2026-12-02") });
    await suppliers.cancelSupplierBillTx(tx, { companyId: C, billId: made.billCancelled, reason: "Entered twice" });
    for (const [companyId, account, supplierId, amount] of [[C, CASH.bank, SUPPLIER.own, 210.6], [D, CASH.foreign, SUPPLIER.foreign, 99]] as const) {
      const posted = await postJournalEntry(tx, {
        companyId, date: day("2026-12-01"), source: { type: JOURNAL_SOURCE.MANUAL }, memo: "Power share paid by the tenants",
        lines: [{ cashAndBankAccountId: account, debit: amount }, { accountKey: "OWED_TO_UTILITY_PROVIDERS", credit: amount, supplierId }],
      });
      await postCashAndBank(tx, { companyId, entries: [{ accountId: account, type: "CREDIT", amount }], referenceType: "MANUAL_JOURNAL", referenceId: posted.status === "POSTED" ? posted.entry.id : "", description: "Power share paid by the tenants" });
    }
  });
  // The Companies' stock lists are up to date (the app brings an older Company up to date at its first stock request).
  const { ensureStockSetup } = await import("@/services/stock/units-of-measure.service");
  for (const company of [C, D]) await ensureStockSetup(company, prisma);
}

// ------------------------------------------------------------------ stock

const qty = (v: unknown) => Math.round(Number(v ?? 0) * 1e6);
/** Every stock rule the rows break: an item holds what its batches hold, and a batch what came in less what was drawn. */
function stockFaults(s: Snapshot): string[] {
  const t = (name: string) => s[name] ?? [];
  const faults: string[] = [];
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
  for (const [table, kind] of [["sale_product", "SHOP_PRODUCT"], ["inventory_item", "SUPPLY"]] as const) {
    for (const item of t(table)) {
      const batches = t("stock_batch").filter((b) => b.item_kind === kind && b.item_id === item.id);
      const held = sum(batches, (b) => qty(b.quantity_left));
      if (item.stock_opened_at && held !== qty(item.quantity_on_hand)) faults.push(`${table} ${item.name}: on hand ${item.quantity_on_hand}, its batches hold ${held / 1e6}`);
      for (const b of batches) {
        const drawn = sum(t("stock_batch_draw").filter((d) => d.batch_id === b.id), (d) => qty(d.quantity));
        if (qty(b.quantity_received) - drawn !== qty(b.quantity_left)) faults.push(`batch ${b.id} of ${item.name}: received ${b.quantity_received}, drawn ${drawn / 1e6}, left ${b.quantity_left}`);
        if (qty(b.quantity_left) < 0) faults.push(`batch ${b.id} of ${item.name}: ${b.quantity_left} left`);
      }
    }
  }
  return faults;
}
const stockHolds = async (app: SaveRouteApp) => expect(stockFaults(await app.rows())).toEqual([]);
const onHand = (changes: Changes, table: string) => Object.fromEntries((changes[table]?.changed ?? []).map((c) => [c.after.id, c.after.quantity_on_hand]));

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string | RegExp]>;
/** Stock is the Company's, not a Building's: a manager of any of its Buildings keeps it. */
const COMPANY_WIDE = { [OTHER_BUILDING]: null };
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const REASON = { reason: "Rung up by mistake" };
const PAID_INTO = { paidIntoAccountId: CASH.bank, paymentMethodId: METHOD.cash };

const NEW_SUPPLY = { name: "Floor cleaner", categoryId: SUPPLY_CATEGORY.own, baseUnitId: UOM.litre, openingStock: 12, openingCostPerUnit: 2.5, openingDate: "2026-12-01", minimumStockLevel: 2, location: "Store A" };
const NEW_PRODUCT = { name: "Mango juice", categoryId: SHOP_CATEGORY.own, baseUnitId: UOM.pcs, sellingPrice: 2.25, openingStock: 24, openingCostPerUnit: 1.1, openingDate: "2026-12-01", minimumStockLevel: 6 };
/** Two boxes of ten at 6 a box: 20 at 0.60, 12 out of the bank. */
const GLOVES_IN = { quantity: 2, inBuyingUnit: true, costPerUnit: 6, cashAndBankAccountId: CASH.bank, supplierId: SUPPLIER.own, receivedAt: "2026-12-08", reference: "GRN-1" };
const WATER_IN = { quantity: 24, costPerUnit: 0.75, cashAndBankAccountId: CASH.bank, receivedAt: "2026-12-08", reference: "GRN-2" };
/** Three of water at 1.50: 4.50, 2 paid into the bank and 2.50 on h1's Shop Account. */
const NEW_SALE = { tenantId: TENANT.h1, unitId: UNIT.h1, paymentStatus: "PARTIAL_PAID", amountPaid: 2, ...PAID_INTO, lineItems: [{ productId: PRODUCT.water, quantity: 3 }], soldAt: "2026-12-09T08:00:00.000Z" };
const NEW_BILL = { description: "Shelving for the shop", amount: 240.5, categoryId: EXPENSE_CATEGORY.own, billDate: "2026-12-05", dueDate: "2026-12-31", buildingId: HODAN, reference: "SH-7" };
const PAYOUT = { amount: 50.6, accountId: CASH.bank, paymentMethodId: METHOD.cash, paidAt: "2026-12-07", reference: "TRF-1" };

/** Shared by Supplies and Shop Products: the stock routes take the same body. */
const WRITE_DOWN = { kind: "COST_WRITE_DOWN", newCostPerUnit: 0.5, reason: "EXPIRED", adjustedAt: "2026-12-07" };
const LOSS = { kind: "QUANTITY_LOSS", quantity: 4, reason: "DAMAGED", adjustedAt: "2026-12-07" };
/** A category's row as the routes answer it. */
const categoryShown = (row: Row) => ({
  id: row.id, name: row.name, description: row.description, isActive: row.is_active, isDeleted: row.is_deleted, companyId: row.company_id,
  createdAt: expect.stringMatching(/Z$/), updatedAt: expect.stringMatching(/Z$/),
});
/** A body that names a record the seed made: read when it is sent. */
const later = (body: () => object) => ({ toJSON: body });

const cases: SaveRouteCase[] = [
  // ------------------------------------------------------------------ Supplies
  {
    route: "POST /inventory/items",
    body: NEW_SUPPLY,
    status: 201,
    money: true,
    audit: [],
    writes: { inventory_item: "+1", stock_batch: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(400, "Invalid or inactive category"), ...COMPANY_WIDE },
    async saved({ changes, app, answer }) {
      const [item] = changes.inventory_item.added;
      expect(item).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Floor cleaner", category_id: SUPPLY_CATEGORY.own, base_unit_id: UOM.litre, quantity_on_hand: 12, minimum_stock_level: 2, location: "Store A", is_active: true, is_deleted: false });
      expect(changes.stock_batch.added[0]).toMatchObject({ company_id: C, item_kind: "SUPPLY", item_id: item.id, source: "OPENING", quantity_received: 12, quantity_left: 12, cost_per_unit: 2.5, cost_missing: false });
      expect(await booked(app, changes)).toEqual({ STOCK_OPENING: ["OPENING_BALANCES -30", "STOCK_SUPPLIES 30"] });
    },
    refuses: [
      { why: "no name", body: { ...NEW_SUPPLY, name: " " }, status: 400, error: "Item name is required" },
      { why: "no category", body: { ...NEW_SUPPLY, categoryId: undefined }, status: 400, error: "Category is required" },
      { why: "another Company's category", body: { ...NEW_SUPPLY, categoryId: SUPPLY_CATEGORY.foreign }, status: 400, error: "Invalid or inactive category" },
      { why: "no base unit", body: { ...NEW_SUPPLY, baseUnitId: undefined }, status: 400, error: "Base unit is required" },
      { why: "another Company's unit of measure", body: { ...NEW_SUPPLY, baseUnitId: UOM.foreign }, status: 400, error: "Base unit not found" },
      { why: "a negative minimum", body: { ...NEW_SUPPLY, minimumStockLevel: -1 }, status: 400, error: "Minimum stock level cannot be negative" },
      { why: "a negative opening stock", body: { ...NEW_SUPPLY, openingStock: -1 }, status: 400, error: "Opening stock cannot be negative" },
      { why: "no opening cost", body: { ...NEW_SUPPLY, openingCostPerUnit: undefined }, status: 400, error: "Opening cost per unit is required" },
      { why: "an opening date to come", body: { ...NEW_SUPPLY, openingDate: "2026-12-20" }, status: 400, error: "Opening date cannot be in the future" },
    ],
  },
  {
    route: "PUT /inventory/items/:itemId",
    params: { itemId: SUPPLY.gloves },
    body: { name: "Nitrile gloves", minimumStockLevel: 5, location: "Store B" },
    status: 200,
    audit: [],
    writes: { inventory_item: "~1" },
    strangers: { ...foreignSays(404, "Inventory item not found"), ...COMPANY_WIDE },
    saved({ changes }) {
      expect(changes.inventory_item.changed[0].after).toMatchObject({ id: SUPPLY.gloves, name: "Nitrile gloves", minimum_stock_level: 5, location: "Store B", quantity_on_hand: 37, base_unit_id: UOM.pcs, buying_unit_size: 10 });
    },
    refuses: [
      { why: "a quantity on hand", body: { quantityOnHand: 50 }, status: 400, error: "Quantity on hand cannot be edited. It changes only through Stock In, usage, or a Stock Adjustment." },
      { why: "an empty name", body: { name: " " }, status: 400, error: "Item name cannot be empty" },
      { why: "another Company's category", body: { categoryId: SUPPLY_CATEGORY.foreign }, status: 400, error: "Invalid or inactive category" },
      { why: "a negative minimum", body: { minimumStockLevel: -2 }, status: 400, error: "Valid minimum stock level is required" },
      { why: "another base unit once stock has moved", body: { baseUnitId: UOM.litre }, status: 400, error: "The base unit cannot be changed once stock has come in or been used, because existing quantities are counted in it." },
      { why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 404, error: "Inventory item not found" },
    ],
  },
  {
    route: "DELETE /inventory/items/:itemId",
    params: { itemId: SUPPLY.spare },
    status: 200,
    audit: [],
    writes: { inventory_item: "~1" },
    strangers: { ...foreignSays(404, "Inventory item not found"), ...COMPANY_WIDE },
    saved({ changes }) {
      expect(changes.inventory_item.changed[0].after).toMatchObject({ id: SUPPLY.spare, is_deleted: true, is_active: false });
    },
    refuses: [{ why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 404, error: "Inventory item not found" }],
  },
  {
    route: "POST /inventory/items/:itemId/stock-in",
    params: { itemId: SUPPLY.gloves },
    body: GLOVES_IN,
    status: 201,
    money: true,
    audit: [],
    writes: { inventory_item: "~1", stock_batch: "+1", inventory_stock_receipt: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(404, "Inventory item not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      const [batch] = changes.stock_batch.added;
      expect(batch).toMatchObject({ item_kind: "SUPPLY", item_id: SUPPLY.gloves, source: "STOCK_IN", quantity_received: 20, quantity_left: 20, cost_per_unit: 0.6, total_cost: 12, entered_quantity: 2, entered_in_buying_unit: true, entered_cost_per_unit: 6, supplier_id: SUPPLIER.own, paid_from_account_id: CASH.bank, reference: "GRN-1" });
      expect(onHand(changes, "inventory_item")).toEqual({ [SUPPLY.gloves]: 57 });
      expect(changes.inventory_stock_receipt.added[0]).toMatchObject({ item_id: SUPPLY.gloves, quantity_received: 20, balance_after: 57, stock_batch_id: batch.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 12, reference_id: batch.id, id: batch.cash_and_bank_transaction_id });
      expect(cents(changes.account.changed[0].before.balance) - cents(changes.account.changed[0].after.balance)).toBe(1200);
      expect(await booked(app, changes)).toEqual({ STOCK_IN: ["Cash & Bank -12", "STOCK_SUPPLIES 12"] });
    },
    refuses: [
      { why: "no quantity", body: { ...GLOVES_IN, quantity: 0 }, status: 400, error: "Quantity received must be greater than zero" },
      { why: "a cost below zero", body: { ...GLOVES_IN, costPerUnit: -1 }, status: 400, error: "Cost per unit is required (zero or more)" },
      { why: "no account to pay from", body: { ...GLOVES_IN, cashAndBankAccountId: undefined }, status: 400, error: "Choose the Cash & Bank Account this stock was paid from" },
      { why: "a date to come", body: { ...GLOVES_IN, receivedAt: "2026-12-20" }, status: 400, error: "Date received cannot be in the future" },
      { why: "an account that cannot pay it", body: { ...GLOVES_IN, cashAndBankAccountId: CASH.empty }, status: 400, error: /Petty cash/ },
      { why: "another Company's account", body: { ...GLOVES_IN, cashAndBankAccountId: CASH.foreign }, status: 400, error: /not found/ },
      { why: "another Company's Supplier", body: { ...GLOVES_IN, supplierId: SUPPLIER.foreign }, status: 400, error: "Supplier not found or inactive" },
      { why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 404, error: "Inventory item not found" },
    ],
  },
  {
    route: "POST /inventory/items/:itemId/usages",
    params: { itemId: SUPPLY.gloves },
    body: { quantityUsed: 4, unitId: UNIT.h1, chargeToOwner: true, usedAt: "2026-12-08", reason: "Cleaning after a leak" },
    status: 201,
    money: true,
    audit: [],
    writes: { inventory_usage: "+1", stock_batch: "~1", stock_batch_draw: "+1", inventory_item: "~1", owner_ledger_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(400, "Supply not found or inactive"), [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    async saved({ changes, app }) {
      const [usage] = changes.inventory_usage.added;
      expect(usage).toMatchObject({ company_id: C, item_id: SUPPLY.gloves, quantity_used: 4, unit_id: UNIT.h1, total_cost: 2, charged_to_owner: true, owner_id: OWNER.id });
      expect(changes.stock_batch_draw.added[0]).toMatchObject({ batch_id: made.glovesBatch, quantity: 4, cost_per_unit: 0.5, source_type: "SUPPLY_USAGE", source_id: usage.id });
      expect(onHand(changes, "inventory_item")).toEqual({ [SUPPLY.gloves]: 33 });
      expect(changes.owner_ledger_transaction.added[0]).toMatchObject({ company_id: C, owner_id: OWNER.id, unit_id: UNIT.h1, type: "OWNER_CHARGE", amount: 2 });
      expect(await booked(app, changes)).toEqual({ SUPPLY_USAGE: ["OWNER_FUNDS_PAYABLE 2", "STOCK_SUPPLIES -2"] });
    },
    refuses: [
      { why: "no quantity", body: { quantityUsed: 0 }, status: 400, error: "Quantity used must be greater than zero" },
      { why: "more than there is", body: { quantityUsed: 38 }, status: 400, error: /^Not enough stock/ },
      { why: "a Unit with no Owner, charged to its Owner", body: { quantityUsed: 1, unitId: UNIT.h2, chargeToOwner: true }, status: 400, error: "This Unit has no Owner to charge" },
      { why: "another Company's Unit", body: { quantityUsed: 1, unitId: UNIT.foreign }, status: 400, error: "Unit not found" },
      { why: "a Unit of another Building", body: { quantityUsed: 1, unitId: UNIT.b1 }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 400, error: "Supply not found or inactive" },
    ],
  },
  {
    route: "POST /inventory/items/:itemId/usages/preview",
    params: { itemId: SUPPLY.gloves },
    body: { quantity: 4, unitId: UNIT.h1 },
    status: 200,
    audit: [],
    writes: {},
    strangers: { ...foreignSays(404, "Inventory item not found"), [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    saved({ answer }) {
      expect(answer.body?.data).toMatchObject({ split: { totalCost: 2, hasMissingCost: false }, unitId: UNIT.h1, canChargeToOwner: true });
    },
    refuses: [
      { why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 404, error: "Inventory item not found" },
      { why: "a Unit of another Building", body: { quantity: 1, unitId: UNIT.b1 }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /inventory/items/:itemId/adjustments",
    params: { itemId: SUPPLY.gloves },
    body: later(() => ({ ...LOSS, batchId: made.glovesBatch })),
    status: 201,
    money: true,
    audit: [],
    writes: { stock_adjustment: "+1", stock_batch: "~1", stock_batch_draw: "+1", inventory_item: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(404, "Inventory item not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      expect(changes.stock_adjustment.added[0]).toMatchObject({ company_id: C, item_kind: "SUPPLY", item_id: SUPPLY.gloves, batch_id: made.glovesBatch, kind: "QUANTITY_LOSS", reason: "DAMAGED", quantity: 4, cost_per_unit: 0.5, value_lost: 2 });
      expect(onHand(changes, "inventory_item")).toEqual({ [SUPPLY.gloves]: 33 });
      expect(changes.stock_batch.changed[0].after).toMatchObject({ id: made.glovesBatch, quantity_left: 33 });
      expect(await booked(app, changes)).toEqual({ STOCK_ADJUSTMENT: ["STOCK_LOSSES 2", "STOCK_SUPPLIES -2"] });
    },
    refuses: [
      { why: "no batch", body: LOSS, status: 400, error: "Choose the Stock Batch to adjust" },
      { why: "another Company's batch", body: later(() => ({ ...LOSS, batchId: made.foreignSupplyBatch })), status: 400, error: "Stock Batch not found" },
      { why: "a batch of another Supply", body: later(() => ({ ...LOSS, batchId: made.bleachBatch })), status: 400, error: "Stock Batch not found" },
      { why: "more than the batch holds", body: later(() => ({ ...LOSS, quantity: 38, batchId: made.glovesBatch })), status: 400, error: "This batch has only 37 left" },
      { why: "another reason, unexplained", body: later(() => ({ ...LOSS, reason: "OTHER", batchId: made.glovesBatch })), status: 400, error: "Add a note to explain the reason" },
      { why: "no kind", body: later(() => ({ ...LOSS, kind: "LOST", batchId: made.glovesBatch })), status: 400, error: "Choose a quantity loss or a cost write-down" },
      { why: "another Company's Supply", params: { itemId: SUPPLY.foreign }, status: 404, error: "Inventory item not found" },
    ],
  },
  {
    route: "PATCH /inventory/items/:itemId/batches/:batchId/cost",
    params: madeIds({ itemId: SUPPLY.legacy, batchId: "legacySupplyBatch" }),
    body: { costPerUnit: 1.75 },
    status: 200,
    money: true,
    audit: [],
    writes: { stock_batch: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(400, "Stock Batch not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      expect(changes.stock_batch.changed[0].after).toMatchObject({ id: made.legacySupplyBatch, cost_per_unit: 1.75, cost_missing: false, quantity_left: 6 });
      expect(await booked(app, changes)).toEqual({ STOCK_OPENING: ["OPENING_BALANCES -10.5", "STOCK_SUPPLIES 10.5"] });
    },
    refuses: [
      { why: "a negative cost", body: { costPerUnit: -1 }, status: 400, error: "Cost per unit cannot be negative" },
      { why: "no cost", body: {}, status: 400, error: "Cost per unit is required" },
      { why: "a batch whose cost is known", params: madeIds({ itemId: SUPPLY.gloves, batchId: "glovesBatch" }), status: 400, error: "This Stock Batch's cost is already set" },
      { why: "another Company's batch", params: madeIds({ itemId: SUPPLY.foreign, batchId: "foreignSupplyBatch" }), status: 400, error: "Stock Batch not found" },
    ],
  },
  // ------------------------------------------------------------------ Shop Products
  {
    route: "POST /pos/products",
    body: NEW_PRODUCT,
    status: 201,
    money: true,
    audit: [],
    writes: { sale_product: "+1", stock_batch: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(400, "Invalid or inactive category"), ...COMPANY_WIDE },
    async saved({ changes, app, answer }) {
      const [product] = changes.sale_product.added;
      expect(product).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Mango juice", category_id: SHOP_CATEGORY.own, base_unit_id: UOM.pcs, unit_of_measure: "pcs", selling_price: 2.25, quantity_on_hand: 24, minimum_stock_level: 6, is_active: true });
      expect(changes.stock_batch.added[0]).toMatchObject({ item_kind: "SHOP_PRODUCT", item_id: product.id, source: "OPENING", quantity_received: 24, quantity_left: 24, cost_per_unit: 1.1 });
      expect(await booked(app, changes)).toEqual({ STOCK_OPENING: ["OPENING_BALANCES -26.4", "STOCK_SHOP 26.4"] });
    },
    refuses: [
      { why: "no name", body: { ...NEW_PRODUCT, name: "" }, status: 400, error: "Product name is required" },
      { why: "no category", body: { ...NEW_PRODUCT, categoryId: undefined }, status: 400, error: "Category is required" },
      { why: "another Company's category", body: { ...NEW_PRODUCT, categoryId: SHOP_CATEGORY.foreign }, status: 400, error: "Invalid or inactive category" },
      { why: "no price", body: { ...NEW_PRODUCT, sellingPrice: undefined }, status: 400, error: "Valid selling price is required" },
      { why: "a negative price", body: { ...NEW_PRODUCT, sellingPrice: -1 }, status: 400, error: "Valid selling price is required" },
      { why: "another Company's unit of measure", body: { ...NEW_PRODUCT, baseUnitId: UOM.foreign }, status: 400, error: "Base unit not found" },
      { why: "a buying unit the same as the base unit", body: { ...NEW_PRODUCT, buyingUnitId: UOM.pcs, buyingUnitSize: 12 }, status: 400, error: "The buying unit must differ from the base unit" },
      { why: "a negative opening stock", body: { ...NEW_PRODUCT, openingStock: -3 }, status: 400, error: "Opening stock cannot be negative" },
    ],
  },
  {
    route: "PUT /pos/products/:productId",
    params: { productId: PRODUCT.water },
    body: { name: "Still water 500ml", sellingPrice: 1.75, minimumStockLevel: 4 },
    status: 200,
    audit: [],
    writes: { sale_product: "~1" },
    strangers: { ...foreignSays(404, "Product not found"), ...COMPANY_WIDE },
    saved({ changes }) {
      expect(changes.sale_product.changed[0].after).toMatchObject({ id: PRODUCT.water, name: "Still water 500ml", selling_price: 1.75, minimum_stock_level: 4, quantity_on_hand: 7 });
    },
    refuses: [
      { why: "another quantity on hand", body: { quantityOnHand: 9 }, status: 400, error: "Quantity on hand cannot be edited. It changes only through Stock In, a sale, or a Stock Adjustment." },
      { why: "an empty name", body: { name: "" }, status: 400, error: "Product name cannot be empty" },
      { why: "a negative price", body: { sellingPrice: -1 }, status: 400, error: "Valid selling price is required" },
      { why: "another Company's category", body: { categoryId: SHOP_CATEGORY.foreign }, status: 400, error: "Invalid or inactive category" },
      { why: "another base unit once stock has moved", body: { baseUnitId: UOM.box }, status: 400, error: "The base unit cannot be changed once stock has come in or been sold, because existing quantities are counted in it." },
      { why: "another Company's Product", params: { productId: PRODUCT.foreign }, status: 404, error: "Product not found" },
    ],
  },
  {
    route: "DELETE /pos/products/:productId",
    params: { productId: PRODUCT.spare },
    status: 200,
    audit: [],
    writes: { sale_product: "~1" },
    strangers: { ...foreignSays(404, "Product not found"), ...COMPANY_WIDE },
    saved({ changes }) {
      expect(changes.sale_product.changed[0].after).toMatchObject({ id: PRODUCT.spare, is_deleted: true, is_active: false });
    },
    refuses: [{ why: "another Company's Product", params: { productId: PRODUCT.foreign }, status: 404, error: "Product not found" }],
  },
  {
    route: "POST /pos/products/categories",
    body: { name: "  Snacks ", description: " Crisps and biscuits " },
    status: 201,
    audit: [],
    writes: { sale_product_category: "+1" },
    // It names no record: each Company makes one of its own (asked in `also`).
    strangers: { [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null, ...COMPANY_WIDE },
    saved({ changes, answer }) {
      const [category] = changes.sale_product_category.added;
      expect(category).toMatchObject({ company_id: C, name: "Snacks", description: "Crisps and biscuits", is_active: true, is_deleted: false });
      expect(answer.body).toEqual({ success: true, data: categoryShown(category), message: "Product category created successfully" });
    },
    refuses: [
      { why: "no name", body: { description: "Crisps" }, status: 400, error: "Category name is required" },
      { why: "a name of spaces", body: { name: "  " }, status: 400, error: "Category name is required" },
      { why: "a name over 200 characters", body: { name: "x".repeat(201) }, status: 400, error: "Name must be 200 characters or fewer" },
      { why: "a name taken", body: { name: "Drinks" }, status: 400, error: "A category with this name already exists" },
      { why: "the name of a category that is switched off", body: { name: "Stationery" }, status: 400, error: "A category with this name already exists" },
    ],
  },
  {
    route: "PUT /pos/products/categories/:categoryId",
    params: { categoryId: SHOP_CATEGORY.own },
    body: { name: " Cold drinks ", description: " From the fridge ", isActive: false },
    status: 200,
    audit: [],
    writes: { sale_product_category: "~1" },
    strangers: { ...foreignSays(404, "Product category not found"), ...COMPANY_WIDE },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.sale_product_category.changed;
      expect(after).toEqual({ ...before, id: SHOP_CATEGORY.own, name: "Cold drinks", name_folded: "cold drinks", description: "From the fridge", is_active: false, updated_at: after.updated_at });
      expect(answer.body).toEqual({ success: true, data: categoryShown(after), message: "Product category updated successfully" });
    },
    refuses: [
      { why: "a name of spaces", body: { name: " " }, status: 400, error: "Category name cannot be empty" },
      { why: "a name over 200 characters", body: { name: "x".repeat(201) }, status: 400, error: "Name must be 200 characters or fewer" },
      { why: "a name taken", body: { name: "Stationery" }, status: 400, error: "A category with this name already exists" },
      { why: "another Company's category", params: { categoryId: SHOP_CATEGORY.foreign }, status: 404, error: "Product category not found" },
      { why: "a category that was removed", params: { categoryId: SHOP_CATEGORY.removed }, status: 404, error: "Product category not found" },
      { why: "an id that is not an id", params: { categoryId: "not-an-id" }, status: 404, error: "Product category not found" },
    ],
  },
  {
    route: "DELETE /pos/products/categories/:categoryId",
    params: { categoryId: SHOP_CATEGORY.empty },
    status: 200,
    audit: [],
    writes: { sale_product_category: "~1" },
    strangers: { ...foreignSays(404, "Product category not found"), ...COMPANY_WIDE },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.sale_product_category.changed;
      expect(after).toEqual({ ...before, id: SHOP_CATEGORY.empty, is_deleted: true, is_active: false, updated_at: after.updated_at });
      expect(answer.body).toEqual({ success: true, message: "Product category deleted successfully" });
    },
    refuses: [
      { why: "a category with products", params: { categoryId: SHOP_CATEGORY.own }, status: 400, error: "Cannot delete category that has products. Reassign or remove products first." },
      { why: "another Company's category", params: { categoryId: SHOP_CATEGORY.foreign }, status: 404, error: "Product category not found" },
      { why: "a category that was removed already", params: { categoryId: SHOP_CATEGORY.removed }, status: 404, error: "Product category not found" },
      { why: "an id that is not an id", params: { categoryId: "not-an-id" }, status: 404, error: "Product category not found" },
    ],
  },
  {
    route: "POST /pos/products/:productId/stock-in",
    params: { productId: PRODUCT.water },
    body: WATER_IN,
    status: 201,
    money: true,
    audit: [],
    writes: { sale_product: "~1", stock_batch: "+1", sale_product_stock_receipt: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(404, "Product not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      const [batch] = changes.stock_batch.added;
      expect(batch).toMatchObject({ item_kind: "SHOP_PRODUCT", item_id: PRODUCT.water, source: "STOCK_IN", quantity_received: 24, quantity_left: 24, cost_per_unit: 0.75, total_cost: 18, paid_from_account_id: CASH.bank, supplier_id: null });
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 31 });
      expect(changes.sale_product_stock_receipt.added[0]).toMatchObject({ product_id: PRODUCT.water, quantity_received: 24, balance_after: 31, stock_batch_id: batch.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 18, reference_id: batch.id });
      expect(await booked(app, changes)).toEqual({ STOCK_IN: ["Cash & Bank -18", "STOCK_SHOP 18"] });
    },
    refuses: [
      { why: "a quantity below zero", body: { ...WATER_IN, quantity: -1 }, status: 400, error: "Quantity received must be greater than zero" },
      { why: "in a buying unit it does not have", body: { ...WATER_IN, inBuyingUnit: true }, status: 400, error: "This item has no buying unit" },
      { why: "an expiry before it came in", body: { ...WATER_IN, expiresAt: "2026-11-01" }, status: 400, error: "Expiry date cannot be before the date received" },
      { why: "an account that cannot pay it", body: { ...WATER_IN, cashAndBankAccountId: CASH.empty }, status: 400, error: /Petty cash/ },
      { why: "another Company's account", body: { ...WATER_IN, cashAndBankAccountId: CASH.foreign }, status: 400, error: /not found/ },
      { why: "another Company's Product", params: { productId: PRODUCT.foreign }, status: 404, error: "Product not found" },
    ],
  },
  {
    route: "POST /pos/products/:productId/adjustments",
    params: { productId: PRODUCT.water },
    body: later(() => ({ ...WRITE_DOWN, batchId: made.waterBatch })),
    status: 201,
    money: true,
    audit: [],
    writes: { stock_adjustment: "+1", stock_batch: "~1", sale_product: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays(404, "Product not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      expect(changes.stock_adjustment.added[0]).toMatchObject({ item_kind: "SHOP_PRODUCT", item_id: PRODUCT.water, batch_id: made.waterBatch, kind: "COST_WRITE_DOWN", reason: "EXPIRED", quantity: 7, cost_per_unit: 0.8, new_cost_per_unit: 0.5, value_lost: 2.1 });
      expect(changes.stock_batch.changed[0].after).toMatchObject({ id: made.waterBatch, cost_per_unit: 0.5, quantity_left: 7 });
      expect(await booked(app, changes)).toEqual({ STOCK_ADJUSTMENT: ["STOCK_LOSSES 2.1", "STOCK_SHOP -2.1"] });
    },
    refuses: [
      { why: "no batch", body: WRITE_DOWN, status: 400, error: "Choose the Stock Batch to adjust" },
      { why: "a batch whose cost is not known", body: later(() => ({ ...WRITE_DOWN, batchId: made.legacyProductBatch })), params: { productId: PRODUCT.legacy }, status: 400, error: "Set this batch's cost first, then write it down" },
      { why: "missing stock written down", body: later(() => ({ ...WRITE_DOWN, reason: "MISSING", batchId: made.waterBatch })), status: 400, error: "Missing stock is a quantity loss, not a cost write-down" },
      { why: "a date before the batch came in", body: later(() => ({ ...LOSS, quantity: 1, adjustedAt: "2026-11-20", batchId: made.waterBatch })), status: 400, error: "Adjustment date cannot be before the batch came in" },
      { why: "a quantity lost from a batch of another Product", body: later(() => ({ ...LOSS, quantity: 1, batchId: made.lastBatch })), status: 400, error: "Stock Batch not found" },
      { why: "another Company's Product", params: { productId: PRODUCT.foreign }, status: 404, error: "Product not found" },
    ],
  },
  {
    route: "PATCH /pos/products/:productId/batches/:batchId/cost",
    params: madeIds({ productId: PRODUCT.legacy, batchId: "legacyProductBatch" }),
    body: { costPerUnit: 0.1 },
    status: 200,
    money: true,
    audit: [],
    writes: { stock_batch: "~1", stock_batch_draw: "~1", pos_sale_line_item: "~1", journal_entry: "+3 ~1", journal_line: "+8" },
    strangers: { ...foreignSays(400, "Stock Batch not found"), ...COMPANY_WIDE },
    async saved({ changes, app }) {
      expect(changes.stock_batch.changed[0].after).toMatchObject({ id: made.legacyProductBatch, cost_per_unit: 0.1, cost_missing: false, quantity_left: 3 });
      expect(changes.stock_batch_draw.changed[0].after).toMatchObject({ batch_id: made.legacyProductBatch, quantity: 2, cost_per_unit: 0.1, cost_missing: false });
      expect(changes.pos_sale_line_item.changed[0].after).toMatchObject({ sale_id: made.saleSettled, total_cost: 0.2, cost_missing: false });
      // Five at 0.10 opened; the sale of two re-posted at its cost: its old entry reversed, a new one with the cost of sales.
      expect(await booked(app, changes)).toEqual({
        STOCK_OPENING: ["OPENING_BALANCES -0.5", "STOCK_SHOP 0.5"],
        SHOP_SALE: ["COST_OF_SHOP_SALES 0.2", "SHOP_RECEIVABLE 0.5", "SHOP_SALES -0.5", "STOCK_SHOP -0.2"],
        "SHOP_SALE 2": ["SHOP_RECEIVABLE -0.5", "SHOP_SALES 0.5"],
      });
      expect(changes.journal_entry.changed[0].after).toMatchObject({ source_type: "SHOP_SALE", source_id: made.saleSettled });
    },
    refuses: [
      { why: "a negative cost", body: { costPerUnit: -0.1 }, status: 400, error: "Cost per unit cannot be negative" },
      { why: "a batch whose cost is known", params: madeIds({ productId: PRODUCT.water, batchId: "waterBatch" }), status: 400, error: "This Stock Batch's cost is already set" },
      { why: "another Company's batch", params: madeIds({ productId: PRODUCT.foreign, batchId: "foreignProductBatch" }), status: 400, error: "Stock Batch not found" },
    ],
  },
  // ------------------------------------------------------------------ Shop sales
  {
    route: "POST /pos/sales",
    body: NEW_SALE,
    status: 201,
    money: true,
    audit: [],
    writes: { pos_sale: "+1", pos_sale_line_item: "+1", pos_sale_counter: "~1", sale_product: "~1", stock_batch: "~1", stock_batch_draw: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+5" },
    strangers: { ...foreignSays(400, "Invalid tenant"), [OTHER_BUILDING]: [403, "Tenant is not in your assigned buildings"] },
    async saved({ changes, actor, answer, app }) {
      const [sale] = changes.pos_sale.added;
      expect(sale).toMatchObject({ id: answer.body?.data.id, company_id: C, tenant_id: TENANT.h1, unit_id: UNIT.h1, cashier_id: actor!.id, subtotal: 4.5, discount_amount: 0, grand_total: 4.5, amount_paid: 2, amount_owed: 2.5, payment_status: "PARTIAL_PAID", status: "COMPLETED", paid_into_account_id: CASH.bank, payment_method_id: METHOD.cash });
      expect(String(sale.sale_number)).toMatch(/^POS-\d{5}$/);
      expect(changes.pos_sale_line_item.added[0]).toMatchObject({ sale_id: sale.id, product_id: PRODUCT.water, quantity: 3, unit_price: 1.5, line_total: 4.5, total_cost: 2.4, cost_missing: false });
      expect(changes.stock_batch_draw.added[0]).toMatchObject({ batch_id: made.waterBatch, quantity: 3, cost_per_unit: 0.8, source_type: "SHOP_SALE_LINE", source_id: changes.pos_sale_line_item.added[0].id });
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 4 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 2, reference_id: sale.id, id: sale.cash_and_bank_transaction_id });
      expect(changes.journal_entry.added[0]).toMatchObject({ source_type: "SHOP_SALE", source_id: sale.id, total_amount: 6.9 });
      expect(await booked(app, changes)).toEqual({ SHOP_SALE: ["COST_OF_SHOP_SALES 2.4", "Cash & Bank 2", "SHOP_RECEIVABLE 2.5", "SHOP_SALES -4.5", "STOCK_SHOP -2.4"] });
    },
    refuses: [
      { why: "no tenant", body: { ...NEW_SALE, tenantId: undefined }, status: 400, error: "Tenant and unit are required" },
      { why: "a Unit the tenant does not lease", body: { ...NEW_SALE, unitId: UNIT.h2 }, status: 400, error: "Selected unit is not an active lease for this tenant" },
      { why: "another Company's Unit", body: { ...NEW_SALE, unitId: UNIT.foreign }, status: 400, error: "Invalid unit" },
      { why: "nothing in the cart", body: { ...NEW_SALE, lineItems: [] }, status: 400, error: "At least one line item is required" },
      { why: "a quantity below zero", body: { ...NEW_SALE, lineItems: [{ productId: PRODUCT.water, quantity: -3 }] }, status: 400, error: "Each line item must have a valid product and quantity" },
      { why: "more than is in stock", body: { ...NEW_SALE, lineItems: [{ productId: PRODUCT.water, quantity: 8 }] }, status: 400, error: /^Not enough stock of Still water/ },
      { why: "another Company's Product", body: { ...NEW_SALE, lineItems: [{ productId: PRODUCT.foreign, quantity: 1 }] }, status: 400, error: "One or more products are invalid or inactive" },
      { why: "a part paid that is the whole", body: { ...NEW_SALE, amountPaid: 4.5 }, status: 400, error: "Part paid must be more than zero and less than the total" },
      { why: "no account it was paid into", body: { ...NEW_SALE, paidIntoAccountId: undefined }, status: 400, error: 'Choose the Cash & Bank Account it was "Paid into"' },
      { why: "another Company's account", body: { ...NEW_SALE, paidIntoAccountId: CASH.foreign }, status: 400, error: /not found/ },
      { why: "another Company's payment method", body: { ...NEW_SALE, paymentMethodId: METHOD.foreign }, status: 400, error: "Payment method not found or inactive" },
      { why: "a discount more than the subtotal", body: { ...NEW_SALE, discount: 5 }, status: 400, error: "Discount cannot be more than the subtotal", mounts: ["admin"] },
      { why: "a discount by a manager", body: { ...NEW_SALE, discount: 0.5 }, status: 400, error: "You are not allowed to give a discount", mounts: ["manager"] },
      { why: "a sale to come", body: { ...NEW_SALE, soldAt: "2026-12-11T09:00:00.000Z" }, status: 400, error: "Sale date cannot be in the future" },
      { why: "another Company's tenant", body: { ...NEW_SALE, tenantId: TENANT.foreign }, status: 400, error: "Invalid tenant", mounts: ["admin"] },
      { why: "a tenant of another Building", body: { ...NEW_SALE, tenantId: TENANT.b1, unitId: UNIT.b1 }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /pos/sales/:saleId/void",
    mounts: ["admin"],
    params: madeId("saleId", "salePaid"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { pos_sale: "~1", tenant: "~1", sale_product: "~1", stock_batch: "~1", stock_batch_draw: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1 ~1", journal_line: "+4" },
    strangers: foreignSays(404, "Sale not found"),
    async saved({ changes, app }) {
      expect(changes.pos_sale.changed[0].after).toMatchObject({ id: made.salePaid, status: "VOIDED", void_reason: REASON.reason, voided_by_id: ADMIN.id, grand_total: 3, amount_paid: 3 });
      expect(changes.stock_batch_draw.added[0]).toMatchObject({ batch_id: made.waterBatch, quantity: -2, source_type: "SHOP_SALE_VOID" });
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 9 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 3, reference_id: made.salePaid });
      expect(await booked(app, changes)).toEqual({ SHOP_SALE: ["COST_OF_SHOP_SALES -1.6", "Cash & Bank -3", "SHOP_SALES 3", "STOCK_SHOP 1.6"] });
    },
    refuses: [
      { why: "no reason", body: { reason: " " }, status: 400, error: "A reason is required to void a sale" },
      { why: "a sale voided already", params: madeId("saleId", "saleVoided"), status: 400, error: "This sale is already voided" },
      { why: "a sale on credit the tenant has paid toward", params: madeId("saleId", "saleSettled"), status: 400, error: /^Cannot void: the Tenant has already paid/ },
      { why: "another Company's sale", params: madeId("saleId", "saleForeign"), status: 404, error: "Sale not found" },
    ],
  },
  {
    route: "DELETE /pos/sales/:saleId",
    mounts: ["admin"],
    params: madeId("saleId", "saleCredit"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { pos_sale: "~1", tenant: "~1", sale_product: "~1", stock_batch: "~1", stock_batch_draw: "+1", journal_entry: "+1 ~1", journal_line: "+4" },
    strangers: foreignSays(404, "Sale not found"),
    async saved({ changes, app }) {
      expect(changes.pos_sale.changed[0].after).toMatchObject({ id: made.saleCredit, status: "VOIDED", is_deleted: true, void_reason: REASON.reason, amount_owed: 1.5 });
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 8 });
      expect(await booked(app, changes)).toEqual({ SHOP_SALE: ["COST_OF_SHOP_SALES -0.8", "SHOP_RECEIVABLE -1.5", "SHOP_SALES 1.5", "STOCK_SHOP 0.8"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: "A reason is required to void a sale" },
      { why: "a sale on credit the tenant has paid toward", params: madeId("saleId", "saleSettled"), status: 400, error: /^Cannot void: the Tenant has already paid/ },
      { why: "another Company's sale", params: madeId("saleId", "saleForeign"), status: 404, error: "Sale not found" },
    ],
  },
  // ------------------------------------------------------------------ Supplier Bills and payouts
  {
    route: "POST /supplier-accounts/:supplierId/bills",
    mounts: ["admin"],
    params: { supplierId: SUPPLIER.own },
    body: NEW_BILL,
    status: 201,
    money: true,
    audit: [],
    writes: { supplier_bill: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays(404, "Supplier not found"),
    async saved({ changes, app, answer }) {
      expect(changes.supplier_bill.added[0]).toMatchObject({ id: answer.body?.data.id, company_id: C, supplier_id: SUPPLIER.own, description: "Shelving for the shop", total_amount: 240.5, paid_amount: 0, balance: 240.5, status: "UNPAID", category_id: EXPENSE_CATEGORY.own, building_id: HODAN, reference: "SH-7", created_by_id: ADMIN.id });
      expect(changes.journal_entry.added[0]).toMatchObject({ source_type: "SUPPLIER_BILL", total_amount: 240.5 });
      expect(await booked(app, changes)).toEqual({ SUPPLIER_BILL: ["5910 240.5", "OWED_TO_UTILITY_PROVIDERS -240.5"] });
    },
    refuses: [
      { why: "nothing said of what it is for", body: { ...NEW_BILL, description: "" }, status: 400, error: "Say what the bill is for" },
      { why: "an amount of nothing", body: { ...NEW_BILL, amount: 0 }, status: 400, error: "Enter the bill amount (more than zero)" },
      { why: "no category", body: { ...NEW_BILL, categoryId: undefined }, status: 400, error: "Choose the Expense Category the bill is for" },
      { why: "a bill date to come", body: { ...NEW_BILL, billDate: "2026-12-20", dueDate: undefined }, status: 400, error: "The bill date cannot be in the future" },
      { why: "due before it is billed", body: { ...NEW_BILL, dueDate: "2026-12-01" }, status: 400, error: "The due date cannot be before the bill date" },
      { why: "a Unit of another Building", body: { ...NEW_BILL, unitId: UNIT.b1 }, status: 400, error: "The Unit is not in the chosen Building" },
      { why: "another Company's category", body: { ...NEW_BILL, categoryId: EXPENSE_CATEGORY.foreign }, status: 404, error: "Expense Category not found" },
      { why: "another Company's Building", body: { ...NEW_BILL, buildingId: D_BUILDING }, status: 404, error: "Building not found" },
      { why: "another Company's Supplier", params: { supplierId: SUPPLIER.foreign }, status: 404, error: "Supplier not found" },
    ],
  },
  {
    route: "POST /supplier-accounts/:supplierId/payouts",
    mounts: ["admin"],
    params: { supplierId: SUPPLIER.own },
    body: PAYOUT,
    status: 201,
    money: true,
    audit: [],
    writes: { supplier: "~1", supplier_payment: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays(404, "Supplier not found"),
    async saved({ changes, app }) {
      const [payment] = changes.supplier_payment.added;
      expect(payment).toMatchObject({ company_id: C, supplier_id: SUPPLIER.own, supplier_bill_id: null, account_id: CASH.bank, payment_method_id: METHOD.cash, amount: 50.6, reference: "TRF-1", is_cancelled: false });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 50.6, reference_id: payment.id, id: payment.cash_and_bank_transaction_id });
      expect(await booked(app, changes)).toEqual({ SUPPLIER_PAYMENT: ["Cash & Bank -50.6", "OWED_TO_UTILITY_PROVIDERS 50.6"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...PAYOUT, amount: 0 }, status: 400, error: "Enter an amount more than zero" },
      { why: "more than the Supplier is owed", body: { ...PAYOUT, amount: 210.61 }, status: 400, error: /^The amount is more than the balance of/ },
      { why: "no account to pay from", body: { ...PAYOUT, accountId: undefined }, status: 400, error: "Choose the Cash & Bank Account it is paid from" },
      { why: "an account that cannot pay it", body: { ...PAYOUT, accountId: CASH.empty }, status: 400, error: /Petty cash/ },
      { why: "another Company's account", body: { ...PAYOUT, accountId: CASH.foreign }, status: 404, error: "Cash & Bank Account not found or inactive" },
      { why: "another Company's payment method", body: { ...PAYOUT, paymentMethodId: METHOD.foreign }, status: 404, error: "Payment method not found" },
      { why: "another Company's Supplier", params: { supplierId: SUPPLIER.foreign }, status: 404, error: "Supplier not found" },
      { why: "a Supplier nothing is payable to", params: { supplierId: SUPPLIER.idle }, status: 400, error: "Nothing is payable to this Supplier" },
    ],
  },
  {
    route: "POST /supplier-accounts/bills/:billId/cancel",
    mounts: ["admin"],
    params: madeId("billId", "bill"),
    body: { reason: "Billed to the wrong Supplier" },
    status: 200,
    money: true,
    audit: [],
    writes: { supplier_bill: "~1", journal_entry: "+1 ~1", journal_line: "+2" },
    strangers: foreignSays(404, "Supplier Bill not found"),
    async saved({ changes, app }) {
      expect(changes.supplier_bill.changed[0].after).toMatchObject({ id: made.bill, status: "CANCELLED", balance: 0, paid_amount: 0, cancel_reason: "Billed to the wrong Supplier", cancelled_by_id: ADMIN.id });
      expect(await booked(app, changes)).toEqual({ SUPPLIER_BILL: ["5910 -120.4", "OWED_TO_UTILITY_PROVIDERS 120.4"] });
    },
    refuses: [
      { why: "no reason", body: { reason: "" }, status: 400, error: "A reason is required to cancel" },
      { why: "a bill with a payment", params: madeId("billId", "billPaid"), status: 400, error: "This bill has payments. Cancel its payments first." },
      { why: "a bill cancelled already", params: madeId("billId", "billCancelled"), status: 400, error: "This bill is already cancelled" },
      { why: "another Company's bill", params: madeId("billId", "billForeign"), status: 404, error: "Supplier Bill not found" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  return a;
};
const changesOfRun = async (app: SaveRouteApp, work: () => Promise<unknown>): Promise<Changes> => {
  const before = await app.rows();
  await work();
  return changesOf(before, await app.rows());
};
/** Two requests at once: `table` is locked until both wait to write it. The answers' statuses, in order. */
const race = async (app: SaveRouteApp, table: string, requests: Array<() => Promise<Answer>>) => {
  const run = await app.atOnce(table, requests);
  expect(run.waited, "both requests wait to write").toBe(requests.length);
  return run.answers;
};
const statuses = (answers: Answer[]) => answers.map((a) => a.status).sort();
const refusal = (answers: Answer[]) => said(answers.find((a) => a.status >= 400)!);
/**
 * The Reversals the run added, and every way one is not the exact opposite of the entry it reverses: line by line, the
 * same Ledger Account and the opposite amount. (Every entry balances, so a sum of its lines would prove nothing.)
 */
async function reversals(app: SaveRouteApp, changes: Changes) {
  const added = (changes.journal_entry?.added ?? []).filter((e) => e.reversal_of_id);
  const faults: string[] = [];
  for (const e of added) {
    const of = await app.raw.$queryRawUnsafe<Row[]>(`SELECT ledger_account_id, debit, credit FROM journal_line WHERE journal_entry_id = $1`, e.reversal_of_id);
    const lines = (rows: Row[], sign: number) => rows.map((l) => `${l.ledger_account_id} ${sign * (cents(l.debit) - cents(l.credit))}`).sort();
    const mine = lines(changes.journal_line.added.filter((l) => l.journal_entry_id === e.id), 1);
    if (!of.length || JSON.stringify(mine) !== JSON.stringify(lines(of, -1))) faults.push(`${e.id} does not reverse ${e.reversal_of_id}: ${mine.join(", ")}`);
  }
  return { reversals: added.length, faults };
}
const TIN = { tenantId: TENANT.h1, unitId: UNIT.h1, paymentStatus: "PAID", ...PAID_INTO, lineItems: [{ productId: PRODUCT.last, quantity: 1 }] };

const AT_B1 = { ...NEW_SALE, unitId: UNIT.b1 };
const ACCOUNT = `/pos/ledger/${TENANT.h1}`;
const payFor = (unitId: string | undefined, amount: number) => ({ amount, ...PAID_INTO, unitId, paidAt: "2026-12-09" });
/**
 * h1's tenant also leases b1, in BAKARA, which MANAGER (of HODAN) does not manage. Bought at b1: 4.50, 2.50 of it on the Shop
 * Account. Paid since: 1 for b1, 0.50 for h1, and 0.25 that names no Unit. The id of the sale at b1.
 */
async function buysInBothBuildings(app: SaveRouteApp): Promise<string> {
  await app.insert("lease_tenant", { id: hexId(0x4699), company_id: C, lease_id: LEASE.b1, tenant_id: TENANT.h1, role: "CO_TENANT", updated_at: day("2026-11-20") });
  const sale = await ok(app.request(ADMIN, "POST", "/admin/pos/sales", AT_B1), 201);
  for (const [unit, amount] of [[UNIT.b1, 1], [UNIT.h1, 0.5], [undefined, 0.25]] as const) {
    await ok(app.request(ADMIN, "POST", `/admin${ACCOUNT}/payments`, payFor(unit, amount)), 201);
  }
  return (sale.body!.data as { id: string }).id;
}

const also = [
  {
    title: "a Product category of a name another Company has: made for the sender's own Company, on both mounts",
    async run(app: SaveRouteApp) {
      for (const [who, mount, name] of [[D_ADMIN, "admin", "Stationery"], [D_MANAGER, "manager", "Phone cards"]] as const) {
        const before = await app.rows();
        await ok(app.request(who, "POST", `/${mount}/pos/products/categories`, { name, companyId: C }), 201);
        const changes = changesOf(before, await app.rows());
        expect(Object.keys(changes)).toEqual(["sale_product_category"]);
        expect(changes.sale_product_category.changed).toEqual([]);
        expect(changes.sale_product_category.added).toEqual([expect.objectContaining({ company_id: D, name, description: null })]);
      }
    },
  },
  {
    title: "a Product category of the name of one that was removed: a new row, and the removed one stays as it was",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const { body } = await ok(app.request(ADMIN, "POST", "/admin/pos/products/categories", { name: "Phone cards" }), 201);
      const { sale_product_category, ...others } = changesOf(before, await app.rows());
      expect([others, sale_product_category.changed, sale_product_category.removed]).toEqual([{}, [], []]);
      expect(sale_product_category.added).toEqual([expect.objectContaining({ id: (body!.data as { id: string }).id, company_id: C, name: "Phone cards", is_active: true, is_deleted: false })]);
    },
  },
  {
    title: "a Product category whose name or description is not text: 500, and nothing changes",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const failed = "Failed to create product category";
      expect((await ok(app.request(ADMIN, "POST", "/admin/pos/products/categories", { name: 5 }), 500)).body).toEqual({ success: false, error: failed });
      expect((await ok(app.request(ADMIN, "POST", "/admin/pos/products/categories", { name: "Snacks", description: 5 }), 500)).body).toEqual({ success: false, error: failed });
      expect((await ok(app.request(ADMIN, "PUT", `/admin/pos/products/categories/${SHOP_CATEGORY.own}`, { description: 5 }), 500)).body).toEqual({ success: false, error: "Failed to update product category" });
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the sales of one day: from midnight UTC to the last moment of that date by the server's own clock",
    async run(app: SaveRouteApp) {
      const start = day("2026-12-05").getTime();
      const end = new Date(start).setHours(23, 59, 59, 999);
      const listed: boolean[] = [];
      for (const at of [start - 1, start, end, end + 1]) {
        await app.raw.$executeRawUnsafe(`UPDATE pos_sale SET sold_at = '${new Date(at).toISOString().slice(0, -1)}' WHERE id = '${made.saleCredit}'`);
        const { sales } = (await ok(app.request(ADMIN, "GET", "/admin/pos/sales?dateFrom=2026-12-05&dateTo=2026-12-05"))).body!.data as { sales: { id: string }[] };
        listed.push(sales.some((s) => s.id === made.saleCredit));
      }
      expect(listed).toEqual([false, true, true, false]);
    },
  },
  {
    title: "a tenant who buys in two Buildings, read: a manager is given his own Buildings' Units and sales, and the tenant's whole Shop Account",
    async run(app: SaveRouteApp) {
      const sale = await buysInBothBuildings(app);
      const [units, sales, byId, accounts, listed]: [Record<string, string[]>, Record<string, string[]>, Record<string, unknown>, unknown[], unknown[]] = [{}, {}, {}, [], []];
      for (const [who, mount, whose] of [[MANAGER, "manager", "HODAN"], [OTHER_MANAGER, "manager", "BAKARA"], [ADMIN, "admin", "all"]] as const) {
        const get = async (of: string) => (await ok(app.request(who, "GET", `/${mount}${of}`))).body!.data;
        units[whose] = ((await get(`/pos/tenant-units/${TENANT.h1}`)) as { unit: { id: string } }[]).map((u) => u.unit.id).sort();
        sales[whose] = ((await get(`/pos/sales?tenantId=${TENANT.h1}`)) as { sales: { unit: { id: string } }[] }).sales.map((s) => s.unit.id).sort();
        const one = await app.request(who, "GET", `/${mount}/pos/sales/${sale}`);
        byId[whose] = one.status === 200 ? 200 : [one.status, said(one)];
        accounts.push(await get(ACCOUNT));
        listed.push(((await get("/pos/ledger")) as { tenant: { id: string } }[]).filter((row) => row.tenant.id === TENANT.h1));
      }
      expect(units).toEqual({ HODAN: [UNIT.h1], BAKARA: [UNIT.b1], all: [UNIT.h1, UNIT.b1].sort() });
      expect(sales).toEqual({ HODAN: [UNIT.h1, UNIT.h1], BAKARA: [UNIT.b1], all: [UNIT.h1, UNIT.h1, UNIT.b1].sort() });
      // The sale at b1 is on the Shop Account HODAN's manager is given, and is refused to him by its id.
      expect(byId).toEqual({ HODAN: [403, "Building not in your assignments"], BAKARA: 200, all: 200 });
      // The Shop Account is one: the same for both managers and the admin.
      const whole = accounts[2] as { outstandingBalance: number; summary: object; sales: { id: string }[]; payments: { amount: number; balanceAfter: number }[] };
      expect([whole.sales.length, whole.summary, whole.outstandingBalance]).toEqual([3, { totalSales: 3, totalOwedOnSales: 4, totalPayments: 1.75 }, 2.25]);
      expect(whole.sales.map((s) => s.id)).toContain(sale);
      expect(whole.payments.map((p) => [p.amount, p.balanceAfter]).sort()).toEqual([[0.25, 2.25], [0.5, 2.5], [1, 3]]);
      expect([accounts[0], accounts[1]]).toEqual([whole, whole]);
      expect(listed[2]).toHaveLength(1);
      expect([listed[0], listed[1]]).toEqual([listed[2], listed[2]]);
    },
  },
  {
    title: "a tenant who leases in two Buildings: a manager's sale at a Unit of the other Building is refused, and nothing changes",
    async run(app: SaveRouteApp) {
      await buysInBothBuildings(app);
      const changes = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(MANAGER, "POST", "/manager/pos/sales", AT_B1), 403))).toBe("Building not in your assignments");
      });
      expect(changes).toEqual({});
      await ok(app.request(OTHER_MANAGER, "POST", "/manager/pos/sales", AT_B1), 201);
    },
  },
  {
    title: "a tenant who leases in two Buildings: a manager's payment that names a Unit of the other Building is refused, and nothing changes",
    async run(app: SaveRouteApp) {
      await buysInBothBuildings(app);
      const changes = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(MANAGER, "POST", `/manager${ACCOUNT}/payments`, payFor(UNIT.b1, 0.1)), 403))).toBe("Building not in your assignments");
      });
      expect(changes).toEqual({});
    },
  },
  {
    title: "a Shop Account payment that names another Company's Unit is refused on both mounts, and nothing changes",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        for (const [who, mount] of [[MANAGER, "manager"], [ADMIN, "admin"]] as const) {
          expect(said(await ok(app.request(who, "POST", `/${mount}${ACCOUNT}/payments`, payFor(UNIT.foreign, 0.1)), 400))).toBe("Invalid unit");
        }
      });
      expect(changes).toEqual({});
    },
  },
  {
    title: "a tenant who buys in two Buildings: a manager takes a payment for his own Building's Unit or for none named, up to what the whole Shop Account owes",
    async run(app: SaveRouteApp) {
      await buysInBothBuildings(app);
      const pay = (unitId: string | undefined, amount: number, status: number) => ok(app.request(MANAGER, "POST", `/manager${ACCOUNT}/payments`, payFor(unitId, amount)), status);
      await pay(UNIT.h1, 0.1, 201);
      await pay(undefined, 0.1, 201);
      await pay(undefined, 2.06, 400);
      await pay(undefined, 2.05, 201);
    },
  },
  {
    title: "the last tin sold twice at once: one sale, none left, and the second is refused",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "pos_sale_counter", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/pos/sales", TIN)));
        expect(statuses(answers)).toEqual([201, 400]);
        expect(refusal(answers)).toMatch(/^Not enough stock of Tomato paste/);
      });
      expect(changes.pos_sale.added).toHaveLength(1);
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.last]: 0 });
      expect(changes.account_transaction.added.map((t) => [t.account_id, t.type, t.amount])).toEqual([[CASH.bank, "CREDIT", 2.75]]);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "the same sale twice at once: two sales, each with its own number, and the stock of both drawn",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "pos_sale_counter", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/pos/sales", NEW_SALE)));
        expect(statuses(answers)).toEqual([201, 201]);
      });
      expect(new Set(changes.pos_sale.added.map((s) => s.sale_number)).size).toBe(2);
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 1 });
      expect(changes.account_transaction.added.reduce((n, t) => n + cents(t.amount), 0)).toBe(400);
      expect(changes.journal_entry.added).toHaveLength(2);
    },
  },
  {
    title: "a sale voided twice at once: voided once, its money taken out once, its entry reversed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "tenant", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/pos/sales/${made.salePaid}/void`, REASON)));
        expect(statuses(answers)).toEqual([200, 400]);
        expect(refusal(answers)).toBe("This sale is already voided");
      });
      expect(changes.account_transaction.added.map((t) => [t.account_id, t.type, t.amount])).toEqual([[CASH.bank, "DEBIT", 3]]);
      expect(changes.stock_batch_draw.added.map((d) => d.quantity)).toEqual([-2]);
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 9 });
      expect(changes.journal_entry.added).toHaveLength(1);
      expect(await reversals(app, changes)).toEqual({ reversals: 1, faults: [] });
    },
  },
  {
    title: "a sale removed twice at once: its stock put back once, its entry reversed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "tenant", [0, 1].map(() => () => app.request(ADMIN, "DELETE", `/admin/pos/sales/${made.saleCredit}`, REASON)));
        expect(statuses(answers)).toEqual([200, 400]);
        expect(refusal(answers)).toBe("Sale not found");
      });
      expect(changes.pos_sale.changed.map((c) => [c.after.id, c.after.status, c.after.is_deleted])).toEqual([[made.saleCredit, "VOIDED", true]]);
      expect(changes.stock_batch_draw.added.map((d) => d.quantity)).toEqual([-1]);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "a sale voided, then removed: its stock and money are put back once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        await ok(app.request(ADMIN, "POST", `/admin/pos/sales/${made.salePaid}/void`, REASON));
        await ok(app.request(ADMIN, "DELETE", `/admin/pos/sales/${made.salePaid}`, REASON));
      });
      expect(changes.pos_sale.changed[0].after).toMatchObject({ id: made.salePaid, status: "VOIDED", is_deleted: true });
      expect(changes.account_transaction.added).toHaveLength(1);
      expect(changes.stock_batch_draw.added).toHaveLength(1);
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 9 });
      expect(changes.journal_entry.added).toHaveLength(1);
      expect(await reversals(app, changes)).toEqual({ reversals: 1, faults: [] });
    },
  },
  {
    title: "a manager is refused a void and a removal, and nothing changes",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(MANAGER, "POST", `/manager/pos/sales/${made.salePaid}/void`, REASON), 403))).toBe("Only an admin can void a sale");
        expect(said(await ok(app.request(MANAGER, "DELETE", `/manager/pos/sales/${made.salePaid}`, REASON), 403))).toBe("Only an admin can remove a sale");
      });
      expect(changes).toEqual({});
    },
  },
  {
    title: "the shop's saves, asked by a tenant and with nobody signed in: each is refused, and nothing changes",
    async run(app: SaveRouteApp) {
      const saves = [
        ["POST", "/pos/sales", NEW_SALE],
        ["POST", `/pos/sales/${made.salePaid}/void`, REASON],
        ["DELETE", `/pos/sales/${made.salePaid}`, REASON],
        ["POST", `/pos/ledger/${TENANT.h1}/payments`, { amount: 0.5, ...PAID_INTO, paidAt: "2026-12-09" }],
      ] as const;
      const changes = await changesOfRun(app, async () => {
        for (const mount of ["admin", "manager"]) {
          for (const [method, to, body] of saves) {
            expect(said(await ok(app.request(TENANT_USER, method, `/${mount}${to}`, body), 403))).toBe("Access denied. Insufficient permissions.");
            expect(said(await ok(app.request(null, method, `/${mount}${to}`, body), 401))).toBe("Access denied. No token provided.");
          }
        }
      });
      expect(changes).toEqual({});
    },
  },
  {
    title: "two Stock Ins at once that the till can pay for only one of: one is paid, and the second is refused",
    async run(app: SaveRouteApp) {
      const body = { ...WATER_IN, costPerUnit: 1.25, cashAndBankAccountId: CASH.till };
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "account", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/pos/products/${PRODUCT.water}/stock-in`, body)));
        expect(statuses(answers)).toEqual([201, 400]);
        expect(refusal(answers)).toMatch(/Shop till/);
      });
      expect(changes.stock_batch.added).toHaveLength(1);
      expect(changes.account.changed.map((c) => [c.after.id, c.after.balance])).toEqual([[CASH.till, 20]]);
      expect(onHand(changes, "sale_product")).toEqual({ [PRODUCT.water]: 31 });
    },
  },
  {
    title: "the last of the bleach used twice at once: used once, and the second is refused",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "stock_batch", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/inventory/items/${SUPPLY.bleach}/usages`, { quantityUsed: 2 })));
        expect(statuses(answers)).toEqual([201, 400]);
        expect(refusal(answers)).toMatch(/^Not enough stock/);
      });
      expect(changes.inventory_usage.added).toHaveLength(1);
      expect(onHand(changes, "inventory_item")).toEqual({ [SUPPLY.bleach]: 0 });
    },
  },
  {
    title: "the last of a batch lost twice at once: lost once, and the second is refused",
    async run(app: SaveRouteApp) {
      const body = { ...LOSS, quantity: 2, batchId: made.bleachBatch };
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "stock_batch", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/inventory/items/${SUPPLY.bleach}/adjustments`, body)));
        expect(statuses(answers)).toEqual([201, 400]);
      });
      expect(changes.stock_adjustment.added).toHaveLength(1);
      expect(onHand(changes, "inventory_item")).toEqual({ [SUPPLY.bleach]: 0 });
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "a batch's cost set twice at once: set once, its books posted once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "stock_batch", [1.75, 2].map((costPerUnit) => () => app.request(ADMIN, "PATCH", `/admin/inventory/items/${SUPPLY.legacy}/batches/${made.legacySupplyBatch}/cost`, { costPerUnit })));
        expect(statuses(answers)).toEqual([200, 400]);
        expect(refusal(answers)).toBe("This Stock Batch's cost is already set");
      });
      expect(changes.stock_batch.changed).toHaveLength(1);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "a Supplier Bill cancelled twice at once: cancelled once, its entry reversed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "supplier_bill", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/supplier-accounts/bills/${made.bill}/cancel`, REASON)));
        expect(statuses(answers)).toEqual([200, 400]);
        expect(refusal(answers)).toBe("This bill is already cancelled");
      });
      expect(changes.journal_entry.added).toHaveLength(1);
      expect(await reversals(app, changes)).toEqual({ reversals: 1, faults: [] });
    },
  },
  {
    title: "two payouts at once that together pay the Supplier more than it is owed: one is paid, and the second is refused",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answers = await race(app, "supplier_payment", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/supplier-accounts/${SUPPLIER.own}/payouts`, { ...PAYOUT, amount: 150 })));
        expect(statuses(answers)).toEqual([201, 400]);
        expect(refusal(answers)).toMatch(/^The amount is more than the balance of/);
      });
      expect(changes.supplier_payment.added.map((p) => p.amount)).toEqual([150]);
      expect(changes.account_transaction.added).toHaveLength(1);
    },
  },
  {
    title: "two payouts at once from two Cash & Bank Accounts that together pay the Supplier more than it is owed: one is paid, and the second is refused",
    async run(app: SaveRouteApp) {
      const pay = (accountId: string) => () => app.request(ADMIN, "POST", `/admin/supplier-accounts/${SUPPLIER.own}/payouts`, { ...PAYOUT, amount: 150, accountId });
      let answers: Answer[] = [];
      const changes = await changesOfRun(app, async () => {
        answers = await race(app, "supplier_payment", [pay(CASH.bank), pay(CASH.safe)]);
      });
      // Soft, so that a second payout shows below as the rows it wrote.
      expect.soft(statuses(answers)).toEqual([201, 400]);
      const [paid] = changes.supplier_payment.added;
      expect(changes.supplier_payment.added.map((p) => [p.supplier_id, p.amount, p.is_cancelled])).toEqual([[SUPPLIER.own, 150, false]]);
      expect(refusal(answers)).toBe("The amount is more than the balance of $60.60");
      expect(changes.account_transaction.added.map((t) => [t.account_id, t.type, t.amount, t.reference_id])).toEqual([[paid.account_id, "DEBIT", 150, paid.id]]);
      expect(changes.account.changed.map((c) => [c.after.id, cents(c.before.balance) - cents(c.after.balance)])).toEqual([[paid.account_id, 15000]]);
      expect(await booked(app, changes)).toEqual({ SUPPLIER_PAYMENT: ["Cash & Bank -150", "OWED_TO_UTILITY_PROVIDERS 150"] });
      // What is left to pay out is 60.60, to the cent.
      const left = await app.rows();
      expect(said(await ok(pay(CASH.safe)(), 400))).toBe("The amount is more than the balance of $60.60");
      expect(changesOf(left, await app.rows())).toEqual({});
    },
  },
].map(({ title, run }) => ({
  title,
  async run(app: SaveRouteApp) {
    await run(app);
    await stockHolds(app);
  },
}));

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "(admin|manager)/(inventory/items|pos/products|pos/sales)(/|$)",
  "(admin|manager)/pos/(catalog|tenant-units/:tenantId|ledger|ledger/:tenantId)$",
  "admin/supplier-accounts(/:supplierId)?$",
  "admin/supplier-accounts/(:supplierId/(bills|payouts)|bills/:billId/cancel)$",
].join("|")})`);
// ------------------------------------------------------------------ the reads of Supplies, Shop Products and Supplier accounts (ADR-060)

const WRONG_ROLE = { why: "a tenant is refused", actor: TENANT_USER };
const NOBODY = { why: "nobody signed in", actor: null };
const FOREIGN_ITEM = { why: "another Company's item is not found", params: { itemId: SUPPLY.foreign } };
const UNDECODABLE = "%E0%A4%A";
/** The asks every read of one Shop Product shares. */
const oneProduct = (): ReadAsk[] => [
  { why: "a product in stock, some of it sold", params: { productId: PRODUCT.water } },
  { why: "a product from before batches, its cost not known", params: { productId: PRODUCT.legacy } },
  { why: "a product with no stock", params: { productId: PRODUCT.spare } },
  { why: "another Company's product is not found", params: { productId: PRODUCT.foreign } },
  { why: "an id nobody has", params: { productId: hexId(0x56ff) } },
  { why: "bad input: an id that is not an id", params: { productId: "not-an-id" } },
  { why: "bad input: an id that cannot be decoded", params: { productId: UNDECODABLE } },
  { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { productId: UNDECODABLE } },
  { why: "another Company's admin", actor: D_ADMIN, params: { productId: PRODUCT.water }, mounts: ["admin"] },
  { why: "another Company's manager", actor: D_MANAGER, params: { productId: PRODUCT.water }, mounts: ["manager"] },
  { ...WRONG_ROLE, params: { productId: PRODUCT.water } },
  { ...NOBODY, params: { productId: PRODUCT.water } },
];
/** The asks every shop read of one Tenant shares: h1 and h2 are of HODAN, b1 of BAKARA. */
const oneTenant = (): ReadAsk[] => [
  { why: "a tenant who buys", params: { tenantId: TENANT.h1 } },
  { why: "a tenant who paid off his account, one of his sales voided", params: { tenantId: TENANT.h2 } },
  { why: "a tenant of the other Building, who has bought nothing", params: { tenantId: TENANT.b1 } },
  { why: "the manager of the other Building", actor: OTHER_MANAGER, params: { tenantId: TENANT.h1 }, mounts: ["manager"] },
  { why: "the manager of the other Building, his own tenant", actor: OTHER_MANAGER, params: { tenantId: TENANT.b1 }, mounts: ["manager"] },
  { why: "another Company's tenant is not found", params: { tenantId: TENANT.foreign } },
  { why: "an id nobody has", params: { tenantId: hexId(0x26ff) } },
  { why: "bad input: an id that is not an id", params: { tenantId: "not-an-id" } },
  { why: "bad input: an id that cannot be decoded", params: { tenantId: UNDECODABLE } },
  { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { tenantId: UNDECODABLE } },
  { why: "another Company's admin", actor: D_ADMIN, params: { tenantId: TENANT.h1 }, mounts: ["admin"] },
  { why: "another Company's manager", actor: D_MANAGER, params: { tenantId: TENANT.h1 }, mounts: ["manager"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, params: { tenantId: TENANT.h1 }, mounts: ["admin"] },
  { ...WRONG_ROLE, params: { tenantId: TENANT.h1 } },
  { ...NOBODY, params: { tenantId: TENANT.h1 } },
];
/** Who else asks a list of the shop. */
const listAskers = (what: string): ReadAsk[] => [
  { why: `the manager of the other Building: ${what}`, actor: OTHER_MANAGER, mounts: ["manager"] },
  { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin"] },
  { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
  WRONG_ROLE,
  NOBODY,
];
const reads: ReadRouteCase[] = [
  { route: "GET /inventory/items/low-stock", asks: [{ why: "the items at or under their minimum" }, WRONG_ROLE, NOBODY] },
  {
    route: "GET /inventory/items/export",
    asks: [{ why: "every item, as CSV" }, { why: "searched by name", query: "search=glove" }, { why: "low stock only", query: "lowStock=true" }, WRONG_ROLE],
  },
  {
    route: "GET /inventory/items",
    asks: [
      { why: "the first page" },
      { why: "searched by name", query: "search=glove" },
      { why: "of one category", query: `categoryId=${SUPPLY_CATEGORY.own}` },
      { why: "low stock only", query: "lowStock=true" },
      { why: "sorted by what is on hand, most first", query: "sortBy=quantityOnHand&sortOrder=desc" },
      { why: "one a page, the second page", query: "skip=1&take=1" },
      { why: "bad input: a status that is none", query: "status=nonsense" },
      { why: "bad input: a page size that is not a number", query: "take=abc" },
      { why: "another Company's admin sees its own items only", actor: D_ADMIN, mounts: ["admin"] },
      { why: "another Company's manager sees its own items only", actor: D_MANAGER, mounts: ["manager"] },
      { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
      WRONG_ROLE,
      NOBODY,
    ],
  },
  {
    route: "GET /inventory/items/:itemId/usages",
    asks: [{ why: "the item's usages", params: { itemId: SUPPLY.gloves } }, { why: "bad input: a page size that is not a number", params: { itemId: SUPPLY.gloves }, query: "take=abc" }, FOREIGN_ITEM, { ...WRONG_ROLE, params: { itemId: SUPPLY.gloves } }],
  },
  {
    route: "GET /inventory/items/:itemId/history",
    asks: [{ why: "the item's stock history", params: { itemId: SUPPLY.gloves } }, { why: "an item from before batches", params: { itemId: SUPPLY.legacy } }, FOREIGN_ITEM, { ...WRONG_ROLE, params: { itemId: SUPPLY.gloves } }],
  },
  {
    route: "GET /inventory/items/:itemId/batches",
    asks: [{ why: "the item's Stock Batches", params: { itemId: SUPPLY.gloves } }, { why: "a batch whose cost is not known", params: { itemId: SUPPLY.legacy } }, FOREIGN_ITEM, { ...WRONG_ROLE, params: { itemId: SUPPLY.gloves } }],
  },
  {
    route: "GET /inventory/items/:itemId",
    asks: [
      { why: "one item", params: { itemId: SUPPLY.gloves } },
      { why: "an item that was removed", params: { itemId: SUPPLY.spare } },
      { why: "an id nobody has", params: { itemId: hexId(0x57ff) } },
      { why: "bad input: an id that is not an id", params: { itemId: "not-an-id" } },
      FOREIGN_ITEM,
      { ...WRONG_ROLE, params: { itemId: SUPPLY.gloves } },
    ],
  },
  // Shop Products.
  {
    route: "GET /pos/products",
    asks: [
      { why: "the first page" },
      { why: "searched by name", query: "search=WATER" },
      { why: "of one category", query: `categoryId=${SHOP_CATEGORY.own}` },
      { why: "of another Company's category", query: `categoryId=${SHOP_CATEGORY.foreign}` },
      { why: "low stock only", query: "lowStock=true" },
      { why: "out of stock only", query: "status=OUT" },
      { why: "sorted by price, dearest first", query: "sortBy=sellingPrice&sortOrder=desc" },
      { why: "one a page, the second page", query: "skip=1&take=1" },
      { why: "bad input: a status that is none", query: "status=nonsense" },
      { why: "bad input: a page size that is not a number", query: "take=abc" },
      { why: "another Company's admin sees its own products only", actor: D_ADMIN, mounts: ["admin"] },
      { why: "another Company's manager sees its own products only", actor: D_MANAGER, mounts: ["manager"] },
      { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
      WRONG_ROLE,
      NOBODY,
    ],
  },
  { route: "GET /pos/products/:productId/batches", asks: oneProduct() },
  { route: "GET /pos/products/:productId/history", asks: oneProduct() },
  { route: "GET /pos/products/:productId", asks: oneProduct() },
  // The till, its sales and the Shop Accounts.
  {
    route: "GET /pos/catalog",
    asks: [
      { why: "every category with something to sell" },
      { why: "searched by name", query: "search=WATER" },
      { why: "searched by a name nothing has", query: "search=nothing" },
      { why: "of one category", query: `categoryId=${SHOP_CATEGORY.own}` },
      { why: "bad input: another Company's category", query: `categoryId=${SHOP_CATEGORY.foreign}` },
      ...listAskers("the Company's stock is the same"),
    ],
  },
  { route: "GET /pos/tenant-units/:tenantId", asks: oneTenant() },
  {
    route: "GET /pos/sales",
    asks: [
      { why: "the first page" },
      { why: "searched by an item's name", query: "search=WATER" },
      { why: "searched by a tenant's name", query: "search=tenant%20of%20h2" },
      { why: "of one tenant", query: `tenantId=${TENANT.h1}` },
      { why: "of one Unit", query: `unitId=${UNIT.h2}` },
      { why: "of a Unit of the other Building, where nothing was sold", query: `unitId=${UNIT.b1}` },
      { why: "the voided ones", query: "status=VOIDED" },
      { why: "the ones not voided", query: "status=COMPLETED" },
      { why: "on the Shop Account", query: "paymentStatus=CUSTOMER_ACCOUNT" },
      { why: "of one category", query: `categoryId=${SHOP_CATEGORY.own}` },
      { why: "of one day", query: "dateFrom=2026-12-05&dateTo=2026-12-05" },
      { why: "sorted by total, least first", query: "status=COMPLETED&sortBy=grandTotal&sortOrder=asc" },
      { why: "one a page, the second page", query: "skip=1&take=1" },
      { why: "bad input: a status and a payment status that are none", query: "status=nonsense&paymentStatus=nonsense" },
      { why: "bad input: a date that is not a date", query: "dateFrom=nonsense" },
      { why: "bad input: a page size that is not a number", query: "take=abc" },
      ...listAskers("no sale was made there"),
    ],
  },
  {
    route: "GET /pos/sales/:saleId",
    asks: [
      { why: "a sale paid in full", params: madeId("saleId", "salePaid") },
      { why: "a sale on the Shop Account", params: madeId("saleId", "saleCredit") },
      { why: "a voided sale", params: madeId("saleId", "saleVoided") },
      { why: "the manager of the other Building", actor: OTHER_MANAGER, params: madeId("saleId", "salePaid"), mounts: ["manager"] },
      { why: "another Company's sale is not found", params: madeId("saleId", "saleForeign") },
      { why: "an id nobody has", params: { saleId: hexId(0x66ff) } },
      { why: "bad input: an id that is not an id", params: { saleId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { saleId: UNDECODABLE } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { saleId: UNDECODABLE } },
      { why: "another Company's admin", actor: D_ADMIN, params: madeId("saleId", "salePaid"), mounts: ["admin"] },
      { why: "another Company's manager", actor: D_MANAGER, params: madeId("saleId", "salePaid"), mounts: ["manager"] },
      { why: "a manager is refused the admin mount", actor: MANAGER, params: madeId("saleId", "salePaid"), mounts: ["admin"] },
      { ...WRONG_ROLE, params: madeId("saleId", "salePaid") },
      { ...NOBODY, params: madeId("saleId", "salePaid") },
    ],
  },
  {
    route: "GET /pos/ledger",
    asks: [
      { why: "every tenant who has bought" },
      { why: "searched by name", query: "search=OF%20H2" },
      { why: "the ones who owe", query: "hasBalance=true" },
      { why: "bad input: hasBalance that is neither", query: "hasBalance=yes" },
      ...listAskers("none of his tenants has bought"),
    ],
  },
  {
    route: "GET /pos/ledger/:tenantId",
    asks: [
      ...oneTenant(),
      { why: "the manager of the other Building, a trailing slash", actor: OTHER_MANAGER, params: { tenantId: TENANT.h1 }, path: "/pos/ledger/:tenantId/", mounts: ["manager"] },
      { why: "the manager of the other Building, in upper case", actor: OTHER_MANAGER, params: { tenantId: TENANT.h1 }, path: "/POS/LEDGER/:tenantId", mounts: ["manager"] },
    ],
  },
  // Supplier accounts, on the admin mount only.
  {
    route: "GET /supplier-accounts",
    mounts: ["admin"],
    asks: [
      { why: "the active Suppliers and what each is owed" },
      { why: "the inactive ones too", query: "includeInactive=true" },
      { why: "the inactive ones too, asked with 1", query: "includeInactive=1" },
      { why: "bad input: includeInactive that is neither", query: "includeInactive=yes" },
      { why: "another Company's admin sees its own Suppliers only", actor: D_ADMIN },
      { why: "a manager is refused", actor: MANAGER },
      WRONG_ROLE,
      NOBODY,
    ],
  },
  {
    route: "GET /supplier-accounts/:supplierId",
    mounts: ["admin"],
    asks: [
      { why: "a Supplier with bills, payments and a utility share", params: { supplierId: SUPPLIER.own } },
      { why: "a Supplier with nothing", params: { supplierId: SUPPLIER.idle } },
      { why: "an inactive Supplier", params: { supplierId: SUPPLIER.inactive } },
      { why: "another Company's Supplier is not found", params: { supplierId: SUPPLIER.foreign } },
      { why: "another Company's admin", actor: D_ADMIN, params: { supplierId: SUPPLIER.own } },
      { why: "an id nobody has", params: { supplierId: hexId(0x84ff) } },
      { why: "bad input: an id that is not an id", params: { supplierId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { supplierId: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { supplierId: "%E0%A4%A" } },
      { why: "a manager is refused", actor: MANAGER, params: { supplierId: SUPPLIER.own } },
      { ...WRONG_ROLE, params: { supplierId: SUPPLIER.own } },
      { ...NOBODY, params: { supplierId: SUPPLIER.own } },
    ],
  },
];

const NOT_SIGNED_IN = { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." };
proveSaveRoutes({
  name: "shop",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Product not found" }, { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Product not found" }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
  },
  seed,
  cases: cases.map((c) => ({
    ...c,
    async saved(r) {
      await c.saved(r);
      await stockHolds(r.app);
    },
  })),
  also,
  reads: {
    recording: path.join(__dirname, "__recordings__", "shop-reads.json"),
    cases: reads,
    named: {
      "GET /api/v1/admin/pos/products/categories": "A reference list (#189): src/gateway/reference-lists-handover.test.ts compares it.",
      "GET /api/v1/manager/pos/products/categories": "A reference list (#189): src/gateway/reference-lists-handover.test.ts compares it.",
    },
  },
  named: {
    "POST /api/v1/manager/pos/sales/:saleId/void": "Voiding a sale is for an admin; the manager's refusal is proved in `also`.",
    "DELETE /api/v1/manager/pos/sales/:saleId": "Removing a sale is for an admin; the manager's refusal is proved in `also`.",
  },
});
