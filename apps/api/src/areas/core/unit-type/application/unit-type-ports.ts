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
   * The names of the Company's LIVE Unit Types (isDeleted false). #146 item 3 (ruled 7 Dec): a deleted type's name is
   * reusable, and a batch follows single create - the Express bulk handler read every row, deleted ones included.
   */
  namesOfCompany(companyId: string): Promise<string[]>;
  /** How many live Units (isDeleted false) of the Company use this Unit Type - #146 item 1: a type in use is not deleted. */
  countLiveUnits(companyId: string, unitTypeId: string): Promise<number>;
  /**
   * #155 (the race the #167 review found): in a delete's transaction, locks the type's row against every unit path
   * that assigns it, until the transaction ends. Called BEFORE the live Units are counted.
   */
  lockForDelete(unitTypeId: string, companyId: string): Promise<void>;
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

/**
 * ONE TRANSACTION FOR A WRITE AND ITS AUDIT ROW (#146 items 4 and 5, ruled 7 Dec; RUN.md backlog row 16). `run` hands
 * the work a repository and an audit trail bound to ONE database transaction: either the row and its audit row are
 * both written, or neither is - no rate changes without its audit row. A batch runs one transaction PER ITEM, so
 * one item's failure leaves the others standing (the per-item 207 stays).
 */
export interface UnitTypeTransactions {
  run<T>(work: (tx: { unitTypes: UnitTypeRepository; audit: UnitTypeAuditTrail }) => Promise<T>): Promise<T>;
}

export const UNIT_TYPE_REPOSITORY = Symbol("UNIT_TYPE_REPOSITORY");
export const UNIT_TYPE_TRANSACTIONS = Symbol("UNIT_TYPE_TRANSACTIONS");
export const UNIT_TYPE_AUDIT_TRAIL = Symbol("UNIT_TYPE_AUDIT_TRAIL");
