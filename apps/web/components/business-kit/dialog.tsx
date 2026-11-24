'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ErrorState, SkeletonBar } from './primitives'
import { sansHeadings } from './tokens'

/*
 * Centered dialogs. Every detail view and form opens in the middle of the
 * screen (never a side sheet). On phones the detail dialog fills the screen.
 *
 * - DetailDialog: wide record view with sticky header (eyebrow/status, title,
 *   subtitle, actions), scrollable body (put underline tabs in it with the
 *   `stickyTabsList` token) and an optional sticky footer.
 * - FormDialogContent: drop-in for ui/dialog DialogContent with the kit
 *   surface, neutral overlay and zoom/fade motion.
 */

const overlayCls =
  'fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200'

const motionCls =
  'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 duration-200 ease-out'

const closeBtnCls =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:hover:bg-muted'

const SIZES = {
  md: 'sm:max-w-2xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-4xl',
  '2xl': 'sm:max-w-5xl',
} as const

export type DetailDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Visible title. */
  title?: React.ReactNode
  /** Accessible title (always plain text, also used while loading). */
  a11yTitle: string
  subtitle?: React.ReactNode
  /** Pills shown above the title (status, type...). */
  eyebrow?: React.ReactNode
  /** Header buttons, left of the close button (own row on phones). */
  actions?: React.ReactNode
  /** Sticky footer (primary actions). */
  footer?: React.ReactNode
  /** Shows the header + body skeleton. */
  loading?: boolean
  error?: unknown
  /** A custom skeleton for the body while loading. */
  skeleton?: React.ReactNode
  size?: keyof typeof SIZES
  children?: React.ReactNode
  bodyClassName?: string
  /** The child fills the body height and scrolls itself (e.g. a cart panel). */
  fill?: boolean
}

export function DetailDialog({
  open,
  onOpenChange,
  title,
  a11yTitle,
  subtitle,
  eyebrow,
  actions,
  footer,
  loading,
  error,
  skeleton,
  size = 'xl',
  children,
  bodyClassName,
  fill,
}: DetailDialogProps) {
  const showHeaderSkeleton = loading && !error
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={overlayCls} />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-0 z-50 flex h-[100dvh] w-full flex-col overflow-hidden bg-white outline-none dark:bg-card',
            sansHeadings,
            'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[min(88dvh,920px)] sm:w-[calc(100%-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-slate-200/80 sm:shadow-[0_32px_80px_-16px_rgba(15,23,42,0.35),0_0_0_1px_rgba(15,23,42,0.03)] dark:sm:border-border',
            SIZES[size],
            fill && 'sm:h-[min(88dvh,820px)]',
            motionCls,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{a11yTitle}</DialogPrimitive.Title>
          <div className="flex shrink-0 items-start gap-3 border-b border-slate-200/80 bg-white px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-5 dark:border-border dark:bg-card">
            <div className="min-w-0 flex-1 space-y-1.5">
              {showHeaderSkeleton ? (
                <>
                  <SkeletonBar className="h-5 w-20 rounded-full" />
                  <SkeletonBar className="h-7 w-64 max-w-full" />
                  <SkeletonBar className="h-3.5 w-48" />
                </>
              ) : (
                <>
                  {eyebrow ? <div className="flex min-h-5 flex-wrap items-center gap-1.5">{eyebrow}</div> : null}
                  <div className="truncate font-sans text-xl font-semibold tracking-tight text-slate-900 dark:text-foreground">
                    {title ?? a11yTitle}
                  </div>
                  {subtitle ? <div className="text-sm text-slate-500 dark:text-muted-foreground">{subtitle}</div> : null}
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!loading && actions ? <div className="hidden items-center gap-1.5 sm:flex">{actions}</div> : null}
              <DialogPrimitive.Close className={closeBtnCls}>
                <X className="h-4 w-4" />
                <span className="sr-only">Close</span>
              </DialogPrimitive.Close>
            </div>
          </div>
          {!loading && actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-100 px-5 py-2 sm:hidden dark:border-border">
              {actions}
            </div>
          ) : null}
          <div className={cn('min-h-0 flex-1 overscroll-contain', fill ? 'overflow-hidden' : 'overflow-y-auto', bodyClassName)}>
            {error ? (
              <ErrorState message={error instanceof Error ? error.message : 'Could not load this record.'} />
            ) : loading ? (
              (skeleton ?? <DetailSkeleton />)
            ) : (
              <div className={cn('animate-in fade-in-0 duration-200', fill && 'h-full')}>{children}</div>
            )}
          </div>
          {footer && !loading && !error ? (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50/80 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 dark:border-border dark:bg-muted/30">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** Generic body skeleton: tab row, stat tiles and list rows. */
export function DetailSkeleton({ tabs = 3, stats = 4, rows = 4 }: { tabs?: number; stats?: number; rows?: number }) {
  return (
    <div aria-busy className="space-y-5 px-5 py-4 sm:px-6">
      {tabs ? (
        <div className="flex gap-6 border-b border-slate-100 pb-3 dark:border-border">
          {Array.from({ length: tabs }).map((_, i) => (
            <SkeletonBar key={i} className="h-4 w-20" />
          ))}
        </div>
      ) : null}
      {stats ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: stats }).map((_, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-slate-100 p-3 dark:border-border">
              <SkeletonBar className="h-3 w-16" />
              <SkeletonBar className="h-5 w-24" />
            </div>
          ))}
        </div>
      ) : null}
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <SkeletonBar key={i} className="h-11 w-full" />
        ))}
      </div>
    </div>
  )
}

/** Padded body block for DetailDialog content. */
export function DialogBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('px-5 py-5 sm:px-6', className)}>{children}</div>
}

/**
 * Drop-in replacement for ui/dialog DialogContent: centered, kit surface,
 * neutral overlay, zoom + fade, scrolls inside on short screens.
 */
export const FormDialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { hideClose?: boolean }
>(({ className, children, hideClose, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className={overlayCls} />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed left-1/2 top-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_32px_80px_-16px_rgba(15,23,42,0.35),0_0_0_1px_rgba(15,23,42,0.03)] outline-none dark:border-border dark:bg-card',
        motionCls,
        sansHeadings,
        className,
      )}
      {...props}
    >
      {children}
      {hideClose ? null : (
        <DialogPrimitive.Close className={cn(closeBtnCls, 'absolute right-3.5 top-3.5')}>
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
))
FormDialogContent.displayName = 'FormDialogContent'
