/**
 * THE SAVE ROUTES OF PAYROLL STILL ON EXPRESS, ON A REAL POSTGRESQL: allowances, deductions, salary structures, salary
 * advances, and a payroll made, processed and paid.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. Payroll is the administrator's: every route
 * is on the admin mount only. After the cases, `also` proves what takes more than one request: an advance taken back by
 * a payroll, an advance undone, and the same request twice.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, figures, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0c); // Hamar Homes
const D = hexId(0xd0c); // another Company
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa200 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C);
const D_ADMIN = person(3, "Farah", "ADMIN", D);

const STAFF = { asha: hexId(0x5001), omar: hexId(0x5002), ilhan: hexId(0x5003), foreign: hexId(0x5004) };
const ALLOWANCE = { housing: hexId(0x5101), transport: hexId(0x5102), spare: hexId(0x5103), foreign: hexId(0x5104), off: hexId(0x5105) };
const DEDUCTION = { tax: hexId(0x5201), spare: hexId(0x5202), foreign: hexId(0x5203), off: hexId(0x5204) };
const STRUCTURE = { asha: hexId(0x5301), omar: hexId(0x5302), foreign: hexId(0x5303) };
const CASH = { bank: hexId(0x8021), mobile: hexId(0x8022), foreign: hexId(0x8023) };
const LEDGER = { bank: hexId(0x8421), capital: hexId(0x8422), foreignBank: hexId(0x8423), foreignCapital: hexId(0x8424) };
/** Ids the app makes in the seed. */
const made = { advance: "", foreignAdvance: "", sep: "", sepLine: "", oct: "", octLine: "", nov: "", novAsha: "", novOmar: "", foreign: "", foreignLine: "", sepPayslip: "", foreignPayslip: "" };
const madeIds = (params: Record<string, keyof typeof made>) =>
  Object.defineProperties({}, Object.fromEntries(Object.entries(params).map(([p, of]) => [p, { get: () => made[of], enumerable: true }]))) as Record<string, string>;

/**
 * Asha: 800, with housing 150.50 and transport 49.50, less tax 80.25: 1,000 gross and 919.75 net. Omar: 600, and an
 * advance of 100 not yet taken back. Ilhan has no salary structure.
 */
async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), utility_supplier_version: 1, ...at });
  }
  for (const u of [ADMIN, MANAGER, D_ADMIN]) await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  for (const [id, company_id, full_name] of [[STAFF.asha, C, "Asha"], [STAFF.omar, C, "Omar"], [STAFF.ilhan, C, "Ilhan"], [STAFF.foreign, D, "Deka"]]) {
    await add("employee", { id, company_id, full_name, role: "MANAGER", employee_code: full_name.toUpperCase(), is_active: true, ...at });
  }
  for (const [table, rows] of [
    ["allowance", [[ALLOWANCE.housing, C, "Housing", "HOU", 150.5], [ALLOWANCE.transport, C, "Transport", "TRN", 49.5], [ALLOWANCE.spare, C, "Phone", null, 20], [ALLOWANCE.foreign, D, "Housing", "HOU", 90]]],
    ["deduction", [[DEDUCTION.tax, C, "Tax", "TAX", 80.25], [DEDUCTION.spare, C, "Uniform", null, 10], [DEDUCTION.foreign, D, "Tax", "TAX", 40]]],
  ] as const) {
    for (const [id, company_id, name, code, amount] of rows) await add(table, { id, company_id, name, code, amount, is_active: true, ...at });
  }
  // Each structure of a Company has its own first day: the list is in that order.
  for (const [id, company_id, employee_id, basic, gross, allowances, deductions] of [
    [STRUCTURE.asha, C, STAFF.asha, 800, 1000, [ALLOWANCE.housing, ALLOWANCE.transport], [DEDUCTION.tax]],
    [STRUCTURE.omar, C, STAFF.omar, 600, 600, [], []],
    [STRUCTURE.foreign, D, STAFF.foreign, 500, 590, [ALLOWANCE.foreign], [DEDUCTION.foreign]],
  ] as const) {
    await add("salary_structure", { id, company_id, employee_id, basic_salary: basic, gross_salary: gross, effective_from: day(id === STRUCTURE.omar ? "2026-02-01" : "2026-01-01"), is_active: true, ...at });
    for (const a of allowances) await add("salary_structure_allowance", { id: `${id}-${a}`, company_id, salary_structure_id: id, allowance_id: a });
    for (const d of deductions) await add("salary_structure_deduction", { id: `${id}-${d}`, company_id, salary_structure_id: id, deduction_id: d });
  }
  await add("allowance", { id: ALLOWANCE.off, company_id: C, name: "Meals", amount: 15, is_active: false, ...at });
  await add("deduction", { id: DEDUCTION.off, company_id: C, name: "Meals", amount: 15, is_active: false, ...at });
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.mobile, company_id: C, name: "EVC wallet", type: "MOBILE_MONEY", balance: 0, ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, ...at });

  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  const rename = (id: string, where: string) => app.raw.$executeRawUnsafe(`UPDATE ledger_account SET id = '${id}' WHERE ${where}`);
  for (const [id, company] of [[LEDGER.capital, C], [LEDGER.foreignCapital, D]]) await rename(id, `company_id = '${company}' AND system_key = 'CAPITAL'`);
  await rename(LEDGER.bank, `cash_and_bank_account_id = '${CASH.bank}'`);
  await rename(LEDGER.foreignBank, `cash_and_bank_account_id = '${CASH.foreign}'`);
  const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const { createManualJournal } = await import("@/services/books/accounting.service");
  for (const [companyId, bank, capital, amount] of [[C, LEDGER.bank, LEDGER.capital, 5000], [D, LEDGER.foreignBank, LEDGER.foreignCapital, 1000]] as const) {
    await withCashAndBankTransaction((tx) => createManualJournal(tx, companyId, { date: "2026-01-02", memo: "Put in by the partners", lines: [{ ledgerAccountId: bank, debit: amount }, { ledgerAccountId: capital, credit: amount }] }, ADMIN.id));
  }

  // The rest through the routes themselves, as the screens make it.
  const send = async (actor: Actor, method: string, to: string, body: unknown = {}) => {
    const answer = await app.request(actor, method, `/admin/hrm${to}`, body);
    if (answer.status >= 300) throw new Error(`seed: ${method} ${to} answered ${answer.status} ${answer.text}`);
    return answer.body?.data;
  };
  made.advance = (await send(ADMIN, "POST", "/advances", { employeeId: STAFF.omar, accountId: CASH.bank, amount: 100, requestDate: "2026-08-03", reason: "School fees" })).id;
  made.foreignAdvance = (await send(D_ADMIN, "POST", "/advances", { employeeId: STAFF.foreign, accountId: CASH.foreign, amount: 50, requestDate: "2026-08-03" })).id;
  const payroll = async (actor: Actor, month: number, employeeIds: string[]) => {
    const m = String(month).padStart(2, "0");
    return send(actor, "POST", "/payrolls", { year: 2026, month, payDate: `2026-${m}-28`, periodStart: `2026-${m}-01`, periodEnd: `2026-${m}-${month === 9 || month === 11 ? 30 : 31}`, employeeIds });
  };
  const sep = await payroll(ADMIN, 9, [STAFF.asha]);
  [made.sep, made.sepLine] = [sep.id, sep.lines[0].id];
  await send(ADMIN, "POST", `/payrolls/${made.sep}/process`);
  const oct = await payroll(ADMIN, 10, [STAFF.asha]);
  [made.oct, made.octLine] = [oct.id, oct.lines[0].id];
  await send(ADMIN, "POST", `/payrolls/${made.oct}/process`);
  await send(ADMIN, "POST", `/payrolls/${made.oct}/pay-salary`, { accountId: CASH.bank });
  const nov = await payroll(ADMIN, 11, [STAFF.asha, STAFF.omar]);
  made.nov = nov.id;
  for (const line of nov.lines) made[line.employeeId === STAFF.asha ? "novAsha" : "novOmar"] = line.id;
  // Asha's November line was typed by hand: 750, not her 800.
  await send(ADMIN, "PUT", `/payrolls/${made.nov}/lines/${made.novAsha}`, { basicSalary: 750, allowanceBreakdown: BREAKDOWN.allowances, deductionBreakdown: BREAKDOWN.deductions });
  const foreign = await payroll(D_ADMIN, 11, [STAFF.foreign]);
  [made.foreign, made.foreignLine] = [foreign.id, foreign.lines[0].id];
  // D's October, processed, so that it has a payslip.
  const foreignOct = await payroll(D_ADMIN, 10, [STAFF.foreign]);
  await send(D_ADMIN, "POST", `/payrolls/${foreignOct.id}/process`);
  for (const [of, payrollId] of [["sepPayslip", made.sep], ["foreignPayslip", foreignOct.id]] as const) made[of] = (await prisma.payslip.findFirstOrThrow({ where: { payrollId } })).id;
}

