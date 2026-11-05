'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Layers, Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidateStockItemCaches, stockItemApiBase, type StockItemKind } from './stock-item-api'
import { formatMoney } from '@/lib/money'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormDialogContent } from '@/components/business-kit'
import { isExpiringSoon } from './StockStatusBadges'
import { StockAdjustmentDialog } from './StockAdjustmentDialog'
import type { StockBatchRow, StockSummary } from './types'

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

/** A Supply's or Shop Product's Stock Batches, oldest first: what each lot cost and how much is left. */
export function StockBatchesSection({
  itemId,
  kind = 'SUPPLY',
  stock,
  unitName,
}: {
  itemId: string
  kind?: StockItemKind
  stock: StockSummary
  unitName?: string
}) {
  const [costing, setCosting] = useState<StockBatchRow | null>(null)
  const [adjusting, setAdjusting] = useState<StockBatchRow | null>(null)
  const batches = stock.batches

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <div>
          <h2 className="font-sans text-[15px] font-semibold tracking-tight text-slate-900">Stock Batches</h2>
          <p className="mt-1 text-sm text-slate-600">
            Each Opening Stock or Stock In, at its own cost. Stock is{' '}
            {kind === 'SHOP_PRODUCT' ? 'sold' : 'used'} oldest batch first.
            Damaged, expired or missing stock, or a lower value, is a Stock Adjustment.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Stock value</p>
          <p className="text-lg font-black tabular-nums text-slate-900">{formatMoney(stock.value)}</p>
        </div>
      </div>
      {stock.costMissingQuantity > 0 ? (
        <div className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-6 py-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {stock.costMissingQuantity} {unitName ?? ''} sit in a batch whose cost is missing, so they
          are not in the stock value. Set the batch cost below.
        </div>
      ) : null}
      {batches.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <Layers className="h-8 w-8 text-slate-300" />
          <p className="text-sm text-slate-500">No Stock Batches yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                <th className="h-9 px-5 py-2">Date</th>
                <th className="h-9 px-5 py-2">Batch</th>
                <th className="h-9 px-5 py-2">Supplier</th>
                <th className="h-9 px-5 py-2">Expires</th>
                <th className="h-9 px-5 py-2 text-right">Cost per unit</th>
                <th className="h-9 px-5 py-2 text-right">Qty received</th>
                <th className="h-9 px-5 py-2 text-right">Qty left</th>
                <th className="h-9 px-5 py-2 text-right">Value</th>
                <th className="h-9 px-5 py-2 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((batch) => (
                <tr
                  key={batch.id}
                  className={`hover:bg-slate-50/60 ${batch.quantityLeft <= 0 ? 'text-slate-400' : ''}`}
                >
                  <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                    {formatDate(batch.receivedAt)}
                  </td>
                  <td className="px-5 py-3">
                    <span className="text-slate-700">
                      {batch.source === 'OPENING' ? 'Opening stock' : 'Stock In'}
                    </span>
                    {batch.reference ? (
                      <span className="ml-2 font-mono text-xs text-slate-500">{batch.reference}</span>
                    ) : null}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{batch.supplierName || '—'}</td>
                  <td className="whitespace-nowrap px-5 py-3">
                    {batch.expiresAt ? (
                      <span
                        className={
                          batch.quantityLeft > 0 && isExpiringSoon(batch.expiresAt)
                            ? 'font-medium text-orange-700'
                            : 'text-slate-600'
                        }
                      >
                        {formatDate(batch.expiresAt)}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {batch.costMissing ? (
                      <span className="inline-flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className="border-amber-300 bg-amber-50 text-amber-800"
                        >
                          Cost missing
                        </Badge>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-full px-3 text-xs"
                          onClick={() => setCosting(batch)}
                        >
                          Set cost
                        </Button>
                      </span>
                    ) : (
                      formatMoney(batch.costPerUnit, undefined, {
                        decimals: Number.isInteger(Math.round(batch.costPerUnit * 1e4) / 100) ? 2 : 4,
                      })
                    )}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {batch.quantityReceived}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums">
                    {batch.quantityLeft}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {batch.costMissing ? '—' : formatMoney(batch.quantityLeft * batch.costPerUnit)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {batch.quantityLeft > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full px-3 text-xs"
                        onClick={() => setAdjusting(batch)}
                      >
                        Adjust
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <StockAdjustmentDialog
        itemId={itemId}
        kind={kind}
        batch={adjusting}
        unitName={unitName}
        onClose={() => setAdjusting(null)}
      />
      <SetBatchCostDialog
        itemId={itemId}
        kind={kind}
        batch={costing}
        unitName={unitName}
        onClose={() => setCosting(null)}
      />
    </section>
  )
}

export function SetBatchCostDialog({
  itemId,
  kind,
  batch,
  unitName,
  onClose,
}: {
  itemId: string
  kind: StockItemKind
  batch: StockBatchRow | null
  unitName?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [cost, setCost] = useState('')

  const mutation = useMutation({
    mutationFn: async () => {
      const value = parseFloat(cost)
      if (Number.isNaN(value) || value < 0) throw new Error('Enter a cost of zero or more')
      const res = await apiFetch(
        `${stockItemApiBase(kind, itemId)}/batches/${batch!.id}/cost`,
        { method: 'PATCH', body: JSON.stringify({ costPerUnit: value }) },
      )
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to set the cost')
      return res
    },
    onSuccess: async () => {
      adminToast({ title: 'Batch cost set' })
      await invalidateStockItemCaches(queryClient, kind, itemId)
      setCost('')
      onClose()
    },
    onError: (e: Error) =>
      adminToast({ title: 'Error', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={!!batch} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set batch cost</DialogTitle>
          <DialogDescription>
            This opening batch existed before costs were tracked. Enter what one{' '}
            {unitName ?? 'unit'} cost. It can be set only once.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="batch-cost" required>
              Cost per unit
            </Label>
            <Input
              id="batch-cost"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="rounded-xl tabular-nums"
              autoFocus
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save cost
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
