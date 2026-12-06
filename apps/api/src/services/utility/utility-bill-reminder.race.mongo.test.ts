import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * TICKET 90 - a cancel racing the send, against a REAL local mongod with synthetic data only.
 *
 * `deliverUtilityBillChannels` reads the bill, checks it is DRAFT or SENT, sends the messages, and
 * then `sendUtilityBillToTenant` wrote `status: SENT` BY ID. The cancel route writes
 * `status: CANCELLED, isVoided: true` together. A cancel landing in between left a bill that is SENT
 * by every business rule and `isVoided: true`, so the one-live-bill index (ticket 81, filter
 * `isVoided: false`) no longer covers it.
 *
 * The interleaving is made deterministic by running the cancel route's exact write INSIDE a stub the
 * send path calls: the message sender (cancel lands while the message is out), or the SMS-actor
 * lookup, which runs after the check and before the first message (cancel lands before anything is
 * sent). No real SMS, WhatsApp or email can leave: every sender is a stub.
 *
 * Run it:
 *   REMINDER_RACE_TEST_URL="mongodb://127.0.0.1:27593/b90_reminder_race_test?replicaSet=rs0&directConnection=true" \
 *     npx vitest run src/services/utility/utility-bill-reminder.race.mongo.test.ts
 *
 * Skipped unless the URL is set, is 127.0.0.1, and names a database ending `_test`; that database is
 * dropped before and after.
 */
const env = vi.hoisted(() => {
  const url = process.env.REMINDER_RACE_TEST_URL;
  const local = !!url && /^mongodb:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_]+_test\?/.test(url);
  // The service's own client (`@/lib/prisma`) reads DATABASE_URL; point it at the throwaway only.
  if (local) process.env.DATABASE_URL = url;
  return { url, local, hook: { beforeSend: null as null | (() => Promise<void>), duringSend: null as null | (() => Promise<void>) } };
});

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

import { MongoClient, ObjectId } from "mongodb";
import prisma from "@/lib/prisma";
import { sendEmailLogged } from "@/services/messaging/logged-send";
import {
  markUtilityBillSentIfStillSendable,
  sendUtilityBillReminder,
  sendUtilityBillToTenant,
} from "./utility-bill-reminder.service";

const DB = env.local ? new URL(env.url!).pathname.slice(1) : "";

