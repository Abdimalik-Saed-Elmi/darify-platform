'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from '@/lib/portal-link'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  History,
  Layers,
  MapPin,
  MoreHorizontal,
  Pencil,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { StockStatusBadges, isExpiringSoon } from './StockStatusBadges'
import { StockAdjustmentDialog } from './StockAdjustmentDialog'
import { SetBatchCostDialog } from './StockBatchesSection'
import { TYPE_CLASS, TYPE_LABEL, historyDetails } from './StockHistorySection'
import { stockHistoryQueryKey, stockItemApiBase } from './stock-item-api'
import { useSupplyActions, type DrawerTab } from './SupplyActions'
import {
  EmptyState,
  SkeletonBar,
  StatTile,
  money,
  num,
  qty,
  shortDate,
  stickyTabsList,
  tabPanelMotion,
  td,
  th,
  underlineTabsList,
  underlineTabsTrigger,
  unitCost,
} from '@/components/business-kit'
import type { InventoryItemDetail, StockBatchRow, StockHistoryRow } from './types'

/** Average cost of the stock whose cost is known. */
export function averageCost(item: Pick<InventoryItemDetail, 'stock'>): number | null {
  const known = (item.stock?.quantityOnHand ?? 0) - (item.stock?.costMissingQuantity ?? 0)
  return known > 0 ? (item.stock?.value ?? 0) / known : null
}

/**
 * Everything about one Supply: figures, actions and the Batches / History /
 * Repairs tabs. Shown in the list page's detail dialog and on /inventory/[itemId].
 */
