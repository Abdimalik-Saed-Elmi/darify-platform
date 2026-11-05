'use client'

import { useEffect, useState } from 'react'
import { DetailDialog, dateTime } from '@/components/business-kit'
import { tenantDisplayName } from '@/lib/tenant-display'
import { useShopSale } from './shop-data'
import { SaleDetailPanel } from './SaleDetailView'
import { SaleStatusBadge } from './SaleStatusBadge'
import { isSaleVoided } from './types'

/** Centered detail dialog for one sale, opened from the Sales list or a Shop Account (`?sale=<id>`). */
export function SaleDetailDialog({ saleId, onClose }: { saleId: string | null; onClose: () => void }) {
  // Keep showing the last sale while the dialog animates out.
  const [shownId, setShownId] = useState<string | null>(saleId)
  useEffect(() => {
    if (saleId) setShownId(saleId)
  }, [saleId])
  const { data: sale, error } = useShopSale(shownId)
  const ready = !!sale && sale.id === shownId

  return (
    <DetailDialog
      open={!!saleId}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      a11yTitle={ready ? `Sale ${sale.saleNumber}` : 'Sale'}
      loading={!ready && !error}
      error={error}
      size="lg"
      eyebrow={
        ready ? (
          <>
            <SaleStatusBadge paymentStatus={sale.paymentStatus} status={sale.status} />
            {isSaleVoided(sale) ? <SaleStatusBadge paymentStatus={sale.paymentStatus} /> : null}
          </>
        ) : undefined
      }
      title={ready ? <span className="font-mono">{sale.saleNumber}</span> : undefined}
      subtitle={ready ? `${dateTime(sale.soldAt)} · ${tenantDisplayName(sale.tenant)}` : undefined}
    >
      {ready ? <SaleDetailPanel sale={sale} onRemoved={onClose} /> : null}
    </DetailDialog>
  )
}
