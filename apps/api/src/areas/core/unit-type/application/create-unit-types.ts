import { UNIT_TYPE_NAME_TAKEN, UnitTypeRuleError, foldedName, newUnitType, type UnitTypeFields, type UnitTypeRecord } from "../domain/unit-type";
import { assertMayUseUnitTypes, assertWritable, type CompanyWritability, type UnitTypeActor } from "./unit-type-access";
import type { UnitTypeAuditTrail, UnitTypeRepository } from "./unit-type-ports";

/**
 * CREATE UNIT TYPES - the application services behind POST /unit-types and POST /unit-types/bulk (issue #105),
 * on both mounts.
 *
 * Extracted from the Express handlers createCompanyUnitType and createCompanyUnitTypesBulk
 * (UnitTypeCompanyController.ts, deleted with their registrations in the same PR), with their order kept:
 *   - one: the row is created, THEN the audit row is written, with no transaction - a failing audit write leaves
 *     the row and fails the call (scenario partial-failure-audit-write);
 *   - a batch: the Company's names are read once (EVERY row, soft-deleted ones included), then each item in turn
 *     is checked against the batch's earlier names and the Company's (trimmed, lower-cased), created, listed as
 *     created, and audited on its own. Nothing is a transaction. An item whose create hits the unique index is
 *     refused with the stored-name words; ANY OTHER failure of an item - its audit write included, AFTER its row
 *     was created and listed - lists it under errors as "Failed to create this unit type", so such an item is
 *     listed twice and its row stays. That is the Express handler's behaviour, reproduced and not fixed (#105).
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission (the Company's ADMIN, or one of its MANAGERs with
 * a Building in scope), the Company's writability through a port, and the request schema's own rules once more
 * (a name present after trimming and at most 100 characters, whole counts from 0, a positive size, a rate from 0;
 * a batch of 1 to 50). On the HTTP path the guards and the request schemas refuse all of these first, so the
 * service's own refusals never decide an HTTP answer there. NO MONEY BEHAVIOUR MOVES: the rate is stored as given.
 */

export const CREATE_UNIT_TYPE = Symbol("CREATE_UNIT_TYPE");
export const BULK_CREATE_UNIT_TYPES = Symbol("BULK_CREATE_UNIT_TYPES");

type Request = { actor: UnitTypeActor; companyId: string; ipAddress?: string; userAgent?: string };
export type CreateUnitTypeInput = Request & { fields: UnitTypeFields };
export type BulkCreateUnitTypesInput = Request & { items: UnitTypeFields[] };

export class CreateUnitType {
  constructor(
    private readonly unitTypes: UnitTypeRepository,
    private readonly audit: UnitTypeAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: CreateUnitTypeInput): Promise<UnitTypeRecord> {
    assertMayUseUnitTypes(input.actor, input.companyId, "create");
    await assertWritable(this.companies, input.companyId);
    const unitType = await this.unitTypes.create(newUnitType(input.companyId, input.fields));
    await this.audit.unitTypeCreated(unitType, { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent });
    return unitType;
  }
}

/** The request schema's bounds (unitTypeBulkCreateSchema: items .min(1).max(50)), stated once more here. */
export const UNIT_TYPE_BULK_MAX = 50;

/** One refused item, in the Express handler's shape and key order. `cause` is the failure behind a non-duplicate refusal (logged by the caller). */
export type BulkItemError = { index: number; name: string; error: string; cause?: unknown };
export type BulkCreateResult = { created: UnitTypeRecord[]; errors: BulkItemError[] };

export const UNIT_TYPE_ITEM_FAILED = "Failed to create this unit type";

export class BulkCreateUnitTypes {
  constructor(
    private readonly unitTypes: UnitTypeRepository,
    private readonly audit: UnitTypeAuditTrail,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: BulkCreateUnitTypesInput): Promise<BulkCreateResult> {
    assertMayUseUnitTypes(input.actor, input.companyId, "create");
    await assertWritable(this.companies, input.companyId);
    if (input.items.length < 1 || input.items.length > UNIT_TYPE_BULK_MAX) {
      throw new UnitTypeRuleError("BATCH_SIZE", `A batch holds between 1 and ${UNIT_TYPE_BULK_MAX} unit types.`);
    }
    // Every item is checked before anything is written, as the request schema refuses the whole batch for one bad item.
    const rows = input.items.map((item) => newUnitType(input.companyId, item));
    const ctx = { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent };

    const created: UnitTypeRecord[] = [];
    const errors: BulkItemError[] = [];
    const seenInBatch = new Map<string, number>();
    const existingNames = new Set((await this.unitTypes.namesOfCompany(input.companyId)).map(foldedName));

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const nameKey = foldedName(row.name);
      const firstIndex = seenInBatch.get(nameKey);
      if (firstIndex !== undefined) {
        errors.push({ index, name: row.name, error: `Duplicate name in this batch (same as row ${firstIndex + 1})` });
        continue;
      }
      seenInBatch.set(nameKey, index);
      if (existingNames.has(nameKey)) {
        errors.push({ index, name: row.name, error: UNIT_TYPE_NAME_TAKEN });
        continue;
      }
      try {
        const unitType = await this.unitTypes.create(row);
        created.push(unitType);
        existingNames.add(nameKey);
        await this.audit.unitTypeCreated(unitType, ctx);
      } catch (e) {
        if (e instanceof UnitTypeRuleError && e.code === "DUPLICATE_NAME") {
          existingNames.add(nameKey);
          errors.push({ index, name: row.name, error: UNIT_TYPE_NAME_TAKEN });
          continue;
        }
        errors.push({ index, name: row.name, error: UNIT_TYPE_ITEM_FAILED, cause: e });
      }
    }
    return { created, errors };
  }
}
