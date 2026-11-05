'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Eye,
  MoreHorizontal,
  Package,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { adminToast } from '@/lib/admin-toast'
import { downloadAuthenticatedFile } from '@/lib/download-authenticated'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StockStatusBadges } from './StockStatusBadges'
import { SuppliesOverview } from './SuppliesOverview'
import { SupplyDetailDialog } from './SupplyDetailDialog'
import { useSupplyActions } from './SupplyActions'
import {
  useSupplies,
  useSupplyCategories,
  useSupplyValuation,
  type SupplyValuationItem,
} from './inventory-data'
import {
  EmptyState,
  SearchField,
  Segmented,
  SkeletonBar,
  fieldCls,
  money,
  num,
  qty,
  surface,
  td,
  tfootRow,
  th,
  unitCost,
} from '@/components/business-kit'
import type { InventoryItemRow, StockStatusFilter } from './types'

const STATUS_PILLS: { value: StockStatusFilter | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'LOW', label: 'Low' },
  { value: 'OUT', label: 'Out' },
  { value: 'EXPIRING_SOON', label: 'Expiring soon' },
]

/** The Supplies tab: KPI strip + chart, then the dense table; a row opens the detail dialog. */
export function ItemsTab() {
  const { open, view } = useSupplyActions()
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter | 'all'>('all')
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(t)
  }, [searchTerm])

  const { data: categories = [] } = useSupplyCategories()
  const valuation = useSupplyValuation()
  const valueById = useMemo(() => {
    const m = new Map<string, SupplyValuationItem>()
    for (const v of valuation.data?.items ?? []) m.set(v.itemId, v)
    return m
  }, [valuation.data])

  const queryParams = useMemo(() => {
    const params = new URLSearchParams({ take: '200', sortBy: 'name', sortOrder: 'asc' })
    if (debouncedSearch) params.set('search', debouncedSearch)
    if (categoryFilter !== 'all') params.set('categoryId', categoryFilter)
    if (statusFilter !== 'all') params.set('status', statusFilter)
    return params.toString()
  }, [debouncedSearch, categoryFilter, statusFilter])

  const { data, isLoading, isFetching, isPlaceholderData, error } = useSupplies(queryParams)
  const items = data?.items ?? []
  const summary = data?.summary
  const filtered = !!debouncedSearch || categoryFilter !== 'all' || statusFilter !== 'all'
  const valueLoading = valuation.isLoading

  const pillCount = (v: StockStatusFilter | 'all') =>
    !summary
      ? null
      : v === 'all'
        ? summary.total
        : v === 'LOW'
          ? summary.low
          : v === 'OUT'
            ? summary.out
            : summary.expiringSoon

  const totalValue = items.reduce((s, i) => s + (valueById.get(i.id)?.value ?? 0), 0)

  const clearFilters = () => {
    setSearchTerm('')
    setDebouncedSearch('')
    setCategoryFilter('all')
    setStatusFilter('all')
  }

  const exportCsv = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams()
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (categoryFilter !== 'all') params.set('categoryId', categoryFilter)
      const qs = params.toString() ? `?${params.toString()}` : ''
      await downloadAuthenticatedFile(`/api/v1/admin/inventory/items/export${qs}`, 'inventory-export.csv')
    } catch (e) {
      adminToast({
        title: 'Export failed',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      <SuppliesOverview statusFilter={statusFilter} onStatusFilter={setStatusFilter} />

      <section className={cn(surface, 'overflow-hidden')}>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
          <SearchField
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search name or location"
            className="sm:w-64"
          />
          <div className="w-full sm:w-48">
            <SearchableSelect
              value={categoryFilter}
              onValueChange={setCategoryFilter}
              placeholder="Category"
              searchPlaceholder="Search categories…"
              emptyText="No categories found."
              className={fieldCls}
              options={[
                { value: 'all', label: 'All categories' },
                ...categories.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
          <Segmented
            ariaLabel="Stock status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_PILLS.map((p) => ({ value: p.value, label: p.label, count: pillCount(p.value) ?? undefined }))}
          />
          <div className="ml-auto flex items-center gap-1">
            {filtered ? (
              <Button variant="ghost" size="sm" className="text-slate-500" onClick={clearFilters}>
                <X /> Clear
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" className="text-slate-500" disabled={exporting} onClick={exportCsv}>
              <Download /> {exporting ? 'Exporting…' : 'Export'}
            </Button>
          </div>
        </div>

        {error ? (
          <EmptyState
            icon={<AlertCircle />}
            title="Could not load Supplies"
            body={error instanceof Error ? error.message : 'Unexpected error'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={cn(th, 'hidden md:table-cell')}>Category</th>
                  <th className={cn(th, 'text-right')}>On hand</th>
                  <th className={cn(th, 'hidden text-right lg:table-cell')}>Min</th>
                  <th className={cn(th, 'hidden text-right sm:table-cell')}>Avg cost</th>
                  <th className={cn(th, 'text-right')}>Stock value</th>
                  <th className={cn(th, 'hidden sm:table-cell')}>Status</th>
                  <th className="w-10" />
                </tr>
              </thead>
              {isLoading ? (
                <TableSkeleton />
              ) : (
                <tbody
                  className={cn(
                    'divide-y divide-slate-100 transition-opacity duration-150',
                    isFetching && isPlaceholderData && 'opacity-60',
                  )}
                >
                  {items.map((item) => (
                    <SupplyRow
                      key={item.id}
                      item={item}
                      valuation={valueById.get(item.id)}
                      valueLoading={valueLoading}
                      onView={() => view(item.id)}
                      onAction={(kind) =>
                        kind === 'adjust'
                          ? view(item.id, 'batches')
                          : kind === 'delete'
                            ? open({ kind: 'delete', itemId: item.id, name: item.name })
                            : open({ kind, itemId: item.id })
                      }
                    />
                  ))}
                </tbody>
              )}
              {!isLoading && items.length > 0 ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td}>
                      {items.length} item{items.length === 1 ? '' : 's'}
                      {data && data.total > items.length ? (
                        <span className="ml-1 font-normal text-slate-400">of {data.total}</span>
                      ) : null}
                    </td>
                    <td className="hidden md:table-cell" />
                    <td />
                    <td className="hidden lg:table-cell" />
                    <td className="hidden sm:table-cell" />
                    <td className={cn(td, num, 'text-slate-900')}>{valueLoading ? '…' : money(totalValue)}</td>
                    <td className="hidden sm:table-cell" />
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!isLoading && items.length === 0 ? (
              filtered ? (
                <EmptyState
                  icon={<Search />}
                  title="No Supplies match"
                  body="Try another search or clear the filters."
                  action={
                    <Button variant="outline" size="sm" className="border-slate-300" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={<Package />}
                  title="No Supplies yet"
                  body="Add the things you keep in stock for repairs and running the buildings."
                  action={
                    <Button size="sm" onClick={() => open({ kind: 'new' })}>
                      New item
                    </Button>
                  }
                />
              )
            ) : null}
          </div>
        )}
      </section>

      <SupplyDetailDialog />
    </div>
  )
}

type RowAction = 'edit' | 'stock-in' | 'use' | 'adjust' | 'delete'

function SupplyRow({
  item,
  valuation,
  valueLoading,
  onView,
  onAction,
}: {
  item: InventoryItemRow
  valuation?: SupplyValuationItem
  valueLoading: boolean
  onView: () => void
  onAction: (kind: RowAction) => void
}) {
  const level = item.stockStatus?.level
  const knownQty = valuation ? valuation.quantity - valuation.costMissingQuantity : 0
  const avg = valuation && knownQty > 0 ? valuation.value / knownQty : null
  const hasStock = item.quantityOnHand > 0
  const unit = item.baseUnit?.name

  return (
    <tr
      className="group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none"
      onClick={onView}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onView()
        }
      }}
      tabIndex={0}
      aria-label={`Open ${item.name}`}
    >
      <td className={cn(td, 'max-w-[16rem]')}>
        <div className="truncate font-medium text-slate-900">{item.name}</div>
        <div className="truncate text-[11px] text-slate-500">
          <span className="md:hidden">{item.category.name}</span>
          {item.location ? (
            <>
              <span className="md:hidden"> · </span>
              {item.location}
            </>
          ) : null}
          {!item.isActive ? <span className="ml-1 text-slate-400">(inactive)</span> : null}
        </div>
        {item.stockStatus?.badges.length ? (
          <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
            <StockStatusBadges status={item.stockStatus} />
          </div>
        ) : null}
      </td>
      <td className={cn(td, 'hidden text-slate-600 md:table-cell')}>{item.category.name}</td>
      <td className={cn(td, num, 'whitespace-nowrap')}>
        <span
          className={cn(
            'font-medium',
            level === 'OUT' ? 'text-rose-700' : level === 'LOW' ? 'text-amber-700' : 'text-slate-900',
          )}
        >
          {qty(item.quantityOnHand)}
        </span>
        {unit ? <span className="ml-1 text-xs text-slate-400">{unit}</span> : null}
      </td>
      <td className={cn(td, num, 'hidden text-slate-500 lg:table-cell')}>{qty(item.minimumStockLevel)}</td>
      <td className={cn(td, num, 'hidden text-slate-600 sm:table-cell')}>
        {valueLoading ? <SkeletonBar className="ml-auto h-4 w-14" /> : avg != null ? unitCost(avg) : '—'}
      </td>
      <td className={cn(td, num, 'text-slate-900')}>
        {valueLoading ? (
          <SkeletonBar className="ml-auto h-4 w-16" />
        ) : valuation ? (
          <>
            {money(valuation.value)}
            {valuation.costMissingQuantity > 0 ? (
              <span className="block text-[10px] font-normal text-amber-700">cost missing</span>
            ) : null}
          </>
        ) : (
          '—'
        )}
      </td>
      <td className={cn(td, 'hidden sm:table-cell')}>
        <div className="flex flex-wrap gap-1">
          {item.stockStatus?.badges.length ? (
            <StockStatusBadges status={item.stockStatus} />
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              In stock
            </span>
          )}
        </div>
      </td>
      <td className="pr-2 text-right" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-slate-400 group-hover:text-slate-600"
              aria-label={`Actions for ${item.name}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onView}>
              <Eye /> View
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAction('edit')}>
              <Pencil /> Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onAction('stock-in')}>
              <ArrowDownLeft /> Stock In
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!hasStock} onClick={() => onAction('use')}>
              <ArrowUpRight /> Use
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!hasStock} onClick={() => onAction('adjust')}>
              <SlidersHorizontal /> Adjust
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onClick={() => onAction('delete')}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function TableSkeleton() {
  return (
    <tbody className="divide-y divide-slate-100" aria-busy>
      {Array.from({ length: 8 }).map((_, i) => (
        <tr key={i}>
          <td className={td}>
            <SkeletonBar className="h-4 w-36" />
            <SkeletonBar className="mt-1.5 h-3 w-20" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="h-4 w-24" />
          </td>
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-14" />
          </td>
          <td className={cn(td, 'hidden lg:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-8" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-14" />
          </td>
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="h-5 w-16" />
          </td>
          <td className="w-10" />
        </tr>
      ))}
    </tbody>
  )
}
