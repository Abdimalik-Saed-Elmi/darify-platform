import React from "react";
import { Document, Page, Text, View } from "@react-pdf/renderer";
import {
  INVOICE_STATUS_LABELS,
  type InvoiceRow,
} from "@/app/dashboard/admin/financial/_components/types";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  invoiceChargeAmounts,
} from "@/lib/charges";
import { meterReadingLines } from "@/lib/utility-readings";
import {
  formatPeriodRange,
  formatPeriodSummary,
  hasMixedChargePeriods,
  invoiceChargePeriods,
  invoicePeriodSummary,
  invoiceRentLines,
} from "@/lib/billing-period";
import type { InvoicePdfProps } from "./types";
import { PdfCompanyHeader } from "./shared/PdfCompanyHeader";
import { PdfFooter } from "./shared/PdfFooter";
import { formatPdfDate, formatPdfMoney, pdfStyles } from "./shared/styles";

function statusBadgeTone(
  status: InvoiceRow["status"],
): "success" | "warning" | "danger" | "muted" {
  switch (status) {
    case "PAID":
      return "success";
    case "OVERDUE":
      return "danger";
    case "CANCELLED":
      return "muted";
    case "PARTIALLY_PAID":
      return "warning";
    default:
      return "warning";
  }
}

export function InvoicePdf({ invoice, company }: InvoicePdfProps) {
  const periodLabel = `${formatPdfDate(invoice.periodStartDate)} – ${formatPdfDate(invoice.periodEndDate)}`;
  const statusLabel = INVOICE_STATUS_LABELS[invoice.status];

  return (
    <Document
      title={`Invoice ${invoice.invoiceNumber}`}
      author={company.name}
      creator="SkyProperty"
      producer="SkyProperty"
      language="en-US"
    >
      <Page size="A4" style={pdfStyles.page}>
        <PdfCompanyHeader
          company={company}
          docTitle="INVOICE"
          metaLines={[
            `Invoice # ${invoice.invoiceNumber}`,
            `Date: ${formatPdfDate(invoice.invoiceDate)}`,
            `Due: ${formatPdfDate(invoice.dueDate)}`,
          ]}
          badge={{
            label: statusLabel.toUpperCase(),
            tone: statusBadgeTone(invoice.status),
          }}
        />

        <View style={pdfStyles.body}>
          <View
            style={[
              pdfStyles.amountHero,
              pdfStyles.amountDueHero,
              { marginTop: 0 },
            ]}
          >
            <Text style={[pdfStyles.amountHeroLabel, pdfStyles.amountDueLabel]}>
              Amount Due
            </Text>
            <Text style={[pdfStyles.amountHeroValue, pdfStyles.amountDueValue]}>
              {formatPdfMoney(invoice.balance)}
            </Text>
          </View>

          <View style={[pdfStyles.section, pdfStyles.twoCol]}>
            <View style={pdfStyles.col}>
              <Text style={pdfStyles.sectionTitle}>Billed To</Text>
              <View style={pdfStyles.infoBox}>
                <Text style={pdfStyles.infoValue}>
                  {invoice.tenant.displayName || "—"}
                </Text>
                {invoice.tenant.contactEmail ? (
                  <Text style={pdfStyles.infoLabel}>
                    {invoice.tenant.contactEmail}
                  </Text>
                ) : null}
                {invoice.tenant.contactPhone ? (
                  <Text style={pdfStyles.infoLabel}>
                    {invoice.tenant.contactPhone}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={pdfStyles.col}>
              <Text style={pdfStyles.sectionTitle}>Property / Unit</Text>
              <View style={pdfStyles.infoBox}>
                <Text style={pdfStyles.infoValue}>
                  {invoice.unit.building.name}
                </Text>
                <Text style={pdfStyles.infoLabel}>
                  {invoice.unit.unitNumber}
                </Text>
                <Text style={pdfStyles.infoLabel}>
                  {hasMixedChargePeriods(invoice)
                    ? formatPeriodSummary(invoicePeriodSummary(invoice))
                    : `Period: ${periodLabel}`}
                </Text>
              </View>
            </View>
          </View>

          <View style={pdfStyles.section}>
            <Text style={pdfStyles.sectionTitle}>Billing Summary</Text>
            <View style={pdfStyles.table}>
              <View style={pdfStyles.tableHead}>
                <Text style={[pdfStyles.tableHeadCell, { flex: 2 }]}>
                  Description
                </Text>
                <Text
                  style={[
                    pdfStyles.tableHeadCell,
                    { flex: 1, textAlign: "right" },
                  ]}
                >
                  Amount
                </Text>
              </View>
              {(() => {
                const charges = invoiceChargeAmounts(invoice);
                const rent = charges.RENT;
                const deposit = charges.SECURITY_DEPOSIT;
                const rows: Array<{
                  key: string;
                  title: string;
                  subtitle: string;
                  amount: number;
                  readings?: string[];
                }> = [];
                const rentLines = invoiceRentLines(invoice);
                if (rent > 0 && rentLines) {
                  // Back rent + current: one rent line per Billing Period.
                  for (const line of rentLines) {
                    rows.push({
                      key: line.key,
                      title: line.label,
                      subtitle: formatPeriodRange(line.period.start, line.period.end),
                      amount: line.amount,
                    });
                  }
                } else if (rent > 0) {
                  rows.push({
                    key: "rent",
                    title: `Rent — ${invoice.rentPeriod}`,
                    subtitle: periodLabel,
                    amount: rent,
                  });
                }
                if (deposit > 0) {
                  rows.push({
                    key: "deposit",
                    title: "Security deposit",
                    subtitle: "One-time",
                    amount: deposit,
                  });
                }
                for (const t of UTILITY_CHARGE_TYPES) {
                  if (charges[t] > 0) {
                    rows.push({
                      key: t,
                      title: CHARGE_LABELS[t],
                      // Each Utility Charge has its own Billing Period.
                      subtitle: (() => {
                        const p = invoiceChargePeriods(invoice)[t];
                        return p ? formatPeriodRange(p.start, p.end) : periodLabel;
                      })(),
                      amount: charges[t],
                      readings: meterReadingLines(invoice.utilityCharges, t),
                    });
                  }
                }
                if (rows.length === 0) {
                  rows.push({
                    key: "total",
                    title: `Rent — ${invoice.rentPeriod}`,
                    subtitle: periodLabel,
                    amount: invoice.totalAmount,
                  });
                }
                return rows.map((row) => (
                  <View key={row.key} style={pdfStyles.tableRow}>
                    <View style={{ flex: 2 }}>
                      <Text style={[pdfStyles.tableCell, { fontWeight: 700 }]}>
                        {row.title}
                      </Text>
                      <Text style={[pdfStyles.tableCell, { color: "#64748b" }]}>
                        {row.subtitle}
                      </Text>
                      {row.readings?.map((line, i) => (
                        <Text
                          key={i}
                          style={[pdfStyles.tableCell, { color: "#334155", fontSize: 8 }]}
                        >
                          {line}
                        </Text>
                      ))}
                    </View>
                    <Text
                      style={[
                        pdfStyles.tableCell,
                        { flex: 1, textAlign: "right", fontWeight: 700 },
                      ]}
                    >
                      {formatPdfMoney(row.amount)}
                    </Text>
                  </View>
                ));
              })()}
            </View>

            <View style={pdfStyles.summaryBox}>
              <View style={pdfStyles.summaryRow}>
                <Text style={pdfStyles.summaryLabel}>Subtotal</Text>
                <Text style={pdfStyles.summaryValue}>
                  {formatPdfMoney(invoice.totalAmount)}
                </Text>
              </View>
              <View style={pdfStyles.summaryRow}>
                <Text style={pdfStyles.summaryLabel}>Paid</Text>
                <Text style={pdfStyles.summaryValue}>
                  {formatPdfMoney(invoice.paidAmount)}
                </Text>
              </View>
              <View style={pdfStyles.summaryTotal}>
                <Text style={pdfStyles.summaryTotalLabel}>Balance Due</Text>
                <Text style={pdfStyles.summaryTotalValue}>
                  {formatPdfMoney(invoice.balance)}
                </Text>
              </View>
            </View>
          </View>

          {invoice.payments && invoice.payments.length > 0 ? (
            <View style={pdfStyles.section}>
              <Text style={pdfStyles.sectionTitle}>Payment History</Text>
              <View style={pdfStyles.table}>
                <View style={pdfStyles.tableHead}>
                  <Text style={[pdfStyles.tableHeadCell, { flex: 1.2 }]}>
                    Receipt
                  </Text>
                  <Text style={[pdfStyles.tableHeadCell, { flex: 1 }]}>Date</Text>
                  <Text style={[pdfStyles.tableHeadCell, { flex: 1 }]}>
                    Method
                  </Text>
                  <Text
                    style={[
                      pdfStyles.tableHeadCell,
                      { flex: 0.8, textAlign: "right" },
                    ]}
                  >
                    Amount
                  </Text>
                </View>
                {invoice.payments.map((p, i) => (
                  <View
                    key={p.id}
                    style={[
                      pdfStyles.tableRow,
                      i % 2 === 1 ? pdfStyles.tableRowAlt : {},
                    ]}
                  >
                    <Text style={[pdfStyles.tableCell, { flex: 1.2 }]}>
                      {p.receiptNumber}
                    </Text>
                    <Text style={[pdfStyles.tableCell, { flex: 1 }]}>
                      {formatPdfDate(p.paidAt)}
                    </Text>
                    <Text style={[pdfStyles.tableCell, { flex: 1 }]}>
                      {p.paymentMethod.name}
                    </Text>
                    <Text
                      style={[
                        pdfStyles.tableCell,
                        { flex: 0.8, textAlign: "right", fontWeight: 700 },
                      ]}
                    >
                      {formatPdfMoney(p.amount)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {invoice.notes ? (
            <View style={pdfStyles.notesBox}>
              <Text style={pdfStyles.notesLabel}>Notes</Text>
              <Text style={pdfStyles.notesText}>{invoice.notes}</Text>
            </View>
          ) : null}
        </View>

        <PdfFooter company={company} />

        <Text
          style={pdfStyles.pageNumber}
          render={({ pageNumber, totalPages }) =>
            `${pageNumber} / ${totalPages}`
          }
          fixed
        />
      </Page>
    </Document>
  );
}
