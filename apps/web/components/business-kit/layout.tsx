'use client'

import Link from '@/lib/portal-link'
import { Fragment, type ReactNode } from 'react'
import { ChevronRight, Download, Printer } from 'lucide-react'
import { PrintedAt } from '@/components/print/PrintedAt'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { sansHeadings, sectionTitleCls, surface, titleCls } from './tokens'

/** The page frame: slate canvas, centred max width, even vertical rhythm. */
export function BusinessPage({
  children,
  className,
  width = '7xl',
}: {
  children: ReactNode
  className?: string
  width?: '5xl' | '6xl' | '7xl' | 'full'
}) {
  return (
    <main className={cn('min-h-screen bg-slate-50/60 px-0 py-1 md:px-2 md:py-2 dark:bg-transparent print:bg-white print:p-0', sansHeadings)}>
      <div
        className={cn(
          'mx-auto space-y-5 print:max-w-none',
          width === '5xl' && 'max-w-5xl',
          width === '6xl' && 'max-w-6xl',
          width === '7xl' && 'max-w-7xl',
          className,
        )}
      >
        {children}
      </div>
    </main>
  )
}

/** @deprecated alias kept for the Shop pages. */
export const ShopPage = BusinessPage

export type Crumb = { label: string; href?: string }

/** Breadcrumb, title, one-line description and right-aligned actions. */
export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  icon,
  meta,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  breadcrumbs?: Crumb[]
  actions?: ReactNode
  icon?: ReactNode
  /** Small pills/badges shown beside the title. */
  meta?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0 space-y-1.5">
        {breadcrumbs?.length ? (
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-muted-foreground">
            {breadcrumbs.map((c, i) => (
              <Fragment key={`${c.label}-${i}`}>
                {i > 0 ? <ChevronRight className="h-3 w-3 text-slate-300" aria-hidden /> : null}
                {c.href ? (
                  <Link href={c.href} className="rounded transition-colors hover:text-slate-900 dark:hover:text-foreground">
                    {c.label}
                  </Link>
                ) : (
                  <span className={i === breadcrumbs.length - 1 ? 'font-medium text-slate-700 dark:text-foreground' : undefined}>
                    {c.label}
                  </span>
                )}
              </Fragment>
            ))}
          </nav>
        ) : null}
        <div className="flex items-center gap-3">
          {icon ? (
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-orange-500 to-orange-600 text-white shadow-[0_1px_2px_rgba(234,88,12,0.3),0_4px_12px_-2px_rgba(234,88,12,0.35)] sm:flex [&_svg]:h-5 [&_svg]:w-5">
              {icon}
            </div>
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={titleCls}>{title}</h1>
              {meta}
            </div>
            {description ? (
              <p className="mt-0.5 text-sm text-slate-500 dark:text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
    </header>
  )
}

/** A titled card. `flush` removes body padding (tables, lists). */
export function Section({
  title,
  description,
  actions,
  children,
  flush,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  flush?: boolean
  className?: string
  bodyClassName?: string
  id?: string
}) {
  return (
    <section id={id} className={cn(surface, 'overflow-hidden', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5 dark:border-border">
          <div className="min-w-0">
            {title ? <h2 className={sectionTitleCls}>{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn(!flush && 'p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

/** A plain card surface without a header. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(surface, className)}>{children}</div>
}

/**
 * Header for report pages: PageHeader with Print / Export / Back actions on
 * screen, and a plain title block with the print time on paper.
 */
export function ReportHeaderBar({
  title,
  description,
  icon,
  breadcrumbs,
  onExport,
  exportLabel = 'Export',
  backHref = '/dashboard/admin/reports',
  extraActions,
}: {
  title: string
  description: string
  icon?: ReactNode
  breadcrumbs?: Crumb[]
  onExport?: () => void
  exportLabel?: string
  backHref?: string
  extraActions?: ReactNode
}) {
  return (
    <>
      <PageHeader
        className="print:hidden"
        icon={icon}
        breadcrumbs={breadcrumbs ?? [{ label: 'Reports', href: backHref }, { label: title }]}
        title={title}
        description={<span className="block max-w-2xl">{description}</span>}
        actions={
          <>
            {extraActions}
            <Button type="button" variant="outline" size="sm" className="border-slate-300 bg-white" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            {onExport ? (
              <Button type="button" size="sm" onClick={onExport}>
                <Download className="h-4 w-4" /> {exportLabel}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="hidden print:mb-6 print:block">
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">{description}</p>
        <p className="mt-2 text-xs text-slate-400"><PrintedAt /></p>
      </div>
    </>
  )
}
