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
import { createHmac } from "crypto";
import { desc, type SortRule } from "./canonical";
import { withSeededRandomBytes, type NetworkGuard } from "./controls";
import type { Handler } from "./handlers/handler";
import { accountingHandlers } from "./handlers/accounting";
import { cashAndBankHandlers } from "./handlers/cash-and-bank";
import { invoiceHandlers } from "./handlers/invoices";
import { leaseHandlers } from "./handlers/leases";
import { ownerInvoiceHandlers } from "./handlers/owner-invoices";
import { ownerAdminHandlers, ownerProfileHandlers, ownerStatementHandlers } from "./handlers/owners";
import { ownershipHandlers, unitAssignmentHandlers, unitFeeSettingsHandlers } from "./handlers/ownership";
import { paymentHandlers } from "./handlers/payments";
import { tenantHandlers } from "./handlers/tenants";
import { unitScreenHandlers } from "./handlers/units";
import { waafiInvoiceHandlers, waafiSettingsHandlers, waafiWebhookHandlers } from "./handlers/waafipay";
import { EXTENSION_STEPS, loaderProblems, registryProblems, STEP_LOADERS, STEP_REGISTRY, stepOutputProblems, type ExtensionContext } from "./extensions";

export type Call = { status: number; body: unknown };
export type Output = {
  file: string;
  endpoint: string;
  screen: string;
  value: unknown;
  sorts?: SortRule[];
  /** F3: set on an output an appended step wrote (./extensions) - its step's directory. */
  extension?: string;
};

