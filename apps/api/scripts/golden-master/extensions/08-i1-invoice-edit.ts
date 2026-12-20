/**
 * APPENDED STEP I1 (issue #222, P3 M02; plan 02 section 3, M02's "add" column): AN INVOICE IS EDITED, THEN PAID -
 * against the books the core scenario and step C1 left, on the demo company, at the frozen "today" of 2025-03-18.
 *
 *   1. the March Invoice with the lowest number that has rent, one rent period at most, no Payment and is not cancelled
 *      has its rent raised by 25.50 (PUT /financial/invoices/:invoiceId): totals, balance and status recomputed, its
 *      journal entry reversed and posted again;
 *   2. a Payment of everything on it but its rent, and 40 more (POST /financial/payments): an edit that leaves the total
 *      below the amount paid is refused (400);
 *   3. the rent is raised again, by 10, with the Payment on the Invoice: paidAmount stays, the balance grows;
 *   4. the rest is paid: PAID, balance 0; a further edit of its rent is refused (409);
 *   5. the Invoice, and the books after (every journal line among them).
 *
 * Every call goes through ../handlers/invoices.ts and ../handlers/payments.ts, as the demo admin.
 */
import { invoiceHandlers } from "../handlers/invoices";
import { paymentHandlers } from "../handlers/payments";
import type { Call } from "../scenario";
import type { ExtensionContext, ExtensionOutput } from "./index";

const STEP = "I1 invoice edit then pay";
const cents = (n: number) => Math.round(n * 100) / 100;

export async function run(ctx: ExtensionContext): Promise<ExtensionOutput[]> {
  const invoices = await invoiceHandlers();
  const payments = await paymentHandlers();
  const { call, ok, db, company } = ctx;
  const transcript: Array<{ step: string; request: unknown; response: Call }> = [];
  const record = (step: string, request: unknown, response: Call) => {
    transcript.push({ step, request, response });
    return response;
  };
  const refused = (c: Call, status: number, what: string) => {
    if (c.status !== status) throw new Error(`${STEP}: ${what} answered ${c.status}, not ${status}`);
  };

  const open = await db.invoice.findMany({
    where: {
      companyId: company.id,
      isDeleted: false,
      status: { in: ["PENDING", "OVERDUE"] },
      rentAmount: { gt: 40 },
      periodStartDate: { gte: new Date("2025-02-27T00:00:00.000Z"), lt: new Date("2025-04-01T00:00:00.000Z") },
      payments: { none: {} },
    },
    orderBy: { invoiceNumber: "asc" },
  });
  const chosen = open.find((i) => !Array.isArray(i.rentPeriods) || i.rentPeriods.length <= 1);
  if (!chosen) throw new Error(`${STEP}: no unpaid March Invoice with rent`);
  const invoiceId = chosen.id;
  const rent = chosen.rentAmount ?? 0;

  const edit = (body: object) => call(invoices.updateInvoice, { params: { invoiceId }, body });
  const cash = await db.account.findFirstOrThrow({ where: { companyId: company.id, code: "CASH", isDeleted: false } });
  const method = await db.paymentMethod.findFirstOrThrow({ where: { companyId: company.id, name: "Cash", isDeleted: false } });
  const pay = (amount: number, paidAt: string) =>
    call(payments.createPayment, { body: { invoiceId, tenantId: chosen.tenantId, unitId: chosen.unitId, amount, paymentMonth: "2025-03", accountId: cash.id, paymentMethodId: method.id, paidAt } });
  const balance = async () => (await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).balance;

  // 1. the rent raised
  const first = { rentAmount: cents(rent + 25.5), notes: "I1: rent corrected" };
  ok(record("raise the rent by 25.50", first, await edit(first)), "I1 first edit");
  // 2. a Payment, then an edit below what is paid: the total keeps the utility charges, so they are paid with 40 of the rent
  const part = cents(chosen.totalAmount - rent + 40);
  ok(record("pay all but the rent, and 40 of the rent", { amount: part }, await pay(part, "2025-03-14T09:00:00.000Z")), "I1 first payment");
  const below = { includeSecurityDeposit: false, rentAmount: 1 };
  refused(record("lower the rent to 1, under the 40 of it already paid", below, await edit(below)), 400, "an edit below the amount paid");
  // 3. the rent raised with a Payment on the Invoice
  const second = { rentAmount: cents(rent + 35.5) };
  ok(record("raise the rent by another 10, with that paid", second, await edit(second)), "I1 second edit");
  // 4. the rest paid, then an edit refused
  const rest = await balance();
  ok(record("pay the rest", { amount: rest }, await pay(rest, "2025-03-17T09:00:00.000Z")), "I1 second payment");
  const late = { rentAmount: rent };
  refused(record("edit the rent of the paid Invoice", late, await edit(late)), 409, "an edit of a paid Invoice's rent");

  // 5. what is left
  const detail = ok(await call(invoices.getInvoiceById, { params: { invoiceId } }), "I1 invoice detail");
  return [
    { file: "transcript.json", endpoint: "PUT /financial/invoices/:invoiceId; POST /financial/payments", screen: "Invoices: edit an Invoice; Payments: record a Payment", value: transcript },
    { file: "invoice.json", endpoint: "GET /financial/invoices/:invoiceId", screen: "Invoice detail drawer", value: detail },
    { file: "books-after.json", endpoint: "GET /accounting/trial-balance?asOf=2025-03-31; journal lines; GET /financial/accounts(/:accountId)", screen: "Accounting: trial balance; Cash & Bank", value: await ctx.booksAfter() },
  ];
}
