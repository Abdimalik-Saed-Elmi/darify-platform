/**
 * The Company's country, handed to core by the composition root (brief 17). Core may not read the
 * Company (platform owns it, ADR-019; src/architecture/areas.ts), so the reader is registered once at
 * start-up (src/routes/admin/building/Building.Routes.ts wires platform's readCompanyCountry), as the
 * unit handover's Company time zone is handed in. Unregistered, the Company has no country here and
 * the default is Somalia (R10-C3).
 */
export type CompanyCountryReader = (companyId: string) => Promise<string | null | undefined>;

let reader: CompanyCountryReader | null = null;

/** Idempotent; the last one registered wins. */
export function registerCompanyCountryReader(r: CompanyCountryReader | null): void {
  reader = r;
}

/** The Company's country as recorded, or null when none is set (or no reader is registered). */
export async function companyCountryOf(companyId: string): Promise<string | null> {
  const country = reader ? await reader(companyId) : null;
  return typeof country === "string" && country.trim() ? country.trim() : null;
}
