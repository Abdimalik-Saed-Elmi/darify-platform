import { describe, expect, it, vi } from "vitest";

/**
 * The balanced-books test (ticket 16): the demo Company is built on the
 * in-memory database through the real services, and at each month end the
 * books must balance and agree with every record they summarise.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  getBalanceSheetReport,
  getBooksHealthCheck,
  getTrialBalanceReport,
} from "@/services/report/accounting-reports.service";
import { DEMO_PHONE, seedDemoCompany, type DemoClient, type DemoMonthEnd } from "./demo-company";

type MonthCheck = {
  label: string;
  balanced: boolean;
  difference: number;
  trialBalance: { debit: number; credit: number };
  failing: Array<[string, number, number]>;
  checked: string[];
  /** Journal Entries dated after the month end (history must be dated when it happened). */
  datedLater: number;
};

async function checkBooks(db: FakePrisma, info: DemoMonthEnd): Promise<MonthCheck> {
  const tx = db.direct;
  const sheet = await getBalanceSheetReport(tx, info.companyId, info.monthEnd);
  const tb = await getTrialBalanceReport(tx, info.companyId, info.monthEnd);
  // Nothing dated after the month end exists yet, so today's records are the month-end records.
  const health = await getBooksHealthCheck(tx, info.companyId, info.monthEnd);
  return {
    label: info.label,
    balanced: sheet.balanced,
    difference: sheet.difference,
    trialBalance: tb.totals,
    failing: health.rows.filter((r) => !r.ok).map((r) => [r.key, r.expected, r.actual]),
    checked: health.rows.map((r) => r.key),
    datedLater: db
      .all("journalEntry")
      .filter((e) => e.companyId === info.companyId && (e.date as Date).getTime() > info.monthEnd.getTime()).length,
  };
}

async function buildDemo(options: { tamper?: (db: FakePrisma, info: DemoMonthEnd) => void } = {}) {
  const db = new FakePrisma({ schema: true });
  holder.db = db as unknown as typeof holder.db;
  const months: MonthCheck[] = [];
  const summary = await seedDemoCompany({
    client: db.asGlobalClient as unknown as DemoClient,
    onMonthEnd: async (info) => {
      options.tamper?.(db, info);
      months.push(await checkBooks(db, info));
    },
  });
  return { db, months, summary };
}

