/**
 * Pre-release survey: gateway-paid Invoices that pay more than they billed
 * (ledger review "C5 and A-3", release condition 4; round 5 R5-A2-2).
 *
 * After C5 the payment-split report no longer hides rent paid over on an
 * Invoice that has a gateway (WaafiPay) payment. Before the release, the human
 * needs to know how many such Invoices staff will see, per Company, in two
 * groups that the report's own rule mixes:
 *
 *  OVER_TOTAL              total paid > total billed. A gateway overpayment
 *                          (the money was taken; M1 records the excess on
 *                          rent). True and expected; the row stays listed
 *                          until it is settled (R5-A2-1, R5-A2-1a).
 *  RENT_OVER_WITHIN_TOTAL  total paid within total billed, but rent paid more
 *                          than rent billed: the pre-C5 split correction that
 *                          took rent twice (C5). Each one credited an Owner
 *                          rent the tenant did not owe.
 *
 * The selection and the arithmetic are the split report's own
 * (payment-split.service.ts listSplitProblems): Invoices not deleted and not
 * CANCELLED; their Payments not deleted and not REFUNDED, oldest first; billed
 * by invoiceChargeAmounts, paid by allocatePaymentsChronologically, rent over
 * by overpaidCharges with nothing exempted (C5). An Invoice is gateway-paid
 * when one of those Payments has a gatewayReference.
 *
 * Read-only: it uses find only.
 */
import type { Db } from "mongodb";
import {
  allocatePaymentsChronologically,
  classifySplitProblem,
  emptyCharges,
  invoiceChargeAmounts,
  overpaidCharges,
  sumCharges,
  type ChargeAmounts,
  type SplitProblemGroup,
} from "./charges";

/** The tolerance charges.ts (TOLERANCE) and the WaafiPay overpayment check use: Float noise only. */
export const SURVEY_TOLERANCE = 0.02;

const round2 = (n: number) => Math.round(n * 100) / 100;

export type SurveyInvoice = {
  id: string;
  companyId: string;
  invoiceNumber: string;
  status: string;
  isDeleted: boolean;
  totalAmount: number;
  rentAmount: number | null;
  securityDepositAmount: number | null;
  includesSecurityDeposit: boolean;
  waterAmount: number | null;
  electricityAmount: number | null;
  wasteAmount: number | null;
};

export type SurveyPayment = {
  id: string;
  companyId: string;
  invoiceId: string | null;
  amount: number;
  allocatedRent: number | null;
  allocatedDeposit: number | null;
  allocatedWater: number | null;
  allocatedElectricity: number | null;
  allocatedWaste: number | null;
  gatewayReference: string | null;
  status: string;
  isDeleted: boolean;
  paidAt: Date;
  createdAt: Date;
};

/** The split report's own two groups (charges.ts classifySplitProblem). */
export type SurveyGroup = SplitProblemGroup;

export type SurveyHit = {
  group: SurveyGroup;
  companyId: string;
  invoiceNumber: string;
  billedTotal: number;
  paidTotal: number;
  billedRent: number;
  paidRent: number;
  gatewayPayments: number;
  payments: number;
  /** Rent paid minus rent billed, when rent is over (R5-A2-2); 0 otherwise. */
  rentOver: number;
  /** What is over inside the total beyond the excess (classifySplitProblem); on OVER_TOTAL, a charge also taken twice. */
  overWithinTotal: number;
};

export type CompanySummary = {
  companyId: string;
  /** Invoices in the split report's selection that have at least one gateway Payment. */
  gatewayInvoices: number;
  overTotal: number;
  /** Sum over OVER_TOTAL Invoices of (paid - billed). */
  overTotalExcess: number;
  rentOverWithinTotal: number;
  /** Sum over RENT_OVER_WITHIN_TOTAL Invoices of (rent paid - rent billed). */
  rentOverWithinTotalExcess: number;
  /** R5-A2-2's own count: gateway-paid Invoices whose splits put rent over what was billed, either group. */
  rentOverGateway: number;
  /** Sum over those of (rent paid - rent billed). */
  rentOverGatewayExcess: number;
  /** OVER_TOTAL Invoices with a charge also over inside the total (overWithinTotal > 0). */
  overTotalWithinOver: number;
};

