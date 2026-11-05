import React from "react";
import type { FinancialPaymentDetail } from "@/app/dashboard/admin/financial/_components/types";
import { InvoicePdf } from "./InvoicePdf";
import { PaymentReceiptPdf } from "./PaymentReceiptPdf";
import type { CompanyPdfInfo, InvoicePdfData } from "./types";
import { safeImageSrc } from "@/lib/decode-html-entities";

export async function resolveImageForPdf(
  url?: string | null,
): Promise<string | undefined> {
  const decoded = safeImageSrc(url);
  if (!decoded) return undefined;
  if (decoded.startsWith("data:")) return decoded;

  try {
    const response = await fetch(decoded, { mode: "cors", credentials: "omit" });
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export async function withResolvedLogo(
  company: CompanyPdfInfo,
): Promise<CompanyPdfInfo> {
  const logoSrc = await resolveImageForPdf(company.logoUrl);
  return { ...company, logoSrc };
}

export async function buildPaymentReceiptDocument(
  payment: FinancialPaymentDetail,
  company: CompanyPdfInfo,
) {
  const resolvedCompany = await withResolvedLogo(company);
  return React.createElement(PaymentReceiptPdf, {
    payment,
    company: resolvedCompany,
  });
}

export async function buildInvoiceDocument(
  invoice: InvoicePdfData,
  company: CompanyPdfInfo,
) {
  const resolvedCompany = await withResolvedLogo(company);
  return React.createElement(InvoicePdf, {
    invoice,
    company: resolvedCompany,
  });
}

export function paymentReceiptFilename(receiptNumber: string) {
  const safe = receiptNumber.replace(/[^\w-]+/g, "-");
  return `Receipt-${safe}.pdf`;
}

export function invoicePdfFilename(invoiceNumber: string) {
  const safe = invoiceNumber.replace(/[^\w-]+/g, "-");
  return `Invoice-${safe}.pdf`;
}
