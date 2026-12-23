/**
 * P3 F1: THE SIX MONEY GUARDS ON A REAL POSTGRESQL (Finding A and D of
 * docs/plans/phase-3/02-remaining-money.md; owner ruling 1, 16 December 2026).
 *
 * MongoDB carries six partial unique indexes outside the schema (lib/partial-unique-indexes.ts,
 * business/pm/mandate/mandate-index.ts, business/utility/bill-index.ts). Before migration 0005,
 * PostgreSQL had none of them: a double insert of each guarded duplicate was ACCEPTED on a
 * database with 0001..0004 applied (docs/docs/findings/P3-F1-pg-money-guards/before-0005-finding-a.json).
 *
 * One `it` per index. Each writes through the process's REAL client (src/lib/prisma.ts with
 * SUKAAN_DB=postgres: the translation extension and the omit included) and asserts
 *   - the guarded duplicate is REFUSED with P2002 (red when the index is removed from 0005 - proven
 *     by plant, docs/docs/findings/P3-F1-pg-money-guards/plants/), and
 *   - the rows the predicate leaves out are ACCEPTED (deleted, voided, not HELD, inactive, null),
 *     so the index is not stricter than MongoDB's - and, for the two FinancialPayment indexes, whose
 *     MongoDB filter has no deletion term, a deleted row's value is REFUSED to a new live row, so the
 *     index is not weaker either.
 * Then the three recognisers of Finding D are fed the REAL PostgreSQL errors: each must say yes to
 * its own index and no to a neighbour's.
 *
 * Every statement of 0005 is applied from the file itself, over 0001's tables and indexes without
 * foreign keys (as repost-guard.postgres.test.ts), so the only thing that can refuse a row is a
 * unique index. Rows are built from the client's DMMF: every required scalar without a default
 * gets a typed value, and the test names only the fields the guard is about.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into
 * (CI's gate job sets it; scripts/suite-shards.js registers this file in POSTGRES_SUITES, so a skip
 * fails the gate unless the run declares --no-postgres with the URL unset). It makes and drops its
 * OWN schema (`p3_f1_guards_<pid>`).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..");
const SCHEMA = `p3_f1_guards_${process.pid}`;
const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");
const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8").replace(/\r\n/g, "\n");

type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};
type Field = { name: string; kind: string; type: string; isRequired: boolean; isList: boolean; hasDefaultValue: boolean; isUpdatedAt?: boolean };
type Dmmf = { datamodel: { models: Array<{ name: string; fields: Field[] }>; enums: Array<{ name: string; values: Array<{ name: string }> }> } };
type Delegate = { create: (a: { data: Record<string, unknown> }) => Promise<unknown> };

const statementsOf = (f: string, keep: RegExp) =>
  read(f)
    .split(/;\n/)
    .map((s) => s.replace(/^(\s*--[^\n]*\n)+/g, "").trim())
    .filter((s) => keep.test(s));

/** 0001's types, tables and indexes (no foreign keys), then every index 0005 creates. */
function ddl(): string[] {
  const base = statementsOf("0001_prisma_baseline.sql", /^CREATE (TYPE|TABLE|UNIQUE INDEX|INDEX)\b/);
  const guards = statementsOf("0005_money_guards_partial_unique.sql", /^CREATE UNIQUE INDEX\b/);
  return [...base, ...guards];
}

let raw: Raw;
let db: Record<string, Delegate>;
let dmmf: Dmmf;

let seq = 0;
function fill(model: string, overrides: Record<string, unknown>): Record<string, unknown> {
  const m = dmmf.datamodel.models.find((x) => x.name === model);
  if (!m) throw new Error(`no model ${model} in the PostgreSQL client`);
  const data: Record<string, unknown> = {};
  for (const f of m.fields) {
    if (f.kind === "object" || !f.isRequired || f.hasDefaultValue || f.isList || f.isUpdatedAt) continue;
    if (f.kind === "enum") data[f.name] = dmmf.datamodel.enums.find((e) => e.name === f.type)!.values[0].name;
    else if (f.type === "String") data[f.name] = `f1-${f.name}-${++seq}`;
    else if (f.type === "DateTime") data[f.name] = new Date("2026-01-01T00:00:00.000Z");
    else if (f.type === "Boolean") data[f.name] = false;
    else if (f.type === "Json") data[f.name] = {};
    else data[f.name] = 0;
  }
  return { ...data, ...overrides };
}

