'use client'

import { useQuery } from '@tanstack/react-query'
import { History, Loader2, User } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import { formatMoney } from '@/lib/money'
import { Badge } from '@/components/ui/badge'
import {
  STOCK_ADJUSTMENT_REASON_LABELS,
  type StockAdjustmentReason,
  type StockHistoryRow,
  type StockHistoryType,
} from './types'
import { stockHistoryQueryKey, stockItemApiBase, type StockItemKind } from './stock-item-api'

export const TYPE_LABEL: Record<StockHistoryType, string> = {
  OPENING: 'Opening stock',
  STOCK_IN: 'Stock In',
  USE: 'Used',
  SALE: 'Sold',
  SALE_VOID: 'Sale voided',
  LOSS: 'Stock lost',
  WRITE_DOWN: 'Cost written down',
  OUT: 'Out',
}

export const TYPE_CLASS: Record<StockHistoryType, string> = {
  OPENING: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  STOCK_IN: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  USE: 'border-slate-200 bg-slate-50 text-slate-700',
  SALE: 'border-slate-200 bg-slate-50 text-slate-700',
  SALE_VOID: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  LOSS: 'border-rose-200 bg-rose-50 text-rose-800',
  WRITE_DOWN: 'border-amber-200 bg-amber-50 text-amber-800',
  OUT: 'border-slate-200 bg-slate-50 text-slate-700',
}

const reasonLabel = (r?: string | null) =>
  r && r in STOCK_ADJUSTMENT_REASON_LABELS
    ? STOCK_ADJUSTMENT_REASON_LABELS[r as StockAdjustmentReason]
    : r

export function historyDetails(row: StockHistoryRow): string {
  switch (row.type) {
    case 'OPENING':
    case 'STOCK_IN':
      return row.reference ?? ''
    case 'USE':
      return [
        row.maintenanceRequest?.title,
        row.unit ? `Unit ${row.unit.unitNumber}` : null,
        row.chargedToOwner ? 'Charged to Owner' : null,
        row.reason,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'SALE':
    case 'SALE_VOID':
      return row.sale ? `Sale ${row.sale.saleNumber}` : ''
    case 'LOSS':
      return [reasonLabel(row.reason), row.note].filter(Boolean).join(' · ')
    case 'WRITE_DOWN':
      return [
        row.costPerUnit != null && row.newCostPerUnit != null
          ? `${formatMoney(row.costPerUnit)} → ${formatMoney(row.newCostPerUnit)} each`
          : null,
        reasonLabel(row.reason),
        row.note,
      ]
        .filter(Boolean)
        .join(' · ')
    default:
      return ''
  }
}

/** The History tab of a Supply or Shop Product: every Stock In, use or sale and Stock Adjustment, newest first, with who. */
export function StockHistorySection({
  itemId,
  kind = 'SUPPLY',
  unitName,
}: {
  itemId: string
  kind?: StockItemKind
  unitName?: string
}) {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: stockHistoryQueryKey(kind, itemId),
    queryFn: async () => {
      const res = await apiFetch<{ rows: StockHistoryRow[] }>(
        `${stockItemApiBase(kind, itemId)}/history`,
      )
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load history')
      return res.data?.rows ?? []
    },
  })

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)]">
      <div className="border-b border-slate-100 px-6 py-4">
        <h2 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900">History</h2>
        <p className="mt-1 text-sm text-slate-600">
          Every Stock In, {kind === 'SHOP_PRODUCT' ? 'sale' : 'use'} and Stock Adjustment, newest first.
        </p>
      </div>
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : error ? (
        <p className="px-6 py-6 text-sm text-red-600">{(error as Error).message}</p>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
          <History className="h-8 w-8 text-slate-300" />
          <p className="text-sm text-slate-500">Nothing recorded yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                <th className="h-9 px-5 py-2">Date</th>
                <th className="h-9 px-5 py-2">What</th>
                <th className="h-9 px-5 py-2 text-right">Quantity</th>
                <th className="h-9 px-5 py-2 text-right">Cost / value</th>
                <th className="h-9 px-5 py-2">Details</th>
                <th className="h-9 px-5 py-2">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                    {new Date(row.at).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="px-5 py-3">
                    <Badge variant="outline" className={TYPE_CLASS[row.type]}>
                      {TYPE_LABEL[row.type]}
                    </Badge>
                  </td>
                  <td
                    className={`px-5 py-3 text-right font-semibold tabular-nums ${row.quantityChange > 0 ? 'text-emerald-700' : row.quantityChange < 0 ? 'text-rose-700' : 'text-slate-400'}`}
                  >
                    {row.quantityChange > 0 ? '+' : row.quantityChange < 0 ? '−' : ''}
                    {row.quantityChange === 0 ? '—' : Math.abs(row.quantityChange)}
                    {row.quantityChange !== 0 && unitName ? (
                      <span className="ml-1 text-xs font-normal text-slate-500">{unitName}</span>
                    ) : null}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-slate-800">
                    {row.value != null ? formatMoney(row.value) : '—'}
                    {row.costMissing ? (
                      <span className="ml-1 text-xs font-sans text-amber-700">cost missing</span>
                    ) : null}
                  </td>
                  <td className="px-5 py-3 text-slate-600">
                    {historyDetails(row) || '—'}
                    {row.batches && row.batches.length > 1 ? (
                      <span className="block text-xs text-slate-500">
                        {row.batches
                          .map((b) => `${b.quantity} at ${formatMoney(b.costPerUnit)}`)
                          .join(' + ')}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-5 py-3">
                    {row.user ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-700">
                        <User className="h-3.5 w-3.5 text-slate-400" />
                        {row.user.name ?? 'Unknown user'}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
