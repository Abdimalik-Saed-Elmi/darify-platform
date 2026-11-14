import { beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used (as rent-payment-unit.b20.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { paymentCreateSchema } from "@/validation/admin/financial/FinancialValidation";
import { assertRentPaymentUnitInPm, guardRentPaymentUnit, handEnteredRentUnitId } from "./rent-payment-unit.service";

/**
 * WHY THIS FILE EXISTS (the owner, ruling G: "a guard nothing reaches is a guard that rots. Give the
 * unreachable role guard a test that calls it directly and proves it still refuses").
 *
 * The role guard in rent-payment-unit.service.ts cannot be reached through `POST /payments` today:
 * `paymentCreateSchema` requires an invoice (ADR 0001), and a typed unit that is not the invoice's own
 * is refused first ("Unit does not match invoice"), so `handEnteredRentUnitId` is always null on that
 * route. The guard is kept for a future import or a no-invoice route, which would otherwise credit an
 * owner and take the Service Fee on a unit outside Property Management with nothing to stop it.
 * No handler test can fail if the guard stops refusing (pm-role-invoice.b20.test.ts says as much), so
 * THIS file, calling the guard directly, is the only thing keeping it honest. If a test here fails,
 * do not delete it: fix the guard.
 *
 * The date and time-zone behaviour (paid-on day, Mogadishu business day, the claim rolled back) is
 * pinned in rent-payment-unit.b20.test.ts and is not repeated here; this file states the intent and
 * pins only the three things that make the guard a guard: it refuses outside the role, it accepts
 * inside it, and it is asked about only a payment with no invoice.
 *
 * Dayax has a Property Management period from 10 August 2026; flat 7 holds an open role; flat 1 never
 * had one. Every name and number is invented.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const PAID_AT = new Date("2026-11-05T10:00:00Z");

let db: FakePrisma;
beforeEach(() => {
  db = new FakePrisma();
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("building", { id: "dayax", companyId: C, name: "Dayax", isDeleted: false });
  db.seed("unit", { id: "flat1", companyId: C, buildingId: "dayax", unitNumber: "1", isDeleted: false });
  db.seed("unit", { id: "flat7", companyId: C, buildingId: "dayax", unitNumber: "7", isDeleted: false });
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
});

describe("the hand-entered rent payment's role guard, called directly (no route reaches it)", () => {
  it("premise: POST /payments requires an invoice, so the route cannot reach the guard; if this fails the guard is reachable and needs a handler test", () => {
    const withoutInvoice = paymentCreateSchema.safeParse({ tenantId: "t1", unitId: "flat1", amount: 100 });
    expect(withoutInvoice.success).toBe(false);
  });

  it("refuses a unit outside Property Management: 409, UNIT_NOT_IN_PROPERTY_MANAGEMENT, by name", async () => {
    await expect(assertRentPaymentUnitInPm(db.asGlobalClient, C, "flat1", PAID_AT)).rejects.toMatchObject({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      statusCode: 409,
      message: expect.stringMatching(/^Unit 1 is not in Property Management on the day this payment was made/),
    });
  });

  it("accepts a unit inside Property Management", async () => {
    await expect(assertRentPaymentUnitInPm(db.asGlobalClient, C, "flat7", PAID_AT)).resolves.toBeUndefined();
  });

  it("the transaction-side entry point refuses and accepts the same way", async () => {
    await expect(db.runner.$transaction((tx) => guardRentPaymentUnit(tx, { companyId: C, unitId: "flat1", paidAt: PAID_AT }))).rejects.toMatchObject({
      code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT",
      statusCode: 409,
    });
    await expect(db.runner.$transaction((tx) => guardRentPaymentUnit(tx, { companyId: C, unitId: "flat7", paidAt: PAID_AT }))).resolves.toBeUndefined();
  });

  it("asks about a payment with a unit and NO invoice only: an invoiced payment is never judged here", () => {
    expect(handEnteredRentUnitId({ unitId: "flat1", invoice: null })).toBe("flat1");
    expect(handEnteredRentUnitId({ unitId: "flat1", invoice: { id: "inv1", unitId: "flat1" } })).toBeNull();
    expect(handEnteredRentUnitId({ unitId: null, invoice: null })).toBeNull();
  });
});
