/**
 * ONE MAP OF THE MONEY TABLES TO THEIR CHECKSUM COLUMNS, AND ONE CHECKSUM OVER THEM (Phase 3 F3; plan 02 §2 proof b).
 *
 * Proof b of every money slice is "a per-table money checksum inside each database, every row": one sha256 per arm
 * over every row of each money table the slice writes, computed INSIDE PostgreSQL (psql) and over MongoDB's own
 * documents, equal on both arms. Until now each slice wrote its own - a psql query and a mongosh script typed by hand
 * in its docs/docs/findings/<slice>/as-run.sh (`money_checksum`, P2-07, P2-10, P2-11, P2-12), each naming its columns
 * from memory. This module is that helper, generalised: the columns come from the register, not from the author.
 *
 * THE MAP (MONEY_CHECKSUM_TABLES) is the money-verdicts register (docs/scripts/money-verdicts/verdicts.json, one
 * verdict per Float field, ADR-056) read against the two Prisma schemas: every model with a field whose verdict is
 * MONEY, RATE, BASIS_POINTS or SPLIT, with
 *   - its MongoDB collection and PostgreSQL table (each schema's @@map),
 *   - each such field's MongoDB field and PostgreSQL column (each schema's @map),
 *   - a SPLIT field's discriminator beside it (verdicts.json names it: Lease.discountType decides Lease.discountAmount),
 *     because the same number is a different amount under a different discriminator.
 * QUANTITY and GEO are not money and are not in it. Money inside JSON (MONEY_IN_JSON, ALREADY_MINOR_UNITS) is not in
 * it either: jsonb normalises key order and spacing, so its text is not the same on the two arms - a slice that writes
 * one compares it as a response. money-checksum.test.ts re-derives the map from the three files and fails when this
 * literal and the register drift apart; `pnpm vitest run scripts/p2/write-comparator/money-checksum.test.ts` prints the
 * re-derived map when they do.
 *
 * THE LINE, generalised from as-run.sh: one line per row, the map's columns in the map's order, each as the database's
 * own text (PostgreSQL `col::text`; on MongoDB `String(value)`, the shortest round-trip text, which is what PostgreSQL
 * prints for a double since 12), `null` for a null or absent value, joined by `|`. No id is in a line: the ids differ
 * by design across the arms (ADR-055). The lines are sorted BYTEWISE (UTF-8) and joined by `\n`; the checksum is
 * `<sha256 hex> <row count>`. A slice that needs a row tied to its owner (a Unit's rent to its Unit) passes `key`
 * expressions that are prepended to each line, as P2-10's did with the company, building and unit number.
 */
import crypto from "crypto";

export type MoneyVerdict = "MONEY" | "RATE" | "BASIS_POINTS" | "SPLIT" | "SPLIT_DISCRIMINATOR";
export type MoneyColumn = { field: string; mongoField: string; column: string; verdict: MoneyVerdict };
export type MoneyChecksumTable = { model: string; collection: string; table: string; columns: readonly MoneyColumn[] };

/** The verdicts that put a column in the checksum. */
export const CHECKSUM_VERDICTS: readonly MoneyVerdict[] = ["MONEY", "RATE", "BASIS_POINTS", "SPLIT"];

// ------------------------------------------------------------------------------------------------ derivation (pure)

type SchemaModel = { name: string; dbName: string; fields: Map<string, string> };

/** The models of a Prisma schema: each one's @@map (or its name) and each scalar field's @map (or its name). */
export function parsePrismaModels(schema: string): Map<string, SchemaModel> {
  const out = new Map<string, SchemaModel>();
  for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const [, name, body] = m;
    const fields = new Map<string, string>();
    let dbName = name;
    for (const raw of body.split("\n")) {
      const line = raw.replace(/\/\/.*$/, "").trim();
      if (!line) continue;
      const tableMap = /^@@map\(\s*"([^"]+)"\s*\)/.exec(line);
      if (tableMap) {
        dbName = tableMap[1];
        continue;
      }
      if (line.startsWith("@@")) continue;
      const field = /^(\w+)\s+\S+/.exec(line);
      if (!field) continue;
      const map = /@map\(\s*"([^"]+)"\s*\)/.exec(line);
      fields.set(field[1], map ? map[1] : field[1]);
    }
    out.set(name, { name, dbName, fields });
  }
  return out;
}

