export type TenantLeaseRow = {
  id: string;
  status: string;
  rentAmount: number;
  contractNumber?: string | null;
  startDate?: string;
  endDate?: string | null;
  unit?: {
    unitNumber: string;
    building?: { name: string };
  } | null;
};

export type TenantLeaseDetail = {
  id: string;
  status: string;
  rentAmount: number;
  discountType?: string | null;
  discountAmount?: number | null;
  contractNumber?: string | null;
  startDate: string;
  endDate?: string | null;
  unit?: {
    unitNumber: string;
    floorNumber: number;
    building?: { id: string; name: string; address?: string | null };
  } | null;
};

export type TenantScheduleRow = {
  id: string;
  dueDate: string;
  expectedAmount: number;
  paidAmount: number;
  status: string;
  /** The Invoice covering this period; null = not yet invoiced. */
  invoice?: {
    id: string;
    invoiceNumber: string;
    status: string;
    balance?: number;
  } | null;
};

/** A Payment on the lease, recorded against an Invoice. */
export type TenantPaymentRow = {
  id: string;
  amount: number;
  paidAt: string;
  receiptNumber?: string | null;
  status?: string;
  paymentMethod?: { name: string } | null;
  invoice?: { id: string; invoiceNumber: string } | null;
};
