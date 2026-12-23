/**
 * TWO REQUESTS ON ONE EXPENSE AT THE SAME MOMENT. The same cases on both engines: expense-overlap.race.postgres.test.ts
 * and expense-overlap.race.mongo.test.ts each give this module their real client. After every case the Cash & Bank
 * Accounts, the books and the Owner Ledger say the same, and say what the Expense says.
 *
 * Every case is run with the two meeting in each of three ways, so that the meeting is certain:
 *   before   the other request commits after this one has looked, before its transaction starts;
 *   inside   the other request commits after this one's transaction has taken its snapshot;
 *   held     the other request has written and is held before it commits until this one meets it (pg-race.ts).
 * The client handed to the app must be `meetable(observeTransactions(client))`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { race, record, type Raw } from "./pg-race";

export type OverlapEngine = { name: "postgres" | "mongo"; prisma: PrismaClient; raw: Raw; schema: string };
const MEETINGS = ["before", "inside", "held"] as const;
type Where = (typeof MEETINGS)[number];

type Work = (tx: never) => Promise<unknown>;
type Run = (work: Work, ...rest: unknown[]) => Promise<unknown>;
/** On globalThis: the mocked `@/lib/prisma` loads its own copy of this module after vi.resetModules(). */
const shared = ((globalThis as { __expenseOverlap?: { around: ((run: Run, work: Work, rest: unknown[]) => Promise<unknown>) | null } }).__expenseOverlap ??= { around: null });

/** The app's client, whose next transactions a case may put itself around. */
export function meetable<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== "$transaction") return value;
      const run: Run = (work, ...rest) => (value as Run).call(target, work, ...rest);
      return (work: Work, ...rest: unknown[]) => (shared.around && typeof work === "function" ? shared.around(run, work, rest) : run(work, ...rest));
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = { status: number; body: Record<string, any> };
type Request = () => Promise<Answer>;
type HandlerName = "createExpense" | "updateExpense" | "cancelExpense" | "deleteExpensePermanentlyHandler";
const day = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));
const refused = (status: number, error: string): Answer => ({ status, body: { success: false, error } });
const ALREADY_CANCELLED = refused(409, "This expense is already cancelled");
const CANNOT_CHANGE = refused(409, "A cancelled expense cannot be changed");
const RELOAD = refused(409, "The expense was changed by someone else; reload it and try again");
const NOT_FOUND = refused(404, "Expense not found");

