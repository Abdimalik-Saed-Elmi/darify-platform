import { describe, expect, it } from "vitest";
import { canonicalize, desc, type SortRule } from "../../scripts/golden-master/canonical";

/** The golden-master canonicaliser must not hide what the ledger review (2026-11-06) said it hid. */

const A = "67d937500000000000000001";
const B = "67d937500000000000000002";
const labels = new Map([
  [A, "FinancialPayment#1"],
  [B, "FinancialPayment#2"],
]);
const F = "2025-03-18T09:00:00.000Z";

describe("golden-master canonicalize", () => {
  it("R1: a fee row pointing at another payment changes the output (labels are creation ordinals)", () => {
    const before = canonicalize([{ type: "SERVICE_FEE", referenceId: A }, { type: "SERVICE_FEE", referenceId: B }], labels).json;
    const swapped = canonicalize([{ type: "SERVICE_FEE", referenceId: B }, { type: "SERVICE_FEE", referenceId: A }], labels).json;
    expect(swapped).not.toBe(before);
    expect(before).toContain('"referenceId": "FinancialPayment#1"');
  });

  it("R1: an id that matches no document is reported, never silently labelled", () => {
    const { report } = canonicalize({ id: "67d9375000000000000000ff" }, labels);
    expect(report.unknownIds).toEqual(["67d9375000000000000000ff"]);
  });

  it("R2: only harness-written stamps are ranked; earlier (snapshot) stamps stay raw", () => {
    const { json } = canonicalize([{ createdAt: "2024-05-01T10:00:00.000Z" }, { createdAt: "2025-03-18T09:00:00.005Z" }], labels, [], F);
    expect(json).toContain('"createdAt": "2024-05-01T10:00:00.000Z"');
    expect(json).toContain('"createdAt": "t#1"');
  });

  const rule: SortRule = {
    register: "R3",
    path: "rows",
    describe: "test",
    primary: (el) => desc((el as { d: string }).d),
    tie: (el) => (el as { u: string }).u,
  };

  it("R3/R4: ties are re-ordered, the code's primary order is kept", () => {
    const { json } = canonicalize({ rows: [{ d: "2025-03-02", u: "b" }, { d: "2025-03-01", u: "z" }, { d: "2025-03-01", u: "a" }] }, labels, [rule]);
    expect(JSON.parse(json).rows.map((r: { u: string }) => r.u)).toEqual(["b", "a", "z"]);
  });

  it("R3/R4: a changed primary order fails the run instead of being sorted back", () => {
    expect(() => canonicalize({ rows: [{ d: "2025-03-01", u: "a" }, { d: "2025-03-02", u: "b" }] }, labels, [rule])).toThrow(/not in the code's primary order/);
  });
});
