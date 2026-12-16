import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * F2 (phase 3; owner ruling 2, 16 Dec): THE POSTGRESQL TWIN OF utility-bill-reminder.race.mongo.test.ts (ticket 90,
 * a cancel racing the send; ticket 96, a mark-paid racing it).
 *
 * `deliverUtilityBillChannels` reads the bill, checks it is DRAFT or SENT, sends, and then marks it SENT with a
 * CONDITIONAL write. A cancel (or mark-paid) landing in between must win: the bill is never SENT with
 * is_voided true, nothing is sent once the bill has left DRAFT/SENT, and the reason names what happened. As in the
 * mongo twin the interleaving is made deterministic by running the other route's exact write INSIDE a stub the send
 * path calls: the email sender (lands while the message is out) or the SMS-actor lookup (lands after the check,
 * before the first message). No message can leave: every sender is a stub. The service runs on the process's real
 * client on PostgreSQL.
 *
 * The mongo twin's legacy cases (no `isVoided` field, `isVoided: null`) cannot be stored here: `is_voided` is
 * NOT NULL DEFAULT false on PostgreSQL (migrations-postgres/0001).
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `f2_reminder_<pid>`.
 */
const env = vi.hoisted(() => ({ hook: { beforeSend: null as null | (() => Promise<void>), duringSend: null as null | (() => Promise<void>) } }));

vi.mock("@/services/messaging/logged-send", () => ({
  sendEmailLogged: vi.fn(async () => {
    if (env.hook.duringSend) await env.hook.duringSend();
    return { success: true };
  }),
  sendWhatsAppLogged: vi.fn(async () => ({ success: false, error: "stub" })),
}));
vi.mock("@/services/sms/sms-outbound.service", () => ({
  sendSmsLogged: vi.fn(async () => ({ status: "FAILED", failureReason: "stub" })),
}));
vi.mock("@/services/integration/company-email", () => ({
  isUtilityEmailConfigured: () => true,
  resolveUtilityResendConfig: async () => ({}),
}));
vi.mock("@/services/messaging/sms-actor", () => ({
  resolveSmsActorUserId: vi.fn(async () => {
    if (env.hook.beforeSend) await env.hook.beforeSend();
    return null;
  }),
}));
vi.mock("@/services/company-currency", () => ({ companyCurrency: async () => "USD" }));

import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, record, type Raw } from "@/test-support/pg-race";

const SCHEMA = `f2_reminder_${process.pid}`;
const NOW = new Date("2026-12-16T10:00:00.000Z");
const utilityCompanyId = hexId(0x0d1);
const parentCompanyId = hexId(0x0d2);
const utilityCustomerId = hexId(0x0d3);

type Reminder = typeof import("./utility-bill-reminder.service");
let raw: Raw;
let prisma: import("@prisma/client").PrismaClient;
let svc: Reminder;
let sendEmailLogged: ReturnType<typeof vi.fn>;

