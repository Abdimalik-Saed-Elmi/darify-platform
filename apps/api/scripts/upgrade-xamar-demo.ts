/**
 * One-off: bring the demo Company "Xamar Homes & Properties" (demo database
 * `skypro`) up to the accounting and stock features, through the app's own
 * services — its existing Tenants, Owners, Invoices and Payments are kept.
 *
 *   phase "start":   moves the Books Start Date to 1 Oct 2026 (only while no
 *                    Journal Entry exists), so the June–September history
 *                    becomes Opening Balances.
 *   (then run: db:migrate:books, db:migrate:stock-batches, db:migrate:shop-stock-batches)
 *   phase "upgrade": suppliers, utility buying rates, stock with Opening
 *                    Stock, posts Invoices dated on/after the start, confirms
 *                    Opening Balances, then October activity (payments,
 *                    expenses, Bulk Utility Bills, stock, Shop sales, an Owner
 *                    Payout, a Transfer) and checks the books balance.
 *   phase "check":   prints the Balance Sheet / Trial Balance / health check only.
 *
 * Refuses unless XAMAR_UPGRADE_CONFIRM=yes, and refuses the production
 * database `skyproperty`. Every phone number it writes is DEMO_SEED_PHONE, or a
 * placeholder when that is not set (src/prisma/demo-seed-guard.ts).
 *
 * Usage (from server/, bash):
 *   DATABASE_URL=... XAMAR_UPGRADE_CONFIRM=yes npx ts-node -r tsconfig-paths/register scripts/upgrade-xamar-demo.ts start
 */
import "dotenv/config";
import { demoPhone } from "@/prisma/demo-seed-guard";

const PHASE = process.argv[2];
const DB_NAME = (process.env.DATABASE_URL ?? "").replace(/^[^/]*\/\/[^/]*\/?/, "").split("?")[0];
const COMPANY_NAME = "Xamar Homes & Properties";
const PHONE = demoPhone();
const START = "2026-10-01";

