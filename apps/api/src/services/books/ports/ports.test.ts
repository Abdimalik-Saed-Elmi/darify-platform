import { afterEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { repostAfterBatchCostSet, resetDrawRepostsForTests } from "@/services/stock/stock-postings.service";
import { ensureChartOfAccounts } from "../books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "../books-catch-up.service";
import { JOURNAL_SOURCE, type JournalLineInput } from "../posting-plans";
import {
  assertCatchUpKindsCovered,
  CATCH_UP_KINDS,
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  resetCatchUpProvidersForTests,
  type CatchUpKind,
  type CatchUpProvider,
} from "./catch-up-port";
import { assertSourceTypesDescribed, DESCRIBED_SOURCE_TYPES, describeSources, registerSourceDescriber, resetSourceDescribersForTests } from "./source-port";
import { resetSubledgersForTests, shopSubledger, stockSubledger } from "./subledger-port";

/**
 * The ports' refusals (P2-1 slice 1 ledger review C3, C4): a missing or
 * doubled owner is an error, never a shorter list or a zero balance; and the
 * pre-inversion tie order on equal dates is pinned.
 */

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

afterEach(() => {
  resetCatchUpProvidersForTests();
  resetSubledgersForTests();
  resetSourceDescribersForTests();
  resetDrawRepostsForTests();
});

/** The kinds the books scan inline on this tree, their own records (mirrors books-catch-up.service.ts). */
const INLINE: CatchUpKind[] = ["TRANSFER", "CASH_AND_BANK_OPENING"];
const MODULE_KINDS = CATCH_UP_KINDS.filter((k) => !INLINE.includes(k));

const provider = (over: Partial<CatchUpProvider> & Pick<CatchUpProvider, "area" | "kinds" | "sequence">): CatchUpProvider => ({
  listWaiting: async () => [],
  ...over,
});

describe("catch-up port: one owner per kind, one provider per sequence", () => {
  it("the app's registration covers every module kind exactly once, and is idempotent", () => {
    registerBooksModulePorts();
    registerBooksModulePorts();
    expect(() => assertCatchUpKindsCovered(INLINE)).not.toThrow();
  });

  it("refuses to scan when a kind has no owner, naming it", () => {
    registerCatchUpProvider(provider({ area: "t", kinds: MODULE_KINDS.filter((k) => k !== "SHOP"), sequence: 1 }));
    expect(() => assertCatchUpKindsCovered(INLINE)).toThrow(/no provider registered for SHOP/);
  });

  it("refuses a second provider for a kind, and a second provider on a sequence", () => {
    registerCatchUpProvider(provider({ area: "stock", kinds: ["STOCK"], sequence: 50 }));
    expect(() => registerCatchUpProvider(provider({ area: "other", kinds: ["STOCK", "SHOP"], sequence: 60 }))).toThrow(/one provider per kind/);
    expect(() => registerCatchUpProvider(provider({ area: "other", kinds: ["SHOP"], sequence: 50 }))).toThrow(/one provider per sequence/);
    // Re-registering the same provider replaces it.
    expect(() => registerCatchUpProvider(provider({ area: "stock", kinds: ["STOCK"], sequence: 50 }))).not.toThrow();
  });

  it("S5-F1: a provider's declared blocks are checked too: no sharing a block with another provider or with the books, and no emitting an undeclared one", async () => {
    registerCatchUpProvider(provider({ area: "p", kinds: ["INVOICE"], sequence: 10, sequences: [10, 15] }));
    expect(() => registerCatchUpProvider(provider({ area: "q", kinds: ["SHOP"], sequence: 15 }))).toThrow(/reuses sequence 15 of p/);
    expect(() => registerCatchUpProvider(provider({ area: "q", kinds: ["SHOP"], sequence: 60, sequences: [60, 10] }))).toThrow(/reuses sequence 10 of p/);
    expect(() => registerCatchUpProvider(provider({ area: "q", kinds: ["SHOP"], sequence: CATCH_UP_SEQUENCE.TRANSFERS }))).toThrow(/the books scan themselves/);
    expect(() => registerCatchUpProvider(provider({ area: "q", kinds: ["SHOP"], sequence: 60, sequences: [61] }))).toThrow(/leave out its own 60/);
    // The app's pm registration claims 10 to 12 and 15 to 17: a later module on any of them is refused at registration.
    resetCatchUpProvidersForTests();
    registerBooksModulePorts();
    for (const s of [10, 11, 12, 15, 16, 17]) {
      expect(() => registerCatchUpProvider(provider({ area: "later", kinds: ["SHOP"], sequence: s }))).toThrow(/one provider per (kind|sequence)/);
    }
    expect(() => registerCatchUpProvider(provider({ area: "later", kinds: ["SHOP"], sequence: CATCH_UP_SEQUENCE.NEXT_FREE_BELOW_UTILITY }))).toThrow(/one provider per kind/);
  });

  it("refuses a provider for a kind the books still scan inline", () => {
    registerCatchUpProvider(provider({ area: "t", kinds: [...MODULE_KINDS, "TRANSFER"], sequence: 1 }));
    expect(() => assertCatchUpKindsCovered(INLINE)).toThrow(/TRANSFER is scanned by the books and listed by the t provider/);
  });
});

describe("source-description port", () => {
  it("one describer per source type; a describer may not describe a type it did not register; the app's registration covers the linked types once", async () => {
    registerSourceDescriber({ area: "a", types: ["INVOICE"], describe: async () => new Map() });
    expect(() => registerSourceDescriber({ area: "b", types: ["INVOICE", "PAYMENT"], describe: async () => new Map() })).toThrow(/one describer per type/);
    registerSourceDescriber({ area: "c", types: ["PAYMENT"], describe: async () => new Map([["INVOICE:x", { tenantId: "t" }]]) });
    // Every other type covered (F1), so the lookup gets as far as the describer's answer.
    registerSourceDescriber({ area: "rest", types: DESCRIBED_SOURCE_TYPES.filter((t) => t !== "INVOICE" && t !== "PAYMENT"), describe: async () => new Map() });
    await expect(describeSources({} as Prisma.TransactionClient, [{ type: "PAYMENT", id: "x" }])).rejects.toThrow(/described INVOICE:x, a type it did not register for/);
    resetSourceDescribersForTests();
    expect(() => registerBooksModulePorts()).not.toThrow();
    expect(() => registerBooksModulePorts()).not.toThrow();
    expect(() => assertSourceTypesDescribed()).not.toThrow();
  });

  it("F1: refuses to describe anything while one of the 19 types has no describer, naming it; and a type outside the list cannot be registered", async () => {
    expect(DESCRIBED_SOURCE_TYPES).toHaveLength(19); // 16 at P2-1 slice 7a; brief 14 D added the two holding-deposit types; brief 15 C the forfeit
    const allBut = (gone: string) => DESCRIBED_SOURCE_TYPES.filter((t) => t !== gone);
    registerSourceDescriber({ area: "nearly-all", types: allBut("DEPOSIT_SETTLEMENT"), describe: async () => new Map() });
    expect(() => assertSourceTypesDescribed()).toThrow(/no source describer registered for DEPOSIT_SETTLEMENT/);
    // The lookup refuses even for a type that is covered: a missing module is loud, not a bare link.
    await expect(describeSources({} as Prisma.TransactionClient, [{ type: "INVOICE", id: "x" }])).rejects.toThrow(/DEPOSIT_SETTLEMENT/);
    registerSourceDescriber({ area: "the-rest", types: ["DEPOSIT_SETTLEMENT"], describe: async () => new Map() });
    expect(() => assertSourceTypesDescribed()).not.toThrow();
    expect(() => registerSourceDescriber({ area: "x", types: ["OPENING_BALANCES"], describe: async () => new Map() })).toThrow(/not among DESCRIBED_SOURCE_TYPES/);
    // With the app's registration, every describer is one of the five areas and each type has exactly one.
    resetSourceDescribersForTests();
    registerBooksModulePorts();
    for (const t of DESCRIBED_SOURCE_TYPES) {
      expect(() => registerSourceDescriber({ area: "later", types: [t], describe: async () => new Map() })).toThrow(/one describer per type/);
    }
  });
});

describe("subledger port", () => {
  it("a read with no registered area throws instead of returning a zero balance", async () => {
    expect(() => stockSubledger()).toThrow(/no stock subledger registered/);
    expect(() => shopSubledger()).toThrow(/no shop subledger registered/);
    registerBooksModulePorts();
    expect(() => stockSubledger()).not.toThrow();
  });
});

describe("stock re-post hook", () => {
  it("a costed batch with sale-line draws and no shop re-poster is refused, not skipped", async () => {
    const db = new FakePrisma();
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
    await ensureChartOfAccounts(db.direct, C);
    const batch = {
      id: "b1",
      companyId: C,
      itemKind: "SHOP_PRODUCT",
      itemId: "p1",
      source: "OPENING",
      receivedAt: day("2026-10-02"),
      quantityReceived: 5,
      quantityLeft: 4,
      costPerUnit: 2,
      totalCost: 10,
      costMissing: false,
      paidFromAccountId: null,
      recordedById: null,
      expiresAt: null,
    } as unknown as Parameters<typeof repostAfterBatchCostSet>[1]["batch"];
    db.seed("stockBatch", batch as unknown as Record<string, unknown>);
    await expect(
      repostAfterBatchCostSet(db.direct, { companyId: C, batch, draws: [{ sourceType: "SHOP_SALE_LINE", sourceId: "l1" }] }),
    ).rejects.toThrow(/no re-post registered for SHOP_SALE_LINE/);
  });
});

describe("catch-up order on equal dates", () => {
  const lines: JournalLineInput[] = [
    { accountKey: "STOCK_SUPPLIES", debit: 1 },
    { accountKey: "OPENING_BALANCES", credit: 1 },
  ];
  async function setup() {
    const db = new FakePrisma();
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
    await ensureChartOfAccounts(db.direct, C);
    const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
      withCashAndBankTransaction(work, { client: db.runner });
    return { db, run };
  }
  const rest = provider({ area: "rest", kinds: MODULE_KINDS.filter((k) => k !== "STOCK" && k !== "SHOP"), sequence: 1 });

  it("keeps the CATCH_UP_SEQUENCE block order, whatever the registration order, then the listing order; a later date sorts last", async () => {
    const { db, run } = await setup();
    const d = day("2026-10-05");
    registerCatchUpProvider(rest);
    // Shop registered before stock; stock's block must still post first.
    registerCatchUpProvider(
      provider({
        area: "shop",
        kinds: ["SHOP"],
        sequence: CATCH_UP_SEQUENCE.SHOP_SALES,
        listWaiting: async () => [
          { kind: "SHOP", source: { type: JOURNAL_SOURCE.SHOP_SALE, id: "s1" }, date: d, memo: "shop 1", lines },
          { kind: "SHOP", source: { type: JOURNAL_SOURCE.SHOP_SALE, id: "s0" }, date: day("2026-10-03"), memo: "shop earlier", lines },
        ],
      }),
    );
    registerCatchUpProvider(
      provider({
        area: "stock",
        kinds: ["STOCK"],
        sequence: CATCH_UP_SEQUENCE.STOCK_MOVEMENTS,
        listWaiting: async () => [
          { kind: "STOCK", source: { type: JOURNAL_SOURCE.STOCK_IN, id: "b2" }, date: d, memo: "stock second", lines },
          { kind: "STOCK", source: { type: JOURNAL_SOURCE.STOCK_IN, id: "b1" }, date: d, memo: "stock first", lines: async () => lines },
          { kind: "STOCK", source: { type: JOURNAL_SOURCE.STOCK_IN, id: "b9" }, date: d, memo: "no money", lines: null },
        ],
      }),
    );
    const preview = await previewBooksCatchUp(db.direct, C);
    expect(preview.counts).toEqual({ SHOP: 2, STOCK: 2 }); // the eager-null one is never pending
    const out = await runBooksCatchUp(C, { db: db.direct, run });
    expect(out.total).toBe(4);
    expect(db.all("journalEntry").map((e) => e.memo)).toEqual(["shop earlier", "stock second", "stock first", "shop 1"]);
  });

  it("with the app's registration, records on one instant post in the order the books scanned them before the inversion (pm's blocks around the books' own)", async () => {
    // Slice 4 review S4-F1 and slice 5: pm's Invoices, Payments and Expenses come before the books' Transfers and
    // Cash & Bank openings, which come before pm's Owner money, Owner Invoices and their payments, then the other
    // modules' blocks. The Invoice is first by the Invoices-first rule.
    const { db, run } = await setup();
    const d = day("2026-10-05");
    db.defaults.expenseCategory = { isActive: true, isDeleted: false };
    db.defaults.ownerLedgerTransaction = { isDeleted: false };
    db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
    db.seed("company", { id: C, currency: "USD" });
    db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true, openingBalance: 100, openingDate: d });
    db.seed("account", { id: "bank", companyId: C, name: "Bank", balance: 1000, isDeleted: false, isActive: true });
    db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
    await ensureChartOfAccounts(db.direct, C);
    db.seed("invoice", {
      id: "i1", companyId: C, isDeleted: false, status: "ISSUED", invoiceNumber: "INV-1", invoiceDate: d, dueDate: d, periodStartDate: d,
      tenantId: "t1", unitId: "u1", buildingId: "b1", rentAmount: 100, includesSecurityDeposit: false, totalAmount: 100, balance: 50,
    });
    db.seed("financialPayment", { id: "p1", companyId: C, invoiceId: "i1", unitId: "u1", amount: 50, paidAt: d, createdAt: d, accountId: "cash", receiptNumber: "R-1", fromSecurityDeposit: false, recordedById: null });
    db.seed("expense", { id: "e1", companyId: C, title: "Fix", amount: 40, accountId: "cash", categoryId: "repairs", expenseDate: d, createdAt: d, buildingId: "b1", unitId: null, isOwnerChargeable: false });
    db.seed("bankDeposit", { id: "t1", companyId: C, fromAccountId: "cash", toAccountId: "bank", amount: 10, depositedAt: d, isDeleted: false, referenceNumber: null });
    db.seed("ownerLedgerTransaction", { id: "olt1", companyId: C, ownerId: "o1", type: "OWNER_TOP_UP", amount: 20, createdAt: d, recordedById: null });
    db.seed("accountTransaction", { companyId: C, accountId: "cash", referenceType: "OWNER_TOP_UP", referenceId: "olt1", type: "CREDIT", amount: 20, createdAt: d });
    db.seed("ownerInvoice", { id: "oi1", companyId: C, ownerId: "o1", status: "ISSUED", invoiceNumber: "OI-1", invoiceDate: d, totalAmount: 30, balance: 0, createdById: null });
    db.seed("ownerInvoiceLine", { companyId: C, ownerInvoiceId: "oi1", amount: 30, unitId: "u1", buildingId: "b1" });
    db.seed("ownerInvoicePayment", { id: "oip1", companyId: C, ownerInvoiceId: "oi1", ownerId: "o1", amount: 30, paidAt: d, isCancelled: false, receiptNumber: "OR-1", source: "ACCOUNT", accountId: "cash", recordedById: null });
    db.seed("bulkUtilityBill", { id: "bb1", companyId: C, status: "UNPAID", billDate: d, totalAmount: 40, balance: 40, utilityType: "WATER", periodKey: "2026-10..2026-10", reference: null, buildingId: "b1", supplierId: null });
    registerBooksModulePorts();
    const preview = await previewBooksCatchUp(db.direct, C);
    expect(preview.total).toBe(9);
    const out = await runBooksCatchUp(C, { db: db.direct, run });
    expect(out.failed).toEqual([]);
    expect(out.total).toBe(9);
    expect(db.all("journalEntry").map((e) => e.memo)).toEqual([
      "Invoice INV-1",
      "Payment R-1",
      "Expense: Fix",
      "Transfer",
      "Opening Balance: Cash box",
      "Owner Top-up",
      "Owner Invoice OI-1",
      "Owner Invoice Payment OR-1 (OI-1)",
      "Bulk Utility Bill",
    ]);
  });

  it("S5-F1: refuses a provider that lists a record in a block it did not declare", async () => {
    const { db } = await setup();
    registerCatchUpProvider(rest);
    registerCatchUpProvider(provider({ area: "shop", kinds: ["SHOP"], sequence: CATCH_UP_SEQUENCE.SHOP_SALES }));
    registerCatchUpProvider(
      provider({
        area: "stock",
        kinds: ["STOCK"],
        sequence: CATCH_UP_SEQUENCE.STOCK_MOVEMENTS,
        listWaiting: async () => [{ kind: "STOCK", sequence: 15, source: { type: JOURNAL_SOURCE.STOCK_IN, id: "x" }, date: day("2026-10-05"), memo: "m", lines }],
      }),
    );
    await expect(previewBooksCatchUp(db.direct, C)).rejects.toThrow(/stock provider listed a record in block 15, which it did not declare/);
  });

  it("refuses a provider that lists a kind it did not register for", async () => {
    const { db } = await setup();
    registerCatchUpProvider(rest);
    registerCatchUpProvider(provider({ area: "shop", kinds: ["SHOP"], sequence: CATCH_UP_SEQUENCE.SHOP_SALES }));
    registerCatchUpProvider(
      provider({
        area: "stock",
        kinds: ["STOCK"],
        sequence: CATCH_UP_SEQUENCE.STOCK_MOVEMENTS,
        listWaiting: async () => [{ kind: "SHOP", source: { type: JOURNAL_SOURCE.SHOP_SALE, id: "x" }, date: day("2026-10-05"), memo: "m", lines }],
      }),
    );
    await expect(previewBooksCatchUp(db.direct, C)).rejects.toThrow(/stock provider listed a SHOP record/);
  });
});
