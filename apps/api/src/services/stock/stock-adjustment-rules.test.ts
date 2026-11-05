import { describe, expect, it } from "vitest";
import { planStockAdjustment, STOCK_ADJUSTMENT_REASONS } from "./stock-adjustment-rules";

const now = new Date("2026-10-07T12:00:00Z");
const batch = (extra: Partial<Parameters<typeof planStockAdjustment>[1]> = {}) => ({
  id: "b1",
  quantityLeft: 10,
  costPerUnit: 2.5,
  costMissing: false,
  receivedAt: new Date("2026-09-01T00:00:00Z"),
  ...extra,
});

describe("planStockAdjustment — quantity loss", () => {
  it("takes the quantity out of the batch and values it at the batch cost", () => {
    expect(
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 4, reason: "DAMAGED", note: " cracked ", now },
        batch(),
      ),
    ).toEqual({
      kind: "QUANTITY_LOSS",
      batchId: "b1",
      reason: "DAMAGED",
      note: "cracked",
      quantity: 4,
      costPerUnit: 2.5,
      newCostPerUnit: null,
      valueLost: 10,
      costMissing: false,
      adjustedAt: now,
    });
  });

  it("accepts a numeric string and rounds the money", () => {
    const plan = planStockAdjustment(
      { kind: "QUANTITY_LOSS", quantity: "3", reason: "EXPIRED", now },
      batch({ costPerUnit: 0.3333 }),
    );
    expect(plan.quantity).toBe(3);
    expect(plan.valueLost).toBe(1);
  });

  it("refuses more than the batch holds, zero, or a negative quantity", () => {
    expect(() =>
      planStockAdjustment({ kind: "QUANTITY_LOSS", quantity: 11, reason: "MISSING", now }, batch()),
    ).toThrow("only 10 left");
    expect(() =>
      planStockAdjustment({ kind: "QUANTITY_LOSS", quantity: 0, reason: "MISSING", now }, batch()),
    ).toThrow("greater than zero");
    expect(() =>
      planStockAdjustment({ kind: "QUANTITY_LOSS", quantity: -1, reason: "MISSING", now }, batch()),
    ).toThrow("greater than zero");
  });

  it("from a cost-missing batch records no value yet and flags it", () => {
    const plan = planStockAdjustment(
      { kind: "QUANTITY_LOSS", quantity: 2, reason: "MISSING", now },
      batch({ costMissing: true, costPerUnit: 0 }),
    );
    expect(plan).toMatchObject({ valueLost: 0, costMissing: true });
  });
});

describe("planStockAdjustment — cost write-down", () => {
  it("lowers the cost for the quantity left; the value lost is the difference", () => {
    expect(
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 1.75, reason: "DAMAGED", now },
        batch(),
      ),
    ).toEqual({
      kind: "COST_WRITE_DOWN",
      batchId: "b1",
      reason: "DAMAGED",
      note: null,
      quantity: 10,
      costPerUnit: 2.5,
      newCostPerUnit: 1.75,
      valueLost: 7.5,
      costMissing: false,
      adjustedAt: now,
    });
  });

  it("may write a batch down to zero", () => {
    const plan = planStockAdjustment(
      { kind: "COST_WRITE_DOWN", newCostPerUnit: 0, reason: "EXPIRED", now },
      batch(),
    );
    expect(plan.valueLost).toBe(25);
  });

  it("never raises the cost or keeps it the same", () => {
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 3, reason: "OTHER", note: "x", now },
        batch(),
      ),
    ).toThrow("lower than");
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 2.5, reason: "OTHER", note: "x", now },
        batch(),
      ),
    ).toThrow("lower than");
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: -1, reason: "DAMAGED", now },
        batch(),
      ),
    ).toThrow("cannot be negative");
  });

  it("needs a new cost, stock left, and a batch whose cost is known", () => {
    expect(() =>
      planStockAdjustment({ kind: "COST_WRITE_DOWN", reason: "DAMAGED", now }, batch()),
    ).toThrow("New cost per unit is required");
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 1, reason: "DAMAGED", now },
        batch({ quantityLeft: 0 }),
      ),
    ).toThrow("no stock left");
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 1, reason: "DAMAGED", now },
        batch({ costMissing: true }),
      ),
    ).toThrow("Set this batch's cost first");
  });

  it("is not for missing stock (that is a quantity loss)", () => {
    expect(() =>
      planStockAdjustment(
        { kind: "COST_WRITE_DOWN", newCostPerUnit: 1, reason: "MISSING", now },
        batch(),
      ),
    ).toThrow("quantity loss");
  });
});

describe("planStockAdjustment — reason, kind and date", () => {
  it("requires a known reason, and a note when the reason is Other", () => {
    expect(STOCK_ADJUSTMENT_REASONS).toEqual(["DAMAGED", "EXPIRED", "MISSING", "OTHER"]);
    expect(() =>
      planStockAdjustment({ kind: "QUANTITY_LOSS", quantity: 1, now }, batch()),
    ).toThrow("reason is required");
    expect(() =>
      planStockAdjustment({ kind: "QUANTITY_LOSS", quantity: 1, reason: "STOLEN", now }, batch()),
    ).toThrow("reason is required");
    expect(() =>
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 1, reason: "OTHER", note: "  ", now },
        batch(),
      ),
    ).toThrow("Add a note");
    expect(
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 1, reason: "OTHER", note: "used for a demo", now },
        batch(),
      ).note,
    ).toBe("used for a demo");
  });

  it("requires a known kind", () => {
    expect(() =>
      planStockAdjustment({ kind: "FOUND", quantity: 1, reason: "OTHER", now }, batch()),
    ).toThrow("quantity loss or a cost write-down");
  });

  it("dates it when given, never in the future or before the batch came in", () => {
    const plan = planStockAdjustment(
      { kind: "QUANTITY_LOSS", quantity: 1, reason: "DAMAGED", adjustedAt: "2026-10-01", now },
      batch(),
    );
    expect(plan.adjustedAt).toEqual(new Date("2026-10-01"));
    expect(() =>
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 1, reason: "DAMAGED", adjustedAt: "2026-12-01", now },
        batch(),
      ),
    ).toThrow("future");
    expect(() =>
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 1, reason: "DAMAGED", adjustedAt: "2026-08-01", now },
        batch(),
      ),
    ).toThrow("before the batch came in");
    expect(() =>
      planStockAdjustment(
        { kind: "QUANTITY_LOSS", quantity: 1, reason: "DAMAGED", adjustedAt: "nope", now },
        batch(),
      ),
    ).toThrow("date");
  });
});
