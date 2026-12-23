import { UNIT_TYPE_NAME_TAKEN, UnitTypeRuleError, foldedName, newUnitType, type UnitTypeFields, type UnitTypeRecord } from "../domain/unit-type";
import { assertMayUseUnitTypes, assertWritable, type CompanyWritability, type UnitTypeActor } from "./unit-type-access";
import type { UnitTypeRepository, UnitTypeTransactions } from "./unit-type-ports";

/**
 * CREATE UNIT TYPES - the application services behind POST /unit-types and POST /unit-types/bulk (issue #105),
 * on both mounts.
 *
 * Extracted from the Express handlers createCompanyUnitType and createCompanyUnitTypesBulk (#105), with their order
 * kept, and changed on PostgreSQL by the owner's rulings of 7 Dec (#146; RUN.md backlog rows 15 and 16):
 *   - one: the row and its audit row are written in ONE transaction (#146 item 4). A failing audit write leaves no
 *     row and fails the call - Express left the row (the write comparator's ruled entry partial-failure-audit-write);
 *   - a batch: the Company's LIVE names are read once (#146 item 3: a deleted type's name is reusable, as single
 *     create already allows on PostgreSQL; Express read every row and refused it), then each item in turn is
 *     checked against the batch's earlier names and the Company's (trimmed, lower-cased), and written with its
 *     audit row in ONE transaction of its own (#146 item 5). An item is listed as created only once its
 *     transaction has committed; a name the unique index refuses is listed with the stored-name words, and ANY
 *     OTHER failure - its audit write included - lists it under errors as "Failed to create this unit type" with
 *     no row left behind. So an item is never listed twice, and the per-item 201/207/409 answer is kept.
 *
 * THE RULES ARE CHECKED HERE AS WELL AS IN THE ROUTE: permission (the Company's ADMIN, or one of its MANAGERs with
 * a Building in scope), the Company's writability through a port, and the request schema's own rules once more
 * (a name present after trimming and at most 100 characters, whole counts from 0, a positive size, a rate from 0
 * with at most two decimals - #146 item 2; a batch of 1 to 50). On the HTTP path the guards and the request schemas
 * refuse all of these first, so the service's own refusals never decide an HTTP answer there. The rate is stored as
 * given: refused, never rounded.
 */

export const CREATE_UNIT_TYPE = Symbol("CREATE_UNIT_TYPE");
export const BULK_CREATE_UNIT_TYPES = Symbol("BULK_CREATE_UNIT_TYPES");

type Request = { actor: UnitTypeActor; companyId: string; ipAddress?: string; userAgent?: string };
export type CreateUnitTypeInput = Request & { fields: UnitTypeFields };
export type BulkCreateUnitTypesInput = Request & { items: UnitTypeFields[] };

export class CreateUnitType {
  constructor(
    private readonly unitTypes: UnitTypeRepository,
    private readonly transactions: UnitTypeTransactions,
    private readonly companies: CompanyWritability,
  ) {}

  async execute(input: CreateUnitTypeInput): Promise<UnitTypeRecord> {
    assertMayUseUnitTypes(input.actor, input.companyId, "create");
    await assertWritable(this.companies, input.companyId);
    const row = newUnitType(input.companyId, input.fields);
    const ctx = { companyId: input.companyId, actor: input.actor, ipAddress: input.ipAddress, userAgent: input.userAgent };
    return this.transactions.run(async (tx) => {
      const unitType = await tx.unitTypes.create(row);
      await tx.audit.unitTypeCreated(unitType, ctx);
      return unitType;
    });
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
    private readonly transactions: UnitTypeTransactions,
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
        // One transaction per item: its row and its audit row, or neither.
        const unitType = await this.transactions.run(async (tx) => {
          const written = await tx.unitTypes.create(row);
          await tx.audit.unitTypeCreated(written, ctx);
          return written;
        });
        created.push(unitType);
        existingNames.add(nameKey);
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
