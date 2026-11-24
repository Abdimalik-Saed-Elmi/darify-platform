'use client'

import { AlertTriangle, CircleSlash, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { StockBadge, StockStatus } from './types'

const BADGE: Record<StockBadge, { label: string; className: string; icon: typeof AlertTriangle }> = {
  LOW: { label: 'Low', className: 'border-amber-200 bg-amber-50 text-amber-800', icon: AlertTriangle },
  OUT: { label: 'Out', className: 'border-rose-200 bg-rose-50 text-rose-700', icon: CircleSlash },
  EXPIRING_SOON: {
    label: 'Expiring soon',
    className: 'border-orange-200 bg-orange-50 text-orange-800',
    icon: Clock,
  },
}

/** Mirrors EXPIRING_SOON_WINDOW_DAYS in server/src/services/stock/stock-rules.ts. */
export const EXPIRING_SOON_WINDOW_DAYS = 30

/** A batch expiring within the window (or already expired), for highlighting rows. */
export function isExpiringSoon(expiresAt: string, now = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime() + EXPIRING_SOON_WINDOW_DAYS * 86_400_000
}

export const STOCK_STATUS_FILTER_OPTIONS: { value: StockBadge; label: string }[] = [
  { value: 'LOW', label: 'Low' },
  { value: 'OUT', label: 'Out' },
  { value: 'EXPIRING_SOON', label: 'Expiring soon' },
]

/** Low / Out / Expiring soon badges for a Supply (and, from ticket 07, a Shop Product). */
export function StockStatusBadges({ status }: { status?: StockStatus | null }) {
  if (!status?.badges.length) return null
  return (
    <>
      {status.badges.map((b) => {
        const { label, className, icon: Icon } = BADGE[b]
        const title =
          b === 'EXPIRING_SOON' && status.nextExpiryAt
            ? `${status.expiringQuantity} expire by ${new Date(status.nextExpiryAt).toLocaleDateString()}`
            : undefined
        return (
          <Badge key={b} variant="outline" className={`rounded-full px-2 py-0 text-[11px] font-medium leading-5 ${className}`} title={title}>
            <Icon className="mr-1 h-3 w-3" />
            {label}
          </Badge>
        )
      })}
    </>
  )
}
