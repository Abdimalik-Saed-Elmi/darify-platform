'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  Eye,
  MoreHorizontal,
  Package,
  Pencil,
  Search,
  Trash2,
  X,
  Coins,
  TrendingUp,
  Boxes,
  AlertTriangle,
  ShoppingCart,
} from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StockStatusBadges } from '@/app/dashboard/admin/inventory/_components/StockStatusBadges'
import type { StockStatusFilter } from '@/app/dashboard/admin/inventory/_components/types'
import { useShopPermissions } from '../../_components/shop-permissions'
import { useSalesThisMonth } from '../../_components/shop-data'
import {
  EmptyState,
  SkeletonBar,
  fieldCls,
  money,
  num,
  qty,
  td,
  th,
  unitCost,
  surface,
  tfootRow,
  KpiCard,
  KpiGrid,
  SearchField,
  Segmented,
} from '@/components/business-kit'
import {
  avgCostOf,
  useAllShopProducts,
  useShopProductCategories,
  useShopProductValuation,
  useShopProducts,
  type ProductValuationItem,
} from './product-data'
import { DeleteProductDialog, ProductDetailDialog } from './ProductDetail'
import type { SaleProductRow } from './types'

const STATUS_PILLS: { value: StockStatusFilter | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'LOW', label: 'Low' },
  { value: 'OUT', label: 'Out' },
  { value: 'EXPIRING_SOON', label: 'Expiring soon' },
]

/**
 * The Products page body: KPI strip, then the dense table; a row opens the
 * detail dialog (?product=). Cost, stock value and margin only for roles allowed to
 * see cost (admins and Building Managers).
 */
