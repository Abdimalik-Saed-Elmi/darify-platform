/**
 * A LEASE DISCOUNT LOWERS THE INVOICED RENT. The same cases on both engines: lease-discount-billing.postgres.test.ts and
 * lease-discount-billing.mongo.test.ts each give this module their real client. Every lease, Invoice and Payment is made
 * by the handler a request reaches; the figures are then read from the database, the books included.
 *
 * Only Date is faked, so a case can stand in any month of the lease (2027).
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

export type BillingEngine = { name: "postgres" | "mongo"; prisma: PrismaClient };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;

const first = (month: number) => new Date(Date.UTC(2027, month - 1, 1));
const last = (month: number) => new Date(Date.UTC(2027, month, 0));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const total = (amounts: Array<number | null>) => Math.round(amounts.reduce<number>((s, a) => s + (a ?? 0) * 100, 0)) / 100;
const PERCENT = { discountType: "PERCENTAGE", discountAmount: 10 };
const FIXED = { discountType: "FIXED", discountAmount: 100 };

export function leaseDiscountBillingCases(engine: () => BillingEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let unitNumber = 100;
  let ids: { company: string; admin: string; owner: string; building: string; tenant: string; account: string; method: string };

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}, query: Record<string, string> = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body, params, query, headers: {}, get: () => undefined } as never, res as never);
    return out;
  };
  const leases = async () => (await import("@/controller/admin/lease/LeaseController")) as unknown as Record<string, Handler>;
  const invoicing = async () => (await import("@/business/pm/invoices/infrastructure/invoice-write-handlers")) as unknown as Record<string, Handler>;
  const payments = async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")) as unknown as Record<string, Handler>;

  beforeAll(async () => {
    await Promise.all([leases(), invoicing(), payments()]);
  }, 120_000);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T09:00:00.000Z") });
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const company = (await p.company.create({ data: { name: "Discount Homes (invented)", phone: "+252610000000", email: `discount.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const user = async (role: string) => (await p.user.create({ data: { name: `Discount ${role}`, email: `${role}.${tag}@example.test`, password: "not-a-login", role, companyId: company } as never })).id;
    const [admin, owner] = [await user("ADMIN"), await user("PROPERTY_OWNER")];
    const building = (await p.building.create({ data: { companyId: company, name: "Discount Heights" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Discount Tenant" } })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: new Date("2026-01-01T00:00:00.000Z") } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const account = (await p.account.create({ data: { companyId: company, name: "Till", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    ids = { company, admin, owner, building, tenant, account, method };
  }, 60_000);
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A Unit of its own, then the lease by request: a year from 1 January 2027 at 500 a month. */
  const letUnit = async (more: Record<string, unknown> = {}, owned = false) => {
    const unit = (await db().unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber: String(++unitNumber), floorNumber: 1 } })).id;
    if (owned) {
      const { createOwnershipRecord } = await import("@/services/ownership-creation.service");
      await db().$transaction((tx) => createOwnershipRecord({ companyId: ids.company, unitId: unit, ownerId: ids.owner, startDate: new Date("2026-01-01T00:00:00.000Z"), isActive: true }, tx));
      const { createFeeSettingsUnderMandate } = await import("@/business/pm/mandate/mandate.service");
      await createFeeSettingsUnderMandate(db() as never, { companyId: ids.company, unitId: unit, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [] });
    }
    const body = { startDate: "2027-01-01", endDate: "2027-12-31", numberOfMonths: 12, rentAmount: 500, billingPeriodMonths: 1, status: "ACTIVE", tenants: [{ tenantId: ids.tenant }], ...more };
    const made = await call((await leases()).createLeaseForUnit, body, { unitId: unit });
    expect(made, JSON.stringify(made.body.error)).toMatchObject({ status: 201 });
    return { unit, lease: made.body.data.id as string };
  };
  const editLease = async (lease: string, body: Record<string, unknown>) => call((await leases()).updateLease, body, { leaseId: lease });
  const auto = async (month: number) => {
    vi.setSystemTime(new Date(Date.UTC(2027, month - 1, 1, 9)));
    return call((await invoicing()).autoGenerateInvoices, {});
  };
  const span = (month: number, months = 1) => ({ periodStart: ymd(first(month)), periodEnd: ymd(last(month + months - 1)) });
  const preview = async (month: number) => (await import("@/services/financial/bulk-invoice-generate.service")).getBulkInvoicePreview(ids.company, first(month), last(month));
  const bulk = async (month: number, selection: Record<string, unknown>) => call((await invoicing()).bulkInvoiceGenerate, { ...span(month), selections: [selection] });
  const byHand = async (let_: { unit: string; lease: string }, month: number, more: Record<string, unknown>, months = 1) =>
    call((await invoicing()).createInvoice, {
      tenantId: ids.tenant, unitId: let_.unit, leaseId: let_.lease, includeRent: true, rentPeriod: "MONTHLY", dueDate: ymd(first(month)),
      periodStartDate: ymd(first(month)), periodEndDate: ymd(last(month + months - 1)), ...more,
    });
  const suggested = async (query: Record<string, string> = {}) => (await call((await payments()).getTenantPaymentContext, {}, { tenantId: ids.tenant }, query)).body.data.apartments[0];
  const pay = async (invoiceId: string, unit: string, amount: number, month: number) =>
    call((await payments()).createPayment, { invoiceId, tenantId: ids.tenant, unitId: unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: ymd(first(month)).slice(0, 7), paidAt: new Date().toISOString() });

  const invoices = (lease: string) => db().invoice.findMany({ where: { leaseId: lease, isDeleted: false, status: { not: "CANCELLED" } }, orderBy: { periodStartDate: "asc" } });
  const rents = async (lease: string) => (await invoices(lease)).map((i) => i.rentAmount);
  const schedules = (lease: string) => db().rentSchedule.findMany({ where: { leaseId: lease, isDeleted: false }, orderBy: { periodStartDate: "asc" } });
  const expected = async (lease: string) => (await schedules(lease)).map((s) => s.expectedAmount);

  it("a percentage: the schedule, the automatic run, the owner's share, the fee, the books and the reports", async () => {
    const home = await letUnit({ ...PERCENT, securityDeposit: 300 }, true);
    expect(await expected(home.lease)).toEqual(Array(12).fill(450));

    expect((await auto(1)).body.data.createdCount).toBe(1);
    const [january] = await invoices(home.lease);
    expect(january).toMatchObject({ rentAmount: 450, totalAmount: 450, balance: 450 });
    expect(january.notes).toBe("Auto-generated from lease rent\nFull rent 500.00, lease discount (10%) 50.00, rent charged 450.00.");
    expect((await auto(1)).body.data.createdCount, "the same month again").toBe(0);

    expect((await pay(january.id, home.unit, 450, 1)).status).toBe(201);
    const ledger = await db().ownerLedgerTransaction.findMany({ where: { companyId: ids.company, isDeleted: false }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(ledger.map((r) => [r.type, r.amount]).sort()).toEqual([["RENT_INCOME", 450], ["SERVICE_FEE", 45]]);
    const booked = await db().journalEntry.findMany({ where: { companyId: ids.company }, select: { sourceType: true, totalAmount: true, lines: { select: { debit: true, credit: true } } } });
    const figures = booked.flatMap((e) => e.lines.flatMap((l) => [l.debit, l.credit])).filter((a) => a);
    expect([...new Set(figures)].sort((a, b) => a - b), "the books hold the rent charged, the fee on it and the owner's part").toEqual([45, 405, 450]);
    expect(booked.find((e) => e.sourceType === "INVOICE")?.totalAmount).toBe(450);
    expect((await schedules(home.lease))[0]).toMatchObject({ expectedAmount: 450, paidAmount: 450, status: "PAID" });

    const { getRentCollection } = await import("@/services/report/rent-collection.service");
    const january31 = new Date(Date.UTC(2027, 0, 31, 23));
    expect((await getRentCollection({ companyId: ids.company }, { from: first(1), to: january31 }, "month")).totals, "expected and collected in January").toMatchObject({ expected: 450, collected: 450 });
    const { getOverdueSchedules } = await import("@/services/report/overdue.service");
    expect((await getOverdueSchedules({ companyId: ids.company }, new Date("2027-03-15T00:00:00.000Z"))).totalOutstanding, "February and March").toBe(900);
  });

  it("the bulk run and its preview: back rent and the deposit, which is not discounted", async () => {
    const home = await letUnit({ ...PERCENT, securityDeposit: 300 });
    vi.setSystemTime(new Date("2027-03-02T09:00:00.000Z"));
    const [row] = (await preview(3)).rows;
    expect(row).toMatchObject({ rentAmount: 450, securityDeposit: 300, arrearsTotal: 900, currentPeriod: { amount: 450 } });
    expect((await bulk(3, { leaseId: home.lease, includeBackRent: true, includeSecurityDeposit: true })).status).toBe(201);
    const [bill] = await invoices(home.lease);
    expect(bill).toMatchObject({ rentAmount: 1350, securityDepositAmount: 300, totalAmount: 1650 });
    expect((bill.rentPeriods as Array<{ amount: number }>).map((p) => p.amount)).toEqual([450, 450, 450]);
    expect(bill.notes).toContain("Full rent 1500.00, lease discount (10%) 150.00, rent charged 1350.00.");
  });

  it("a fixed amount: 500 x 12 less 100 is 5,900 exactly, and month 13 has no discount", async () => {
    const home = await letUnit({ ...FIXED, endDate: "2028-12-31" }); // renewed for a second year
    const schedule = await expected(home.lease);
    expect(schedule.slice(0, 12)).toEqual([...Array(11).fill(491.67), 491.63]);
    expect(new Set(schedule.slice(12))).toEqual(new Set([500]));
    for (let month = 1; month <= 13; month++) expect((await auto(month)).body.data.createdCount, `month ${month}`).toBe(1);
    const billed = await rents(home.lease);
    expect(total(billed.slice(0, 12))).toBe(5900);
    expect(billed[12]).toBe(500);
    expect((await invoices(home.lease))[12].notes).toBe("Auto-generated from lease rent");
  });

  it("a fixed amount in the bulk run: each month of back rent has its own share", async () => {
    const home = await letUnit(FIXED);
    vi.setSystemTime(new Date("2027-12-02T09:00:00.000Z"));
    const [row] = (await preview(12)).rows;
    expect([row.arrearsTotal, row.currentPeriod.amount].map((a) => Math.round(a * 100) / 100)).toEqual([5408.37, 491.63]);
    await bulk(12, { leaseId: home.lease, includeBackRent: true, includeSecurityDeposit: false });
    expect(await rents(home.lease)).toEqual([5900]);
  });

  it("a billing period of three months", async () => {
    const percent = await letUnit({ ...PERCENT, billingPeriodMonths: 3 });
    const fixed = await letUnit({ ...FIXED, billingPeriodMonths: 3 });
    for (const month of [1, 4, 7, 10]) expect((await auto(month)).body.data.createdCount).toBe(2);
    expect(await rents(percent.lease)).toEqual([1350, 1350, 1350, 1350]);
    expect(await expected(percent.lease)).toEqual([1350, 1350, 1350, 1350]);
    expect(await rents(fixed.lease)).toEqual([1475.01, 1475.01, 1475.01, 1474.97]);
    expect(total(await rents(fixed.lease))).toBe(5900);
  });

  it("a part month, billed by the calendar, takes the discount in the same proportion as its rent", async () => {
    await db().companySettings.updateMany({ where: { companyId: ids.company }, data: { billingPeriodStandard: "CALENDAR" } });
    const dates = { startDate: "2027-01-15", endDate: "2027-06-30", numberOfMonths: 6 };
    const plain = await letUnit(dates);
    const percent = await letUnit({ ...dates, ...PERCENT });
    const fixed = await letUnit({ ...dates, ...FIXED });
    const full = await expected(plain.lease);
    expect(full).toEqual(Array(6).fill(500));
    expect(await expected(percent.lease)).toEqual(full.map((r) => r * 0.9));
    expect(total(await expected(fixed.lease))).toBe(2900);
  });

  it("a change halfway touches what is not invoiced yet, and no Invoice already made", async () => {
    const home = await letUnit();
    await auto(1);
    await auto(2);
    const before = await invoices(home.lease);
    expect((await pay(before[0].id, home.unit, 500, 1)).status).toBe(201);
    expect((await editLease(home.lease, PERCENT)).status).toBe(200);
    expect((await expected(home.lease)).slice(0, 4)).toEqual([500, 500, 450, 450]);
    await auto(3);
    expect((await editLease(home.lease, { discountType: "NONE" })).status).toBe(200);
    expect((await expected(home.lease)).slice(0, 5)).toEqual([500, 500, 450, 500, 500]);
    await auto(4);
    expect(await rents(home.lease)).toEqual([500, 500, 450, 500]);
    const february = (await invoices(home.lease))[1];
    expect(february).toMatchObject({ totalAmount: 500, balance: 500, notes: before[1].notes });
    // March was charged 450: paid, nothing of it is outstanding though the lease has no discount now.
    expect((await pay((await invoices(home.lease))[2].id, home.unit, 450, 3)).status).toBe(201);
    expect((await schedules(home.lease))[2]).toMatchObject({ expectedAmount: 450, paidAmount: 450, status: "PAID" });
  });

  it("a fixed discount given halfway is spread over the months not yet invoiced: the term still comes to 5,900", async () => {
    const home = await letUnit();
    for (let month = 1; month <= 6; month++) await auto(month);
    expect((await editLease(home.lease, FIXED)).status).toBe(200);
    expect((await expected(home.lease)).slice(6), "the schedules of the months left").toEqual([...Array(5).fill(483.34), 483.3]);
    for (let month = 7; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toEqual([...Array(6).fill(500), ...Array(5).fill(483.34), 483.3]);
    expect(total(billed)).toBe(5900);
  });

  it("a term made longer spreads what is left of a fixed discount over the months not yet invoiced", async () => {
    const home = await letUnit(FIXED);
    for (let month = 1; month <= 6; month++) await auto(month);
    expect(total(await rents(home.lease))).toBe(2950.02); // 49.98 given
    expect((await editLease(home.lease, { numberOfMonths: 24, endDate: "2028-12-31" })).status).toBe(200);
    for (let month = 7; month <= 24; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toHaveLength(24);
    expect(total(billed)).toBe(11900);
    expect(billed.every((r) => r! <= 500)).toBe(true);
  });

  /** The months of 2027 the fixed discount of `lease` came off, in total: 500 less the rent of each. */
  const discounted = async (lease: string) => total((await rents(lease)).map((r) => 500 - (r ?? 0)));
  const editInvoice = async (invoiceId: string, body: Record<string, unknown>) => call((await invoicing()).updateInvoice, body, { invoiceId });

  it("what a fixed discount gave is read from the figures on the Invoice: notes cleared still leave 5,900", async () => {
    const home = await letUnit(FIXED);
    for (let month = 1; month <= 6; month++) await auto(month);
    await db().invoice.updateMany({ where: { leaseId: home.lease }, data: { notes: null } });
    for (let month = 7; month <= 12; month++) await auto(month);
    expect(total(await rents(home.lease))).toBe(5900);
  });

  it("a discount line pasted or repeated in the notes gives nothing more", async () => {
    const home = await letUnit(FIXED);
    for (let month = 1; month <= 6; month++) await auto(month);
    for (const inv of await invoices(home.lease)) await db().invoice.update({ where: { id: inv.id }, data: { notes: `${inv.notes}\n${inv.notes}\nFull rent 500.00, lease discount 90.00, rent charged 410.00.` } });
    for (let month = 7; month <= 12; month++) await auto(month);
    expect(total(await rents(home.lease))).toBe(5900);
  });

  it("a rent edited on an unpaid Invoice counts what it now charges", async () => {
    const home = await letUnit(FIXED);
    await auto(1);
    const [january] = await invoices(home.lease);
    expect((await editInvoice(january.id, { rentAmount: 450 })).status).toBe(200);
    for (let month = 2; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed[0]).toBe(450);
    expect(total(billed), "50 given in January, the other 50 over the eleven months left").toBe(5900);
  });

  it("rent put by an edit on an Invoice that billed none is written as a rent line with the period's full rent", async () => {
    const home = await letUnit({ ...FIXED, securityDeposit: 300 });
    const deposit = await byHand(home, 1, { includeRent: false, includeSecurityDeposit: true });
    expect(deposit.status, JSON.stringify(deposit.body.error)).toBe(201);
    expect(deposit.body.data).toMatchObject({ rentAmount: 0, totalAmount: 300 });
    const edited = await editInvoice(deposit.body.data.id, { includeRent: true, rentAmount: 491.67 });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    const [january] = await invoices(home.lease);
    expect([january.rentAmount, january.securityDepositAmount, total([january.totalAmount])]).toEqual([491.67, 300, 791.67]);
    expect(january.rentPeriods).toMatchObject([{ amount: 491.67, fullRent: 500, discountType: "FIXED", discountAmount: 100 }]);
    for (let month = 2; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toHaveLength(12);
    expect(total(billed), "8.33 given in January, 91.67 over the eleven months left").toBe(5900);
  });

  it("a period stretched by an edit is stamped with the full rent of the new period", async () => {
    const home = await letUnit(FIXED);
    const made = await byHand(home, 1, { rentAmount: 500 });
    expect(made.status, JSON.stringify(made.body.error)).toBe(201);
    const edited = await editInvoice(made.body.data.id, { rentPeriod: "QUARTERLY", periodEndDate: ymd(last(3)), rentAmount: 1475.01 });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    const [quarter] = await invoices(home.lease);
    expect(quarter.rentPeriods).toMatchObject([{ amount: 1475.01, fullRent: 1500, discountType: "FIXED", discountAmount: 100 }]);
    for (let month = 4; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toHaveLength(10);
    expect(total(billed), "24.99 given in the quarter, 75.01 over the nine months left").toBe(5900);
  });

  it("a month billed by an Invoice of the tenant and Unit that names no Lease counts: the term still gives the whole discount", async () => {
    const home = await letUnit(FIXED);
    const hand = await byHand(home, 1, { leaseId: undefined, rentAmount: 500 });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    expect(hand.body.data.leaseId ?? null).toBeNull();
    for (let month = 1; month <= 12; month++) await auto(month);
    const billed = [hand.body.data.rentAmount as number, ...(await rents(home.lease))];
    expect(billed).toHaveLength(12);
    expect(total(billed), "January billed at 500 by hand, the whole 100 over the eleven months the lease billed").toBe(5900);
  });

  it("days moved by an edit, the length kept: the line keeps the full rent it was billed under, whatever the lease's rent is now", async () => {
    const home = await letUnit(FIXED);
    await auto(1);
    const [january] = await invoices(home.lease);
    expect(january.rentPeriods).toMatchObject([{ amount: 491.67, fullRent: 500 }]);
    expect((await editLease(home.lease, { rentAmount: 600 })).status).toBe(200);
    const edited = await editInvoice(january.id, { periodEndDate: "2027-01-30" });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    const [moved] = await invoices(home.lease);
    expect(moved.rentPeriods).toMatchObject([{ amount: 491.67, fullRent: 500, discountType: "FIXED", discountAmount: 100 }]);
    expect((await editLease(home.lease, { rentAmount: 500 })).status).toBe(200);
    for (let month = 2; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toHaveLength(12);
    expect(total(billed), "8.33 given in January, 91.67 over the eleven months left").toBe(5900);
  });

  it("a period stretched by an edit after the lease's rent changed: the full rent it was billed under, scaled to the new length", async () => {
    const home = await letUnit(FIXED);
    const made = await byHand(home, 1, { rentAmount: 500 });
    expect(made.status, JSON.stringify(made.body.error)).toBe(201);
    expect((await editLease(home.lease, { rentAmount: 600 })).status).toBe(200);
    const edited = await editInvoice(made.body.data.id, { rentPeriod: "QUARTERLY", periodEndDate: ymd(last(3)), rentAmount: 1475.01 });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    const [quarter] = await invoices(home.lease);
    expect(quarter.rentPeriods).toMatchObject([{ amount: 1475.01, fullRent: 1500, discountType: "FIXED", discountAmount: 100 }]);
    expect((await editLease(home.lease, { rentAmount: 500 })).status).toBe(200);
    for (let month = 4; month <= 12; month++) await auto(month);
    const billed = await rents(home.lease);
    expect(billed).toHaveLength(10);
    expect(total(billed), "24.99 given in the quarter, 75.01 over the nine months left").toBe(5900);
  });

  it("an Invoice moved by an edit to another lease takes that lease's full rent and discount whole", async () => {
    const plain = await letUnit();
    const other = await letUnit({ rentAmount: 700, ...FIXED });
    const made = await byHand(plain, 1, { rentAmount: 500 });
    expect(made.status, JSON.stringify(made.body.error)).toBe(201);
    const edited = await editInvoice(made.body.data.id, { leaseId: other.lease, unitId: other.unit, rentAmount: 691.67 });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    const [january] = await invoices(other.lease);
    expect(january.rentPeriods).toMatchObject([{ amount: 691.67, fullRent: 700, discountType: "FIXED", discountAmount: 100 }]);
    for (let month = 2; month <= 12; month++) await auto(month);
    const billed = await rents(other.lease);
    expect(billed).toHaveLength(12);
    expect(total(billed), "8.33 given in January, 91.67 over the eleven months left").toBe(8300);
  });

  it("an Invoice moved to another lease counts on that lease only", async () => {
    const percent = await letUnit(PERCENT);
    const fixed = await letUnit(FIXED);
    await auto(1);
    const [januaryAt10] = await invoices(percent.lease);
    const [fixedJanuary] = await invoices(fixed.lease);
    await db().invoice.update({ where: { id: fixedJanuary.id }, data: { isDeleted: true } });
    await db().invoice.update({ where: { id: januaryAt10.id }, data: { leaseId: fixed.lease, unitId: fixed.unit } });
    for (let month = 2; month <= 12; month++) await auto(month);
    expect(await rents(fixed.lease)).toHaveLength(12);
    expect(await discounted(fixed.lease), "50 of a 10% discount and the whole fixed 100").toBe(150);
  });

  it("months billed at a percentage give nothing toward a fixed discount that follows", async () => {
    const home = await letUnit(PERCENT);
    for (let month = 1; month <= 6; month++) await auto(month);
    expect((await editLease(home.lease, FIXED)).status).toBe(200);
    for (let month = 7; month <= 12; month++) await auto(month);
    expect((await rents(home.lease)).slice(6)).toEqual([...Array(5).fill(483.34), 483.3]);
  });

  it("a percentage is rounded on each period's own rent", async () => {
    const home = await letUnit({ rentAmount: 333.33, ...PERCENT });
    expect(await expected(home.lease)).toEqual(Array(12).fill(300));
    await auto(1);
    expect(await rents(home.lease)).toEqual([300]);
  });

  it("a weekly lease with a fixed discount: each week of the term takes its share", async () => {
    const home = await letUnit({ paymentFrequency: "WEEKLY", billingPeriodMonths: null, rentAmount: 100, endDate: "2027-01-31", numberOfMonths: 1, discountType: "FIXED", discountAmount: 25 });
    const weeks = await schedules(home.lease);
    expect(weeks.map((w) => w.expectedAmount)).toEqual([95, 95, 95, 95, 95]);
  });

  it("a schedule on an Invoice is never rewritten: not by a save of the form, an edit or a schedule made again", async () => {
    const home = await letUnit(PERCENT);
    await auto(1);
    expect((await editLease(home.lease, { rentAmount: 600 })).status).toBe(200);
    expect((await expected(home.lease)).slice(0, 3), "January follows its Invoice").toEqual([450, 540, 540]);
    expect((await editLease(home.lease, { discountType: "NONE" })).status).toBe(200);
    const { regenerateSchedulesForLease } = await import("@/services/rent-schedule.service");
    for (const scope of ["unpaid", "future", "all"] as const) {
      await regenerateSchedulesForLease(home.lease, ids.company, scope);
      expect(await expected(home.lease), scope).toEqual([450, ...Array(11).fill(600)]);
    }
    expect((await schedules(home.lease))[0]).toMatchObject({ expectedAmount: 450, paidAmount: 0 });
  });

  it("a discount of the whole rent removed: its schedules are owed again", async () => {
    const home = await letUnit({ discountType: "PERCENTAGE", discountAmount: 100 });
    expect((await schedules(home.lease)).map((s) => [s.expectedAmount, s.status])).toEqual(Array(12).fill([0, "PAID"]));
    expect((await editLease(home.lease, { discountType: "NONE" })).status).toBe(200);
    expect((await schedules(home.lease)).map((s) => [s.expectedAmount, s.status])).toEqual(Array(12).fill([500, "PENDING"]));
  });

  it("a discount of the whole rent still bills the utilities: the automatic run on its own Invoice, the bulk run without a rent line", async () => {
    const home = await letUnit({ discountType: "PERCENTAGE", discountAmount: 100, securityDeposit: 300 });
    await db().utilityCharge.create({
      data: { companyId: ids.company, unitId: home.unit, leaseId: home.lease, tenantId: ids.tenant, type: "WATER", periodStart: first(1), periodEnd: last(1), amount: 12.5 },
    });
    expect((await auto(2)).body.data.createdCount, "the utilities' Invoice, no rent Invoice").toBe(1);
    const [water] = await db().invoice.findMany({ where: { leaseId: home.lease } });
    expect(water).toMatchObject({ isUtilityOnly: true, rentAmount: 0, totalAmount: 12.5 });
    expect((await bulk(2, { leaseId: home.lease, includeBackRent: true, includeSecurityDeposit: true })).status).toBe(201);
    const deposit = (await db().invoice.findMany({ where: { leaseId: home.lease, id: { not: water.id } } }))[0];
    expect(deposit).toMatchObject({ rentAmount: 0, securityDepositAmount: 300, totalAmount: 300 });
    expect(deposit.rentPeriods ?? null).toBeNull();
  });

  it("a schedule written at the full rent follows the Invoice once the discounted rent is paid", async () => {
    const home = await letUnit(PERCENT);
    await db().rentSchedule.updateMany({ where: { leaseId: home.lease }, data: { expectedAmount: 500 } });
    await auto(1);
    await pay((await invoices(home.lease))[0].id, home.unit, 450, 1);
    expect((await schedules(home.lease))[0]).toMatchObject({ expectedAmount: 450, paidAmount: 450, status: "PAID" });
  });

  it("schedules made again carry the discount", async () => {
    const home = await letUnit(PERCENT);
    await db().rentSchedule.updateMany({ where: { leaseId: home.lease }, data: { expectedAmount: 500 } });
    const { regenerateSchedulesForLease } = await import("@/services/rent-schedule.service");
    await regenerateSchedulesForLease(home.lease, ids.company, "all");
    expect(await expected(home.lease)).toEqual(Array(12).fill(450));
  });

  it("an Invoice made by hand: the form is given the discounted rent of the period it asks about", async () => {
    const home = await letUnit(FIXED);
    expect(await suggested()).toMatchObject({ rentAmount: 500, periodRentAmount: 491.67, periodFullRent: 500, periodRentDiscount: 8.33 });
    expect((await suggested({ periodStart: "2027-12-01" })).periodRentAmount).toBe(491.63);
    expect((await suggested({ periodStart: "2028-01-01" })).periodRentAmount).toBe(500);
    expect((await suggested({ periodStart: "2027-01-01", rentMonths: "3" })).periodRentAmount).toBe(1475.01);
    for (const odd of [{ periodStart: "soon" }, { rentMonths: "0" }, { rentMonths: "two" }]) expect((await suggested(odd)).periodRentAmount, JSON.stringify(odd)).toBe(491.67);

    const made = await byHand(home, 1, { rentAmount: 1475.01, rentPeriod: "QUARTERLY", notes: "Counter" }, 3);
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ rentAmount: 1475.01, totalAmount: 1475.01, notes: "Counter\nFull rent 1500.00, lease discount 24.99, rent charged 1475.01." });
    const agreed = await byHand(home, 4, { rentAmount: 400, notes: "Agreed" });
    expect(agreed.body.data, "a rent staff typed stands, and is not called a discount").toMatchObject({ rentAmount: 400, notes: "Agreed" });
  });

  it("a discount of the whole rent bills nothing, and an owner can still hand the Unit over", async () => {
    const home = await letUnit({ discountType: "PERCENTAGE", discountAmount: 100 });
    expect((await auto(1)).body.data.createdCount).toBe(0);
    expect(await expected(home.lease)).toEqual(Array(12).fill(0));
    const { ownerChangeBlockers } = await import("@/business/pm/unit-handover");
    expect((await ownerChangeBlockers(db() as never, { companyId: ids.company, unitId: home.unit, transferDate: first(3) })).unbilledBeforeTransfer).toEqual([]);
    const plain = await letUnit();
    expect((await ownerChangeBlockers(db() as never, { companyId: ids.company, unitId: plain.unit, transferDate: first(3) })).unbilledBeforeTransfer).toHaveLength(1);
  });

  it("two runs at once bill the month once", async () => {
    const home = await letUnit(PERCENT);
    vi.setSystemTime(new Date("2027-01-01T09:00:00.000Z"));
    const both = await Promise.all([bulk(1, { leaseId: home.lease, includeBackRent: false, includeSecurityDeposit: false }), auto(1)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(await rents(home.lease)).toEqual([450]);
  });

  it("a lease without a discount is billed, scheduled and shown as it always was", async () => {
    const home = await letUnit({ rentAmount: 333.33, discountType: "NONE" });
    const quarterly = await letUnit({ rentAmount: 333.33, billingPeriodMonths: 3 });
    expect(await expected(home.lease)).toEqual(Array(12).fill(333.33));
    expect(await expected(quarterly.lease)).toEqual(Array(4).fill(999.99));
    const shown = await suggested();
    expect(shown.periodRentAmount).toBe(333.33);
    expect(Object.keys(shown).filter((k) => /Full|Discount/.test(k))).toEqual([]);
    await auto(1);
    expect((await invoices(home.lease))[0]).toMatchObject({ rentAmount: 333.33, totalAmount: 333.33, notes: "Auto-generated from lease rent" });
    expect((await invoices(quarterly.lease))[0]).toMatchObject({ rentAmount: 999.99, notes: "Auto-generated from lease rent" });
    // A rent change moves every period not yet invoiced; an invoiced one follows its Invoice.
    await editLease(home.lease, { rentAmount: 400 });
    expect(await expected(home.lease)).toEqual([333.33, ...Array(11).fill(400)]);
  });

  it("refuses a fixed discount with no months to spread it over, and another type without its own amount", async () => {
    const unit = (await db().unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber: String(++unitNumber), floorNumber: 1 } })).id;
    const open = { startDate: "2027-01-01", rentAmount: 500, tenants: [{ tenantId: ids.tenant }], ...FIXED };
    const refused = await call((await leases()).createLeaseForUnit, open, { unitId: unit });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body.error)).toContain("spread over the months of the lease");

    const home = await letUnit(FIXED);
    expect((await editLease(home.lease, { numberOfMonths: null, leasePeriodMonths: null, endDate: null })).status).toBe(400);
    expect((await editLease(home.lease, { discountType: "PERCENTAGE" })).body.error).toEqual({ discountAmount: ["Enter the discount percentage"] });
    for (const discountAmount of ["", " ", true, false]) {
      expect((await editLease(home.lease, { discountAmount })).body.error, JSON.stringify(discountAmount)).toEqual({ discountAmount: ["Discount must be a number"] });
    }
    expect(await db().lease.findUnique({ where: { id: home.lease }, select: { discountType: true, discountAmount: true } })).toEqual(FIXED);
  });
}