/** Classify every gateway-paid Invoice. Pure, so it can be tested without a database. */
export function surveyGatewayOverpayments(invoices: SurveyInvoice[], payments: SurveyPayment[]): { hits: SurveyHit[]; companies: CompanySummary[] } {
  const live = payments.filter((p) => !p.isDeleted && p.status !== "REFUNDED" && p.invoiceId);
  const byInvoice = new Map<string, SurveyPayment[]>();
  for (const p of live) byInvoice.set(p.invoiceId!, [...(byInvoice.get(p.invoiceId!) ?? []), p]);

  const companies = new Map<string, CompanySummary>();
  const company = (companyId: string) => {
    let c = companies.get(companyId);
    if (!c) {
      c = {
        companyId, gatewayInvoices: 0, overTotal: 0, overTotalExcess: 0, rentOverWithinTotal: 0, rentOverWithinTotalExcess: 0,
        rentOverGateway: 0, rentOverGatewayExcess: 0, overTotalWithinOver: 0,
      };
      companies.set(companyId, c);
    }
    return c;
  };
  const hits: SurveyHit[] = [];
  for (const inv of invoices) {
    if (inv.isDeleted || inv.status === "CANCELLED") continue;
    const list = (byInvoice.get(inv.id) ?? [])
      .filter((p) => p.companyId === inv.companyId)
      .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
    const gateway = list.filter((p) => !!p.gatewayReference).length;
    if (gateway === 0) continue;
    const c = company(inv.companyId);
    c.gatewayInvoices += 1;

    const billed = invoiceChargeAmounts(inv);
    let paid: ChargeAmounts = emptyCharges();
    for (const split of allocatePaymentsChronologically(billed, list).values()) paid = sumCharges(paid, split);
    const over = overpaidCharges(billed, list);
    const rentOver = over.some((o) => o.type === "RENT");
    const kind = classifySplitProblem(billed, list, over);
    const { billedTotal, paidTotal } = kind;

    let group: SurveyGroup | null = null;
    if (kind.group === "OVER_TOTAL") {
      group = "OVER_TOTAL";
      c.overTotal += 1;
      c.overTotalExcess = round2(c.overTotalExcess + kind.excess);
      if (kind.overWithinTotal > 0) c.overTotalWithinOver += 1;
    } else if (rentOver) {
      group = "RENT_OVER_WITHIN_TOTAL";
      c.rentOverWithinTotal += 1;
      c.rentOverWithinTotalExcess = round2(c.rentOverWithinTotalExcess + paid.RENT - billed.RENT);
    }
    const rentOverBy = rentOver ? round2(paid.RENT - billed.RENT) : 0;
    if (rentOver) {
      c.rentOverGateway += 1;
      c.rentOverGatewayExcess = round2(c.rentOverGatewayExcess + rentOverBy);
    }
    if (group) {
      hits.push({
        group,
        companyId: inv.companyId,
        invoiceNumber: inv.invoiceNumber,
        billedTotal,
        paidTotal,
        billedRent: billed.RENT,
        paidRent: round2(paid.RENT),
        gatewayPayments: gateway,
        payments: list.length,
        rentOver: rentOverBy,
        overWithinTotal: kind.overWithinTotal,
      });
    }
  }
  const byCompany = (a: { companyId: string }, b: { companyId: string }) => a.companyId.localeCompare(b.companyId);
  return {
    hits: hits.sort((a, b) => byCompany(a, b) || a.group.localeCompare(b.group) || a.invoiceNumber.localeCompare(b.invoiceNumber)),
    companies: [...companies.values()].sort(byCompany),
  };
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const date = (v: unknown): Date => (v instanceof Date ? v : new Date(0));

/** Read the gateway-paid Invoices and all their Payments. Read-only (find only). */
export async function collectGatewayOverpayments(db: Db) {
  const id = (v: unknown) => String(v);
  const invoiceIds = new Map<string, unknown>();
  for await (const d of db
    .collection("FinancialPayment")
    .find({ gatewayReference: { $type: "string", $ne: "" }, invoiceId: { $ne: null } }, { projection: { _id: 0, invoiceId: 1 } })) {
    invoiceIds.set(id(d.invoiceId), d.invoiceId);
  }
  const keys = [...invoiceIds.values()];
  const invoices: SurveyInvoice[] = [];
  const payments: SurveyPayment[] = [];
  if (keys.length) {
    for await (const d of db.collection("Invoice").find({ _id: { $in: keys as never[] } })) {
      invoices.push({
        id: id(d._id),
        companyId: id(d.companyId),
        invoiceNumber: String(d.invoiceNumber ?? ""),
        status: String(d.status ?? "PENDING"),
        isDeleted: d.isDeleted === true,
        totalAmount: num(d.totalAmount) ?? 0,
        rentAmount: num(d.rentAmount),
        securityDepositAmount: num(d.securityDepositAmount),
        includesSecurityDeposit: d.includesSecurityDeposit === true,
        waterAmount: num(d.waterAmount),
        electricityAmount: num(d.electricityAmount),
        wasteAmount: num(d.wasteAmount),
      });
    }
    for await (const d of db.collection("FinancialPayment").find({ invoiceId: { $in: keys as never[] } })) {
      payments.push({
        id: id(d._id),
        companyId: id(d.companyId),
        invoiceId: d.invoiceId == null ? null : id(d.invoiceId),
        amount: num(d.amount) ?? 0,
        allocatedRent: num(d.allocatedRent),
        allocatedDeposit: num(d.allocatedDeposit),
        allocatedWater: num(d.allocatedWater),
        allocatedElectricity: num(d.allocatedElectricity),
        allocatedWaste: num(d.allocatedWaste),
        gatewayReference: typeof d.gatewayReference === "string" && d.gatewayReference ? d.gatewayReference : null,
        status: String(d.status ?? "PAID"),
        isDeleted: d.isDeleted === true,
        paidAt: date(d.paidAt),
        createdAt: date(d.createdAt),
      });
    }
  }
  return surveyGatewayOverpayments(invoices, payments);
}
