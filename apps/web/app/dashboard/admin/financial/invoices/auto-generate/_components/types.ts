export type ArrearsPeriod = {
  periodStart: string;
  periodEnd: string;
  amount: number;
  dueDate: string;
  alreadyInvoiced: boolean;
  existingInvoiceNumber?: string;
};

export type SheetUtilityType = "ELECTRICITY" | "WATER" | "WASTE";
export type MeteredUtilityType = "ELECTRICITY" | "WATER";

/** An in-house utility the unit can be billed for this period. */
export type BulkRowUtility = {
  ratePerUnit: number | null;
  fixedAmount: number | null;
  unitLabel: string;
  /** Electricity/water only (null for waste or a first reading). */
  previousReading: number | null;
  meterSerial: string | null;
  /** A charge for this utility already exists for the period. */
  alreadyCharged: boolean;
};

export type BulkInvoicePreviewRow = {
  leaseId: string;
  contractNumber: string | null;
  tenant: {
    id: string;
    displayName: string | null;
    contactPhone: string | null;
  };
  unit: {
    id: string;
    unitNumber: string;
    building: { id: string; name: string };
  };
  rentAmount: number;
  securityDeposit: number;
  securityDepositCovered: boolean;
  depositStatus: "NONE" | "PAID" | "INVOICED" | "UNINVOICED";
  currentPeriod: {
    periodStart: string;
    periodEnd: string;
    amount: number;
    dueDate: string;
    alreadyInvoiced: boolean;
    existingInvoiceId?: string;
    existingInvoiceNumber?: string;
  };
  arrears: ArrearsPeriod[];
  arrearsTotal: number;
  arrearsCount: number;
  rowStatus: "READY" | "ALREADY_INVOICED" | "HAS_ARREARS" | "NO_ACTION";
  currency: string | null;
  paymentFrequency: string;
  /** Present only for utilities with an in-house provider in the building. */
  utilities?: Partial<Record<SheetUtilityType, BulkRowUtility>>;
};

export type BulkInvoicePreviewStats = {
  totalEligible: number;
  unpaidDepositCount: number;
  arrearsLeaseCount: number;
  alreadyInvoicedCount: number;
  readyToGenerateCount: number;
};

export type BulkInvoicePreview = {
  periodStart: string;
  periodEnd: string;
  /** Billing Period of the utilities billed with this rent period. */
  utilitiesPeriodStart?: string;
  utilitiesPeriodEnd?: string;
  /** "yyyy-MM" of the utilities period. */
  utilitiesMonth?: string;
  /** Company Invoice Due Day (1–28). */
  invoiceDueDay?: number;
  /** Invoice Due Day of the invoice month ("yyyy-MM-dd"). */
  defaultDueDate?: string;
  stats: BulkInvoicePreviewStats;
  rows: BulkInvoicePreviewRow[];
};

export type BulkGenerateResult = {
  createdCount: number;
  skippedCount: number;
  invoiceNumbers: string[];
  errors: Array<{ leaseId: string; message: string }>;
};

/** Charge columns of the billing sheet. */
export type SheetColumn =
  | "RENT"
  | "DEPOSIT"
  | "BACK_RENT"
  | "ELECTRICITY"
  | "WATER"
  | "WASTE";

/** What the user filled in for one lease. Empty draft = no invoice. */
export type RowDraft = {
  rent: boolean;
  deposit: boolean;
  backRent: boolean;
  waste: boolean;
  readings: Partial<Record<MeteredUtilityType, string>>;
};
