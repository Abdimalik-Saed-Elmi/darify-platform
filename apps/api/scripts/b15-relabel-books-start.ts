/**
 * Brief 15 A, the Books Start Date re-label (round 10 R10-G4(a), R10-R11(a)). Rewrites a Books
 * Start Date stored by earlier code at the Company zone's midnight (21:00Z the day before, for
 * Mogadishu) as its date label (UTC midnight of the day), with one AuditLog line per row in the same
 * transaction. The moment the books open does not move. Idempotent: a row that is already a label is
 * left alone. A row that is neither is reported and left alone. Dormant for real data until T-IMPORT
 * or T-UPGRADE (ADR-049); run on the golden master's saved seed through scripts/b15-tz-hook.ts.
 *
 * Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/b15-relabel-books-start.ts [--dry-run]   (or DRY_RUN=1)
 */
import "dotenv/config";
import { relabelBooksStartDates, type RelabelDb } from "../src/services/books/books-start-relabel";

/** GM_BEFORE_EXERCISE hook form: fails the run if a row cannot be read. */
export default async function hook(client: unknown): Promise<void> {
  const out = await relabelBooksStartDates(client as RelabelDb, { dryRun: false, log: (m) => console.log(`    ${m}`) });
  if (out.unreadable.length) throw new Error(`${out.unreadable.length} Books Start Date(s) are not a midnight in their Company's zone`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("../src/lib/prisma")).default;
    try {
      const out = await relabelBooksStartDates(prisma as unknown as RelabelDb, { dryRun, log: console.log });
      if (out.unreadable.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
