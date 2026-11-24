import { describe, expect, it } from "vitest";
import { normalizeJournalLines } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";
import {
  planDepositSettlementJournal,
  planInvoiceJournal,
  planOwnerInvoiceJournal,
  planOwnerInvoicePaymentJournal,
  planOwnerPayoutJournal,
  planOwnerTopUpJournal,
  planPaymentJournal,
  planRefundKeptJournal,
  planSecurityDepositRefundJournal,
} from "./rent-posting-plans";
import { emptyCharges, type ChargeAmounts } from "@/services/financial/charges";

const balanced = (lines: JournalLineInput[]) => normalizeJournalLines(lines).total;
const charges = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });
/** Net debit − credit per account key / cash account. */
const net = (lines: JournalLineInput[]) => {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const k = l.accountKey ?? `cash:${l.cashAndBankAccountId}`;
    out[k] = Math.round(((out[k] ?? 0) + (l.debit ?? 0) - (l.credit ?? 0)) * 100) / 100;
  }
  return out;
};

describe("planInvoiceJournal", () => {
  const all = charges({ RENT: 500, SECURITY_DEPOSIT: 500, WATER: 10, ELECTRICITY: 30, WASTE: 5 });

  it("Company-owned Unit: rent is Rent Income, deposit a liability, utilities Utility Income", () => {
    const lines = planInvoiceJournal({ charges: all, ownerId: null, unitId: "u1", buildingId: "b1" })!;
    expect(net(lines)).toEqual({
      RENT_RECEIVABLE: 1045,
      RENT_INCOME: -500,
      SECURITY_DEPOSITS_HELD: -500,
      UTILITY_INCOME: -45,
    });
    expect(balanced(lines)).toBe(1045);
    expect(lines.every((l) => l.unitId === "u1" && l.buildingId === "b1")).toBe(true);
  });

  it("Owner's Unit: rent is held as Uncollected Owner Rent for that Owner; utilities stay Company income", () => {
    const lines = planInvoiceJournal({ charges: all, ownerId: "o1" })!;
    expect(net(lines)).toEqual({
      RENT_RECEIVABLE: 1045,
      UNCOLLECTED_OWNER_RENT: -500,
      SECURITY_DEPOSITS_HELD: -500,
      UTILITY_INCOME: -45,
    });
    expect(lines.find((l) => l.accountKey === "UNCOLLECTED_OWNER_RENT")!.ownerId).toBe("o1");
    expect(lines.some((l) => l.accountKey === "RENT_INCOME")).toBe(false);
  });

  it("drops charges the Invoice does not carry; nothing to post for an empty Invoice", () => {
    const lines = planInvoiceJournal({ charges: charges({ WATER: 12 }), ownerId: "o1" })!;
    expect(net(lines)).toEqual({ RENT_RECEIVABLE: 12, UTILITY_INCOME: -12 });
    expect(planInvoiceJournal({ charges: emptyCharges(), ownerId: null })).toBeNull();
  });
});

describe("planPaymentJournal", () => {
  const base = {
    amount: 300,
    accountId: "cash",
    rentShare: 300,
    invoiceRentSide: "COMPANY" as const,
    ownerCollection: null,
  };

  it("Company-owned Unit: the Cash & Bank Account against Tenant Receivable, nothing else", () => {
    const lines = planPaymentJournal(base)!;
    expect(net(lines)).toEqual({ "cash:cash": 300, RENT_RECEIVABLE: -300 });
  });

  it("Owner's Unit: collected rent moves to Owner Funds Payable less fees, fees are Service Fee Income", () => {
    const lines = planPaymentJournal({
      ...base,
      amount: 350,
      rentShare: 300,
      invoiceRentSide: "OWNER",
      ownerCollection: { ownerId: "o1", rent: 300, fees: 30 },
    })!;
    expect(net(lines)).toEqual({
      "cash:cash": 350,
      RENT_RECEIVABLE: -350,
      UNCOLLECTED_OWNER_RENT: 300,
      OWNER_FUNDS_PAYABLE: -270,
      SERVICE_FEE_INCOME: -30,
    });
    expect(balanced(lines)).toBe(650);
    expect(lines.filter((l) => l.accountKey === "OWNER_FUNDS_PAYABLE").every((l) => l.ownerId === "o1")).toBe(true);
  });

  it("a fixed fee larger than a part payment leaves the Owner owing the difference", () => {
    const lines = planPaymentJournal({
      ...base,
      amount: 20,
      rentShare: 20,
      invoiceRentSide: "OWNER",
      ownerCollection: { ownerId: "o1", rent: 20, fees: 50 },
    })!;
    expect(net(lines).OWNER_FUNDS_PAYABLE).toBe(30);
    expect(balanced(lines)).toBeGreaterThan(0);
  });

  it("deposit applied to unpaid rent: Security Deposits Held instead of cash", () => {
    const lines = planPaymentJournal({
      ...base,
      fromSecurityDeposit: true,
      invoiceRentSide: "OWNER",
      ownerCollection: { ownerId: "o1", rent: 300, fees: 0 },
    })!;
    expect(net(lines)).toEqual({
      SECURITY_DEPOSITS_HELD: 300,
      RENT_RECEIVABLE: -300,
      UNCOLLECTED_OWNER_RENT: 300,
      OWNER_FUNDS_PAYABLE: -300,
    });
  });

  it("ownership changed since the Invoice: the rent is moved to the right side", () => {
    const becameOwner = planPaymentJournal({
      ...base,
      invoiceRentSide: "COMPANY",
      ownerCollection: { ownerId: "o1", rent: 300, fees: 0 },
    })!;
    expect(net(becameOwner)).toMatchObject({ RENT_INCOME: 300, OWNER_FUNDS_PAYABLE: -300 });
    const noOwnerAnyMore = planPaymentJournal({ ...base, invoiceRentSide: "OWNER" })!;
    expect(net(noOwnerAnyMore)).toMatchObject({ UNCOLLECTED_OWNER_RENT: 300, RENT_INCOME: -300 });
  });

  it("deposit and utility shares only clear Tenant Receivable", () => {
    const lines = planPaymentJournal({ ...base, rentShare: 0, invoiceRentSide: "OWNER" })!;
    expect(net(lines)).toEqual({ "cash:cash": 300, RENT_RECEIVABLE: -300 });
    expect(planPaymentJournal({ ...base, amount: 0 })).toBeNull();
  });
});