export function expenseOverlapCases(engine: () => OverlapEngine): void {
  const db = () => engine().prisma;
  let n = 0;
  let company = "", admin = "", till = "", bank = "", repairs = "", office = "";
  let here = "", elsewhere = "", unit = "", nextUnit = "", request = "";

  beforeAll(async () => {
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    // Loaded beforehand, so that a request spends its time in the database.
    await import("@/controller/admin/expense/ExpenseController");
  }, 120_000);
  afterEach(() => {
    shared.around = null;
  });

  beforeEach(async () => {
    const p = db();
    const tag = `${process.pid}.${++n}`;
    company = (await p.company.create({ data: { name: "Overlap Homes (invented)", phone: "+252610000000", email: `expense.${tag}@example.test`, country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "UTC" } })).id;
    const user = async (role: string, name: string) =>
      (await p.user.create({ data: { name, email: `${name.replace(/ /g, ".").toLowerCase()}.${tag}@example.test`, password: "not-a-login", role, companyId: company } as never })).id;
    admin = await user("ADMIN", "Overlap Admin");
    await p.booksSettings.create({ data: { companyId: company, booksStartDate: day(1, 1) } });
    const account = async (name: string) => (await p.account.create({ data: { companyId: company, name, type: "CASH", balance: 1000, bookRef: null } })).id;
    till = await account("Till");
    bank = await account("Bank");
    const category = async (name: string) => (await p.expenseCategory.create({ data: { companyId: company, name, isActive: true, isDeleted: false } })).id;
    repairs = await category("Invented repairs");
    office = await category("Invented office");
    const books = await import("@/services/books/books.service");
    await books.ensureChartOfAccounts(p as never, company);
    await books.ensureExpenseCategoriesLinked(p as never, company);
    const building = async (name: string) => (await p.building.create({ data: { companyId: company, name } })).id;
    here = await building("Overlap Heights");
    elsewhere = await building("Overlap Court");
    const { openOwnership } = await import("@/business/core/ownership.service");
    const owned = async (unitNumber: string) => {
      const id = (await p.unit.create({ data: { companyId: company, buildingId: here, unitNumber, floorNumber: 1 } })).id;
      await openOwnership(p as never, { companyId: company, unitId: id, ownerId: await user("PROPERTY_OWNER", `Owner ${unitNumber}`), startDate: day(1, 1) });
      return id;
    };
    unit = await owned("101");
    nextUnit = await owned("102");
    request = (await p.maintenanceRequest.create({ data: { companyId: company, buildingId: here, title: "Invented leak", reportedById: admin } })).id;
  }, 60_000);

  const act = (name: HandlerName, expenseId: string | null, body: object = {}, more: object = {}): Request => async () => {
    const answers: Answer[] = [];
    let status = 200;
    const res = { status(s: number) { status = s; return res; }, json(b: Answer["body"]) { answers.push({ status, body: b }); return res; } };
    const handler = (await import("@/controller/admin/expense/ExpenseController"))[name] as unknown as (req: never, res: never) => Promise<unknown>;
    await handler({ user: { id: admin, companyId: company, role: "ADMIN" }, params: expenseId ? { expenseId } : {}, query: {}, headers: {}, body, ...more } as never, res as never);
    expect(answers, "one answer to one request").toHaveLength(1);
    return answers[0];
  };
  const cancel = (id: string, more?: object) => act("cancelExpense", id, { reason: "Entered twice" }, more);
  const edit = (id: string, body: object, more?: object) => act("updateExpense", id, body, more);
  const gone = (id: string) => act("deleteExpensePermanentlyHandler", id);
  const paid = async (more: object = {}): Promise<string> => {
    const made = await act("createExpense", null, { title: "Pump", amount: 100, categoryId: repairs, accountId: till, branchId: here, expenseDate: "2026-03-02", ...more })();
    expect(made).toMatchObject({ status: 201 });
    return made.body.data.id;
  };
  /** An Expense that moved no money: the only live one that may be deleted for good. */
  const neverPaid = async () => (await db().expense.create({ data: { companyId: company, categoryId: repairs, title: "Old, no account", amount: 70, buildingId: here, expenseDate: day(3, 2) } })).id;

  const row = (id: string) => db().expense.findUnique({ where: { id } });
  const balance = async (id: string) => (await db().account.findUniqueOrThrow({ where: { id } })).balance;
  const inTheBooks = async (where: object) => {
    const accounts = await db().ledgerAccount.findMany({ where: { companyId: company, ...where }, select: { id: true } });
    const lines = await db().journalLine.findMany({ where: { ledgerAccountId: { in: accounts.map((a) => a.id) } }, select: { debit: true, credit: true } });
    return lines.reduce((s, l) => s + l.debit - l.credit, 0);
  };
  const entries = async () =>
    (await db().journalEntry.findMany({ where: { companyId: company }, select: { reversedAt: true, reversalOfId: true } })).map((e) => (e.reversalOfId ? "reversal" : e.reversedAt ? "reversed" : "active")).sort();
  /** Accounts, books and Owner Ledger agree with each other and with the Expense; returns what is left in the Till. */
  const agreed = async (id: string): Promise<number> => {
    const e = await row(id);
    const spent = (account: string) => (e && !e.cancelledAt && e.accountId === account ? e.amount : 0);
    const charged = e && !e.cancelledAt && e.isOwnerChargeable ? e.amount : 0;
    const charges = await db().ownerLedgerTransaction.findMany({ where: { companyId: company, isDeleted: false, type: "OWNER_CHARGE" }, select: { amount: true, unitId: true } });
    const found = {
      till: await balance(till),
      tillInTheBooks: 1000 + (await inTheBooks({ cashAndBankAccountId: till })),
      bank: await balance(bank),
      bankInTheBooks: 1000 + (await inTheBooks({ cashAndBankAccountId: bank })),
      ownerLedger: charges.map((c) => ({ amount: c.amount, unitId: c.unitId })),
      ownersInTheBooks: await inTheBooks({ systemKey: "OWNER_FUNDS_PAYABLE" }),
    };
    expect(found).toEqual({
      till: 1000 - spent(till),
      tillInTheBooks: 1000 - spent(till),
      bank: 1000 - spent(bank),
      bankInTheBooks: 1000 - spent(bank),
      ownerLedger: charged ? [{ amount: charged, unitId: e!.unitId }] : [],
      ownersInTheBooks: charged,
    });
    return found.till;
  };

  /** `others` commit one by one: the first as `where` says; with "inside", each next one in the next attempt. */
  const meet = async (where: Where, name: string, id: string, others: Request[], mine: Request): Promise<{ theirs: Answer; mine: Answer }> => {
    if (where === "held") {
      const out = await race(engine().raw, engine().schema, others[0], mine);
      record(`expense-overlap-${engine().name}-${name}`, out);
      if (!out.a.ok) throw out.a.thrown;
      if (!out.b.ok) throw out.b.thrown;
      expect(out.releasedBecause, "the second request met the first one's uncommitted write").toBe("B waits on a lock");
      return { theirs: out.a.value, mine: out.b.value };
    }
    const waiting = [...others];
    const theirs: Answer[] = [];
    let busy = false;
    const next = async () => {
      const other = waiting.shift();
      if (!other) return;
      busy = true;
      theirs.push(await other());
      busy = false;
    };
    shared.around = async (run, work, rest) => {
      if (busy || !waiting.length) return run(work, ...rest);
      if (where === "before") {
        await next();
        return run(work, ...rest);
      }
      return run(async (tx) => {
        await (tx as PrismaClient).expense.findFirst({ where: { id } });
        await next();
        return work(tx);
      }, ...rest);
    };
    const answer = await mine();
    expect(waiting, "the requests met").toHaveLength(0);
    return { theirs: theirs[0], mine: answer };
  };

  // ---------------------------------------------------------------- one after the other
  const ownerPays = () => paid({ unitId: unit, isOwnerChargeable: true });

  it("control: one after the other, the second request is judged on what the first left", async () => {
    const id = await ownerPays();
    expect(await agreed(id)).toBe(900);
    expect(await edit(id, { amount: 130 })()).toMatchObject({ status: 200, body: { success: true, message: "Expense updated successfully", data: { id, amount: 130, account: { id: till }, cancelledAt: null } } });
    expect((await edit(id, { amount: 150 })()).status).toBe(200);
    expect(await agreed(id)).toBe(850);
    expect((await gone(id)()).status).toBe(409);
    expect(await cancel(id)()).toMatchObject({ status: 200, body: { success: true, message: "Expense cancelled", data: { id, amount: 150, cancelReason: "Entered twice", cancelledById: admin, category: { id: repairs } } } });
    expect(await agreed(id)).toBe(1000);
    expect(await cancel(id)()).toEqual(ALREADY_CANCELLED);
    expect(await edit(id, { amount: 130 })()).toEqual(CANNOT_CHANGE);
    expect(await agreed(id)).toBe(1000);
    expect((await gone(id)()).status).toBe(200);
    expect(await edit(id, { amount: 130 })()).toEqual(NOT_FOUND);
    expect(await cancel(id)()).toEqual(NOT_FOUND);
    expect(await agreed(id)).toBe(1000);
  });

  describe.each(MEETINGS)("the two requests meet: %s", (where) => {
    // -------------------------------------------------------------- cancels and amounts
    it.each([["the Company pays", false], ["the Owner is charged", true]])("two cancels, %s: one Reversal, the second is refused", async (_who, ownerCharged) => {
      const id = ownerCharged ? await ownerPays() : await paid();
      const { theirs, mine } = await meet(where, `two-cancels-${where}`, id, [cancel(id)], cancel(id));
      expect(theirs.status).toBe(200);
      expect(mine).toEqual(ALREADY_CANCELLED);
      expect(await agreed(id)).toBe(1000);
      expect(await entries()).toEqual(["reversal", "reversed"]);
    });
    it("two edits of the amount: the first stands, the second is asked to reload", async () => {
      const id = await ownerPays();
      const { theirs, mine } = await meet(where, `two-edits-${where}`, id, [edit(id, { amount: 130 })], edit(id, { amount: 150 }));
      expect(theirs.status).toBe(200);
      expect(mine).toEqual(RELOAD);
      expect(await agreed(id)).toBe(870);
      expect((await edit(id, { amount: 150 })()).status).toBe(200);
      expect(await agreed(id)).toBe(850);
    });
    it("a cancel as an edit lands: the edited amount comes back", async () => {
      const id = await ownerPays();
      const { theirs, mine } = await meet(where, `cancel-after-edit-${where}`, id, [edit(id, { amount: 130 })], cancel(id));
      expect([theirs.status, mine.status]).toEqual([200, 200]);
      expect(mine.body.data).toMatchObject({ amount: 130, cancelReason: "Entered twice" });
      expect(await agreed(id)).toBe(1000);
    });
    it("a cancel as the Expense moves to another Account: the money comes back to that one", async () => {
      const id = await ownerPays();
      const { mine } = await meet(where, `cancel-after-move-${where}`, id, [edit(id, { accountId: bank })], cancel(id));
      expect(mine.status).toBe(200);
      expect(await agreed(id)).toBe(1000);
    });
    it.each([["its amount", { amount: 130 }], ["only its description", { description: "seen" }]])("an edit of %s as a cancel lands: refused, and the Expense stays cancelled", async (_what, body) => {
      const id = await ownerPays();
      const { theirs, mine } = await meet(where, `edit-after-cancel-${where}`, id, [cancel(id)], edit(id, body));
      expect(theirs.status).toBe(200);
      expect(mine).toEqual(CANNOT_CHANGE);
      expect(await row(id)).toMatchObject({ amount: 100, description: null });
      expect(await agreed(id)).toBe(1000);
    });

    // -------------------------------------------------------------- an edit never undoes another one
    const changes: Array<[string, () => object]> = [
      ["account", () => ({ accountId: bank })],
      ["building", () => ({ branchId: elsewhere })],
      ["unit", () => ({ unitId: nextUnit })],
      ["maintenance request", () => ({ maintenanceRequestId: request })],
      ["charge to the Owner", () => ({ isOwnerChargeable: false })],
      ["amount", () => ({ amount: 130 })],
      ["date", () => ({ expenseDate: "2026-03-05" })],
    ];
    it.each(changes)("an edit as another one changes the %s: asked to reload, and that change stays", async (field, change) => {
      // Alone in its building: moving one with a Unit drops the Unit as well.
      const id = field === "building" ? await paid() : await ownerPays();
      const before = await row(id);
      const { theirs, mine } = await meet(where, `edit-after-change-${where}`, id, [edit(id, change())], edit(id, { description: "seen" }));
      expect(theirs.status).toBe(200);
      expect(mine).toEqual(RELOAD);
      const after = (await row(id))!;
      // Their answer is the row they left: not one field of it moved since.
      const left = Object.fromEntries(Object.keys(after).map((k) => [k, theirs.body.data[k]]));
      expect(after).toEqual(left);
      expect({ ...after, updatedAt: null }).not.toEqual({ ...before, updatedAt: null });
      await agreed(id);
    });
    it("two edits that do not touch each other are both kept", async () => {
      const id = await ownerPays();
      const { theirs, mine } = await meet(where, `title-and-description-${where}`, id, [edit(id, { title: "Water pump" })], edit(id, { description: "seen" }));
      expect([theirs.status, mine.status]).toEqual([200, 200]);
      expect(await row(id)).toMatchObject({ title: "Water pump", description: "seen", amount: 100 });
      expect(await agreed(id)).toBe(900);
    });
    it("an edit of the amount as another one changes the category: the new amount is in the new category", async () => {
      const id = await paid();
      const { theirs, mine } = await meet(where, `amount-after-category-${where}`, id, [edit(id, { categoryId: office })], edit(id, { amount: 130 }));
      expect([theirs.status, mine.status]).toEqual([200, 200]);
      expect(await agreed(id)).toBe(870);
      const { ledgerAccountId } = await db().expenseCategory.findUniqueOrThrow({ where: { id: office } });
      expect(await inTheBooks({ id: ledgerAccountId })).toBe(130);
    });

    // -------------------------------------------------------------- deleted for good
    it.each([["an edit", "edit"], ["a cancel", "cancel"], ["a second delete", "gone"]] as const)("%s as the Expense is deleted for good: not found", async (_what, which) => {
      const id = await neverPaid();
      const { theirs, mine } = await meet(where, `${which}-after-delete-${where}`, id, [gone(id)], { edit: edit(id, { amount: 80 }), cancel: cancel(id), gone: gone(id) }[which]);
      expect(theirs.status).toBe(200);
      expect(mine).toEqual(NOT_FOUND);
      expect(await row(id)).toBeNull();
      expect(await agreed(id)).toBe(1000);
    });
    it("a permanent delete as the Expense is paid: refused, it is in the books now", async () => {
      const id = await neverPaid();
      const { theirs, mine } = await meet(where, `delete-after-payment-${where}`, id, [edit(id, { accountId: till })], gone(id));
      expect([theirs.status, mine.status]).toEqual([200, 409]);
      expect(mine.body.error).toMatch(/^This expense is in the books/);
      expect(await agreed(id)).toBe(930);
    });

    // -------------------------------------------------------------- a manager's buildings
    it.each([["edit", "updateExpense"], ["cancel", "cancelExpense"]] as const)("a manager's %s as the Expense moves to a building that is not his: refused", async (_what, handler) => {
      const id = await paid();
      const manager = { managerScope: { companyId: company, buildingIds: [here] } };
      const { theirs, mine } = await meet(where, `manager-${handler}-${where}`, id, [edit(id, { branchId: elsewhere })], act(handler, id, { amount: 130, reason: "Entered twice" }, manager));
      expect(theirs.status).toBe(200);
      expect(mine).toEqual({ status: 403, body: { success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" } });
      expect(await row(id)).toMatchObject({ buildingId: elsewhere, amount: 100, cancelledAt: null });
      expect(await agreed(id)).toBe(900);
    });
  });

  it("every attempt looks again: an edit run again after one change finds the cancel that came after it", async () => {
    const id = await ownerPays();
    const { mine } = await meet("inside", "every-attempt", id, [edit(id, { title: "Water pump" }), cancel(id)], edit(id, { amount: 130 }));
    expect(mine).toEqual(CANNOT_CHANGE);
    expect(await agreed(id)).toBe(1000);
  });
  it("every attempt looks again: a cancel run again after each of two edits gives back the last amount", async () => {
    const id = await ownerPays();
    const { mine } = await meet("inside", "every-attempt", id, [edit(id, { amount: 130 }), edit(id, { amount: 150 })], cancel(id));
    expect(mine).toMatchObject({ status: 200, body: { data: { amount: 150 } } });
    expect(await agreed(id)).toBe(1000);
  });
}
