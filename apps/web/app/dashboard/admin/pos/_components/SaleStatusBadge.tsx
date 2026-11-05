'use client'

import { StatusPill, type PillTone } from '@/components/business-kit'
import type { PosPaymentStatus, PosSaleStatus } from './types'

const PAY_STYLE: Record<PosPaymentStatus, { label: string; tone: PillTone }> = {
  PAID: { label: 'Paid', tone: 'success' },
  PARTIAL_PAID: { label: 'Part paid', tone: 'info' },
  CUSTOMER_ACCOUNT: { label: 'Shop Account', tone: 'warning' },
}

/** Paid / Part paid / Shop Account, or Voided (which wins). */
export function SaleStatusBadge({
  paymentStatus,
  status,
  className,
}: {
  paymentStatus: PosPaymentStatus
  status?: PosSaleStatus | null
  className?: string
}) {
  const s = status === 'VOIDED' ? { label: 'Voided', tone: 'danger' as PillTone } : PAY_STYLE[paymentStatus]
  return (
    <StatusPill tone={s.tone} className={className}>
      {s.label}
    </StatusPill>
  )
}
