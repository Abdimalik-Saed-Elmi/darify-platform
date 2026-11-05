import { INVOICE_STATUS_LABELS } from "@/app/dashboard/admin/financial/_components/types";
import type { RentCollectionRow } from "./RentCollectionColumns";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  toChargeAmounts,
  type ChargeType,
} from "@/lib/charges";
import { sortByUnit } from "@/lib/unit-order";
import { currencySymbol, getActiveCurrency, withCurrency } from "@/lib/money";

type ExportKpis = {
  totalRent: number;
  totalSecurityDeposit: number;
  collectedByCharge?: Partial<Record<ChargeType, number>> | null;
  totalPaid: number;
  totalUnpaid: number;
  totalOverdue: number;
  counts: {
    total: number;
    unpaid: number;
    partiallyPaid: number;
    paid: number;
    overdue: number;
  };
};

function formatPeriod(month: string) {
  const [y, m] = month.split("-");
  if (!y || !m) return month;
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

function formatShortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function statusLabel(status: string) {
  if (status in INVOICE_STATUS_LABELS) {
    return INVOICE_STATUS_LABELS[status as keyof typeof INVOICE_STATUS_LABELS];
  }
  return status.replace(/_/g, " ");
}

function safeFilePart(value: string) {
  return value.replace(/[^\w\-]+/g, "-").replace(/-+/g, "-").slice(0, 40);
}

/** Strip "UNIT"/"Unit" prefix; export the clean identifier only. */
function cleanUnitForExport(unitNumber: string): string {
  const cleaned = unitNumber.replace(/^unit[\s\-_.]*/i, "").trim();
  return cleaned || unitNumber.trim();
}


/** Thousands separators + 2 decimals on money cells; values stay numeric. */
function applyMoneyFormat(
  XLSX: typeof import("xlsx"),
  sheet: import("xlsx").WorkSheet,
  isMoney: (header: string, row: number) => boolean,
) {
  const ref = sheet["!ref"];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  for (let c = range.s.c; c <= range.e.c; c++) {
    const head = sheet[XLSX.utils.encode_cell({ r: range.s.r, c })];
    const header = head ? String(head.v) : "";
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === "n" && isMoney(header, r)) cell.z = "#,##0.00";
    }
  }
}

export async function exportRentCollectionToExcel(options: {
  rows: RentCollectionRow[];
  kpis: ExportKpis;
  periodLabel: string;
}) {
  const XLSX = await import("xlsx");
  const { rows, kpis, periodLabel } = options;
  const currency = getActiveCurrency();
  /** Money column header carrying the Company currency: "Rent (KSh)". */
  const m = (label: string) => withCurrency(label, currency);

  const summaryRows = [
    { Metric: "Report", Value: "Rent Collection" },
    { Metric: "Period", Value: periodLabel },
    { Metric: "Generated", Value: new Date().toLocaleString() },
    { Metric: "Currency", Value: `${currency} (${currencySymbol(currency)})` },
    { Metric: "", Value: "" },
    { Metric: m("Total Rent"), Value: kpis.totalRent },
    { Metric: m("Security Deposit"), Value: kpis.totalSecurityDeposit },
    ...(() => {
      const c = toChargeAmounts(kpis.collectedByCharge);
      return c
        ? UTILITY_CHARGE_TYPES.filter((t) => c[t] > 0).map((t) => ({
            Metric: m(`${CHARGE_LABELS[t]} collected`),
            Value: c[t],
          }))
        : [];
    })(),
    { Metric: m("Total Paid"), Value: kpis.totalPaid },
    { Metric: m("Total Unpaid"), Value: kpis.totalUnpaid },
    { Metric: m("Of which overdue"), Value: kpis.totalOverdue },
    { Metric: "", Value: "" },
    { Metric: "Records", Value: kpis.counts.total },
    { Metric: "Unpaid", Value: kpis.counts.unpaid },
    { Metric: "Partially paid", Value: kpis.counts.partiallyPaid },
    { Metric: "Paid", Value: kpis.counts.paid },
    { Metric: "Overdue (subset of unpaid)", Value: kpis.counts.overdue },
  ];

  const sortedRows = sortByUnit(
    rows,
    (r) => r.buildingName,
    (r) => cleanUnitForExport(r.unitNumber),
  );

  const hasUtilities = rows.some((r) => {
    const c = toChargeAmounts(r.charges);
    return !!c && UTILITY_CHARGE_TYPES.some((t) => c[t] > 0);
  });

  const detailRows = sortedRows.map((row, index) => ({
    "#": index + 1,
    Invoice: row.invoiceNumber ?? "",
    Tenant: row.tenant,
    Building: row.buildingName,
    Unit: cleanUnitForExport(row.unitNumber),
    Period: formatPeriod(row.month),
    "Billing Month": row.month,
    [m("Rent")]: row.rentAmount,
    [m("Security Deposit")]: row.securityDepositAmount,
    ...(hasUtilities
      ? Object.fromEntries(
          UTILITY_CHARGE_TYPES.map((t) => [
            m(CHARGE_LABELS[t]),
            toChargeAmounts(row.charges)?.[t] ?? 0,
          ]),
        )
      : {}),
    [m("Total")]: row.totalAmount,
    [m("Paid")]: row.paidAmount,
    [m("Unpaid")]: row.unpaidAmount,
    "Payment Method": row.paymentMethod === "—" ? "" : row.paymentMethod,
    Status: statusLabel(row.status),
    "Due Date": formatShortDate(row.date),
    "Invoice Date": formatShortDate(row.invoiceDate),
    Type: row.source === "invoice" ? "Invoice" : "Payment",
  }));

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  const detailSheet = XLSX.utils.json_to_sheet(detailRows);
  applyMoneyFormat(XLSX, summarySheet, (header, row) =>
    row > 0 && header === "Value" && String(summaryRows[row - 1]?.Metric ?? "").endsWith(`(${currencySymbol(currency)})`),
  );
  applyMoneyFormat(XLSX, detailSheet, (header) =>
    header.endsWith(`(${currencySymbol(currency)})`),
  );

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summarySheet, "Summary");
  XLSX.utils.book_append_sheet(wb, detailSheet, "Collection");

  const fileName = `rent-collection-${safeFilePart(periodLabel)}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
