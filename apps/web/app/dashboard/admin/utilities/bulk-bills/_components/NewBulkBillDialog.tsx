'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Droplets, Loader2, RotateCcw, Trash2, Zap } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { formatRate } from '@/lib/utility-margin'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SupplierSelect } from '@/app/dashboard/admin/_components/SupplierSelect'
import {
  FormDialogContent,
  cents,
  fieldCls,
  money,
} from '@/components/business-kit'
import {
  invalidateBulkBills,
  isMetered,
  previousMonthBounds,
  todayIso,
  UTILITY_LABEL,
  type BulkBillContext,
  type BulkBillRow,
  type UtilityType,
} from './bulk-bill-api'
import { DateInput } from "@/components/ui/date-input"

export const UTILITY_ICON: Record<UtilityType, typeof Zap> = { ELECTRICITY: Zap, WATER: Droplets, WASTE: Trash2 }
export const UTILITY_TINT: Record<UtilityType, string> = {
  ELECTRICITY: 'bg-amber-50 text-amber-600',
  WATER: 'bg-sky-50 text-sky-600',
  WASTE: 'bg-emerald-50 text-emerald-600',
}

function thisMonthBounds(now = new Date()) {
  const y = now.getFullYear()
  const m = now.getMonth()
  return {
    start: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10),
  }
}

