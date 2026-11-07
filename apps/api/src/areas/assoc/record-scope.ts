/**
 * Layer 4 of the four permission layers (brief 9 E; contract §4, amendment 1): RECORD SCOPE.
 * Tenant entitlement -> user module access -> role -> record scope. Layers 1 to 3 are platform's
 * (section SW); layer 4 is a module fact ("is this Levy in the association this request names, in
 * this Company?"), so assoc checks it in its own services. Platform supplies only the refusal type
 * and code.
 */

// ===== STUB of section SW (brief 9 contract §4: platform supplies the layer-4 refusal type and code) =====
// SW's tip at the time of writing (9fad621, nothing committed) has no refusal type. This is the
// smallest stand-in: integration replaces this block with SW's type and code, and the calls below
// keep their shape. Named here so it is found: RECORD_SCOPE_STUB.
export const RECORD_SCOPE_REFUSAL_CODE = "RECORD_OUT_OF_SCOPE";

export class RecordScopeRefusal extends Error {
  readonly statusCode = 404;
  readonly code = RECORD_SCOPE_REFUSAL_CODE;
  readonly layer = 4;
  constructor(message: string) {
    super(message);
    this.name = "RecordScopeRefusal";
  }
}
// ===== end STUB of section SW =====

export type AssociationScope = { companyId: string; associationId: string };

/**
 * Refuse a record that is not in the Company AND the association the request names. A record of
 * another association of the same Company is refused like a record of another Company: it is
 * "not found" from where the caller stands, so the refusal reveals nothing about it.
 */
export function assertInAssociationScope<T extends { companyId: string; associationId: string }>(
  record: T | null | undefined,
  scope: AssociationScope,
  what: string,
): T {
  if (!record || record.companyId !== scope.companyId || record.associationId !== scope.associationId) {
    throw new RecordScopeRefusal(`${what} not found in this association`);
  }
  return record;
}
