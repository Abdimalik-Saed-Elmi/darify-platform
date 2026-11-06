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
];
