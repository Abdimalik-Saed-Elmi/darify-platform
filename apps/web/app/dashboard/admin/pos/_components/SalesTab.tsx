'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, ChevronLeft, ChevronRight, Receipt, Search, X, TrendingUp, Banknote, Clock, BookOpen } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useRouter } from '@/lib/portal-nav'
import { apiFetch } from '@/lib/api-client'
import { tenantDisplayName } from '@/lib/tenant-display'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { TenantRow } from '../../tenants/_components/types'
import type { SaleProductCategoryRow } from '../products/_components/types'
import type { PosSaleRow } from './types'
import { isSaleVoided } from './types'
import { useSalesThisMonth, useShopAccounts, useShopSales } from './shop-data'
import { SaleDetailDialog } from './SaleDetailDialog'
import {
  EmptyState,
  SkeletonBar,
  fieldCls,
  money,
  num,
  shortDate,
  td,
  th,
  timeOnly,
  surface,
  tfootRow,
  KpiCard,
  KpiGrid,
  SearchField,
  Segmented,
} from '@/components/business-kit'
import { SaleStatusBadge } from './SaleStatusBadge'
import { DateInput } from "@/components/ui/date-input"

type StatusFilter = 'all' | 'PAID' | 'PARTIAL_PAID' | 'CUSTOMER_ACCOUNT' | 'VOIDED'
const STATUS_PILLS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'PAID', label: 'Paid' },
  { value: 'PARTIAL_PAID', label: 'Part paid' },
  { value: 'CUSTOMER_ACCOUNT', label: 'Shop Account' },
  { value: 'VOIDED', label: 'Voided' },
]
const PAGE_SIZE = 50

