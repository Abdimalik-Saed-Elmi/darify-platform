'use client'

import { useEffect, useState } from 'react'
import { DetailDialog } from '@/components/business-kit'
import { useSupply } from './inventory-data'
import { useSupplyActions } from './SupplyActions'
import { StockStatusBadges, SupplyDetailPanel, SupplyMeta } from './SupplyDetailPanel'

/** The centered detail dialog for one Supply on the list page (`?item=<id>`). */
export function SupplyDetailDialog() {
  const { viewing, closeView, setViewTab } = useSupplyActions()
  // Keep showing the last item while the dialog animates out.
  const [itemId, setItemId] = useState<string | null>(null)
  useEffect(() => {
    if (viewing) setItemId(viewing.itemId)
  }, [viewing])

  const { data: item, error } = useSupply(itemId)
  const ready = !!item && item.id === itemId

  return (
    <DetailDialog
      open={!!viewing}
      onOpenChange={(o) => (!o ? closeView() : undefined)}
      a11yTitle={ready ? item.name : 'Supply'}
      loading={!ready && !error}
      error={error}
      size="xl"
      eyebrow={ready && item.stockStatus?.badges.length ? <StockStatusBadges status={item.stockStatus} /> : undefined}
      title={ready ? item.name : undefined}
      subtitle={ready ? <SupplyMeta item={item} /> : undefined}
    >
      {ready ? (
        <SupplyDetailPanel item={item} variant="dialog" tab={viewing?.tab} onTabChange={setViewTab} />
      ) : null}
    </DetailDialog>
  )
}
