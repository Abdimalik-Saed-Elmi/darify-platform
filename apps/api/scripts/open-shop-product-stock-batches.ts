/**
 * Shop Products onto Stock Batches (ticket 07). NOT run automatically.
 *
 * For every Company:
 *   1. Opens each existing Shop Product's stock as one opening Stock Batch at
 *      its current quantity — at its stored unit cost when it has one,
 *      otherwise flagged "cost missing" (the cost can then be set once on the
 *      product's page).
 *   2. Creates the Company's sale-number counter, carrying on after its
 *      existing sales.
 *
 * Safe to re-run: every step skips what is already done. The app does the same
 * lazily (first view, sale, Stock In or Stock Adjustment of a Shop Product, the
 * Stock valuation report, and the first sale of a Company), so this only brings
 * everything up to date at once. Run `npx prisma db push` first so the new
 * collections and indexes exist.
 *
 * Usage (from server/):
 *   npx ts-node -r tsconfig-paths/register scripts/open-shop-product-stock-batches.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/open-shop-product-stock-batches.ts
 *   (or npm run db:migrate:shop-stock-batches[:dry-run])
 */
import "dotenv/config";
import prisma from "@/lib/prisma";
import { ensureStockOpened, withStockTransaction } from "@/services/stock/stock.service";
import { ensureSaleCounter } from "@/services/shop/sale-number.service";

/** npm on Windows may not forward `--` args, so DRY_RUN=1 works too. */
const dryRun =
  process.argv.includes("--dry-run") ||
  process.env.DRY_RUN === "1" ||
  process.env.DRY_RUN === "true";

const unopened = { OR: [{ stockOpenedAt: null }, { stockOpenedAt: { isSet: false } }] };

async function main() {
  const companies = await prisma.company.findMany({ select: { id: true, name: true } });
  console.log(`${dryRun ? "[dry run] " : ""}${companies.length} companies`);

  for (const company of companies) {
    const products = await prisma.saleProduct.findMany({
      where: { companyId: company.id, ...unopened },
      select: { id: true, quantityOnHand: true, unitCost: true },
    });
    const hasCounter = !!(await prisma.posSaleCounter.findFirst({
      where: { companyId: company.id },
      select: { id: true },
    }));

    if (dryRun) {
      const withStock = products.filter((p) => p.quantityOnHand > 0);
      console.log(
        `${company.name}: ${products.length} Shop Products to open ` +
          `(${withStock.length} with stock, ${withStock.filter((p) => p.unitCost == null).length} without a cost), ` +
          `${hasCounter ? "sale counter exists" : "sale counter to create"}`,
      );
      continue;
    }

    for (const product of products) {
      await withStockTransaction((tx) =>
        ensureStockOpened(tx, { companyId: company.id, kind: "SHOP_PRODUCT", itemId: product.id }),
      );
    }
    await ensureSaleCounter(prisma, company.id);
    console.log(`${company.name}: opened ${products.length} Shop Products, sale counter ready`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
