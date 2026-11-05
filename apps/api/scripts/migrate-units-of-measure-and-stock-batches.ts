/**
 * Units of Measure + Stock Batches migration (ticket 03). NOT run automatically.
 *
 * For every Company:
 *   1. Seeds the default Units of Measure it lacks (piece, box, pack, kg, …).
 *   2. Maps each Shop Product's old free-text unit onto the list (creating a
 *      unit when nothing matches) and gives Supplies with no unit "piece".
 *   3. Opens each existing Supply's stock as one opening Stock Batch at its
 *      current quantity, flagged "cost missing" (the cost can then be set once
 *      on the Supply's page).
 *
 * Safe to re-run: every step skips what is already done. The app does the same
 * lazily (first read of a Company's Supplies / Shop Products / Units of
 * Measure, and first view or stock movement of a Supply), so this only brings
 * everything up to date at once. Run `npx prisma db push` first so the new
 * collections and indexes exist.
 *
 * Usage (from server/):
 *   npx ts-node -r tsconfig-paths/register scripts/migrate-units-of-measure-and-stock-batches.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/migrate-units-of-measure-and-stock-batches.ts
 *   (or npm run db:migrate:stock-batches[:dry-run])
 */
import "dotenv/config";
import prisma from "@/lib/prisma";
import { ensureStockOpened, withStockTransaction } from "@/services/stock/stock.service";
import {
  mapLegacyItemUnits,
  seedUnitsOfMeasure,
} from "@/services/stock/units-of-measure.service";
import { missingDefaultUnits } from "@/services/stock/units-of-measure-rules";

/** npm on Windows may not forward `--` args, so DRY_RUN=1 works too. */
const dryRun =
  process.argv.includes("--dry-run") ||
  process.env.DRY_RUN === "1" ||
  process.env.DRY_RUN === "true";

const unopened = { OR: [{ stockOpenedAt: null }, { stockOpenedAt: { isSet: false } }] };
const noBaseUnit = { OR: [{ baseUnitId: null }, { baseUnitId: { isSet: false } }] };

async function main() {
  const companies = await prisma.company.findMany({ select: { id: true, name: true } });
  console.log(`${dryRun ? "[dry run] " : ""}${companies.length} companies`);

  for (const company of companies) {
    const units = await prisma.unitOfMeasure.findMany({
      where: { companyId: company.id },
      select: { name: true },
    });
    const supplies = await prisma.inventoryItem.findMany({
      where: { companyId: company.id, ...unopened },
      select: { id: true, quantityOnHand: true },
    });

    if (dryRun) {
      const [products, unitlessSupplies] = await Promise.all([
        prisma.saleProduct.count({ where: { companyId: company.id, ...noBaseUnit } }),
        prisma.inventoryItem.count({ where: { companyId: company.id, ...noBaseUnit } }),
      ]);
      console.log(
        `${company.name}: ${missingDefaultUnits(units).length} units to seed, ` +
          `${products} Shop Products and ${unitlessSupplies} Supplies to map, ` +
          `${supplies.length} Supplies to open (${supplies.filter((s) => s.quantityOnHand > 0).length} with stock)`,
      );
      continue;
    }

    const seeded = await seedUnitsOfMeasure(prisma, company.id);
    const mapped = await mapLegacyItemUnits(prisma, company.id);
    for (const supply of supplies) {
      await withStockTransaction((tx) =>
        ensureStockOpened(tx, { companyId: company.id, kind: "SUPPLY", itemId: supply.id }),
      );
    }
    console.log(
      `${company.name}: seeded ${seeded} units, created ${mapped.unitsCreated} from Shop units, ` +
        `mapped ${mapped.shopProducts} Shop Products and ${mapped.supplies} Supplies, ` +
        `opened ${supplies.length} Supplies`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