const BREAKDOWN = {
  allowances: [{ id: ALLOWANCE.housing, name: "Housing", amount: 150.5 }, { id: ALLOWANCE.transport, name: "Transport", amount: 49.5 }],
  deductions: [{ id: DEDUCTION.tax, name: "Tax", amount: 80.25 }],
};

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const foreignSays = (error: string, status = 404) => ({ [FOREIGN_ADMIN]: [status, error] }) as Record<string, [number, string]>;
/** The request names no record: each Company's admin makes one of their own with it. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null };
const DECEMBER = { year: 2026, month: 12, payDate: "2026-12-28", periodStart: "2026-12-01", periodEnd: "2026-12-31", employeeIds: [STAFF.asha, STAFF.omar] };
const ADVANCE = { employeeId: STAFF.asha, accountId: CASH.bank, amount: 75.5, requestDate: "2026-12-08", reason: "Rent" };
/** A payroll line, as its row: what it is paid, and from what. */
const line = (l: Record<string, unknown>) => [l.basic_salary, l.total_allowances, l.gross_salary, l.total_deductions, l.advance_deduction, l.net_salary];
const ASHA_LINE = [800, 200, 1000, 80.25, 0, 919.75];
const OMAR_LINE = [600, 0, 600, 0, 100, 500];

