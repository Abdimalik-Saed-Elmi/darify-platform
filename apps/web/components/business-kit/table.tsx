'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SkeletonBar } from './primitives'
import { surface, td } from './tokens'

/**
 * The card that holds a data table: optional toolbar on top, a scroll area
 * whose header row sticks (use the `th` token), and an optional footer.
 * Pass `maxHeight` (e.g. "max-h-[640px]") to scroll inside the card.
 */
export function TableShell({
  toolbar,
  children,
  footer,
  className,
  maxHeight,
  bare,
}: {
  toolbar?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
  maxHeight?: string
  /** No card chrome (inside a dialog or another Section). */
  bare?: boolean
}) {
  return (
    <div className={cn(!bare && surface, 'overflow-hidden', className)}>
      {toolbar ? <div className="border-b border-slate-100 px-3 py-2.5 sm:px-4 dark:border-border">{toolbar}</div> : null}
      <div className={cn('scroll-nice overflow-x-auto', maxHeight && 'overflow-y-auto', maxHeight)}>{children}</div>
      {footer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500 dark:border-border dark:bg-muted/30 dark:text-muted-foreground">
          {footer}
        </div>
      ) : null}
    </div>
  )
}

/** The <table> element with the kit's base type. */
export function BizTable({ children, className }: { children: ReactNode; className?: string }) {
  return <table className={cn('w-full border-separate border-spacing-0 text-sm', className)}>{children}</table>
}

/** Placeholder rows that match the real row height, so nothing jumps. */
export function SkeletonRows({
  rows = 6,
  cols,
  widths,
}: {
  rows?: number
  cols: number
  /** Tailwind width class per column. */
  widths?: string[]
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} className="border-b border-slate-100 last:border-0 dark:border-border" aria-hidden>
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className={cn(td, 'border-b border-slate-100 dark:border-border')}>
              <SkeletonBar className={cn('h-4', widths?.[c] ?? (c === 0 ? 'w-40' : 'w-16'), c > 0 && !widths && 'ml-auto')} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}
