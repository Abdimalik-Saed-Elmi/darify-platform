import { usePostgres } from "./db-provider";

/*
 * ADR-054'S ADDED `companyId`, SUPPLIED AT THE CREATE SITE (issue #190, ruling of 16 December 2026).
 *
 * On PostgreSQL nine child models carry a REQUIRED `companyId` that the MongoDB schema does not have
 * (LeaseTenant, SalaryStructureAllowance, SalaryStructureDeduction, PayrollLine, BooksRepostGuard and the
 * four UtilityCompany*Settings), so the guard is one rule over one column. MongoDB REJECTS the field,
 * so a create cannot simply name it. The ruling: every create site names its scope EXPLICITLY through
 * this helper, which adds the field on PostgreSQL only. It is not derived centrally in the Prisma seam,
 * so the rule "a write cannot happen without its scope" stays visible and greppable at each write, and
 * no money path does a hidden parent lookup.
 *
 * On MongoDB the data object is returned AS IT IS - the same reference, unchanged - so that arm's
 * behaviour cannot move.
 */

/** The create's data, with `companyId` added when the app runs on PostgreSQL. */
export function withAddedCompanyId<T extends object>(data: T, companyId: string, postgres: boolean = usePostgres): T {
  if (!postgres) return data;
  if (!companyId) throw new Error("ADR-054: a PostgreSQL create of a company-scoped row needs its companyId");
  return { ...data, companyId } as T;
}

/**
 * For a site that does not hold the companyId: `companyIdOf` is called ON POSTGRESQL ONLY (MongoDB
 * makes no extra query), and is the site's own explicit lookup of the parent's Company.
 */
export async function withAddedCompanyIdFrom<T extends object>(
  data: T,
  companyIdOf: () => Promise<string>,
  postgres: boolean = usePostgres,
): Promise<T> {
  if (!postgres) return data;
  return withAddedCompanyId(data, await companyIdOf(), true);
}
