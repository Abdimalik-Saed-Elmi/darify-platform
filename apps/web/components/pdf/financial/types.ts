import type { FinancialPaymentDetail, InvoiceRow } from "@/app/dashboard/admin/financial/_components/types";

export type CompanyPdfInfo = {
  name: string;
  logoUrl?: string | null;
  logoSrc?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  primaryColor?: string | null;
};

export type InvoicePdfPayment = {
  id: string;
  amount: number;
  receiptNumber: string;
  paidAt: string;
  paymentMethod: { name: string };
  account: { name: string };
};

export type InvoicePdfData = InvoiceRow & {
  payments?: InvoicePdfPayment[];
};

export type PaymentReceiptPdfProps = {
  payment: FinancialPaymentDetail;
  company: CompanyPdfInfo;
};

export type InvoicePdfProps = {
  invoice: InvoicePdfData;
  company: CompanyPdfInfo;
};
