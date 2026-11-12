import type { AssocVotingRule, Prisma } from "@prisma/client";
import { attachBuildingRole, detachBuildingRole } from "@/areas/core/building-role.service";

/**
 * assoc's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, ruling D1).
 * `AssocBuildingAttachment` (`assoc_building_attachments`) says "this Building is run by this
 * Association from effectiveFrom to effectiveTo", with the Association's founding facts for it:
 * founding date, bylaws (date and the core Document, ADR-014), voting rule and quorum. The ONLY
 * writer of the table and of its two child tables, `AssocSharedPart` and `AssocCommitteeMember`
 * (src/areas/assoc/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * This file holds the table access for the PERIOD ROW only:
 *   - which Units are members is the per-unit role table (`AssocUnit`). Attaching and detaching the
 *     Units is the bulk action built on top of this file, through `changeMembership`
 *     (association.service.ts), the only writer of AssocUnit and of the quotas;
 *   - shared parts and committee members are written by the functions the bulk action adds here.
 *
 * One Association at a time per Building: the periods the core rules see are every row of the
 * Building, in ANY Association, as `changeMembership` does for a Unit.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with pm and sales. No Unit Event is written here. Callers pass a transaction.
 */

type Db = Prisma.TransactionClient;

export type OpenAssocBuildingAttachment = {
  companyId: string;
  buildingId: string;
  associationId: string;
  effectiveFrom: Date;
  foundedOn?: Date | null;
  bylawsDatedOn?: Date | null;
  /** A core Document id. */
  bylawsDocumentId?: string | null;
  votingRule: AssocVotingRule;
  /** Basis points: 10000 = 100%. */
  quorumBasisPoints?: number | null;
  byUserId?: string | null;
};
export type CloseAssocBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/** Every period of the Building in ANY Association, closed ones included, oldest first. */
export const listAssocBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.assocBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openAssocBuildingAttachment(db: Db, args: OpenAssocBuildingAttachment) {
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "ASSOC_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listAssocBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.assocBuildingAttachment.create({
        data: {
          companyId: args.companyId,
          associationId: args.associationId,
          buildingId: args.buildingId,
          effectiveFrom,
          effectiveTo: null,
          foundedOn: args.foundedOn ?? null,
          bylawsDatedOn: args.bylawsDatedOn ?? null,
          bylawsDocumentId: args.bylawsDocumentId ?? null,
          votingRule: args.votingRule,
          quorumBasisPoints: args.quorumBasisPoints ?? null,
          attachedById: args.byUserId ?? null,
          detachedById: null,
        },
      }),
  });
}

export async function closeAssocBuildingAttachment(db: Db, args: CloseAssocBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "ASSOC_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listAssocBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    close: (id, effectiveTo) => db.assocBuildingAttachment.update({ where: { id }, data: { effectiveTo, detachedById: args.byUserId ?? null } }),
  });
}