type VerdictsFile = { verdicts: Record<string, { verdict: string; discriminator?: string }> };

/**
 * The map, derived from the register and the two schemas. Models and columns in register order (verdicts.json is
 * sorted by Model.field); a SPLIT field's discriminator follows it. Throws on a field the register names that a schema
 * does not have - the map must never name a column that is not there.
 */
export function deriveMoneyChecksumMap(verdicts: VerdictsFile, mongoSchema: string, postgresSchema: string): Record<string, MoneyChecksumTable> {
  const mongo = parsePrismaModels(mongoSchema);
  const pg = parsePrismaModels(postgresSchema);
  const out: Record<string, MoneyChecksumTable> = {};
  const add = (model: string, field: string, verdict: MoneyVerdict) => {
    const m = mongo.get(model);
    const p = pg.get(model);
    if (!m || !p) throw new Error(`money-checksum: ${model} is in the register but not in ${!m ? "schema.prisma" : "schema.postgres.prisma"}`);
    const mongoField = m.fields.get(field);
    const column = p.fields.get(field);
    if (mongoField === undefined || column === undefined) throw new Error(`money-checksum: ${model}.${field} is in the register but not in ${mongoField === undefined ? "schema.prisma" : "schema.postgres.prisma"}`);
    const t = (out[model] ??= { model, collection: m.dbName, table: p.dbName, columns: [] });
    if (!t.columns.some((c) => c.field === field)) (t.columns as MoneyColumn[]).push({ field, mongoField, column, verdict });
  };
  for (const [key, v] of Object.entries(verdicts.verdicts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!(CHECKSUM_VERDICTS as readonly string[]).includes(v.verdict)) continue;
    const [model, field] = key.split(".");
    add(model, field, v.verdict as MoneyVerdict);
    if (v.verdict === "SPLIT") {
      if (!v.discriminator) throw new Error(`money-checksum: SPLIT ${key} names no discriminator`);
      const [dModel, dField] = v.discriminator.split(".");
      if (dModel !== model) throw new Error(`money-checksum: SPLIT ${key}'s discriminator ${v.discriminator} is on another model`);
      add(model, dField, "SPLIT_DISCRIMINATOR");
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the checksum

function tableOf(model: string, map: Readonly<Record<string, MoneyChecksumTable>>): MoneyChecksumTable {
  const t = map[model];
  if (!t) throw new Error(`money-checksum: ${model} is not a money table (MONEY_CHECKSUM_TABLES)`);
  return t;
}

const quoteIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * The PostgreSQL side: one query returning `<sha256 hex> <row count>` for every row of the model's table. `key` are
 * SQL expressions over the table (aliased `t`) prepended to each line - e.g. a join's natural key - and `where` an
 * optional filter. Run it with `psql -tAc`.
 */
export function moneyChecksumSql(model: string, opts: { key?: readonly string[]; from?: string; where?: string } = {}, map: Readonly<Record<string, MoneyChecksumTable>> = MONEY_CHECKSUM_TABLES): string {
  const t = tableOf(model, map);
  const parts = [...(opts.key ?? []).map((k) => `coalesce((${k})::text,'null')`), ...t.columns.map((c) => `coalesce(t.${quoteIdent(c.column)}::text,'null')`)];
  return (
    `SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) ` +
    `FROM (SELECT ${parts.join("||'|'||")} AS l FROM ${quoteIdent(t.table)} t${opts.from ? ` ${opts.from}` : ""}${opts.where ? ` WHERE ${opts.where}` : ""}) x`
  );
}

/**
 * A number as PostgreSQL prints a float8 (`col::text`, extra_float_digits 1, the default since 12): the shortest
 * round-trip digits - the same digits JavaScript's String() picks - but in exponent form when the decimal exponent is
 * below -4 or at least 15 (DBL_DIG), with a sign and at least two exponent digits (`1e-07`, `5e-05`, `1e+15`), and
 * `-0` for negative zero. String() alone writes `1e-7`, `0.00005`, `1000000000000000` and `0`, so a stored 0.00005 or
 * -0 would read unequal on the two arms though the number is the same. NaN and the infinities print alike.
 */
export function pgFloat8Text(n: number): string {
  if (Object.is(n, -0)) return "-0";
  if (!Number.isFinite(n)) return String(n);
  const [mantissa, exp] = n.toExponential().split("e");
  const e = Number(exp);
  if (e < -4 || e >= 15) return `${mantissa}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
  return String(n);
}

/** A value as its database's own text, for a line. */
const own = (v: unknown): string => (v === null || v === undefined ? "null" : typeof v === "number" ? pgFloat8Text(v) : String(v));

/** The MongoDB side: one row's line. `key` are values prepended to it (the PostgreSQL side's `key`, read here). */
export function moneyChecksumLine(model: string, doc: Readonly<Record<string, unknown>>, key: readonly unknown[] = [], map: Readonly<Record<string, MoneyChecksumTable>> = MONEY_CHECKSUM_TABLES): string {
  const t = tableOf(model, map);
  return [...key.map(own), ...t.columns.map((c) => own(doc[c.mongoField]))].join("|");
}

/** `<sha256 hex> <row count>` over lines, sorted bytewise as PostgreSQL's `ORDER BY convert_to(l,'UTF8')` sorts them. */
export function checksumOfLines(lines: readonly string[]): string {
  const sorted = [...lines].sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8")));
  return `${crypto.createHash("sha256").update(sorted.join("\n"), "utf8").digest("hex")} ${sorted.length}`;
}

/** The MongoDB side for a whole collection's documents (read them with the driver: `db.collection(t.collection).find()`). */
export function moneyChecksumOfDocuments(model: string, docs: Iterable<Readonly<Record<string, unknown>>>, map: Readonly<Record<string, MoneyChecksumTable>> = MONEY_CHECKSUM_TABLES): string {
  const lines: string[] = [];
  for (const d of docs) lines.push(moneyChecksumLine(model, d, [], map));
  return checksumOfLines(lines);
}

// ------------------------------------------------------------------------------------------------ the map itself

/*
 * GENERATED FROM docs/scripts/money-verdicts/verdicts.json, prisma/schema.prisma and prisma/schema.postgres.prisma by
 * deriveMoneyChecksumMap; money-checksum.test.ts holds it equal to them. Do not edit by hand: edit the register.
 */
export const MONEY_CHECKSUM_TABLES: Readonly<Record<string, MoneyChecksumTable>> = {
  Account: {
    model: "Account",
    collection: "Account",
    table: "account",
    columns: [
      { field: "balance", mongoField: "balance", column: "balance", verdict: "MONEY" },
      { field: "openingBalance", mongoField: "openingBalance", column: "opening_balance", verdict: "MONEY" }
    ]
  },
  AccountTransaction: {
    model: "AccountTransaction",
    collection: "AccountTransaction",
    table: "account_transaction",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "balanceAfter", mongoField: "balanceAfter", column: "balance_after", verdict: "MONEY" }
    ]
  },
  Allowance: {
    model: "Allowance",
    collection: "Allowance",
    table: "allowance",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  },
  BankDeposit: {
    model: "BankDeposit",
    collection: "BankDeposit",
    table: "bank_deposit",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  },
  BulkUtilityBill: {
    model: "BulkUtilityBill",
    collection: "BulkUtilityBill",
    table: "bulk_utility_bill",
    columns: [
      { field: "balance", mongoField: "balance", column: "balance", verdict: "MONEY" },
      { field: "buyingRate", mongoField: "buyingRate", column: "buying_rate", verdict: "RATE" },
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" },
      { field: "suggestedTotal", mongoField: "suggestedTotal", column: "suggested_total", verdict: "MONEY" },
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" }
    ]
  },
  BulkUtilityBillPayment: {
    model: "BulkUtilityBillPayment",
    collection: "BulkUtilityBillPayment",
    table: "bulk_utility_bill_payment",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "billBalanceAfter", mongoField: "billBalanceAfter", column: "bill_balance_after", verdict: "MONEY" }
    ]
  },
  CompanyOverride: {
    model: "CompanyOverride",
    collection: "CompanyOverride",
    table: "company_override",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "percent", mongoField: "percent", column: "percent", verdict: "BASIS_POINTS" }
    ]
  },
  Deduction: {
    model: "Deduction",
    collection: "Deduction",
    table: "deduction",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  },
  Expense: {
    model: "Expense",
    collection: "Expense",
    table: "expense",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  },
  FinancialPayment: {
    model: "FinancialPayment",
    collection: "FinancialPayment",
    table: "financial_payment",
    columns: [
      { field: "allocatedDeposit", mongoField: "allocatedDeposit", column: "allocated_deposit", verdict: "MONEY" },
      { field: "allocatedElectricity", mongoField: "allocatedElectricity", column: "allocated_electricity", verdict: "MONEY" },
      { field: "allocatedRent", mongoField: "allocatedRent", column: "allocated_rent", verdict: "MONEY" },
      { field: "allocatedWaste", mongoField: "allocatedWaste", column: "allocated_waste", verdict: "MONEY" },
      { field: "allocatedWater", mongoField: "allocatedWater", column: "allocated_water", verdict: "MONEY" },
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "billedAmount", mongoField: "billedAmount", column: "billed_amount", verdict: "MONEY" },
      { field: "discountValue", mongoField: "discountValue", column: "discount_value", verdict: "SPLIT" },
      { field: "discountType", mongoField: "discountType", column: "discount_type", verdict: "SPLIT_DISCRIMINATOR" }
    ]
  },
  InventoryUsage: {
    model: "InventoryUsage",
    collection: "InventoryUsage",
    table: "inventory_usage",
    columns: [
      { field: "totalCost", mongoField: "totalCost", column: "total_cost", verdict: "MONEY" },
      { field: "unitCost", mongoField: "unitCost", column: "unit_cost", verdict: "RATE" }
    ]
  },
  Invoice: {
    model: "Invoice",
    collection: "Invoice",
    table: "invoice",
    columns: [
      { field: "balance", mongoField: "balance", column: "balance", verdict: "MONEY" },
      { field: "electricityAmount", mongoField: "electricityAmount", column: "electricity_amount", verdict: "MONEY" },
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" },
      { field: "rentAmount", mongoField: "rentAmount", column: "rent_amount", verdict: "MONEY" },
      { field: "securityDepositAmount", mongoField: "securityDepositAmount", column: "security_deposit_amount", verdict: "MONEY" },
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" },
      { field: "wasteAmount", mongoField: "wasteAmount", column: "waste_amount", verdict: "MONEY" },
      { field: "waterAmount", mongoField: "waterAmount", column: "water_amount", verdict: "MONEY" }
    ]
  },
  JournalEntry: {
    model: "JournalEntry",
    collection: "JournalEntry",
    table: "journal_entry",
    columns: [
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" }
    ]
  },
  JournalLine: {
    model: "JournalLine",
    collection: "JournalLine",
    table: "journal_line",
    columns: [
      { field: "credit", mongoField: "credit", column: "credit", verdict: "MONEY" },
      { field: "debit", mongoField: "debit", column: "debit", verdict: "MONEY" }
    ]
  },
  Lease: {
    model: "Lease",
    collection: "Lease",
    table: "lease",
    columns: [
      { field: "depositDeductionCleaning", mongoField: "depositDeductionCleaning", column: "deposit_deduction_cleaning", verdict: "MONEY" },
      { field: "depositDeductionDamages", mongoField: "depositDeductionDamages", column: "deposit_deduction_damages", verdict: "MONEY" },
      { field: "depositDeductionOther", mongoField: "depositDeductionOther", column: "deposit_deduction_other", verdict: "MONEY" },
      { field: "depositDeductionUnpaidRent", mongoField: "depositDeductionUnpaidRent", column: "deposit_deduction_unpaid_rent", verdict: "MONEY" },
      { field: "discountAmount", mongoField: "discountAmount", column: "discount_amount", verdict: "SPLIT" },
      { field: "discountType", mongoField: "discountType", column: "discount_type", verdict: "SPLIT_DISCRIMINATOR" },
      { field: "refundAmount", mongoField: "refundAmount", column: "refund_amount", verdict: "MONEY" },
      { field: "rentAmount", mongoField: "rentAmount", column: "rent_amount", verdict: "MONEY" },
      { field: "securityDeposit", mongoField: "securityDeposit", column: "security_deposit", verdict: "MONEY" }
    ]
  },
  OwnerInvoice: {
    model: "OwnerInvoice",
    collection: "OwnerInvoice",
    table: "owner_invoice",
    columns: [
      { field: "balance", mongoField: "balance", column: "balance", verdict: "MONEY" },
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" },
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" }
    ]
  },
  OwnerInvoiceLine: {
    model: "OwnerInvoiceLine",
    collection: "OwnerInvoiceLine",
    table: "owner_invoice_line",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "rate", mongoField: "rate", column: "rate", verdict: "MONEY" }
    ]
  },
  OwnerInvoicePayment: {
    model: "OwnerInvoicePayment",
    collection: "OwnerInvoicePayment",
    table: "owner_invoice_payment",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "invoiceBalanceAfter", mongoField: "invoiceBalanceAfter", column: "invoice_balance_after", verdict: "MONEY" },
      { field: "ownerBalanceAfter", mongoField: "ownerBalanceAfter", column: "owner_balance_after", verdict: "MONEY" }
    ]
  },
  OwnerLedgerTransaction: {
    model: "OwnerLedgerTransaction",
    collection: "OwnerLedgerTransaction",
    table: "owner_ledger_transaction",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "runningBalance", mongoField: "runningBalance", column: "running_balance", verdict: "MONEY" }
    ]
  },
  PayrollLine: {
    model: "PayrollLine",
    collection: "PayrollLine",
    table: "payroll_line",
    columns: [
      { field: "advanceDeduction", mongoField: "advanceDeduction", column: "advance_deduction", verdict: "MONEY" },
      { field: "basicSalary", mongoField: "basicSalary", column: "basic_salary", verdict: "MONEY" },
      { field: "grossSalary", mongoField: "grossSalary", column: "gross_salary", verdict: "MONEY" },
      { field: "netSalary", mongoField: "netSalary", column: "net_salary", verdict: "MONEY" },
      { field: "totalAllowances", mongoField: "totalAllowances", column: "total_allowances", verdict: "MONEY" },
      { field: "totalDeductions", mongoField: "totalDeductions", column: "total_deductions", verdict: "MONEY" }
    ]
  },
  Payslip: {
    model: "Payslip",
    collection: "Payslip",
    table: "payslip",
    columns: [
      { field: "advanceDeduction", mongoField: "advanceDeduction", column: "advance_deduction", verdict: "MONEY" },
      { field: "basicSalary", mongoField: "basicSalary", column: "basic_salary", verdict: "MONEY" },
      { field: "grossSalary", mongoField: "grossSalary", column: "gross_salary", verdict: "MONEY" },
      { field: "netSalary", mongoField: "netSalary", column: "net_salary", verdict: "MONEY" },
      { field: "totalAllowances", mongoField: "totalAllowances", column: "total_allowances", verdict: "MONEY" },
      { field: "totalDeductions", mongoField: "totalDeductions", column: "total_deductions", verdict: "MONEY" }
    ]
  },
  PlatformPayment: {
    model: "PlatformPayment",
    collection: "PlatformPayment",
    table: "platform_payment",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "discountAmount", mongoField: "discountAmount", column: "discount_amount", verdict: "MONEY" }
    ]
  },
  PlatformWaafiPayTransaction: {
    model: "PlatformWaafiPayTransaction",
    collection: "platform_waafipay_transactions",
    table: "platform_waafipay_transactions",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  },
  PosSale: {
    model: "PosSale",
    collection: "PosSale",
    table: "pos_sale",
    columns: [
      { field: "amountOwed", mongoField: "amountOwed", column: "amount_owed", verdict: "MONEY" },
      { field: "amountPaid", mongoField: "amountPaid", column: "amount_paid", verdict: "MONEY" },
      { field: "discountAmount", mongoField: "discountAmount", column: "discount_amount", verdict: "MONEY" },
      { field: "grandTotal", mongoField: "grandTotal", column: "grand_total", verdict: "MONEY" },
      { field: "subtotal", mongoField: "subtotal", column: "subtotal", verdict: "MONEY" }
    ]
  },
  PosSaleLineItem: {
    model: "PosSaleLineItem",
    collection: "PosSaleLineItem",
    table: "pos_sale_line_item",
    columns: [
      { field: "lineTotal", mongoField: "lineTotal", column: "line_total", verdict: "MONEY" },
      { field: "totalCost", mongoField: "totalCost", column: "total_cost", verdict: "MONEY" },
      { field: "unitPrice", mongoField: "unitPrice", column: "unit_price", verdict: "RATE" }
    ]
  },
  PosTenantPayment: {
    model: "PosTenantPayment",
    collection: "PosTenantPayment",
    table: "pos_tenant_payment",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "balanceAfter", mongoField: "balanceAfter", column: "balance_after", verdict: "MONEY" }
    ]
  },
  PromoCode: {
    model: "PromoCode",
    collection: "PromoCode",
    table: "promo_code",
    columns: [
      { field: "discountValue", mongoField: "discountValue", column: "discount_value", verdict: "SPLIT" },
      { field: "discountType", mongoField: "discountType", column: "discount_type", verdict: "SPLIT_DISCRIMINATOR" }
    ]
  },
  PromoCodeUsage: {
    model: "PromoCodeUsage",
    collection: "PromoCodeUsage",
    table: "promo_code_usage",
    columns: [
      { field: "discountApplied", mongoField: "discountApplied", column: "discount_applied", verdict: "MONEY" }
    ]
  },
  RentSchedule: {
    model: "RentSchedule",
    collection: "RentSchedule",
    table: "rent_schedule",
    columns: [
      { field: "expectedAmount", mongoField: "expectedAmount", column: "expected_amount", verdict: "MONEY" },
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" }
    ]
  },
  RentalProfile: {
    model: "RentalProfile",
    collection: "pm_rental_profiles",
    table: "pm_rental_profiles",
    columns: [
      { field: "annualRent", mongoField: "annualRent", column: "annual_rent", verdict: "MONEY" },
      { field: "biAnnualRent", mongoField: "biAnnualRent", column: "bi_annual_rent", verdict: "MONEY" },
      { field: "dailyRent", mongoField: "dailyRent", column: "daily_rent", verdict: "MONEY" },
      { field: "monthlyRent", mongoField: "monthlyRent", column: "monthly_rent", verdict: "MONEY" },
      { field: "serviceChargeOverride", mongoField: "serviceChargeOverride", column: "service_charge_override", verdict: "MONEY" },
      { field: "weeklyRent", mongoField: "weeklyRent", column: "weekly_rent", verdict: "MONEY" }
    ]
  },
  SalaryAdvance: {
    model: "SalaryAdvance",
    collection: "SalaryAdvance",
    table: "salary_advance",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "recoveredAmount", mongoField: "recoveredAmount", column: "recovered_amount", verdict: "MONEY" },
      { field: "remainingBalance", mongoField: "remainingBalance", column: "remaining_balance", verdict: "MONEY" }
    ]
  },
  SalaryStructure: {
    model: "SalaryStructure",
    collection: "SalaryStructure",
    table: "salary_structure",
    columns: [
      { field: "basicSalary", mongoField: "basicSalary", column: "basic_salary", verdict: "MONEY" },
      { field: "grossSalary", mongoField: "grossSalary", column: "gross_salary", verdict: "MONEY" }
    ]
  },
  SaleProduct: {
    model: "SaleProduct",
    collection: "SaleProduct",
    table: "sale_product",
    columns: [
      { field: "sellingPrice", mongoField: "sellingPrice", column: "selling_price", verdict: "RATE" },
      { field: "unitCost", mongoField: "unitCost", column: "unit_cost", verdict: "RATE" }
    ]
  },
  StockAdjustment: {
    model: "StockAdjustment",
    collection: "StockAdjustment",
    table: "stock_adjustment",
    columns: [
      { field: "costPerUnit", mongoField: "costPerUnit", column: "cost_per_unit", verdict: "RATE" },
      { field: "newCostPerUnit", mongoField: "newCostPerUnit", column: "new_cost_per_unit", verdict: "RATE" },
      { field: "valueLost", mongoField: "valueLost", column: "value_lost", verdict: "MONEY" }
    ]
  },
  StockBatch: {
    model: "StockBatch",
    collection: "StockBatch",
    table: "stock_batch",
    columns: [
      { field: "costPerUnit", mongoField: "costPerUnit", column: "cost_per_unit", verdict: "RATE" },
      { field: "enteredCostPerUnit", mongoField: "enteredCostPerUnit", column: "entered_cost_per_unit", verdict: "RATE" },
      { field: "totalCost", mongoField: "totalCost", column: "total_cost", verdict: "MONEY" }
    ]
  },
  StockBatchDraw: {
    model: "StockBatchDraw",
    collection: "StockBatchDraw",
    table: "stock_batch_draw",
    columns: [
      { field: "costPerUnit", mongoField: "costPerUnit", column: "cost_per_unit", verdict: "RATE" }
    ]
  },
  SubscriptionPlan: {
    model: "SubscriptionPlan",
    collection: "SubscriptionPlan",
    table: "subscription_plan",
    columns: [
      { field: "monthlyPrice", mongoField: "monthlyPrice", column: "monthly_price", verdict: "MONEY" },
      { field: "pricePerExtraBuilding", mongoField: "pricePerExtraBuilding", column: "price_per_extra_building", verdict: "MONEY" },
      { field: "setupPrice", mongoField: "setupPrice", column: "setup_price", verdict: "MONEY" }
    ]
  },
  SubscriptionPlanVersion: {
    model: "SubscriptionPlanVersion",
    collection: "SubscriptionPlanVersion",
    table: "subscription_plan_version",
    columns: [
      { field: "monthlyPrice", mongoField: "monthlyPrice", column: "monthly_price", verdict: "MONEY" },
      { field: "pricePerExtraBuilding", mongoField: "pricePerExtraBuilding", column: "price_per_extra_building", verdict: "MONEY" },
      { field: "setupPrice", mongoField: "setupPrice", column: "setup_price", verdict: "MONEY" }
    ]
  },
  SupplierBill: {
    model: "SupplierBill",
    collection: "SupplierBill",
    table: "supplier_bill",
    columns: [
      { field: "balance", mongoField: "balance", column: "balance", verdict: "MONEY" },
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" },
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" }
    ]
  },
  SupplierPayment: {
    model: "SupplierPayment",
    collection: "SupplierPayment",
    table: "supplier_payment",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "billBalanceAfter", mongoField: "billBalanceAfter", column: "bill_balance_after", verdict: "MONEY" }
    ]
  },
  Unit: {
    model: "Unit",
    collection: "Unit",
    table: "unit",
    columns: [
      { field: "annualRent", mongoField: "annualRent", column: "annual_rent", verdict: "MONEY" },
      { field: "biAnnualRent", mongoField: "biAnnualRent", column: "bi_annual_rent", verdict: "MONEY" },
      { field: "dailyRent", mongoField: "dailyRent", column: "daily_rent", verdict: "MONEY" },
      { field: "monthlyRent", mongoField: "monthlyRent", column: "monthly_rent", verdict: "MONEY" },
      { field: "serviceChargeOverride", mongoField: "serviceChargeOverride", column: "service_charge_override", verdict: "MONEY" },
      { field: "weeklyRent", mongoField: "weeklyRent", column: "weekly_rent", verdict: "MONEY" }
    ]
  },
  UnitFeeSettings: {
    model: "UnitFeeSettings",
    collection: "UnitFeeSettings",
    table: "unit_fee_settings",
    columns: [
      { field: "serviceFeeValue", mongoField: "serviceFeeValue", column: "service_fee_value", verdict: "SPLIT" },
      { field: "serviceFeeType", mongoField: "serviceFeeType", column: "service_fee_type", verdict: "SPLIT_DISCRIMINATOR" }
    ]
  },
  UnitType: {
    model: "UnitType",
    collection: "UnitType",
    table: "unit_type",
    columns: [
      { field: "serviceChargeRate", mongoField: "serviceChargeRate", column: "service_charge_rate", verdict: "MONEY" }
    ]
  },
  UtilityBill: {
    model: "UtilityBill",
    collection: "UtilityBill",
    table: "utility_bill",
    columns: [
      { field: "paidAmount", mongoField: "paidAmount", column: "paid_amount", verdict: "MONEY" },
      { field: "previousBalance", mongoField: "previousBalance", column: "previous_balance", verdict: "MONEY" },
      { field: "ratePerUnit", mongoField: "ratePerUnit", column: "rate_per_unit", verdict: "RATE" },
      { field: "totalAmount", mongoField: "totalAmount", column: "total_amount", verdict: "MONEY" },
      { field: "usageCost", mongoField: "usageCost", column: "usage_cost", verdict: "MONEY" }
    ]
  },
  UtilityCharge: {
    model: "UtilityCharge",
    collection: "UtilityCharge",
    table: "utility_charge",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" },
      { field: "ratePerUnit", mongoField: "ratePerUnit", column: "rate_per_unit", verdict: "RATE" }
    ]
  },
  UtilityCompany: {
    model: "UtilityCompany",
    collection: "UtilityCompany",
    table: "utility_company",
    columns: [
      { field: "buyingRate", mongoField: "buyingRate", column: "buying_rate", verdict: "RATE" },
      { field: "fixedAmount", mongoField: "fixedAmount", column: "fixed_amount", verdict: "MONEY" },
      { field: "ratePerUnit", mongoField: "ratePerUnit", column: "rate_per_unit", verdict: "RATE" }
    ]
  },
  WaafiPayTransaction: {
    model: "WaafiPayTransaction",
    collection: "waafipay_transactions",
    table: "waafipay_transactions",
    columns: [
      { field: "amount", mongoField: "amount", column: "amount", verdict: "MONEY" }
    ]
  }
};
