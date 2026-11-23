import type { PrismaClient } from "@prisma/client";

/**
 * ONE TENANT PROFILE PER PERSON PER COMPANY, as a partial unique index.
 *
 * Added 23 November 2026 after an independent review of the one-occupancy-path work, which found the
 * guarantee ASSERTED AND NOT ENFORCED. `ensureOwnerTenantProfile` is check-then-act — `findFirst` on
 * `personId`, then `create` — and `Tenant` carried only `@@index([personId])`. Two concurrent
 * requests both find nothing and both create, leaving **one Person with two Tenant profiles**, which
 * is precisely the duplicate identity ADR-024 exists to prevent. The endpoint's own docstring claimed
 * a double-submit "cannot" do that. A claim the database does not hold is the fault this project
 * keeps finding in a new costume: a sentence standing in for a constraint.
 *
 * PARTIAL, AND IT HAS TO BE. `Tenant.personId` is nullable, and most profiles are their own identity
 * with no Person at all — a plain unique index would refuse the second of those. So the index
 * applies only where `personId` IS an ObjectId, exactly as `core_persons.userId` does for a login
 * (scripts/phase0-step5-person-up.ts) and as `ONE_ACTIVE_MANDATE_INDEX` does for a Mandate. Prisma
 * cannot declare a partial index, so it is created raw and lives outside the schema; ADR-049 D2
 * applies, and a `db push` that drops hand-made indexes must be followed by
 * `ensureOneOwnerTenantProfileIndex`.
 *
 * It is a data-integrity index, not a rule the service may lean on for its ANSWER: the service still
 * matches on `personId` first and returns the existing profile, so the normal path never races. The
 * index is what makes the promise true when it does.
 */
export const TENANT_COLLECTION = "Tenant";

export const ONE_OWNER_TENANT_PROFILE_INDEX = {
  name: "one_tenant_profile_per_person_per_company",
  key: { companyId: 1, personId: 1 },
  unique: true,
  // Only rows that actually carry a Person. A profile with no `personId` is its own identity.
  partialFilterExpression: { personId: { $type: "objectId" } },
} as const;

type RawDb = Pick<PrismaClient, "$runCommandRaw">;

export async function listIndexNames(db: RawDb): Promise<string[]> {
  try {
    const out = (await db.$runCommandRaw({ listIndexes: TENANT_COLLECTION })) as {
      cursor?: { firstBatch?: Array<{ name: string }> };
    };
    return (out.cursor?.firstBatch ?? []).map((i) => i.name);
  } catch (e) {
    // The collection does not exist yet (code 26, NamespaceNotFound): createIndexes will create it.
    if (/NamespaceNotFound|ns does not exist|26/.test(String((e as Error).message))) return [];
    throw e;
  }
}

export async function ensureOneOwnerTenantProfileIndex(db: RawDb): Promise<"CREATED" | "EXISTS"> {
  const existing = await listIndexNames(db);
  if (existing.includes(ONE_OWNER_TENANT_PROFILE_INDEX.name)) return "EXISTS";
  await db.$runCommandRaw({
    createIndexes: TENANT_COLLECTION,
    indexes: [{ ...ONE_OWNER_TENANT_PROFILE_INDEX }],
  });
  return "CREATED";
}

export async function dropOneOwnerTenantProfileIndex(db: RawDb): Promise<"DROPPED" | "ABSENT"> {
  const existing = await listIndexNames(db);
  if (!existing.includes(ONE_OWNER_TENANT_PROFILE_INDEX.name)) return "ABSENT";
  await db.$runCommandRaw({
    dropIndexes: TENANT_COLLECTION,
    index: ONE_OWNER_TENANT_PROFILE_INDEX.name,
  });
  return "DROPPED";
}
