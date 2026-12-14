import { UnitTypeInUseError, unitTypeNotFound, unitTypePatch, type UnitTypePatch, type UnitTypeRecord } from "../domain/unit-type";
import { assertMayUseUnitTypes, assertWritable, type CompanyWritability, type UnitTypeActor } from "./unit-type-access";
import type { UnitTypeTransactions } from "./unit-type-ports";

/**
 * EDIT AND DELETE A UNIT TYPE - the application services behind PUT and DELETE /unit-types/:unitTypeId
 * (issue #105), on both mounts.
 *
 * Extracted from the Express handlers updateCompanyUnitType and deleteCompanyUnitType (#105), with their order
 * kept - the live row is looked up in the Company (404 when there is none), changed, then audited - and changed on
 * PostgreSQL by the owner's rulings of 7 Dec (#146; RUN.md backlog rows 14-16):
 *   - the lookup, the change and the audit row are ONE transaction (#146 item 4): a failing audit write leaves the
 *     row as it was and fails the call. Express left the change standing with no audit row (the write comparator's
 *     ruled entries partial-failure-audit-write);
 *   - a type that live Units (isDeleted false) still use is NOT deleted (#146 item 1): 409 with their number,
 *     "reassign first". Counted inside the same transaction as the delete, AFTER the type's row is locked (#155): every
 *     unit path that assigns a type locks it too, so the count cannot be raced. Express deleted it, and its Units kept
 *     charging its rate through resolveServiceChargeRate, which has no isDeleted filter (finding T4).
 *
 * THE MONEY TERM. An edit of serviceChargeRate changes the Management Charge every Unit of the type without an
 * override resolves to from then on (services/service-charge-rate.service.ts). The value is written exactly as
 * given - null clears it - with no rounding; a rate with more than two decimals is refused (#146 item 2).
 *
 * NOTHING IS HARD-DELETED: delete sets isDeleted true and isActive false, as the Express handler did. A deleted
 * type keeps its rate. Units that already point at a deleted type (from before this rule) are not re-pointed:
 * production count 5 lists them for the owner.
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission, the Company's writability through a port, and
 * on edit the update schema's own rules once more. On the HTTP path the guards and the schema refuse first.
 */

export const UPDATE_UNIT_TYPE = Symbol("UPDATE_UNIT_TYPE");
export const DELETE_UNIT_TYPE = Symbol("DELETE_UNIT_TYPE");

type Request = { actor: UnitTypeActor; companyId: string; unitTypeId: string; ipAddress?: string; userAgent?: string };
export type UpdateUnitTypeInput = Request & { patch: UnitTypePatch };
export type DeleteUnitTypeInput = Request;

export class UpdateUnitType {
  constructor(
    private readonly transactions: UnitTypeTransactions,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: UpdateUnitTypeInput): Promise<UnitTypeRecord> {
    assertMayUseUnitTypes(input.actor, input.companyId, "edit");
    const patch = unitTypePatch(input.patch);
    await assertWritable(this.companies, input.companyId);
    const ctx = { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
    return this.transactions.run(async (tx) => {
      const before = await tx.unitTypes.findLive(input.companyId, input.unitTypeId);
      if (!before) throw unitTypeNotFound();
      const after = await tx.unitTypes.update(input.unitTypeId, patch);
      await tx.audit.unitTypeUpdated(before, after, input.unitTypeId, ctx);
      return after;
    });
  }
}

export class DeleteUnitType {
  constructor(
    private readonly transactions: UnitTypeTransactions,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: DeleteUnitTypeInput): Promise<void> {
    assertMayUseUnitTypes(input.actor, input.companyId, "delete");
    await assertWritable(this.companies, input.companyId);
    const ctx = { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
    await this.transactions.run(async (tx) => {
      // #155: the row is locked first, so no Unit can be pointed at it between the count and the soft delete.
      await tx.unitTypes.lockForDelete(input.unitTypeId, input.companyId);
      const before = await tx.unitTypes.findLive(input.companyId, input.unitTypeId);
      if (!before) throw unitTypeNotFound();
      const liveUnits = await tx.unitTypes.countLiveUnits(input.companyId, input.unitTypeId);
      if (liveUnits > 0) throw new UnitTypeInUseError(liveUnits);
      await tx.unitTypes.softDelete(input.unitTypeId);
      await tx.audit.unitTypeDeleted(before, input.unitTypeId, ctx);
    });
  }
}
