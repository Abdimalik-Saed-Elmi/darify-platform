import type { PrismaClient } from "@prisma/client";

/**
 * The one-active-Mandate-per-Unit rule as a partial unique index (Phase 0 step 8; plan step 8,
 * ADR-001's raw-index provision). Prisma cannot declare a partial index, so it is created raw, by
 * the step 8 up script after `prisma db push`, and dropped by the down script. ADR-049 D2 applies:
 * like Tier 2's receipt index it lives outside the schema, and a `db push` that drops hand-made
 * indexes must be followed by `ensureOneActiveMandateIndex`.
 */
export const MANDATE_COLLECTION = "pm_management_mandates";
export const ONE_ACTIVE_MANDATE_INDEX = {
  name: "one_active_mandate_per_unit",
  key: { unitId: 1 },
  unique: true,
  partialFilterExpression: { isActive: true, isDeleted: false },
} as const;

type RawDb = Pick<PrismaClient, "$runCommandRaw">;

export async function ensureOneActiveMandateIndex(db: RawDb): Promise<"CREATED" | "EXISTS"> {
  const existing = await listIndexNames(db);
  if (existing.includes(ONE_ACTIVE_MANDATE_INDEX.name)) return "EXISTS";
  await db.$runCommandRaw({ createIndexes: MANDATE_COLLECTION, indexes: [{ ...ONE_ACTIVE_MANDATE_INDEX }] });
  return "CREATED";
}

export async function dropOneActiveMandateIndex(db: RawDb): Promise<"DROPPED" | "ABSENT"> {
  const existing = await listIndexNames(db);
  if (!existing.includes(ONE_ACTIVE_MANDATE_INDEX.name)) return "ABSENT";
  await db.$runCommandRaw({ dropIndexes: MANDATE_COLLECTION, index: ONE_ACTIVE_MANDATE_INDEX.name });
  return "DROPPED";
}

export async function listIndexNames(db: RawDb): Promise<string[]> {
  try {
    const out = (await db.$runCommandRaw({ listIndexes: MANDATE_COLLECTION })) as { cursor?: { firstBatch?: Array<{ name: string }> } };
    return (out.cursor?.firstBatch ?? []).map((i) => i.name);
  } catch (e) {
    // The collection does not exist yet (code 26, NamespaceNotFound): createIndexes will create it.
    if (/NamespaceNotFound|ns does not exist|26/.test(String((e as Error).message))) return [];
    throw e;
  }
}
