/**
 * Books engine (ticket 11). NOT run automatically.
 *
 * For every Company:
 *   1. Creates the default Chart of Accounts and one Ledger Account per Cash &
 *      Bank Account.
 *   2. Links every Expense Category to an expense Ledger Account (a built-in one
 *      when its name means one — "Repairs" → Repairs & Maintenance — otherwise
 *      its own Company-added expense account), and adds the built-in expense
 *      accounts offered as categories (Repairs & Maintenance, Office, Other Expenses).
 *   3. Backfills Expense.expenseDate = createdAt where it is not set.
 *
 * It does NOT set any Books Start Date and posts no Journal Entries: nothing
 * posts until an admin sets the date (Accounting → Books settings).
 *
 * Safe to re-run: every step skips what is already done. Steps 1–2 also run
 * lazily (accounting pages, the Expense Category list, setting the Books Start
 * Date), and the app reads a missing expenseDate as createdAt, so this only
 * brings everything up to date at once. Run `npx prisma db push` first so the
 * new collections (LedgerAccount, JournalEntry, JournalLine, BooksSettings) and
 * their unique indexes exist.
 *
 * Usage (from server/):
 *   npx ts-node -r tsconfig-paths/register scripts/migrate-books-chart-of-accounts.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/migrate-books-chart-of-accounts.ts
 *   (or npm run db:migrate:books[:dry-run])
 */
import "dotenv/config";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";

/** npm on Windows may not forward `--` args, so DRY_RUN=1 works too. */
const dryRun =
  process.argv.includes("--dry-run") ||
  process.env.DRY_RUN === "1" ||
  process.env.DRY_RUN === "true";

const noExpenseDate = { OR: [{ expenseDate: null }, { expenseDate: { isSet: false } }] };
const unlinked = { OR: [{ ledgerAccountId: null }, { ledgerAccountId: { isSet: false } }] };

async function main() {
  const companies = await prisma.company.findMany({ select: { id: true, name: true } });
  console.log(`${dryRun ? "[dry run] " : ""}${companies.length} companies`);

  for (const company of companies) {
    const [ledgerAccounts, unlinkedCategories, undatedExpenses] = await Promise.all([
      prisma.ledgerAccount.count({ where: { companyId: company.id } }),
      prisma.expenseCategory.count({ where: { companyId: company.id, ...unlinked } }),
      prisma.expense.findMany({
        where: { companyId: company.id, ...noExpenseDate },
        select: { id: true, createdAt: true },
      }),
    ]);

    if (dryRun) {
      console.log(
        `${company.name}: ${ledgerAccounts} Ledger Accounts today, ` +
          `${unlinkedCategories} Expense Categories to link, ${undatedExpenses.length} Expenses to date`,
      );
      continue;
    }

    await ensureChartOfAccounts(prisma as unknown as Prisma.TransactionClient, company.id);
    for (const expense of undatedExpenses) {
      await prisma.expense.update({
        where: { id: expense.id },
        data: { expenseDate: expense.createdAt },
      });
    }
    console.log(
      `${company.name}: chart ready, ${unlinkedCategories} categories linked, ${undatedExpenses.length} Expenses dated`,
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
