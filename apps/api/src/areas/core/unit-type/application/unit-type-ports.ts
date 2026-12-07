import type { NewUnitType, UnitTypePatch, UnitTypeRecord } from "../domain/unit-type";
import type { AuditContext } from "./unit-type-access";

/**
 * THE PORTS THE UNIT-TYPE SERVICES NAME (issue #105). Their implementations live in ../infrastructure and are
 * bound in ../unit-type.module.ts; no service reaches a Prisma client or the audit writer itself.
 */
export interface UnitTypeRepository {
  /** Creates the row. A name already used in the Company throws UnitTypeRuleError DUPLICATE_NAME (409). */
  create(input: NewUnitType): Promise<UnitTypeRecord>;
  /**
   * The names of EVERY Unit Type of the Company - soft-deleted ones included, as the Express bulk handler read them
   * (no isDeleted filter): the batch refuses a name a deleted type still holds.
   */
  namesOfCompany(companyId: string): Promise<string[]>;
  /** The Company's LIVE rows (isDeleted false), optionally only active or inactive ones and searched in the name, by name, paged. */
  list(query: { companyId: string; isActive?: boolean; search?: string; skip: number; take: number }): Promise<UnitTypeRecord[]>;
  /** The Company's LIVE Unit Type with this id (isDeleted false), or null. */
  findLive(companyId: string, unitTypeId: string): Promise<UnitTypeRecord | null>;
  /** Writes exactly the patch's keys. A name already used in the Company throws DUPLICATE_NAME (409). */
  update(unitTypeId: string, patch: UnitTypePatch): Promise<UnitTypeRecord>;
  /** Sets isDeleted true and isActive false. Nothing is removed. */
  softDelete(unitTypeId: string): Promise<void>;
}

export interface UnitTypeAuditTrail {
  unitTypeCreated(unitType: UnitTypeRecord, ctx: AuditContext): Promise<void>;
  unitTypeUpdated(before: UnitTypeRecord, after: UnitTypeRecord, unitTypeId: string, ctx: AuditContext): Promise<void>;
  unitTypeDeleted(before: UnitTypeRecord, unitTypeId: string, ctx: AuditContext): Promise<void>;
}

export const UNIT_TYPE_REPOSITORY = Symbol("UNIT_TYPE_REPOSITORY");
export const UNIT_TYPE_AUDIT_TRAIL = Symbol("UNIT_TYPE_AUDIT_TRAIL");