export function SupplyDetailPanel({
  item,
  variant,
  tab,
  onTabChange,
}: {
  item: InventoryItemDetail
  variant: 'dialog' | 'page'
  tab?: DrawerTab
  onTabChange?: (tab: DrawerTab) => void
}) {
  const { open } = useSupplyActions()
  const [localTab, setLocalTab] = useState<DrawerTab>('batches')
  const [adjusting, setAdjusting] = useState<StockBatchRow | null>(null)
  const [costing, setCosting] = useState<StockBatchRow | null>(null)
  const activeTab = tab ?? localTab
  const setTab = (t: DrawerTab) => (onTabChange ? onTabChange(t) : setLocalTab(t))

  const unitName = item.baseUnit?.name
  const level = item.stockStatus?.level
  const avg = averageCost(item)
  const batchesWithStock = (item.stock?.batches ?? []).filter((b) => b.quantityLeft > 0).length
  const repairs = (item.usages ?? []).filter((u) => u.maintenanceRequest)
  const hasStock = item.quantityOnHand > 0

  const stats: { label: string; value: string; sub?: string; tone?: 'rose' | 'amber' }[] = [
    {
      label: 'On hand',
      value: `${qty(item.quantityOnHand)}${unitName ? ` ${unitName}` : ''}`,
      tone: level === 'OUT' ? 'rose' : level === 'LOW' ? 'amber' : undefined,
    },
    { label: 'Stock value', value: money(item.stock?.value) },
    { label: 'Avg cost', value: avg != null ? unitCost(avg) : '—', sub: unitName ? `per ${unitName}` : undefined },
    { label: 'Minimum', value: `${qty(item.minimumStockLevel)}${unitName ? ` ${unitName}` : ''}` },
  ]

  return (
    <div className="flex min-h-0 flex-col">
      <div className={cn('space-y-4', variant === 'dialog' && 'px-5 pt-5 sm:px-6')}>
        {/* Figures */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((s) => (
            <StatTile key={s.label} label={s.label} value={s.value} sub={s.sub ?? ''} tone={s.tone} />
          ))}
        </div>

        {item.stock?.costMissingQuantity ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200/70 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {qty(item.stock.costMissingQuantity)} {unitName ?? ''} sit in a batch whose cost is missing, so
            they are not in the stock value. Use “Set cost” on that batch.
          </div>
        ) : null}
      </div>

      {/* Actions */}
      <div className={cn('flex flex-wrap items-center gap-2 py-4', variant === 'dialog' && 'px-5 sm:px-6')}>
        <Button size="sm" onClick={() => open({ kind: 'stock-in', itemId: item.id })}>
          <ArrowDownLeft /> Stock In
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-slate-300"
          disabled={!hasStock}
          onClick={() => open({ kind: 'use', itemId: item.id })}
        >
          <ArrowUpRight /> Use
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-slate-300"
          disabled={!hasStock}
          onClick={() => {
            // One batch with stock: adjust it straight away; otherwise pick it on the Batches tab.
            const withStock = (item.stock?.batches ?? []).filter((b) => b.quantityLeft > 0)
            if (withStock.length === 1) setAdjusting(withStock[0])
            else setTab('batches')
          }}
          title="Stock lost, or cost written down, on a batch"
        >
          <SlidersHorizontal /> Adjust
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-slate-600"
          onClick={() => open({ kind: 'edit', itemId: item.id })}
        >
          <Pencil /> Edit
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="ml-auto h-8 w-8 text-slate-500" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {variant === 'dialog' ? (
              <DropdownMenuItem asChild>
                <Link href={`/dashboard/admin/inventory/${item.id}`} className="flex items-center gap-2">
                  <ExternalLink className="h-4 w-4" /> Open full page
                </Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild>
              <Link href={`/dashboard/admin/inventory/${item.id}/usage`} className="flex items-center gap-2">
                <ArrowUpRight className="h-4 w-4" /> Use for a repair…
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="flex items-center gap-2 text-rose-600 focus:text-rose-600"
              onClick={() => open({ kind: 'delete', itemId: item.id, name: item.name })}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {item.notes ? (
        <p
          className={cn(
            'mb-4 whitespace-pre-wrap rounded-lg bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600',
            variant === 'dialog' && 'mx-5 sm:mx-6',
          )}
        >
          {item.notes}
        </p>
      ) : null}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setTab(v as DrawerTab)} className="gap-0">
        <TabsList className={variant === 'dialog' ? stickyTabsList : underlineTabsList}>
          <TabsTrigger value="batches" className={underlineTabsTrigger}>
            Batches <span className="text-xs tabular-nums text-slate-400">{batchesWithStock}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className={underlineTabsTrigger}>
            History
          </TabsTrigger>
          <TabsTrigger value="repairs" className={underlineTabsTrigger}>
            Repairs <span className="text-xs tabular-nums text-slate-400">{repairs.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="batches" className={cn('mt-4', variant === 'dialog' && 'px-5 pb-6 sm:px-6', tabPanelMotion)}>
          <BatchesTab item={item} onAdjust={setAdjusting} onSetCost={setCosting} />
        </TabsContent>
        <TabsContent value="history" className={cn('mt-4', variant === 'dialog' && 'px-5 pb-6 sm:px-6', tabPanelMotion)}>
          <HistoryTab itemId={item.id} unitName={unitName} />
        </TabsContent>
        <TabsContent value="repairs" className={cn('mt-4', variant === 'dialog' && 'px-5 pb-6 sm:px-6', tabPanelMotion)}>
          <RepairsTab item={item} />
        </TabsContent>
      </Tabs>
      <StockAdjustmentDialog itemId={item.id} batch={adjusting} unitName={unitName} onClose={() => setAdjusting(null)} />
      <SetBatchCostDialog itemId={item.id} kind="SUPPLY" batch={costing} unitName={unitName} onClose={() => setCosting(null)} />
    </div>
  )
}

/** Header lines for a Supply (used by the detail dialog header and the full page). */
export function SupplyMeta({ item }: { item: InventoryItemDetail }) {
  const unitName = item.baseUnit?.name
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
      <span>{item.category.name}</span>
      {unitName ? (
        <>
          <span aria-hidden>·</span>
          <span>
            Counted in {unitName}
            {item.buyingUnit && item.buyingUnitSize
              ? `, bought by the ${item.buyingUnit.name} of ${qty(item.buyingUnitSize)}`
              : ''}
          </span>
        </>
      ) : null}
      {item.location ? (
        <>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" />
            {item.location}
          </span>
        </>
      ) : null}
      {!item.isActive ? (
        <Badge variant="outline" className="border-slate-300 text-slate-500">
          Inactive
        </Badge>
      ) : null}
    </span>
  )
}

