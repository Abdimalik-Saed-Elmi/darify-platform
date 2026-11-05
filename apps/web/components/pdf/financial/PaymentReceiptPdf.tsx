import React from "react";
import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { PaymentReceiptPdfProps } from "./types";
import { PdfCompanyHeader } from "./shared/PdfCompanyHeader";
import { PdfFooter } from "./shared/PdfFooter";
import { formatPdfDate, formatPdfMoney, pdfStyles } from "./shared/styles";

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={[pdfStyles.tableRow, { borderBottomWidth: 0 }]}>
      <Text style={[pdfStyles.tableCell, { flex: 1.2, color: "#64748b" }]}>
        {label}
      </Text>
      <Text style={[pdfStyles.tableCell, { flex: 1.8, fontWeight: 700 }]}>
        {value}
      </Text>
    </View>
  );
}

function formatDiscount(
  type?: "NONE" | "FIXED" | "PERCENTAGE",
  value?: number | null,
): string | null {
  if (!type || type === "NONE" || value == null) return null;
  if (type === "PERCENTAGE") return `${value}%`;
  return formatPdfMoney(value);
}

export function PaymentReceiptPdf({ payment, company }: PaymentReceiptPdfProps) {
  const discount = formatDiscount(payment.discountType, payment.discountValue);
  const badgeTone =
    payment.status === "PAID"
      ? ("success" as const)
      : ("warning" as const);

  return (
    <Document
      title={`Receipt ${payment.receiptNumber}`}
      author={company.name}
      creator="SkyProperty"
      producer="SkyProperty"
      language="en-US"
    >
      <Page size="A4" style={pdfStyles.page}>
        <PdfCompanyHeader
          company={company}
          docTitle="PAYMENT RECEIPT"
          metaLines={[
            `Receipt # ${payment.receiptNumber}`,
            `Date: ${formatPdfDate(payment.paidAt)}`,
          ]}
          badge={{
            label: payment.status === "PAID" ? "PAID" : "PARTIAL",
            tone: badgeTone,
          }}
        />

        <View style={pdfStyles.body}>
          <View style={pdfStyles.amountHero}>
            <Text style={pdfStyles.amountHeroLabel}>Amount Received</Text>
            <Text style={pdfStyles.amountHeroValue}>
              {formatPdfMoney(payment.amount)}
            </Text>
          </View>

          <View style={[pdfStyles.section, pdfStyles.twoCol]}>
            <View style={pdfStyles.col}>
              <Text style={pdfStyles.sectionTitle}>Billed To</Text>
              <View style={pdfStyles.infoBox}>
                <Text style={pdfStyles.infoValue}>
                  {payment.tenant.displayName || "—"}
                </Text>
                {payment.tenant.contactEmail ? (
                  <Text style={pdfStyles.infoLabel}>
                    {payment.tenant.contactEmail}
                  </Text>
                ) : null}
                {payment.tenant.contactPhone ? (
                  <Text style={pdfStyles.infoLabel}>
                    {payment.tenant.contactPhone}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={pdfStyles.col}>
              <Text style={pdfStyles.sectionTitle}>Property / Unit</Text>
              <View style={pdfStyles.infoBox}>
                {payment.unit ? (
                  <>
                    <Text style={pdfStyles.infoValue}>
                      {payment.unit.building.name}
                    </Text>
                    <Text style={pdfStyles.infoLabel}>
                      {payment.unit.unitNumber}
                    </Text>
                  </>
                ) : (
                  <Text style={pdfStyles.infoValue}>—</Text>
                )}
              </View>
            </View>
          </View>

          <View style={pdfStyles.section}>
            <Text style={pdfStyles.sectionTitle}>Payment Details</Text>
            <View style={pdfStyles.table}>
              <DetailRow
                label="Payment method"
                value={payment.paymentMethod.name}
              />
              <DetailRow label="Received to" value={payment.account.name} />
              <DetailRow
                label="Payment month"
                value={payment.paymentMonth}
              />
              {payment.paymentPeriod ? (
                <DetailRow label="Period" value={payment.paymentPeriod} />
              ) : null}
              {payment.billedAmount != null ? (
                <DetailRow
                  label="Billed amount"
                  value={formatPdfMoney(payment.billedAmount)}
                />
              ) : null}
              {discount ? (
                <DetailRow label="Discount" value={discount} />
              ) : null}
              {payment.invoice ? (
                <DetailRow
                  label="Applied to invoice"
                  value={payment.invoice.invoiceNumber}
                />
              ) : null}
              {payment.recordedBy ? (
                <DetailRow
                  label="Received by"
                  value={payment.recordedBy.name}
                />
              ) : null}
            </View>
          </View>

          {payment.notes ? (
            <View style={pdfStyles.notesBox}>
              <Text style={pdfStyles.notesLabel}>Notes</Text>
              <Text style={pdfStyles.notesText}>{payment.notes}</Text>
            </View>
          ) : null}
        </View>

        <PdfFooter
          company={company}
          thankYou="Thank you for your payment. Please retain this receipt for your records."
        />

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