/** F3: what run.ts is told between the core scenario and the appended steps (./extensions). */
export type ScenarioHooks = {
  /** Called once, after the core scenario's last output and before the first appended step - only when a step is registered. */
  beforeExtensions?: () => Promise<void>;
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

export async function runScenario(db: PrismaClient, log: (m: string) => void, net: NetworkGuard, hooks: ScenarioHooks = {}): Promise<Output[]> {
  // F3: every handler comes from its area's file under ./handlers/ (one loader per module, in the order these groups
  // always loaded them - ./handlers/handler.ts). A slice that ports a handler re-points its area's file, not this one.
  const [{ DEMO_ADMIN_EMAIL, DEMO_COMPANY_EMAIL, DEMO_PHONE }, invoiceCtl, paymentCtl, ownerCtl, accountingCtl] = await Promise.all([
    import("../../src/prisma/demo-company"),
    invoiceHandlers(),
    paymentHandlers(),
    ownerStatementHandlers(),
    accountingHandlers(),
  ]);
  const [ownershipCtl, feeCtl, ownerProfileCtl, ownerAdminCtl, unitModule, assignmentCtl, leaseCtl, ownerInvoiceCtl] = await Promise.all([
    ownershipHandlers(),
    unitFeeSettingsHandlers(),
    ownerProfileHandlers(),
    ownerAdminHandlers(),
    // #108: the unit list and unit detail screens are NestJS's (src/business/core/unit); the Express handlers are deleted.
    unitScreenHandlers(),
    unitAssignmentHandlers(),
    leaseHandlers(),
    ownerInvoiceHandlers(),
  ]);
  const [tenantCtl, waafiInvoiceCtl, waafiSettingsCtl, waafiWebhookCtl] = await Promise.all([
    tenantHandlers(),
    waafiInvoiceHandlers(),
    waafiSettingsHandlers(),
    waafiWebhookHandlers(),
  ]);
  const accountCtl = await cashAndBankHandlers();
  // #108 (owner ruling: re-pointed IN THE SAME PR that deletes the Express unit reads, so the screen check never goes
  // dark): the unit list and unit detail screens are answered by the NestJS UnitController, composed as the
  // composition root composes it (kernel split K-C6: platform's currency lookup handed in) - see ./unit-screens.ts.
  const unitCompanyCtl = { listCompanyUnits: unitModule.listCompanyUnits };
  const getCompanyUnitById = unitModule.getCompanyUnitById;
  // As src/index.ts does: the books' module ports (P2-1), needed by the health check and the Opening Balances.
  (await import("../../src/routes/books-module-ports")).registerBooksModulePorts();

  const company = await db.company.findFirstOrThrow({ where: { email: DEMO_COMPANY_EMAIL } });
  const admin = await db.user.findFirstOrThrow({ where: { email: DEMO_ADMIN_EMAIL } });
  const user = { id: admin.id, companyId: company.id, role: "ADMIN", email: admin.email };

  const call = async (handler: Handler, input: { params?: object; query?: object; body?: unknown; headers?: Record<string, string> } = {}): Promise<Call> => {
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
      headers: input.headers ?? {},
      ip: "127.0.0.1",
      // A real request always has a socket; createAuditLogger reads its address. Without these the
      // audit row of a cancel or an Owner Invoice action was silently lost (revision 2 did that).
      socket: { remoteAddress: "127.0.0.1" },
      connection: { remoteAddress: "127.0.0.1" },
      get: (h: string) => (h.toLowerCase() === "user-agent" ? "golden-master" : input.headers?.[h.toLowerCase()]),
    };
    await handler(req as unknown as Request, res as unknown as Response);
    return { status, body };
  };
  const ok = (c: Call, what: string) => {
    if (c.status >= 300) throw new Error(`${what} failed: ${c.status} ${JSON.stringify(c.body)}`);
    return c;
  };

  const outputs: Output[] = [];
  // `building` is typed nullable from Phase 0 step 3 (ADR-028: Unit.buildingId becomes optional); every
  // demo Unit has one. Type-only: the emitted JavaScript is unchanged.
  const unitKey = (u: { unitNumber: string; building: { name: string } | null }) => `${u.building!.name}|${u.unitNumber}`;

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
    return response;
  };
  const idOf = (c: Call) => (c.body as { data: { id: string } }).data.id;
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
  // The two Units the demo seed adds last (Khadija's since 1 Mar): 305 has a SOFT-DELETED fee
  // settings row, 306 has NO Unit Type. Both are let here through the screens a user would use.
  const TENANTS_POST = "POST /api/v1/admin/tenants";
  const LEASE_POST = "POST /api/v1/admin/units/:unitId/leases";
  const tenantBody = (displayName: string, gender: string, occupation: string, nationalId: string) => ({
    displayName,
    gender,
    occupation,
    contactPhone: DEMO_PHONE,
    idType: "National ID",
    nationalId,
    nationality: "Somali",
    emergencyContactName: "Family contact",
    emergencyContactPhone: DEMO_PHONE,
  });
  const leaseBody = (contractNumber: string, startDate: string, endDate: string, rent: number, tenantId: string) => ({
    contractNumber,
    startDate,
    endDate,
    rentAmount: rent,
    securityDeposit: rent,
    paymentFrequency: "MONTHLY",
    billingPeriodMonths: 1,
    status: "ACTIVE",
    leasePeriodMonths: 12,
    numberOfMonths: 12,
    termsAndConditions: "Rent is due on the 5th of each month. One month's rent is held as Security Deposit.",
    tenants: [{ tenantId, role: "PRIMARY" }],
  });
  const t305 = idOf(await act("S07", "tenant for Waberi Heights 305 (the Unit whose fee settings were deleted)", TENANTS_POST,
    tenantCtl.createTenant as Handler, {}, tenantBody("Ayaan Mohamed Dirie", "Female", "Accountant", "SO-2400305")));
  await act("S08", "lease on Waberi Heights 305 from 1 Mar 2025, rent 550, deposit 550", LEASE_POST,
    leaseCtl.createLeaseForUnit as Handler, { unitId: unitId("Waberi Heights|305") }, leaseBody("HH-2025-033", "2025-03-01", "2026-02-28", 550, t305));
  const t306 = idOf(await act("S09", "tenant for Waberi Heights 306 (the Unit with no Unit Type)", TENANTS_POST,
    tenantCtl.createTenant as Handler, {}, tenantBody("Abdullahi Hassan Gelle", "Male", "Mechanic", "SO-2400306")));
  await act("S10", "lease on Waberi Heights 306 entered late: it began 1 Jan 2025, so January and February are back rent; rent 300, deposit 300", LEASE_POST,
    leaseCtl.createLeaseForUnit as Handler, { unitId: unitId("Waberi Heights|306") }, leaseBody("HH-2025-034", "2025-01-01", "2025-12-31", 300, t306));
  outputs.push({
    file: "00-setup/actions.json",
    endpoint: "POST /units/:unitId/ownerships, PUT /units/:unitId/fee-settings, PUT /owners/:ownerId/units/:unitId/service-charge, POST /tenants, POST /units/:unitId/leases",
    screen: "Unit > Ownership, Unit > Fee settings, Owner profile > Units (service charge), Tenants > New, Unit > New lease",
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
  const shimUnits = ["Hodan Towers|101", "Hodan Towers|102", "Hodan Towers|201", "Bakara Plaza|G02", "Bakara Plaza|G03", "Bakara Plaza|G04", "Waberi Heights|301", "Waberi Heights|203", "Waberi Heights|305", "Waberi Heights|306"];
  const unitScreens: Record<string, Call> = {
    list: ok(await call(unitCompanyCtl.listCompanyUnits as Handler, { query: { limit: "100" } }), "unit list"),
  };
  for (const k of shimUnits) {
    unitScreens[`${k}/detail`] = ok(await call(getCompanyUnitById as Handler, { params: { unitId: unitId(k) } }), "unit detail");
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
  // Manual "New Invoice" (createInvoice): March rent + Security Deposit for Waberi Heights 305,
  // payable online. Done before the bulk preview, so preview and auto-generate meet it.
  log("  invoice generation: manual invoice (Waberi Heights 305)");
  const lease305 = await db.lease.findFirstOrThrow({ where: { companyId: company.id, unitId: unitId("Waberi Heights|305"), isDeleted: false } });
  const manualBody = {
    tenantId: t305,
    unitId: unitId("Waberi Heights|305"),
    leaseId: lease305.id,
    includeRent: true,
    rentAmount: 550,
    includeSecurityDeposit: true,
    rentPeriod: "MONTHLY",
    dueDate: "2025-03-05",
    periodStartDate: "2025-03-01",
    periodEndDate: "2025-03-31",
    notes: "First month's rent and Security Deposit",
    allowWaafiPay: true,
  };
  const manual = ok(await call(invoiceCtl.createInvoice as Handler, { body: manualBody }), "manual invoice");
  const manualInvoiceId = idOf(manual);
  const manualRejected = await call(invoiceCtl.createInvoice as Handler, { body: { ...manualBody, includeSecurityDeposit: false } });
  outputs.push({
    file: "01-invoice-generation/manual-invoice.json",
    endpoint: "POST /api/v1/admin/financial/invoices (request recorded), then the same period again, then GET /invoices/:invoiceId",
    screen: "Invoices > New Invoice (manual), its duplicate-period refusal, and the invoice detail",
    value: {
      request: manualBody,
      response: manual,
      samePeriodAgain: { request: { ...manualBody, includeSecurityDeposit: false }, response: manualRejected },
      detail: ok(await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId: manualInvoiceId } }), "manual invoice detail"),
    },
  });

  log("  invoice generation: bulk preview + bulk generate (Hodan Towers, Bakara Plaza, back rent on Waberi Heights 306), auto-generate (rest)");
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
  // Waberi Heights goes to auto-generate, except 306: its January and February are back rent,
  // which only bulk generate bills (includeBackRent).
  const bulkRows = rows.filter((r) => r.unit.building.name !== "Waberi Heights" || r.unit.unitNumber === "306");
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
  await step("P07", "fractional amount 33.335 (refused 400: a payment has at most two decimals)", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|101").id, 33.335, { paidAt: "2025-03-14T09:00:00.000Z" }, evc));
  // The same small payment in cents, so the small-payment, large-fee posting is still exercised after P07's refusal:
  // rent 33.34 against Mohamed's FIXED 25.00 Service Fee, so the Owner nets 8.34.
  await step("P07b", "the same small payment in cents, 33.34 (small payment, large fee: rent 33.34, fee 25.00, Owner nets 8.34)", POST_ONE, createPayment,
    await payBody(inv("Bakara Plaza|101").id, 33.34, { paidAt: "2025-03-14T09:00:00.000Z" }, evc));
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

  // Back rent: Waberi Heights 306's bulk invoice carries January and February (before Khadija
  // owned it, from 1 Mar) and March. Paid in full: who is credited for the earlier months?
  const lease306 = await db.lease.findFirstOrThrow({ where: { companyId: company.id, unitId: unitId("Waberi Heights|306"), isDeleted: false } });
  const backRentInvoice = await db.invoice.findFirstOrThrow({ where: { companyId: company.id, leaseId: lease306.id, isDeleted: false }, orderBy: { id: "asc" } });
  await step("P24", "Waberi Heights 306's back-rent invoice (Jan, Feb, Mar + deposit) paid in full; Khadija owns it from 1 Mar, no fee settings", POST_ONE, createPayment,
    await payBody(backRentInvoice.id, (b) => b, { paidAt: "2025-03-17T12:00:00.000Z" }));

  // ---------------------------------------------------------------- cancellation (by Reversal)
  log("  payment cancellation, WaafiPay (simulated provider, webhook), refund");
  const paymentIdOf = (s: string) => (transcript.find((t) => t.step === s)!.response.body as { data: { id: string } }).data.id;
  const CANCEL = "POST /api/v1/admin/financial/payments/:paymentId/cancel";
  const cancellation: Array<{ step: string; intent: string; endpoint: string; request: unknown; response: Call }> = [];
  const cancelStep = async (name: string, intent: string, paymentId: string, body: unknown) => {
    const response = await call(paymentCtl.cancelPayment as Handler, { params: { paymentId }, body });
    cancellation.push({ step: name, intent, endpoint: CANCEL, request: { params: { paymentId }, body }, response });
    return response;
  };
  const p16 = paymentIdOf("P16");
  await cancelStep("C01", "cancel P16 (Nimco's Bakara Plaza G01, PERCENTAGE 12, paid in full): its cash, Owner Ledger rent share and Journal Entry are reversed", p16,
    { reason: "Recorded against the wrong invoice" });
  await cancelStep("C02", "cancel P16 again (refused: already cancelled)", p16, { reason: "Second attempt" });
  await cancelStep("C03", "cancel P13 with no reason (refused: REASON_REQUIRED)", paymentIdOf("P13"), { reason: "  " });
  touchedInvoices.add(inv("Bakara Plaza|G01").id);

  // ---------------------------------------------------------------- WaafiPay (simulated provider)
  // The provider is simulated by control C5: each WaafiPay API call gets the reply scripted here.
  // The callback is delivered to the real webhook handler, signed as WaafiPay signs it.
  const waafi: Array<{ step: string; intent: string; endpoint: string; request: unknown; response: Call }> = [];
  const MERCHANT = "M0910291";
  const SIGNING_SECRET = "whsec-golden-master-simulated";
  const okReply = (params: Record<string, unknown>) => ({ schemaVersion: "1.0", timestamp: "2025-03-18 09:00:00.000", responseId: "SIM", responseCode: "2001", errorCode: "0", responseMsg: "RCS_SUCCESS", params });
  net.expect("API_GETSERVICES", () => okReply({}));
  const settingsBody = { merchantUid: MERCHANT, apiUserId: "1007359", apiKey: "API-SIMULATED-KEY", environment: "SANDBOX", defaultCurrency: "USD", defaultAccountId: evc.accountId, webhookSigningSecret: SIGNING_SECRET };
  waafi.push({
    step: "W01",
    intent: "Settings > Integrations > WaafiPay: save merchant credentials (verified against the simulated provider), webhook signing secret, deposits into EVC Plus",
    endpoint: "PUT /api/v1/admin/settings/waafipay",
    request: settingsBody,
    response: ok(await withSeededRandomBytes(() => call(waafiSettingsCtl.putWaafiPaySettings as Handler, { body: settingsBody })), "waafipay settings"),
  });
  const PAY_WAAFI = "POST /api/v1/admin/financial/invoices/:invoiceId/pay-waafi";
  const payWaafi = async (name: string, intent: string, invoiceId: string, body: { phone: string; amount?: number }) => {
    const response = await call(waafiInvoiceCtl.adminPayInvoiceWaafi as Handler, { params: { invoiceId }, body });
    waafi.push({ step: name, intent, endpoint: PAY_WAAFI, request: { params: { invoiceId }, body }, response });
    return response.body as { data: { referenceId: string; financialPaymentId?: string } };
  };
  const WEBHOOK = "POST /api/v1/webhooks/waafipay/callback";
  const deliver = async (name: string, intent: string, eventId: string, payload: Record<string, unknown>) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", SIGNING_SECRET).update(`${timestamp}.${eventId}.${JSON.stringify(payload)}`).digest("hex");
    const headers = { "x-webhook-timestamp": timestamp, "x-webhook-event-id": eventId, "x-webhook-signature": signature };
    const response = await call(waafiWebhookCtl.waafiPayCallbackWebhook as Handler, { body: payload, headers });
    waafi.push({ step: name, intent, endpoint: WEBHOOK, request: { headers, body: payload }, response });
  };
  // W02-W05: Waberi Heights 305's manual invoice (deposit 550 + rent 550), paid on the phone.
  const m305 = await db.invoice.findUniqueOrThrow({ where: { id: manualInvoiceId } });
  net.expect("API_PURCHASE", (r) => okReply({ state: "PENDING", referenceId: (r.serviceParams as { transactionInfo: { referenceId: string } }).transactionInfo.referenceId }));
  const w02 = await payWaafi("W02", "initiate WaafiPay on Waberi Heights 305's manual invoice, full balance; the provider answers 'waiting for the customer to approve'", m305.id,
    { phone: "0616666886", amount: m305.balance });
  const ref305 = w02.data.referenceId;
  const authorization = (ref: string, txId: string, amount: number) => ({
    event: "authorization",
    merchant_uid: MERCHANT,
    payment: { transaction_id: txId, amount, currency: "USD", payment_method: "MWALLET_ACCOUNT", status: "APPROVED", reference_id: ref, channel: "EVC Plus", date: "2025-03-18 09:00:00" },
  });
  await deliver("W03", "callback: the customer approved (signed authorization webhook): the payment is recorded and allocated", "evt-sim-0001", authorization(ref305, "WP-SIM-0001", m305.balance));
  await deliver("W04", "the same callback delivered again with the same event id (acknowledged, nothing recorded)", "evt-sim-0001", authorization(ref305, "WP-SIM-0001", m305.balance));
  await deliver("W05", "the same approval re-sent under a new event id (finalize finds the payment; no second payment)", "evt-sim-0002", authorization(ref305, "WP-SIM-0001", m305.balance));
  // W06: Waberi Heights 104 (Abdirahman, PERCENTAGE 10), part-paid online; the provider approves at once.
  const w104Invoice = await db.invoice.findUniqueOrThrow({ where: { id: w104 } });
  net.expect("API_PURCHASE", (r) =>
    okReply({ state: "APPROVED", transactionId: "WP-SIM-0002", referenceId: (r.serviceParams as { transactionInfo: { referenceId: string } }).transactionInfo.referenceId }));
  const w06 = await payWaafi("W06", "initiate WaafiPay on Waberi Heights 104 for 200 of its balance; the provider approves at once", w104Invoice.id, { phone: "616666886", amount: 200 });
  const ref104 = w06.data.referenceId;
  const tx305 = await db.waafiPayTransaction.findUniqueOrThrow({ where: { referenceId: ref305 } });
  const tx104 = await db.waafiPayTransaction.findUniqueOrThrow({ where: { referenceId: ref104 } });
  for (const t of [tx305, tx104]) {
    if (t.financialPaymentId) createdPayments.push(t.financialPaymentId);
    touchedInvoices.add(t.invoiceId);
  }
  /*
   * R01-R02: a full refund of W06 (all of its 200), then the same refund again.
   *
   * CHANGED DELIBERATELY ON 21 DECEMBER 2026 (WaafiPay money fixes, round 2): a WaafiPay refund is now the whole payment
   * only. WaafiPay reverses a purchase whole (API_REVERSAL names the transaction, never an amount), so the old partial
   * refund of 60 returned 200 to the payer while the books said 60; it is refused now, before anything is sent. R01
   * therefore refunds all 200, and R02 still proves the repeat is refused. The 18 November line below is about the money
   * a partial refund kept, which no longer exists.
   *
   * THE INTENT LINE BELOW CHANGED DELIBERATELY ON 18 NOVEMBER 2026. It read "the 140 kept is Other
   * Income", and the owner overruled that at 10:00: "the 140 that stays is rent collected on
   * somebody else'"'"'s behalf... the owner is owed it, less the fee on it. The fee is the company'"'"'s
   * income." His instruction about this very line: it "is now wrong and must change deliberately,
   * with the reason recorded, not quietly re-recorded. A declared expectation that encodes a defect
   * is the most expensive kind, because it defends it."
   */
  const REFUND = "POST /api/v1/admin/financial/payments/:paymentId/refund-waafi";
  const refund = async (name: string, intent: string, paymentId: string, body: { amount?: number }) => {
    const response = await call(paymentCtl.refundWaafiPayment as Handler, { params: { paymentId }, body });
    waafi.push({ step: name, intent, endpoint: REFUND, request: { params: { paymentId }, body }, response });
  };
  net.expect("API_REVERSAL", (r) => okReply({ state: "APPROVED", transactionId: (r.serviceParams as { transactionId: string }).transactionId }));
  await refund("R01", "refund all of W06's 200 through WaafiPay: the payment is REFUNDED, its postings reversed, and the Invoice owes the 200 again", tx104.financialPaymentId!, {});
  await refund("R02", "refund W06 again (refused: already refunded)", tx104.financialPaymentId!, {});
  await cancelStep("C04", "cancel the WaafiPay payment of Waberi Heights 305 (refused: gateway payments are refunded, not cancelled)", tx305.financialPaymentId!, {
    reason: "Tenant asked to pay cash",
  });
  const STATUS = "GET /api/v1/admin/financial/invoices/:invoiceId/waafi-status/:referenceId";
  for (const [name, t] of [["W07", tx305], ["W08", tx104]] as const) {
    waafi.push({
      step: name,
      intent: "transaction status as the payment screen polls it",
      endpoint: STATUS,
      request: { params: { invoiceId: t.invoiceId, referenceId: t.referenceId } },
      response: await call(waafiInvoiceCtl.adminGetWaafiPaymentStatus as Handler, { params: { invoiceId: t.invoiceId, referenceId: t.referenceId } }),
    });
  }
  outputs.push({
    file: "02-payment-allocation/cancellation.json",
    endpoint: `${CANCEL} (request, status and body of each step)`,
    screen: "Payment detail > Cancel payment (by Reversal)",
    value: cancellation,
  });
  outputs.push({
    file: "02-payment-allocation/waafipay.json",
    endpoint: `PUT /settings/waafipay, ${PAY_WAAFI}, ${WEBHOOK}, ${REFUND}, ${STATUS}; plus every call the app made to the (simulated) WaafiPay API`,
    screen: "Settings > WaafiPay; Invoice > Pay with WaafiPay; the provider's callback; Payment > Refund WaafiPay",
    value: { steps: waafi, providerCalls: [...net.served] },
  });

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
      // Recorded as answered: a cancelled payment has no receipt context (404).
      receiptContext: await call(paymentCtl.getPaymentReceiptContextHandler as Handler, { params: { paymentId: id } }),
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
  // Waberi Heights 306 has no Unit Type, so no rate: generate skips Khadija ("create this invoice
  // manually"). The user does that, typing 25 for 306 and keeping every other line's rate.
  const khadijaDraft = oi["draft:khadija"].body as { data: { lines: Array<{ unitId: string; rate: number | null }> } };
  const manualOiBody = {
    ownerId: ownerId("khadija"),
    month: "2025-03",
    dueDate: "2025-03-25",
    lines: khadijaDraft.data.lines.map((l) => ({ unitId: l.unitId, rate: l.rate ?? 25 })),
  };
  oi["manual:khadija"] = ok(await call(ownerInvoiceCtl.createOwnerInvoiceHandler as Handler, { body: manualOiBody }), "manual owner invoice");
  const marchOwnerInvoices = await db.ownerInvoice.findMany({ where: { companyId: company.id, periodKey: "2025-03" }, orderBy: { id: "asc" } });
  for (const o of marchOwnerInvoices) {
    oi[`detail:${o.invoiceNumber}`] = ok(await call(ownerInvoiceCtl.getOwnerInvoiceById as Handler, { params: { ownerInvoiceId: o.id } }), "owner invoice detail");
  }
  outputs.push({
    file: "02-payment-allocation/owner-invoices-2025-03.json",
    endpoint: "GET /financial/owner-invoices/draft?ownerId&month (every Owner), GET …/generate/preview, POST …/generate, POST /financial/owner-invoices (Khadija, by hand), GET …/owner-invoices/:id",
    screen: "Owner Invoices: draft lines (rate, rate source), Generate, New Owner Invoice, invoice detail and PDF data",
    value: oi,
  });

  // Cancelling an Owner Invoice payment that was taken from the Owner's balance (seed: Abdirahman's
  // January Owner Invoice, paid from his Owner Ledger balance on 12 Feb).
  log("  Owner Invoice payment from the balance: cancel");
  const balancePaid = await db.ownerInvoicePayment.findFirstOrThrow({
    where: { companyId: company.id, source: "OWNER_BALANCE", isCancelled: false, ownerInvoice: { periodKey: "2025-01" } },
    orderBy: { id: "asc" },
  });
  const OIP = "/api/v1/admin/financial/owner-invoice-payments/:paymentId";
  const oiCancel: Record<string, Call> = {};
  oiCancel["before"] = ok(await call(ownerInvoiceCtl.getOwnerInvoicePaymentById as Handler, { params: { paymentId: balancePaid.id } }), "owner invoice payment");
  oiCancel["cancel"] = ok(
    await call(ownerInvoiceCtl.cancelOwnerInvoicePaymentHandler as Handler, { params: { paymentId: balancePaid.id }, body: { reason: "Owner asked to pay this invoice by bank transfer instead" } }),
    "cancel owner invoice payment",
  );
  oiCancel["cancel-again"] = await call(ownerInvoiceCtl.cancelOwnerInvoicePaymentHandler as Handler, { params: { paymentId: balancePaid.id }, body: { reason: "Second attempt" } });
  oiCancel["after"] = ok(await call(ownerInvoiceCtl.getOwnerInvoicePaymentById as Handler, { params: { paymentId: balancePaid.id } }), "owner invoice payment after");
  oiCancel["invoice-after"] = ok(await call(ownerInvoiceCtl.getOwnerInvoiceById as Handler, { params: { ownerInvoiceId: balancePaid.ownerInvoiceId } }), "owner invoice after");
  outputs.push({
    file: "02-payment-allocation/owner-invoice-payment-cancel.json",
    endpoint: `GET ${OIP}, POST ${OIP}/cancel (twice), GET ${OIP}, GET /financial/owner-invoices/:id`,
    screen: "Owner Invoice > Payments > Cancel (a payment taken from the Owner's balance)",
    value: oiCancel,
  });

  // ---------------------------------------------------------------- WaafiPay M1 probes (ADR-040 H9)
  // Two cases the main WaafiPay steps never reach, run after every other write so they shift no
  // earlier record. Their own output; their money effects show in the statements and books below.
  //   W09: the signed authorization webhook reports an amount that is not the transaction's.
  //   W10: the customer approves after staff cancelled the attempt.
  log("  WaafiPay M1 probes: webhook amount mismatch; approval after a staff cancel");
  const m1: Array<{ step: string; intent: string; endpoint: string; request: unknown; response: Call }> = [];
  const probePay = async (name: string, intent: string, invoiceId: string, body: { phone: string; amount: number }) => {
    const response = await call(waafiInvoiceCtl.adminPayInvoiceWaafi as Handler, { params: { invoiceId }, body });
    m1.push({ step: name, intent, endpoint: PAY_WAAFI, request: { params: { invoiceId }, body }, response });
    return (response.body as { data: { referenceId: string } }).data.referenceId;
  };
  const probeDeliver = async (name: string, intent: string, eventId: string, payload: Record<string, unknown>) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", SIGNING_SECRET).update(`${timestamp}.${eventId}.${JSON.stringify(payload)}`).digest("hex");
    const headers = { "x-webhook-timestamp": timestamp, "x-webhook-event-id": eventId, "x-webhook-signature": signature };
    const response = await call(waafiWebhookCtl.waafiPayCallbackWebhook as Handler, { body: payload, headers });
    m1.push({ step: name, intent, endpoint: WEBHOOK, request: { headers, body: payload }, response });
  };
  const pendingReply = (r: Record<string, unknown>) => okReply({ state: "PENDING", referenceId: (r.serviceParams as { transactionInfo: { referenceId: string } }).transactionInfo.referenceId });
  const w201 = inv("Waberi Heights|201");
  net.expect("API_PURCHASE", pendingReply);
  const ref201 = await probePay("W09a", "initiate WaafiPay on Waberi Heights 201 for 100; the provider answers 'waiting for the customer to approve'", w201.id, { phone: "616666886", amount: 100 });
  await probeDeliver("W09b", "a correctly signed approval webhook whose amount (1.00) is not the transaction's 100", "evt-sim-0009", authorization(ref201, "WP-SIM-0009", 1));
  const w202 = inv("Waberi Heights|202");
  net.expect("API_PURCHASE", pendingReply);
  const ref202 = await probePay("W10a", "initiate WaafiPay on Waberi Heights 202 for 80; the provider answers 'waiting for the customer to approve'", w202.id, { phone: "616666886", amount: 80 });
  const CANCEL_WAAFI = "POST /api/v1/admin/financial/invoices/:invoiceId/waafi-cancel/:referenceId";
  m1.push({
    step: "W10b",
    intent: "staff cancel the attempt while it is waiting",
    endpoint: CANCEL_WAAFI,
    request: { params: { invoiceId: w202.id, referenceId: ref202 } },
    response: await call(waafiInvoiceCtl.adminCancelWaafiPayment as Handler, { params: { invoiceId: w202.id, referenceId: ref202 } }),
  });
  await probeDeliver("W10c", "the customer approves anyway: the signed approval webhook for the cancelled attempt (80, the transaction's amount)", "evt-sim-0010", authorization(ref202, "WP-SIM-0010", 80));
  const m1After: Record<string, unknown> = {};
  for (const [label, ref, invoiceId] of [["W09", ref201, w201.id], ["W10", ref202, w202.id]] as const) {
    const gatewayPayments = await db.financialPayment.findMany({ where: { companyId: company.id, gatewayReference: ref }, orderBy: { id: "asc" } });
    m1After[label] = {
      status: await call(waafiInvoiceCtl.adminGetWaafiPaymentStatus as Handler, { params: { invoiceId, referenceId: ref } }),
      invoice: ok(await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId } }), "invoice after probe"),
      payments: await Promise.all(gatewayPayments.map(async (p) => ok(await call(paymentCtl.getPaymentById as Handler, { params: { paymentId: p.id } }), "probe payment"))),
    };
  }
  outputs.push({
    file: "02-payment-allocation/waafipay-m1-probes.json",
    endpoint: `${PAY_WAAFI}, ${WEBHOOK}, ${CANCEL_WAAFI}; then ${STATUS}, GET /invoices/:id and GET /payments/:id for each probe`,
    screen: "Invoice > Pay with WaafiPay; the provider's callback; Cancel WaafiPay attempt",
    value: { steps: m1, after: m1After },
  });

  // ---------------------------------------------------------------- M9 probe (invoice hard delete)
  // An April invoice for Waberi Heights 305, issued early by mistake, then DELETEd (the only
  // HardDeleteConfirmDialog in the web app calls this), then cancelled, which is the correction
  // that remains. In the demo every invoice is in the books, so the delete is refused as "in the
  // books"; the fault hook scripts/golden-master/faults/m9-unposted-probe-invoice.ts leaves this one
  // invoice unposted (as a swallowed posting failure would), which is when the delete destroys it.
  log("  invoice hard delete (M9 probe), then cancel");
  const m9Body = {
    tenantId: t305,
    unitId: unitId("Waberi Heights|305"),
    leaseId: lease305.id,
    includeRent: true,
    rentAmount: 550,
    includeSecurityDeposit: false,
    rentPeriod: "MONTHLY",
    dueDate: "2025-04-05",
    periodStartDate: "2025-04-01",
    periodEndDate: "2025-04-30",
    notes: "M9 probe: April rent issued early by mistake",
  };
  const m9Created = ok(await call(invoiceCtl.createInvoice as Handler, { body: m9Body }), "M9 probe invoice");
  const m9Id = idOf(m9Created);
  const m9: Record<string, unknown> = { create: { request: m9Body, response: m9Created } };
  m9.delete = await call(invoiceCtl.deleteInvoice as Handler, { params: { invoiceId: m9Id } });
  m9.afterDelete = await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId: m9Id } });
  m9.cancel = await call(invoiceCtl.cancelInvoice as Handler, { params: { invoiceId: m9Id }, body: { reason: "Issued early by mistake" } });
  m9.afterCancel = await call(invoiceCtl.getInvoiceById as Handler, { params: { invoiceId: m9Id } });
  outputs.push({
    file: "01-invoice-generation/invoice-delete-m9-probe.json",
    endpoint: "POST /financial/invoices, DELETE /financial/invoices/:invoiceId, GET /invoices/:id, POST /invoices/:id/cancel, GET /invoices/:id",
    screen: "Invoice detail > Delete permanently (HardDeleteConfirmDialog), then Cancel invoice",
    value: m9,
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

  // Cash & Bank as its screens show it: every account's balance, and each account's latest 50
  // movements. Refunds, cancellations and WaafiPay write here directly (postCashAndBank), and the
  // trial balance and journal lines are drawn from the journal, not from these movements.
  log("  Cash & Bank: balances and latest movements");
  const cashBank: Record<string, Call> = {
    list: ok(await call(accountCtl.listAccounts as Handler, {}), "cash and bank accounts"),
  };
  for (const a of [...accounts].sort((x, y) => (x.code ?? x.name).localeCompare(y.code ?? y.name))) {
    cashBank[a.code ?? a.name] = ok(await call(accountCtl.getAccountById as Handler, { params: { accountId: a.id } }), "cash and bank account");
  }
  outputs.push({
    file: "04-trial-balance/cash-and-bank.json",
    endpoint: "GET /api/v1/admin/financial/accounts, GET /api/v1/admin/financial/accounts/:accountId (every account; latest 50 movements, createdAt desc)",
    screen: "Financial > Cash & Bank: account balances and each account's movements",
    value: cashBank,
  });

  log("  journal lines: every line, natural keys");
  outputs.push({
    file: "04-trial-balance/journal-lines.json",
    endpoint: "(database read) JournalEntry + JournalLine for the Company; what the trial balance, ledger account history and journal screens are drawn from",
    screen: "Accounting > Ledger account history / Journal entry detail (one row per journal line)",
    value: await journalLines(db, company.id),
  });

  // The M4 alarm (Tier 2): every books posting failure that the code caught and carried on from.
  // Read raw, so this output also runs on code that predates the PostingFailure collection (then
  // it is empty). Empty on the demo scenario, where nothing fails; a fault run fills it.
  log("  posting-failure alarms");
  outputs.push({
    file: "05-alarms/posting-failures.json",
    endpoint: "(database read) PostingFailure for the Company, in creation order; what the operator's alarm query returns",
    screen: "none (operator query: the M4 alarm record)",
    value: await postingFailures(db, company.id),
  });

  // ================================================================ appended steps (F3, ./extensions)
  // Each runs after stage 05, in EXTENSION_STEPS order, and writes only its own directory. Empty list: nothing runs,
  // nothing is called, and the run is exactly the core scenario's.
  const loaders = loaderProblems(STEP_REGISTRY, Object.keys(STEP_LOADERS));
  if (loaders.length) throw new Error(`golden-master extension loaders refused:\n  ${loaders.join("\n  ")}`);
  if (EXTENSION_STEPS.length) {
    const coreDirs = new Set(outputs.map((o) => o.file.split("/")[0]));
    const problems = registryProblems(EXTENSION_STEPS, coreDirs);
    if (problems.length) throw new Error(`golden-master extension registry refused:\n  ${problems.join("\n  ")}`);
    await hooks.beforeExtensions?.();
    const ctx: ExtensionContext = {
      db,
      log,
      net,
      company: { id: company.id },
      user,
      call,
      ok,
      booksAfter: async () => ({
        trialBalance: ok(await call(accountingCtl.getTrialBalance as Handler, { query: { asOf: "2025-03-31" } }), "trial balance"),
        journalLines: await journalLines(db, company.id),
        cashAndBank: await (async () => {
          const list = ok(await call(accountCtl.listAccounts as Handler, {}), "cash and bank accounts");
          const byAccount: Record<string, Call> = { list };
          const all = await db.account.findMany({ where: { companyId: company.id } });
          for (const a of [...all].sort((x, y) => (x.code ?? x.name).localeCompare(y.code ?? y.name))) {
            byAccount[a.code ?? a.name] = ok(await call(accountCtl.getAccountById as Handler, { params: { accountId: a.id } }), "cash and bank account");
          }
          return byAccount;
        })(),
      }),
    };
    for (const step of EXTENSION_STEPS) {
      log(`  appended step ${step.dir}: ${step.name}`);
      const { run } = await step.load();
      const written = await run(ctx);
      const refused = stepOutputProblems(step, written);
      if (refused.length) throw new Error(`golden-master appended step refused:\n  ${refused.join("\n  ")}`);
      for (const o of written) outputs.push({ ...o, file: `${step.dir}/${o.file}`, extension: step.dir });
    }
  }

  return outputs;
}

/** PostingFailure rows (raw collection read), the source resolved to its natural key. */
async function postingFailures(db: PrismaClient, companyId: string): Promise<unknown[]> {
  let rows: Array<Record<string, unknown>>;
  // #159: the PostgreSQL client HAS $runCommandRaw (it throws), so the arm is read from the switch the app reads.
  if ((process.env.SUKAAN_DB || "").toLowerCase() !== "postgres") {
    const raw = (await db.$runCommandRaw({ find: "PostingFailure", filter: { companyId: { $oid: companyId } }, sort: { _id: 1 } })) as {
      cursor?: { firstBatch?: Array<Record<string, unknown>> };
    };
    rows = raw.cursor?.firstBatch ?? [];
  } else {
    // #159: the PostgreSQL arm has no raw command; the same rows through the model, in the same (id) order.
    rows = await (db as unknown as { postingFailure: { findMany: (a: unknown) => Promise<Array<Record<string, unknown>>> } }).postingFailure.findMany({
      where: { companyId },
      orderBy: { id: "asc" },
    });
  }
  const invoices = await db.invoice.findMany({ where: { companyId }, select: { id: true, invoiceNumber: true } });
  const invoiceNumber = new Map(invoices.map((i) => [i.id, i.invoiceNumber]));
  return rows.map((r) => {
    const sourceId = typeof r.sourceId === "string" ? r.sourceId : null;
    return {
      operation: r.operation,
      sourceType: r.sourceType,
      source: sourceId ? invoiceNumber.get(sourceId) ?? sourceId : null,
      errorName: r.errorName,
      errorMessage: r.errorMessage,
    };
  });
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
  const unit = new Map(units.map((u) => [u.id, `${u.building!.name}|${u.unitNumber}`]));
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