export function ProductsTab() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const openProductId = searchParams.get('product')
  const { canSeeCost } = useShopPermissions()

  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter | 'all'>('all')
  const [deleting, setDeleting] = useState<SaleProductRow | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(t)
  }, [searchTerm])

  const { data: categories = [] } = useShopProductCategories()
  const valuation = useShopProductValuation(canSeeCost)
  const valueById = useMemo(() => {
    const m = new Map<string, ProductValuationItem>()
    for (const v of valuation.data?.items ?? []) m.set(v.itemId, v)
    return m
  }, [valuation.data])

  const queryParams = useMemo(() => {
    const p = new URLSearchParams({ take: '200', sortBy: 'name', sortOrder: 'asc' })
    if (debouncedSearch) p.set('search', debouncedSearch)
    if (categoryFilter !== 'all') p.set('categoryId', categoryFilter)
    if (statusFilter !== 'all') p.set('status', statusFilter)
    return p.toString()
  }, [debouncedSearch, categoryFilter, statusFilter])

  const { data, isLoading, isFetching, isPlaceholderData, error } = useShopProducts(queryParams)
  const products = data?.products ?? []
  const summary = data?.summary
  const filtered = !!debouncedSearch || categoryFilter !== 'all' || statusFilter !== 'all'

  const all = useAllShopProducts()
  const month = useSalesThisMonth()
  const allProducts = all.data?.products ?? []
  const allSummary = all.data?.summary
  const retailValue = allProducts.reduce((s, p) => s + p.quantityOnHand * p.sellingPrice, 0)
  const stockValue = valuation.data?.totals.value ?? 0
  // Profit if the stock that has a cost sold at today's price.
  const potentialProfit = allProducts.reduce((s, p) => {
    const v = valueById.get(p.id)
    if (!v) return s
    return s + (v.quantity - v.costMissingQuantity) * p.sellingPrice - v.value
  }, 0)
  const costLoading = canSeeCost && valuation.isLoading

  const pillCount = (v: StockStatusFilter | 'all') =>
    !summary ? null : v === 'all' ? summary.total : v === 'LOW' ? summary.low : v === 'OUT' ? summary.out : summary.expiringSoon

  const openProduct = (id: string | null) => {
    const p = new URLSearchParams(searchParams.toString())
    if (id) p.set('product', id)
    else p.delete('product')
    const qs = p.toString()
    router.replace(`/dashboard/admin/pos/products${qs ? `?${qs}` : ''}`, { scroll: false })
  }

  const clearFilters = () => {
    setSearchTerm('')
    setDebouncedSearch('')
    setCategoryFilter('all')
    setStatusFilter('all')
  }

  const totals = products.reduce(
    (t, p) => {
      t.retail += p.quantityOnHand * p.sellingPrice
      t.value += valueById.get(p.id)?.value ?? 0
      return t
    },
    { retail: 0, value: 0 },
  )

  return (
    <div className="space-y-4">
      <KpiGrid>
        {canSeeCost ? (
          <KpiCard
            label="Stock value"
            icon={<Coins />}
            tone="brand"
            value={money(stockValue)}
            sub={`at cost · ${money(retailValue)} at selling price`}
            loading={costLoading || all.isLoading}
          />
        ) : (
          <KpiCard
            label="Retail value"
            icon={<Coins />}
            tone="brand"
            value={money(retailValue)}
            sub={`${allSummary?.total ?? 0} products at selling price`}
            loading={all.isLoading}
          />
        )}
        {canSeeCost ? (
          <KpiCard
            label="Potential profit"
            icon={<TrendingUp />}
            value={money(potentialProfit)}
            tone={potentialProfit < 0 ? 'rose' : 'emerald'}
            sub={retailValue > 0 ? `${Math.round((potentialProfit / retailValue) * 100)}% of selling price` : 'if all stock sells'}
            loading={costLoading || all.isLoading}
          />
        ) : (
          <KpiCard label="Products" icon={<Boxes />} value={allSummary?.total ?? 0} sub="for sale in the Shop" loading={all.isLoading} />
        )}
        <KpiCard
          label="Low or out"
          icon={<AlertTriangle />}
          value={(allSummary?.low ?? 0) + (allSummary?.out ?? 0)}
          tone={(allSummary?.out ?? 0) > 0 ? 'rose' : (allSummary?.low ?? 0) > 0 ? 'amber' : undefined}
          sub={allSummary ? `${allSummary.low} low · ${allSummary.out} out · ${allSummary.expiringSoon} expiring` : undefined}
          loading={all.isLoading}
          active={statusFilter === 'LOW' || statusFilter === 'OUT'}
          onClick={() => setStatusFilter(statusFilter === 'LOW' ? 'OUT' : 'LOW')}
        />
        <KpiCard
          label="Sold this month"
          icon={<ShoppingCart />}
          value={money(month.total)}
          sub={`${month.count} sale${month.count === 1 ? '' : 's'}${month.capped ? ' · latest 200 summed' : ''}`}
          loading={month.loading}
          onClick={() => router.push('/dashboard/admin/pos?tab=sales')}
        />
      </KpiGrid>

      <section className={cn(surface, 'overflow-hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
          <SearchField value={searchTerm} onChange={setSearchTerm} placeholder="Search products" className="sm:w-64" />
          <div className="w-full sm:w-48">
            <SearchableSelect
              value={categoryFilter}
              onValueChange={setCategoryFilter}
              placeholder="Category"
              searchPlaceholder="Search categories…"
              emptyText="No categories found."
              className={fieldCls}
              options={[{ value: 'all', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
            />
          </div>
          <Segmented
            ariaLabel="Stock status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_PILLS.map((p) => ({ value: p.value, label: p.label, count: pillCount(p.value) ?? undefined }))}
          />
          {filtered ? (
            <Button variant="ghost" size="sm" className="ml-auto text-slate-500" onClick={clearFilters}>
              <X /> Clear
            </Button>
          ) : null}
        </div>

        {error ? (
          <EmptyState
            icon={<AlertCircle />}
            title="Could not load products"
            body={error instanceof Error ? error.message : 'Unexpected error'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Product</th>
                  <th className={cn(th, 'hidden md:table-cell')}>Category</th>
                  <th className={cn(th, 'text-right')}>On hand</th>
                  <th className={cn(th, 'text-right')}>Price</th>
                  {canSeeCost ? (
                    <>
                      <th className={cn(th, 'hidden text-right lg:table-cell')}>Avg cost</th>
                      <th className={cn(th, 'hidden text-right md:table-cell')}>Margin</th>
                      <th className={cn(th, 'hidden text-right sm:table-cell')}>Stock value</th>
                    </>
                  ) : null}
                  <th className={cn(th, 'hidden lg:table-cell')}>Status</th>
                  <th className="w-10" />
                </tr>
              </thead>
              {isLoading ? (
                <TableSkeleton canSeeCost={canSeeCost} />
              ) : (
                <tbody
                  className={cn(
                    'divide-y divide-slate-100 transition-opacity duration-150',
                    isFetching && isPlaceholderData && 'opacity-60',
                  )}
                >
                  {products.map((p) => (
                    <ProductRow
                      key={p.id}
                      product={p}
                      canSeeCost={canSeeCost}
                      valuation={valueById.get(p.id)}
                      valueLoading={costLoading}
                      onView={() => openProduct(p.id)}
                      onDelete={() => setDeleting(p)}
                    />
                  ))}
                </tbody>
              )}
              {!isLoading && products.length > 0 ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td}>
                      {products.length} product{products.length === 1 ? '' : 's'}
                      {data && data.total > products.length ? (
                        <span className="ml-1 font-normal text-slate-400">of {data.total}</span>
                      ) : null}
                    </td>
                    <td className="hidden md:table-cell" />
                    <td />
                    <td className={cn(td, num, 'font-normal text-slate-500')} title="On hand × selling price">
                      {money(totals.retail)}
                    </td>
                    {canSeeCost ? (
                      <>
                        <td className="hidden lg:table-cell" />
                        <td className="hidden md:table-cell" />
                        <td className={cn(td, num, 'hidden text-slate-900 sm:table-cell')}>
                          {costLoading ? '…' : money(totals.value)}
                        </td>
                      </>
                    ) : null}
                    <td className="hidden lg:table-cell" />
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!isLoading && products.length === 0 ? (
              filtered ? (
                <EmptyState
                  icon={<Search />}
                  title="No products match"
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
                  title="No Shop Products yet"
                  body="Add what the Shop sells to Tenants, with its selling price and opening stock."
                  action={
                    <Button size="sm" asChild>
                      <Link href="/dashboard/admin/pos/products/new">New product</Link>
                    </Button>
                  }
                />
              )
            ) : null}
          </div>
        )}
      </section>

      <ProductDetailDialog productId={openProductId} onClose={() => openProduct(null)} />
      {deleting ? (
        <DeleteProductDialog
          product={deleting}
          open={!!deleting}
          onOpenChange={(o) => (!o ? setDeleting(null) : undefined)}
        />
      ) : null}
    </div>
  )
}

function ProductRow({
  product,
  canSeeCost,
  valuation,
  valueLoading,
  onView,
  onDelete,
}: {
  product: SaleProductRow
  canSeeCost: boolean
  valuation?: ProductValuationItem
  valueLoading: boolean
  onView: () => void
  onDelete: () => void
}) {
  const level = product.stockStatus?.level
  const unit = product.baseUnit?.name ?? product.unitOfMeasure
  const avg = avgCostOf(valuation)
  const margin = avg != null ? product.sellingPrice - avg : null
  const marginPct = margin != null && product.sellingPrice > 0 ? Math.round((margin / product.sellingPrice) * 100) : null

  return (
    <tr
      className="group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none"
      onClick={onView}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onView()
        }
      }}
      tabIndex={0}
      aria-label={`Open ${product.name}`}
    >
      <td className={cn(td, 'max-w-[16rem]')}>
        <div className="truncate font-medium text-slate-900">{product.name}</div>
        <div className="truncate text-[11px] text-slate-500">
          <span className="md:hidden">{product.category.name}</span>
          {!product.isActive ? <span className="ml-1 text-slate-400">(inactive)</span> : null}
        </div>
        {product.stockStatus?.badges.length ? (
          <div className="mt-1 flex flex-wrap gap-1 lg:hidden">
            <StockStatusBadges status={product.stockStatus} />
          </div>
        ) : null}
      </td>
      <td className={cn(td, 'hidden text-slate-600 md:table-cell')}>{product.category.name}</td>
      <td className={cn(td, num, 'whitespace-nowrap')}>
        <span className={cn('font-medium', level === 'OUT' ? 'text-rose-700' : level === 'LOW' ? 'text-amber-700' : 'text-slate-900')}>
          {qty(product.quantityOnHand)}
        </span>
        <span className="ml-1 text-xs text-slate-400">{unit}</span>
      </td>
      <td className={cn(td, num, 'whitespace-nowrap text-slate-900')}>{money(product.sellingPrice)}</td>
      {canSeeCost ? (
        <>
          <td className={cn(td, num, 'hidden whitespace-nowrap text-slate-600 lg:table-cell')}>
            {valueLoading ? <SkeletonBar className="ml-auto h-4 w-14" /> : avg != null ? unitCost(avg) : '—'}
          </td>
          <td className={cn(td, num, 'hidden whitespace-nowrap md:table-cell')}>
            {valueLoading ? (
              <SkeletonBar className="ml-auto h-4 w-16" />
            ) : margin != null ? (
              <>
                <span className={margin < 0 ? 'text-rose-700' : 'text-emerald-700'}>{money(margin)}</span>
                {marginPct != null ? <span className="ml-1 text-[11px] text-slate-400">{marginPct}%</span> : null}
              </>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </td>
          <td className={cn(td, num, 'hidden whitespace-nowrap text-slate-900 sm:table-cell')}>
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
        </>
      ) : null}
      <td className={cn(td, 'hidden lg:table-cell')}>
        <div className="flex flex-wrap gap-1">
          {product.stockStatus?.badges.length ? (
            <StockStatusBadges status={product.stockStatus} />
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
              aria-label={`Actions for ${product.name}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onView}>
              <Eye /> View
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={`/dashboard/admin/pos/products/${product.id}/edit`}>
                <Pencil /> Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={`/dashboard/admin/pos/products/stock-in?productId=${product.id}`}>
                <ArrowDownLeft /> Stock In
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onClick={onDelete}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function TableSkeleton({ canSeeCost }: { canSeeCost: boolean }) {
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
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-14" />
          </td>
          {canSeeCost ? (
            <>
              <td className={cn(td, 'hidden lg:table-cell')}>
                <SkeletonBar className="ml-auto h-4 w-14" />
              </td>
              <td className={cn(td, 'hidden md:table-cell')}>
                <SkeletonBar className="ml-auto h-4 w-16" />
              </td>
              <td className={cn(td, 'hidden sm:table-cell')}>
                <SkeletonBar className="ml-auto h-4 w-16" />
              </td>
            </>
          ) : null}
          <td className={cn(td, 'hidden lg:table-cell')}>
            <SkeletonBar className="h-5 w-16" />
          </td>
          <td className="w-10" />
        </tr>
      ))}
    </tbody>
  )
}
