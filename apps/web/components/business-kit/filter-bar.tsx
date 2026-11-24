'use client'

import type { ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { segmentedItem, segmentedList } from './tokens'

/** Toolbar row: search on the left, filters, then trailing actions. */
export function FilterBar({ children, actions, className }: { children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center', className)}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

/** A search input with icon, clear button and optional key hint. */
export function SearchField({
  value,
  onChange,
  placeholder = 'Search…',
  className,
  inputRef,
  hint,
  autoFocus,
  onKeyDown,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  className?: string
  inputRef?: React.Ref<HTMLInputElement>
  hint?: ReactNode
  autoFocus?: boolean
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
}) {
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={value}
        autoFocus={autoFocus}
        onKeyDown={onKeyDown}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-16 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow] placeholder:text-slate-400 focus:border-primary focus:ring-[3px] focus:ring-primary/15 [&::-webkit-search-cancel-button]:hidden dark:border-input dark:bg-input/30 dark:text-foreground"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          hint
        )}
      </div>
    </div>
  )
}

export type SegmentOption<T extends string> = { value: T; label: ReactNode; count?: number; icon?: ReactNode }

/** Segmented pills (status filter, method picker) with optional counts. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'sm',
  ariaLabel,
}: {
  value: T
  onChange: (v: T) => void
  options: SegmentOption<T>[]
  className?: string
  size?: 'sm' | 'md'
  ariaLabel?: string
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn(segmentedList, 'max-w-full overflow-x-auto [scrollbar-width:none]', className)}>
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-active={active}
            onClick={() => onChange(o.value)}
            className={cn(segmentedItem, size === 'md' && 'h-8 px-3 text-sm', '[&_svg]:h-3.5 [&_svg]:w-3.5')}
          >
            {o.icon}
            {o.label}
            {o.count !== undefined ? (
              <span
                className={cn(
                  'rounded-full px-1.5 text-[10px] font-semibold tabular-nums leading-4',
                  active ? 'bg-slate-900 text-white dark:bg-foreground dark:text-background' : 'bg-slate-200/80 text-slate-600 dark:bg-muted dark:text-muted-foreground',
                )}
              >
                {o.count}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
