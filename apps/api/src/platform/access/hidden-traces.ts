/**
 * The traces a switched Module leaves in platform's own records: audit rows and SMS rows (brief 9 SW).
 * Platform: reads only the store and the catalogue, and imports no Module.
 *
 * A Module the Company may not read (layer 0 or 1 refuses a read: not released, or Current Use
 * `none`) is hidden from the Company's PM-side lists of those records, so a Company with assoc off
 * reaches no association data through the audit log or the SMS log either. A Module that is on
 * use stays visible (ADR-008: its data stays visible).
 *
 * The entity types come from the module catalogue; catalogue.test.ts proves each Module's code writes
 * no other.
 */
import { MODULE_CATALOGUE, SWITCHED_CAPABILITIES } from "../entitlements/catalogue";
import { companyMayUse } from "./module-access";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

async function hiddenCapabilities(companyId: string): Promise<(typeof SWITCHED_CAPABILITIES)[number][]> {
  const out: (typeof SWITCHED_CAPABILITIES)[number][] = [];
  for (const cap of SWITCHED_CAPABILITIES) if (!(await companyMayUse(cap, companyId, "read"))) out.push(cap);
  return out;
}

/** AuditLog.entityType values to leave out of this Company's audit lists. */
export async function hiddenAuditEntityTypes(companyId: string): Promise<string[]> {
  return (await hiddenCapabilities(companyId)).flatMap((c) => [...MODULE_CATALOGUE[c].auditEntityTypes]);
}

/** SmsMessage.relatedEntityType values to leave out of this Company's SMS lists. */
export async function hiddenSmsRelatedEntityTypes(companyId: string): Promise<string[]> {
  return (await hiddenCapabilities(companyId)).flatMap((c) => [...MODULE_CATALOGUE[c].smsRelatedEntityTypes]);
}

/**
 * A where-clause that leaves out rows whose OPTIONAL string field is one of `values`, and keeps every
 * other row, including rows where the field is null or was never written.
 *
 * Measured on a real mongod (hidden-traces.mongo.test.ts): Prisma's `NOT: [{ field: { in: values } }]`
 * also drops rows that never had the field, which on SmsMessage and OutboundMessage is every row
 * written before brief 9 (and every PM row). So the three cases are named explicitly. Put it inside
 * `AND: [...]` so it never collides with a caller's own `OR`.
 *
 * M2 m2-messaging-webhooks (ticket 50): the "null or never written" arms come from
 * utils/mongo-filters.ts nullOrUnsetArms, so on PostgreSQL (which has no `isSet` and refused the
 * whole query, answering 500) the arm is `{ field: null }` - from the committed measurement of
 * `model.field`, never from a rule. On MongoDB the three arms are the same three as before (OR is
 * order-free). `model` is the Prisma model filtered; a field name is not a column.
 */
export function optionalFieldNotIn<W>(field: string, values: readonly string[], model: string): W {
  return { OR: [...nullOrUnsetArms(field, model), { [field]: { notIn: [...values] } }] } as W;
}
