'use client'

import { useMemo } from 'react'
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BarChart3, CalendarClock, CheckCircle2, ChevronRight, Coins, TrendingDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EXPIRING_SOON_WINDOW_DAYS, StockStatusBadges } from './StockStatusBadges'
import { useAllSupplies, useSupplyValuation, useUsedThisMonth } from './inventory-data'
import { useSupplyActions } from './SupplyActions'
import {
  EmptyState,
  KpiCard,
  KpiGrid,
  SkeletonBar,
  chartColors,
  money,
  qty,
  sectionTitleCls,
  surface,
} from '@/components/business-kit'
import type { InventoryItemRow, StockStatusFilter } from './types'

const BAR_COLOR = chartColors.brand
const MAX_CATEGORIES = 6
const CHART_HEIGHT = 216

/**
 * Top of the Supplies page: the KPI strip (variant A) and the stock value by
 * category chart with a "needs attention" list (variant C's strip). Figures are
 * company-wide; the table below follows the filters.
 */
export function SuppliesOverview({
  statusFilter,
  onStatusFilter,
}: {
  statusFilter: StockStatusFilter | 'all'
  onStatusFilter: (f: StockStatusFilter | 'all') => void
}) {
  const all = useAllSupplies()
  const valuation = useSupplyValuation()
  const used = useUsedThisMonth(all.data?.items)
  const summary = all.data?.summary
  const monthLabel = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <div className="space-y-4">
      <KpiGrid>
        <KpiCard
          label="Stock value"
          icon={<Coins />}
          tone="brand"
          loading={valuation.isLoading}
          value={valuation.data ? money(valuation.data.totals.value) : '—'}
          sub={
            valuation.error
              ? 'Not available'
              : valuation.data?.totals.costMissingQuantity
                ? 'At batch cost · some costs missing'
                : `${summary?.total ?? 0} Supplies · at batch cost`
          }
        />
        <KpiCard
          label="Low stock"
          icon={<AlertTriangle />}
          loading={all.isLoading}
          value={qty(summary?.low ?? 0)}
          tone={summary?.low ? 'amber' : undefined}
          sub={summary?.out ? `${summary.out} out of stock` : 'None out of stock'}
          active={statusFilter === 'LOW'}
          onClick={() => onStatusFilter(statusFilter === 'LOW' ? 'all' : 'LOW')}
        />
        <KpiCard
          label="Expiring soon"
          icon={<CalendarClock />}
          loading={all.isLoading}
          value={qty(summary?.expiringSoon ?? 0)}
          tone={summary?.expiringSoon ? 'orange' : undefined}
          sub={`Within ${EXPIRING_SOON_WINDOW_DAYS} days`}
          active={statusFilter === 'EXPIRING_SOON'}
          onClick={() => onStatusFilter(statusFilter === 'EXPIRING_SOON' ? 'all' : 'EXPIRING_SOON')}
        />
        <KpiCard
          label="Used this month"
          icon={<TrendingDown />}
          loading={used.loading}
          value={used.unavailable ? '—' : money(used.total)}
          sub={
            used.unavailable
              ? 'Too many Supplies to total here'
              : `${monthLabel} · ${used.count} use${used.count === 1 ? '' : 's'}${used.costMissing ? ' · some costs missing' : ''}`
          }
        />
      </KpiGrid>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <ValueByCategory valuation={valuation} />
        <NeedsAttention
          loading={all.isLoading}
          items={all.data?.items ?? []}
          onStatusFilter={onStatusFilter}
        />
      </div>
    </div>
  )
}

function Panel({
  title,
  aside,
  children,
}: {
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className={cn(surface, 'flex min-w-0 flex-col overflow-hidden')}>
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
        <h2 className={sectionTitleCls}>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  )
}

