/**
 * Golden-master harness: what is exercised after the demo seed, and what is recorded.
 *
 * Everything here goes through the real Express handlers, called in-process with a
 * request/response double (auth, sanitising and rate-limit middleware are NOT run). The recorded
 * value of each call is the HTTP status plus the JSON body the endpoint sends (ADR-018 freezes it).
 *
 * The frozen clock (controls.ts) puts "today" at 2025-03-18 09:00 UTC, so the demo history is
 * Dec 2024 – Feb 2025 and March 2025 is the open month that the scenario invoices and collects.
 * The harness chooses its own call order (by Building name, then Unit number); that ordering is
 * the script's, not the code's, so it is not a mask.
 */
import type { Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { desc, type SortRule } from "./canonical";
import type { NetworkGuard } from "./controls";

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
export type Call = { status: number; body: unknown };
export type Output = {
  file: string;
  endpoint: string;
  screen: string;
  value: unknown;
  sorts?: SortRule[];
};

const PERIOD = { start: "2025-03-01", end: "2025-03-31" } as const;

/** Register entry R3: GET /invoices orders only by invoiceDate; bulk/auto invoices share one. */
const INVOICE_LIST_SORT: SortRule = {
  register: "R3",
  path: "body.data",
  describe:
    "GET /invoices sorts by invoiceDate desc only (InvoiceController.ts:255). Asserted; rows tying on invoiceDate are ordered by Building name, Unit number, periodStartDate",
  primary: (el) => desc((el as { invoiceDate: string }).invoiceDate),
  tie: (el) => {
    const i = el as { unit?: { unitNumber?: string; building?: { name?: string } }; periodStartDate: string };
    return [i.unit?.building?.name ?? "", (i.unit?.unitNumber ?? "").padStart(8, " "), i.periodStartDate].join("|");
  },
};

/** Register entry R4: the owner statement's Ownerships are ordered by startDate only. */
const OWNERSHIPS_SORT: SortRule = {
  register: "R4",
  path: "*.body.data.ownerships",
  describe:
    "GET /owners/:ownerId/ledger orders Ownerships by startDate desc only (OwnerFinanceController.ts:225). Asserted; ties are ordered by Building name, Unit number",
  primary: (el) => desc((el as { startDate: string }).startDate),
  tie: (el) => {
    const o = el as { unit: { unitNumber: string; building: { name: string } } };
    return [o.unit.building.name, o.unit.unitNumber.padStart(8, " ")].join("|");
  },
};

export async function runScenario(db: PrismaClient, log: (m: string) => void, net?: NetworkGuard): Promise<Output[]> {
  void net; // scripted provider replies (control C5) are used by the WaafiPay steps
  const [{ DEMO_ADMIN_EMAIL, DEMO_COMPANY_EMAIL }, invoiceCtl, paymentCtl, ownerCtl, accountingCtl] = await Promise.all([
    import("../../src/prisma/demo-company"),
    import("../../src/controller/admin/financial/InvoiceController"),
    import("../../src/controller/admin/financial/PaymentController"),
    import("../../src/controller/admin/owner/OwnerFinanceController"),
    import("../../src/controller/admin/accounting/AccountingController"),
  ]);
  const [ownershipCtl, feeCtl, ownerProfileCtl, ownerAdminCtl, unitCompanyCtl, assignmentCtl, leaseCtl, ownerInvoiceCtl] = await Promise.all([
    import("../../src/controller/admin/unit/OwnershipController"),
    import("../../src/controller/admin/owner/UnitFeeSettingsController"),
    import("../../src/controller/admin/owner/OwnerProfileController"),
    import("../../src/controller/admin/owner/OwnerController"),
    import("../../src/controller/admin/unit/UnitCompanyController"),
    import("../../src/controller/admin/owner/UnitAssignmentController"),
    import("../../src/controller/admin/lease/LeaseController"),
    import("../../src/controller/admin/financial/OwnerInvoiceController"),
  ]);

  const company = await db.company.findFirstOrThrow({ where: { email: DEMO_COMPANY_EMAIL } });
  const admin = await db.user.findFirstOrThrow({ where: { email: DEMO_ADMIN_EMAIL } });
  const user = { id: admin.id, companyId: company.id, role: "ADMIN", email: admin.email };

  const call = async (handler: Handler, input: { params?: object; query?: object; body?: unknown } = {}): Promise<Call> => {
    let status = 200;
    let body: unknown = undefined;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(payload: unknown) {
        body = JSON.parse(JSON.stringify(payload ?? null)); // exactly what goes on the wire
        return res;
      },
      send(payload: unknown) {
        body = payload;
        return res;
      },
      setHeader() {
        return res;
      },
    };
    const req = {
      params: input.params ?? {},
      query: input.query ?? {},
      body: input.body ?? {},
      user,
      headers: {},
      ip: "127.0.0.1",
      // A real request always has a socket; createAuditLogger reads its address. Without these the
      // audit row of a cancel or an Owner Invoice action was silently lost (revision 2 did that).
      socket: { remoteAddress: "127.0.0.1" },
      connection: { remoteAddress: "127.0.0.1" },
      get: (h: string) => (h.toLowerCase() === "user-agent" ? "golden-master" : undefined),
    };
    await handler(req as unknown as Request, res as unknown as Response);
    return { status, body };
  };
  const ok = (c: Call, what: string) => {
    if (c.status >= 300) throw new Error(`${what} failed: ${c.status} ${JSON.stringify(c.body)}`);
    return c;
  };

  const outputs: Output[] = [];
  const unitKey = (u: { unitNumber: string; building: { name: string } }) => `${u.building.name}|${u.unitNumber}`;

  // ================================================================ 0. set-up through handlers
  // Changes of Owner, fee variety and Management Charge rate variety, each through the endpoint a
  // user would use, so Phase 0 backfills meet these states (ledger review section 5, items 3-5).
  log("  set-up: changes of Owner, fee settings, Management Charge rates");
  const unitByKey = new Map(
    (await db.unit.findMany({ where: { companyId: company.id }, include: { building: { select: { name: true } } } })).map((u) => [unitKey(u), u]),
  );
  const unitId = (k: string) => {
    const u = unitByKey.get(k);
    if (!u) throw new Error(`no unit ${k}`);
    return u.id;
  };
  const ownerByEmail = new Map(
    (await db.user.findMany({ where: { companyId: company.id, role: "PROPERTY_OWNER" } })).map((o) => [o.email.split(".")[0], o.id]),
  );
  const ownerId = (first: string) => ownerByEmail.get(first)!;
  const setup: Array<{ step: string; intent: string; endpoint: string; params: object; request: unknown; response: Call }> = [];
  const act = async (name: string, intent: string, endpoint: string, handler: Handler, params: object, body: unknown) => {
    const response = ok(await call(handler, { params, body }), `${name} ${intent}`);
    setup.push({ step: name, intent, endpoint, params, request: body, response });
  };
  const OWNERSHIPS = "POST /api/v1/admin/units/:unitId/ownerships";
  const SERVICE_CHARGE = "PUT /api/v1/admin/owners/:ownerId/units/:unitId/service-charge";
  await act("S01", "change of Owner on Hodan Towers 201: Khadija from 1 Feb (Abdirahman ends); February is unpaid", OWNERSHIPS,
    ownershipCtl.createOwnershipForUnit as Handler, { unitId: unitId("Hodan Towers|201") }, { ownerId: ownerId("khadija"), startDate: "2025-02-01" });
  await act("S02", "change of Owner on Bakara Plaza G02: Fadumo from 1 Feb (Nimco ends); February is unpaid", OWNERSHIPS,
    ownershipCtl.createOwnershipForUnit as Handler, { unitId: unitId("Bakara Plaza|G02") }, { ownerId: ownerId("fadumo"), startDate: "2025-02-01" });
  await act("S03", "Company-owned, leased Bakara Plaza G04 gets an Owner (Abdikarim) from 1 Mar, with NO fee settings", OWNERSHIPS,
    ownershipCtl.createOwnershipForUnit as Handler, { unitId: unitId("Bakara Plaza|G04") }, { ownerId: ownerId("abdikarim"), startDate: "2025-03-01" });
  await act("S04", "Waberi Heights 301 fee settings with two additional fees (FIXED 7.335, PERCENTAGE 2.5)", "PUT /api/v1/admin/units/:unitId/fee-settings",
    feeCtl.upsertUnitFeeSettings as Handler, { unitId: unitId("Waberi Heights|301") }, {
      serviceFeeType: "PERCENTAGE",
      serviceFeeValue: 10,
      additionalFees: [
        { name: "Generator levy", type: "FIXED", value: 7.335 },
        { name: "Maintenance reserve", type: "PERCENTAGE", value: 2.5 },
      ],
    });
  await act("S05", "Management Charge override 55 on Hodan Towers 101 (Unit Type rate 20)", SERVICE_CHARGE,
    ownerProfileCtl.setOwnerUnitServiceCharge as Handler, { ownerId: ownerId("abdirahman"), unitId: unitId("Hodan Towers|101") }, { serviceChargeOverride: 55 });
  await act("S06", "Management Charge override 0 (explicitly free) on Hodan Towers 102", SERVICE_CHARGE,
    ownerProfileCtl.setOwnerUnitServiceCharge as Handler, { ownerId: ownerId("abdirahman"), unitId: unitId("Hodan Towers|102") }, { serviceChargeOverride: 0 });
  outputs.push({
    file: "00-setup/actions.json",
    endpoint: "POST /units/:unitId/ownerships, PUT /units/:unitId/fee-settings, PUT /owners/:ownerId/units/:unitId/service-charge",
    screen: "Unit > Ownership, Unit > Fee settings, Owner profile > Units (service charge)",
    value: setup,
  });

  // Step 9's ADR-018 shim responses, read BEFORE anything calls reconcileOwnershipOccupancy, so the
  // stored occupancy caches are what is shown (GET /owners/:ownerId returns its Ownerships as stored).
  log("  unit and owner screens (ADR-018 shim responses, stored occupancy)");
  const ownerScreens: Record<string, Call> = {};
  for (const [first, id] of [...ownerByEmail].sort()) {
    ownerScreens[`${first}/profile`] = ok(await call(ownerAdminCtl.getOwnerById as Handler, { params: { ownerId: id } }), "owner profile");
  }
  outputs.push({
    file: "05-unit-and-owner-screens/owner-profiles-stored-occupancy.json",
    endpoint: "GET /api/v1/admin/owners/:ownerId (every Owner), read before any occupancy reconcile",
    screen: "Owner profile header and Ownerships (stored Ownership.occupancyType, Unit fields)",
    value: ownerScreens,
  });
  const shimUnits = ["Hodan Towers|101", "Hodan Towers|102", "Hodan Towers|201", "Bakara Plaza|G02", "Bakara Plaza|G03", "Bakara Plaza|G04", "Waberi Heights|301", "Waberi Heights|203"];
  const unitScreens: Record<string, Call> = {
    list: ok(await call(unitCompanyCtl.listCompanyUnits as Handler, { query: { limit: "100" } }), "unit list"),
  };
  for (const k of shimUnits) {
    unitScreens[`${k}/detail`] = ok(await call(unitCompanyCtl.getCompanyUnitById as Handler, { params: { unitId: unitId(k) } }), "unit detail");
    unitScreens[`${k}/fee-settings`] = ok(await call(feeCtl.getUnitFeeSettings as Handler, { params: { unitId: unitId(k) } }), "fee settings");
    unitScreens[`${k}/assignment`] = ok(await call(assignmentCtl.getUnitAssignment as Handler, { params: { unitId: unitId(k) } }), "unit assignment");
  }
  for (const [first, id] of [...ownerByEmail].sort()) {
    unitScreens[`owner:${first}/units`] = ok(await call(ownerProfileCtl.listOwnerUnits as Handler, { params: { ownerId: id }, query: { limit: "100" } }), "owner units");
    unitScreens[`owner:${first}/summary`] = ok(await call(ownerProfileCtl.getOwnerSummary as Handler, { params: { ownerId: id } }), "owner summary");
  }
  unitScreens["unit-assignments"] = ok(await call(assignmentCtl.listUnitAssignments as Handler, { query: { limit: "100" } }), "unit assignments");
  outputs.push({
    file: "05-unit-and-owner-screens/units-and-owner-units.json",
    endpoint: "GET /units, /units/:unitId, /units/:unitId/fee-settings, /units/:unitId/assignment, /owners/:ownerId/units, /owners/:ownerId/summary, /unit-assignments",
    screen: "Units list and detail, Fee settings, Unit assignment, Owner profile > Units and summary (rents, Management Charge rate and source, occupancy)",
    value: unitScreens,
  });

  // ================================================================ 1. invoice generation
  log("  invoice generation: bulk preview + bulk generate (Hodan Towers, Bakara Plaza), auto-generate (rest)");
  const preview = ok(
    await call(invoiceCtl.bulkInvoiceGeneratePreview as Handler, { query: { periodStart: PERIOD.start, periodEnd: PERIOD.end } }),
    "bulk preview",
  );
  outputs.push({
    file: "01-invoice-generation/bulk-preview.json",
    endpoint: `GET /api/v1/admin/financial/invoices/bulk-generate/preview?periodStart=${PERIOD.start}&periodEnd=${PERIOD.end}`,
    screen: "Invoices > Bulk generate (preview table)",
    value: preview,
  });

  type PreviewRow = {
    leaseId: string;
    unit: { unitNumber: string; building: { name: string } };
    rowStatus: string;
    utilities: Partial<Record<"ELECTRICITY" | "WATER" | "WASTE", { previousReading: number | null; meterSerial: string | null; alreadyCharged: boolean }>>;
  };
  const rows = ((preview.body as { data: { rows: PreviewRow[] } }).data.rows ?? []).slice();
  const bulkRows = rows.filter((r) => r.unit.building.name !== "Waberi Heights");
  // February's usage is read on 1 March: previous reading + a fixed, unit-dependent usage.
  const selections = bulkRows.map((r, i) => {
    const utilities: Array<{ type: string; currentReading?: number; readingDate?: string }> = [];
    const e = r.utilities.ELECTRICITY;
    if (e && !e.alreadyCharged && e.meterSerial) {
      utilities.push({ type: "ELECTRICITY", currentReading: (e.previousReading ?? 0) + 151 + (i % 7) * 13, readingDate: "2025-03-01T08:00:00.000Z" });
    }
    const w = r.utilities.WATER;
    if (w && !w.alreadyCharged && w.meterSerial) {
      utilities.push({ type: "WATER", currentReading: (w.previousReading ?? 0) + 8 + (i % 4), readingDate: "2025-03-01T08:00:00.000Z" });
    }
    if (r.utilities.WASTE && !r.utilities.WASTE.alreadyCharged) utilities.push({ type: "WASTE" });
    return { leaseId: r.leaseId, includeRent: true, includeSecurityDeposit: true, includeBackRent: true, utilities };
  });
  const bulk = ok(
    await call(invoiceCtl.bulkInvoiceGenerate as Handler, {
      body: { periodStart: PERIOD.start, periodEnd: PERIOD.end, utilitiesMonth: "2025-02", selections },
    }),
    "bulk generate",
  );
  outputs.push({
    file: "01-invoice-generation/bulk-generate.json",
    endpoint: "POST /api/v1/admin/financial/invoices/bulk-generate",
    screen: "Invoices > Bulk generate (Generate button); request body recorded alongside",
    value: { request: { periodStart: PERIOD.start, periodEnd: PERIOD.end, utilitiesMonth: "2025-02", selections }, response: bulk },
  });

  const auto = ok(await call(invoiceCtl.autoGenerateInvoices as Handler, { body: {} }), "auto generate");
  outputs.push({
    file: "01-invoice-generation/auto-generate.json",
    endpoint: "POST /api/v1/admin/financial/invoices/auto-generate",
    screen: "Invoices > Auto-generate (same service as the auto-generate-invoices job)",
    value: auto,
  });

  const list = ok(await call(invoiceCtl.listInvoices as Handler, { query: { month: "3", year: "2025", limit: "100" } }), "invoice list");
  outputs.push({
    file: "01-invoice-generation/invoice-list-2025-03.json",
    endpoint: "GET /api/v1/admin/financial/invoices?month=3&year=2025&limit=100",
    screen: "Invoices list, March 2025",
    value: list,
    sorts: [INVOICE_LIST_SORT],
  });

  const marchInvoices = await db.invoice.findMany({
    where: { companyId: company.id, periodStartDate: { gte: new Date("2025-03-01T00:00:00Z"), lte: new Date("2025-03-31T23:59:59Z") } },
    include: { unit: { select: { unitNumber: true, building: { select: { name: true } } } } },
  });
  const byUnit = new Map(marchInvoices.map((i) => [unitKey(i.unit), i]));
  const orderedUnits = [...byUnit.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const details: Record<string, Call> = {};
  for (const k of orderedUnits) {
    details[k] = ok(await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId: byUnit.get(k)!.id } }), `invoice ${k}`);
  }
  outputs.push({
    file: "01-invoice-generation/invoice-details-2025-03.json",
    endpoint: "GET /api/v1/admin/financial/invoices/:invoiceId (one per March invoice, keyed Building|Unit)",
    screen: "Invoice detail drawer and the invoice PDF (drawn in the browser from this data)",
    value: details,
  });

  // ================================================================ 2. payment allocation
  log("  payment allocation: scripted payments");
  const accounts = await db.account.findMany({ where: { companyId: company.id } });
  const methods = await db.paymentMethod.findMany({ where: { companyId: company.id } });
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
  const meth = (name: string) => methods.find((m) => m.name === name)!.id;
  const cash = { accountId: acc("CASH"), paymentMethodId: meth("Cash") };
  const evc = { accountId: acc("EVC"), paymentMethodId: meth("EVC Plus") };
  const inv = (k: string) => {
    const i = byUnit.get(k);
    if (!i) throw new Error(`no March invoice for ${k}`);
    return i;
  };
  const balanceOf = async (id: string) => (await db.invoice.findUniqueOrThrow({ where: { id } })).balance;
  const payBody = async (invoiceId: string, amount: number | ((balance: number) => number), extra: Record<string, unknown> = {}, via = cash) => {
    const i = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const a = typeof amount === "function" ? amount(i.balance) : amount;
    return { invoiceId, tenantId: i.tenantId, unitId: i.unitId, amount: a, paymentMonth: "2025-03", ...via, ...extra };
  };

  const transcript: Array<{ step: string; intent: string; endpoint: string; request: unknown; response: Call }> = [];
  const touchedInvoices = new Set<string>();
  const createdPayments: string[] = [];
  const step = async (name: string, intent: string, endpoint: string, handler: Handler, body: unknown, params?: object) => {
    const response = await call(handler, { body, params });
    transcript.push({ step: name, intent, endpoint, request: params ? { params, body } : body, response });
    const data = (response.body as { data?: { id?: string; successes?: Array<{ paymentId: string }> } } | undefined)?.data;
    if (data?.id && endpoint === POST_ONE) createdPayments.push(data.id);
    for (const s of data?.successes ?? []) createdPayments.push(s.paymentId);
    const items = Array.isArray((body as { payments?: unknown[] }).payments) ? (body as { payments: Array<{ invoiceId: string }> }).payments : [body as { invoiceId: string }];
    for (const it of items) if (it?.invoiceId) touchedInvoices.add(it.invoiceId);
  };
  const POST_ONE = "POST /api/v1/admin/financial/payments";
  const POST_BULK = "POST /api/v1/admin/financial/payments/bulk";
  const createPayment = paymentCtl.createPayment as Handler;
  const createBulk = paymentCtl.createBulkPayments as Handler;

  const A = inv("Hodan Towers|101").id;
  await step("P01", "partial payment, default split (deposit, rent, water, electricity, waste)", POST_ONE, createPayment,
    await payBody(A, 100, { paidAt: "2025-03-10T09:00:00.000Z" }));
  await step("P02", "pays the exact remaining balance of the same invoice", POST_ONE, createPayment,
    await payBody(A, (b) => b, { paidAt: "2025-03-12T09:00:00.000Z" }, evc));
  await step("P03", "payment on an invoice that is now PAID (rejected)", POST_ONE, createPayment,
    await payBody(A, 10, { paidAt: "2025-03-12T10:00:00.000Z" }));
  await step("P04", "overpays by 0.01, inside the 0.02 allocation tolerance", POST_ONE, createPayment,
    await payBody(inv("Hodan Towers|102").id, (b) => Math.round((b + 0.01) * 100) / 100, { paidAt: "2025-03-11T09:00:00.000Z" }));
  await step("P05", "overpays by 50 (rejected by allocation)", POST_ONE, createPayment,
    await payBody(inv("Hodan Towers|103").id, (b) => b + 50, { paidAt: "2025-03-11T09:00:00.000Z" }));
  const D = inv("Hodan Towers|104");
  await step("P06", "requested split: rent and electricity named by the user", POST_ONE, createPayment,
    await payBody(D.id, 200, { allocatedRent: 150, allocatedElectricity: 50, paidAt: "2025-03-13T09:00:00.000Z" }));
  await step("P07", "fractional amount 33.335 (rounding at the half cent)", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|101").id, 33.335, { paidAt: "2025-03-14T09:00:00.000Z" }, evc));
  await step("P08", "receipt number typed by the user", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|102").id, 120, { receiptNumber: "MANUAL-0001", notes: "Paid at the office", paidAt: "2025-03-14T10:00:00.000Z" }));
  // An earlier month's unpaid invoice (arrears): Asha's February invoice (seeded unpaid).
  const asha = await db.invoice.findFirstOrThrow({
    where: { companyId: company.id, unitId: inv("Hodan Towers|201").unitId, periodStartDate: new Date("2025-02-01T00:00:00Z") },
  });
  await step("P09", "partial payment on February's unpaid invoice (arrears)", POST_ONE, createPayment,
    await payBody(asha.id, 200, { paymentMonth: "2025-02", paidAt: "2025-03-15T09:00:00.000Z" }));
  await step("P10", "bulk: three invoices in one request (full, partial, full)", POST_BULK, createBulk, {
    payments: [
      await payBody(inv("Waberi Heights|101").id, (b) => b, { paidAt: "2025-03-16T09:00:00.000Z" }, evc),
      await payBody(inv("Waberi Heights|102").id, 123.45, { paidAt: "2025-03-16T09:00:00.000Z" }, evc),
      await payBody(inv("Waberi Heights|103").id, (b) => b, { paidAt: "2025-03-16T09:00:00.000Z" }, evc),
    ],
  });
  const w104 = inv("Waberi Heights|104").id;
  await step("P11", "bulk with a duplicated invoice: whole request rejected, nothing saved", POST_BULK, createBulk, {
    payments: [await payBody(w104, 50, { paidAt: "2025-03-17T09:00:00.000Z" }), await payBody(w104, 50, { paidAt: "2025-03-17T09:00:00.000Z" })],
  });
  await step("P12", "bulk: amount above the balance (rejected by the bulk pre-check)", POST_BULK, createBulk, {
    payments: [await payBody(w104, (b) => b + 0.01, { paidAt: "2025-03-17T09:00:00.000Z" })],
  });

  // Every Owner, a Company-owned Unit, the changed Owners, the fee variety (ledger review section 5, items 3, 4, 6, 7).
  await step("P13", "Fadumo's Hodan Towers 401 (PERCENTAGE 8), March in full", POST_ONE, createPayment,
    await payBody(inv("Hodan Towers|401").id, (b) => b, { paidAt: "2025-03-16T10:00:00.000Z" }, evc));
  await step("P14", "Khadija's Waberi Heights 301 with two additional fees, March in full", POST_ONE, createPayment,
    await payBody(inv("Waberi Heights|301").id, (b) => b, { paidAt: "2025-03-16T11:00:00.000Z" }, evc));
  await step("P15", "Abdikarim's Bakara Plaza 203 (PERCENTAGE 9), March partial 200", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|203").id, 200, { paidAt: "2025-03-16T12:00:00.000Z" }));
  await step("P16", "Nimco's Bakara Plaza G01 (PERCENTAGE 12), March in full", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|G01").id, (b) => b, { paidAt: "2025-03-16T13:00:00.000Z" }));
  await step("P17", "Company-owned Bakara Plaza G03 (no Owner: Rent Income side), March in full", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|G03").id, (b) => b, { paidAt: "2025-03-16T14:00:00.000Z" }));
  await step("P18", "Bakara Plaza G04, Owner since 1 Mar with NO fee settings, March in full", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|G04").id, (b) => b, { paidAt: "2025-03-16T15:00:00.000Z" }));
  const g02Feb = await db.invoice.findFirstOrThrow({
    where: { companyId: company.id, unitId: unitId("Bakara Plaza|G02"), periodStartDate: new Date("2025-02-01T00:00:00Z") },
  });
  await step("P19", "February invoice of Bakara Plaza G02 paid AFTER its change of Owner (Nimco -> Fadumo from 1 Feb)", POST_ONE, createPayment,
    await payBody(g02Feb.id, (b) => b, { paymentMonth: "2025-02", paidAt: "2025-03-17T09:00:00.000Z" }));
  const b103 = inv("Bakara Plaza|103").id;
  await step("P20", "Mohamed's FIXED 25 fee, March paid in two parts: part 1 of 2", POST_ONE, createPayment,
    await payBody(b103, 200, { paidAt: "2025-03-17T10:00:00.000Z" }));
  await step("P21", "Mohamed's FIXED 25 fee, March paid in two parts: part 2 of 2", POST_ONE, createPayment,
    await payBody(b103, (b) => b, { paidAt: "2025-03-17T11:00:00.000Z" }));
  const p06 = transcript.find((t) => t.step === "P06")!.response.body as { data: { id: string } };
  await step("P22", "fixPaymentSplit: P06 (rent 150 + electricity 50) re-split as rent 200", "POST /api/v1/admin/accounting/payments/:paymentId/split",
    accountingCtl.postFixPaymentSplit as Handler, { SECURITY_DEPOSIT: 0, RENT: 200, WATER: 0, ELECTRICITY: 0, WASTE: 0 }, { paymentId: p06.data.id });
  const guled = await db.invoice.findFirstOrThrow({ where: { id: inv("Hodan Towers|403").id } });
  await step("P23", "terminate Hodan Towers 403 (Fadumo's Unit): deposit 650 applied 400 to unpaid rent, 150 damages to the Owner, 50 cleaning, 50 refunded",
    "POST /api/v1/admin/leases/:leaseId/terminate", leaseCtl.processLeaseTermination as Handler, {
      terminationDate: "2025-03-17",
      moveOutDate: "2025-03-17",
      terminationReason: "Moved abroad",
      depositDeductionUnpaidRent: 400,
      depositDeductionDamages: 150,
      depositDeductionCleaning: 50,
      refundAmount: 50,
      refundStatus: "REFUNDED",
      refundDate: "2025-03-17",
      refundAccountId: cash.accountId,
    }, { leaseId: guled.leaseId });
  const settled = await db.financialPayment.findMany({ where: { companyId: company.id, fromSecurityDeposit: true }, orderBy: { id: "asc" } });
  for (const p of settled) {
    createdPayments.push(p.id);
    if (p.invoiceId) touchedInvoices.add(p.invoiceId);
  }

  outputs.push({
    file: "02-payment-allocation/transcript.json",
    endpoint: `${POST_ONE} and ${POST_BULK} (request, status and body of each scripted step)`,
    screen: "Record Payment dialog and Bulk record payments",
    value: transcript,
  });

  const paymentDetails: Record<string, { payment: Call; receiptContext: Call }> = {};
  for (const [n, id] of createdPayments.entries()) {
    paymentDetails[`payment-${String(n + 1).padStart(2, "0")}`] = {
      payment: ok(await call(paymentCtl.getPaymentById as Handler, { params: { paymentId: id } }), "payment detail"),
      receiptContext: ok(await call(paymentCtl.getPaymentReceiptContextHandler as Handler, { params: { paymentId: id } }), "receipt context"),
    };
  }
  outputs.push({
    file: "02-payment-allocation/payments.json",
    endpoint: "GET /api/v1/admin/financial/payments/:paymentId and GET …/payments/:paymentId/receipt-context (in creation order)",
    screen: "Payment detail, and the rent receipt PDF / SMS / email (drawn from receipt-context)",
    value: paymentDetails,
  });

  const after: Record<string, Call> = {};
  const touched = await db.invoice.findMany({
    where: { id: { in: [...touchedInvoices] } },
    include: { unit: { select: { unitNumber: true, building: { select: { name: true } } } } },
  });
  for (const i of touched.sort((a, b) => `${unitKey(a.unit)}|${a.periodStartDate.toISOString()}`.localeCompare(`${unitKey(b.unit)}|${b.periodStartDate.toISOString()}`, "en", { numeric: true }))) {
    after[`${unitKey(i.unit)}|${i.periodStartDate.toISOString().slice(0, 7)}`] = ok(
      await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId: i.id } }),
      "invoice after payments",
    );
  }
  outputs.push({
    file: "02-payment-allocation/invoices-after.json",
    endpoint: "GET /api/v1/admin/financial/invoices/:invoiceId for every invoice the script paid (keyed Building|Unit|month)",
    screen: "Invoice detail after payment (status, balance, per-charge collected split)",
    value: after,
  });

  // ================================================================ 2b. Owner Invoices (Management Charge)
  log("  Owner Invoices: drafts, preview, generate, detail for March 2025");
  const oi: Record<string, Call> = {};
  for (const [first, id] of [...ownerByEmail].sort()) {
    oi[`draft:${first}`] = ok(await call(ownerInvoiceCtl.getOwnerInvoiceDraft as Handler, { query: { ownerId: id, month: "2025-03" } }), "owner invoice draft");
  }
  oi.preview = ok(await call(ownerInvoiceCtl.previewGenerateOwnerInvoices as Handler, { query: { month: "2025-03" } }), "owner invoice preview");
  oi.generate = ok(await call(ownerInvoiceCtl.generateOwnerInvoicesHandler as Handler, { body: { month: "2025-03", dueDate: "2025-03-25" } }), "owner invoice generate");
  const marchOwnerInvoices = await db.ownerInvoice.findMany({ where: { companyId: company.id, periodKey: "2025-03" }, orderBy: { id: "asc" } });
  for (const o of marchOwnerInvoices) {
    oi[`detail:${o.invoiceNumber}`] = ok(await call(ownerInvoiceCtl.getOwnerInvoiceById as Handler, { params: { ownerInvoiceId: o.id } }), "owner invoice detail");
  }
  outputs.push({
    file: "02-payment-allocation/owner-invoices-2025-03.json",
    endpoint: "GET /financial/owner-invoices/draft?ownerId&month (every Owner), GET …/generate/preview, POST …/generate, GET …/owner-invoices/:id",
    screen: "Owner Invoices: draft lines (rate, rate source), Generate, invoice detail and PDF data",
    value: oi,
  });

  // ================================================================ 3. owner statement
  log("  owner statement: every Owner, every page");
  const ownerUsers = await db.user.findMany({ where: { companyId: company.id, role: "PROPERTY_OWNER" }, orderBy: { email: "asc" } });
  for (const owner of ownerUsers) {
    const label = `owner-${owner.email.split(".")[0]}`;
    const pages: Call[] = [];
    for (let page = 1; page <= 20; page++) {
      const c = ok(
        await call(ownerCtl.getOwnerLedger as Handler, { params: { ownerId: owner.id }, query: { page: String(page), limit: "200", includeOwnerships: "true" } }),
        "owner ledger",
      );
      pages.push(c);
      const totalPages = (c.body as { pagination?: { totalPages?: number } }).pagination?.totalPages ?? 1;
      if (page >= totalPages) break;
    }
    outputs.push({
      file: `03-owner-statement/${label}-ledger.json`,
      endpoint: "GET /api/v1/admin/owners/:ownerId/ledger?page=N&limit=200&includeOwnerships=true (every page)",
      screen: "Owner profile > Ledger (the owner statement as delivered today; it has no period filter)",
      value: pages,
      sorts: [OWNERSHIPS_SORT],
    });
  }

  // ================================================================ 4. trial balance
  log("  trial balance: end of February and end of March");
  for (const asOf of ["2025-02-28", "2025-03-31"]) {
    outputs.push({
      file: `04-trial-balance/trial-balance-${asOf}.json`,
      endpoint: `GET /api/v1/admin/accounting/reports/trial-balance?asOf=${asOf}`,
      screen: "Accounting > Account balances (Trial Balance)",
      value: ok(await call(accountingCtl.getTrialBalance as Handler, { query: { asOf } }), "trial balance"),
    });
  }

  outputs.push({
    file: "04-trial-balance/books-health-check.json",
    endpoint: "GET /api/v1/admin/accounting/reports/health-check",
    screen: "Accounting > Books health check (ledger against Owner Ledger, Cash & Bank, stock, receivables)",
    value: ok(await call(accountingCtl.getHealthCheck as Handler, {}), "health check"),
  });

  log("  journal lines: every line, natural keys");
  outputs.push({
    file: "04-trial-balance/journal-lines.json",
    endpoint: "(database read) JournalEntry + JournalLine for the Company; what the trial balance, ledger account history and journal screens are drawn from",
    screen: "Accounting > Ledger account history / Journal entry detail (one row per journal line)",
    value: await journalLines(db, company.id),
  });

  return outputs;
}

/**
 * Every journal line as one readable string, dimensions resolved to natural keys:
 *   <entry date> | <sourceType> <source natural key> (<sourceId>) | e<entry ordinal> L<position> | <code> <account>
 *   | Dr <debit> Cr <credit> | owner=<email> unit=<Building|Unit> building=<name> supplier=<name> | <entry memo> [reversal flags]
 * Order: entry date, sourceType, source key, entry creation ordinal, position. The entry ordinal is its
 * rank by _id (creation order), so the list is fully determined without relying on raw ids.
 */
async function journalLines(db: PrismaClient, companyId: string): Promise<string[]> {
  const entries = await db.journalEntry.findMany({ where: { companyId }, orderBy: { id: "asc" }, include: { lines: true } });
  const [accounts, users, units, buildings, suppliers, invoices, payments, ownerInvoices] = await Promise.all([
    db.ledgerAccount.findMany({ where: { companyId } }),
    db.user.findMany({ where: { companyId }, select: { id: true, email: true } }),
    db.unit.findMany({ where: { companyId }, select: { id: true, unitNumber: true, building: { select: { name: true } } } }),
    db.building.findMany({ where: { companyId }, select: { id: true, name: true } }),
    db.supplier.findMany({ where: { companyId }, select: { id: true, name: true } }),
    db.invoice.findMany({ where: { companyId }, select: { id: true, invoiceNumber: true } }),
    db.financialPayment.findMany({ where: { companyId }, select: { id: true, receiptNumber: true } }),
    db.ownerInvoice.findMany({ where: { companyId }, select: { id: true, invoiceNumber: true } }),
  ]);
  const cashNames = new Map((await db.account.findMany({ where: { companyId } })).map((a) => [a.id, a.name]));
  const acc = new Map(accounts.map((a) => [a.id, `${a.code ?? "----"} ${(a.cashAndBankAccountId && cashNames.get(a.cashAndBankAccountId)) || a.name}`]));
  const email = new Map(users.map((u) => [u.id, u.email]));
  const unit = new Map(units.map((u) => [u.id, `${u.building.name}|${u.unitNumber}`]));
  const building = new Map(buildings.map((b) => [b.id, b.name]));
  const supplier = new Map(suppliers.map((x) => [x.id, x.name]));
  const sourceKey = new Map<string, string>([
    ...invoices.map((i) => [i.id, i.invoiceNumber] as [string, string]),
    ...payments.map((p) => [p.id, p.receiptNumber] as [string, string]),
    ...ownerInvoices.map((o) => [o.id, o.invoiceNumber] as [string, string]),
  ]);
  const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
  const rows: Array<{ k: string; s: string }> = [];
  entries.forEach((e, ordinal) => {
    const key = e.sourceId ? sourceKey.get(e.sourceId) ?? "-" : "-";
    const flags = [e.reversalOfId ? "REVERSAL" : "", e.reversedById ? "REVERSED" : "", e.isManual ? `MANUAL#${e.number ?? ""}` : ""].filter(Boolean).join(" ");
    for (const l of [...e.lines].sort((a, b) => a.position - b.position)) {
      const dims = [
        l.ownerId ? `owner=${email.get(l.ownerId) ?? l.ownerId}` : "",
        l.unitId ? `unit=${unit.get(l.unitId) ?? l.unitId}` : "",
        l.buildingId ? `building=${building.get(l.buildingId) ?? l.buildingId}` : "",
        l.supplierId ? `supplier=${supplier.get(l.supplierId) ?? l.supplierId}` : "",
      ].filter(Boolean).join(" ");
      const date = e.date.toISOString();
      rows.push({
        k: [date, e.sourceType, key, String(ordinal).padStart(6, "0"), String(l.position).padStart(3, "0")].join("|"),
        s: `${date} | ${e.sourceType} ${key} (${e.sourceId ?? "-"}) | e${ordinal + 1} L${l.position} | ${acc.get(l.ledgerAccountId) ?? l.ledgerAccountId} | Dr ${money(l.debit)} Cr ${money(l.credit)} | ${dims || "-"} | ${e.memo}${flags ? ` [${flags}]` : ""}`,
      });
    }
  });
  return rows.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)).map((r) => r.s);
}
