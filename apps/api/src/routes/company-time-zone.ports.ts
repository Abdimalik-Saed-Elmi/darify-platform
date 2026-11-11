import type { CompanyTimeZonePorts } from "@/areas/platform/company-time-zone";
import { companyHasJournalEntries } from "@/services/books/books.service";

/**
 * Composition root for the Company time zone lock (Brief 15 A; R10-R9(a)). Platform owns the zone
 * and its write rule but may not read books, so the "has the Company posted anything" reader comes
 * from books here, where the areas meet (CODE_UNCHECKED_GLOBS "src/routes/**"). Both write paths,
 * platform staff's Company update and the company admin's profile, are built with these ports.
 */
export const COMPANY_TIME_ZONE_PORTS: CompanyTimeZonePorts = {
  hasPostings: companyHasJournalEntries,
};
