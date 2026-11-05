'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CalendarX,
  CheckCircle2,
  FileStack,
  Layers,
  Plus,
  Search,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import Link from '@/lib/portal-link'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Card,
  EmptyState,
  KpiCard,
  KpiGrid,
  PageHeader,
  SearchField,
  Segmented,
  SkeletonBar,
  fieldCls,
  money,
  num,
  qty,
  td,
  th,
  surface,
  tfootRow,
} from '@/components/business-kit'
import {
  fmtDay,
  isMetered,
  periodText,
  UTILITY_LABEL,
  useBulkBillContext,
  useBulkBills,
  type BulkBillRow,
} from './bulk-bill-api'
import { BulkBillDetailDialog, BulkBillStatusBadge, UtilityIcon } from './BulkBillDetailDialog'
import { NewBulkBillDialog } from './NewBulkBillDialog'

type StatusFilter = 'ACTIVE' | 'OPEN' | 'OVERDUE' | 'PAID' | 'CANCELLED'

const STATUS_PILLS: { value: StatusFilter; label: string }[] = [
  { value: 'ACTIVE', label: 'All' },
  { value: 'OPEN', label: 'Owed' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

/** Bulk Utility Bills: KPI strip, filters, a dense table; a row opens the detail dialog. */
export function BulkBillsPage() {
  const context = useBulkBillContext()
  const [buildingId, setBuildingId] = useState('all')
  const [providerId, setProviderId] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('ACTIVE')
  const [fromMonth, setFromMonth] = useState('')
  const [toMonth, setToMonth] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)

  // Deep link from the books (?bill=<id>) opens that bill.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('bill')
    if (id) setViewing(id)
  }, [])

  const query = useMemo(() => {
    const p = new URLSearchParams()
    if (buildingId !== 'all') p.set('buildingId', buildingId)
    if (providerId !== 'all') p.set('utilityCompanyId', providerId)
    if (status !== 'ACTIVE') p.set('status', status)
    if (fromMonth) p.set('fromMonth', fromMonth)
    if (toMonth) p.set('toMonth', toMonth)
    if (search.trim()) p.set('search', search.trim())
    return p.toString()
  }, [buildingId, providerId, status, fromMonth, toMonth, search])

  const { data, isLoading, isFetching, isPlaceholderData, error } = useBulkBills(query)
  const rows = data?.rows ?? []
  const summary = data?.summary
  const filtered =
    buildingId !== 'all' || providerId !== 'all' || status !== 'ACTIVE' || !!fromMonth || !!toMonth || !!search.trim()
  const monthLabel = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const providers = context.data?.providers ?? []
  const activeProviders = providers.filter((p) => p.isActive)

  const clear = () => {
    setBuildingId('all')
    setProviderId('all')
    setStatus('ACTIVE')
    setFromMonth('')
    setToMonth('')
    setSearch('')
  }

  const totals = rows.reduce(
    (t, r) =>
      r.status === 'CANCELLED'
        ? t
        : { total: t.total + r.totalAmount, paid: t.paid + r.paidAmount, balance: t.balance + r.balance },
    { total: 0, paid: 0, balance: 0 },
  )

  if (context.data && !context.data.enabled) {
    return (
      <Card>
        <EmptyState
          className="py-20"
          icon={<Zap />}
          title="No in-house Utility Provider"
          body="Bulk Utility Bills are for electricity, water or waste the Company buys and sells to Tenants itself. Mark a Utility Provider as your own to start."
          action={
            <Button asChild size="sm" variant="outline" className="border-slate-300">
              <Link href="/dashboard/admin/utilities">Utility Providers</Link>
            </Button>
          }
        />
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<FileStack />}
        breadcrumbs={[{ label: 'Utilities', href: '/dashboard/admin/utilities' }, { label: 'Bulk Utility Bills' }]}
        title="Bulk Utility Bills"
        description="What Suppliers bill the Company for each Building's main meter or waste service, and what is still owed."
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="flex-1 border-slate-300 bg-white sm:flex-none">
              <Link href="/dashboard/admin/reports/utility-profit">
                <TrendingUp /> Utility profit
              </Link>
            </Button>
            <Button
              size="sm"
              className="flex-1 sm:flex-none"
              disabled={!activeProviders.length}
              onClick={() => setCreating(true)}
            >
              <Plus /> New bill
            </Button>
          </>
        }
      />

      <KpiGrid cols={4}>
        <KpiCard
          label="Owed to Suppliers"
          icon={<Wallet />}
          loading={isLoading}
          value={money(summary?.owed)}
          tone={summary?.owed ? 'amber' : undefined}
          sub={`${summary?.openCount ?? 0} bill${summary?.openCount === 1 ? '' : 's'} not fully paid`}
          active={status === 'OPEN'}
          onClick={() => setStatus(status === 'OPEN' ? 'ACTIVE' : 'OPEN')}
        />
        <KpiCard
          label="Overdue"
          icon={<CalendarX />}
          loading={isLoading}
          value={money(summary?.overdue)}
          tone={summary?.overdue ? 'rose' : undefined}
          sub={summary?.overdueCount ? `${summary.overdueCount} past the due date` : 'Nothing overdue'}
          active={status === 'OVERDUE'}
          onClick={() => setStatus(status === 'OVERDUE' ? 'ACTIVE' : 'OVERDUE')}
        />
        <KpiCard
          label="Paid this month"
          icon={<CheckCircle2 />}
          loading={isLoading}
          value={money(summary?.paidThisMonth)}
          tone={summary?.paidThisMonth ? 'emerald' : undefined}
          sub={`${monthLabel} · ${summary?.paymentsThisMonth ?? 0} payment${summary?.paymentsThisMonth === 1 ? '' : 's'}`}
        />
        <KpiCard
          label="In view"
          icon={<Layers />}
          loading={isLoading}
          value={money(totals.total)}
          sub={`${rows.length} bill${rows.length === 1 ? '' : 's'} · ${money(totals.balance)} balance`}
        />
      </KpiGrid>

      <section className={cn(surface, 'overflow-hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
          <SearchField value={search} onChange={setSearch} placeholder="Bill no. or notes" className="sm:w-52" />
          <div className="w-[calc(50%-0.25rem)] sm:w-44">
            <SearchableSelect
              value={buildingId}
              onValueChange={setBuildingId}
              placeholder="Building"
              searchPlaceholder="Search Buildings…"
              className={fieldCls}
              options={[
                { value: 'all', label: 'All Buildings' },
                ...(context.data?.buildings ?? []).map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <div className="w-[calc(50%-0.25rem)] sm:w-44">
            <SearchableSelect
              value={providerId}
              onValueChange={setProviderId}
              placeholder="Utility"
              searchPlaceholder="Search utilities…"
              className={fieldCls}
              options={[
                { value: 'all', label: 'All utilities' },
                ...providers.map((p) => ({ value: p.id, label: `${p.name} (${UTILITY_LABEL[p.type]})` })),
              ]}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              type="month"
              value={fromMonth}
              onChange={(e) => setFromMonth(e.target.value)}
              className={cn(fieldCls, 'w-36')}
              aria-label="Period from month"
            />
            <span className="text-slate-400">–</span>
            <Input
              type="month"
              value={toMonth}
              min={fromMonth || undefined}
              onChange={(e) => setToMonth(e.target.value)}
              className={cn(fieldCls, 'w-36')}
              aria-label="Period to month"
            />
          </div>
          <Segmented<StatusFilter> ariaLabel="Status" value={status} onChange={setStatus} options={STATUS_PILLS} />
          {filtered ? (
            <Button variant="ghost" size="sm" className="ml-auto text-slate-500" onClick={clear}>
              <X /> Clear
            </Button>
          ) : null}
        </div>

        {error ? (
          <EmptyState icon={<AlertCircle />} title="Could not load Bulk Utility Bills" body={(error as Error).message} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Period</th>
                  <th className={th}>Building</th>
                  <th className={cn(th, 'hidden md:table-cell')}>Utility</th>
                  <th className={cn(th, 'hidden text-right lg:table-cell')}>Usage</th>
                  <th className={cn(th, 'hidden text-right sm:table-cell')}>Total</th>
                  <th className={cn(th, 'hidden text-right lg:table-cell')}>Paid</th>
                  <th className={cn(th, 'text-right')}>Balance</th>
                  <th className={cn(th, 'hidden md:table-cell')}>Due</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              {isLoading || context.isLoading ? (
                <TableSkeleton />
              ) : (
                <tbody
                  className={cn(
                    'divide-y divide-slate-100 transition-opacity duration-150',
                    isFetching && isPlaceholderData && 'opacity-60',
                  )}
                >
                  {rows.map((r) => (
                    <BillRow key={r.id} bill={r} onOpen={() => setViewing(r.id)} />
                  ))}
                </tbody>
              )}
              {!isLoading && rows.length > 0 ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td} colSpan={2}>
                      {rows.length} bill{rows.length === 1 ? '' : 's'}
                    </td>
                    <td className="hidden md:table-cell" />
                    <td className="hidden lg:table-cell" />
                    <td className={cn(td, num, 'hidden sm:table-cell')}>{money(totals.total)}</td>
                    <td className={cn(td, num, 'hidden lg:table-cell')}>{money(totals.paid)}</td>
                    <td className={cn(td, num, 'text-slate-900')}>{money(totals.balance)}</td>
                    <td className="hidden md:table-cell" />
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!isLoading && !context.isLoading && rows.length === 0 ? (
              filtered ? (
                <EmptyState
                  icon={<Search />}
                  title="No bills match"
                  body="Try another Building, utility or period, or clear the filters."
                  action={
                    <Button variant="outline" size="sm" className="border-slate-300" onClick={clear}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={<FileStack />}
                  title="No Bulk Utility Bills yet"
                  body="Enter each Building's main meter bill (or waste fee) when the Supplier's bill arrives."
                  action={
                    <Button size="sm" disabled={!activeProviders.length} onClick={() => setCreating(true)}>
                      New bill
                    </Button>
                  }
                />
              )
            ) : null}
          </div>
        )}
      </section>

      <NewBulkBillDialog
        open={creating}
        onOpenChange={setCreating}
        context={context.data}
        onCreated={(id) => setViewing(id)}
      />
      <BulkBillDetailDialog billId={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

function BillRow({ bill, onOpen }: { bill: BulkBillRow; onOpen: () => void }) {
  const cancelled = bill.status === 'CANCELLED'
  return (
    <tr
      className={cn(
        'cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none',
        cancelled && 'text-slate-400',
      )}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      aria-label={`Open ${UTILITY_LABEL[bill.utilityType]} bill for ${bill.building.name}`}
    >
      <td className={cn(td, 'whitespace-nowrap')}>
        <div className={cn('font-medium text-slate-900', cancelled && 'text-slate-400 line-through')}>
          {periodText(bill.periodStart, bill.periodEnd)}
        </div>
        {bill.reference ? <div className="text-[11px] text-slate-500">No. {bill.reference}</div> : null}
      </td>
      <td className={cn(td, 'max-w-[12rem]')}>
        <div className="truncate">{bill.building.name}</div>
        <div className="truncate text-[11px] text-slate-500 md:hidden">{UTILITY_LABEL[bill.utilityType]}</div>
      </td>
      <td className={cn(td, 'hidden md:table-cell')}>
        <div className="flex items-center gap-2">
          <UtilityIcon type={bill.utilityType} className="h-6 w-6 [&_svg]:h-3.5 [&_svg]:w-3.5" />
          <span className="truncate">{bill.utilityCompany.name}</span>
        </div>
      </td>
      <td className={cn(td, num, 'hidden lg:table-cell text-slate-600')}>
        {isMetered(bill.utilityType) && bill.usage !== null ? (
          <>
            {qty(bill.usage)} <span className="text-[11px] text-slate-400">{bill.unitLabel}</span>
          </>
        ) : (
          <span className="text-slate-300">—</span>
        )}
      </td>
      <td className={cn(td, num, 'hidden sm:table-cell')}>{money(bill.totalAmount)}</td>
      <td className={cn(td, num, 'hidden lg:table-cell text-slate-600')}>{money(bill.paidAmount)}</td>
      <td className={cn(td, num, 'font-medium', !cancelled && bill.balance > 0 && (bill.overdue ? 'text-rose-700' : 'text-amber-700'))}>
        {cancelled ? '—' : money(bill.balance)}
      </td>
      <td className={cn(td, 'hidden whitespace-nowrap md:table-cell', bill.overdue ? 'text-rose-700' : 'text-slate-600')}>
        {bill.dueDate ? fmtDay(bill.dueDate) : <span className="text-slate-300">—</span>}
      </td>
      <td className={td}>
        <BulkBillStatusBadge status={bill.status} overdue={bill.overdue} />
      </td>
    </tr>
  )
}

function TableSkeleton() {
  return (
    <tbody aria-busy>
      {Array.from({ length: 6 }).map((_, i) => (
        <tr key={i} className="border-b border-slate-100">
          <td className={td}>
            <SkeletonBar className="h-4 w-20" />
          </td>
          <td className={td}>
            <SkeletonBar className="h-4 w-28" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="h-4 w-32" />
          </td>
          <td className={cn(td, 'hidden lg:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-14" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden lg:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="h-4 w-20" />
          </td>
          <td className={td}>
            <SkeletonBar className="h-5 w-16" />
          </td>
        </tr>
      ))}
    </tbody>
  )
}
