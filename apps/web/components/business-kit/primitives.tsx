'use client'

import type { ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { money } from './format'

/** A shimmering placeholder bar; size it with h-/w- classes. */
export function SkeletonBar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('block animate-pulse rounded-md bg-slate-200/70 dark:bg-muted', className)}
    />
  )
}

/** A keyboard key hint, e.g. <Kbd>/</Kbd>. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-slate-200 bg-white px-1 font-sans text-[10px] font-medium text-slate-500 shadow-[0_1px_0_0_#e2e8f0] dark:border-border dark:bg-muted dark:text-muted-foreground dark:shadow-none',
        className,
      )}
    >
      {children}
    </kbd>
  )
}

/** An amount, always tabular. `tone="auto"` reds negatives; `signed` adds a +. */
export function Money({
  value,
  className,
  tone,
  signed,
  muted0,
}: {
  value: number | null | undefined
  className?: string
  tone?: 'auto' | 'positive' | 'negative' | 'brand'
  signed?: boolean
  /** Show zero in the muted colour. */
  muted0?: boolean
}) {
  const n = value ?? 0
  return (
    <span
      className={cn(
        'tabular-nums',
        tone === 'auto' && n < 0 && 'text-rose-600',
        tone === 'positive' && 'text-emerald-700',
        tone === 'negative' && 'text-rose-600',
        tone === 'brand' && 'text-primary',
        muted0 && n === 0 && 'text-slate-400',
        className,
      )}
    >
      {signed && n > 0 ? '+' : ''}
      {money(n)}
    </span>
  )
}

export type PillTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'

const PILL: Record<PillTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-500/15 dark:bg-muted dark:text-muted-foreground',
  brand: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300',
  warning: 'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300',
  danger: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300',
  info: 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300',
}

/** A small semantic status label with a dot. Keep colour for real state only. */
export function StatusPill({
  tone = 'neutral',
  children,
  dot = true,
  className,
  title,
}: {
  tone?: PillTone
  children: ReactNode
  dot?: boolean
  className?: string
  title?: string
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset',
        PILL[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80" aria-hidden /> : null}
      {children}
    </span>
  )
}

/** A friendly empty state: layered icon medallion, title, hint and an action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
  compact,
}: {
  icon: ReactNode
  title: string
  body?: ReactNode
  action?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 text-center animate-in fade-in-0 duration-300',
        compact ? 'gap-2 py-8' : 'gap-3 py-14',
        className,
      )}
    >
      <div className="relative">
        <div className="absolute -inset-3 rounded-full bg-gradient-to-b from-slate-100 to-transparent dark:from-muted" aria-hidden />
        <div
          className={cn(
            'relative flex items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_4px_12px_-4px_rgba(15,23,42,0.12)] dark:border-border dark:bg-card',
            compact ? 'h-10 w-10 [&_svg]:h-5 [&_svg]:w-5' : 'h-12 w-12 [&_svg]:h-6 [&_svg]:w-6',
          )}
        >
          {icon}
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-[15px] font-semibold text-slate-900 dark:text-foreground">{title}</p>
        {body ? <p className="mx-auto max-w-sm text-sm leading-relaxed text-slate-500 dark:text-muted-foreground">{body}</p> : null}
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  )
}

/** A load error with an optional retry. */
export function ErrorState({ message, action, className }: { message: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-6 py-16 text-center', className)}>
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-500 dark:bg-rose-500/10">
        <AlertCircle className="h-5 w-5" />
      </div>
      <p className="max-w-sm text-sm text-slate-600 dark:text-muted-foreground">{message}</p>
      {action}
    </div>
  )
}

/** A label/value pair for detail grids. */
export function Field({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm text-slate-900 dark:text-foreground">{children}</dd>
    </div>
  )
}
