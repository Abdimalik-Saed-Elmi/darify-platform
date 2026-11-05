'use client'

import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SkeletonBar } from './primitives'
import { shadowCard } from './tokens'

/** A responsive grid of KPI cards; 2 columns on phones. */
export function KpiGrid({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-3',
        cols === 2 && 'sm:grid-cols-2',
        cols === 3 && 'sm:grid-cols-3',
        cols === 4 && 'lg:grid-cols-4',
        cols === 5 && 'sm:grid-cols-3 lg:grid-cols-5',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** @deprecated alias of KpiGrid. */
export const KpiStrip = KpiGrid

export type KpiTone = 'amber' | 'rose' | 'emerald' | 'orange' | 'brand'

/**
 * One headline figure: label, optional icon chip, big tabular value and a
 * hint line (with optional trend arrow). Keeps its height while loading.
 * Clickable cards act as filters (`active` shows the brand ring).
 */
export function KpiCard({
  label,
  value,
  sub,
  icon,
  tone,
  trend,
  loading,
  active,
  onClick,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  icon?: ReactNode
  tone?: KpiTone
  /** Direction arrow shown before `sub`. */
  trend?: 'up' | 'down' | 'flat'
  loading?: boolean
  active?: boolean
  onClick?: () => void
  className?: string
}) {
  const Comp = onClick ? 'button' : 'div'
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? !!active : undefined}
      className={cn(
        'group relative min-w-0 rounded-xl border border-slate-200/80 bg-white p-4 text-left transition-all duration-200 dark:border-border dark:bg-card',
        shadowCard,
        onClick &&
          'hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_2px_4px_rgba(15,23,42,0.04),0_8px_20px_-8px_rgba(15,23,42,0.15)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
        active && 'border-primary/50 ring-2 ring-primary/15 dark:border-primary/60',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-[13px] font-medium text-slate-500 dark:text-muted-foreground">{label}</p>
        {icon ? (
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition-colors [&_svg]:h-4 [&_svg]:w-4 dark:bg-muted',
              (tone === 'brand' || tone === 'orange' || active) && 'bg-orange-50 text-orange-600 dark:bg-orange-500/10',
              tone === 'emerald' && 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10',
              tone === 'amber' && 'bg-amber-50 text-amber-600 dark:bg-amber-500/10',
              tone === 'rose' && 'bg-rose-50 text-rose-600 dark:bg-rose-500/10',
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className={cn('flex h-8 items-center', icon ? 'mt-0.5' : 'mt-1.5')}>
        {loading ? (
          <SkeletonBar className="h-6 w-28" />
        ) : (
          <p
            className={cn(
              'truncate text-[22px] font-semibold leading-none tracking-tight tabular-nums text-slate-900 dark:text-foreground sm:text-2xl',
              tone === 'amber' && 'text-amber-700',
              tone === 'rose' && 'text-rose-700',
              tone === 'emerald' && 'text-emerald-700',
              tone === 'orange' && 'text-orange-700',
            )}
          >
            {value}
          </p>
        )}
      </div>
      <div className="mt-1.5 flex h-4 items-center gap-1 truncate text-xs text-slate-500 dark:text-muted-foreground">
        {loading ? (
          <SkeletonBar className="h-3 w-32" />
        ) : (
          <>
            {trend === 'up' ? <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden /> : null}
            {trend === 'down' ? <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden /> : null}
            <span className="truncate">{sub}</span>
          </>
        )}
      </div>
    </Comp>
  )
}

/** @deprecated alias of KpiCard. */
export const KpiCell = KpiCard

/** A compact label/value tile for stats inside a dialog. */
export function StatTile({
  label,
  value,
  sub,
  tone,
  loading,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  tone?: 'amber' | 'rose' | 'emerald'
  loading?: boolean
  className?: string
}) {
  return (
    <div className={cn('min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-3 dark:border-border dark:bg-muted/40', className)}>
      <p className="truncate text-xs font-medium text-slate-500 dark:text-muted-foreground">{label}</p>
      <div className="mt-1 h-6">
        {loading ? (
          <SkeletonBar className="h-5 w-20" />
        ) : (
          <p
            className={cn(
              'truncate text-lg font-semibold leading-6 tabular-nums text-slate-900 dark:text-foreground',
              tone === 'amber' && 'text-amber-700',
              tone === 'rose' && 'text-rose-700',
              tone === 'emerald' && 'text-emerald-700',
            )}
          >
            {value}
          </p>
        )}
      </div>
      {sub !== undefined ? (
        <div className="mt-0.5 h-4 truncate text-[11px] text-slate-500 dark:text-muted-foreground">{loading ? <SkeletonBar className="h-3 w-16" /> : sub}</div>
      ) : null}
    </div>
  )
}
