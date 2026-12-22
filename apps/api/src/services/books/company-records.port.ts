import prisma from "@/lib/prisma";
import { registerCompanyRecordsPort } from "@/areas/platform/ports/company-records";

/**
 * THE BOOKS' ANSWER to "what still names this Company?" (src/areas/platform/ports/company-records.ts). Platform may
 * not read the books; the books may read platform, so they answer it. Every Book's rows count, an Association's too.
 */
export function registerBooksCompanyRecordsPort(): void {
  registerCompanyRecordsPort("books", async (companyId) => {
    const byCompany = { where: { companyId } };
    const [settings, accounts, entries, lines] = await Promise.all([
      prisma.booksSettings.count(byCompany),
      prisma.ledgerAccount.count(byCompany),
      prisma.journalEntry.count(byCompany),
      prisma.journalLine.count(byCompany),
    ]);
    return [
      { label: "books setting", count: settings },
      { label: "ledger account", count: accounts },
      { label: "journal entry", count: entries },
      { label: "journal line", count: lines },
    ];
  });
}
