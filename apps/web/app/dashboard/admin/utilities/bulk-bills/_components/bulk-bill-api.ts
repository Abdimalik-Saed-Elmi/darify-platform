'use client'

import { useQuery, type QueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import type { UtilityMargin } from '@/lib/utility-margin'

export type UtilityType = 'ELECTRICITY' | 'WATER' | 'WASTE'
export type BulkBillStatus = 'UNPAID' | 'PART_PAID' | 'PAID' | 'CANCELLED'

export const isMetered = (t: string) => t === 'ELECTRICITY' || t === 'WATER'

export type InHouseProvider = {
  id: string
  name: string
  type: UtilityType
  isActive: boolean
  unitLabel: string | null
  ratePerUnit: number | null
  fixedAmount: number | null
  buyingRate: number | null
  supplierId: string | null
  supplier: { id: string; name: string } | null
  assignedBuildingIds: string[]
  sellingRate: number | null
  margin: UtilityMargin | null
}

export type BulkBillContext = {
  enabled: boolean
  providers: InHouseProvider[]
  buildings: { id: string; name: string }[]
}

export type BulkBillRow = {
  id: string
  utilityType: UtilityType
  periodStart: string
  periodEnd: string
  billDate: string
  dueDate: string | null
  usage: number | null
  unitLabel: string | null
  buyingRate: number | null
  suggestedTotal: number | null
  totalAmount: number
  paidAmount: number
  balance: number
  status: BulkBillStatus
  reference: string | null
  notes: string | null
  cancelReason: string | null
  cancelledAt: string | null
  createdAt: string
  overdue: boolean
  utilityCompanyId: string
  buildingId: string
  utilityCompany: { id: string; name: string; type: UtilityType; unitLabel?: string | null }
  building: { id: string; name: string }
  supplier: { id: string; name: string } | null
}

export type BulkBillPayment = {
  id: string
  amount: number
  paidAt: string
  reference: string | null
  notes: string | null
  billBalanceAfter: number
  isCancelled: boolean
  cancelledAt: string | null
  cancelReason: string | null
  account: { id: string; name: string } | null
  paymentMethod: { id: string; name: string } | null
}

export type BulkBillDetail = BulkBillRow & { payments: BulkBillPayment[] }

export type BulkBillList = {
  rows: BulkBillRow[]
  summary: {
    owed: number
    openCount: number
    overdue: number
    overdueCount: number
    paidThisMonth: number
    paymentsThisMonth: number
  }
}

export const BULK_BILL_CONTEXT_KEY = ['bulk-utility-bills', 'context'] as const

/** In-house Utility Providers and Buildings; `enabled` is false when the Company has none. */
export function useBulkBillContext(enabled = true) {
  return useQuery({
    queryKey: BULK_BILL_CONTEXT_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await apiFetch<BulkBillContext>('/api/v1/admin/bulk-utility-bills/context')
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
  })
}

export function useBulkBills(query: string) {
  return useQuery({
    queryKey: ['bulk-utility-bills', 'list', query],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const res = await apiFetch<BulkBillList>(`/api/v1/admin/bulk-utility-bills${query ? `?${query}` : ''}`)
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
  })
}

export function useBulkBill(id: string | null) {
  return useQuery({
    queryKey: ['bulk-utility-bills', 'detail', id],
    enabled: !!id,
    queryFn: async () => {
      const res = await apiFetch<BulkBillDetail>(`/api/v1/admin/bulk-utility-bills/${id}`)
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
  })
}

/** After any bill or payment change: lists, detail, cash balances and the books. */
export async function invalidateBulkBills(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['bulk-utility-bills', 'list'] }),
    queryClient.invalidateQueries({ queryKey: ['bulk-utility-bills', 'detail'] }),
    queryClient.invalidateQueries({ queryKey: ['cash-and-bank-accounts'] }),
    queryClient.invalidateQueries({ queryKey: ['reports', 'utility-profit'] }),
  ])
}

export const UTILITY_LABEL: Record<UtilityType, string> = {
  ELECTRICITY: 'Electricity',
  WATER: 'Water',
  WASTE: 'Waste',
}

export const STATUS_LABEL: Record<BulkBillStatus, string> = {
  UNPAID: 'Unpaid',
  PART_PAID: 'Part paid',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
}

/** "YYYY-MM-DD" of a stored date-only value (kept as UTC midnight / noon). */
export const dayOf = (iso: string) => iso.slice(0, 10)

/** Bill periods are calendar days: format them in UTC so no time zone shifts a day. */
export const fmtDay = (iso: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) =>
  new Date(`${dayOf(iso)}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' })

/** "Sep 2026" for a whole month, otherwise "Sep 1 – Sep 15, 2026". */
export function periodText(startIso: string, endIso: string) {
  const s = new Date(`${dayOf(startIso)}T12:00:00Z`)
  const e = new Date(`${dayOf(endIso)}T12:00:00Z`)
  const lastDay = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0)).getUTCDate()
  if (
    s.getUTCDate() === 1 &&
    e.getUTCFullYear() === s.getUTCFullYear() &&
    e.getUTCMonth() === s.getUTCMonth() &&
    e.getUTCDate() === lastDay
  ) {
    return s.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
  }
  return `${fmtDay(startIso, { month: 'short', day: 'numeric' })} – ${fmtDay(endIso)}`
}

/** The previous calendar month as YYYY-MM-DD bounds (what a new bill usually covers). */
export function previousMonthBounds(now = new Date()) {
  const y = now.getFullYear()
  const m = now.getMonth()
  const start = new Date(Date.UTC(y, m - 1, 1))
  const end = new Date(Date.UTC(y, m, 0))
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }
}

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
