/** The port's injection token (invoices.module.ts binds it to ServiceInvoiceRegister). */
export const INVOICE_REGISTER = Symbol("INVOICE_REGISTER");

/** A row as the database answered it; the controller answers it as it is, as Express did. */
export type Row = Record<string, unknown> & { id: string };

/** The manager's buildings (or the one asked for), as applyManagerBuildingId writes it; empty for an admin asking for all. */
export type BuildingScope = { buildingId?: unknown };

/** invoiceListQuerySchema's parsed data, less the building (it is in the scope). */
export type InvoiceListQuery = {
  tab?: string;
  status?: string;
  tenantId?: string;
  unitId?: string;
  search?: string;
  month?: number;
  year?: number;
  dateFrom?: string | Date;
  dateTo?: string | Date;
  dueDateFrom?: string | Date;
  dueDateTo?: string | Date;
  page: number;
  limit: number;
};

export type UtilitiesPeriod = { mode?: "PREVIOUS_MONTH" | "SAME_AS_RENT"; utilitiesMonth?: string | null; utilitiesPeriodStart?: Date | null; utilitiesPeriodEnd?: Date | null };

/** invoiceSendReminderSchema's parsed data, with its PDF's file name settled. */
export type ReminderRequest = {
  companyId: string;
  invoiceId: string;
  sentByUserId: string | undefined;
  channels: Array<"sms" | "whatsapp" | "email">;
  toPhone?: string;
  toEmail?: string;
  attachPdf?: boolean;
  pdf?: { base64: string; filename: string };
  messages?: { sms?: string; whatsapp?: string; emailSubject?: string; emailBody?: string };
};
export type ReminderOutcome = { results: Array<{ channel: string; success: boolean; error?: string }>; reminderId: string | null };

/**
 * PM'S INVOICES, AS THEY ARE KEPT (issue #222, P3 M02). WRAP, DO NOT REWRITE: each method is one step an Express handler
 * of InvoiceController.ts took - the same Prisma call or the same service, in the same transaction or none.
 */
export interface InvoiceRegister {
  kpis(companyId: string, scope: BuildingScope): Promise<Record<string, number>>;
  list(companyId: string, query: InvoiceListQuery, scope: BuildingScope): Promise<{ data: unknown[]; totalItems: number }>;
  /** The live Invoice with its counted split; `buildingId` is the Invoice's, or its Unit's. */
  detail(companyId: string, invoiceId: string): Promise<{ buildingId: string | null | undefined; data: unknown } | null>;
  live(companyId: string, invoiceId: string): Promise<{ id: string; buildingId: string | null; invoiceNumber: string } | null>;
  /** #124: the live Invoice's Building, or its Unit's; null when there is no such Invoice. */
  placeOf(companyId: string, invoiceId: string): Promise<{ buildingId: string | null | undefined } | null>;
  /** One transaction: refused while it has Payments, then CANCELLED with balance 0 and its Journal Entry reversed. */
  cancel(companyId: string, invoiceId: string, reason: string, byUserId: string | undefined): Promise<Row>;
  reminderContext(companyId: string, invoiceId: string): Promise<unknown>;
  sendReminder(request: ReminderRequest): Promise<ReminderOutcome>;
  bulkPreview(companyId: string, periodStart: Date, periodEnd: Date, buildingIds: string[] | undefined, utilities: UtilitiesPeriod): Promise<unknown>;
}