describe.skipIf(!PG_URL)("F2: a cancel or a mark-paid racing the send, on a real PostgreSQL (twin of tickets 90 and 96)", { timeout: 60_000 }, () => {
  let n = 0;
  // The cancel route's write, verbatim (UtilityBillController.deleteUtilityBill; conditional since ticket 96).
  const cancel = (id: string) => prisma.utilityBill.updateMany({ where: { id, status: { in: ["DRAFT", "SENT"] } }, data: { status: "CANCELLED", isVoided: true } });
  // Mark-paid's write, verbatim (UtilityBillController.markUtilityBillPaid).
  const markPaid = (id: string) =>
    prisma.utilityBill.updateMany({ where: { id, status: { in: ["DRAFT", "SENT"] } }, data: { status: "PAID", paidAt: new Date(), paidAmount: 120, paidMethod: "CASH" } });
  const makeBill = async (status: "DRAFT" | "SENT") => {
    const id = hexId(0xb222 + ++n);
    await insertRow(raw, SCHEMA, "utility_bill", {
      id, bill_number: `UB-F2-${n}`, utility_company_id: utilityCompanyId, utility_customer_id: utilityCustomerId, company_id: parentCompanyId,
      previous_reading: 0, current_reading: 60, units_used: 60, rate_per_unit: 2, unit_label: "kWh", usage_cost: 120, total_amount: 120, status, updated_at: NOW,
    });
    return { id };
  };
  const read = async (id: string) => (await raw.$queryRawUnsafe<Array<{ status: string; is_voided: boolean }>>(`SELECT status::text AS status, is_voided FROM utility_bill WHERE id = $1`, id))[0];
  const send = (billId: string) => svc.sendUtilityBillToTenant({ utilityCompanyId, parentCompanyId, billId, channels: ["email"], toEmail: "t@example.test" });
  const remind = (billId: string) => svc.sendUtilityBillReminder({ utilityCompanyId, parentCompanyId, billId, channels: ["email"], toEmail: "t@example.test" });

  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "utility_company", { id: utilityCompanyId, name: "Race Water", type: "WATER", company_id: parentCompanyId, updated_at: NOW });
    await insertRow(raw, SCHEMA, "utility_customer", { id: utilityCustomerId, house_no: "A1", customer_name: "Race Tenant", utility_company_id: utilityCompanyId, company_id: parentCompanyId, updated_at: NOW });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    svc = await import("./utility-bill-reminder.service");
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
    sendEmailLogged = (await import("@/services/messaging/logged-send")).sendEmailLogged as unknown as ReturnType<typeof vi.fn>;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    env.hook.beforeSend = null;
    env.hook.duringSend = null;
    sendEmailLogged.mockClear();
  });

  it("control: with no cancel, a DRAFT bill is sent and becomes SENT, is_voided false", async () => {
    const bill = await makeBill("DRAFT");
    const { results } = await send(bill.id);
    expect(results).toEqual([{ channel: "email", success: true }]);
    expect(await read(bill.id)).toEqual({ status: "SENT", is_voided: false });
    expect(sendEmailLogged).toHaveBeenCalledTimes(1);
  });

  it("a cancel landing while the message is out leaves the bill CANCELLED - never SENT with is_voided true", async () => {
    const bill = await makeBill("SENT");
    env.hook.duringSend = async () => {
      await cancel(bill.id);
    };
    await send(bill.id);
    const row = await read(bill.id);
    record("reminder-cancel-during-send", { row });
    expect(row).toEqual({ status: "CANCELLED", is_voided: true });
  });

  it("a cancel landing after the check and before the first message sends nothing", async () => {
    const bill = await makeBill("DRAFT");
    env.hook.beforeSend = async () => {
      await cancel(bill.id);
    };
    const { results } = await send(bill.id);
    expect(sendEmailLogged).not.toHaveBeenCalled();
    expect(results.every((r) => !r.success)).toBe(true);
    expect(results[0].error).toMatch(/cancelled while it was being sent/);
    expect(await read(bill.id)).toEqual({ status: "CANCELLED", is_voided: true });
  });

  it("a reminder whose bill is cancelled after the check sends nothing", async () => {
    const bill = await makeBill("SENT");
    env.hook.beforeSend = async () => {
      await cancel(bill.id);
    };
    const { results } = await remind(bill.id);
    expect(sendEmailLogged).not.toHaveBeenCalled();
    expect(results.every((r) => !r.success)).toBe(true);
  });

  it("mark-paid landing after the check and before the first message: nothing sent, and the reason says paid", async () => {
    const bill = await makeBill("DRAFT");
    env.hook.beforeSend = async () => {
      await markPaid(bill.id);
    };
    const { results, statusWritten } = await send(bill.id);
    record("reminder-mark-paid-before-send", { results, statusWritten });
    expect(sendEmailLogged).not.toHaveBeenCalled();
    expect(statusWritten).toBe(false);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ channel: "email", success: false });
    expect(results[0].error).toMatch(/paid/);
    expect(results[0].error).not.toMatch(/cancel/i);
    expect((await read(bill.id)).status).toBe("PAID");
  });

  it("mark-paid landing while the message is out: the bill stays PAID, not written back to SENT", async () => {
    const bill = await makeBill("SENT");
    env.hook.duringSend = async () => {
      await markPaid(bill.id);
    };
    const { statusWritten } = await send(bill.id);
    expect(statusWritten).toBe(false);
    expect(await read(bill.id)).toEqual({ status: "PAID", is_voided: false });
  });

  it("a reminder whose bill is paid after the check sends nothing, and says paid", async () => {
    const bill = await makeBill("SENT");
    env.hook.beforeSend = async () => {
      await markPaid(bill.id);
    };
    const { results } = await remind(bill.id);
    expect(sendEmailLogged).not.toHaveBeenCalled();
    expect(results[0].error).toMatch(/paid while the reminder/);
  });
});
