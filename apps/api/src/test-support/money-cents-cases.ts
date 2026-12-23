/**
 * EVERY ROUTE WHERE A TYPED AMOUNT MOVES MONEY REFUSES MORE THAN TWO DECIMALS, AND NOTHING IS WRITTEN. The same cases
 * on both engines: money-cents.postgres.test.ts and money-cents.mongo.test.ts each give this module their real
 * client. payment-cents-cases.ts (#274) covers a Payment, WaafiPay and the deposit settlement; this covers the rest.
 *
 * Each case calls the route's own handler with 1.005 (or 100.005), against a real target that a two-decimal amount
 * would have moved money on, and expects a 400 whose words say "at most two decimals". "Nothing is written" is a
 * snapshot of every money table of the Company (rows and every field), taken before the call and compared after it.
 *
 * Where a route hands its raw body to a pure rule (Supplier, Shop, Bulk Utility Bill, Manual Journal, the opening
 * balances, the Payment split), the refusal is that rule's, so a caller with no route meets it too; the others refuse
 * in their zod schema (strictMoneyAround, the shared money rule) before anything is read.
 *
 * One seam is mocked in each wrapper: the utility portal's login context (resolveUtilityContext), as
 * cancel-bill.race.*.test.ts does; the portal's own handlers run. Dates are in 2025. Synthetic data only.
 */
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";

export type MoneyCentsEngine = { name: "postgres" | "mongo"; prisma: PrismaClient };