/** An allowance or a deduction: the two are kept the same way. */
const amounts = (kind: "allowance" | "deduction"): SaveRouteCase[] => {
  const [ids, a, Kind] = kind === "allowance" ? [ALLOWANCE, "An", "Allowance"] : [DEDUCTION, "A", "Deduction"];
  const taken = kind === "allowance" ? "HOU" : "TAX";
  const path = `/hrm/${kind}s`;
  return [
    {
      route: `POST ${path}`,
      mounts: ["admin"],
      body: { name: "Overtime", code: " OVT ", amount: 25.75, isTaxable: true, description: "Paid for nights" },
      status: 201,
      audit: [],
      writes: { [kind]: "+1" },
      strangers: OWN_RECORD,
      saved: ({ changes }) => expect(changes[kind].added[0]).toMatchObject({ company_id: C, name: "Overtime", code: "OVT", type: "FIXED_AMOUNT", amount: 25.75, is_taxable: true, description: "Paid for nights", is_active: true, is_deleted: false }),
      refuses: [
        { why: "no name", body: { name: "", amount: 5 }, status: 400, error: /^\{"name":/ },
        { why: "a negative amount", body: { name: "Overtime", amount: -5 }, status: 400, error: /^\{"amount":/ },
        { why: "a code in use", body: { name: "Overtime", code: taken, amount: 5 }, status: 409, error: `${a} ${kind} with this code already exists` },
      ],
    },
    {
      route: `PUT ${path}/:${kind}Id`,
      mounts: ["admin"],
      params: { [`${kind}Id`]: ids.spare },
      body: { name: "Phone and data", amount: 22.5 },
      status: 200,
      audit: [],
      writes: { [kind]: "~1" },
      strangers: foreignSays(`${Kind} not found`),
      saved: ({ changes }) => expect(changes[kind].changed[0].after).toMatchObject({ id: ids.spare, company_id: C, name: "Phone and data", amount: 22.5, is_deleted: false }),
      refuses: [
        { why: "a negative amount", body: { amount: -1 }, status: 400, error: /^\{"amount":/ },
        { why: "a code in use", body: { code: taken }, status: 409, error: `${a} ${kind} with this code already exists` },
        { why: `another Company's ${kind}`, params: { [`${kind}Id`]: ids.foreign }, status: 404, error: `${Kind} not found` },
      ],
    },
    {
      route: `DELETE ${path}/:${kind}Id`,
      mounts: ["admin"],
      params: { [`${kind}Id`]: ids.spare },
      status: 200,
      audit: [],
      writes: { [kind]: "~1" },
      strangers: foreignSays(`${Kind} not found`),
      saved: ({ changes }) => expect(changes[kind].changed[0].after).toMatchObject({ id: ids.spare, is_deleted: true, is_active: false }),
      refuses: [{ why: `another Company's ${kind}`, params: { [`${kind}Id`]: ids.foreign }, status: 404, error: `${Kind} not found` }],
    },
  ];
};

const cases: SaveRouteCase[] = [
  ...amounts("allowance"),
  ...amounts("deduction"),
  {
    route: "POST /hrm/salary-structures",
    mounts: ["admin"],
    body: { employeeId: STAFF.ilhan, basicSalary: 700, allowanceIds: [ALLOWANCE.housing], deductionIds: [DEDUCTION.tax], effectiveFrom: "2026-12-01", notes: "From December" },
    status: 201,
    audit: [],
    writes: { salary_structure: "+1", salary_structure_allowance: "+1", salary_structure_deduction: "+1" },
    strangers: foreignSays("Staff member not found"),
    saved({ changes }) {
      const [structure] = changes.salary_structure.added;
      expect(structure).toMatchObject({ company_id: C, employee_id: STAFF.ilhan, basic_salary: 700, gross_salary: 850.5, effective_from: "2026-12-01T00:00:00", effective_to: null, notes: "From December", is_active: true });
      expect(changes.salary_structure_allowance.added[0]).toMatchObject({ company_id: C, salary_structure_id: structure.id, allowance_id: ALLOWANCE.housing });
      expect(changes.salary_structure_deduction.added[0]).toMatchObject({ company_id: C, salary_structure_id: structure.id, deduction_id: DEDUCTION.tax });
    },
    refuses: [
      { why: "a salary of nothing", body: { employeeId: STAFF.ilhan, basicSalary: 0, effectiveFrom: "2026-12-01" }, status: 400, error: /^\{"basicSalary":/ },
      { why: "no first day", body: { employeeId: STAFF.ilhan, basicSalary: 700 }, status: 400, error: /^\{"effectiveFrom":/ },
      { why: "another Company's staff member", body: { employeeId: STAFF.foreign, basicSalary: 700, effectiveFrom: "2026-12-01" }, status: 404, error: "Staff member not found" },
      { why: "another Company's allowance", body: { employeeId: STAFF.ilhan, basicSalary: 700, allowanceIds: [ALLOWANCE.foreign], effectiveFrom: "2026-12-01" }, status: 404, error: "Allowance not found" },
      { why: "another Company's deduction", body: { employeeId: STAFF.ilhan, basicSalary: 700, deductionIds: [DEDUCTION.foreign], effectiveFrom: "2026-12-01" }, status: 404, error: "Deduction not found" },
    ],
  },
  {
    route: "PUT /hrm/salary-structures/:structureId",
    mounts: ["admin"],
    params: { structureId: STRUCTURE.asha },
    body: { basicSalary: 820.5, allowanceIds: [ALLOWANCE.housing, ALLOWANCE.transport], deductionIds: [DEDUCTION.tax], notes: "A raise" },
    status: 200,
    audit: [],
    // The structure's allowances and deductions are written again, as the form sends them.
    writes: { salary_structure: "~1", salary_structure_allowance: "+2 -2", salary_structure_deduction: "+1 -1" },
    strangers: foreignSays("Salary structure not found"),
    saved({ changes }) {
      expect(changes.salary_structure.changed[0].after).toMatchObject({ id: STRUCTURE.asha, employee_id: STAFF.asha, basic_salary: 820.5, gross_salary: 1020.5, notes: "A raise" });
      expect(changes.salary_structure_allowance.added.map((a) => a.allowance_id).sort()).toEqual([ALLOWANCE.housing, ALLOWANCE.transport].sort());
      expect(changes.salary_structure_deduction.added.map((d) => [d.salary_structure_id, d.deduction_id])).toEqual([[STRUCTURE.asha, DEDUCTION.tax]]);
    },
    refuses: [
      { why: "a negative salary", body: { basicSalary: -1 }, status: 400, error: /^\{"basicSalary":/ },
      { why: "another Company's structure", params: { structureId: STRUCTURE.foreign }, status: 404, error: "Salary structure not found" },
      { why: "another Company's staff member", body: { employeeId: STAFF.foreign }, status: 404, error: "Staff member not found" },
      { why: "another Company's allowance", body: { allowanceIds: [ALLOWANCE.housing, ALLOWANCE.foreign] }, status: 404, error: "Allowance not found" },
      { why: "another Company's deduction", body: { deductionIds: [DEDUCTION.foreign] }, status: 404, error: "Deduction not found" },
    ],
  },
  {
    route: "DELETE /hrm/salary-structures/:structureId",
    mounts: ["admin"],
    params: { structureId: STRUCTURE.asha },
    status: 200,
    audit: [],
    writes: { salary_structure: "~1" },
    strangers: foreignSays("Salary structure not found"),
    saved: ({ changes }) => expect(changes.salary_structure.changed[0].after).toMatchObject({ id: STRUCTURE.asha, is_deleted: true, is_active: false }),
    refuses: [{ why: "another Company's structure", params: { structureId: STRUCTURE.foreign }, status: 404, error: "Salary structure not found" }],
  },
  {
    route: "POST /hrm/advances",
    mounts: ["admin"],
    body: ADVANCE,
    status: 201,
    money: true,
    audit: [],
    writes: { salary_advance: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Staff member not found"),
    async saved({ changes, app }) {
      const [advance] = changes.salary_advance.added;
      expect(advance).toMatchObject({ company_id: C, employee_id: STAFF.asha, account_id: CASH.bank, amount: 75.5, remaining_balance: 75.5, status: "APPROVED", repayment_type: "LUMP_SUM", reason: "Rent", request_date: "2026-12-08T00:00:00" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 75.5, reference_id: advance.id });
      expect(await booked(app, changes)).toEqual({ SALARY_ADVANCE: ["Cash & Bank -75.5", "SALARY_ADVANCES 75.5"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...ADVANCE, amount: 0 }, status: 400, error: /^\{"amount":/ },
      { why: "no account", body: { ...ADVANCE, accountId: undefined }, status: 400, error: /^\{"accountId":/ },
      { why: "more than the account holds", body: { ...ADVANCE, accountId: CASH.mobile }, status: 400, error: /EVC wallet/ },
      { why: "another Company's account", body: { ...ADVANCE, accountId: CASH.foreign }, status: 404, error: "Pay-from Cash & Bank Account not found" },
      { why: "another Company's staff member", body: { ...ADVANCE, employeeId: STAFF.foreign }, status: 404, error: "Staff member not found" },
    ],
  },
  {
    route: "DELETE /hrm/advances/:advanceId",
    mounts: ["admin"],
    params: madeIds({ advanceId: "advance" }),
    status: 200,
    money: true,
    audit: [],
    writes: { salary_advance: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Advance not found"),
    async saved({ changes, app }) {
      expect(changes.salary_advance.changed[0].after).toMatchObject({ id: made.advance, status: "CANCELLED", is_deleted: true });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 100, reference_id: made.advance });
      expect(await booked(app, changes)).toEqual({ SALARY_ADVANCE_CANCEL: ["Cash & Bank 100", "SALARY_ADVANCES -100"] });
    },
    refuses: [{ why: "another Company's advance", params: madeIds({ advanceId: "foreignAdvance" }), status: 404, error: "Advance not found" }],
  },
  // ------------------------------------------------------------------ a payroll
  {
    route: "POST /hrm/payrolls",
    mounts: ["admin"],
    body: DECEMBER,
    status: 201,
    audit: [],
    writes: { payroll: "+1", payroll_line: "+2" },
    strangers: foreignSays("One or more selected staff members were not found", 400),
    saved({ changes }) {
      const [payroll] = changes.payroll.added;
      expect(payroll).toMatchObject({ company_id: C, year: 2026, month: 12, status: "DRAFT", is_deleted: false, pay_date: "2026-12-28T00:00:00", period_start: "2026-12-01T00:00:00", period_end: "2026-12-31T00:00:00" });
      const lines = Object.fromEntries(changes.payroll_line.added.map((l) => (expect(l).toMatchObject({ company_id: C, payroll_id: payroll.id, status: "DRAFT", paid_at: null }), [l.employee_id, line(l)])));
      expect(lines).toEqual({ [STAFF.asha]: ASHA_LINE, [STAFF.omar]: OMAR_LINE });
      const asha = changes.payroll_line.added.find((l) => l.employee_id === STAFF.asha)!;
      expect([asha.salary_structure_id, asha.allowance_breakdown, asha.deduction_breakdown]).toEqual([STRUCTURE.asha, BREAKDOWN.allowances, BREAKDOWN.deductions]);
    },
    refuses: [
      { why: "a month that is not one", body: { ...DECEMBER, month: 13 }, status: 400, error: /^\{"month":/ },
      { why: "nobody to pay", body: { ...DECEMBER, employeeIds: [] }, status: 400, error: /^\{"employeeIds":/ },
      { why: "a month made already", body: { ...DECEMBER, month: 11 }, status: 409, error: "Payroll for 2026-11 already exists" },
      { why: "a staff member with no salary structure", body: { ...DECEMBER, employeeIds: [STAFF.asha, STAFF.ilhan] }, status: 400, error: "No active salary structure for period: Ilhan" },
      { why: "another Company's staff member", body: { ...DECEMBER, employeeIds: [STAFF.asha, STAFF.foreign] }, status: 400, error: "One or more selected staff members were not found" },
    ],
  },
  {
    route: "PUT /hrm/payrolls/:payrollId",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov" }),
    body: { payDate: "2026-11-29" },
    status: 200,
    audit: [],
    writes: { payroll: "~1" },
    strangers: foreignSays("Payroll not found"),
    saved: ({ changes }) => expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, pay_date: "2026-11-29T00:00:00", month: 11, status: "DRAFT" }),
    refuses: [
      { why: "a day that is not one", body: { payDate: "soon" }, status: 400, error: /^\{"payDate":/ },
      { why: "a processed payroll", params: madeIds({ payrollId: "sep" }), status: 400, error: "Processed payrolls cannot be edited" },
      { why: "a paid payroll", params: madeIds({ payrollId: "oct" }), status: 400, error: "Processed payrolls cannot be edited" },
      { why: "another Company's payroll", params: madeIds({ payrollId: "foreign" }), status: 404, error: "Payroll not found" },
    ],
  },
  {
    route: "DELETE /hrm/payrolls/:payrollId",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov" }),
    status: 200,
    audit: [],
    writes: { payroll: "~1" },
    strangers: foreignSays("Payroll not found"),
    saved: ({ changes }) => expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, is_deleted: true, status: "CANCELLED" }),
    refuses: [
      { why: "a processed payroll", params: madeIds({ payrollId: "sep" }), status: 409, error: /^This payroll has 1 processed line\(s\)\. .*Nothing was changed\.$/ },
      { why: "a paid payroll", params: madeIds({ payrollId: "oct" }), status: 409, error: /^This payroll has 1 paid line\(s\): .*Nothing was changed\.$/ },
      { why: "another Company's payroll", params: madeIds({ payrollId: "foreign" }), status: 404, error: "Payroll not found" },
    ],
  },
  {
    route: "DELETE /hrm/payrolls/:payrollId/lines/:lineId",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov", lineId: "novOmar" }),
    status: 200,
    audit: [],
    writes: { payroll_line: "-1", payroll: "~1" },
    strangers: foreignSays("Payroll line not found"),
    saved({ changes }) {
      expect(changes.payroll_line.removed[0]).toMatchObject({ id: made.novOmar, employee_id: STAFF.omar });
      expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, status: "DRAFT", is_deleted: false });
    },
    refuses: [
      { why: "a processed line", params: madeIds({ payrollId: "sep", lineId: "sepLine" }), status: 400, error: "Only draft payroll lines can be deleted" },
      { why: "a line of another payroll", params: madeIds({ payrollId: "sep", lineId: "novOmar" }), status: 404, error: "Payroll line not found" },
      { why: "another Company's line", params: madeIds({ payrollId: "foreign", lineId: "foreignLine" }), status: 404, error: "Payroll line not found" },
    ],
  },
  {
    route: "PUT /hrm/payrolls/:payrollId/lines/:lineId",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov", lineId: "novAsha" }),
    body: { basicSalary: 780, allowanceBreakdown: BREAKDOWN.allowances.slice(0, 1), deductionBreakdown: BREAKDOWN.deductions },
    status: 200,
    audit: [],
    writes: { payroll_line: "~1" },
    strangers: foreignSays("Payroll line not found"),
    saved({ changes }) {
      const after = changes.payroll_line.changed[0].after;
      expect(line(after)).toEqual([780, 150.5, 930.5, 80.25, 0, 850.25]);
      expect(after).toMatchObject({ id: made.novAsha, status: "DRAFT", allowance_breakdown: BREAKDOWN.allowances.slice(0, 1) });
    },
    refuses: [
      { why: "a negative salary", body: { basicSalary: -1, allowanceBreakdown: [], deductionBreakdown: [] }, status: 400, error: /^\{"basicSalary":/ },
      { why: "a negative allowance", body: { basicSalary: 780, allowanceBreakdown: [{ ...BREAKDOWN.allowances[0], amount: -1 }], deductionBreakdown: [] }, status: 400, error: /^\{"allowanceBreakdown":/ },
      { why: "no breakdown", body: { basicSalary: 780 }, status: 400, error: /^\{"allowanceBreakdown":/ },
      { why: "an advance deduction typed by hand, with no advance owed", body: { basicSalary: 780, allowanceBreakdown: [], deductionBreakdown: [], advanceDeduction: 100 }, status: 400, error: /^The advance deduction is what this staff member's advances still owe \(\$0\.00\)/ },
      { why: "an advance deduction typed by hand, less than is owed", params: madeIds({ payrollId: "nov", lineId: "novOmar" }), body: { basicSalary: 600, allowanceBreakdown: [], deductionBreakdown: [], advanceDeduction: 50 }, status: 400, error: /^The advance deduction is what this staff member's advances still owe \(\$100\.00\)/ },
      { why: "a processed line", params: madeIds({ payrollId: "sep", lineId: "sepLine" }), status: 400, error: "Only draft payroll lines can be edited" },
      { why: "another Company's line", params: madeIds({ payrollId: "foreign", lineId: "foreignLine" }), status: 404, error: "Payroll line not found" },
    ],
  },
  {
    route: "POST /hrm/payrolls/:payrollId/lines/:lineId/recalculate",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov", lineId: "novAsha" }),
    status: 200,
    audit: [],
    writes: { payroll_line: "~1" },
    strangers: foreignSays("Payroll line not found"),
    saved: ({ changes }) => expect(line(changes.payroll_line.changed[0].after)).toEqual(ASHA_LINE),
    refuses: [
      { why: "a processed line", params: madeIds({ payrollId: "sep", lineId: "sepLine" }), status: 400, error: "Only draft payroll lines can be recalculated" },
      { why: "another Company's line", params: madeIds({ payrollId: "foreign", lineId: "foreignLine" }), status: 404, error: "Payroll line not found" },
    ],
  },
  {
    route: "POST /hrm/payrolls/:payrollId/lines/:lineId/process",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov", lineId: "novOmar" }),
    status: 200,
    money: true,
    audit: [],
    writes: { payslip: "+1", payroll_line: "~1", payroll: "~1", salary_advance: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Payroll line not found"),
    async saved({ changes, app }) {
      expect(changes.payroll_line.changed[0].after).toMatchObject({ id: made.novOmar, status: "PROCESSED" });
      const [payslip] = changes.payslip.added;
      expect(payslip).toMatchObject({ company_id: C, payroll_id: made.nov, payroll_line_id: made.novOmar, employee_id: STAFF.omar });
      expect(line(payslip)).toEqual(OMAR_LINE);
      expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, status: "PROCESSED" });
      expect(changes.salary_advance.changed[0].after).toMatchObject({ id: made.advance, remaining_balance: 0, status: "REPAID", recovered_amount: 100, recovered_by_payroll_line_id: made.novOmar });
      expect(await booked(app, changes)).toEqual({ ADVANCE_RECOVERY: ["SALARIES 100", "SALARY_ADVANCES -100"] });
    },
    refuses: [
      { why: "a processed line", params: madeIds({ payrollId: "sep", lineId: "sepLine" }), status: 400, error: "This payroll has already been processed" },
      { why: "another Company's line", params: madeIds({ payrollId: "foreign", lineId: "foreignLine" }), status: 404, error: "Payroll line not found" },
    ],
  },
  {
    route: "POST /hrm/payrolls/:payrollId/lines/:lineId/pay-salary",
    mounts: ["admin"],
    params: madeIds({ payrollId: "sep", lineId: "sepLine" }),
    body: { accountId: CASH.bank },
    status: 200,
    money: true,
    audit: [],
    writes: { payroll_line: "~1", payroll: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Payroll line not found"),
    async saved({ changes, app }) {
      expect(changes.payroll_line.changed[0].after).toMatchObject({ id: made.sepLine, status: "PAID", account_id: CASH.bank, net_salary: 919.75 });
      expect(changes.payroll.changed[0].after).toMatchObject({ id: made.sep, status: "PAID" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 919.75, reference_id: made.sepLine });
      expect(await booked(app, changes)).toEqual({ PAYROLL_LINE: ["Cash & Bank -919.75", "SALARIES 919.75"] });
    },
    refuses: [
      { why: "no account", body: {}, status: 400, error: /^\{"accountId":/ },
      { why: "more than the account holds", body: { accountId: CASH.mobile }, status: 400, error: /EVC wallet/ },
      { why: "a draft line", params: madeIds({ payrollId: "nov", lineId: "novAsha" }), status: 400, error: "Only processed payroll lines can be marked as paid" },
      { why: "a paid line", params: madeIds({ payrollId: "oct", lineId: "octLine" }), status: 400, error: "Only processed payroll lines can be marked as paid" },
      { why: "another Company's line", params: madeIds({ payrollId: "foreign", lineId: "foreignLine" }), status: 404, error: "Payroll line not found" },
    ],
  },
  {
    route: "POST /hrm/payrolls/:payrollId/process",
    mounts: ["admin"],
    params: madeIds({ payrollId: "nov" }),
    status: 200,
    money: true,
    audit: [],
    writes: { payslip: "+2", payroll_line: "~2", payroll: "~1", salary_advance: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Payroll not found"),
    async saved({ changes, app, answer }) {
      expect(answer.body?.data).toEqual({ processed: expect.arrayContaining([made.novAsha, made.novOmar]), failed: [] });
      expect(Object.fromEntries(changes.payslip.added.map((p) => [p.employee_id, line(p)]))).toEqual({ [STAFF.asha]: [750, 200, 950, 80.25, 0, 869.75], [STAFF.omar]: OMAR_LINE });
      expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, status: "PROCESSED" });
      expect(await booked(app, changes)).toEqual({ ADVANCE_RECOVERY: ["SALARIES 100", "SALARY_ADVANCES -100"] });
    },
    refuses: [
      { why: "line ids that are not a list", body: { lineIds: "all" }, status: 400, error: /^\{"lineIds":/ },
      { why: "another Company's payroll", params: madeIds({ payrollId: "foreign" }), status: 404, error: "Payroll not found" },
    ],
  },
  {
    route: "POST /hrm/payrolls/:payrollId/pay-salary",
    mounts: ["admin"],
    params: madeIds({ payrollId: "sep" }),
    body: { accountId: CASH.bank },
    status: 200,
    money: true,
    audit: [],
    writes: { payroll_line: "~1", payroll: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Payroll not found"),
    async saved({ changes, app, answer }) {
      expect(answer.body?.data).toEqual({ processed: [made.sepLine], failed: [] });
      expect(changes.payroll_line.changed[0].after).toMatchObject({ id: made.sepLine, status: "PAID", account_id: CASH.bank });
      expect(await booked(app, changes)).toEqual({ PAYROLL_LINE: ["Cash & Bank -919.75", "SALARIES 919.75"] });
    },
    refuses: [
      { why: "no account", body: {}, status: 400, error: /^\{"accountId":/ },
      { why: "another Company's payroll", params: madeIds({ payrollId: "foreign" }), status: 404, error: "Payroll not found" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

type Send = (app: SaveRouteApp) => Promise<Answer>;
const sender = (method: string, to: () => string, body: unknown = {}): Send => (app) => app.request(ADMIN, method, `/admin/hrm${to()}`, body);
const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  return a;
};
const changesOfRun = async (app: SaveRouteApp, work: () => Promise<unknown>): Promise<Changes> => {
  const before = await app.rows();
  await work();
  return changesOf(before, await app.rows());
};

const also = [
  {
    title: "an advance paid out and cancelled: every figure of money is back where it was",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const made = await ok(sender("POST", () => "/advances", ADVANCE)(app), 201);
      expect(figures(await app.rows())).not.toEqual(figures(before));
      await ok(sender("DELETE", () => `/advances/${made.body?.data.id}`)(app));
      expect(figures(await app.rows())).toEqual(figures(before));
    },
  },
  {
    title: "a payroll made, processed and paid: the advance is taken back once, and each is paid the net of the line",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const december = await ok(sender("POST", () => "/payrolls", DECEMBER)(app), 201);
        const id = december.body?.data.id;
        await ok(sender("POST", () => `/payrolls/${id}/process`)(app));
        await ok(sender("POST", () => `/payrolls/${id}/pay-salary`, { accountId: CASH.bank })(app));
      });
      expect(changes.payroll.added[0]).toMatchObject({ month: 12, status: "PAID" });
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount]).sort()).toEqual([["DEBIT", 500], ["DEBIT", 919.75]]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 5000 - 100 - 919.75 - 919.75 - 500 });
      expect(changes.salary_advance.changed.map((c) => [c.after.id, c.after.status, c.after.remaining_balance])).toEqual([[made.advance, "REPAID", 0]]);
      expect(await booked(app, changes)).toEqual({ ADVANCE_RECOVERY: ["SALARIES 100", "SALARY_ADVANCES -100"], PAYROLL_LINE: ["Cash & Bank -500", "SALARIES 500"], "PAYROLL_LINE 2": ["Cash & Bank -919.75", "SALARIES 919.75"] });
    },
  },
  {
    title: "a line paid twice, one after the other: it is paid once, and the second is refused",
    async run(app: SaveRouteApp) {
      const pay = sender("POST", () => `/payrolls/${made.sep}/lines/${made.sepLine}/pay-salary`, { accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        await ok(pay(app));
        expect(said(await ok(pay(app), 400))).toBe("Only processed payroll lines can be marked as paid");
      });
      expect(changes.account_transaction.added).toHaveLength(1);
    },
  },
  {
    title: "a payroll paid twice, one after the other: the second pays nobody",
    async run(app: SaveRouteApp) {
      const pay = sender("POST", () => `/payrolls/${made.sep}/pay-salary`, { accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        await ok(pay(app));
        expect((await ok(pay(app))).body?.data).toEqual({ processed: [], failed: [] });
      });
      expect(changes.account_transaction.added).toHaveLength(1);
    },
  },
  {
    title: "a line processed twice, one after the other: one payslip, and the advance is taken back once",
    async run(app: SaveRouteApp) {
      const process = sender("POST", () => `/payrolls/${made.nov}/lines/${made.novOmar}/process`);
      const changes = await changesOfRun(app, async () => {
        await ok(process(app));
        expect(said(await ok(process(app), 400))).toBe("This payroll has already been processed");
      });
      expect(changes.payslip.added).toHaveLength(1);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "a payroll cancelled: it is no longer counted, and its lines are as they were",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(sender("DELETE", () => `/payrolls/${made.nov}`)(app)));
      expect(Object.keys(changes)).toEqual(["payroll"]);
    },
  },
  {
    title: "a payroll's last line removed: the payroll is cancelled with it",
    async run(app: SaveRouteApp) {
      await ok(sender("DELETE", () => `/payrolls/${made.nov}/lines/${made.novOmar}`)(app));
      const changes = await changesOfRun(app, () => ok(sender("DELETE", () => `/payrolls/${made.nov}/lines/${made.novAsha}`)(app)));
      expect(changes.payroll.changed[0].after).toMatchObject({ id: made.nov, is_deleted: true, status: "CANCELLED" });
    },
  },
  {
    title: "a deleted allowance is left out of the next payroll",
    async run(app: SaveRouteApp) {
      await ok(sender("DELETE", () => `/allowances/${ALLOWANCE.transport}`)(app));
      const december = await ok(sender("POST", () => "/payrolls", { ...DECEMBER, employeeIds: [STAFF.asha] })(app), 201);
      const [asha] = december.body?.data.lines;
      expect([asha.totalAllowances, asha.grossSalary, asha.netSalary]).toEqual([150.5, 950.5, 870.25]);
    },
  },
  {
    title: "a structure's salary changed alone: its allowances and deductions stay, and the gross follows",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(sender("PUT", () => `/salary-structures/${STRUCTURE.asha}`, { basicSalary: 900 })(app)));
      expect(Object.keys(changes)).toEqual(["salary_structure"]);
      expect(changes.salary_structure.changed[0].after).toMatchObject({ id: STRUCTURE.asha, basic_salary: 900, gross_salary: 1100 });
      const december = await ok(sender("POST", () => "/payrolls", { ...DECEMBER, employeeIds: [STAFF.asha] })(app), 201);
      const [asha] = december.body?.data.lines;
      expect([asha.basicSalary, asha.totalAllowances, asha.grossSalary, asha.totalDeductions, asha.netSalary]).toEqual([900, 200, 1100, 80.25, 1019.75]);
    },
  },
  {
    title: "a line paid twice at once: it is paid once, the other is refused, and bank and books agree",
    async run(app: SaveRouteApp) {
      const pay = sender("POST", () => `/payrolls/${made.sep}/lines/${made.sepLine}/pay-salary`, { accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("account", [() => pay(app), () => pay(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("This payroll line has already been paid. Nothing was changed.");
      });
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount])).toEqual([["DEBIT", 919.75]]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 5000 - 100 - 919.75 - 919.75 });
      expect(await booked(app, changes)).toEqual({ PAYROLL_LINE: ["Cash & Bank -919.75", "SALARIES 919.75"] });
    },
  },
  {
    title: "a payroll paid twice at once: each line is paid once",
    async run(app: SaveRouteApp) {
      const pay = sender("POST", () => `/payrolls/${made.sep}/pay-salary`, { accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("account", [() => pay(app), () => pay(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status)]).toEqual([2, 200, 200]);
        const results = race.answers.map((a) => a.body?.data);
        expect(results.flatMap((r) => r.processed)).toEqual([made.sepLine]);
        expect(results.flatMap((r) => r.failed)).toEqual([{ lineId: made.sepLine, reason: "This payroll line has already been paid. Nothing was changed." }]);
      });
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount])).toEqual([["DEBIT", 919.75]]);
      expect(await booked(app, changes)).toEqual({ PAYROLL_LINE: ["Cash & Bank -919.75", "SALARIES 919.75"] });
    },
  },
  {
    title: "an advance cancelled twice at once: its cash comes back once",
    async run(app: SaveRouteApp) {
      const cancel = sender("DELETE", () => `/advances/${made.advance}`);
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("account", [() => cancel(app), () => cancel(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("This advance has already been cancelled. Nothing was changed.");
      });
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount])).toEqual([["CREDIT", 100]]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 5000 - 100 - 919.75 + 100 });
      expect(await booked(app, changes)).toEqual({ SALARY_ADVANCE_CANCEL: ["Cash & Bank 100", "SALARY_ADVANCES -100"] });
    },
  },
  {
    title: "an advance cancelled before its payroll is processed: the line is not charged for it",
    async run(app: SaveRouteApp) {
      await ok(sender("DELETE", () => `/advances/${made.advance}`)(app));
      const changes = await changesOfRun(app, () => ok(sender("POST", () => `/payrolls/${made.nov}/lines/${made.novOmar}/process`)(app)));
      expect(line(changes.payslip.added[0])).toEqual([600, 0, 600, 0, 0, 600]);
      expect(line(changes.payroll_line.changed[0].after)).toEqual([600, 0, 600, 0, 0, 600]);
      expect(changes.journal_entry).toBeUndefined();
      await ok(sender("POST", () => `/payrolls/${made.nov}/lines/${made.novOmar}/pay-salary`, { accountId: CASH.bank })(app));
      const paid = (await app.rows()).account_transaction.filter((m) => m.reference_id === made.novOmar).map((m) => [m.type, m.amount]);
      expect(paid).toEqual([["DEBIT", 600]]);
    },
  },
  {
    title: "a line processed twice at once: one payslip, the advance taken back once, and the other is refused",
    async run(app: SaveRouteApp) {
      const process = sender("POST", () => `/payrolls/${made.nov}/lines/${made.novOmar}/process`);
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("payslip", [() => process(app), () => process(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("This payroll has already been processed");
      });
      expect(changes.payslip.added).toHaveLength(1);
      expect(await booked(app, changes)).toEqual({ ADVANCE_RECOVERY: ["SALARIES 100", "SALARY_ADVANCES -100"] });
    },
  },
  {
    title: "a payroll processed twice at once: one payslip a line, and what is refused says why in words",
    async run(app: SaveRouteApp) {
      const process = sender("POST", () => `/payrolls/${made.nov}/process`);
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("payslip", [() => process(app), () => process(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status)]).toEqual([2, 200, 200]);
        const results = race.answers.map((a) => a.body?.data);
        expect(results.flatMap((r) => r.processed).sort()).toEqual([made.novAsha, made.novOmar].sort());
        for (const f of results.flatMap((r) => r.failed)) expect(f.reason).toBe("This payroll has already been processed");
      });
      expect(changes.payslip.added).toHaveLength(2);
      expect(await booked(app, changes)).toEqual({ ADVANCE_RECOVERY: ["SALARIES 100", "SALARY_ADVANCES -100"] });
    },
  },
  {
    title: "a month whose payroll was cancelled is made again",
    async run(app: SaveRouteApp) {
      await ok(sender("DELETE", () => `/payrolls/${made.nov}`)(app));
      const november = { ...DECEMBER, month: 11, payDate: "2026-11-28", periodStart: "2026-11-01", periodEnd: "2026-11-30" };
      const again = await ok(sender("POST", () => "/payrolls", november)(app), 201);
      expect(again.body?.data).toMatchObject({ month: 11, status: "DRAFT", isDeleted: false });
      expect(said(await ok(sender("POST", () => "/payrolls", november)(app), 409))).toBe("Payroll for 2026-11 already exists");
    },
  },
  {
    title: "the same month made twice at once: one payroll, and the other is refused",
    async run(app: SaveRouteApp) {
      const make = sender("POST", () => "/payrolls", DECEMBER);
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("payroll", [() => make(app), () => make(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("Payroll for 2026-12 already exists");
      });
      expect(changes.payroll.added).toHaveLength(1);
      expect(changes.payroll_line.added).toHaveLength(2);
    },
  },
  {
    title: "a structure linking an allowance since deleted is edited as the form sends it: the links stay",
    async run(app: SaveRouteApp) {
      await ok(sender("DELETE", () => `/allowances/${ALLOWANCE.transport}`)(app));
      const body = { basicSalary: 900, allowanceIds: [ALLOWANCE.housing, ALLOWANCE.transport], deductionIds: [DEDUCTION.tax] };
      await ok(sender("PUT", () => `/salary-structures/${STRUCTURE.asha}`, body)(app));
      const rows = await app.rows();
      expect(rows.salary_structure_allowance.filter((l) => l.salary_structure_id === STRUCTURE.asha).map((l) => l.allowance_id).sort()).toEqual([ALLOWANCE.housing, ALLOWANCE.transport].sort());
      expect(rows.salary_structure.find((r) => r.id === STRUCTURE.asha)).toMatchObject({ basic_salary: 900, gross_salary: 1050.5 });
    },
  },
  {
    title: "an advance deduction sent as it is owed is taken",
    async run(app: SaveRouteApp) {
      const body = { basicSalary: 600, allowanceBreakdown: [], deductionBreakdown: [], advanceDeduction: 100 };
      const changes = await changesOfRun(app, () => ok(sender("PUT", () => `/payrolls/${made.nov}/lines/${made.novOmar}`, body)(app)));
      expect(changes.payroll_line?.changed ?? []).toEqual([]);
    },
  },
  {
    title: "a line processed and edited at once: its payslip is the line, and pay takes that figure",
    async run(app: SaveRouteApp) {
      const process = sender("POST", () => `/payrolls/${made.nov}/lines/${made.novAsha}/process`);
      const edit = sender("PUT", () => `/payrolls/${made.nov}/lines/${made.novAsha}`, { basicSalary: 700, allowanceBreakdown: BREAKDOWN.allowances, deductionBreakdown: BREAKDOWN.deductions });
      const race = await app.atOnce("payroll_line", [() => process(app), () => edit(app)]);
      expect(race.waited).toBe(2);
      const [processed, edited] = race.answers;
      expect(processed.status, processed.text).toBe(200);
      expect([200, 409]).toContain(edited.status);
      if (edited.status === 409) expect(said(edited)).toBe("This payroll line is no longer a draft. Nothing was changed.");
      const rows = await app.rows();
      const lineRow = rows.payroll_line.find((l) => l.id === made.novAsha)!;
      const payslip = rows.payslip.find((p) => p.payroll_line_id === made.novAsha)!;
      expect(lineRow.status).toBe("PROCESSED");
      expect(line(payslip)).toEqual(line(lineRow));
      expect(lineRow.basic_salary).toBe(edited.status === 200 ? 700 : 750);
      await ok(sender("POST", () => `/payrolls/${made.nov}/lines/${made.novAsha}/pay-salary`, { accountId: CASH.bank })(app));
      const paid = (await app.rows()).account_transaction.filter((m) => m.reference_id === made.novAsha).map((m) => m.amount);
      expect(paid).toEqual([payslip.net_salary]);
    },
  },
  {
    title: "an advance taken back by payroll is not cancelled",
    async run(app: SaveRouteApp) {
      await ok(sender("POST", () => `/payrolls/${made.nov}/lines/${made.novOmar}/process`)(app));
      const before = await app.rows();
      const refused = await ok(sender("DELETE", () => `/advances/${made.advance}`)(app), 409);
      expect(said(refused)).toBe("This advance has been repaid through payroll and cannot be cancelled. Nothing was changed.");
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "a manager is refused a payroll",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const answer = await app.request(MANAGER, "POST", "/admin/hrm/payrolls", DECEMBER);
      expect([answer.status, said(answer)]).toEqual([403, "Access denied. Insufficient permissions."]);
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
];

// ------------------------------------------------------------------ the reads of HRM's money (ADR-060; pg-read-routes.ts)

const UNDECODABLE = "%E0%A4%A";
const REFUSED_ASKS: ReadAsk[] = [
  { why: "a manager is refused", actor: MANAGER },
  { why: "nobody signed in", actor: null },
];
const aList = (more: ReadAsk[] = []): ReadAsk[] => [{ why: "the usual sender" }, { why: "another Company's admin sees its own only", actor: D_ADMIN }, ...REFUSED_ASKS, ...more];
/** The asks every read of one record shares. `own` and `foreign` are its params in each Company, read when they are sent. */
const oneRecord = (param: string, own: () => Record<string, string>, foreign: () => Record<string, string>): ReadAsk[] => {
  const ask = (why: string, params: () => Record<string, string>, more: Partial<ReadAsk> = {}): ReadAsk => ({ why, ...more, get params() { return params(); } });
  return [
    ask("the usual sender", own),
    ask("another Company's record", foreign),
    ask("another Company's admin", own, { actor: D_ADMIN }),
    ask("an id nobody has", () => ({ ...own(), [param]: hexId(0xffff) })),
    ask("bad input: an id that is not an id", () => ({ ...own(), [param]: "not-an-id" })),
    ask("bad input: an id that cannot be decoded", () => ({ ...own(), [param]: UNDECODABLE })),
    ...REFUSED_ASKS.map(({ why, actor }) => ask(why, own, { actor })),
  ];
};
const one = (param: string, own: string, foreign: string) => oneRecord(param, () => ({ [param]: own }), () => ({ [param]: foreign }));
const INACTIVE: ReadAsk[] = [
  { why: "the inactive ones too", query: "includeInactive=true" },
  { why: "bad input: includeInactive that is neither", query: "includeInactive=1" },
];
const READS: Array<Omit<ReadRouteCase, "mounts">> = [
  { route: "GET /hrm/allowances", asks: aList(INACTIVE) },
  { route: "GET /hrm/allowances/:allowanceId", asks: one("allowanceId", ALLOWANCE.housing, ALLOWANCE.foreign) },
  { route: "GET /hrm/deductions", asks: aList(INACTIVE) },
  { route: "GET /hrm/deductions/:deductionId", asks: one("deductionId", DEDUCTION.tax, DEDUCTION.foreign) },
  { route: "GET /hrm/salary-structures", asks: aList(INACTIVE) },
  { route: "GET /hrm/salary-structures/:structureId", asks: one("structureId", STRUCTURE.asha, STRUCTURE.foreign) },
  { route: "GET /hrm/advances", asks: aList() },
  { route: "GET /hrm/advances/:advanceId", asks: oneRecord("advanceId", () => ({ advanceId: made.advance }), () => ({ advanceId: made.foreignAdvance })) },
  { route: "GET /hrm/payrolls", asks: aList() },
  // September, of one line: the app reads a payroll's lines in no order of its own, so one of two lines answers differently from run to run.
  { route: "GET /hrm/payrolls/:payrollId", asks: oneRecord("payrollId", () => ({ payrollId: made.sep }), () => ({ payrollId: made.foreign })) },
  {
    route: "GET /hrm/payrolls/:payrollId/lines/:lineId",
    asks: [
      ...oneRecord("lineId", () => ({ payrollId: made.nov, lineId: made.novAsha }), () => ({ payrollId: made.foreign, lineId: made.foreignLine })),
      { why: "a line of another payroll", get params() { return { payrollId: made.nov, lineId: made.sepLine }; } },
      { why: "another Company's line under a payroll of its own", get params() { return { payrollId: made.nov, lineId: made.foreignLine }; } },
    ],
  },
  {
    route: "GET /hrm/payslips",
    asks: aList([
      { why: "of one staff member", query: `employeeId=${STAFF.asha}` },
      { why: "of a staff member with none", query: `employeeId=${STAFF.omar}` },
      { why: "of another Company's staff member", query: `employeeId=${STAFF.foreign}` },
      { why: "of one payroll", get query() { return `payrollId=${made.sep}`; } },
      { why: "of another Company's payroll", get query() { return `payrollId=${made.foreign}`; } },
    ]),
  },
  { route: "GET /hrm/payslips/:payslipId", asks: oneRecord("payslipId", () => ({ payslipId: made.sepPayslip }), () => ({ payslipId: made.foreignPayslip })) },
];
const reads: ReadRouteCase[] = READS.map((c) => ({ ...c, mounts: ["admin"] }));

const GROUP = /^\w+ \/api\/v1\/admin\/hrm\/(allowances|deductions|salary-structures|advances|payrolls|payslips)(\/|$)/;
proveSaveRoutes({
  name: "payroll",
  group: GROUP,
  mounts: {
    admin: {
      actor: ADMIN,
      strangers: [
        { who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Payroll not found" },
        { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." },
        { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." },
      ],
    },
  },
  seed,
  cases,
  also,
  reads: { recording: path.join(__dirname, "__recordings__", "payroll-reads.json"), cases: reads },
  named: {},
});
