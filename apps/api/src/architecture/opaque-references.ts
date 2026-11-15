/**
 * Declared opaque references (ADR-041(e), (g)).
 *
 * An `@db.ObjectId` scalar whose name ends in a model name (`supplierId`) is an
 * implied link and is checked like a stored one (ADR-041(j)). A field listed
 * here is deliberately exempt from that rule: it holds the id of a record in an
 * area its own area may not read, as an opaque value, the way
 * `JournalLine.sourceId` does (ADR-009).
 *
 * The exemption is bounded. The build fails when a listed field:
 * - no longer exists in the schema (stale: delete the line);
 * - is not an `@db.ObjectId` scalar, or backs a declared relation (`fields:`),
 *   because then it is not opaque;
 * - would not be flagged anyway (its name resolves to no model, or to one its
 *   area may read), because then the exemption is unneeded: delete the line;
 * - has no rationale.
 *
 * Adding a line is a decision someone has to argue for, like a mirror in the
 * snapshot (ADR-020).
 */
export interface OpaqueReferenceField {
  /** `Model.field` */
  field: string;
  rationale: string;
}

export const OPAQUE_REFERENCE_FIELDS: readonly OpaqueReferenceField[] = [
  {
    field: "JournalLine.supplierId",
    rationale:
      "ADR-041(g): journal-line dimensions that point at a Module or a Shared Capability are opaque, like sourceId (ADR-009). books -> stock is not a read; Unit, Building and Owner dimensions stay typed.",
  },
  // ----- brief 9 GU -----
  {
    field: "AuditLog.userId",
    rationale:
      "ARCH-REVIEW-J-F J-1; ADR-019: the audit log records who acted as an opaque id, so the kernel audit writer needs no platform read. It replaces the blanket opaque-model skip, which exempted every id-named AuditLog field (kernel split, KERNEL-SPLIT-design.md §4). companyId is the tenancy key and needs no line.",
  },
  // ----- end brief 9 GU -----
  // ----- brief 17, P2-1 slice 7 (R9-26 (a), the owner's ruling of 13 November) -----
  // The books' payment-rail row names the module records it pays for. The two declared relations
  // (invoice, tenant) and their back-relations on Invoice and Tenant are dropped; the three ids stay,
  // as opaque values. They replace the three books -> pm entries of known-violations.ts.
  {
    field: "WaafiPayTransaction.invoiceId",
    rationale:
      "ADR-009, ADR-041(g): the payment rail is the books'; the rent Invoice a transaction pays is pm's Source Document, named by id like JournalLine.sourceId. No books code follows it: pm starts the transaction, and pm reads its own Invoice by this id when the provider answers (waafi-invoice-payment.service.ts).",
  },
  {
    field: "WaafiPayTransaction.tenantId",
    rationale:
      "ADR-009, ADR-041(g): the Tenant a rail transaction was started for is pm's record, kept on the rail row as an opaque id. pm copies it onto the Payment it records and checks it on the Tenant portal's status call; the books never read a Tenant through it.",
  },
  {
    field: "WaafiPayTransaction.financialPaymentId",
    rationale:
      "ADR-009, ADR-041(g): the Payment pm recorded for a completed rail transaction, written by pm in the Payment's own transaction and read back by pm (refunds, the at-most-one-payment rule). An opaque id to the books, like JournalLine.sourceId.",
  },
  // ----- end brief 17, P2-1 slice 7 -----
  // The owner's ruling B (14 November 2026) adds AlarmSeen.seenById, and it needs NO line here:
  // books may read platform (areas.ts), so the id of the User who marked an alarm seen is an
  // ordinary implied link, not an exemption. The build says so itself if one is added.
];
