/**
 * The association's two printed documents (brief 9 AS; round 6 R6-D-3: every printed receipt and
 * levy notice names its association). Their data comes from the API's printables:
 *
 *   levy notice  GET /api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice
 *   receipt      GET /api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt
 *
 * A levy number (LVY-2026-00001) and a receipt number (LRC-2026-00001) are numbered per
 * association, so the same number exists once in every association of a Company. The templates
 * print the association's name in the title, in its own "Association" block and in the footer
 * reference; `associationDocumentLabels` is the one place that builds those strings, and it refuses
 * a document with no association name rather than print an ambiguous one.
 *
 * Money is integer minor units (cents), as in association-statements.ts.
 */

export type LevyNoticePrintable = {
  document: "LEVY_NOTICE";
  title: string;
  issuer: string;
  association: { id: string; name: string };
  company: { name: string };
  currency: string;
  owner: { personId: string; name: string };
  unit: { unitId: string; unitNumber: string | null };
  levy: {
    id: string;
    levyNumber: string;
    periodStart: string;
    periodEnd: string;
    dueDate: string;
    amountMinor: number;
    paidMinor: number;
    outstandingMinor: number;
    reopened: boolean;
    reopenedOn: string | null;
    reopenings: { reopenedAt: string; receiptNumber: string; amountMinor: number; reason: string }[];
  };
  generatedAt: string;
};

export type LevyReceiptPrintable = {
  document: "LEVY_RECEIPT";
  title: string;
  issuer: string;
  association: { id: string; name: string };
  company: { name: string };
  currency: string;
  owner: { personId: string; name: string };
  receipt: {
    id: string;
    receiptNumber: string;
    paidAt: string;
    amountMinor: number;
    status: "PAID" | "CANCELLED";
    cancelledAt: string | null;
    cancelReason: string | null;
    allocations: { sequence: number; levyNumber: string; periodStart: string; amountMinor: number }[];
    unappliedMinor: number;
  };
  generatedAt: string;
};

export type AssociationDocumentLabels = {
  /** The header title, e.g. "LEVY NOTICE". */
  title: string;
  /** The association's name, printed in its own block. */
  associationName: string;
  /** The line under the title: "Waberi Heights Owners · LVY-2026-00001". */
  scope: string;
  /** The footer reference value, which names the association too. */
  reference: string;
};

/** The strings that name the association on a levy notice or receipt. Throws without a name. */
export function associationDocumentLabels(doc: LevyNoticePrintable | LevyReceiptPrintable): AssociationDocumentLabels {
  const associationName = doc.association?.name?.trim() ?? "";
  if (!associationName) {
    throw new Error("A levy notice or receipt cannot be printed without its association's name (R6-D-3)");
  }
  const number = doc.document === "LEVY_NOTICE" ? doc.levy.levyNumber : doc.receipt.receiptNumber;
  return {
    title: doc.document === "LEVY_NOTICE" ? "LEVY NOTICE" : "LEVY RECEIPT",
    associationName,
    scope: `${associationName} · ${number}`,
    reference: `${associationName} · ${number}`,
  };
}

export function levyNoticePath(associationId: string, levyId: string): string {
  return `/api/v1/admin/assoc/associations/${encodeURIComponent(associationId)}/levies/${encodeURIComponent(levyId)}/notice`;
}

export function levyReceiptPath(associationId: string, levyPaymentId: string): string {
  return `/api/v1/admin/associations/${encodeURIComponent(associationId)}/levy-payments/${encodeURIComponent(levyPaymentId)}/receipt`;
}
