/**
 * F2 (phase 3; owner ruling 2, 16 Dec): TWO PAYMENTS ON ONE INVOICE, BOTH PASSING THE BALANCE CHECK, ON A REAL
 * POSTGRESQL.
 *
 * `POST /financial/payments` (PaymentController.createPayment) reads the Invoice and splits the amount over its
 * charges OUTSIDE its transaction, so two submits at once both see the whole balance. Inside the transaction
 * `assertNotOverpaid` (rent-postings.service.ts) re-reads the Invoice's payments, and `recomputeInvoiceTotals`
 * writes the Invoice. On MongoDB the two transactions both write that Invoice document, so the second is aborted
 * with a write conflict and re-run, and its re-run's `assertNotOverpaid` sees the first payment and refuses it:
 * "two submits of the same payment cannot both pass (the second one's retry sees the first)".
 *
 * Here the handler is called as Express calls it, through the process's real client on PostgreSQL, and the two
 * requests are forced to overlap (src/test-support/pg-race.ts: A is held after its transaction's work, before it
 * commits, until B waits on A's row lock). Two shapes:
 *   - THE WORST CASE: two Cash & Bank Accounts and two typed receipt numbers, so the two transactions share no
 *     row before the Invoice itself;
 *   - THE COMMON CASE: one Account and counter receipt numbers.
 * In both, MongoDB's answer is asserted: one 201, one 400 naming the overpaid charge, one Payment row, the Invoice
 * PAID with paidAmount 100 and balance 0, and the cash in the Accounts 100 in total.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `f2_payment_<pid>`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `f2_payment_${process.pid}`;
const C = hexId(0xc0f2a);
const USER = hexId(0x05e4);
const TENANT = hexId(0x7e4a);
const UNIT = hexId(0x0417);
const METHOD = hexId(0x3e7d);
const NOW = new Date("2026-12-16T10:00:00.000Z");

type Reply = { status: number; body: Record<string, unknown> };

let raw: Raw;
let createPayment: typeof import("@/business/pm/payments/infrastructure/payment-handlers").createPayment;
let prisma: { $disconnect: () => Promise<void> };

describe.skipIf(!PG_URL)("F2: two payments on one invoice on a real PostgreSQL", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "company", { id: C, name: "F2 Lettings", phone: "1", email: "f2@example.test", country: "SO", city: "Mogadishu", currency: "USD", timezone: "UTC", updated_at: NOW });
    await insertRow(raw, SCHEMA, "tenant", { id: TENANT, company_id: C, is_deleted: false, updated_at: NOW });
    await insertRow(raw, SCHEMA, "payment_method", { id: METHOD, company_id: C, name: "Cash", is_active: true, is_deleted: false, updated_at: NOW });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    createPayment = (await import("@/business/pm/payments/infrastructure/payment-handlers")).createPayment;
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  let n = 0;
  const account = async () => {
    const id = hexId(0xacc000 + ++n);
    await insertRow(raw, SCHEMA, "account", { id, company_id: C, name: `F2 till ${n}`, balance: 0, is_active: true, is_deleted: false, updated_at: NOW });
    return id;
  };
  /** An Invoice of 100, all of it water (no rent: no Owner, no fee), open. */
  const invoice = async () => {
    const id = hexId(0x1a000 + ++n);
    await insertRow(raw, SCHEMA, "invoice", {
      id, company_id: C, tenant_id: TENANT, unit_id: UNIT, invoice_number: `INV-F2-${n}`,
      total_amount: 100, rent_amount: 0, water_amount: 100, balance: 100, paid_amount: 0, status: "PENDING",
      due_date: new Date("2026-12-31T00:00:00.000Z"), period_start_date: new Date("2026-12-01T00:00:00.000Z"), period_end_date: new Date("2026-12-31T00:00:00.000Z"),
      is_deleted: false, updated_at: NOW,
    });
    return id;
  };

  const pay = (invoiceId: string, accountId: string, receiptNumber?: string) => async (): Promise<Reply> => {
    const reply: Reply = { status: 200, body: {} };
    const res = {
      status(c: number) { reply.status = c; return res; },
      json(b: Record<string, unknown>) { reply.body = b; return res; },
    };
    const body = { invoiceId, tenantId: TENANT, amount: 100, paymentMethodId: METHOD, accountId, paymentMonth: "2026-12", paidAt: "2026-12-16T09:00:00.000Z", ...(receiptNumber ? { receiptNumber } : {}) };
    await createPayment({ user: { id: USER, companyId: C, role: "ADMIN" }, body, params: {}, query: {} } as never, res as never);
    return reply;
  };

  const state = async (invoiceId: string, accounts: string[]) => ({
    invoice: (await raw.$queryRawUnsafe<Array<{ paid_amount: number; balance: number; status: string }>>(`SELECT paid_amount, balance, status::text AS status FROM invoice WHERE id = $1`, invoiceId))[0],
    payments: (await raw.$queryRawUnsafe<Array<{ n: number; sum: number | null }>>(`SELECT count(*)::int AS n, sum(amount) AS sum FROM financial_payment WHERE invoice_id = $1`, invoiceId))[0],
    cash: (await raw.$queryRawUnsafe<Array<{ sum: number | null }>>(`SELECT sum(balance) AS sum FROM account WHERE id = ANY($1::text[])`, accounts))[0].sum,
  });

  const expectMongoAnswer = (out: Awaited<ReturnType<typeof race<Reply, Reply>>>, after: Awaited<ReturnType<typeof state>>) => {
    const replies = [out.a, out.b].map((s) => (s.ok ? s.value.status : `threw ${s.error.message}`));
    expect(replies).toEqual([201, 400]);
    if (out.b.ok) expect(String(out.b.value.body.error)).toMatch(/This would pay 200\.00 of water .* which billed only 100\.00/);
    expect(after.payments).toEqual({ n: 1, sum: 100 });
    expect(after.invoice).toEqual({ paid_amount: 100, balance: 0, status: "PAID" });
    expect(after.cash).toBe(100);
    expect(out.attempts).toEqual({ A: 1, B: 2 });
  };

  it("two Accounts, two typed receipt numbers: one payment is recorded, the other is refused as overpaying the water", async () => {
    const inv = await invoice();
    const [a1, a2] = [await account(), await account()];
    const out = await race(raw, SCHEMA, pay(inv, a1, "F2-R-1"), pay(inv, a2, "F2-R-2"));
    const after = await state(inv, [a1, a2]);
    record("payment-two-accounts-typed-receipts", { ...out, after });
    expectMongoAnswer(out, after);
  });

  it("one Account, counter receipt numbers: one payment is recorded, the other is refused as overpaying the water", async () => {
    const inv = await invoice();
    const a = await account();
    const out = await race(raw, SCHEMA, pay(inv, a), pay(inv, a));
    const after = await state(inv, [a]);
    record("payment-one-account-counter-receipts", { ...out, after });
    expectMongoAnswer(out, after);
  });
});
