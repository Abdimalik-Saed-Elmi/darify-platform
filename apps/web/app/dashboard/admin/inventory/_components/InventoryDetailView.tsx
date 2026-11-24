'use client'

import { Card, PageHeader } from '@/components/business-kit'
import { StockStatusBadges, SupplyDetailPanel, SupplyMeta } from './SupplyDetailPanel'
import type { InventoryItemDetail } from './types'

/** The full-page view of one Supply (/inventory/[itemId]); same content as the list's detail dialog. */
export function InventoryDetailView({ item }: { item: InventoryItemDetail }) {
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: 'Supplies', href: '/dashboard/admin/inventory' }, { label: item.name }]}
        title={item.name}
        meta={<StockStatusBadges status={item.stockStatus} />}
        description={<SupplyMeta item={item} />}
      />
      <Card className="p-4 sm:p-5">
        <SupplyDetailPanel item={item} variant="page" />
      </Card>
    </div>
  )
}
