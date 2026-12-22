/**
 * "WHAT STILL NAMES THIS COMPANY?" - THE PORT, HELD BY PLATFORM.
 *
 * A Company is deleted only when nothing would be left naming it (CompanyController deleteCompany). Some of what
 * names it is kept by areas platform may not read:
 *
 *   platform -> kernel + core                  so platform may not read the books, an Association or a Deal
 *   books, assoc, sales -> ... + platform      so each of them may answer platform
 *
 * Each of those areas plugs its own counter in here, at the composition root (src/routes/books-module-ports.ts),
 * and the delete asks platform. The same shape as the job-failures port.
 *
 * It is NOT optional. A port that is not registered throws, and the delete is answered 500 and deletes nothing:
 * a missing counter must never read as "nothing left".
 */
export type CompanyRecordCount = { label: string; count: number };
export type CompanyRecordsPort = (companyId: string) => Promise<CompanyRecordCount[]>;

/** The areas whose records name a Company by its column alone, with no foreign key to refuse the delete. */
export const COMPANY_RECORD_AREAS = ["books", "assoc", "sales"] as const;
export type CompanyRecordArea = (typeof COMPANY_RECORD_AREAS)[number];

const ports = new Map<CompanyRecordArea, CompanyRecordsPort>();

/** Called by the composition root. Idempotent. */
export function registerCompanyRecordsPort(area: CompanyRecordArea, counter: CompanyRecordsPort): void {
  ports.set(area, counter);
}

export function clearCompanyRecordsPorts(): void {
  ports.clear();
}

/** Every kind of record these areas keep for the Company, with how many, in the order of COMPANY_RECORD_AREAS. */
export async function companyRecordsElsewhere(companyId: string): Promise<CompanyRecordCount[]> {
  const missing = COMPANY_RECORD_AREAS.filter((area) => !ports.has(area));
  if (missing.length > 0) {
    throw new Error(
      `No company-records port is registered for ${missing.join(", ")}. Call registerBooksModulePorts() (src/routes/books-module-ports.ts) before deleting a Company.`,
    );
  }
  const answers = await Promise.all(COMPANY_RECORD_AREAS.map((area) => ports.get(area)!(companyId)));
  return answers.flat();
}
