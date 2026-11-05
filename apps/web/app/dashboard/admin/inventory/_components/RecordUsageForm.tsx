'use client'

import { useEffect, useState } from 'react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateInventoryRelatedCaches } from '@/lib/admin-query-invalidation'
import { formatMoney } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { formatApiError } from '@/lib/format-api-error'
import { AlertTriangle, ArrowLeft, ArrowDownCircle, Loader2 } from 'lucide-react'
import type { InventoryItemDetail, UsagePreview } from './types'

const NO_REQUEST = '__none__'
const NO_UNIT = '__none__'
const OLDEST_FIRST = '__oldest__'

type MaintenanceOption = {
  id: string
  title: string
  building?: { id: string; name: string } | null
  unit?: { id: string; unitNumber: string } | null
}

type UnitOption = {
  id: string
  unitNumber: string
  building?: { id: string; name: string } | null
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const formatUnitCost = (n: number) =>
  formatMoney(n, undefined, { decimals: Number.isInteger(Math.round(n * 1e4) / 100) ? 2 : 4 })

/** Wait until typing stops before asking the server for a preview. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

interface RecordUsageFormProps {
  item: InventoryItemDetail
  /** Render just the form (inside a dialog); `onDone` runs after save or cancel. */
  embedded?: boolean
  onDone?: () => void
}

/**
 * Use a Supply. Stock comes out oldest batch first unless a batch is picked,
 * and the cost is what those batches cost (never typed); the preview shows the
 * split. "Charge to Owner" appears only for a Unit with an Owner.
 */
