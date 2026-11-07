/**
 * Layer 4 of the four permission layers (brief 9 E; contract §4, amendment 1): RECORD SCOPE.
 * Tenant entitlement -> user module access -> role -> record scope. Layers 1 to 3 are platform's
 * (section SW); layer 4 is a module fact ("is this Levy in the association this request names, in
 * this Company?"), so assoc checks it in its own services. Platform supplies only the refusal type
 * and code.
 */

// brief 9 integration: SW's layer-4 refusal replaces AS's stub. It answers like a record that does
// not exist (404, RECORD_NOT_IN_SCOPE; src/areas/platform/access/access-refusal.ts).
import { RecordNotInScope, requireInScope } from "@/areas/platform/access/access-refusal";

/** The Module named in assoc's layer-4 refusals. */
export const ASSOC_MODULE = "assoc";

/** Layer 4's refusal for a record of this Company that is not where the request says it is. */
export function recordNotInScope(): RecordNotInScope {
  return new RecordNotInScope(ASSOC_MODULE);
}

export type AssociationScope = { companyId: string; associationId: string };

/**
 * Refuse a record that is not in the Company AND the association the request names. A record of
 * another association of the same Company is refused like a record of another Company: it is
 * "not found" from where the caller stands, so the refusal reveals nothing about it. `what` names
 * the record for the caller's own use; the refusal itself carries no detail.
 */
export function assertInAssociationScope<T extends { companyId: string; associationId: string }>(
  record: T | null | undefined,
  scope: AssociationScope,
  _what: string,
): T {
  return requireInScope(record, (r) => r.companyId === scope.companyId && r.associationId === scope.associationId, ASSOC_MODULE);
}
