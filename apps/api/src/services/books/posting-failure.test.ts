import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

/**
 * M4 (Tier 2, ADR-034): a books posting failure that a caller catches and
 * swallows must raise a loud alarm — an error log carrying the fixed tag
 * "[BOOKS_POSTING_FAILED]" AND a durable `PostingFailure` row the operator can
 * query. The user's request still succeeds as before (posting is not rebuilt).
 *
 * Fault injection: the database transaction that posts throws.
 */

const h = vi.hoisted(() => ({
  created: [] as Array<Record<string, unknown>>,
  errors: [] as string[],
  failCreate: false,
}));

vi.mock("@/utils/logger", () => ({
  default: {
    error: (...args: unknown[]) => h.errors.push(args.map(String).join(" ")),
    warn: (...args: unknown[]) => h.errors.push(`WARN ${args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")}`),
    info: () => undefined,
  },
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: async () => {
      throw new Error("injected posting fault");
    },
    postingFailure: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (h.failCreate) throw new Error("alarm store down");
        h.created.push(data);
        return { id: `pf${h.created.length}`, ...data };
      },
    },
  },
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "./books.service";
import { syncInvoiceBooksNow } from "@/services/financial/rent-postings.service";
import { runBooksCatchUp } from "./books-catch-up.service";
import { repostSupplierUtilities } from "@/services/financial/supplier-utility-repost.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const TAG = "[BOOKS_POSTING_FAILED]";

beforeEach(() => {
  h.created.length = 0;
  h.errors.length = 0;
  h.failCreate = false;
});

describe("M4: a swallowed books posting failure raises an alarm", () => {
  it("syncInvoiceBooksNow: the caller still succeeds, and the failure is logged with the tag and recorded", async () => {
    await expect(syncInvoiceBooksNow("c1", "inv1", { createdById: "u1" })).resolves.toBeUndefined();

    expect(h.errors.some((e) => e.includes(TAG) && e.includes("inv1") && e.includes("injected posting fault"))).toBe(true);
    expect(h.created).toHaveLength(1);
    expect(h.created[0]).toMatchObject({
      companyId: "c1",
      operation: "INVOICE_SYNC",
      sourceType: "INVOICE",
      sourceId: "inv1",
      errorMessage: "injected posting fault",
    });
  });

  it("if the alarm row itself cannot be written, it still never fails the caller and says so in the log", async () => {
    h.failCreate = true;
    await expect(syncInvoiceBooksNow("c1", "inv2")).resolves.toBeUndefined();
    expect(h.errors.some((e) => e.includes(TAG) && e.includes("inv2"))).toBe(true);
    expect(h.errors.some((e) => e.includes(TAG) && e.includes("NOT RECORDED") && e.includes("alarm store down"))).toBe(true);
  });

  it("catch-up: an item that fails to post is still reported in `failed`, and raises the alarm", async () => {
    const db = new FakePrisma();
    db.seed("company", { id: "c1", currency: "USD" });
    db.seed("booksSettings", { companyId: "c1", booksStartDate: new Date("2025-01-01T00:00:00Z"), chartVersion: 0, lastManualJournalNumber: 0 });
    await ensureChartOfAccounts(db.direct, "c1");
    db.seed("invoice", {
      id: "inv9", companyId: "c1", invoiceNumber: "INV-inv9", tenantId: "t1", unitId: "u2", buildingId: "b1", leaseId: "l1",
      totalAmount: 300, rentAmount: 300, securityDepositAmount: null, includesSecurityDeposit: false,
      waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 300, status: "PENDING",
      dueDate: new Date("2025-02-01T00:00:00Z"), invoiceDate: new Date("2025-02-01T00:00:00Z"), isDeleted: false,
    });
    const run = async () => {
      throw new Error("boom");
    };
    const out = await runBooksCatchUp("c1", { db: db.direct, run: run as never });
    expect(out.failed).toEqual([{ kind: expect.any(String), id: "inv9", error: "boom" }]);
    expect(h.errors.some((e) => e.includes(TAG) && e.includes("inv9") && e.includes("boom"))).toBe(true);
    const rows = await db.direct.postingFailure.findMany({});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ companyId: "c1", operation: "CATCH_UP", sourceType: "INVOICE", sourceId: "inv9", errorMessage: "boom" });
  });

  it("supplier utility re-post: a failed Invoice re-post raises the alarm and the run carries on", async () => {
    const db = {
      booksSettings: {
        findFirst: async () => ({ id: "s1", companyId: "c1", booksStartDate: new Date("2025-01-01T00:00:00Z"), utilitySupplierVersion: 0 }),
        update: async () => ({}),
      },
      utilityCompany: { findMany: async () => [{ id: "p1" }] },
      utilityCharge: { findMany: async () => [{ invoiceId: "invA" }, { invoiceId: "invB" }] },
      // The owner's ruling D (15 November 2026): the re-post makes sure of the Company's re-post
      // guard before it walks the Invoices, and claims it inside each transaction. Here the
      // transaction itself throws, so only the outside-the-transaction read and insert are reached.
      booksRepostGuard: {
        findFirst: async () => null,
        create: async () => ({ id: "c1", version: 0 }),
      },
      postingFailure: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          h.created.push(data);
          return { id: "x", ...data };
        },
      },
    } as unknown as Prisma.TransactionClient;
    const run = async () => {
      throw new Error("repost fault");
    };
    const out = await repostSupplierUtilities("c1", { db, run: run as never });
    expect(out.failed).toBe(2);
    expect(h.created.map((r) => r.sourceId)).toEqual(["invA", "invB"]);
    expect(h.created[0]).toMatchObject({ operation: "SUPPLIER_UTILITY_REPOST", sourceType: "INVOICE" });
    expect(h.errors.filter((e) => e.includes(TAG))).toHaveLength(2);
  });
});
