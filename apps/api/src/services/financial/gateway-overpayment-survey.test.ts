import { describe, expect, it } from "vitest";
import { surveyGatewayOverpayments, type SurveyInvoice, type SurveyPayment } from "./gateway-overpayment-survey";

/**
 * Ledger release condition 4 (R5-A2-2): the pre-release count of gateway-paid Invoices paid over,
 * per Company, with OVER_TOTAL and RENT_OVER_WITHIN_TOTAL reported apart. Pure; no database.
 * The Invoice is rent 600 + Security Deposit 600 (the C5 tests' Invoice).
 */
const A = "0000000000000000000000a1";
const B = "0000000000000000000000b2";
let n = 0;
const invoice = (id: string, companyId = A, extra: Partial<SurveyInvoice> = {}): SurveyInvoice => ({
  id, companyId, invoiceNumber: `INV-25-${id}`, status: "PARTIALLY_PAID", isDeleted: false,
  totalAmount: 1200, rentAmount: 600, securityDepositAmount: 600, includesSecurityDeposit: true,
  waterAmount: null, electricityAmount: null, wasteAmount: null, ...extra,
});
const payment = (invoiceId: string, amount: number, split: { rent: number; deposit: number }, extra: Partial<SurveyPayment> = {}): SurveyPayment => {
  n += 1;
  return {
    id: `p${n}`, companyId: A, invoiceId, amount,
    allocatedRent: split.rent, allocatedDeposit: split.deposit, allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0,
    gatewayReference: null, status: "PAID", isDeleted: false,
    paidAt: new Date(Date.UTC(2025, 2, 1, 0, n)), createdAt: new Date(Date.UTC(2025, 2, 1, 0, n)), ...extra,
  };
};
const gw = (ref: string) => ({ gatewayReference: ref });