/** The Sales list: KPI strip, filters, dense table; a row opens the sale detail dialog (?sale=). */
export function SalesTab() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const openSaleId = searchParams.get('sale')

  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [tenantId, setTenantId] = useState('all')
  const [categoryId, setCategoryId] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [page, setPage] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(t)
  }, [searchTerm])
  useEffect(() => setPage(0), [debouncedSearch, status, tenantId, categoryId, dateFrom, dateTo])

  const { data: tenants = [] } = useQuery({
    queryKey: ['tenants', 'picker', 'all-100'],
    queryFn: async () => {
      const res = await apiFetch<TenantRow[]>('/api/v1/admin/tenants?limit=100')
      if (!res.success) throw new Error(res.error || 'Failed to load tenants')
      return res.data || []
    },
    staleTime: 60_000,
  })
  const { data: categories = [] } = useQuery({
    queryKey: ['sale-product-categories', 'active'],
    queryFn: async () => {
      const res = await apiFetch<SaleProductCategoryRow[]>('/api/v1/admin/pos/products/categories')
      if (!res.success) throw new Error(res.error || 'Failed to load categories')
      return res.data || []
    },
    staleTime: 60_000,
  })

  const queryParams = useMemo(() => {
    const p = new URLSearchParams({
      take: String(PAGE_SIZE),
      skip: String(page * PAGE_SIZE),
      sortBy: 'soldAt',
      sortOrder: 'desc',
    })
    if (debouncedSearch) p.set('search', debouncedSearch)
    if (tenantId !== 'all') p.set('tenantId', tenantId)
    if (categoryId !== 'all') p.set('categoryId', categoryId)
    if (status === 'VOIDED') p.set('status', 'VOIDED')
    else if (status !== 'all') {
      p.set('paymentStatus', status)
      p.set('status', 'COMPLETED')
    }
    if (dateFrom) p.set('dateFrom', dateFrom)
    if (dateTo) p.set('dateTo', dateTo)
    return p.toString()
  }, [debouncedSearch, tenantId, categoryId, status, dateFrom, dateTo, page])

  const { data, isLoading, isFetching, isPlaceholderData, error } = useShopSales(queryParams)
  const sales = data?.sales ?? []
  const total = data?.total ?? 0
  const pages = Math.max(1, data?.pages ?? 1)
  const filtered =
    !!debouncedSearch || status !== 'all' || tenantId !== 'all' || categoryId !== 'all' || !!dateFrom || !!dateTo

  const month = useSalesThisMonth()
  const accounts = useShopAccounts('hasBalance=true')
  const owedOnAccounts = (accounts.data ?? []).reduce((s, a) => s + a.outstandingBalance, 0)

  const openSale = (id: string | null) => {
    const p = new URLSearchParams(searchParams.toString())
    p.set('tab', 'sales')
    if (id) p.set('sale', id)
    else p.delete('sale')
    router.replace(`/dashboard/admin/pos?${p.toString()}`, { scroll: false })
  }

  const clearFilters = () => {
    setSearchTerm('')
    setDebouncedSearch('')
    setStatus('all')
    setTenantId('all')
    setCategoryId('all')
    setDateFrom('')
    setDateTo('')
  }

  const live = sales.filter((s) => !isSaleVoided(s))
  const pageTotals = {
    total: live.reduce((s, x) => s + x.grandTotal, 0),
    paid: live.reduce((s, x) => s + x.amountPaid, 0),
    owed: live.reduce((s, x) => s + x.amountOwed, 0),
  }

  return (
    <div className="space-y-4">
      <KpiGrid>
        <KpiCard
          label="Sales this month"
          icon={<TrendingUp />}
          tone="brand"
          value={money(month.total)}
          sub={`${month.count} sale${month.count === 1 ? '' : 's'}${month.capped ? ' · latest 200 summed' : ''}`}
          loading={month.loading}
        />
        <KpiCard
          label="Paid this month"
          icon={<Banknote />}
          value={money(month.paid)}
          tone="emerald"
          sub={month.discount > 0 ? `${money(month.discount)} given as discount` : 'into Cash & Bank'}
          loading={month.loading}
        />
        <KpiCard
          label="Owed this month"
          icon={<Clock />}
          value={money(month.owed)}
          tone={month.owed > 0 ? 'amber' : undefined}
          sub="put on Shop Accounts"
          loading={month.loading}
        />
        <KpiCard
          label="Shop Accounts owe"
          icon={<BookOpen />}
          value={money(owedOnAccounts)}
          tone={owedOnAccounts > 0 ? 'amber' : undefined}
          sub={`${accounts.data?.length ?? 0} Tenant${accounts.data?.length === 1 ? '' : 's'} · all time`}
          loading={accounts.isLoading}
          onClick={() => router.replace('/dashboard/admin/pos?tab=ledger', { scroll: false })}
        />
      </KpiGrid>

      <section className={cn(surface, 'overflow-hidden')}>
        <div className="space-y-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Sale #, Tenant, Unit, product"
              className="sm:w-64"
            />
            <Segmented<StatusFilter> ariaLabel="Status" value={status} onChange={setStatus} options={STATUS_PILLS} />
            {filtered ? (
              <Button variant="ghost" size="sm" className="ml-auto text-slate-500" onClick={clearFilters}>
                <X /> Clear
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <div className="col-span-2 sm:w-52">
              <SearchableSelect
                value={tenantId}
                onValueChange={setTenantId}
                placeholder="Tenant"
                searchPlaceholder="Search Tenants…"
                className={fieldCls}
                options={[
                  { value: 'all', label: 'All Tenants' },
                  ...tenants.map((t) => ({ value: t.id, label: tenantDisplayName(t) })),
                ]}
              />
            </div>
            <div className="col-span-2 sm:w-44">
              <SearchableSelect
                value={categoryId}
                onValueChange={setCategoryId}
                placeholder="Category"
                className={fieldCls}
                options={[
                  { value: 'all', label: 'All categories' },
                  ...categories.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="shrink-0">From</span>
              <DateInput
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className={cn(fieldCls, 'sm:w-36')}
                aria-label="From date"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="shrink-0">To</span>
              <DateInput
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className={cn(fieldCls, 'sm:w-36')}
                aria-label="To date"
              />
            </label>
          </div>
        </div>

        {error ? (
          <EmptyState
            icon={<AlertCircle />}
            title="Could not load sales"
            body={error instanceof Error ? error.message : 'Unexpected error'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Sale</th>
                  <th className={cn(th, 'hidden md:table-cell')}>Date</th>
                  <th className={cn(th, 'hidden sm:table-cell')}>Tenant</th>
                  <th className={cn(th, 'text-right')}>Total</th>
                  <th className={cn(th, 'hidden text-right md:table-cell')}>Paid</th>
                  <th className={cn(th, 'hidden text-right sm:table-cell')}>Owed</th>
                  <th className={cn(th, 'hidden lg:table-cell')}>Status</th>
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
                  {sales.map((s) => (
                    <SaleRow key={s.id} sale={s} onOpen={() => openSale(s.id)} />
                  ))}
                </tbody>
              )}
              {!isLoading && sales.length > 0 ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td} colSpan={1}>
                      {sales.length} of {total}
                      <span className="ml-1 hidden font-normal text-slate-400 sm:inline">· voided not summed</span>
                    </td>
                    <td className="hidden md:table-cell" />
                    <td className="hidden sm:table-cell" />
                    <td className={cn(td, num, 'text-slate-900')}>{money(pageTotals.total)}</td>
                    <td className={cn(td, num, 'hidden text-emerald-700 md:table-cell')}>{money(pageTotals.paid)}</td>
                    <td className={cn(td, num, 'hidden text-amber-700 sm:table-cell')}>{money(pageTotals.owed)}</td>
                    <td className="hidden lg:table-cell" />
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!isLoading && sales.length === 0 ? (
              filtered ? (
                <EmptyState
                  icon={<Search />}
                  title="No sales match"
                  body="Try another search or clear the filters."
                  action={
                    <Button variant="outline" size="sm" className="border-slate-300" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={<Receipt />}
                  title="No sales yet"
                  body="Sales made on the New sale screen show up here."
                  action={
                    <Button size="sm" onClick={() => router.replace('/dashboard/admin/pos', { scroll: false })}>
                      New sale
                    </Button>
                  }
                />
              )
            ) : null}
          </div>
        )}

        {pages > 1 ? (
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500">
            <span>
              Page {page + 1} of {pages}
            </span>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-8 border-slate-300 bg-white"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft /> Newer
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 border-slate-300 bg-white"
                disabled={page + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Older <ChevronRight />
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <SaleDetailDialog saleId={openSaleId} onClose={() => openSale(null)} />
    </div>
  )
}

function SaleRow({ sale, onOpen }: { sale: PosSaleRow; onOpen: () => void }) {
  const voided = isSaleVoided(sale)
  return (
    <tr
      className={cn(
        'group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none',
        voided && 'text-slate-400',
      )}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      aria-label={`Open sale ${sale.saleNumber}`}
    >
      <td className={td}>
        <div className={cn('font-mono text-[13px] font-medium', voided ? 'text-slate-400' : 'text-slate-900')}>
          {sale.saleNumber}
        </div>
        <div className="truncate text-[11px] text-slate-500 md:hidden">{shortDate(sale.soldAt)}</div>
        <div className="max-w-[11rem] truncate text-[11px] text-slate-500 sm:hidden">{tenantDisplayName(sale.tenant)}</div>
        <div className="mt-1 lg:hidden">
          <SaleStatusBadge paymentStatus={sale.paymentStatus} status={sale.status} />
        </div>
      </td>
      <td className={cn(td, 'hidden whitespace-nowrap md:table-cell')}>
        <div className={voided ? '' : 'text-slate-700'}>{shortDate(sale.soldAt)}</div>
        <div className="text-[11px] text-slate-400">{timeOnly(sale.soldAt)}</div>
      </td>
      <td className={cn(td, 'hidden max-w-[14rem] sm:table-cell')}>
        <div className={cn('truncate font-medium', voided ? '' : 'text-slate-900')}>{tenantDisplayName(sale.tenant)}</div>
        <div className="truncate text-[11px] text-slate-500">
          {sale.unit.building.name} · {sale.unit.unitNumber}
        </div>
      </td>
      <td className={cn(td, num, 'whitespace-nowrap font-medium', voided ? 'line-through decoration-rose-400' : 'text-slate-900')}>
        {money(sale.grandTotal)}
      </td>
      <td className={cn(td, num, 'hidden whitespace-nowrap md:table-cell', !voided && 'text-emerald-700')}>
        {money(sale.amountPaid)}
      </td>
      <td
        className={cn(
          td,
          num,
          'hidden whitespace-nowrap sm:table-cell',
          !voided && (sale.amountOwed > 0 ? 'text-amber-700' : 'text-slate-400'),
        )}
      >
        {money(sale.amountOwed)}
      </td>
      <td className={cn(td, 'hidden lg:table-cell')}>
        <SaleStatusBadge paymentStatus={sale.paymentStatus} status={sale.status} />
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
            <SkeletonBar className="h-4 w-20" />
            <SkeletonBar className="mt-1.5 h-3 w-16 md:hidden" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="h-4 w-24" />
            <SkeletonBar className="mt-1.5 h-3 w-12" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="h-4 w-32" />
            <SkeletonBar className="mt-1.5 h-3 w-20" />
          </td>
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-14" />
          </td>
          <td className={cn(td, 'hidden lg:table-cell')}>
            <SkeletonBar className="h-5 w-20" />
          </td>
        </tr>
      ))}
    </tbody>
  )
}