export { StockStatusBadges }

function BatchesTab({
  item,
  onAdjust: setAdjusting,
  onSetCost: setCosting,
}: {
  item: InventoryItemDetail
  onAdjust: (b: StockBatchRow) => void
  onSetCost: (b: StockBatchRow) => void
}) {
  // Newest first reads better in a dialog; stock still goes out oldest first.
  const batches = [...(item.stock?.batches ?? [])].reverse()

  if (batches.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200/80">
        <EmptyState icon={<Layers />} title="No Stock Batches yet" body="A Stock In adds the first batch." />
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr>
              <th className={th}>Received</th>
              <th className={cn(th, 'hidden sm:table-cell')}>Expires</th>
              <th className={cn(th, 'text-right')}>Cost / unit</th>
              <th className={cn(th, 'text-right')}>Left</th>
              <th className={cn(th, 'text-right')}>Value</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {batches.map((b) => {
              const empty = b.quantityLeft <= 0
              const expiring = !!b.expiresAt && !empty && isExpiringSoon(b.expiresAt)
              return (
                <tr key={b.id} className={cn('transition-colors hover:bg-slate-50/70', empty && 'text-slate-400')}>
                  <td className={td}>
                    <div className={cn('font-medium', empty ? 'text-slate-400' : 'text-slate-900')}>
                      {shortDate(b.receivedAt)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {[b.source === 'OPENING' ? 'Opening stock' : 'Stock In', b.supplierName, b.reference]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td className={cn(td, 'hidden whitespace-nowrap sm:table-cell')}>
                    {b.expiresAt ? (
                      <span className={expiring ? 'font-medium text-orange-700' : 'text-slate-600'}>
                        {shortDate(b.expiresAt)}
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className={cn(td, num)}>
                    {b.costMissing ? (
                      <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
                        Cost missing
                      </Badge>
                    ) : (
                      unitCost(b.costPerUnit)
                    )}
                  </td>
                  <td className={cn(td, num, 'whitespace-nowrap')}>
                    <span className={cn('font-medium', !empty && 'text-slate-900')}>{qty(b.quantityLeft)}</span>
                    <span className="text-xs text-slate-400"> / {qty(b.quantityReceived)}</span>
                  </td>
                  <td className={cn(td, num)}>{b.costMissing ? '—' : money(b.quantityLeft * b.costPerUnit)}</td>
                  <td className="pr-2 text-right">
                    {!empty || b.costMissing ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-500" aria-label="Batch actions">
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {b.costMissing ? (
                            <DropdownMenuItem onClick={() => setCosting(b)}>Set cost…</DropdownMenuItem>
                          ) : null}
                          {!empty ? (
                            <DropdownMenuItem onClick={() => setAdjusting(b)}>Adjust…</DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 bg-slate-50/60 px-3 py-2 text-[11px] text-slate-500">
        Stock is used oldest batch first. Damaged, expired or missing stock, or a lower value, is an
        Adjustment on its batch.
      </p>
    </div>
  )
}

function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80" aria-busy>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-3 py-3">
          <div className="space-y-1.5">
            <SkeletonBar className="h-4 w-28" />
            <SkeletonBar className="h-3 w-44" />
          </div>
          <SkeletonBar className="h-4 w-16" />
        </div>
      ))}
    </div>
  )
}

function HistoryTab({ itemId, unitName }: { itemId: string; unitName?: string }) {
  const { data: rows, isLoading, error } = useQuery({
    queryKey: stockHistoryQueryKey('SUPPLY', itemId),
    queryFn: async () => {
      const res = await apiFetch<{ rows: StockHistoryRow[] }>(`${stockItemApiBase('SUPPLY', itemId)}/history`)
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load history')
      return res.data?.rows ?? []
    },
  })

  if (isLoading) return <RowsSkeleton />
  if (error) return <p className="px-1 py-4 text-sm text-rose-700">{(error as Error).message}</p>
  if (!rows?.length) {
    return (
      <div className="rounded-xl border border-slate-200/80">
        <EmptyState icon={<History />} title="Nothing recorded yet" />
      </div>
    )
  }

  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80">
      {rows.map((row) => {
        const detail = historyDetails(row)
        const change = row.quantityChange
        return (
          <li key={row.id} className="flex items-start justify-between gap-4 px-3 py-2.5 transition-colors hover:bg-slate-50/70">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={cn('font-medium', TYPE_CLASS[row.type])}>
                  {TYPE_LABEL[row.type]}
                </Badge>
                <span className="text-xs text-slate-500">
                  {new Date(row.at).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {row.user?.name ? ` · ${row.user.name}` : ''}
                </span>
              </div>
              {detail ? <p className="truncate text-sm text-slate-600">{detail}</p> : null}
              {row.batches && row.batches.length > 1 ? (
                <p className="text-[11px] text-slate-500">
                  {row.batches.map((b) => `${qty(b.quantity)} at ${unitCost(b.costPerUnit)}`).join(' + ')}
                </p>
              ) : null}
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p
                className={cn(
                  'text-sm font-semibold',
                  change > 0 ? 'text-emerald-700' : change < 0 ? 'text-rose-700' : 'text-slate-400',
                )}
              >
                {change === 0 ? '—' : `${change > 0 ? '+' : '−'}${qty(Math.abs(change))}`}
                {change !== 0 && unitName ? <span className="ml-1 text-xs font-normal text-slate-400">{unitName}</span> : null}
              </p>
              <p className="text-xs text-slate-500">
                {row.value != null ? money(row.value) : '—'}
                {row.costMissing ? <span className="ml-1 text-amber-700">cost missing</span> : null}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function RepairsTab({ item }: { item: InventoryItemDetail }) {
  const repairs = (item.usages ?? []).filter((u) => u.maintenanceRequest)
  const unitName = item.baseUnit?.name
  const partial = (item.usageCount ?? 0) > (item.usages?.length ?? 0)

  if (repairs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200/80">
        <EmptyState
          icon={<Wrench />}
          title="Not used on a repair yet"
          body="Use it from a Maintenance Request (“Use supplies”) and the cost shows up here and on the request."
        />
      </div>
    )
  }

  const total = repairs.reduce((s, u) => s + (u.totalCost ?? (u.unitCost ?? 0) * u.quantityUsed), 0)

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80">
      <ul className="divide-y divide-slate-100">
        {repairs.map((u) => (
          <li key={u.id} className="flex items-start justify-between gap-4 px-3 py-2.5 transition-colors hover:bg-slate-50/70">
            <div className="min-w-0">
              <Link
                href={`/dashboard/admin/maintenance/${u.maintenanceRequest!.id}`}
                className="block truncate text-sm font-medium text-slate-900 hover:underline"
              >
                {u.maintenanceRequest!.title}
              </Link>
              <p className="text-xs text-slate-500">
                {[shortDate(u.usedAt), u.unit ? `Unit ${u.unit.unitNumber}` : null, u.recordedBy?.name]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-sm font-semibold text-slate-900">
                {u.totalCost != null
                  ? money(u.totalCost)
                  : u.unitCost != null
                    ? money(u.unitCost * u.quantityUsed)
                    : '—'}
              </p>
              <p className="text-xs text-slate-500">
                {qty(u.quantityUsed)} {unitName ?? ''}
                {u.costMissing ? <span className="ml-1 text-amber-700">cost missing</span> : null}
              </p>
              {u.chargedToOwner ? (
                <Badge variant="outline" className="mt-1 border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800">
                  Charged to Owner
                </Badge>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold">
        <span className="text-slate-600">
          {repairs.length} repair use{repairs.length === 1 ? '' : 's'}
          {partial ? <span className="ml-1 text-xs font-normal text-slate-400">(latest uses only)</span> : null}
        </span>
        <span className="tabular-nums text-slate-900">{money(total)}</span>
      </div>
    </div>
  )
}