/** Enter a Bulk Utility Bill: usage × buying rate pre-filled (total editable); waste is an amount. */
export function NewBulkBillDialog({
  open,
  onOpenChange,
  context,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  context: BulkBillContext | undefined
  onCreated: (billId: string) => void
}) {
  const queryClient = useQueryClient()
  const providers = useMemo(() => (context?.providers ?? []).filter((p) => p.isActive), [context])
  const [providerId, setProviderId] = useState('')
  const [buildingId, setBuildingId] = useState('')
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [usage, setUsage] = useState('')
  const [total, setTotal] = useState('')
  const [totalEdited, setTotalEdited] = useState(false)
  const [billDate, setBillDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (!open) return
    const prev = previousMonthBounds()
    setProviderId((v) => v || providers[0]?.id || '')
    setBuildingId('')
    setPeriodStart(prev.start)
    setPeriodEnd(prev.end)
    setUsage('')
    setTotal('')
    setTotalEdited(false)
    setBillDate(todayIso())
    setDueDate('')
    setReference('')
    setNotes('')
  }, [open, providers])

  const provider = providers.find((p) => p.id === providerId)
  const metered = provider ? isMetered(provider.type) : true

  useEffect(() => {
    setSupplierId(provider?.supplierId ?? '')
    setTotalEdited(false)
  }, [provider?.id, provider?.supplierId])

  const buildings = useMemo(() => {
    const all = context?.buildings ?? []
    const assigned = provider?.assignedBuildingIds ?? []
    return assigned.length ? all.filter((b) => assigned.includes(b.id)) : all
  }, [context, provider])

  useEffect(() => {
    if (buildingId && !buildings.some((b) => b.id === buildingId)) setBuildingId('')
    if (!buildingId && buildings.length === 1) setBuildingId(buildings[0].id)
  }, [buildings, buildingId])

  const usageNum = usage === '' ? null : Number(usage)
  const suggested =
    provider?.buyingRate == null
      ? null
      : metered
        ? usageNum !== null && Number.isFinite(usageNum) && usageNum >= 0
          ? cents(usageNum * provider.buyingRate)
          : null
        : cents(provider.buyingRate)

  // Keep the total following the suggestion until staff type their own.
  useEffect(() => {
    if (!totalEdited) setTotal(suggested === null ? '' : String(suggested))
  }, [suggested, totalEdited])

  const totalNum = total === '' ? null : Number(total)
  const totalError =
    total === ''
      ? null
      : !Number.isFinite(totalNum) || (totalNum ?? 0) <= 0
        ? 'Enter a total greater than zero'
        : null
  const diff = suggested !== null && totalNum !== null && Number.isFinite(totalNum) ? cents(totalNum - suggested) : 0
  const periodError = periodStart && periodEnd && periodEnd < periodStart ? 'Period end is before the start' : null

  const ready =
    !!provider &&
    !!buildingId &&
    !!periodStart &&
    !!periodEnd &&
    !periodError &&
    (!metered || (usageNum !== null && Number.isFinite(usageNum) && usageNum >= 0)) &&
    totalNum !== null &&
    !totalError

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<BulkBillRow>('/api/v1/admin/bulk-utility-bills', {
        method: 'POST',
        body: JSON.stringify({
          utilityCompanyId: providerId,
          buildingId,
          periodStart,
          periodEnd,
          billDate: billDate || undefined,
          dueDate: dueDate || undefined,
          usage: metered ? usageNum : undefined,
          totalAmount: totalNum,
          supplierId: supplierId || undefined,
          reference: reference.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      })
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Could not save the bill')
      return res.data
    },
    onSuccess: async (bill) => {
      const building = buildings.find((b) => b.id === buildingId)?.name
      adminToast({ title: 'Bulk Utility Bill saved', description: `${money(bill.totalAmount)} owed · ${building ?? ''}` })
      onOpenChange(false)
      await invalidateBulkBills(queryClient)
      onCreated(bill.id)
    },
    onError: (e: Error) => adminToast({ title: 'Could not save the bill', description: e.message, variant: 'destructive' }),
  })

  const unit = provider?.unitLabel || 'units'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent className='sm:max-w-xl'>
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">New Bulk Utility Bill</DialogTitle>
          <DialogDescription>
            What the Supplier billed the Company for one Building and period. It is owed until paid.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) mutation.mutate()
          }}
        >
          {/* Utility picker as segmented cards */}
          <div className="space-y-1.5">
            <Label required>Utility</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {providers.map((p) => {
                const Icon = UTILITY_ICON[p.type]
                const active = p.id === providerId
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProviderId(p.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-all',
                      active
                        ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/60',
                    )}
                  >
                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', UTILITY_TINT[p.type])}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {p.buyingRate == null
                          ? 'No buying rate set'
                          : isMetered(p.type)
                            ? `Buy ${formatRate(p.buyingRate)} / ${p.unitLabel || 'unit'}`
                            : `Buy ${money(p.buyingRate)} / Building`}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="bub-building" required>
                Building
              </Label>
              <SearchableSelect
                id="bub-building"
                value={buildingId}
                onValueChange={setBuildingId}
                placeholder="Select Building"
                searchPlaceholder="Search Buildings…"
                emptyText="No Buildings served by this provider."
                className={fieldCls}
                options={buildings.map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bub-start" required>
                  Period
                </Label>
                <div className="flex gap-1">
                  {[
                    { label: 'Last month', b: previousMonthBounds() },
                    { label: 'This month', b: thisMonthBounds() },
                  ].map(({ label, b }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setPeriodStart(b.start)
                        setPeriodEnd(b.end)
                      }}
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors',
                        periodStart === b.start && periodEnd === b.end
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-500 hover:bg-slate-100',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <DateInput
                  id="bub-start"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className={cn(fieldCls, 'min-w-0')}
                  aria-label="Period start"
                />
                <span className="text-slate-400">–</span>
                <DateInput
                  value={periodEnd}
                  min={periodStart || undefined}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  className={cn(fieldCls, 'min-w-0')}
                  aria-label="Period end"
                />
              </div>
              {periodError ? <p className="text-[11px] text-rose-600">{periodError}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="bub-bill-date">Bill date</Label>
                <DateInput
                  id="bub-bill-date"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bub-due">Due</Label>
                <DateInput id="bub-due" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={fieldCls} />
              </div>
            </div>
          </div>

          {/* Amount block */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className={cn('grid gap-3', metered && 'sm:grid-cols-2')}>
              {metered ? (
                <div className="space-y-1.5">
                  <Label htmlFor="bub-usage" required>
                    Main meter usage
                  </Label>
                  <div className="relative">
                    <Input
                      id="bub-usage"
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      value={usage}
                      onChange={(e) => setUsage(e.target.value)}
                      placeholder="0"
                      className={cn(fieldCls, 'pr-14 tabular-nums')}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{unit}</span>
                  </div>
                  <p className="h-4 text-[11px] text-slate-500">
                    {provider?.buyingRate != null
                      ? `× ${formatRate(provider.buyingRate)} buying rate${suggested !== null ? ` = ${money(suggested)}` : ''}`
                      : 'No buying rate: type the bill total'}
                  </p>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bub-total" required>
                    {metered ? 'Bill total' : 'Amount'}
                  </Label>
                  {totalEdited && suggested !== null ? (
                    <button
                      type="button"
                      onClick={() => setTotalEdited(false)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                    >
                      <RotateCcw className="h-3 w-3" /> Use {money(suggested)}
                    </button>
                  ) : null}
                </div>
                <Input
                  id="bub-total"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={total}
                  onChange={(e) => {
                    setTotal(e.target.value)
                    setTotalEdited(true)
                  }}
                  placeholder="0.00"
                  aria-invalid={!!totalError}
                  className={cn(fieldCls, 'tabular-nums font-medium')}
                />
                <p className={cn('h-4 text-[11px]', totalError ? 'text-rose-600' : 'text-slate-500')}>
                  {totalError ??
                    (diff !== 0
                      ? `${diff > 0 ? '+' : '−'}${money(Math.abs(diff))} vs ${metered ? 'usage × rate' : 'the buying rate'} (taxes, fees)`
                      : metered
                        ? 'Correct it to match the paper bill'
                        : 'Per Building for the period')}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bub-supplier">Supplier</Label>
              <SupplierSelect id="bub-supplier" value={supplierId} onValueChange={setSupplierId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bub-ref">Supplier&apos;s bill no.</Label>
              <Input
                id="bub-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Optional"
                className={fieldCls}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bub-notes">Notes</Label>
            <Textarea
              id="bub-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="border-slate-300 bg-white bg-none shadow-none"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || mutation.isPending}>
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : totalNum && !totalError ? (
                `Save bill · ${money(totalNum)}`
              ) : (
                'Save bill'
              )}
            </Button>
          </DialogFooter>
          {provider ? (
            <p className="text-center text-[11px] text-slate-400">
              {UTILITY_LABEL[provider.type]} · posts Utility Purchases and Owed to Suppliers
            </p>
          ) : null}
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
