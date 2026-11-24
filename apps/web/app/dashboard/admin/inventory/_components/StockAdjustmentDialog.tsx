'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidateStockItemCaches, stockItemApiBase, type StockItemKind } from './stock-item-api'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormDialogContent } from '@/components/business-kit'
import {
  STOCK_ADJUSTMENT_REASON_LABELS,
  type StockAdjustmentKind,
  type StockAdjustmentReason,
  type StockBatchRow,
} from './types'

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const LOSS_REASONS: StockAdjustmentReason[] = ['DAMAGED', 'EXPIRED', 'MISSING', 'OTHER']
const WRITE_DOWN_REASONS: StockAdjustmentReason[] = ['DAMAGED', 'EXPIRED', 'OTHER']

/**
 * A Stock Adjustment of one batch (Building Managers and admins): stock lost
 * (damaged, expired, missing, other) or a write-down of its cost (never up).
 * The value lost is recorded as an expense in the books.
 */
export function StockAdjustmentDialog({
  itemId,
  kind: itemKind = 'SUPPLY',
  batch,
  unitName,
  onClose,
}: {
  itemId: string
  kind?: StockItemKind
  batch: StockBatchRow | null
  unitName?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<StockAdjustmentKind>('QUANTITY_LOSS')
  const [quantity, setQuantity] = useState('')
  const [newCost, setNewCost] = useState('')
  const [reason, setReason] = useState<StockAdjustmentReason | ''>('')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!batch) return
    setKind('QUANTITY_LOSS')
    setQuantity('')
    setNewCost('')
    setReason('')
    setNote('')
  }, [batch])

  const canWriteDown = !!batch && !batch.costMissing
  const reasons = kind === 'QUANTITY_LOSS' ? LOSS_REASONS : WRITE_DOWN_REASONS
  useEffect(() => {
    if (reason && !reasons.includes(reason)) setReason('')
  }, [kind, reason, reasons])

  const qty = parseFloat(quantity)
  const cost = parseFloat(newCost)
  const valueLost = !batch
    ? null
    : kind === 'QUANTITY_LOSS'
      ? Number.isNaN(qty) || batch.costMissing
        ? null
        : qty * batch.costPerUnit
      : Number.isNaN(cost)
        ? null
        : batch.quantityLeft * (batch.costPerUnit - cost)

  const mutation = useMutation({
    mutationFn: async () => {
      if (!batch) throw new Error('Choose a batch')
      if (!reason) throw new Error('Choose a reason')
      if (reason === 'OTHER' && !note.trim()) throw new Error('Add a note to explain the reason')
      if (kind === 'QUANTITY_LOSS') {
        if (Number.isNaN(qty) || qty <= 0) throw new Error('Quantity lost must be greater than zero')
        if (qty > batch.quantityLeft) throw new Error(`This batch has only ${batch.quantityLeft} left`)
      } else {
        if (Number.isNaN(cost) || cost < 0) throw new Error('Enter a new cost of zero or more')
        if (cost >= batch.costPerUnit) {
          throw new Error('The new cost must be lower than the batch cost')
        }
      }
      const res = await apiFetch(`${stockItemApiBase(itemKind, itemId)}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          batchId: batch.id,
          kind,
          quantity: kind === 'QUANTITY_LOSS' ? qty : undefined,
          newCostPerUnit: kind === 'COST_WRITE_DOWN' ? cost : undefined,
          reason,
          note: note.trim() || null,
        }),
      })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to adjust stock')
      return res
    },
    onSuccess: async () => {
      adminToast({ title: 'Stock Adjustment recorded' })
      await invalidateStockItemCaches(queryClient, itemKind, itemId)
      onClose()
    },
    onError: (e: Error) =>
      adminToast({ title: 'Error', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={!!batch} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Stock Adjustment</DialogTitle>
          <DialogDescription>
            {batch
              ? `${batch.source === 'OPENING' ? 'Opening stock' : 'Stock In'} of ${formatDate(batch.receivedAt)} · ${batch.quantityLeft} ${unitName ?? ''} left${batch.costMissing ? ' · cost missing' : ` at ${formatMoney(batch.costPerUnit)}`}`
              : null}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            {(
              [
                ['QUANTITY_LOSS', 'Stock lost'],
                ['COST_WRITE_DOWN', 'Write down cost'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={value === 'COST_WRITE_DOWN' && !canWriteDown}
                onClick={() => setKind(value)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
                  kind === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {!canWriteDown ? (
            <p className="text-xs text-amber-700">Set this batch&apos;s cost before writing it down.</p>
          ) : null}

          {kind === 'QUANTITY_LOSS' ? (
            <div className="space-y-2">
              <Label htmlFor="adj-qty" required>
                Quantity lost{unitName ? ` (${unitName})` : ''}
              </Label>
              <Input
                id="adj-qty"
                type="number"
                inputMode="decimal"
                min={0.0001}
                max={batch?.quantityLeft}
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
                required
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="adj-cost" required>
                New cost per unit
              </Label>
              <Input
                id="adj-cost"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={newCost}
                onChange={(e) => setNewCost(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
                required
              />
              <p className="text-xs text-slate-500">
                Lower than {batch ? formatMoney(batch.costPerUnit) : 'the batch cost'}. Applies to
                the {batch?.quantityLeft} {unitName ?? ''} left.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label required>Reason</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as StockAdjustmentReason)}>
              <SelectTrigger className="rounded-xl">
                <SelectValue placeholder="Choose a reason" />
              </SelectTrigger>
              <SelectContent>
                {reasons.map((r) => (
                  <SelectItem key={r} value={r}>
                    {STOCK_ADJUSTMENT_REASON_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="adj-note" required={reason === 'OTHER'}>
              Note
            </Label>
            <Textarea
              id="adj-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none rounded-xl"
              placeholder="What happened?"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Value lost</span>
            <span className="font-mono font-semibold tabular-nums text-rose-700">
              {valueLost != null && valueLost > 0
                ? formatMoney(Math.round(valueLost * 100) / 100)
                : batch?.costMissing && kind === 'QUANTITY_LOSS'
                  ? 'Cost missing'
                  : '—'}
            </span>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Record adjustment
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
