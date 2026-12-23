import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { CashAndBankController } from "@/business/books/cash-and-bank/presentation/cash-and-bank.controller";
import { ServiceCashAndBankBooks } from "@/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books";

// #205: the handlers are NestJS's CashAndBankController, composed as CashAndBankModule composes it.
const cashAndBank = new CashAndBankController(new ServiceCashAndBankBooks());
const deleteAccount = (req: Request, res: Response) => cashAndBank.deleteAccount(req, res);
const listAccounts = (req: Request, res: Response) => cashAndBank.listAccounts(req, res);
const createBankDeposit = (req: Request, res: Response) => cashAndBank.createBankDeposit(req, res);
import { postCashAndBank, withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE } from "./cash-and-bank-rules";

/**
 * Brief 9 AS, R6-E-1 (A2 E-11): an association's money Account (bookRef set) is not one of PM's
 * Cash & Bank Accounts. PM's picker and Transfers leave it out; postCashAndBank refuses any PM
 * movement into it, as the line under the filter, for the paths nobody traced.
 */

const C = "c1";
let db: FakePrisma;

function call(handler: (req: Request, res: Response) => unknown, body: unknown = {}, query: Record<string, string> = {}, params: Record<string, string> = {}) {
  const out: { status: number; json: unknown } = { status: 0, json: null };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(payload: unknown) {
      out.json = payload;
      return this;
    },
  } as unknown as Response;
  return Promise.resolve(handler({ user: { companyId: C, id: "admin1" }, body, query, params } as unknown as Request, res)).then(() => out);
}

beforeEach(() => {
  db = new FakePrisma();
  h.db = db;
  db.seed("account", { id: "company-bank", companyId: C, name: "Salaam Bank", type: "BANK", balance: 500, isDeleted: false, isActive: true });
  db.seed("account", { id: "assoc-bank", companyId: C, name: "Hodan Owners bank", type: "BANK", balance: 0, isDeleted: false, isActive: true, bookRef: "assoc:as1" });
});

describe("R6-E-1: an association's money Account is out of PM's reach", () => {
  it("PM's Cash & Bank list leaves it out", async () => {
    const out = await call(listAccounts);
    expect(out.status).toBe(200);
    expect((out.json as { data: { id: string }[] }).data.map((a) => a.id)).toEqual(["company-bank"]);
  });

  it("a Transfer into it, or out of it, is refused as not found", async () => {
    const into = await call(createBankDeposit, { amount: 10, depositedAt: "2026-03-05", fromAccountId: "company-bank", toAccountId: "assoc-bank" });
    expect(into.status).toBe(400);
    const outOf = await call(createBankDeposit, { amount: 10, depositedAt: "2026-03-05", fromAccountId: "assoc-bank", toAccountId: "company-bank" });
    expect(outOf.status).toBe(400);
    expect(db.all("accountTransaction")).toHaveLength(0);
  });

  it("postCashAndBank refuses a PM movement into it (the line under the filter), and takes a levy payment", async () => {
    const post = (referenceType: string) =>
      withCashAndBankTransaction(
        (tx) => postCashAndBank(tx, { companyId: C, entries: [{ accountId: "assoc-bank", type: "CREDIT", amount: 750 }], referenceType: referenceType as never, referenceId: "r1" }),
        { client: db.runner },
      );
    await expect(post(CASH_AND_BANK_REFERENCE.PAYMENT)).rejects.toThrow(/association's account/);
    expect(db.all("accountTransaction")).toHaveLength(0);
    await post(CASH_AND_BANK_REFERENCE.LEVY_PAYMENT);
    expect(db.all("accountTransaction")).toHaveLength(1);
  });
});

// ----- brief 16 P3-B (ledger review F1) -----
describe("ledger review F1: an association's Cash & Bank Account cannot be deleted", () => {
  beforeEach(() => {
    // The Company may use Association Management, so the account answers by id (brief 9 SW) and Delete is reachable.
    process.env.ENABLED_MODULES = "assoc";
    db.seed("entitlement", { companyId: C, capability: "assoc", status: "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  });
  const row = (id: string) => db.all("account").find((a) => a.id === id)!;

  it("DELETE on the association's account is refused (400) in plain words with a stable code, and the account is untouched", async () => {
    const out = await call(deleteAccount, {}, {}, { accountId: "assoc-bank" });
    expect(out.status).toBe(400);
    expect(out.json).toMatchObject({
      success: false,
      error: "Hodan Owners bank is an association's account; it cannot be deleted",
      code: "ASSOCIATION_ACCOUNT_NOT_DELETABLE",
    });
    expect(row("assoc-bank")).toMatchObject({ isDeleted: false, isActive: true, bookRef: "assoc:as1" });
  });

  it("so a levy payment in it can still be cancelled afterwards (the money is never stranded)", async () => {
    const post = (referenceType: string, type: "CREDIT" | "DEBIT") =>
      withCashAndBankTransaction(
        (tx) => postCashAndBank(tx, { companyId: C, entries: [{ accountId: "assoc-bank", type, amount: 200 }], referenceType: referenceType as never, referenceId: "lp1" }),
        { client: db.runner },
      );
    await post(CASH_AND_BANK_REFERENCE.LEVY_PAYMENT, "CREDIT");
    await call(deleteAccount, {}, {}, { accountId: "assoc-bank" });
    await post(CASH_AND_BANK_REFERENCE.LEVY_PAYMENT_CANCEL, "DEBIT"); // on the parent: "Cash & Bank Account not found"
    expect(row("assoc-bank").balance).toBe(0);
  });

  it("the Company's own account is deleted as before (soft: kept, marked deleted and inactive)", async () => {
    const out = await call(deleteAccount, {}, {}, { accountId: "company-bank" });
    expect(out.status).toBe(200);
    expect(out.json).toMatchObject({ success: true, message: "Cash & Bank Account deleted" });
    expect(row("company-bank")).toMatchObject({ isDeleted: true, isActive: false });
  });

  it("while the Company may not use Association Management the account still answers as not found, as before", async () => {
    process.env.ENABLED_MODULES = "sales"; // Association Management not released
    const out = await call(deleteAccount, {}, {}, { accountId: "assoc-bank" });
    expect(out.status).toBe(404);
    expect(row("assoc-bank").isDeleted).toBe(false);
  });
});
// ----- end brief 16 P3-B -----
