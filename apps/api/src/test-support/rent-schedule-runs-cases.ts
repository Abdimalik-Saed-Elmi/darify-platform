/**
 * RENT SCHEDULES AND THE INVOICING RUNS AGREE. The same cases on both engines: rent-schedule-runs.postgres.test.ts and
 * rent-schedule-runs.mongo.test.ts each give this module their real client. Every lease, Invoice and Payment is made by
 * the handler a request reaches; the figures are then read from the database.
 *
 *  - a regenerate keeps every paid, part-paid or invoiced period once, and makes only the others again;
 *  - a period billed by an Invoice of the lease's tenant on its Unit that names no Lease is billed in the schedule too;
 *  - the schedule lists the periods the runs bill, a period begun on the lease's last day included;
 *  - the runs bill a Lease where MongoDB never wrote isDeleted or isArchived;
 *  - a deposit billed by an Invoice that names no Lease is not billed again;
 *  - an Invoice that names no Lease and bills part of a period raises the Company's alarm when the run leaves it;
 *  - an Invoice made by hand for a lease meets the one that names no Lease;
 *  - a lease's discount history is its own Company's.
 *
 * Only Date is faked, so a case can stand in any month of the lease (2027).
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

export type RunsEngine = { name: "postgres" | "mongo"; prisma: PrismaClient };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Handler = (req: never, res: never) => Promise<unknown>;

const first = (month: number, year = 2027) => new Date(Date.UTC(year, month - 1, 1));
const last = (month: number, year = 2027) => new Date(Date.UTC(year, month, 0));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const total = (amounts: Array<number | null>) => Math.round(amounts.reduce<number>((s, a) => s + (a ?? 0) * 100, 0)) / 100;

export function rentScheduleRunsCases(engine: () => RunsEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let unitNumber = 100;
  let ids: { company: string; admin: string; building: string; tenant: string; account: string; method: string };

  const call = async (handler: Handler, body: unknown, params: Record<string, string> = {}, query: Record<string, string> = {}): Promise<Answer> => {
    const out: Answer = { status: 200, body: {} };
    const res = { status(s: number) { out.status = s; return res; }, json(b: Record<string, unknown>) { out.body = b; return res; } };
    await handler({ user: { id: ids.admin, companyId: ids.company, role: "ADMIN" }, body, params, query, headers: {}, get: () => undefined } as never, res as never);
    return out;
  };
  const leases = async () => (await import("@/controller/admin/lease/LeaseController")) as unknown as Record<string, Handler>;
  const invoicing = async () => (await import("@/business/pm/invoices/infrastructure/invoice-write-handlers")) as unknown as Record<string, Handler>;
  const payments = async () => (await import("@/business/pm/payments/infrastructure/payment-handlers")) as unknown as Record<string, Handler>;
  const scheduling = async () => (await import("@/controller/admin/rent/RentScheduleController")) as unknown as Record<string, Handler>;

  beforeAll(async () => {
    await Promise.all([leases(), invoicing(), payments(), scheduling()]);
  }, 120_000);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T09:00:00.000Z") });
    const tag = `${process.pid}.${++n}`;
    const p = db();
    const company = (await p.company.create({ data: { name: "Schedule Homes (invented)", phone: "+252610000000", email: `schedule.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const admin = (await p.user.create({ data: { name: "Schedule ADMIN", email: `admin.${tag}@example.test`, password: "not-a-login", role: "ADMIN", companyId: company } as never })).id;
    const building = (await p.building.create({ data: { companyId: company, name: "Schedule Heights" } })).id;
    const tenant = (await p.tenant.create({ data: { companyId: company, displayName: "Schedule Tenant" } })).id;
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: new Date("2026-01-01T00:00:00.000Z") } });
    await (await import("@/services/books/books.service")).ensureChartOfAccounts(p as never, company);
    const account = (await p.account.create({ data: { companyId: company, name: "Till", type: "MOBILE_MONEY", balance: 0, bookRef: null } })).id;
    const method = (await p.paymentMethod.create({ data: { companyId: company, name: "Cash" } })).id;
    await (await import("@/utils/company-settings")).getOrCreateCompanySettings(company);
    ids = { company, admin, building, tenant, account, method };
  }, 60_000);
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A Unit of its own, then the lease by request: a year from 1 January 2027 at 500 a month. */
  const letUnit = async (more: Record<string, unknown> = {}) => {
    const unit = (await db().unit.create({ data: { companyId: ids.company, buildingId: ids.building, unitNumber: String(++unitNumber), floorNumber: 1 } })).id;
    const body = { startDate: "2027-01-01", endDate: "2027-12-31", numberOfMonths: 12, rentAmount: 500, billingPeriodMonths: 1, status: "ACTIVE", tenants: [{ tenantId: ids.tenant }], ...more };
    const made = await call((await leases()).createLeaseForUnit, body, { unitId: unit });
    expect(made, JSON.stringify(made.body.error)).toMatchObject({ status: 201 });
    return { unit, lease: made.body.data.id as string };
  };
  const editLease = async (lease: string, body: Record<string, unknown>) => call((await leases()).updateLease, body, { leaseId: lease });
  const auto = async (month: number, dayOfMonth = 1, year = 2027) => {
    vi.setSystemTime(new Date(Date.UTC(year, month - 1, dayOfMonth, 9)));
    return call((await invoicing()).autoGenerateInvoices, {});
  };
  const bulk = async (month: number, selection: Record<string, unknown>, year = 2027) =>
    call((await invoicing()).bulkInvoiceGenerate, { periodStart: ymd(first(month, year)), periodEnd: ymd(last(month, year)), selections: [selection] });
  const preview = async (month: number) => (await import("@/services/financial/bulk-invoice-generate.service")).getBulkInvoicePreview(ids.company, first(month), last(month));
  const byHand = async (let_: { unit: string; lease: string }, month: number, more: Record<string, unknown>) =>
    call((await invoicing()).createInvoice, {
      tenantId: ids.tenant, unitId: let_.unit, leaseId: let_.lease, includeRent: true, rentPeriod: "MONTHLY", dueDate: ymd(first(month)),
      periodStartDate: ymd(first(month)), periodEndDate: ymd(last(month)), ...more,
    });
  const pay = async (invoiceId: string, unit: string, amount: number, month: number) =>
    call((await payments()).createPayment, { invoiceId, tenantId: ids.tenant, unitId: unit, amount, paymentMethodId: ids.method, accountId: ids.account, paymentMonth: ymd(first(month)).slice(0, 7), paidAt: new Date().toISOString() });
  const regenerate = async (lease: string, scope: string) => call((await scheduling()).regenerateSchedules, { scope }, { leaseId: lease });

  const invoices = (lease: string) => db().invoice.findMany({ where: { leaseId: lease, isDeleted: false, status: { not: "CANCELLED" } }, orderBy: { periodStartDate: "asc" } });
  const schedules = (lease: string) => db().rentSchedule.findMany({ where: { leaseId: lease, isDeleted: false }, orderBy: { periodStartDate: "asc" } });
  const months = async (lease: string) => (await schedules(lease)).map((s) => ymd(s.periodStartDate).slice(0, 7));
  const row = (s: { periodStartDate: Date; expectedAmount: number; paidAmount: number; status: string }) => [ymd(s.periodStartDate), s.expectedAmount, s.paidAmount, s.status];

  for (const scope of ["unpaid", "future", "all"]) {
    it(`a regenerate (${scope}) keeps each paid, part-paid or invoiced month once, and makes the rest from the lease as it is now`, async () => {
      const home = await letUnit();
      expect((await auto(1)).body.data.createdCount).toBe(1);
      expect((await auto(2)).body.data.createdCount).toBe(1);
      const [january, february] = await invoices(home.lease);
      expect((await pay(january.id, home.unit, 500, 2)).status).toBe(201);
      expect((await pay(february.id, home.unit, 200, 2)).status).toBe(201);
      // The lease is corrected to start on the 5th, at a new rent: March on is billed from the 5th at 600.
      const edited = await editLease(home.lease, { startDate: "2027-01-05", rentAmount: 600 });
      expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
      vi.setSystemTime(new Date("2027-02-10T09:00:00.000Z"));

      const answer = await regenerate(home.lease, scope);
      expect(answer.status, JSON.stringify(answer.body.error)).toBe(200);
      const after = await schedules(home.lease);
      const shown = await months(home.lease);
      expect(shown, "each month once").toEqual([...new Set(shown)]);
      expect(shown).toHaveLength(12);
      expect(after.slice(0, 3).map(row)).toEqual([
        ["2027-01-01", 500, 500, "PAID"],
        ["2027-02-01", 500, 200, "PARTIALLY_PAID"],
        ["2027-03-05", 600, 0, "PENDING"],
      ]);
      expect(after.slice(2).map((s) => s.expectedAmount)).toEqual(Array(10).fill(600));
      expect(total(after.map((s) => s.expectedAmount)), "500 + 500 billed, ten months at 600").toBe(7000);
      expect(total(after.map((s) => s.paidAmount))).toBe(700);
    });
  }

  it("a month billed by an Invoice of the tenant and Unit that names no Lease is paid in the schedule when that Invoice is paid", async () => {
    const home = await letUnit();
    const hand = await byHand(home, 1, { leaseId: undefined, rentAmount: 500 });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    expect(hand.body.data.leaseId ?? null).toBeNull();
    vi.setSystemTime(new Date("2027-02-02T09:00:00.000Z"));
    expect((await pay(hand.body.data.id, home.unit, 500, 1)).status).toBe(201);
    const [january] = await schedules(home.lease);
    expect(row(january)).toEqual(["2027-01-01", 500, 500, "PAID"]);
    const listed = await call((await scheduling()).listSchedulesForLease, {}, { leaseId: home.lease });
    expect(listed.body.data[0].invoice).toMatchObject({ id: hand.body.data.id, status: "PAID", balance: 0 });
    expect(listed.body.data[1].invoice).toBeNull();
  });

  it("the schedule lists the periods the runs bill: a lease that ends on the same day a year later has a thirteenth, at full rent", async () => {
    const home = await letUnit({ endDate: "2028-01-01", discountType: "FIXED", discountAmount: 100 });
    const scheduled = (await schedules(home.lease)).map((s) => [ymd(s.periodStartDate), s.expectedAmount]);
    expect(scheduled).toHaveLength(13);
    for (let month = 1; month <= 13; month++) {
      const year = month === 13 ? 2028 : 2027;
      vi.setSystemTime(new Date(Date.UTC(year, (month - 1) % 12, 2, 9)));
      const billed = await bulk(((month - 1) % 12) + 1, { leaseId: home.lease, includeBackRent: false, includeSecurityDeposit: false }, year);
      expect(billed.body.data?.createdCount, `month ${month}`).toBe(1);
    }
    vi.setSystemTime(new Date("2028-02-02T09:00:00.000Z"));
    expect((await bulk(2, { leaseId: home.lease, includeBackRent: false, includeSecurityDeposit: false }, 2028)).body.data?.createdCount ?? 0, "after the lease").toBe(0);
    const billed = (await invoices(home.lease)).map((i) => [ymd(i.periodStartDate), i.rentAmount]);
    expect(billed).toEqual(scheduled);
    expect(total(billed.slice(0, 12).map(([, r]) => r as number))).toBe(5900);
    expect(billed[12]).toEqual(["2028-01-01", 500]);
  });

  it("the schedule lists the periods the runs bill: a lease from the 15th to the 15th, billed on the 15th", async () => {
    const home = await letUnit({ startDate: "2027-01-15", endDate: "2028-01-15" });
    const scheduled = (await schedules(home.lease)).map((s) => [ymd(s.periodStartDate), s.expectedAmount]);
    for (let month = 1; month <= 13; month++) await auto(((month - 1) % 12) + 1, 15, month === 13 ? 2028 : 2027);
    expect((await auto(2, 15, 2028)).body.data.createdCount, "after the lease").toBe(0);
    const billed = (await invoices(home.lease)).map((i) => [ymd(i.periodStartDate), i.rentAmount]);
    expect(billed).toHaveLength(13);
    expect(billed).toEqual(scheduled);
  });

  it("the runs bill a Lease where isDeleted and isArchived were never written", async () => {
    const home = await letUnit();
    const other = await letUnit();
    if (engine().name === "mongo") {
      // As a document written before the fields existed: neither key is there.
      for (const id of [home.lease, other.lease]) {
        const done = await db().$runCommandRaw({ update: "Lease", updates: [{ q: { _id: { $oid: id } }, u: { $unset: { isDeleted: "", isArchived: "" } } }] });
        expect(done).toMatchObject({ n: 1, nModified: 1 });
      }
    }
    expect((await auto(1)).body.data.createdCount).toBe(2);
    vi.setSystemTime(new Date("2027-02-02T09:00:00.000Z"));
    expect((await preview(2)).rows.map((r) => r.leaseId).sort()).toEqual([home.lease, other.lease].sort());
    expect((await bulk(2, { leaseId: other.lease, includeBackRent: false, includeSecurityDeposit: false })).body.data.createdCount).toBe(1);
    expect((await invoices(home.lease)).map((i) => i.rentAmount)).toEqual([500]);
    expect((await invoices(other.lease)).map((i) => i.rentAmount)).toEqual([500, 500]);
  });

  it("a deposit billed by an Invoice of the tenant and Unit that names no Lease is not billed again by the bulk run", async () => {
    const home = await letUnit({ securityDeposit: 300 });
    // Recorded with no lease (as an Invoice from before the lease was linked): the deposit of 300, for January.
    await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: home.unit, buildingId: ids.building, invoiceNumber: `DEP-${n}`, totalAmount: 300, rentAmount: 0,
        securityDepositAmount: 300, includesSecurityDeposit: true, paidAmount: 0, balance: 300, status: "PENDING", dueDate: first(1), periodStartDate: first(1), periodEndDate: last(1),
      } as never,
    });
    vi.setSystemTime(new Date("2027-01-02T09:00:00.000Z"));
    const [shown] = (await preview(1)).rows;
    expect(shown).toMatchObject({ securityDeposit: 300, securityDepositCovered: true, depositStatus: "INVOICED" });
    expect((await bulk(1, { leaseId: home.lease, includeBackRent: false, includeSecurityDeposit: true })).status).toBe(201);
    const [january] = await invoices(home.lease);
    expect(january).toMatchObject({ rentAmount: 500, securityDepositAmount: null, includesSecurityDeposit: false, totalAmount: 500 });
    const byHandAgain = await byHand(home, 2, { includeRent: false, includeSecurityDeposit: true });
    expect(byHandAgain).toMatchObject({ status: 400, body: { error: "Security deposit has already been invoiced for this lease (paid or still open)" } });
  });

  it("the automatic run leaves a period part billed by an Invoice that names no Lease, and raises the Company's alarm once", async () => {
    const home = await letUnit();
    const hand = await byHand(home, 1, { leaseId: undefined, rentAmount: 250, periodEndDate: "2027-01-15" });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    expect((await auto(1)).body.data.createdCount).toBe(0);
    expect((await auto(1)).body.data.createdCount).toBe(0);
    const raised = await db().postingFailure.findMany({ where: { companyId: ids.company } });
    expect(raised.map((r) => [r.operation, r.sourceType, r.sourceId, r.errorName, r.errorMessage])).toEqual([
      [
        "RENT_PERIOD_PART_BILLED", "LEASE", `${home.lease}:2027-01-01`, "PART_PERIOD_BILLED",
        `Invoice ${hand.body.data.invoiceNumber} names no lease and bills 250.00 of rent for 2027-01-01 to 2027-01-15; the lease's rent for ` +
          "2027-01-01 to 2027-01-31 is 500.00. The automatic run billed nothing more for this period.",
      ],
    ]);
    const { listCompanyAlarms } = await import("@/services/alarms/alarm-feed.service");
    expect((await listCompanyAlarms({ companyId: ids.company })).unseen).toBe(1);
    // A whole month billed by hand at the lease's rent is no alarm.
    const whole = await letUnit();
    expect((await byHand(whole, 2, { leaseId: undefined, rentAmount: 500 })).status).toBe(201);
    expect((await auto(2)).body.data.createdCount).toBe(1);
    expect(await db().postingFailure.count({ where: { companyId: ids.company } })).toBe(1);
  });

  it("an Invoice made by hand for the lease meets the one of its tenant and Unit that names no Lease", async () => {
    const home = await letUnit();
    const unlinked = await byHand(home, 1, { leaseId: undefined, rentAmount: 500 });
    expect(unlinked.status).toBe(201);
    const linked = await byHand(home, 1, { rentAmount: 500 });
    expect(linked).toMatchObject({ status: 409, body: { error: `An invoice for this billing period already exists (${unlinked.body.data.invoiceNumber}).` } });
    expect(await invoices(home.lease)).toEqual([]);
  });

  it("a lease's discount history reads its own Company's lease and Invoices only", async () => {
    const home = await letUnit({ discountType: "FIXED", discountAmount: 100 });
    await auto(1);
    const { leaseDiscountHistory } = await import("@/services/financial/lease-discount-history");
    const own = await leaseDiscountHistory({ id: home.lease, companyId: ids.company, discountType: "FIXED", discountAmount: 100 }, db());
    expect(own.map((h) => h.discount)).toEqual([8.33]);
    expect(await leaseDiscountHistory({ id: home.lease, companyId: ids.admin, discountType: "FIXED", discountAmount: 100 }, db())).toEqual([]);
  });

  /** The next lease of the same tenant on the same Unit, by request, once the first is marked renewed. */
  const letAgain = async (unit: string, before: string, body: Record<string, unknown>) => {
    await db().lease.update({ where: { id: before }, data: { status: "RENEWED" } });
    const made = await call((await leases()).createLeaseForUnit, { rentAmount: 500, billingPeriodMonths: 1, status: "ACTIVE", tenants: [{ tenantId: ids.tenant }], ...body }, { unitId: unit });
    expect(made, JSON.stringify(made.body.error)).toMatchObject({ status: 201 });
    return made.body.data.id as string;
  };
  const alarms = () => db().postingFailure.findMany({ where: { companyId: ids.company }, orderBy: { createdAt: "asc" } });

  it("a regenerate (future) of a weekly lease keeps each past-due week and makes every other week again, each once", async () => {
    const home = await letUnit();
    // A weekly lease without months (as older leases are stored): 100 a week, Monday to Sunday.
    await db().lease.update({ where: { id: home.lease }, data: { paymentFrequency: "WEEKLY", billingPeriodMonths: null, rentAmount: 100 } });
    expect((await regenerate(home.lease, "all")).status).toBe(200);
    const weekly = await schedules(home.lease);
    expect(weekly).toHaveLength(53);
    expect(total(weekly.map((s) => s.expectedAmount))).toBe(5300);

    // On 20 January the weeks due from 1, 4, 11 and 18 January are past due and unbilled: a future regenerate keeps them.
    vi.setSystemTime(new Date("2027-01-20T09:00:00.000Z"));
    const answer = await regenerate(home.lease, "future");
    expect(answer.status, JSON.stringify(answer.body.error)).toBe(200);
    const after = await schedules(home.lease);
    const starts = after.map((s) => s.periodStartDate.getTime());
    expect(starts, "each week once").toEqual([...new Set(starts)]);
    expect(starts).toEqual(weekly.map((s) => s.periodStartDate.getTime()));
    expect(after).toHaveLength(53);
    expect(total(after.map((s) => s.expectedAmount))).toBe(5300);
  });

  /** A weekly lease without months (as older leases are stored), 100 a week from Monday to Sunday, its schedule made again. */
  const letWeekly = async () => {
    const home = await letUnit();
    await db().lease.update({ where: { id: home.lease }, data: { paymentFrequency: "WEEKLY", billingPeriodMonths: null, rentAmount: 100 } });
    expect((await regenerate(home.lease, "all")).status).toBe(200);
    return home;
  };
  const paidWeeks = async (lease: string) => (await schedules(lease)).filter((s) => s.paidAmount > 0).map((s) => [ymd(s.periodStartDate), s.paidAmount, s.status]);
  const billedWeeks = async (lease: string) =>
    (((await call((await scheduling()).listSchedulesForLease, {}, { leaseId: lease })).body.data as Array<{ periodStartDate: string | Date; invoice: { invoiceNumber: string } | null }>) ?? [])
      .filter((r) => r.invoice)
      .map((r) => [ymd(new Date(r.periodStartDate)), r.invoice!.invoiceNumber]);

  it("a payment on a weekly lease's Invoice pays its own week only, and each week shows its own Invoice", async () => {
    const home = await letWeekly();
    for (const day of [4, 11, 18]) expect((await auto(1, day)).body.data.createdCount).toBe(1);
    const billed = await invoices(home.lease);
    expect(billed.map((i) => [ymd(i.periodStartDate), i.rentAmount])).toEqual([["2027-01-04", 100], ["2027-01-11", 100], ["2027-01-18", 100]]);
    // The middle one, then the newest.
    expect((await pay(billed[1].id, home.unit, 100, 1)).status).toBe(201);
    expect(await paidWeeks(home.lease)).toEqual([["2027-01-11", 100, "PAID"]]);
    expect((await pay(billed[2].id, home.unit, 40, 1)).status).toBe(201);
    expect(await paidWeeks(home.lease)).toEqual([["2027-01-11", 100, "PAID"], ["2027-01-18", 40, "PARTIALLY_PAID"]]);
    expect(await billedWeeks(home.lease)).toEqual(billed.map((i) => [ymd(i.periodStartDate), i.invoiceNumber]));
  });

  it("a new rent on a weekly lease reaches every week not yet invoiced, also in a month with an Invoice", async () => {
    const home = await letWeekly();
    expect((await auto(1, 4)).body.data.createdCount).toBe(1);
    expect((await editLease(home.lease, { rentAmount: 120 })).status).toBe(200);
    const january = (await schedules(home.lease)).filter((s) => ymd(s.periodStartDate) >= "2027-01-04" && ymd(s.periodStartDate) < "2027-02-01");
    expect(january.map((s) => [ymd(s.periodStartDate), s.expectedAmount])).toEqual([["2027-01-04", 100], ["2027-01-11", 120], ["2027-01-18", 120], ["2027-01-25", 120]]);
  });

  it("one line by hand over several weeks of a weekly lease holds each of them, and what is paid fills them oldest first", async () => {
    const home = await letWeekly();
    const hand = await byHand(home, 1, { rentAmount: 500, rentPeriod: "WEEKLY" });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    const weeks = ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"];
    expect((await billedWeeks(home.lease)).map(([start]) => start)).toEqual(weeks);
    expect((await pay(hand.body.data.id, home.unit, 250, 1)).status).toBe(201);
    expect((await paidWeeks(home.lease)).map(([start, paid]) => [start, paid])).toEqual([[weeks[0], 100], [weeks[1], 100], [weeks[2], 50]]);
    expect((await pay(hand.body.data.id, home.unit, 250, 1)).status).toBe(201);
    expect((await paidWeeks(home.lease)).map(([start, paid]) => [start, paid])).toEqual(weeks.map((w) => [w, 100]));
    // A regenerate keeps each of them, once.
    expect((await regenerate(home.lease, "all")).status).toBe(200);
    expect(await schedules(home.lease)).toHaveLength(53);
  });

  it("two Invoices that name no Lease and together bill the whole period raise no alarm", async () => {
    const home = await letUnit();
    expect((await byHand(home, 1, { leaseId: undefined, rentAmount: 250, periodEndDate: "2027-01-15" })).status).toBe(201);
    const second = await byHand(home, 1, { leaseId: undefined, rentAmount: 250, periodStartDate: "2027-01-16", dueDate: "2027-01-16" });
    expect(second.status, JSON.stringify(second.body.error)).toBe(201);
    expect((await auto(1)).body.data.createdCount).toBe(0);
    expect(await alarms()).toEqual([]);
    expect(total((await db().invoice.findMany({ where: { companyId: ids.company, unitId: home.unit } })).map((i) => i.rentAmount))).toBe(500);
  });

  it("two Invoices that name no Lease and together bill part of the period raise one alarm naming both", async () => {
    const home = await letUnit();
    const a = await byHand(home, 1, { leaseId: undefined, rentAmount: 100, periodEndDate: "2027-01-10" });
    const b = await byHand(home, 1, { leaseId: undefined, rentAmount: 150, periodStartDate: "2027-01-11", periodEndDate: "2027-01-20", dueDate: "2027-01-11" });
    expect([a.status, b.status]).toEqual([201, 201]);
    // Four runs at once: one alarm.
    const runs = await Promise.all([auto(1), auto(1), auto(1), auto(1)]);
    expect(runs.map((r) => r.body.data.createdCount)).toEqual([0, 0, 0, 0]);
    const raised = await alarms();
    expect(raised.map((r) => [r.operation, r.sourceType, r.sourceId, r.errorName, r.errorMessage])).toEqual([
      [
        "RENT_PERIOD_PART_BILLED", "LEASE", `${home.lease}:2027-01-01`, "PART_PERIOD_BILLED",
        `Invoices ${a.body.data.invoiceNumber}, ${b.body.data.invoiceNumber} name no lease and bill 250.00 of rent for ` +
          "2027-01-01 to 2027-01-10, 2027-01-11 to 2027-01-20; the lease's rent for 2027-01-01 to 2027-01-31 is 500.00. " +
          "The automatic run billed nothing more for this period.",
      ],
    ]);
    const { listCompanyAlarms } = await import("@/services/alarms/alarm-feed.service");
    const feed = await listCompanyAlarms({ companyId: ids.company });
    expect(feed.rows.map((r) => r.what)).toEqual(["Rent period billed in part by hand"]);
  });

  it("one line by hand across two months at one month's rent bills the first; the second, billed by nobody, raises the alarm", async () => {
    const home = await letUnit();
    const hand = await byHand(home, 1, { leaseId: undefined, rentAmount: 500, periodStartDate: "2027-01-15", periodEndDate: "2027-02-14", dueDate: "2027-01-15" });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    expect((await auto(1, 20)).body.data.createdCount).toBe(0);
    expect(await alarms(), "January's 500 is billed").toEqual([]);
    expect((await auto(2)).body.data.createdCount).toBe(0);
    expect((await alarms()).map((r) => [r.sourceId, r.errorName, r.errorMessage])).toEqual([
      [
        `${home.lease}:2027-02-01`, "PART_PERIOD_BILLED",
        `Invoice ${hand.body.data.invoiceNumber} names no lease and bills 500.00 of rent for 2027-01-15 to 2027-02-14, of which 0.00 is left for ` +
          "this period after the periods before it; the lease's rent for 2027-02-01 to 2027-02-28 is 500.00. The automatic run billed nothing more for this period.",
      ],
    ]);
  });

  it("one line by hand that bills two whole months raises no alarm, also when the rent goes up in between", async () => {
    const home = await letUnit();
    expect((await byHand(home, 1, { leaseId: undefined, rentAmount: 1000, periodEndDate: "2027-02-28" })).status).toBe(201);
    const raised = await letUnit({ rentAmount: 400 });
    expect((await byHand(raised, 1, { leaseId: undefined, rentAmount: 900, periodEndDate: "2027-02-28" })).status).toBe(201);
    expect((await auto(1)).body.data.createdCount).toBe(0);
    vi.setSystemTime(new Date("2027-02-01T08:00:00.000Z"));
    expect((await editLease(raised.lease, { rentAmount: 500 })).status).toBe(200);
    expect((await auto(2)).body.data.createdCount).toBe(0);
    expect((await alarms()).map((r) => r.errorMessage)).toEqual([]);
  });

  it("a line by hand across two months counts for the second when the lease's own Invoice bills the first", async () => {
    const home = await letUnit();
    expect((await auto(1)).body.data.createdCount).toBe(1);
    const [january] = await invoices(home.lease);
    await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: home.unit, buildingId: ids.building, invoiceNumber: `HAND-${n}`, totalAmount: 500, rentAmount: 500,
        paidAmount: 0, balance: 500, status: "PENDING", dueDate: january.dueDate, periodStartDate: new Date("2027-01-15T00:00:00.000Z"), periodEndDate: new Date("2027-02-14T00:00:00.000Z"),
      } as never,
    });
    expect((await auto(2)).body.data.createdCount).toBe(0);
    expect((await alarms()).map((r) => r.errorMessage)).toEqual([]);
  });

  it("an Invoice that names no Lease counts for the lease whose term it bills, not for the next lease of the same tenant and Unit", async () => {
    const home = await letUnit({ endDate: "2027-07-10", numberOfMonths: undefined });
    const next = await letAgain(home.unit, home.lease, { startDate: "2027-07-11", endDate: "2027-12-31" });
    // The first lease's last days, billed by hand with no lease named, and paid.
    const hand = await byHand(home, 7, { leaseId: undefined, rentAmount: 500, periodEndDate: "2027-07-10" });
    expect(hand.status, JSON.stringify(hand.body.error)).toBe(201);
    vi.setSystemTime(new Date("2027-07-12T09:00:00.000Z"));
    expect((await pay(hand.body.data.id, home.unit, 500, 7)).status).toBe(201);

    const july = (await schedules(home.lease)).at(-1)!;
    expect(row(july)).toEqual(["2027-07-01", july.expectedAmount, 500, "PAID"]);
    const [nextJuly] = await schedules(next);
    expect(row(nextJuly)).toEqual(["2027-07-11", 500, 0, "OVERDUE"]);
    const listed = await call((await scheduling()).listSchedulesForLease, {}, { leaseId: next });
    expect(listed.body.data[0].invoice).toBeNull();
    // The runs agree: the next lease's July is billed, at its rent.
    expect((await auto(7, 12)).body.data.createdCount).toBe(1);
    expect((await invoices(next)).map((i) => [ymd(i.periodStartDate), ymd(i.periodEndDate), i.rentAmount])).toEqual([["2027-07-11", "2027-08-10", 500]]);
    expect(await alarms()).toEqual([]);
  });

  it("a fixed discount counts what the lease's own Invoices gave, after its start date is moved later", async () => {
    const home = await letUnit({ discountType: "FIXED", discountAmount: 100 });
    await auto(1);
    await auto(2);
    expect((await invoices(home.lease)).map((i) => i.rentAmount)).toEqual([491.67, 491.67]);
    // The lease is corrected to run from February to January: January's Invoice stays the lease's own.
    vi.setSystemTime(new Date("2027-02-10T09:00:00.000Z"));
    const edited = await editLease(home.lease, { startDate: "2027-02-01", endDate: "2028-01-31", numberOfMonths: 12 });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    // 16.66 given, 83.34 left over the eleven months from March: 7.57 each, the last 7.64.
    expect((await auto(3)).body.data.createdCount).toBe(1);
    for (let month = 4; month <= 13; month++) await auto(((month - 1) % 12) + 1, 1, month === 13 ? 2028 : 2027);
    const billed = await invoices(home.lease);
    const got = billed.map((i) => [ymd(i.periodStartDate), i.rentAmount]);
    expect(got, JSON.stringify(got)).toEqual([
      ["2027-01-01", 491.67], ["2027-02-01", 491.67], ["2027-03-01", 492.43], ["2027-04-01", 492.43], ["2027-05-01", 492.43], ["2027-06-01", 492.43],
      ["2027-07-01", 492.43], ["2027-08-01", 492.43], ["2027-09-01", 492.43], ["2027-10-01", 492.43], ["2027-11-01", 492.43], ["2027-12-01", 492.43],
      ["2028-01-01", 492.36],
    ]);
    expect(total(billed.map((i) => i.rentAmount)), "13 months at 500, less the lease's discount of 100").toBe(6400);
  });

  it("a deposit billed by an Invoice that names no Lease and ends on the next lease's first day is the first lease's only", async () => {
    const home = await letUnit({ securityDeposit: 300 });
    const next = await letAgain(home.unit, home.lease, { startDate: "2028-01-01", endDate: "2028-12-31", securityDeposit: 300 });
    await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: home.unit, buildingId: ids.building, invoiceNumber: `DEP-${n}`, totalAmount: 300, rentAmount: 0,
        securityDepositAmount: 300, includesSecurityDeposit: true, paidAmount: 0, balance: 300, status: "PENDING", dueDate: first(12), periodStartDate: first(12), periodEndDate: first(1, 2028),
      } as never,
    });
    const { isSecurityDepositCovered } = await import("@/services/financial/security-deposit-invoice.service");
    expect(await isSecurityDepositCovered(ids.company, home.lease)).toBe(true);
    expect(await isSecurityDepositCovered(ids.company, next)).toBe(false);
    // The same day stored as the Company's midnight (Mogadishu, 21:00Z the evening before) answers the same.
    await db().lease.update({ where: { id: next }, data: { startDate: new Date("2027-12-31T21:00:00.000Z") } });
    expect(await isSecurityDepositCovered(ids.company, next)).toBe(false);
  });

  it("a deposit billed by an Invoice that names no Lease and ends on the first day of a tenant's only lease is that lease's", async () => {
    const home = await letUnit({ securityDeposit: 300 });
    await db().invoice.create({
      data: {
        companyId: ids.company, tenantId: ids.tenant, unitId: home.unit, buildingId: ids.building, invoiceNumber: `DEP-${n}`, totalAmount: 300, rentAmount: 0,
        securityDepositAmount: 300, includesSecurityDeposit: true, paidAmount: 0, balance: 300, status: "PENDING", dueDate: first(1),
        periodStartDate: new Date("2026-12-20T00:00:00.000Z"), periodEndDate: first(1),
      } as never,
    });
    const { isSecurityDepositCovered } = await import("@/services/financial/security-deposit-invoice.service");
    expect(await isSecurityDepositCovered(ids.company, home.lease)).toBe(true);

    // An earlier lease that ran, archived since, takes the Invoice; one that was cancelled does not.
    const next = await letAgain(home.unit, home.lease, { startDate: "2028-01-01", endDate: "2028-12-31", securityDeposit: 300 });
    await db().lease.update({ where: { id: home.lease }, data: { startDate: new Date("2026-12-01T00:00:00.000Z"), endDate: new Date("2026-12-31T00:00:00.000Z"), isArchived: true } });
    await db().lease.update({ where: { id: next }, data: { startDate: first(1) } });
    expect(await isSecurityDepositCovered(ids.company, next)).toBe(false);
    await db().lease.update({ where: { id: home.lease }, data: { status: "CANCELLED" } });
    expect(await isSecurityDepositCovered(ids.company, next)).toBe(true);
  });
}