/** What the wrappers' utility-portal mock answers (set per test). */
export const utilityPortal: { ctx: unknown } = { ctx: null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;
const day = (m: number, d: number) => new Date(Date.UTC(2025, m - 1, d));

/** The Company's money tables: every row of each, every field, so any write at all shows. */
const MONEY_TABLES = [
  "invoice", "financialPayment", "account", "accountTransaction", "bankDeposit", "journalEntry", "journalLine", "ledgerAccount",
  "expense", "supplier", "supplierBill", "supplierPayment", "ownerLedgerTransaction", "ownerInvoice", "ownerInvoiceLine",
  "ownerInvoicePayment", "allowance", "deduction", "salaryStructure", "salaryAdvance", "payroll", "posSale", "posTenantPayment",
  "bulkUtilityBill", "bulkUtilityBillPayment", "lease",
] as const;

/**
 * A figure saved before the two-decimal rule, with a floating-point tail: 500 + 291.67 is 791.6700000000001.
 * Edit forms and the payment forms send such a figure back exactly as it is stored.
 */
const TAIL = 500 + 291.67;

export function moneyCentsCases(engine: () => MoneyCentsEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let ids: {
    company: string; admin: string; owner: string; building: string; unit: string; tenant: string; lease: string;
    till: string; bank: string; method: string; category: string; supplier: string; employee: string;
  };

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  }, 120_000);

  beforeEach(async () => {
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const pg = engine().name === "postgres";
    const company = (await p.company.create({ data: { name: "Cents Everywhere Homes (invented)", phone: "+252610000000", email: `centsall.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const admin = (await p.user.create({ data: { name: "Cents Admin", email: `centsall.admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    const owner = (await p.user.create({ data: { name: "Cents Owner", email: `centsall.owner.${tag}@example.test`, password: "not-a-login", role: "PROPERTY_OWNER", companyId: company } as never })).id;
    const building = (await p.building.create({ data: { companyId: company, name: "Cents Court" } })).id;
    const unit = (await p.unit.create({ data: { companyId: company, buildingId: building, unitNumber: "301", floorNumber: 3 } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Cents Tenant", contactPhone: "+252615550000" } as never })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const till = (await p.account.create({ data: { companyId: company, name: "Till", type: "CASH", balance: 1000, bookRef: null } })).id;
    const bank = (await p.account.create({ data: { companyId: company, name: "Bank", type: "BANK", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    const lease = (await p.lease.create({ data: { companyId: company, unitId: unit, status: "ACTIVE", startDate: day(1, 1), endDate: null, rentAmount: 300, paymentFrequency: "MONTHLY", billingPeriodMonths: 1, securityDeposit: 0, currency: "USD" } })).id;
    await p.leaseTenant.create({ data: { leaseId: lease, tenantId: tenant, role: "PRIMARY", isActive: true, ...(pg ? { companyId: company } : {}) } as never });
    const category = (await p.expenseCategory.create({ data: { companyId: company, name: "Repairs" } })).id;
    const supplier = (await p.supplier.create({ data: { companyId: company, name: `Cents Supplies ${tag}` } })).id;
    const employee = (await p.employee.create({ data: { companyId: company, fullName: "Cents Employee", role: "MANAGER" } as never })).id;
    ids = { company, admin, owner, building, unit, tenant, lease, till, bank, method, category, supplier, employee };
  }, 60_000);

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, role: "ADMIN", name: "Cents Admin", email: "admin@example.test", companyId: ids.company }, body, params, query: {}, headers: {}, ip: "127.0.0.1", get: () => undefined } as never, res as never);
    return out;
  };
  const ctl = (mod: unknown) => mod as Record<string, Handler>;
  const cashAndBank = async () => {
    const { CashAndBankController } = await import("@/business/books/cash-and-bank/presentation/cash-and-bank.controller");
    const { ServiceCashAndBankBooks } = await import("@/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books");
    const c = new CashAndBankController(new ServiceCashAndBankBooks());
    return {
      createBankDeposit: (req: never, res: never) => c.createBankDeposit(req, res),
      createAccount: (req: never, res: never) => c.createAccount(req, res),
      setAccountOpeningBalance: (req: never, res: never) => c.setAccountOpeningBalance(req, res),
    };
  };

  /** Every money table of the Company, every row and field, in a stable order. */
  const snapshot = async () => {
    const p = db() as unknown as Record<string, { findMany: (a: unknown) => Promise<Array<{ id: string }>> }>;
    const out: Record<string, unknown> = {};
    for (const t of MONEY_TABLES) out[t] = (await p[t].findMany({ where: { companyId: ids.company } })).sort((a, b) => a.id.localeCompare(b.id));
    const payrolls = (out.payroll as Array<{ id: string }>).map((r) => r.id);
    out.payrollLine = (await p.payrollLine.findMany({ where: { payrollId: { in: payrolls } } })).sort((a, b) => a.id.localeCompare(b.id));
    return JSON.parse(JSON.stringify(out));
  };
  /** The call is refused 400 with the two-decimal words, and no money table changed. */
  const refusedAndNothingWritten = async (send: () => Promise<Answer>) => {
    const before = await snapshot();
    const answer = await send();
    expect(answer.status, JSON.stringify(answer.body)).toBe(400);
    expect(JSON.stringify(answer.body)).toMatch(/at most two decimals/);
    expect(await snapshot()).toEqual(before);
  };
  const created = (answer: Answer, what: string) => {
    expect(answer.status, `${what}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body.data;
  };

  let invoiceNo = 0;
  const openInvoice = async (total = 300): Promise<string> =>
    (await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, buildingId: ids.building,
        invoiceNumber: `INV-25-M${String(++invoiceNo).padStart(5, "0")}`, rentAmount: total, includesSecurityDeposit: false,
        totalAmount: total, paidAmount: 0, balance: total, status: "PENDING",
        dueDate: day(3, 5), periodStartDate: day(3, 1), periodEndDate: day(3, 31), allowWaafiPay: false,
      } as never,
    })).id;
  const payBody = (invoiceId: string, extra: Record<string, unknown>) => ({
    invoiceId, tenantId: ids.tenant, unitId: ids.unit, amount: 100, paymentMethodId: ids.method, accountId: ids.till, paymentMonth: "2025-03", paidAt: "2025-03-10T09:00:00.000Z", ...extra,
  });

  // ---- Payments: billedAmount and discountValue (the amount and allocations are #274's) -----------------------------

  it("a 791.67 Payment on an Invoice stored as 791.6700000000001 is recorded when the form sends that billedAmount", async () => {
    expect(TAIL).not.toBe(791.67);
    const id = await openInvoice(TAIL);
    const payments = ctl(await import("@/business/pm/payments/infrastructure/payment-handlers"));
    created(await call(payments.createPayment, payBody(id, { amount: 791.67, billedAmount: TAIL })), "payment");
    const payment = await db().financialPayment.findFirstOrThrow({ where: { invoiceId: id } });
    expect(payment.amount).toBe(791.67);
    expect(payment.billedAmount).toBe(TAIL);
  });

  it("a Payment on an Invoice records the Invoice's own total as billed, not the body's billedAmount", async () => {
    const id = await openInvoice();
    const payments = ctl(await import("@/business/pm/payments/infrastructure/payment-handlers"));
    created(await call(payments.createPayment, payBody(id, { billedAmount: 300.005 })), "payment");
    expect((await db().financialPayment.findFirstOrThrow({ where: { invoiceId: id } })).billedAmount).toBe(300);
  });

  it("a Payment whose discountValue is 1.005 is refused 400, and nothing is written", async () => {
    const id = await openInvoice();
    const payments = ctl(await import("@/business/pm/payments/infrastructure/payment-handlers"));
    await refusedAndNothingWritten(() => call(payments.createPayment, payBody(id, { discountType: "FIXED", discountValue: 1.005 })));
  });

  // ---- Invoices typed by hand -------------------------------------------------------------------------------------

  it("an Invoice created with a rent of 300.005 is refused 400, and nothing is written", async () => {
    const invoices = ctl(await import("@/business/pm/invoices/infrastructure/invoice-write-handlers"));
    await refusedAndNothingWritten(() => call(invoices.createInvoice, {
      tenantId: ids.tenant, unitId: ids.unit, leaseId: ids.lease, includeRent: true, rentAmount: 300.005, rentPeriod: "MONTHLY",
      dueDate: "2025-04-05", periodStartDate: "2025-04-01", periodEndDate: "2025-04-30",
    }));
  });

  it("an Invoice edited to a rent of 300.005 is refused 400, and nothing is written", async () => {
    const id = await openInvoice();
    const invoices = ctl(await import("@/business/pm/invoices/infrastructure/invoice-write-handlers"));
    await refusedAndNothingWritten(() => call(invoices.updateInvoice, { rentAmount: 300.005 }, { invoiceId: id }));
  });

  it("an Invoice edited to 300.004 over a stored 300.00 is refused: equal once rounded to cents is not unchanged", async () => {
    const id = await openInvoice();
    const invoices = ctl(await import("@/business/pm/invoices/infrastructure/invoice-write-handlers"));
    await refusedAndNothingWritten(() => call(invoices.updateInvoice, { rentAmount: 300.004, totalAmount: 300.004 }, { invoiceId: id }));
  });

  it("an Invoice stored as 791.6700000000001 is edited with its rent and total sent back unchanged", async () => {
    const id = await openInvoice(TAIL);
    const invoices = ctl(await import("@/business/pm/invoices/infrastructure/invoice-write-handlers"));
    created(await call(invoices.updateInvoice, { rentAmount: TAIL, totalAmount: TAIL, notes: "Sent back as stored" }, { invoiceId: id }), "edit");
    const after = await db().invoice.findUniqueOrThrow({ where: { id } });
    expect(after.notes).toBe("Sent back as stored");
    expect(Math.abs(after.totalAmount - 791.67)).toBeLessThan(0.00001);
    expect(Math.abs((after.rentAmount ?? 0) - 791.67)).toBeLessThan(0.00001);
  });

  // ---- Leases: the rent and the security deposit feed the invoices and the deposit settlement ---------------------

  it("a Lease created with a rent of 300.005, or a deposit of 100.005, is refused 400, and nothing is written", async () => {
    const unit = (await db().unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber: "302", floorNumber: 3 } })).id;
    const leases = ctl(await import("@/controller/admin/lease/LeaseController"));
    const body = (extra: Record<string, unknown>) => ({
      startDate: "2025-04-01", endDate: "2026-03-31", rentAmount: 300, securityDeposit: 300, paymentFrequency: "MONTHLY",
      billingPeriodMonths: 1, status: "ACTIVE", leasePeriodMonths: 12, numberOfMonths: 12, tenants: [{ tenantId: ids.tenant, role: "PRIMARY" }], ...extra,
    });
    await refusedAndNothingWritten(() => call(leases.createLeaseForUnit, body({ rentAmount: 300.005 }), { unitId: unit }));
    await refusedAndNothingWritten(() => call(leases.createLeaseForUnit, body({ securityDeposit: 100.005 }), { unitId: unit }));
  });

  it("a Lease edited to a rent of 300.005, or a deposit of 100.005, is refused 400, and nothing is written", async () => {
    const leases = ctl(await import("@/controller/admin/lease/LeaseController"));
    await refusedAndNothingWritten(() => call(leases.updateLease, { rentAmount: 300.005 }, { leaseId: ids.lease }));
    await refusedAndNothingWritten(() => call(leases.updateLease, { securityDeposit: 100.005 }, { leaseId: ids.lease }));
  });

  it("a Lease stored with a rent of 791.6700000000001 is edited with that rent sent back unchanged", async () => {
    await db().lease.update({ where: { id: ids.lease }, data: { rentAmount: TAIL } });
    const leases = ctl(await import("@/controller/admin/lease/LeaseController"));
    created(await call(leases.updateLease, { rentAmount: TAIL, notes: "Sent back as stored" }, { leaseId: ids.lease }), "lease edit");
    const after = await db().lease.findUniqueOrThrow({ where: { id: ids.lease } });
    expect(after.notes).toBe("Sent back as stored");
    expect(after.rentAmount).toBe(TAIL);
  });

  // ---- Cash & Bank: a Transfer, an Account's opening balance ------------------------------------------------------

  it("a Transfer of 100.005 between two Cash & Bank Accounts is refused 400, and neither Account moves", async () => {
    const c = await cashAndBank();
    await refusedAndNothingWritten(() => call(c.createBankDeposit, { amount: 100.005, depositedAt: "2025-03-10", fromAccountId: ids.till, toAccountId: ids.bank }));
  });

  it("a Transfer of 100.01 is still recorded (the rule refuses a third decimal, not a cent)", async () => {
    const c = await cashAndBank();
    created(await call(c.createBankDeposit, { amount: 100.01, depositedAt: "2025-03-10", fromAccountId: ids.till, toAccountId: ids.bank }), "transfer");
    const balance = async (id: string) => (await db().account.findUniqueOrThrow({ where: { id } })).balance;
    expect([await balance(ids.till), await balance(ids.bank)]).toEqual([899.99, 100.01]);
  });

  it("a Cash & Bank Account opened with 100.005, or given an opening balance of 100.005, is refused 400", async () => {
    const c = await cashAndBank();
    await refusedAndNothingWritten(() => call(c.createAccount, { name: "Safe", type: "CASH", openingBalance: 100.005, openingDate: "2025-01-01" }));
    await refusedAndNothingWritten(() => call(c.setAccountOpeningBalance, { openingBalance: 100.005, openingDate: "2025-01-01" }, { accountId: ids.bank }));
  });

  // ---- Owner money: Owner Invoices, top-ups, payouts (schemas and parsing only; the services are another lane's) ----

  it("an Owner Invoice payment of 1.005 is refused 400, and nothing is written", async () => {
    const owner = ctl(await import("@/business/pm/owner-invoices/infrastructure/owner-invoice-handlers"));
    const invoice = (await db().ownerInvoice.create({
      data: { companyId: ids.company, ownerId: ids.owner, invoiceNumber: `OI-25-M${++invoiceNo}`, periodKey: "2025-03", periodStart: day(3, 1), periodEnd: day(3, 31), dueDate: day(3, 10), totalAmount: 25, balance: 25, status: "PENDING" } as never,
    })).id;
    await refusedAndNothingWritten(() => call(owner.recordOwnerInvoicePaymentHandler, { amount: 1.005, source: "ACCOUNT", accountId: ids.till, paymentMethodId: ids.method }, { ownerInvoiceId: invoice }));
  });

  it("an Owner Invoice created with a line of 25.005 is refused 400, and nothing is written", async () => {
    const owner = ctl(await import("@/business/pm/owner-invoices/infrastructure/owner-invoice-handlers"));
    await refusedAndNothingWritten(() => call(owner.createOwnerInvoiceHandler, { ownerId: ids.owner, month: "2025-03", lines: [{ unitId: ids.unit, rate: 25.005 }] }));
  });

  it("an Owner top-up of 100.005 is refused 400, and nothing is written", async () => {
    const finance = ctl(await import("@/controller/admin/owner/OwnerFinanceController"));
    await refusedAndNothingWritten(() => call(finance.recordOwnerTopUp, { amount: 100.005, accountId: ids.till }, { ownerId: ids.owner }));
  });

  it("an Owner payout of 50.005 against a balance of 100.00 is refused 400, and nothing is written", async () => {
    const finance = ctl(await import("@/controller/admin/owner/OwnerFinanceController"));
    created(await call(finance.recordOwnerTopUp, { amount: 100, accountId: ids.till }, { ownerId: ids.owner }), "top-up");
    await refusedAndNothingWritten(() => call(finance.recordOwnerPayout, { amount: 50.005, accountId: ids.till }, { ownerId: ids.owner }));
  });

  // ---- Suppliers: bills, payments, payouts (refused in the pure rules) ----------------------------------------------

  it("a Supplier Bill of 100.005, and a payment of 10.005 on a bill, are refused 400, and nothing is written", async () => {
    const suppliers = ctl(await import("@/controller/admin/supplier/SupplierAccountController"));
    await refusedAndNothingWritten(() => call(suppliers.postSupplierBill, { description: "Paint", amount: 100.005, categoryId: ids.category, billDate: "2025-03-01" }, { supplierId: ids.supplier }));
    const bill = created(await call(suppliers.postSupplierBill, { description: "Paint", amount: 100, categoryId: ids.category, billDate: "2025-03-01" }, { supplierId: ids.supplier }), "bill");
    await refusedAndNothingWritten(() => call(suppliers.postSupplierPayment, { amount: 10.005, accountId: ids.till, paidAt: "2025-03-02" }, { billId: bill.id }));
  });

  it("a Supplier payout of 1.005 is refused 400 for its decimals (checked before what is payable), and nothing is written", async () => {
    const suppliers = ctl(await import("@/controller/admin/supplier/SupplierAccountController"));
    await refusedAndNothingWritten(() => call(suppliers.postSupplierPayout, { amount: 1.005, accountId: ids.till, paidAt: "2025-03-02" }, { supplierId: ids.supplier }));
  });

  // ---- Expenses -----------------------------------------------------------------------------------------------------

  it("an Expense of 100.005 is refused 400, and nothing is written; an edit to 100.005 the same", async () => {
    const expenses = ctl(await import("@/controller/admin/expense/ExpenseController"));
    const body = { title: "Plumber", categoryId: ids.category, accountId: ids.till, expenseDate: "2025-03-03", branchId: ids.building };
    await refusedAndNothingWritten(() => call(expenses.createExpense, { ...body, amount: 100.005 }));
    const made = created(await call(expenses.createExpense, { ...body, amount: 100 }), "expense");
    await refusedAndNothingWritten(() => call(expenses.updateExpense, { amount: 100.005 }, { expenseId: made.id }));
  });

  // ---- The books: Manual Journals, a Ledger Account's opening, the Opening Balances, a Payment's split --------------

  it("a Manual Journal with a line of 100.005 is refused 400, and nothing is written", async () => {
    const accounting = ctl(await import("@/controller/admin/accounting/AccountingController"));
    const kinds = await db().ledgerAccount.findMany({ where: { companyId: ids.company, isActive: true }, select: { id: true, kind: true } });
    const asset = kinds.find((k) => k.kind === "ASSET")!.id;
    const expense = kinds.find((k) => k.kind === "EXPENSE")!.id;
    await refusedAndNothingWritten(() => call(accounting.postManualJournal, {
      date: "2025-03-04", memo: "Correction", lines: [{ ledgerAccountId: expense, debit: 100.005 }, { ledgerAccountId: asset, credit: 100.005 }],
    }));
  });

  it("a Ledger Account's opening balance of 100.005 is refused 400, and nothing is written", async () => {
    const accounting = ctl(await import("@/controller/admin/accounting/AccountingController"));
    const { listPostableLedgerAccounts } = await import("@/services/books/accounting.service");
    const { accountOpeningEligibility } = await import("@/services/books/account-opening.service");
    const all = await db().ledgerAccount.findMany({ where: { companyId: ids.company, isActive: true } });
    const target = all.find((a) => accountOpeningEligibility({ kind: a.kind as never, systemKey: a.systemKey, cashAndBankAccountId: a.cashAndBankAccountId }).can);
    expect(target, JSON.stringify((await listPostableLedgerAccounts(ids.company)).length)).toBeDefined();
    await refusedAndNothingWritten(() => call(accounting.putLedgerAccountOpening, { amount: 100.005 }, { ledgerAccountId: target!.id }));
  });

  it("the Opening Balances confirmed with a line of 100.005 are refused 400, and nothing is written", async () => {
    const accounting = ctl(await import("@/controller/admin/accounting/AccountingController"));
    const draft = created(await call(accounting.getOpeningBalancesHandler, {}), "opening balances");
    const keys: string[] = (draft.lines ?? []).map((l: { key: string }) => l.key);
    expect(keys.length, JSON.stringify(draft)).toBeGreaterThan(0);
    await refusedAndNothingWritten(() => call(accounting.postConfirmOpeningBalances, { amounts: { [keys[0]]: 100.005 } }));
  });

  it("a Payment's split fixed to a rent part of 99.995 is refused 400, and nothing is written", async () => {
    const id = await openInvoice();
    const payments = ctl(await import("@/business/pm/payments/infrastructure/payment-handlers"));
    const payment = created(await call(payments.createPayment, payBody(id, { amount: 100 })), "payment");
    const accounting = ctl(await import("@/controller/admin/accounting/AccountingController"));
    await refusedAndNothingWritten(() => call(accounting.postFixPaymentSplit, { RENT: 99.995, WATER: 0.005 }, { paymentId: payment.id }));
  });

  // ---- Payroll: allowances, deductions, salary structures, advances, a payroll line ----------------------------------

  it("an allowance or a deduction of 10.005 is refused 400, and nothing is written", async () => {
    const allowances = ctl(await import("@/controller/admin/hrm/AllowanceController"));
    const deductions = ctl(await import("@/controller/admin/hrm/DeductionController"));
    await refusedAndNothingWritten(() => call(allowances.createAllowance, { name: "Transport", amount: 10.005 }));
    await refusedAndNothingWritten(() => call(deductions.createDeduction, { name: "Loan", amount: 10.005 }));
  });

  it("a salary structure with a basic salary of 500.005 is refused 400, and nothing is written", async () => {
    const structures = ctl(await import("@/controller/admin/hrm/SalaryStructureController"));
    await refusedAndNothingWritten(() => call(structures.createSalaryStructure, { employeeId: ids.employee, basicSalary: 500.005, effectiveFrom: "2025-01-01" }));
  });

  it("a salary advance of 50.005 is refused 400, and nothing is written", async () => {
    const advances = ctl(await import("@/controller/admin/hrm/AdvanceController"));
    await refusedAndNothingWritten(() => call(advances.createAdvance, { employeeId: ids.employee, accountId: ids.till, amount: 50.005, requestDate: "2025-03-01" }));
  });

  it("a payroll line edited to a basic salary of 500.005 (or an allowance of 1.005) is refused 400, and nothing is written", async () => {
    const payrollRow = (await db().payroll.create({ data: { companyId: ids.company, year: 2025, month: 3, payDate: day(3, 28), periodStart: day(3, 1), periodEnd: day(3, 31) } as never })).id;
    const line = (await db().payrollLine.create({ data: { payrollId: payrollRow, employeeId: ids.employee, basicSalary: 500, grossSalary: 500, totalAllowances: 0, totalDeductions: 0, netSalary: 500, ...(engine().name === "postgres" ? { companyId: ids.company } : {}) } as never })).id;
    const payroll = ctl(await import("@/controller/admin/hrm/PayrollController"));
    await refusedAndNothingWritten(() => call(payroll.updatePayrollLine, { basicSalary: 500.005, allowanceBreakdown: [], deductionBreakdown: [] }, { payrollId: payrollRow, lineId: line }));
    await refusedAndNothingWritten(() => call(payroll.updatePayrollLine, { basicSalary: 500, allowanceBreakdown: [{ id: "a1", name: "Transport", amount: 1.005 }], deductionBreakdown: [] }, { payrollId: payrollRow, lineId: line }));
  });

  // ---- Utility: the provider portal's bills, and a Company's Bulk Utility Bill -------------------------------------

  it("a utility portal bill with a fixed fee of 5.005, and a bill marked paid with 5.005, are refused 400", async () => {
    const provider = (await db().utilityCompany.create({ data: { name: "Cents Water (invented)", type: "WATER", parentCompanyId: ids.company } as never })).id;
    const customer = (await db().utilityCustomer.create({ data: { houseNo: "301", customerName: "Cents Tenant", utilityCompanyId: provider, parentCompanyId: ids.company } as never })).id;
    const bill = (await db().utilityBill.create({
      data: { billNumber: `UB-M-${++invoiceNo}`, previousReading: 0, currentReading: 10, unitsUsed: 10, ratePerUnit: 0.5, unitLabel: "m3", usageCost: 5, totalAmount: 5, utilityCompanyId: provider, utilityCustomerId: customer, parentCompanyId: ids.company, status: "SENT" } as never,
    })).id;
    utilityPortal.ctx = { userId: ids.admin, utilityCompanyId: provider, parentCompanyId: ids.company, assignedUtilityCompanyIds: [provider], utilityCompany: { id: provider, name: "Cents Water (invented)", type: "WATER" } };
    const portal = ctl(await import("@/controller/utility/UtilityBillController"));
    const bills = async () => JSON.parse(JSON.stringify(await db().utilityBill.findMany({ where: { parentCompanyId: ids.company } })));
    const before = await bills();
    for (const [handler, body, params] of [
      [portal.createUtilityBill, { unitId: ids.unit, fixedAmount: 5.005 }, {}],
      [portal.createBulkUtilityBills, { bills: [{ unitId: ids.unit, previousBalance: 5.005 }] }, {}],
      [portal.updateUtilityBill, { previousBalance: 5.005 }, { billId: bill }],
      [portal.markUtilityBillPaid, { amount: 5.005, method: "CASH" }, { billId: bill }],
    ] as const) {
      const answer = await call(handler, body, params as Record<string, string>);
      expect(answer.status, JSON.stringify(answer.body)).toBe(400);
      expect(JSON.stringify(answer.body)).toMatch(/at most two decimals/);
    }
    expect(await bills()).toEqual(before);
  });

  it("a Bulk Utility Bill of 100.005, and a payment of 10.005 on one, are refused 400, and nothing is written", async () => {
    // assignedBuildingIds is written as the app writes it; on PostgreSQL the client's translation keeps it in its join table.
    const provider = (await db().utilityCompany.create({ data: { name: "Cents Power (invented)", type: "ELECTRICITY", parentCompanyId: ids.company, isOwnCompanyUtility: true, assignedBuildingIds: [ids.building] } as never })).id;
    const bulk = ctl(await import("@/controller/admin/utility/BulkUtilityBillController"));
    const body = { utilityCompanyId: provider, buildingId: ids.building, periodStart: "2025-02-01", periodEnd: "2025-02-28", billDate: "2025-03-01", usage: 100 };
    await refusedAndNothingWritten(() => call(bulk.createBill, { ...body, totalAmount: 100.005 }));
    const bill = created(await call(bulk.createBill, { ...body, totalAmount: 100 }), "bulk bill");
    await refusedAndNothingWritten(() => call(bulk.payBill, { amount: 10.005, accountId: ids.till, paidAt: "2025-03-02" }, { billId: bill.id }));
  });

  // ---- The Shop: a sale's discount and part paid, a Shop Account payment ---------------------------------------------

  it("a Shop sale with a discount of 1.005, or part paid 1.005, and a Shop Account payment of 1.005 are refused 400", async () => {
    const category = (await db().saleProductCategory.create({ data: { companyId: ids.company, name: "Snacks" } as never })).id;
    const product = (await db().saleProduct.create({ data: { companyId: ids.company, categoryId: category, name: "Water bottle", unitOfMeasure: "piece", sellingPrice: 5, isActive: true } as never })).id;
    const pos = ctl(await import("@/controller/admin/pos/PosController"));
    const sale = { tenantId: ids.tenant, unitId: ids.unit, lineItems: [{ productId: product, quantity: 2 }], paidIntoAccountId: ids.till, paymentMethodId: ids.method, soldAt: "2025-03-05T10:00:00.000Z" };
    await refusedAndNothingWritten(() => call(pos.createPosSale, { ...sale, paymentStatus: "PAID", discount: 1.005 }));
    await refusedAndNothingWritten(() => call(pos.createPosSale, { ...sale, paymentStatus: "PARTIAL_PAID", amountPaid: 1.005 }));
    await refusedAndNothingWritten(() => call(pos.recordPosTenantPayment, { amount: 1.005, unitId: ids.unit, paidIntoAccountId: ids.till, paymentMethodId: ids.method, paidAt: "2025-03-06T10:00:00.000Z" }, { tenantId: ids.tenant }));
  });
}