describe.skipIf(!env.local)("ticket 90: a cancel racing the send, on a real mongod", { timeout: 60_000 }, () => {
  let mongo: MongoClient;
  const utilityCompanyId = new ObjectId().toHexString();
  const parentCompanyId = new ObjectId().toHexString();
  let utilityCustomerId: string;

  // The cancel route's write, verbatim (UtilityBillController.deleteUtilityBill; conditional since
  // ticket 96 - a PAID bill is never cancellable).
  const cancel = (id: string) =>
    prisma.utilityBill.updateMany({
      where: { id, status: { in: ["DRAFT", "SENT"] } },
      data: { status: "CANCELLED", isVoided: true },
    });

  // Mark-paid's write, verbatim (UtilityBillController.markUtilityBillPaid).
  const markPaid = (id: string) =>
    prisma.utilityBill.updateMany({
      where: { id, status: { in: ["DRAFT", "SENT"] } },
      data: { status: "PAID", paidAt: new Date(), paidAmount: 120, paidMethod: "CASH" },
    });

  const makeBill = async (status: "DRAFT" | "SENT") =>
    prisma.utilityBill.create({
      data: {
        billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
        utilityCompanyId,
        utilityCustomerId,
        parentCompanyId,
        previousReading: 0,
        currentReading: 60,
        unitsUsed: 60,
        ratePerUnit: 2,
        unitLabel: "kWh",
        usageCost: 120,
        totalAmount: 120,
        status,
      },
    });

  const read = (id: string) =>
    mongo.db(DB).collection("UtilityBill").findOne({ _id: new ObjectId(id) });

  const send = (billId: string) =>
    sendUtilityBillToTenant({ utilityCompanyId, parentCompanyId, billId, channels: ["email"], toEmail: "t@example.test" });

  beforeAll(async () => {
    mongo = await MongoClient.connect(env.url!);
    await mongo.db(DB).dropDatabase();
    await prisma.utilityCompany.create({
      data: { id: utilityCompanyId, name: "Race Water", type: "WATER", parentCompanyId },
    });
    const customer = await prisma.utilityCustomer.create({
      data: { houseNo: "A1", customerName: "Race Tenant", utilityCompanyId, parentCompanyId },
    });
    utilityCustomerId = customer.id;
  });

  afterAll(async () => {
    await mongo?.db(DB).dropDatabase();
    await mongo?.close();
    await prisma.$disconnect();
  });

  beforeEach(() => {
    env.hook.beforeSend = null;
    env.hook.duringSend = null;
    vi.mocked(sendEmailLogged).mockClear();
  });

  it("control: with no cancel, a DRAFT bill is sent and becomes SENT, isVoided false", async () => {
    const bill = await makeBill("DRAFT");
    const { results } = await send(bill.id);
    expect(results).toEqual([{ channel: "email", success: true }]);
    const row = await read(bill.id);
    expect(row).toMatchObject({ status: "SENT", isVoided: false });
    expect(vi.mocked(sendEmailLogged)).toHaveBeenCalledTimes(1);
  });

  it("a cancel landing while the message is out leaves the bill CANCELLED - never SENT with isVoided true", async () => {
    const bill = await makeBill("SENT");
    env.hook.duringSend = async () => {
      await cancel(bill.id);
    };
    await send(bill.id);
    const row = await read(bill.id);
    // The pair the one-live-bill index rests on must agree.
    expect({ status: row?.status, isVoided: row?.isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("a cancel landing after the check and before the first message sends nothing", async () => {
    const bill = await makeBill("DRAFT");
    env.hook.beforeSend = async () => {
      await cancel(bill.id);
    };
    const { results } = await send(bill.id);
    expect(vi.mocked(sendEmailLogged)).not.toHaveBeenCalled();
    expect(results.every((r) => !r.success)).toBe(true);
    const row = await read(bill.id);
    expect({ status: row?.status, isVoided: row?.isVoided }).toEqual({ status: "CANCELLED", isVoided: true });
  });

  it("a reminder whose bill is cancelled after the check sends nothing", async () => {
    const bill = await makeBill("SENT");
    env.hook.beforeSend = async () => {
      await cancel(bill.id);
    };
    const { results } = await sendUtilityBillReminder({ utilityCompanyId, parentCompanyId, billId: bill.id, channels: ["email"], toEmail: "t@example.test" });
    expect(vi.mocked(sendEmailLogged)).not.toHaveBeenCalled();
    expect(results.every((r) => !r.success)).toBe(true);
  });

  it("a legacy bill with NO isVoided field is not voided: it is sent and becomes SENT, the field still absent", async () => {
    // Owner ruling: a missing field and an explicit null are the same thing - not set, so not voided.
    const bill = await makeBill("DRAFT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $unset: { isVoided: "" } });
    expect(await read(bill.id)).not.toHaveProperty("isVoided");
    const { results } = await send(bill.id);
    expect(results).toEqual([{ channel: "email", success: true }]);
    expect(vi.mocked(sendEmailLogged)).toHaveBeenCalledTimes(1);
    const row = await read(bill.id);
    expect(row?.status).toBe("SENT");
    // The send does not write the flag: adding it would pull a legacy row into the partial unique
    // index, and a pre-existing duplicate would then make an ordinary send fail on the index.
    expect(row).not.toHaveProperty("isVoided");
  });

  it("a legacy bill with isVoided: null is not voided either", async () => {
    const bill = await makeBill("SENT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $set: { isVoided: null } });
    const { results } = await send(bill.id);
    expect(results).toEqual([{ channel: "email", success: true }]);
    expect((await read(bill.id))?.status).toBe("SENT");
  });

  /*
   * The portal send (UtilityBillController.sendUtilityBill, no channels) has no await between its
   * check and its write other than the write's own round trip, so its interleaving is "the cancel
   * committed before the write arrived" - which is exactly a cancelled bill handed to the write.
   */
  it("the conditional write refuses a cancelled bill and changes nothing", async () => {
    const bill = await makeBill("DRAFT");
    await cancel(bill.id);
    const before = await read(bill.id);
    expect(await markUtilityBillSentIfStillSendable(bill.id)).toBe(false);
    expect(await read(bill.id)).toEqual(before);
  });

  it("the conditional write never touches isVoided", async () => {
    const bill = await makeBill("DRAFT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $unset: { isVoided: "" } });
    expect(await markUtilityBillSentIfStillSendable(bill.id)).toBe(true);
    expect(await read(bill.id)).not.toHaveProperty("isVoided");
  });

  /*
   * WHY THE WRITE'S WHERE NAMES THE STATUS AND NOT isVoided - kept as a test so the reason is
   * re-measured, not remembered. Every Prisma spelling of "not voided" skips a bill with NO isVoided
   * field (the legacy shape; owner ruling: missing = null = not set). If Prisma ever changes this,
   * this test goes red and the decision can be revisited.
   */
  it("measured: Prisma's isVoided filters all skip a document that lacks the field", async () => {
    const bill = await makeBill("DRAFT");
    await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, { $unset: { isVoided: "" } });
    for (const arm of [{ isVoided: false }, { isVoided: { not: true } }, { NOT: { isVoided: true } }]) {
      expect(await prisma.utilityBill.count({ where: { id: bill.id, ...arm } })).toBe(0);
    }
    expect(await prisma.utilityBill.count({ where: { id: bill.id, status: { in: ["DRAFT", "SENT"] } } })).toBe(1);
  });

  it("the conditional write accepts a bill with no isVoided field, a null one, and false", async () => {
    for (const shape of [{ $unset: { isVoided: "" } }, { $set: { isVoided: null } }, { $set: { isVoided: false } }]) {
      const bill = await makeBill("DRAFT");
      await mongo.db(DB).collection("UtilityBill").updateOne({ _id: new ObjectId(bill.id) }, shape);
      expect(await markUtilityBillSentIfStillSendable(bill.id)).toBe(true);
      expect((await read(bill.id))?.status).toBe("SENT");
    }
  });
  /*
   * TICKET 96: the send also stops when the bill is recorded as PAID meanwhile - and must say "paid",
   * not "cancelled". Ticket 90 worded every stop as a cancel.
   */
  it("mark-paid landing after the check and before the first message: nothing sent, and the reason says paid", async () => {
    const bill = await makeBill("DRAFT");
    env.hook.beforeSend = async () => {
      await markPaid(bill.id);
    };
    const { results, statusWritten } = await send(bill.id);
    expect(vi.mocked(sendEmailLogged)).not.toHaveBeenCalled();
    expect(statusWritten).toBe(false);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ channel: "email", success: false });
    expect(results[0].error).toMatch(/paid/);
    expect(results[0].error).not.toMatch(/cancel/i);
    expect((await read(bill.id))?.status).toBe("PAID");
  });

  it("mark-paid landing while the message is out: the bill stays PAID, not written back to SENT", async () => {
    const bill = await makeBill("SENT");
    env.hook.duringSend = async () => {
      await markPaid(bill.id);
    };
    const { statusWritten } = await send(bill.id);
    expect(statusWritten).toBe(false);
    const row = await read(bill.id);
    expect(row?.status).toBe("PAID");
    expect(row?.isVoided).not.toBe(true);
  });

  it("a reminder whose bill is paid after the check sends nothing, and says paid", async () => {
    const bill = await makeBill("SENT");
    env.hook.beforeSend = async () => {
      await markPaid(bill.id);
    };
    const { results } = await sendUtilityBillReminder({ utilityCompanyId, parentCompanyId, billId: bill.id, channels: ["email"], toEmail: "t@example.test" });
    expect(vi.mocked(sendEmailLogged)).not.toHaveBeenCalled();
    expect(results[0].error).toMatch(/paid while the reminder/);
  });

  it("a cancelled stop is still worded as a cancel", async () => {
    const bill = await makeBill("DRAFT");
    env.hook.beforeSend = async () => {
      await cancel(bill.id);
    };
    const { results } = await send(bill.id);
    expect(results[0].error).toMatch(/cancelled while it was being sent/);
  });
});
