import type { Prisma } from "@prisma/client";
import { HandoverRefused, type HandoverTarget } from "@/business/core/unit-handover";
import { recordUnitRoleChange } from "@/business/core/unit-history.service";
import { changeMembership } from "@/business/assoc/association.service";
import { recordIdPattern } from "@/utils/record-id";

/**
 * The association's side of the unit handover (brief 8 section I). assoc reads only its own tables
 * and core; never pm or sales.
 *
 *   - A flat ALREADY in the Association (the usual case: a unit in an owners' building is sold):
 *     the membership is the Unit's, not the Owner's, so it CONTINUES and only the Ownership changes.
 *     Quotas belong to the Unit, so they stay as they are.
 *   - A Unit NEW to the Association: it attaches through section B's `changeMembership`, the only
 *     writer of AssocUnit and ParticipationQuota, which refuses unless the caller's new quota
 *     schedule covers every attached Unit and sums to exactly 10000. So the handover must carry
 *     that schedule (`target.quotas`); section I does not invent quotas.
 *
 * B's changeMembership writes no Unit Event (b8-b at 07:10), so this records ROLE_ATTACHED through
 * the core role-event writer, as F's role services do. If B adds the event to changeMembership,
 * delete the call here (integration note).
 *
 * Owners are core Persons reached through core Ownership; the levy run reads who owned the Unit
 * in each period under the Association's periodApportionment (ADR-046 M6-Q3, B's ownersForPeriod).
 */
type Db = Prisma.TransactionClient;

const OBJECT_ID = recordIdPattern(/^[0-9a-f]{24}$/i);

async function theAssociation(db: Db, companyId: string, associationId: string | undefined) {
  if (!associationId) throw new HandoverRefused("ASSOCIATION_REQUIRED", "Name the Association the Unit is handed over to.");
  const a = OBJECT_ID.test(associationId)
    ? await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true } })
    : null;
  if (!a) throw new HandoverRefused("ASSOCIATION_NOT_FOUND", "No live Association with that id in this company.", { associationId });
  return a;
}

const openMembership = (db: Db, companyId: string, unitId: string) =>
  db.assocUnit.findFirst({ where: { companyId, unitId, effectiveTo: null }, select: { id: true, associationId: true } });

export const assocHandoverTarget: HandoverTarget = {
  module: "assoc",
  acceptsJointOwnership: true,

  async check(db, { companyId, unitId, target }) {
    const a = await theAssociation(db, companyId, target.associationId);
    const open = await openMembership(db, companyId, unitId);
    if (open && open.associationId !== a.id) {
      throw new HandoverRefused("UNIT_IN_ANOTHER_ASSOCIATION", "The Unit is a member of another Association.", { associationId: open.associationId });
    }
    if (!open && !target.quotas?.length) {
      throw new HandoverRefused(
        "QUOTAS_REQUIRED",
        "The Unit is new to this Association. Give the Association's new Participation Quota schedule (every Unit, summing to 10000) with the handover.",
      );
    }
  },

  async attach(db, { companyId, unitId, target, on, context }) {
    const a = await theAssociation(db, companyId, target.associationId);
    const open = await openMembership(db, companyId, unitId);
    if (open) return { module: "assoc", roleKind: "ASSOC_UNIT", ref: open.id, outcome: "CONTINUED" };
    await changeMembership(db, { companyId, associationId: a.id, effectiveFrom: on, attach: [unitId], quotas: target.quotas ?? [] });
    const row = await db.assocUnit.findFirst({
      where: { companyId, unitId, associationId: a.id, effectiveTo: null },
      select: { id: true, effectiveFrom: true },
    });
    if (!row) throw new Error("changeMembership attached no AssocUnit");
    await recordUnitRoleChange(db, {
      companyId,
      unitId,
      kind: "ASSOC_UNIT",
      roleId: row.id,
      change: "ATTACHED",
      effectiveFrom: row.effectiveFrom,
      effectiveTo: null,
      context,
    });
    return { module: "assoc", roleKind: "ASSOC_UNIT", ref: row.id, outcome: "ATTACHED" };
  },
};