/** October 2026 day at a Mogadishu morning hour (UTC+3). */
const oct = (day: number, hour = 9) => new Date(Date.UTC(2026, 9, day, hour - 3, 0, 0));
const sep30 = new Date(Date.UTC(2026, 8, 30, 6, 0, 0));
const round2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  if (!["start", "upgrade", "check"].includes(PHASE)) throw new Error("Phase must be start | upgrade | check");
  if (process.env.XAMAR_UPGRADE_CONFIRM !== "yes") throw new Error("Refused: set XAMAR_UPGRADE_CONFIRM=yes");
  if (!DB_NAME || DB_NAME === "skyproperty") throw new Error(`Refused: database "${DB_NAME}" is not a demo database`);
  console.log(`Database: ${DB_NAME} — phase ${PHASE}`);
  console.log(`Phone number: ${PHONE}`);

  const { default: prisma } = await import("@/lib/prisma");
  // As src/index.ts does: the books read stock, shop, hr and utility through their module ports (P2-1).
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { setBooksStartDate } = await import("@/services/books/accounting.service");
  const { getBooksSettings, getBooksStartDate } = await import("@/services/books/books.service");
  const { postTransfer } = await import("@/services/books/event-postings.service");
  const { syncExpenseMoney } = await import("@/services/financial/expense-money.service");
  const { confirmOpeningBalances, getOpeningBalances } = await import("@/services/books/opening-balances.service");
  const { postOwnerInvoiceIssued } = await import("@/services/books/owner-postings.service");
  const { recordOwnerPayout } = await import("@/services/financial/owner-money.service");
  const { recordPaymentInBooks, syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { generateReceiptNumber } = await import("@/services/financial/account-ledger.service");
  const { postCashAndBank, withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const { CASH_AND_BANK_REFERENCE, planPaymentEntries } = await import("@/services/financial/cash-and-bank-rules");
  const { chargesToPaymentFields } = await import("@/services/financial/charges");
  const { afterPaymentCommitted, resolveNewPaymentAllocation } = await import("@/services/financial/payment-allocation.service");
  const { getOwnerBalance } = await import("@/services/owner-ledger.service");
  const { calendarMonthKey } = await import("@/services/report/billing-month-attribution");
  const { getBalanceSheetReport, getBooksHealthCheck, getProfitAndLossReport, getTrialBalanceReport } = await import("@/services/report/accounting-reports.service");
  const { ensureSaleCounter } = await import("@/services/shop/sale-number.service");
  const { recordShopAccountPayment } = await import("@/services/shop/shop-account.service");
  const { recordShopSale } = await import("@/services/shop/shop-sale.service");
  const { planOpeningBatch, planStockIn } = await import("@/services/stock/stock-rules");
  const { openStock, setMissingBatchCost, stockIn, withStockTransaction } = await import("@/services/stock/stock.service");
  const { recordSupplyUsage } = await import("@/services/stock/supply-usage.service");
  const { resolveItemUnits, seedUnitsOfMeasure } = await import("@/services/stock/units-of-measure.service");
  const { createSupplier } = await import("@/services/supplier/supplier.service");
  const { createBulkUtilityBillTx, recordBulkUtilityBillPaymentTx } = await import("@/services/utility/bulk-utility-bill.service");

  const db = prisma;
  const run = <T>(work: (tx: any) => Promise<T>) => withCashAndBankTransaction(work, { client: db as any });
  const runStock = <T>(work: (tx: any) => Promise<T>) => withStockTransaction(work, { client: db as any });

  try {
    const company = await db.company.findFirst({ where: { name: COMPANY_NAME } });
    if (!company) throw new Error(`${COMPANY_NAME} not found`);
    const C = company.id;

    const report = async (label: string) => {
      const asOf = new Date();
      const sheet = await getBalanceSheetReport(db as any, C, asOf);
      const tb = await getTrialBalanceReport(db as any, C, asOf);
      const health = await getBooksHealthCheck(db as any, C, asOf);
      const bad = health.rows.filter((r: any) => !r.ok);
      console.log(`\n[${label}] Balance Sheet balanced=${sheet.balanced} difference=${sheet.difference}`);
      console.log(`[${label}] Trial Balance debit=${tb.totals.debit} credit=${tb.totals.credit}`);
      console.log(`[${label}] Health check: ${health.rows.length - bad.length}/${health.rows.length} ok`);
      for (const r of bad) console.log(`   ✗ ${r.key} ${r.label ?? ""}: books ${r.actual} vs records ${r.expected}`);
      const pnl = await getProfitAndLossReport(db as any, C, { from: oct(1, 3), to: asOf });
      console.log(`[${label}] October P&L net profit: ${pnl.netProfit.amount}`);
      return { ok: sheet.balanced && tb.totals.debit === tb.totals.credit && bad.length === 0 };
    };

    if (PHASE === "check") {
      const { ok } = await report("check");
      process.exitCode = ok ? 0 : 1;
      return;
    }

    // ------------------------------------------------------------ phase start
    if (PHASE === "start") {
      const entries = await db.journalEntry.count({ where: { companyId: C } });
      if (entries > 0) throw new Error(`${entries} Journal Entries exist; the Books Start Date is locked`);
      await setBooksStartDate(C, START);
      console.log(`Books Start Date set to ${START}. Now run the three migrations, then phase "upgrade".`);
      return;
    }

    // ---------------------------------------------------------- phase upgrade
    const settings = await getBooksSettings(db as any, C);
    if (!settings?.booksStartDate) throw new Error("No Books Start Date: run phase start first");
    // Brief 15 A (ledger review F5): the stored date is a label; compare records with the moment the books open.
    const S = (await getBooksStartDate(db as any, C))!;
    const opening = await getOpeningBalances(db as any, C);
    if (opening.status === "CONFIRMED") throw new Error("Opening Balances already confirmed; this phase ran before");

    const admin = await db.user.findFirstOrThrow({ where: { companyId: C, role: "ADMIN" } });
    const A = admin.id;
    const account = async (name: string) => (await db.account.findFirstOrThrow({ where: { companyId: C, name } })).id;
    const acc = { cash: await account("Cash Box"), evc: await account("EVC Plus"), salaam: await account("Salaam Somali Bank") };
    const methodId = async (name: string) => (await db.paymentMethod.findFirstOrThrow({ where: { companyId: C, name } })).id;
    const method = { cash: await methodId("Cash"), evc: await methodId("EVC Plus"), bank: await methodId("Bank transfer") };
    const viaAcc = { cash: acc.cash, evc: acc.evc, salaam: acc.salaam };
    const viaMethod = { cash: method.cash, evc: method.evc, salaam: method.bank };
    const buildings = Object.fromEntries(
      (await db.building.findMany({ where: { companyId: C } })).map((b) => [b.code as string, b]),
    ) as unknown as Record<"HH" | "WR" | "BBC", { id: string; name: string }>;

    // Suppliers
    const supplierId = async (name: string, notes?: string) => {
      const found = await db.supplier.findFirst({ where: { companyId: C, name } });
      return found ? found.id : (await createSupplier(C, { name, phone: PHONE, notes })).id;
    };
    const supplier = {
      beco: await supplierId("BECO", "Electricity supplier"),
      water: await supplierId("Mogadishu Water Agency"),
      waste: await supplierId("Banadir Waste Services"),
      hardware: await supplierId("Bakaara Hardware Store"),
      wholesale: await supplierId("Xamar Wholesale Foods"),
    };
    console.log("Suppliers ready");

    // Utility buying rates (own-company utilities only)
    const providers = await db.utilityCompany.findMany({ where: { parentCompanyId: C, isOwnCompanyUtility: true, isDeleted: false } });
    const buying: Record<string, { rate: number; supplier: string }> = {
      ELECTRICITY: { rate: 0.25, supplier: supplier.beco },
      WATER: { rate: 0.8, supplier: supplier.water },
      WASTE: { rate: 20, supplier: supplier.waste },
    };
    for (const p of providers) {
      const b = buying[p.type];
      if (b) await db.utilityCompany.update({ where: { id: p.id }, data: { buyingRate: b.rate, supplierId: b.supplier } });
    }
    console.log("Utility buying rates set: electricity 0.25 (sells 0.35), water 0.80 (sells 1.20), waste $20 per Building");

    // Stock: units, categories, Supplies and Shop Products with Opening Stock on 30 Sep
    await seedUnitsOfMeasure(db as any, C);
    const uom = async (name: string) => (await db.unitOfMeasure.findFirstOrThrow({ where: { companyId: C, name } })).id;
    const piece = await uom("piece");
    const box = await uom("box");
    const invCategory = async (name: string) =>
      (await db.inventoryCategory.findFirst({ where: { companyId: C, name } }))?.id ??
      (await db.inventoryCategory.create({ data: { companyId: C, name } })).id;

    // The existing "Doors" Supply: give its cost-missing Opening batch a cost.
    const doors = await db.inventoryItem.findFirst({ where: { companyId: C, name: "Doors" } });
    if (doors) {
      const batch = await db.stockBatch.findFirst({ where: { companyId: C, itemId: doors.id, costMissing: true } });
      if (batch) {
        await runStock((tx) => setMissingBatchCost(tx, { companyId: C, kind: "SUPPLY", itemId: doors.id, batchId: batch.id, costPerUnit: 85 }));
        console.log("Doors: cost set to $85 each");
      }
    }

    const supplies = {} as Record<"bulb" | "pipe" | "cleaner", string>;
    for (const s of [
      { key: "bulb", name: "LED bulb 12W", category: "Electrical", buyingUnitId: box, buyingUnitSize: 10, opening: 40, cost: 1.5, min: 10 },
      { key: "pipe", name: "PVC pipe 1/2 inch (3 m)", category: "Plumbing", buyingUnitId: null, buyingUnitSize: null, opening: 20, cost: 3, min: 5 },
      { key: "cleaner", name: "Floor cleaner 5 L", category: "Cleaning", buyingUnitId: null, buyingUnitSize: null, opening: 10, cost: 6, min: 3 },
    ] as const) {
      const existing = await db.inventoryItem.findFirst({ where: { companyId: C, name: s.name } });
      if (existing) { supplies[s.key] = existing.id; continue; }
      const units = await resolveItemUnits(db as any, C, { baseUnitId: piece, buyingUnitId: s.buyingUnitId, buyingUnitSize: s.buyingUnitSize });
      const plan = planOpeningBatch({ openingStock: s.opening, openingCostPerUnit: s.cost, openingDate: sep30.toISOString(), now: new Date() });
      const categoryId = await invCategory(s.category);
      supplies[s.key] = await runStock(async (tx) => {
        const created = await tx.inventoryItem.create({
          data: { companyId: C, name: s.name, categoryId, quantityOnHand: 0, minimumStockLevel: s.min, baseUnitId: units.baseUnitId, buyingUnitId: units.buyingUnitId, buyingUnitSize: units.buyingUnitSize },
        });
        await openStock(tx, { companyId: C, kind: "SUPPLY", itemId: created.id, plan, recordedById: A });
        return created.id;
      });
    }
    const shopCategory = async (name: string) =>
      (await db.saleProductCategory.findFirst({ where: { companyId: C, name } }))?.id ??
      (await db.saleProductCategory.create({ data: { companyId: C, name } })).id;
    const products = {} as Record<"water" | "rice" | "oil" | "sugar", string>;
    for (const p of [
      { key: "water", name: "Drinking water 1.5 L", category: "Drinks", price: 0.75, opening: 120, cost: 0.4, min: 24 },
      { key: "rice", name: "Rice 5 kg", category: "Groceries", price: 9, opening: 20, cost: 6.5, min: 5 },
      { key: "oil", name: "Cooking oil 3 L", category: "Groceries", price: 7.5, opening: 15, cost: 5, min: 4 },
      { key: "sugar", name: "Sugar 2 kg", category: "Groceries", price: 3, opening: 30, cost: 2, min: 6 },
    ] as const) {
      const existing = await db.saleProduct.findFirst({ where: { companyId: C, name: p.name } });
      if (existing) { products[p.key] = existing.id; continue; }
      const units = await resolveItemUnits(db as any, C, { baseUnitId: piece });
      const plan = planOpeningBatch({ openingStock: p.opening, openingCostPerUnit: p.cost, openingDate: sep30.toISOString(), now: new Date() });
      const categoryId = await shopCategory(p.category);
      products[p.key] = await runStock(async (tx) => {
        const created = await tx.saleProduct.create({
          data: { companyId: C, name: p.name, categoryId, quantityOnHand: 0, unitOfMeasure: units.baseUnitName, baseUnitId: units.baseUnitId, buyingUnitId: units.buyingUnitId, buyingUnitSize: units.buyingUnitSize, sellingPrice: p.price, minimumStockLevel: p.min },
        });
        await openStock(tx, { companyId: C, kind: "SHOP_PRODUCT", itemId: created.id, plan, recordedById: A });
        return created.id;
      });
    }
    await ensureSaleCounter(db as any, C);
    console.log("Stock ready: 4 Supplies, 4 Shop Products with Opening Stock on 30 Sep");

    // Invoices dated on/after the start post now (the rest are Opening Balances).
    const lateInvoices = await db.invoice.findMany({ where: { companyId: C, invoiceDate: { gte: S } } });
    for (const inv of lateInvoices) await run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: inv.id, createdById: A }));
    console.log(`Posted ${lateInvoices.length} Invoices dated on/after ${START}`);
    const lateOwnerInvoices = await db.ownerInvoice.findMany({
      where: { companyId: C, invoiceDate: { gte: S }, status: { not: "CANCELLED" } },
      include: { lines: true },
    });
    for (const oi of lateOwnerInvoices) {
      if (oi.paidAmount > 0) throw new Error(`Owner Invoice ${oi.invoiceNumber} has payments after the start; post them by hand`);
      await run((tx) =>
        postOwnerInvoiceIssued(tx, {
          companyId: C,
          invoice: { id: oi.id, invoiceNumber: oi.invoiceNumber, ownerId: oi.ownerId, invoiceDate: oi.invoiceDate },
          lines: oi.lines.map((l) => ({ amount: l.amount, unitId: l.unitId, buildingId: l.buildingId })),
          createdById: A,
        }),
      );
    }
    console.log(`Posted ${lateOwnerInvoices.length} Owner Invoices dated on/after ${START}`);

    // Anything else dated after the start would be missing from the books: refuse.
    const late = {
      payments: await db.financialPayment.count({ where: { companyId: C, paidAt: { gte: S } } }),
      expenses: await db.expense.count({ where: { companyId: C, OR: [{ expenseDate: { gte: S } }, { expenseDate: null, createdAt: { gte: S } }] } as any }),
      ownerLedger: await db.ownerLedgerTransaction.count({ where: { companyId: C, createdAt: { gte: S }, isDeleted: false } }),
      cash: await db.accountTransaction.count({ where: { companyId: C, createdAt: { gte: S } } }),
    };
    if (Object.values(late).some((n) => n > 0)) throw new Error(`Unposted records after the start: ${JSON.stringify(late)}`);

    await run((tx) => confirmOpeningBalances(tx, C, { memo: "Balances carried over on 1 October 2026 (June–September history)" }, { createdById: A }));
    console.log("Opening Balances confirmed");
    await report("after opening");

    // ------------------------------------------------------- October activity
    const recordPayment = async (invoiceId: string, amount: number, paidAt: Date, via: keyof typeof viaAcc) => {
      const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      amount = round2(Math.min(amount, invoice.balance));
      if (amount <= 0) return;
      const allocation = await resolveNewPaymentAllocation({ companyId: C, invoice, amount });
      const receiptNumber = await generateReceiptNumber(C);
      const accountId = viaAcc[via];
      const updated = await run(async (tx) => {
        const payment = await tx.financialPayment.create({
          data: {
            companyId: C, invoiceId: invoice.id, tenantId: invoice.tenantId, unitId: invoice.unitId, leaseId: invoice.leaseId,
            amount, billedAmount: invoice.totalAmount, ...chargesToPaymentFields(allocation),
            paymentMethodId: viaMethod[via], accountId, paymentMonth: calendarMonthKey(invoice.periodStartDate, "Africa/Mogadishu"), paidAt,
            status: amount >= invoice.balance ? "PAID" : "PARTIAL", receiptNumber, recordedById: A,
          },
        });
        await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries({ accountId, amount }), description: `Payment ${receiptNumber}`, referenceType: CASH_AND_BANK_REFERENCE.PAYMENT, referenceId: payment.id, requireActive: true });
        const books = await recordPaymentInBooks(tx, { companyId: C, payment: { ...payment, unitId: invoice.unitId }, allocation, recordedById: A });
        return books.invoice;
      });
      await afterPaymentCommitted(updated);
    };

    // October rent: most Tenants pay in full, two pay part, a few not yet; two clear September.
    const leases = await db.lease.findMany({ where: { companyId: C, status: "ACTIVE", isDeleted: false }, orderBy: { createdAt: "asc" } });
    const vias: Array<keyof typeof viaAcc> = ["evc", "salaam", "cash"];
    const unpaidThisMonth = new Set([3, 8, 13]);
    const partThisMonth = new Set([1, 11]);
    const catchUp = new Set([1, 6]);
    let paidCount = 0;
    for (const [i, lease] of leases.entries()) {
      const invoices = await db.invoice.findMany({
        where: { companyId: C, leaseId: lease.id, isDeleted: false, balance: { gt: 0 } },
        orderBy: { periodStartDate: "asc" },
      });
      const october = invoices.find((inv) => inv.periodStartDate >= new Date(Date.UTC(2026, 8, 29)) && inv.periodStartDate < new Date(Date.UTC(2026, 9, 15)));
      const via = vias[i % 3];
      if (catchUp.has(i)) {
        const older = invoices.find((inv) => inv.periodStartDate < new Date(Date.UTC(2026, 8, 29)));
        if (older) { await recordPayment(older.id, older.balance, oct(2 + (i % 3)), via); paidCount++; }
      }
      if (!october || unpaidThisMonth.has(i)) continue;
      const amount = partThisMonth.has(i) ? Math.floor(october.totalAmount * 0.6) : october.balance;
      await recordPayment(october.id, amount, oct(2 + (i % 5), 10 + (i % 6)), via);
      paidCount++;
    }
    console.log(`October payments: ${paidCount}`);

    // Expenses
    const categoryId = async (name: string) => (await db.expenseCategory.findFirstOrThrow({ where: { companyId: C, name } })).id;
    const recordExpense = async (e: { title: string; amount: number; category: string; account: keyof typeof acc; date: Date; building: keyof typeof buildings; maintenanceRequestId?: string; description?: string }) => {
      const catId = await categoryId(e.category);
      await run(async (tx) => {
        const created = await tx.expense.create({
          data: { companyId: C, title: e.title, amount: e.amount, description: e.description ?? null, categoryId: catId, isOwnerChargeable: false, expenseDate: e.date, buildingId: buildings[e.building].id, accountId: acc[e.account], ...(e.maintenanceRequestId ? { maintenanceRequestId: e.maintenanceRequestId } : {}) },
        });
        await syncExpenseMoney(tx, {
          companyId: C, expenseId: created.id, before: null,
          after: { id: created.id, title: created.title, amount: created.amount, accountId: created.accountId ?? null, categoryId: created.categoryId, expenseDate: created.expenseDate ?? null, createdAt: created.createdAt, buildingId: created.buildingId ?? null, unitId: created.unitId ?? null, isOwnerChargeable: created.isOwnerChargeable },
          recordedById: A,
        });
      });
    };
    const generator = await db.maintenanceRequest.findFirst({ where: { companyId: C, title: "Generator making loud noise" } });
    await recordExpense({ title: "Office stationery and printer ink", amount: 35, category: "Office", account: "cash", date: oct(2), building: "HH" });
    await recordExpense({ title: "Generator fuel — Bakaara Business Centre", amount: 110, category: "Generator Fuel", account: "cash", date: oct(3), building: "BBC" });
    await recordExpense({ title: "Stairwell and lobby cleaning", amount: 60, category: "Cleaning", account: "cash", date: oct(4), building: "HH" });
    for (const b of ["HH", "WR", "BBC"] as const) {
      await recordExpense({ title: `Security guards — ${buildings[b].name}`, amount: 150, category: "Security", account: "salaam", date: oct(5), building: b });
    }
    await recordExpense({ title: "Generator service and new fan belt", amount: 180, category: "Repairs & Maintenance", account: "evc", date: oct(6), building: "BBC", maintenanceRequestId: generator?.id, description: "Technician visit for the noisy generator" });
    if (generator) await db.maintenanceRequest.update({ where: { id: generator.id }, data: { status: "COMPLETED", completedAt: oct(6, 15) } });
    console.log("October expenses: 7");

    // Bulk Utility Bills for September usage, received 3 October
    const units = await db.unit.findMany({ where: { companyId: C, isDeleted: false }, select: { id: true, buildingId: true } });
    const septCharges = await db.utilityCharge.findMany({
      where: { companyId: C, isDeleted: false, type: { in: ["ELECTRICITY", "WATER"] }, periodStart: { gte: new Date(Date.UTC(2026, 7, 25)), lt: new Date(Date.UTC(2026, 8, 25)) } },
      select: { unitId: true, type: true, unitsUsed: true },
    });
    const bills: Record<string, string> = {};
    for (const [code, building] of Object.entries(buildings)) {
      const inBuilding = new Set(units.filter((u) => u.buildingId === building.id).map((u) => u.id));
      for (const p of providers) {
        const used = septCharges.filter((c) => c.type === p.type && inBuilding.has(c.unitId)).reduce((s, c) => s + (c.unitsUsed ?? 0), 0);
        if (p.type !== "WASTE" && used <= 0) continue;
        const bill = await run((tx) =>
          createBulkUtilityBillTx(tx, {
            companyId: C, utilityCompanyId: p.id, buildingId: building.id,
            bill: {
              periodStart: new Date(Date.UTC(2026, 8, 1)), periodEnd: new Date(Date.UTC(2026, 8, 30)),
              billDate: oct(3, 12), dueDate: oct(15, 12),
              usage: p.type === "WASTE" ? undefined : Math.round(used * 1.06),
              reference: `${p.type.slice(0, 2)}-${code}-2026-09`,
            },
            createdById: A,
          }),
        );
        bills[`${code}:${p.type}`] = bill.id;
      }
    }
    const payBill = async (key: string, amount: number | "ALL", date: Date, account: keyof typeof acc) => {
      const id = bills[key];
      if (!id) return;
      await run(async (tx) => {
        const bill = await tx.bulkUtilityBill.findUniqueOrThrow({ where: { id } });
        await recordBulkUtilityBillPaymentTx(tx, { companyId: C, billId: id, amount: amount === "ALL" ? bill.balance : Math.min(amount, bill.balance), accountId: acc[account], paymentMethodId: method.bank, paidAt: date, recordedById: A });
      });
    };
    await payBill("HH:ELECTRICITY", "ALL", oct(5, 11), "salaam");
    await payBill("HH:WATER", "ALL", oct(5, 11), "salaam");
    await payBill("WR:ELECTRICITY", "ALL", oct(5, 11), "salaam");
    await payBill("BBC:ELECTRICITY", 100, oct(6, 11), "evc");
    await payBill("HH:WASTE", "ALL", oct(6, 11), "cash");
    console.log(`Bulk Utility Bills: ${Object.keys(bills).length} (4 paid, 1 part paid, the rest due 15 Oct)`);

    // Stock and Shop
    const tenantOf = async (leaseIndex: number) => {
      const lease = leases[leaseIndex];
      const lt = await db.leaseTenant.findFirstOrThrow({ where: { leaseId: lease.id } });
      return { tenantId: lt.tenantId, unitId: lease.unitId };
    };
    await runStock(async (tx) => {
      const item = await tx.inventoryItem.findFirstOrThrow({ where: { id: supplies.bulb } });
      const plan = planStockIn({ quantity: 2, inBuyingUnit: true, costPerUnit: 15, receivedAt: oct(2, 11).toISOString(), cashAndBankAccountId: acc.cash, supplierId: supplier.hardware, now: new Date() }, { buyingUnitSize: item.buyingUnitSize });
      const { batch, quantityOnHand } = await stockIn(tx, { companyId: C, kind: "SUPPLY", itemId: item.id, plan, description: `Stock In: ${item.name} (HW-2210)`, reference: "HW-2210", recordedById: A });
      await tx.inventoryStockReceipt.create({ data: { itemId: item.id, companyId: C, quantityReceived: batch.quantityReceived, balanceAfter: quantityOnHand, reference: "HW-2210", receivedAt: plan.receivedAt, recordedById: A, stockBatchId: batch.id } });
    });
    const corridor = await db.maintenanceRequest.findFirst({ where: { companyId: C, title: "Replace corridor light bulbs" } });
    await runStock((tx) => recordSupplyUsage(tx, { companyId: C, itemId: supplies.bulb, quantity: 8, usedAt: oct(3, 14), reason: "Corridor lights replaced", maintenanceRequestId: corridor?.id ?? null, unitId: null, chargeToOwner: false, recordedById: A }));
    if (corridor) await db.maintenanceRequest.update({ where: { id: corridor.id }, data: { status: "COMPLETED", completedAt: oct(3, 16) } });
    await runStock((tx) => recordSupplyUsage(tx, { companyId: C, itemId: supplies.cleaner, quantity: 2, usedAt: oct(4, 10), reason: "Weekly cleaning, Hodan Heights", maintenanceRequestId: null, unitId: null, chargeToOwner: false, recordedById: A }));
    await runStock(async (tx) => {
      const product = await tx.saleProduct.findFirstOrThrow({ where: { id: products.water } });
      const plan = planStockIn({ quantity: 200, costPerUnit: 0.38, receivedAt: oct(2, 12).toISOString(), cashAndBankAccountId: acc.salaam, supplierId: supplier.wholesale, now: new Date() }, { buyingUnitSize: product.buyingUnitId ? product.buyingUnitSize : null });
      await stockIn(tx, { companyId: C, kind: "SHOP_PRODUCT", itemId: product.id, plan, description: `Stock In: ${product.name} (XW-7730)`, reference: "XW-7730", recordedById: A });
    });
    const sale = async (leaseIndex: number, date: Date, lines: Array<[keyof typeof products, number]>, status: "PAID" | "PARTIAL_PAID" | "CUSTOMER_ACCOUNT", extra: { amountPaid?: number; discount?: number; account?: keyof typeof acc; method?: keyof typeof method } = {}) => {
      const t = await tenantOf(leaseIndex);
      await runStock((tx) =>
        recordShopSale(tx, {
          companyId: C, tenantId: t.tenantId, unitId: t.unitId, cashierId: A, soldAt: date,
          sale: {
            lines: lines.map(([p, quantity]) => ({ productId: products[p], quantity })),
            paymentStatus: status, amountPaid: extra.amountPaid,
            paidIntoAccountId: status === "CUSTOMER_ACCOUNT" ? null : acc[extra.account ?? "cash"],
            paymentMethodId: status === "CUSTOMER_ACCOUNT" ? null : method[extra.method ?? "cash"],
            discount: extra.discount,
          },
          canDiscount: true,
        }),
      );
    };
    await sale(0, oct(3, 17), [["water", 6], ["rice", 1]], "PAID", { account: "evc", method: "evc" });
    await sale(3, oct(4, 18), [["rice", 1], ["oil", 1]], "CUSTOMER_ACCOUNT");
    await sale(12, oct(5, 13), [["water", 24]], "PAID", { discount: 2 });
    await sale(1, oct(6, 16), [["oil", 2], ["sugar", 2]], "PARTIAL_PAID", { amountPaid: 10 });
    const t3 = await tenantOf(3);
    await run((tx) => recordShopAccountPayment(tx, { companyId: C, tenantId: t3.tenantId, unitId: t3.unitId, amount: 10, paidIntoAccountId: acc.cash, paymentMethodId: method.cash, paidAt: oct(6, 17).toISOString(), recordedById: A, now: new Date() }));
    console.log("Stock and Shop: 2 Stock Ins, 2 usages, 4 sales, 1 Shop Account payment");

    // Owner Payout and a Transfer
    const owner = await db.user.findFirstOrThrow({ where: { companyId: C, name: "Abdirahman Warsame Ali" } });
    const ownerBalance = await getOwnerBalance(owner.id, C);
    const payout = Math.min(2000, Math.floor(ownerBalance));
    if (payout > 0) {
      await run((tx) => recordOwnerPayout(tx, { companyId: C, ownerId: owner.id, ownerName: owner.name, accountId: acc.salaam, amount: payout, note: "Owner payout (September rent), bank transfer", recordedById: A, now: oct(5, 12) }));
    }
    await run(async (tx) => {
      const t = await tx.bankDeposit.create({ data: { companyId: C, amount: 1000, depositedAt: oct(6, 15), fromAccountId: acc.cash, toAccountId: acc.salaam, referenceNumber: "DEP-1006" } });
      await postTransfer(tx, { companyId: C, transfer: t, recordedById: A });
    });
    console.log(`Owner Payout $${payout} and a $1,000 Transfer (Cash Box → Salaam)`);

    const { ok } = await report("final");
    if (!ok) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Xamar upgrade failed:", err);
  process.exit(1);
});