const create = (model: string, overrides: Record<string, unknown>) =>
  db[model[0].toLowerCase() + model.slice(1)].create({ data: fill(model, overrides) });

/** The error the second create throws, or null when the database accepted it. */
async function secondFails(model: string, overrides: Record<string, unknown>): Promise<{ code?: unknown; meta?: unknown } | null> {
  try {
    await create(model, overrides);
    return null;
  } catch (e) {
    return e as { code?: unknown; meta?: unknown };
  }
}

const D1 = new Date("2026-01-01T00:00:00.000Z");
const D31 = new Date("2026-01-31T00:00:00.000Z");
/** The real errors, kept for the recogniser checks. */
const caught: Record<string, unknown> = {};

describe.skipIf(!URL_)("P3 F1: the six money guards on a real PostgreSQL", () => {
  let recognisers: {
    isReceiptNumberTaken: (e: unknown) => boolean;
    isUtilityChargePeriodTaken: (e: unknown) => boolean;
    isOwnerInvoiceUniqueViolation: (e: unknown, field: string) => boolean;
  };

  beforeAll(async () => {
    const pg = createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres")) as {
      PrismaClient: new (o: unknown) => Raw;
      Prisma: { dmmf: Dmmf };
    };
    dmmf = pg.Prisma.dmmf;
    const sep = URL_.includes("?") ? "&" : "?";
    const scoped = `${URL_}${sep}schema=${SCHEMA}`;
    const admin = new pg.PrismaClient({ datasources: { db: { url: URL_ } } });
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${SCHEMA}"`);
    await admin.$disconnect();
    raw = new pg.PrismaClient({ datasources: { db: { url: scoped } } });
    for (const statement of ddl()) await raw.$executeRawUnsafe(statement);

    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", scoped);
    vi.resetModules();
    db = (await import("@/lib/prisma")).default as unknown as Record<string, Delegate>;
    recognisers = {
      isReceiptNumberTaken: (await import("@/services/financial/account-ledger.service")).isReceiptNumberTaken,
      isUtilityChargePeriodTaken: (await import("@/services/utility/utility-charge.service")).isUtilityChargePeriodTaken,
      isOwnerInvoiceUniqueViolation: (await import("@/services/owner-invoice/owner-invoice.service")).isUniqueViolation,
    };
  }, 120_000);

  afterAll(async () => {
    if (db) await (db as unknown as { $disconnect: () => Promise<void> }).$disconnect();
    if (raw) {
      await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await raw.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it("FinancialPayment (companyId, gatewayReference): one WaafiPay transaction, one payment, deleted or not", async () => {
    const row = { companyId: "co-a", gatewayReference: "WAAFI-1", discountType: "NONE", isDeleted: false };
    await create("FinancialPayment", row);
    const err = await secondFails("FinancialPayment", row);
    expect(err?.code).toBe("P2002");
    caught.gateway = err;
    // Outside the predicate: no reference (twice), and another Company.
    await create("FinancialPayment", { companyId: "co-a", gatewayReference: null, discountType: "NONE" });
    await create("FinancialPayment", { companyId: "co-a", gatewayReference: null, discountType: "NONE" });
    await create("FinancialPayment", { ...row, companyId: "co-b" });
    // Inside it, as on MongoDB: a refunded-then-cancelled (soft-deleted) payment keeps its reference, so a
    // redelivered authorization webhook cannot record the same gateway money a second time.
    await create("FinancialPayment", { ...row, gatewayReference: "WAAFI-2", isDeleted: true });
    expect((await secondFails("FinancialPayment", { ...row, gatewayReference: "WAAFI-2" }))?.code).toBe("P2002");
  });

  it("FinancialPayment (companyId, receiptNumber): no two receipts of a Company share a number, deleted or not", async () => {
    const row = { companyId: "co-a", receiptNumber: "RCP-1", discountType: "NONE", isDeleted: false };
    await create("FinancialPayment", row);
    const err = await secondFails("FinancialPayment", row);
    expect(err?.code).toBe("P2002");
    caught.receipt = err;
    await create("FinancialPayment", { ...row, companyId: "co-b" });
    // A deleted receipt still holds its number (the application's rule: account-ledger.service.ts).
    await create("FinancialPayment", { ...row, receiptNumber: "RCP-2", isDeleted: true });
    expect((await secondFails("FinancialPayment", { ...row, receiptNumber: "RCP-2" }))?.code).toBe("P2002");
  });

  it("UtilityCharge (companyId, unitId, type, periodStart): one live charge per Unit, type and period start", async () => {
    const row = { companyId: "co-a", unitId: "u-1", type: "WATER", periodStart: D1, isDeleted: false };
    await create("UtilityCharge", row);
    const err = await secondFails("UtilityCharge", row);
    expect(err?.code).toBe("P2002");
    caught.charge = err;
    await create("UtilityCharge", { ...row, type: "ELECTRICITY" });
    await create("UtilityCharge", { ...row, unitId: "u-2", isDeleted: true });
    await create("UtilityCharge", { ...row, unitId: "u-2" });
  });

  it("pm_reservations (companyId, unitId) where HELD: one held reservation per Unit", async () => {
    const row = { companyId: "co-a", unitId: "u-1", state: "HELD" };
    await create("Reservation", row);
    const err = await secondFails("Reservation", row);
    expect(err?.code).toBe("P2002");
    await create("Reservation", { ...row, state: "REFUNDED" });
    await create("Reservation", { ...row, state: "CONVERTED" });
    await create("Reservation", { ...row, companyId: "co-b" });
  });

  it("one_active_mandate_per_unit: one active, undeleted Mandate per Unit", async () => {
    const row = { companyId: "co-a", unitId: "u-1", isActive: true, isDeleted: false };
    await create("ManagementMandate", row);
    const err = await secondFails("ManagementMandate", row);
    expect(err?.code).toBe("P2002");
    await create("ManagementMandate", { ...row, isActive: false });
    await create("ManagementMandate", { ...row, isDeleted: true });
  });

  it("one_live_bill_per_unit_period: one unvoided bill per Unit and billing period", async () => {
    const row = { companyId: "co-a", unitId: "u-1", billingPeriodStart: D1, billingPeriodEnd: D31, isVoided: false };
    await create("UtilityBill", row);
    const err = await secondFails("UtilityBill", row);
    expect(err?.code).toBe("P2002");
    await create("UtilityBill", { ...row, isVoided: true });
    await create("UtilityBill", { ...row, isVoided: true });
    await create("UtilityBill", { ...row, unitId: null });
    await create("UtilityBill", { ...row, unitId: null });
    await create("UtilityBill", { ...row, billingPeriodEnd: new Date("2026-02-01T00:00:00.000Z") });
  });

  // ---- Finding D: the recognisers, fed the errors PostgreSQL really produced ----

  it("isReceiptNumberTaken recognises the receipt-number index and not the gateway one", () => {
    expect(caught.receipt).toBeTruthy();
    expect(recognisers.isReceiptNumberTaken(caught.receipt)).toBe(true);
    expect(recognisers.isReceiptNumberTaken(caught.gateway)).toBe(false);
  });

  it("isUtilityChargePeriodTaken recognises the utility-charge period index and not another", () => {
    expect(caught.charge).toBeTruthy();
    expect(recognisers.isUtilityChargePeriodTaken(caught.charge)).toBe(true);
    expect(recognisers.isUtilityChargePeriodTaken(caught.receipt)).toBe(false);
  });

  it("owner-invoice isUniqueViolation names the field of a real PostgreSQL @@unique violation", async () => {
    const invoice = { companyId: "co-a", ownerId: "owner-1", periodKey: "2026-01", invoiceNumber: "OI-1" };
    await create("OwnerInvoice", invoice);
    const period = await secondFails("OwnerInvoice", { ...invoice, invoiceNumber: "OI-2" });
    const number = await secondFails("OwnerInvoice", { ...invoice, periodKey: "2026-02" });
    await create("OwnerInvoicePayment", { companyId: "co-a", receiptNumber: "OR-1" });
    const receipt = await secondFails("OwnerInvoicePayment", { companyId: "co-a", receiptNumber: "OR-1" });
    expect([period?.code, number?.code, receipt?.code]).toEqual(["P2002", "P2002", "P2002"]);
    expect(recognisers.isOwnerInvoiceUniqueViolation(period, "periodKey")).toBe(true);
    expect(recognisers.isOwnerInvoiceUniqueViolation(period, "invoiceNumber")).toBe(false);
    expect(recognisers.isOwnerInvoiceUniqueViolation(number, "invoiceNumber")).toBe(true);
    expect(recognisers.isOwnerInvoiceUniqueViolation(number, "periodKey")).toBe(false);
    expect(recognisers.isOwnerInvoiceUniqueViolation(receipt, "receiptNumber")).toBe(true);
  });
});