export function RecordUsageForm({ item, embedded, onDone }: RecordUsageFormProps) {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [quantityUsed, setQuantityUsed] = useState('')
  const [reason, setReason] = useState('')
  const [projectReference, setProjectReference] = useState('')
  const [batchId, setBatchId] = useState(OLDEST_FIRST)
  const [maintenanceRequestId, setMaintenanceRequestId] = useState(NO_REQUEST)
  const [unitId, setUnitId] = useState(NO_UNIT)
  const [chargeToOwner, setChargeToOwner] = useState(false)

  // "Use supplies" from a Maintenance Request passes ?maintenanceRequestId=…
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('maintenanceRequestId')
    if (fromUrl) setMaintenanceRequestId(fromUrl)
  }, [])

  const { data: maintenanceRequests = [] } = useQuery({
    queryKey: ['maintenance-requests', 'usage-form'],
    queryFn: async () => {
      const res = await apiFetch<MaintenanceOption[]>(
        '/api/v1/admin/maintenance-requests?page=1&limit=200',
      )
      if (!res.success) throw new Error(formatApiError(res.error))
      return res.data || []
    },
    staleTime: 60_000,
  })

  const { data: units = [] } = useQuery({
    queryKey: ['units', 'usage-form'],
    queryFn: async () => {
      const res = await apiFetch<UnitOption[]>('/api/v1/admin/units?page=1&limit=500')
      if (!res.success) throw new Error(formatApiError(res.error))
      return res.data || []
    },
    staleTime: 60_000,
  })

  const request = maintenanceRequests.find((r) => r.id === maintenanceRequestId)
  // A usage for a Maintenance Request with a Unit is for that Unit.
  const unitLocked = !!request?.unit
  useEffect(() => {
    if (request?.unit) setUnitId(request.unit.id)
  }, [request?.unit])

  const [usedAt, setUsedAt] = useState(() => {
    const now = new Date()
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
    return now.toISOString().slice(0, 16)
  })

  const batches = (item.stock?.batches ?? []).filter((b) => b.quantityLeft > 0)
  const chosenBatch = batches.find((b) => b.id === batchId)
  const available = chosenBatch ? chosenBatch.quantityLeft : item.quantityOnHand

  const previewInput = useDebounced({
    quantity: quantityUsed.trim() === '' ? null : quantityUsed,
    batchId: batchId === OLDEST_FIRST ? null : batchId,
    maintenanceRequestId: maintenanceRequestId === NO_REQUEST ? null : maintenanceRequestId,
    unitId: unitId === NO_UNIT ? null : unitId,
  })
  const {
    data: preview,
    isFetching: previewLoading,
    error: previewError,
  } = useQuery({
    queryKey: ['inventory-usage-preview', item.id, previewInput],
    queryFn: async () => {
      const res = await apiFetch<UsagePreview>(
        `/api/v1/admin/inventory/items/${item.id}/usages/preview`,
        { method: 'POST', body: JSON.stringify(previewInput) },
      )
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
    placeholderData: (prev) => prev,
  })

  const canCharge = !!preview?.canChargeToOwner
  useEffect(() => {
    if (!canCharge) setChargeToOwner(false)
  }, [canCharge])

  const mutation = useMutation({
    mutationFn: async () => {
      const qty = parseFloat(quantityUsed)
      if (Number.isNaN(qty) || qty <= 0) {
        throw new Error('Quantity used must be greater than zero')
      }
      if (qty > available) {
        throw new Error(`Cannot use more than ${available}`)
      }

      const res = await apiFetch(`/api/v1/admin/inventory/items/${item.id}/usages`, {
        method: 'POST',
        body: JSON.stringify({
          quantityUsed: qty,
          batchId: batchId === OLDEST_FIRST ? null : batchId,
          reason: reason.trim() || null,
          projectReference: projectReference.trim() || null,
          usedAt: usedAt ? new Date(usedAt).toISOString() : undefined,
          maintenanceRequestId:
            maintenanceRequestId === NO_REQUEST ? null : maintenanceRequestId,
          unitId: unitId === NO_UNIT ? null : unitId,
          chargeToOwner: canCharge && chargeToOwner,
        }),
      })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to record usage')
      return res
    },
    onSuccess: async (res) => {
      adminToast({ title: res.message || 'Usage recorded' })
      await invalidateInventoryRelatedCaches(queryClient)
      await queryClient.invalidateQueries({ queryKey: ['maintenance-costs'] })
      if (onDone) onDone()
      else router.push(`/dashboard/admin/inventory/${item.id}`)
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  const batchLabel = (id: string) => {
    const b = item.stock?.batches.find((x) => x.id === id)
    if (!b) return 'Batch'
    return `${b.source === 'OPENING' ? 'Opening stock' : 'Stock In'} · ${formatDate(b.receivedAt)}`
  }
  const unitName = item.baseUnit?.name

  const formNode = (
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="usage-qty" required>
                Quantity used{unitName ? ` (${unitName})` : ''}
              </Label>
              <Input
                id="usage-qty"
                type="number"
                inputMode="decimal"
                min={0.0001}
                max={available}
                step="any"
                value={quantityUsed}
                onChange={(e) => setQuantityUsed(e.target.value)}
                placeholder="0"
                className="rounded-xl font-mono tabular-nums"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="usage-date">Date / time</Label>
              <Input
                id="usage-date"
                type="datetime-local"
                value={usedAt}
                onChange={(e) => setUsedAt(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Take from</Label>
              <SearchableSelect
                value={batchId}
                onValueChange={setBatchId}
                placeholder="Oldest first"
                searchPlaceholder="Search batches…"
                emptyText="No batches with stock."
                options={[
                  { value: OLDEST_FIRST, label: 'Oldest first' },
                  ...batches.map((b) => ({
                    value: b.id,
                    label: [
                      b.source === 'OPENING' ? 'Opening stock' : 'Stock In',
                      formatDate(b.receivedAt),
                      b.costMissing ? 'cost missing' : `${formatUnitCost(b.costPerUnit)} each`,
                      `${b.quantityLeft} left`,
                      b.expiresAt ? `expires ${formatDate(b.expiresAt)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  })),
                ]}
              />
            </div>

            <div className="md:col-span-2">
              <UsageSplitPreview
                preview={preview}
                error={previewError instanceof Error ? previewError.message : null}
                loading={previewLoading}
                hasQuantity={quantityUsed.trim() !== ''}
                batchLabel={batchLabel}
                unitName={unitName}
              />
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label>Maintenance request (optional)</Label>
              <SearchableSelect
                value={maintenanceRequestId}
                onValueChange={setMaintenanceRequestId}
                placeholder="Not for a maintenance request"
                searchPlaceholder="Search maintenance requests…"
                emptyText="No maintenance requests found."
                options={[
                  { value: NO_REQUEST, label: 'Not for a maintenance request' },
                  ...maintenanceRequests.map((r) => ({
                    value: r.id,
                    label: [
                      r.title,
                      r.building?.name,
                      r.unit ? `Unit ${r.unit.unitNumber}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  })),
                ]}
              />
              <p className="text-xs text-slate-500">
                Supplies used on a repair show up in its cost on the maintenance request.
              </p>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Unit (optional)</Label>
              <SearchableSelect
                value={unitId}
                onValueChange={setUnitId}
                disabled={unitLocked}
                placeholder="Not for a unit"
                searchPlaceholder="Search units…"
                emptyText="No units found."
                options={[
                  { value: NO_UNIT, label: 'Not for a unit' },
                  ...units
                    .filter((u) => !request?.building || u.building?.id === request.building.id)
                    .map((u) => ({
                      value: u.id,
                      label: [`Unit ${u.unitNumber}`, u.building?.name].filter(Boolean).join(' · '),
                    })),
                ]}
              />
              {unitLocked ? (
                <p className="text-xs text-slate-500">The maintenance request&apos;s unit.</p>
              ) : null}
            </div>
            {canCharge && preview?.owner ? (
              <div className="md:col-span-2">
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <Checkbox
                    checked={chargeToOwner}
                    onCheckedChange={(v) => setChargeToOwner(v === true)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">
                      Charge to Owner
                    </span>
                    <span className="block text-xs text-slate-600">
                      Posts the cost
                      {preview.split && !preview.split.hasMissingCost
                        ? ` (${formatMoney(preview.split.totalCost)})`
                        : ''}{' '}
                      as an Owner Charge on {preview.owner.name}&apos;s Owner Ledger.
                    </span>
                  </span>
                </label>
              </div>
            ) : null}
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="usage-reason">Reason (optional)</Label>
              <Textarea
                id="usage-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="resize-none rounded-xl"
                placeholder="Maintenance job, renovation project, etc."
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="usage-project">Project reference (optional)</Label>
              <Input
                id="usage-project"
                value={projectReference}
                onChange={(e) => setProjectReference(e.target.value)}
                placeholder="Work order #, project code, building name…"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-6">
            <Button type="submit" disabled={mutation.isPending} className="px-8 font-semibold">
              {mutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Recording…
                </>
              ) : (
                'Record usage'
              )}
            </Button>
            {embedded ? (
              <Button type="button" variant="outline" onClick={onDone}>
                Cancel
              </Button>
            ) : (
              <Button type="button" variant="outline" asChild>
                <Link href={`/dashboard/admin/inventory/${item.id}`}>Cancel</Link>
              </Button>
            )}
          </div>
        </form>
  )

  if (embedded) return formNode

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="border-slate-200" asChild>
          <Link href={`/dashboard/admin/inventory/${item.id}`} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-rose-100 p-2">
            <ArrowDownCircle className="h-5 w-5 text-rose-700" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Record usage</h1>
            <p className="text-sm text-slate-600">
              {item.name} — {item.quantityOnHand} {unitName ?? ''} available
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 md:p-6">
        {formNode}
      </div>
    </div>
  )
}

/** The batches a usage would take and what they cost (10 at $2 + 2 at $3 = $26). */
function UsageSplitPreview({
  preview,
  error,
  loading,
  hasQuantity,
  batchLabel,
  unitName,
}: {
  preview: UsagePreview | undefined
  error: string | null
  loading: boolean
  hasQuantity: boolean
  batchLabel: (id: string) => string
  unitName?: string
}) {
  if (!hasQuantity) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">
        Enter a quantity to see which batches it comes from and what it costs.
      </p>
    )
  }
  const problem = error ?? preview?.error
  if (problem) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        {problem}
      </p>
    )
  }
  const split = preview?.split
  if (!split) {
    return (
      <div
        className="space-y-2 rounded-xl border border-slate-200 px-4 py-3"
        aria-label="Working out the cost"
      >
        <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
      </div>
    )
  }
  return (
    <div className={`rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 ${loading ? 'opacity-70' : ''}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cost from batches</p>
      <ul className="mt-2 space-y-1 text-sm">
        {split.allocations.map((a) => (
          <li key={a.batchId} className="flex items-center justify-between gap-3">
            <span className="text-slate-700">
              {a.quantity} {unitName ?? ''} at{' '}
              {a.costMissing ? 'cost missing' : formatUnitCost(a.costPerUnit)}
              <span className="ml-2 text-xs text-slate-500">{batchLabel(a.batchId)}</span>
            </span>
            <span className="font-mono tabular-nums text-slate-900">
              {a.costMissing ? '—' : formatMoney(a.cost)}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-semibold">
        <span className="text-slate-700">Total cost</span>
        <span className="font-mono tabular-nums text-slate-900">{formatMoney(split.totalCost)}</span>
      </div>
      {split.hasMissingCost ? (
        <p className="mt-1 text-xs text-amber-700">
          Part of it comes from a batch whose cost is missing, so the total is too low until that
          cost is set.
        </p>
      ) : null}
    </div>
  )
}
