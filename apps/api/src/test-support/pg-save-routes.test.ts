/** The judges of pg-save-routes.ts, each shown to catch what it is for. The requests themselves need a PostgreSQL. */
import { describe, expect, it } from "vitest";
import { askProblems } from "./pg-read-routes";
import { changesOf, coverageProblems, figures, ledgerFaults, said, type Snapshot } from "./pg-save-routes";

describe("coverageProblems", () => {
  const inv = { writesExcluded: ["PUT /api/v1/admin/things/:id", "DELETE /api/v1/admin/things/:id", "PUT /api/v1/admin/others/:id"], nestServed: [{ route: "POST /api/v1/admin/things" }] };
  const THINGS = /\/things(\/|$)/;
  const WHY = "It sends to a provider that has no stand-in yet.";
  const problems = (tested: string[], named: Record<string, string> = {}, group = THINGS) => coverageProblems(group, tested, named, inv);

  it("is empty when every route of the group is tested or named, and one that moved to NestJS may stay tested", () => {
    expect(problems([inv.writesExcluded[0], "POST /api/v1/admin/things"], { [inv.writesExcluded[1]]: WHY })).toEqual([]);
  });
  it("names a route that is neither, one that is both, one that is gone, and a reason left empty", () => {
    expect(problems([inv.writesExcluded[0]])).toEqual(["DELETE /api/v1/admin/things/:id is neither tested nor named"]);
    expect(problems(inv.writesExcluded.slice(0, 2), { [inv.writesExcluded[1]]: WHY })).toEqual(["DELETE /api/v1/admin/things/:id is both tested and named"]);
    expect(problems([...inv.writesExcluded.slice(0, 2), "PUT /api/v1/admin/things/old"])).toEqual(["PUT /api/v1/admin/things/old is tested but is not in the inventory"]);
    expect(problems([inv.writesExcluded[0]], { [inv.writesExcluded[1]]: " " })).toEqual(["DELETE /api/v1/admin/things/:id is named without a reason"]);
  });
  it("a group wholly on NestJS has no problem; a pattern that matches a read alone, or nothing at all, still has one", () => {
    const moved = { writesExcluded: ["PUT /api/v1/admin/others/:id"], nestServed: [{ route: "POST /api/v1/admin/things" }, { route: "GET /api/v1/admin/lists" }] };
    expect(coverageProblems(THINGS, ["POST /api/v1/admin/things"], {}, moved)).toEqual([]);
    expect(coverageProblems(/\/lists$/, [], {}, moved)).toEqual(["no save route of the inventory matches /\\/lists$/"]);
    expect(coverageProblems(/nothing/, [], {}, moved)).toEqual(["no save route of the inventory matches /nothing/"]);
  });
  it("fails when the group's pattern matches nothing", () => {
    expect(problems([], {}, /nothing/)).toHaveLength(1);
  });
});

describe("askProblems", () => {
  const problems = (path: string) => askProblems({ route: "GET /things/:id", asks: [{ why: "spelt another way", path }] });

  it("a path that is the route's own, in another case or with a trailing slash, is no problem", () => {
    for (const path of ["/things/:id", "/things/:id/", "/THINGS/:id"]) expect(problems(path)).toEqual([]);
  });
  it("names a path that is not the route's, or that another route may answer", () => {
    for (const path of ["/others/:id", "/things", "/things/:id/lines", "/things/latest", "/things/:id//"]) {
      expect(problems(path)).toEqual([`GET /things/:id: "spelt another way" is sent to ${path}, which is not the route's path`]);
    }
  });
});