function ValueByCategory({ valuation }: { valuation: ReturnType<typeof useSupplyValuation> }) {
  const data = useMemo(() => {
    const byCategory = new Map<string, number>()
    for (const i of valuation.data?.items ?? []) {
      if (i.value <= 0) continue
      const key = i.categoryName || 'Uncategorised'
      byCategory.set(key, (byCategory.get(key) ?? 0) + i.value)
    }
    const sorted = [...byCategory.entries()]
      .map(([category, value]) => ({ category, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value)
    if (sorted.length <= MAX_CATEGORIES) return sorted
    const head = sorted.slice(0, MAX_CATEGORIES - 1)
    const other = sorted.slice(MAX_CATEGORIES - 1).reduce((s, r) => s + r.value, 0)
    return [...head, { category: 'Other', value: Math.round(other * 100) / 100 }]
  }, [valuation.data])

  return (
    <Panel
      title="Stock value by category"
      aside={<span className="text-[11px] text-slate-400">today, at batch cost</span>}
    >
      <div className="px-2 py-2" style={{ height: CHART_HEIGHT }}>
        {valuation.isLoading ? (
          <div className="flex h-full flex-col justify-around px-2" aria-busy>
            {[88, 64, 48, 36, 24].map((w, i) => (
              <div key={i} className="flex items-center gap-3">
                <SkeletonBar className="h-3 w-20 shrink-0" />
                <span className="block h-3.5 animate-pulse rounded bg-slate-200/80" style={{ width: `${w}%` }} />
              </div>
            ))}
          </div>
        ) : valuation.error ? (
          <EmptyState icon={<BarChart3 />} title="Stock value isn’t available" body={(valuation.error as Error).message} className="h-full py-0" />
        ) : data.length === 0 ? (
          <EmptyState icon={<BarChart3 />} title="No stock value yet" body="Stock In a Supply with a cost and it shows here." className="h-full py-0" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 76, bottom: 4, left: 0 }} barCategoryGap={8}>
              <XAxis type="number" hide domain={[0, 'dataMax']} />
              <YAxis
                type="category"
                dataKey="category"
                width={120}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 12, fill: '#475569' }}
                tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
              />
              <Tooltip
                cursor={{ fill: '#f1f5f9' }}
                formatter={(v) => [money(Number(v)), 'Stock value']}
                contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0', boxShadow: '0 4px 12px rgb(15 23 42 / 0.08)' }}
              />
              <Bar dataKey="value" fill={BAR_COLOR} radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive animationDuration={500}>
                <LabelList
                  dataKey="value"
                  position="right"
                  formatter={(v: unknown) => money(Number(v))}
                  style={{ fontSize: 11, fill: '#334155', fontVariantNumeric: 'tabular-nums' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  )
}

const LEVEL_RANK = { OUT: 0, LOW: 1, OK: 2 } as const

function NeedsAttention({
  loading,
  items,
  onStatusFilter,
}: {
  loading: boolean
  items: InventoryItemRow[]
  onStatusFilter: (f: StockStatusFilter | 'all') => void
}) {
  const { view } = useSupplyActions()
  const flagged = items
    .filter((i) => i.isActive && i.stockStatus?.badges.length)
    .sort(
      (a, b) =>
        LEVEL_RANK[a.stockStatus!.level] - LEVEL_RANK[b.stockStatus!.level] ||
        a.name.localeCompare(b.name),
    )
  const shown = flagged.slice(0, 5)

  return (
    <Panel
      title="Needs attention"
      aside={
        flagged.length ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
            {flagged.length}
          </span>
        ) : null
      }
    >
      <div style={{ minHeight: CHART_HEIGHT }} className="flex flex-col">
        {loading ? (
          <div className="divide-y divide-slate-100" aria-busy>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between px-4 py-3">
                <SkeletonBar className="h-4 w-32" />
                <SkeletonBar className="h-5 w-14" />
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 />}
            title="All stocked up"
            body="Nothing is low, out or expiring soon."
            className="flex-1 py-0"
          />
        ) : (
          <>
            <ul className="flex-1 divide-y divide-slate-100">
              {shown.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    onClick={() => view(i.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">{i.name}</span>
                      <span className="block text-xs tabular-nums text-slate-500">
                        {qty(i.quantityOnHand)} {i.baseUnit?.name ?? ''} on hand · min {qty(i.minimumStockLevel)}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      <StockStatusBadges status={i.stockStatus} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {flagged.length > shown.length ? (
              <button
                type="button"
                onClick={() => onStatusFilter(flagged.some((i) => i.stockStatus?.level === 'OUT') ? 'OUT' : 'LOW')}
                className={cn('flex items-center justify-center gap-1 border-t border-slate-100 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50')}
              >
                {flagged.length - shown.length} more <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  )
}
