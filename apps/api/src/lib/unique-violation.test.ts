/**
 * P3 F1, Finding D: the unique-violation helpers on both shapes. The PostgreSQL shapes are copied
 * from what Prisma 6.12 really reported (docs/docs/findings/P3-F1-pg-money-guards/p2002-meta.json);
 * pg-money-guards.postgres.test.ts feeds the live errors themselves.
 */
import { describe, expect, it } from "vitest";
import { columnOf, uniqueViolationIsIndex, uniqueViolationNamesField, uniqueViolationTarget } from "./unique-violation";

const mongo = (target: string) => ({ code: "P2002", meta: { target } });
const pg = (...target: string[]) => ({ code: "P2002", meta: { modelName: "X", target } });

describe("unique-violation", () => {
  it("is not a unique violation unless the code is P2002", () => {
    expect(uniqueViolationTarget({ code: "P2034", meta: { target: ["receipt_number"] } })).toBeNull();
    expect(uniqueViolationTarget(null)).toBeNull();
    expect(uniqueViolationNamesField(new Error("receiptNumber"), "receiptNumber")).toBe(false);
  });

  it("maps a field to its PostgreSQL column", () => {
    expect(columnOf("receiptNumber")).toBe("receipt_number");
    expect(columnOf("periodStart")).toBe("period_start");
    expect(columnOf("type")).toBe("type");
  });

  it("names a field on MongoDB (index name) and on PostgreSQL (columns)", () => {
    expect(uniqueViolationNamesField(mongo("FinancialPayment_companyId_receiptNumber_key"), "receiptNumber")).toBe(true);
    expect(uniqueViolationNamesField(pg("company_id", "receipt_number"), "receiptNumber")).toBe(true);
    expect(uniqueViolationNamesField(pg("company_id", "gateway_reference"), "receiptNumber")).toBe(false);
    expect(uniqueViolationNamesField(pg("owner_id", "period_key"), "periodKey")).toBe(true);
    expect(uniqueViolationNamesField(pg("owner_id", "period_key"), "invoiceNumber")).toBe(false);
  });

  it("falls back to the message, which names PostgreSQL columns in backticks", () => {
    const e = { code: "P2002", message: "Unique constraint failed on the fields: (`company_id`,`receipt_number`)" };
    expect(uniqueViolationNamesField(e, "receiptNumber")).toBe(true);
    expect(uniqueViolationNamesField(e, "gatewayReference")).toBe(false);
  });

  it("identifies one index: by name on MongoDB, by exactly its columns on PostgreSQL", () => {
    const name = "UtilityCharge_companyId_unitId_type_periodStart_key";
    const fields = ["companyId", "unitId", "type", "periodStart"];
    expect(uniqueViolationIsIndex(mongo(name), name, fields)).toBe(true);
    expect(uniqueViolationIsIndex(pg("company_id", "unit_id", "type", "period_start"), name, fields)).toBe(true);
    expect(uniqueViolationIsIndex(pg("company_id", "unit_id"), name, fields)).toBe(false);
    expect(uniqueViolationIsIndex(mongo("UtilityCharge_legacyId_key"), name, fields)).toBe(false);
  });
});
