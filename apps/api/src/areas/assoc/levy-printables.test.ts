import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { createAssocBudget, runLevyRun } from "./levy-run.service";
import { correctLevyPaymentNow, recordLevyPaymentNow } from "./levy-payments.service";
import { getLevyNotice, getLevyReceipt } from "./levy-printables";

/**
 * Brief 9 AS, round 6 R6-D-3: every printed receipt and levy notice names its association, as a
 * TEST, not a convention. Two associations of one Company each issue LVY-2026-00001 and
 * LRC-2026-00001; the two printables of each must say whose they are. (The web template has its
 * own test, in sukaan-web: lib/association-levy-documents.test.ts.)
 */

const C = "c1";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
let db: FakePrisma;

async function association(id: string, name: string, bank: string) {
  db.seed("account", { id: bank, companyId: C, name: `${name} bank`, balance: 0, isDeleted: false, isActive: true });
  db.seed("association", { id, companyId: C, name, periodApportionment: "WHOLE_PERIOD", isDeleted: false, moneyAccountId: bank });
  const unitId = `${id}-u1`;
  db.seed("unit", { id: unitId, companyId: C, unitNumber: "3A", floorNumber: 3, isDeleted: false });
  db.seed("assocUnit", { companyId: C, associationId: id, unitId, effectiveFrom: day("2025-01-01"), effectiveTo: null });
  db.seed("participationQuota", { companyId: C, associationId: id, unitId, basisPoints: 10_000, effectiveFrom: day("2025-01-01"), effectiveTo: null });
  db.seed("ownership", { companyId: C, unitId, ownerId: "u-p1", personId: "p1", ownerShare: 10_000, startDate: day("2024-01-01"), endDate: null, isActive: true, isDeleted: false });
  await createAssocBudget({ companyId: C, associationId: id, periodStart: day("2026-03-01"), totalMinor: 10_000 });
  const run = await runLevyRun({ companyId: C, associationId: id, periodStart: day("2026-03-01") }, { client: db.runner });
  const pay = await recordLevyPaymentNow({ companyId: C, associationId: id, personId: "p1", amountMinor: 4_000, paidAt: day("2026-03-03"), now: day("2026-03-03") }, { client: db.runner });
  return { levy: run.levies[0], payment: pay.payment };
}

beforeEach(async () => {
  db = new FakePrisma();
  h.db = db;
  db.seed("company", { id: C, name: "Hodan Property Ltd", currency: "USD" });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  db.seed("companySettings", { companyId: C, invoiceDueDay: 5 });
  db.seed("person", { id: "p1", companyId: C, name: "Faadumo Ali", phone: null, isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
});

describe("R6-D-3: the levy notice and the receipt name their association", () => {
  it("two associations, the same numbers: each printable says whose it is, in its field, title and issuer line", async () => {
    const a = await association("aaaaaaaaaaaaaaaaaaaaaaa1", "Waberi Heights Owners", "bank-a");
    const b = await association("aaaaaaaaaaaaaaaaaaaaaaa2", "Hodan Towers Owners", "bank-b");
    expect(a.levy.levyNumber).toBe(b.levy.levyNumber);
    expect(a.payment.receiptNumber).toBe(b.payment.receiptNumber);
    for (const [assocId, name, x] of [["aaaaaaaaaaaaaaaaaaaaaaa1", "Waberi Heights Owners", a], ["aaaaaaaaaaaaaaaaaaaaaaa2", "Hodan Towers Owners", b]] as const) {
      const notice = await getLevyNotice({ companyId: C, associationId: assocId, levyId: x.levy.id });
      expect(notice.association.name).toBe(name);
      expect(notice.title).toBe(`${name}: Levy notice LVY-2026-00001`);
      expect(notice.issuer).toBe(`Issued by Hodan Property Ltd for ${name}`);
      expect(notice).toMatchObject({ unit: { unitNumber: "3A" }, levy: { amountMinor: 10_000, paidMinor: 4_000, outstandingMinor: 6_000, reopened: false } });
      const receipt = await getLevyReceipt({ companyId: C, associationId: assocId, levyPaymentId: x.payment.id });
      expect(receipt.association.name).toBe(name);
      expect(receipt.title).toBe(`${name}: Receipt LRC-2026-00001`);
      expect(receipt.issuer).toContain(name);
    }
  });

  it("a cancelled payment's receipt says CANCELLED, and the levy notice shows the levy reopened with the date", async () => {
    const a = await association("aaaaaaaaaaaaaaaaaaaaaaa1", "Waberi Heights Owners", "bank-a");
    await correctLevyPaymentNow({ companyId: C, associationId: "aaaaaaaaaaaaaaaaaaaaaaa1", levyPaymentId: a.payment.id, reason: "Cheque bounced", now: new Date("2026-03-09T08:00:00Z") }, { client: db.runner });
    const receipt = await getLevyReceipt({ companyId: C, associationId: "aaaaaaaaaaaaaaaaaaaaaaa1", levyPaymentId: a.payment.id });
    expect(receipt.receipt).toMatchObject({ status: "CANCELLED", cancelledAt: "2026-03-09T08:00:00.000Z" });
    const notice = await getLevyNotice({ companyId: C, associationId: "aaaaaaaaaaaaaaaaaaaaaaa1", levyId: a.levy.id });
    expect(notice.levy).toMatchObject({ reopened: true, reopenedOn: "2026-03-09T08:00:00.000Z", paidMinor: 0, outstandingMinor: 10_000 });
  });

  it("layer 4: one association's levy or receipt cannot be printed through another's", async () => {
    const a = await association("aaaaaaaaaaaaaaaaaaaaaaa1", "Waberi Heights Owners", "bank-a");
    await association("aaaaaaaaaaaaaaaaaaaaaaa2", "Hodan Towers Owners", "bank-b");
    await expect(getLevyNotice({ companyId: C, associationId: "aaaaaaaaaaaaaaaaaaaaaaa2", levyId: a.levy.id })).rejects.toMatchObject({ code: "RECORD_NOT_IN_SCOPE" });
    await expect(getLevyReceipt({ companyId: C, associationId: "aaaaaaaaaaaaaaaaaaaaaaa2", levyPaymentId: a.payment.id })).rejects.toMatchObject({ code: "RECORD_NOT_IN_SCOPE" });
  });
});