describe("refund, Owner money, deposits, Owner Invoices", () => {
  it("partial refund with no Owner: what was kept is the Company's income", () => {
    expect(net(planRefundKeptJournal({ accountId: "evc", paymentAmount: 100, refundAmount: 60 })!)).toEqual({
      "cash:evc": 40,
      OTHER_INCOME: -40,
    });
    expect(planRefundKeptJournal({ accountId: "evc", paymentAmount: 100, refundAmount: 100 })).toBeNull();
  });

  it("Owner Payout and Top-up move Owner Funds Payable against cash", () => {
    expect(net(planOwnerPayoutJournal({ ownerId: "o1", accountId: "bank", amount: 200 })!)).toEqual({
      OWNER_FUNDS_PAYABLE: 200,
      "cash:bank": -200,
    });
    expect(net(planOwnerTopUpJournal({ ownerId: "o1", accountId: "bank", amount: 80 })!)).toEqual({
      "cash:bank": 80,
      OWNER_FUNDS_PAYABLE: -80,
    });
    expect(planOwnerPayoutJournal({ ownerId: "o1", accountId: "bank", amount: 0 })).toBeNull();
  });

  it("deposit settlement: damages to the Owner (or Company), cleaning/other to Other Income", () => {
    const owner = planDepositSettlementJournal({ damages: 100, damagesOwnerId: "o1", retainedByCompany: 25 })!;
    expect(net(owner)).toEqual({ SECURITY_DEPOSITS_HELD: 125, OWNER_FUNDS_PAYABLE: -100, OTHER_INCOME: -25 });
    const company = planDepositSettlementJournal({ damages: 100, damagesOwnerId: null, retainedByCompany: 0 })!;
    expect(net(company)).toEqual({ SECURITY_DEPOSITS_HELD: 100, OTHER_INCOME: -100 });
    expect(planDepositSettlementJournal({ damages: 0, damagesOwnerId: null, retainedByCompany: 0 })).toBeNull();
  });

  it("deposit refund: Security Deposits Held against cash", () => {
    expect(net(planSecurityDepositRefundJournal({ accountId: "cash", amount: 375 })!)).toEqual({
      SECURITY_DEPOSITS_HELD: 375,
      "cash:cash": -375,
    });
  });

  it("Owner Invoice: Owner Receivable against Owner Service Charge Income per Unit", () => {
    const lines = planOwnerInvoiceJournal({
      ownerId: "o1",
      lines: [
        { amount: 25, unitId: "u1", buildingId: "b1" },
        { amount: 0, unitId: "u2" },
        { amount: 30, unitId: "u3", buildingId: "b1" },
      ],
    })!;
    expect(net(lines)).toEqual({ OWNER_RECEIVABLE: 55, OWNER_SERVICE_CHARGE_INCOME: -55 });
    expect(lines).toHaveLength(3);
    expect(planOwnerInvoiceJournal({ ownerId: "o1", lines: [] })).toBeNull();
  });

  it("Owner Invoice Payment from a Cash & Bank Account or from the Owner's balance", () => {
    expect(
      net(planOwnerInvoicePaymentJournal({ source: "ACCOUNT", accountId: "bank", ownerId: "o1", amount: 55 })!),
    ).toEqual({ "cash:bank": 55, OWNER_RECEIVABLE: -55 });
    expect(net(planOwnerInvoicePaymentJournal({ source: "OWNER_BALANCE", ownerId: "o1", amount: 55 })!)).toEqual({
      OWNER_FUNDS_PAYABLE: 55,
      OWNER_RECEIVABLE: -55,
    });
  });
});