describe("ledgerFaults", () => {
  // Rent of 100 received into the bank, half of it paid out to the Owner.
  const good = (): Snapshot => ({
    journal_entry: [{ id: "e1", company_id: "c", source_type: "PAYMENT", total_amount: 100 }, { id: "e2", company_id: "c", source_type: "OWNER_PAYOUT", total_amount: 50 }],
    journal_line: [
      { id: "l1", company_id: "c", journal_entry_id: "e1", ledger_account_id: "bank", debit: 100, credit: 0 },
      { id: "l2", company_id: "c", journal_entry_id: "e1", ledger_account_id: "owed", owner_id: "o", debit: 0, credit: 100 },
      { id: "l3", company_id: "c", journal_entry_id: "e2", ledger_account_id: "owed", owner_id: "o", debit: 50, credit: 0 },
      { id: "l4", company_id: "c", journal_entry_id: "e2", ledger_account_id: "bank", debit: 0, credit: 50 },
    ],
    ledger_account: [
      { id: "bank", company_id: "c", code: "1000", cash_and_bank_account_id: "a" },
      { id: "owed", company_id: "c", code: "2000", system_key: "OWNER_FUNDS_PAYABLE", cash_and_bank_account_id: null },
      { id: "deposits", company_id: "c", code: "2070", cash_and_bank_account_id: null },
    ],
    account: [{ id: "a", name: "Main bank", balance: 50 }],
    account_transaction: [{ account_id: "a", type: "CREDIT", amount: 100, balance_after: 100 }, { account_id: "a", type: "DEBIT", amount: 50, balance_after: 50 }],
    invoice: [{ id: "i", invoice_number: "1", lease_id: "l", period_start_date: "2026-12-01", status: "PARTIALLY_PAID", total_amount: 120, paid_amount: 100, balance: 20 }],
    financial_payment: [{ invoice_id: "i", amount: 100, allocated_rent: 90, status: "PAID", is_deleted: false }],
    rent_schedule: [{ id: "r", lease_id: "l", period_start_date: "2026-12-01", expected_amount: 110, paid_amount: 90 }],
    owner_invoice: [{ id: "oi", status: "PARTIALLY_PAID", total_amount: 60, paid_amount: 20, balance: 40 }],
    owner_invoice_payment: [{ owner_invoice_id: "oi", amount: 20 }, { owner_invoice_id: "oi", amount: 5, is_cancelled: true }],
    supplier_bill: [{ id: "sb", status: "PAID", total_amount: 30, paid_amount: 30, balance: 0 }],
    supplier_payment: [{ supplier_bill_id: "sb", amount: 30 }],
    bulk_utility_bill: [{ id: "bb", status: "UNPAID", total_amount: 75, paid_amount: 0, balance: 75 }],
    bulk_utility_bill_payment: [{ bulk_utility_bill_id: "bb", amount: 75, is_cancelled: true }],
    pm_reservations: [{ company_id: "c", state: "REFUNDED", deposit_minor: 4000 }],
    owner_ledger_transaction: [{ id: "1", company_id: "c", created_at: "2026-12-01", owner_id: "o", type: "RENT_INCOME", amount: 100, running_balance: 100 }, { id: "2", company_id: "c", created_at: "2026-12-02", owner_id: "o", type: "OWNER_PAYOUT", amount: 50, running_balance: 50 }],
  });
  it("is empty for books that agree", () => expect(ledgerFaults(good())).toEqual([]));
  it.each<[string, string, number, Record<string, unknown>, RegExp]>([
    ["a cent on one side of an entry", "journal_line", 1, { credit: 100.01 }, /^journal entry PAYMENT/],
    ["an entry's total", "journal_entry", 1, { total_amount: 49 }, /^journal entry OWNER_PAYOUT/],
    ["a line of another Company", "journal_line", 2, { company_id: "d" }, /is not its entry's Company's/],
    ["a stored account balance", "account", 0, { balance: 50.01 }, /Main bank: balance 5001/],
    ["a running account balance", "account_transaction", 1, { balance_after: 49 }, /no transaction carries/],
    ["an account posted to the wrong side of the books", "journal_line", 3, { ledger_account_id: "owed" }, /5000 in its transactions, 10000 in the books/],
    ["an Invoice's paid amount", "invoice", 0, { paid_amount: 99 }, /^Invoice 1/],
    ["an Invoice's balance", "invoice", 0, { balance: 0 }, /^Invoice 1/],
    ["an Owner's running balance", "owner_ledger_transaction", 1, { running_balance: 100 }, /^Owner o: the row OWNER_PAYOUT/],
    ["an earlier running balance of an Owner", "owner_ledger_transaction", 0, { running_balance: 50 }, /^Owner o: the row RENT_INCOME/],
    ["an Owner's balance the books do not owe", "journal_line", 2, { owner_id: "p" }, /^Owner o: the Owner Ledger comes to 5000, the books owe 10000/m],
    ["an Owner the books owe who has no ledger", "journal_line", 2, { owner_id: "p" }, /^Owner p: the Owner Ledger comes to 0, the books owe -5000/m],
    ["a rent period's paid amount", "rent_schedule", 0, { paid_amount: 100 }, /^rent period r/],
    ["rent moved to another part of the payment", "financial_payment", 0, { allocated_rent: 80 }, /^rent period r/],
    ["an Owner Invoice's paid amount", "owner_invoice", 0, { paid_amount: 25 }, /^owner_invoice oi/],
    ["a Supplier Bill's balance", "supplier_bill", 0, { balance: 1 }, /^supplier_bill sb/],
    ["a Bulk Bill that keeps a cancelled payment", "bulk_utility_bill", 0, { paid_amount: 75, balance: 0 }, /^bulk_utility_bill bb/],
    ["a deposit held that the books do not hold", "pm_reservations", 0, { state: "HELD" }, /reservations hold 4000, account 2070 holds 0/],
  ])("finds %s", (_what, table, row, wrong, fault) => {
    const s = good();
    Object.assign(s[table][row], wrong);
    expect(ledgerFaults(s).join("\n")).toMatch(fault);
  });
});

it("figures is the same after a payment and its reversal, and not after the payment alone", () => {
  const line = (id: string, debit: number, credit: number) => ({ id, company_id: "c", ledger_account_id: "bank", debit, credit });
  const at = (balance: number, ...journal_line: Snapshot[string]): Snapshot => ({ ledger_account: [{ id: "bank", company_id: "c", code: "1000" }], account: [{ id: "a", balance }], journal_line });
  const before = figures(at(0));
  expect(figures(at(7, line("1", 7, 0)))).toEqual({ ...before, "Cash & Bank a": 700, "ledger 1000 c": 700 });
  expect(figures(at(0, line("1", 7, 0), line("2", 0, 7)))).toEqual(before);
});

it("said gives the error's words, its fields, or the whole text when it is not JSON", () => {
  const answer = (text: string) => said({ status: 400, text, body: text.startsWith("{") ? JSON.parse(text) : null });
  expect([`{"error":"Not found"}`, `{"error":{"amount":["Too small"]}}`, "forbidden"].map(answer)).toEqual(["Not found", `{"amount":["Too small"]}`, "forbidden"]);
});

it("changesOf finds the rows added, changed and gone, and no other", () => {
  const before = { t: [{ id: "1", v: 1 }, { id: "2", v: 1 }, { id: "3", v: 1 }], u: [{ id: "1" }] };
  const after = { u: [{ id: "1" }], t: [{ id: "4", v: 1 }, { id: "3", v: 1 }, { id: "2", v: 2 }] };
  expect(changesOf(before, after)).toEqual({ t: { added: [{ id: "4", v: 1 }], removed: [{ id: "1", v: 1 }], changed: [{ before: { id: "2", v: 1 }, after: { id: "2", v: 2 } }] } });
});
