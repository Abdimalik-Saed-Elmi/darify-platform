/**
 * One-off backfill after adding Warehouse.kind and retail stock rules.
 * Run from server: npx tsx scripts/backfill-warehouse-kind-and-retail-stock.ts
 *
 * 1. Sets warehouses that are not RETAIL to STORAGE (idempotent).
 * 2. Ensures each branch has one RETAIL warehouse ("Shop floor").
 * 3. Backfills Stock rows: locationKind RETAIL with null/missing warehouseId.
 */
import { PrismaClient, StockLocationKind, WarehouseKind } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  const allWarehouses = await prisma.warehouse.findMany({ select: { id: true, kind: true } })
  for (const w of allWarehouses) {
    if (w.kind !== WarehouseKind.RETAIL) {
      await prisma.warehouse.update({
        where: { id: w.id },
        data: { kind: WarehouseKind.STORAGE },
      })
    }
  }

  const branches = await prisma.branch.findMany({
    where: { isDeleted: false },
    select: { id: true, companyId: true, name: true },
  })

  const retailByBranch = new Map<string, string>()
  for (const b of branches) {
    let retail = await prisma.warehouse.findFirst({
      where: {
        companyId: b.companyId,
        branchId: b.id,
        kind: WarehouseKind.RETAIL,
        isActive: true,
      },
      select: { id: true },
    })
    if (!retail) {
      const created = await prisma.warehouse.create({
        data: {
          name: `Shop floor — ${b.name}`,
          companyId: b.companyId,
          branchId: b.id,
          kind: WarehouseKind.RETAIL,
          sharedAcrossBranches: false,
          isActive: true,
        },
        select: { id: true },
      })
      retail = created
      console.log(`Created RETAIL warehouse for branch ${b.id}: ${retail.id}`)
    }
    retailByBranch.set(b.id, retail.id)
  }

  const orphanStocks = await prisma.stock.findMany({
    where: {
      locationKind: StockLocationKind.RETAIL,
      OR: [{ warehouseId: null }, { warehouseId: { isSet: false } }],
    },
    select: {
      id: true,
      productId: true,
      variantId: true,
      product: { select: { companyId: true } },
      variant: { select: { product: { select: { companyId: true } } } },
    },
  })

  for (const row of orphanStocks) {
    const companyId = row.product?.companyId ?? row.variant?.product?.companyId
    if (!companyId) {
      console.warn(`Skip stock ${row.id}: no company on product`)
      continue
    }
    const branch = await prisma.branch.findFirst({
      where: { companyId, isDeleted: false },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    if (!branch) {
      console.warn(`Skip stock ${row.id}: no branch for company ${companyId}`)
      continue
    }
    const retailId = retailByBranch.get(branch.id)
    if (!retailId) {
      console.warn(`Skip stock ${row.id}: no retail warehouse for branch ${branch.id}`)
      continue
    }
    await prisma.stock.update({
      where: { id: row.id },
      data: { warehouseId: retailId },
    })
    console.log(`Backfilled stock ${row.id} → retail ${retailId}`)
  }

  console.log('Backfill done.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
