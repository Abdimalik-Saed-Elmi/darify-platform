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

export async function runScenario(db: PrismaClient, log: (m: string) => void): Promise<Output[]> {
  const [{ DEMO_ADMIN_EMAIL, DEMO_COMPANY_EMAIL }, invoiceCtl, paymentCtl, ownerCtl, accountingCtl] = await Promise.all([
    import("../../src/prisma/demo-company"),
    import("../../src/controller/admin/financial/InvoiceController"),
    import("../../src/controller/admin/financial/PaymentController"),
    import("../../src/controller/admin/owner/OwnerFinanceController"),
    import("../../src/controller/admin/accounting/AccountingController"),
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
    const req = { params: input.params ?? {}, query: input.query ?? {}, body: input.body ?? {}, user, headers: {}, ip: "127.0.0.1" };
    await handler(req as unknown as Request, res as unknown as Response);
    return { status, body };
  };
  const ok = (c: Call, what: string) => {
    if (c.status >= 300) throw new Error(`${what} failed: ${c.status} ${JSON.stringify(c.body)}`);
    return c;
  };

  const outputs: Output[] = [];
  const unitKey = (u: { unitNumber: string; building: { name: string } }) => `${u.building.name}|${u.unitNumber}`;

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
  const step = async (name: string, intent: string, endpoint: string, handler: Handler, body: unknown) => {
    const response = await call(handler, { body });
    transcript.push({ step: name, intent, endpoint, request: body, response });
    const data = (response.body as { data?: { id?: string; successes?: Array<{ paymentId: string }> } } | undefined)?.data;
    if (data?.id) createdPayments.push(data.id);
    for (const s of data?.successes ?? []) createdPayments.push(s.paymentId);
    const items = Array.isArray((body as { payments?: unknown[] }).payments) ? (body as { payments: Array<{ invoiceId: string }> }).payments : [body as { invoiceId: string }];
    for (const it of items) touchedInvoices.add(it.invoiceId);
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
