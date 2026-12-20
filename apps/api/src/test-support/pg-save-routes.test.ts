/** The judges of pg-save-routes.ts, each shown to catch what it is for. The requests themselves need a PostgreSQL. */
import { describe, expect, it } from "vitest";
import { changesOf, coverageProblems, ledgerFaults, type Snapshot } from "./pg-save-routes";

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
  it("fails when the group's pattern matches nothing", () => {
    expect(problems([], {}, /nothing/)).toHaveLength(1);
  });
});

describe("ledgerFaults", () => {
  // Rent of 100 received into the bank, half of it paid out to the Owner.
  const good = (): Snapshot => ({
    journal_entry: [{ id: "e1", company_id: "c", source_type: "PAYMENT", total_amount: 100 }, { id: "e2", company_id: "c", source_type: "OWNER_PAYOUT", total_amount: 50 }],
    journal_line: [
      { id: "l1", company_id: "c", journal_entry_id: "e1", ledger_account_id: "bank", debit: 100, credit: 0 },
      { id: "l2", company_id: "c", journal_entry_id: "e1", ledger_account_id: "owed", debit: 0, credit: 100 },
      { id: "l3", company_id: "c", journal_entry_id: "e2", ledger_account_id: "owed", debit: 50, credit: 0 },
      { id: "l4", company_id: "c", journal_entry_id: "e2", ledger_account_id: "bank", debit: 0, credit: 50 },
    ],
    ledger_account: [{ id: "bank", cash_and_bank_account_id: "a" }, { id: "owed", cash_and_bank_account_id: null }],
    account: [{ id: "a", name: "Main bank", balance: 50 }],
    account_transaction: [{ account_id: "a", type: "CREDIT", amount: 100, balance_after: 100 }, { account_id: "a", type: "DEBIT", amount: 50, balance_after: 50 }],
    invoice: [{ id: "i", invoice_number: "1", total_amount: 120, paid_amount: 100, balance: 20 }],
    financial_payment: [{ invoice_id: "i", amount: 100, status: "PAID", is_deleted: false }],
    owner_ledger_transaction: [{ owner_id: "o", type: "RENT_INCOME", amount: 100, running_balance: 100 }, { owner_id: "o", type: "OWNER_PAYOUT", amount: 50, running_balance: 50 }],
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
    ["an Owner's running balance", "owner_ledger_transaction", 1, { running_balance: 100 }, /^Owner o/],
  ])("finds %s", (_what, table, row, wrong, fault) => {
    const s = good();
    Object.assign(s[table][row], wrong);
    expect(ledgerFaults(s).join("\n")).toMatch(fault);
  });
});

it("changesOf finds the rows added, changed and gone, and no other", () => {
  const before = { t: [{ id: "1", v: 1 }, { id: "2", v: 1 }, { id: "3", v: 1 }], u: [{ id: "1" }] };
  const after = { u: [{ id: "1" }], t: [{ id: "4", v: 1 }, { id: "3", v: 1 }, { id: "2", v: 2 }] };
  expect(changesOf(before, after)).toEqual({ t: { added: [{ id: "4", v: 1 }], removed: [{ id: "1", v: 1 }], changed: [{ before: { id: "2", v: 1 }, after: { id: "2", v: 2 } }] } });
});