describe("gateway overpayment survey (release condition 4)", () => {
  it("OVER_TOTAL: a WaafiPay 1300 on a 1200 Invoice (excess on rent) is counted, with its excess", () => {
    const out = surveyGatewayOverpayments([invoice("i1")], [payment("i1", 1300, { rent: 700, deposit: 600 }, gw("R1"))]);
    expect(out.hits).toEqual([
      { group: "OVER_TOTAL", companyId: A, invoiceNumber: "INV-25-i1", billedTotal: 1200, paidTotal: 1300, billedRent: 600, paidRent: 700, gatewayPayments: 1, payments: 1, rentOver: 100, overWithinTotal: 0 },
    ]);
    expect(out.companies).toEqual([
      { companyId: A, gatewayInvoices: 1, overTotal: 1, overTotalExcess: 100, rentOverWithinTotal: 0, rentOverWithinTotalExcess: 0, rentOverGateway: 1, rentOverGatewayExcess: 100, overTotalWithinOver: 0 },
    ]);
  });

  it("RENT_OVER_WITHIN_TOTAL: the pre-C5 correction (manual 600 re-split onto rent a gateway 600 already paid) is counted apart", () => {
    const out = surveyGatewayOverpayments(
      [invoice("i1")],
      [payment("i1", 600, { rent: 0, deposit: 600 }, gw("R1")), payment("i1", 600, { rent: 600, deposit: 0 }), payment("i1", 0.001, { rent: 0, deposit: 0 }, { isDeleted: true })],
    );
    expect(out.hits).toEqual([]); // 600 rent + 600 deposit: nothing over yet
    const corrected = surveyGatewayOverpayments(
      [invoice("i1")],
      [payment("i1", 600, { rent: 600, deposit: 0 }, gw("R1")), payment("i1", 600, { rent: 600, deposit: 0 })],
    );
    expect(corrected.hits).toEqual([
      expect.objectContaining({ group: "RENT_OVER_WITHIN_TOTAL", billedTotal: 1200, paidTotal: 1200, billedRent: 600, paidRent: 1200, gatewayPayments: 1, payments: 2 }),
    ]);
    expect(corrected.companies[0]).toEqual({
      companyId: A, gatewayInvoices: 1, overTotal: 0, overTotalExcess: 0, rentOverWithinTotal: 1, rentOverWithinTotalExcess: 600, rentOverGateway: 1, rentOverGatewayExcess: 600, overTotalWithinOver: 0,
    });
  });

  it("an Invoice over its total is OVER_TOTAL only, even when its rent is over too (never counted in both groups)", () => {
    const out = surveyGatewayOverpayments([invoice("i1")], [payment("i1", 1300, { rent: 1300, deposit: 0 }, gw("R1"))]);
    expect(out.hits.map((h) => h.group)).toEqual(["OVER_TOTAL"]);
    expect(out.companies[0].rentOverWithinTotal).toBe(0);
  });

  it("not counted: a clean gateway Invoice (counted as surveyed), an excess inside 0.02, and Invoices with no gateway Payment", () => {
    const out = surveyGatewayOverpayments(
      [invoice("i1"), invoice("i2"), invoice("i3")],
      [
        payment("i1", 1200, { rent: 600, deposit: 600 }, gw("R1")),
        payment("i2", 1200.02, { rent: 600.02, deposit: 600 }, gw("R2")),
        // i3: manual only, rent over within total: the pre-C5 report already listed these; not this survey's
        payment("i3", 600, { rent: 600, deposit: 0 }), payment("i3", 600, { rent: 600, deposit: 0 }),
      ],
    );
    expect(out.hits).toEqual([]);
    expect(out.companies).toEqual([expect.objectContaining({ companyId: A, gatewayInvoices: 2, overTotal: 0, rentOverWithinTotal: 0 })]);
  });

  it("the split report's selection: REFUNDED and deleted Payments, CANCELLED and deleted Invoices are left out", () => {
    const out = surveyGatewayOverpayments(
      [invoice("i1"), invoice("i2", A, { status: "CANCELLED" }), invoice("i3", A, { isDeleted: true }), invoice("i4")],
      [
        payment("i1", 1300, { rent: 700, deposit: 600 }, { ...gw("R1"), status: "REFUNDED" }),
        payment("i2", 1300, { rent: 700, deposit: 600 }, gw("R2")),
        payment("i3", 1300, { rent: 700, deposit: 600 }, gw("R3")),
        payment("i4", 1300, { rent: 700, deposit: 600 }, { ...gw("R4"), isDeleted: true }),
      ],
    );
    expect(out.hits).toEqual([]);
    expect(out.companies).toEqual([]);
  });

  it("each Company is counted on its own, and a Payment of another Company never counts on an Invoice", () => {
    const out = surveyGatewayOverpayments(
      [invoice("i1", A), invoice("i2", B), invoice("i3", B)],
      [
        payment("i1", 1300, { rent: 700, deposit: 600 }, gw("R1")),
        payment("i2", 600, { rent: 600, deposit: 0 }, { ...gw("R2"), companyId: B }),
        payment("i2", 600, { rent: 600, deposit: 0 }, { companyId: B }),
        payment("i3", 1200, { rent: 600, deposit: 600 }, { ...gw("R3"), companyId: B }),
        payment("i3", 500, { rent: 500, deposit: 0 }, { companyId: A }),
      ],
    );
    expect(out.companies).toEqual([
      { companyId: A, gatewayInvoices: 1, overTotal: 1, overTotalExcess: 100, rentOverWithinTotal: 0, rentOverWithinTotalExcess: 0, rentOverGateway: 1, rentOverGatewayExcess: 100, overTotalWithinOver: 0 },
      { companyId: B, gatewayInvoices: 2, overTotal: 0, overTotalExcess: 0, rentOverWithinTotal: 1, rentOverWithinTotalExcess: 600, rentOverGateway: 1, rentOverGatewayExcess: 600, overTotalWithinOver: 0 },
    ]);
  });

  it("legacy rows with no stored split are allocated rent-first against what is still owed, as the report does", () => {
    const legacy = { allocatedRent: null, allocatedDeposit: null, allocatedWater: null, allocatedElectricity: null, allocatedWaste: null };
    const out = surveyGatewayOverpayments(
      [invoice("i1", A, { rentAmount: 600, securityDepositAmount: null, includesSecurityDeposit: false, totalAmount: 600 })],
      [{ ...payment("i1", 700, { rent: 0, deposit: 0 }, gw("R1")), ...legacy }],
    );
    expect(out.hits).toEqual([expect.objectContaining({ group: "OVER_TOTAL", billedTotal: 600, paidTotal: 700, paidRent: 700 })]);
  });

  it("R5-A2-2's own count: rent over billed on a gateway-paid Invoice, both groups together, with the rent paid over", () => {
    const out = surveyGatewayOverpayments(
      [invoice("i1"), invoice("i2"), invoice("i3")],
      [
        payment("i1", 1300, { rent: 700, deposit: 600 }, gw("R1")), // OVER_TOTAL, rent over by 100
        payment("i2", 600, { rent: 600, deposit: 0 }, gw("R2")), payment("i2", 600, { rent: 600, deposit: 0 }), // within, rent over by 600
        payment("i3", 1300, { rent: 600, deposit: 700 }, gw("R3")), // OVER_TOTAL, excess on the deposit: not rent over
      ],
    );
    expect(out.companies[0]).toEqual(
      expect.objectContaining({ gatewayInvoices: 3, overTotal: 2, rentOverWithinTotal: 1, rentOverGateway: 2, rentOverGatewayExcess: 700, overTotalWithinOver: 0 }),
    );
    expect(out.hits.map((h) => [h.invoiceNumber, h.group, h.rentOver])).toEqual([
      ["INV-25-i1", "OVER_TOTAL", 100],
      ["INV-25-i3", "OVER_TOTAL", 0],
      ["INV-25-i2", "RENT_OVER_WITHIN_TOTAL", 600],
    ]);
  });

  it("an OVER_TOTAL Invoice that also took rent twice inside its total is counted in overTotalWithinOver, with the mis-split amount", () => {
    // 1300 paid on 1200 billed, all of it on rent: 100 is the excess, 600 is rent put where the deposit was owed.
    const out = surveyGatewayOverpayments([invoice("i1")], [payment("i1", 1300, { rent: 1300, deposit: 0 }, gw("R1"))]);
    expect(out.hits).toEqual([expect.objectContaining({ group: "OVER_TOTAL", rentOver: 700, overWithinTotal: 600 })]);
    expect(out.companies[0]).toEqual(expect.objectContaining({ overTotal: 1, overTotalExcess: 100, overTotalWithinOver: 1, rentOverGateway: 1, rentOverGatewayExcess: 700 }));
  });
});