describe("Hamar Homes: the books balance", () => {
  it(
    "builds the demo through the real services, and at every month end the books balance and match every record",
    async () => {
      const { db, months, summary } = await buildDemo();
      expect(months).toHaveLength(3);

      for (const month of months) {
        expect({ month: month.label, balanced: month.balanced, difference: month.difference }).toEqual({
          month: month.label,
          balanced: true,
          difference: 0,
        });
        expect({ month: month.label, debit: month.trialBalance.debit }).toEqual({
          month: month.label,
          debit: month.trialBalance.credit,
        });
        // Each Cash & Bank Account == its Ledger Account; Owner Ledger == Owner Funds Payable;
        // stock valuation == Stock accounts; unpaid Bulk Utility Bills == Owed to Utility
        // Providers; Shop Accounts == Shop Receivable; unpaid Invoices == Tenant Receivable;
        // unpaid Owner Invoices == Owner Receivable; outstanding advances == Salary Advances.
        expect({ month: month.label, failing: month.failing }).toEqual({ month: month.label, failing: [] });
        expect(month.checked).toEqual(
          expect.arrayContaining([
            "OWNER_FUNDS_PAYABLE",
            "STOCK_SUPPLIES",
            "STOCK_SHOP",
            "OWED_TO_UTILITY_PROVIDERS",
            "SHOP_RECEIVABLE",
            "RENT_RECEIVABLE",
            "OWNER_RECEIVABLE",
            "SALARY_ADVANCES",
          ]),
        );
        expect(month.checked.filter((k) => k.startsWith("cash:"))).toHaveLength(4);
        expect({ month: month.label, datedLater: month.datedLater }).toEqual({ month: month.label, datedLater: 0 });
      }

      // Every Journal Entry balances on its own.
      const net = new Map<string, number>();
      for (const l of db.all("journalLine")) {
        const k = l.journalEntryId as string;
        net.set(k, (net.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
      }
      expect([...net.values()].filter((v) => v !== 0)).toEqual([]);

      // The demo holds what it promises.
      const C = summary.companyId;
      const of = (model: string) => db.all(model).filter((d) => d.companyId === C || d.parentCompanyId === C);
      expect(of("building").map((b) => b.name)).toEqual(["Hodan Towers", "Bakara Plaza", "Waberi Heights"]);
      expect(of("unit")).toHaveLength(42); // 40, plus Waberi Heights 305 and 306 added after the history
      expect(of("tenant")).toHaveLength(32);
      expect(of("lease")).toHaveLength(32);
      expect(db.all("user").filter((u) => u.role === "PROPERTY_OWNER")).toHaveLength(6);
      expect(db.all("user").filter((u) => u.role === "MANAGER")).toHaveLength(2);
      expect(db.all("user").filter((u) => u.role === "TENANT")).toHaveLength(3);
      expect(of("staffAssignment")).toHaveLength(3);
      expect(db.all("user").find((u) => u.role === "ADMIN")?.email).toBe("ahmed@gmail.com");
      expect(of("account").map((a) => a.name)).toEqual(["Salaam Bank", "Premier Bank", "Cash box", "EVC Plus"]);
      const statuses = new Set(of("invoice").map((i) => i.status));
      expect(statuses).toContain("PAID");
      expect([...statuses].some((s) => s === "PARTIALLY_PAID")).toBe(true);
      expect([...statuses].some((s) => s === "OVERDUE" || s === "PENDING")).toBe(true);
      expect(of("invoice").some((i) => (i.electricityAmount as number) > 0 && (i.waterAmount as number) > 0)).toBe(true);
      expect(new Set(of("ownerInvoicePayment").map((p) => p.source))).toEqual(new Set(["ACCOUNT", "OWNER_BALANCE"]));
      expect(of("ownerInvoice").some((i) => i.status === "PAID")).toBe(true);
      expect(of("ownerInvoice").some((i) => i.status === "PARTIALLY_PAID")).toBe(true);
      expect(of("bulkUtilityBill").filter((b) => b.status === "PART_PAID")).toHaveLength(1);
      expect(of("bulkUtilityBill").filter((b) => b.status === "UNPAID").length).toBeGreaterThan(0);
      const sales = of("posSale");
      expect(sales.filter((s) => s.status === "VOIDED")).toHaveLength(1);
      expect(sales.some((s) => (s.discountAmount as number) > 0)).toBe(true);
      expect(new Set(sales.map((s) => s.paymentStatus))).toEqual(new Set(["PAID", "PARTIAL_PAID", "CUSTOMER_ACCOUNT"]));
      expect(of("posTenantPayment").length).toBeGreaterThan(0);
      expect(of("inventoryUsage").some((u) => u.maintenanceRequestId)).toBe(true);
      expect(of("inventoryUsage").some((u) => u.chargedToOwner)).toBe(true);
      expect(new Set(of("stockAdjustment").map((a) => a.kind))).toEqual(new Set(["QUANTITY_LOSS", "COST_WRITE_DOWN"]));
      expect(of("salaryAdvance").map((a) => a.status)).toEqual(["REPAID"]);
      expect(of("bankDeposit")).toHaveLength(3);
      expect(of("expense").some((e) => e.isOwnerChargeable)).toBe(true);
      const opening = db.all("journalEntry").filter((e) => e.companyId === C && e.sourceType === "OPENING_BALANCES");
      expect(opening).toHaveLength(1);

      // Every phone number in the demo is the test line.
      const phones = [...db.state.collections.values()]
        .flat()
        .flatMap((d) => Object.entries(d).filter(([k, v]) => /phone/i.test(k) && typeof v === "string"))
        .map(([, v]) => v);
      expect(phones.length).toBeGreaterThan(20);
      expect(new Set(phones)).toEqual(new Set([DEMO_PHONE]));
    },
    120_000,
  );

  it(
    "fails when a posting is unbalanced: a Payment's journal credit is lost",
    async () => {
      const { months } = await buildDemo({
        tamper: (db, info) => {
          if (info.month !== 2) return;
          // Break one posting on purpose: drop the Tenant Receivable credit of one Payment's entry.
          const entry = db.all("journalEntry").find((e) => e.companyId === info.companyId && e.sourceType === "PAYMENT")!;
          const line = db.all("journalLine").find((l) => l.journalEntryId === entry.id && (l.credit as number) > 0)!;
          line.credit = 0;
        },
      });
      expect(months[0].failing).toEqual([]);
      const broken = months[1];
      expect(broken.trialBalance.debit).not.toBe(broken.trialBalance.credit);
      expect(broken.balanced).toBe(false);
      expect(broken.failing.map(([key]) => key)).toContain("RENT_RECEIVABLE");
    },
    120_000,
  );
});
