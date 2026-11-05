/*
 * Business kit — design tokens as Tailwind class strings.
 *
 * Palette: neutral slate surfaces, the app primary (brand orange) as the one
 * accent, semantic emerald / amber / rose used sparingly for state.
 * Radius: cards and dialogs rounded-xl/2xl, controls rounded-lg, pills full.
 * Shadows: a soft two-layer "card" shadow; dialogs get a deep ambient one.
 */

/** Soft layered card shadow (hairline + ambient). */
export const shadowCard = 'shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)]'
/** Raised surface for hover/active cards. */
export const shadowRaised = 'shadow-[0_2px_4px_rgba(15,23,42,0.04),0_8px_24px_-6px_rgba(15,23,42,0.12)]'

/** The card surface every panel, table and KPI sits on. */
/** The app's base styles set h1–h6 in the serif; business pages and dialogs reset them to the sans. */
export const sansHeadings = '[&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans'

export const surface = `rounded-xl border border-slate-200/80 bg-white ${shadowCard} dark:border-border dark:bg-card`

/** Page title: always the sans face (the app's h1–h6 default to the serif). */
export const titleCls = 'font-sans text-[22px] font-semibold leading-tight tracking-tight text-slate-900 dark:text-foreground sm:text-2xl'
export const sectionTitleCls = 'font-sans text-[15px] font-semibold tracking-tight text-slate-900 dark:text-foreground'
export const mutedLabel = 'text-[11px] font-medium uppercase tracking-[0.06em] text-slate-500 dark:text-muted-foreground'

/** Underline tabs: dark label, brand underline on the active tab. */
export const underlineTabsList =
  'h-11 w-full justify-start gap-6 overflow-x-auto overflow-y-hidden rounded-none border-b border-slate-200 bg-transparent p-0 [scrollbar-width:none] dark:border-border'
export const underlineTabsTrigger =
  'relative h-11 flex-none rounded-none border-0 bg-transparent px-0.5 text-sm font-medium text-slate-500 shadow-none transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors hover:text-slate-900 data-[state=active]:bg-transparent data-[state=active]:text-slate-900 data-[state=active]:shadow-none data-[state=active]:after:bg-primary dark:hover:text-foreground dark:data-[state=active]:text-foreground'
/** Underline tabs that stick to the top of a scrolling dialog body. */
export const stickyTabsList = `${underlineTabsList} sticky top-0 z-10 bg-white/95 px-5 backdrop-blur supports-[backdrop-filter]:bg-white/80 sm:px-6 dark:bg-card/95`
/** Fades a tab panel in when it becomes active. */
export const tabPanelMotion =
  'data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 duration-200'

/** Segmented control (status filters, payment method, period). */
export const segmentedList = 'inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-muted'
export const segmentedItem =
  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-slate-600 transition-all hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 data-[active=true]:bg-white data-[active=true]:text-slate-900 data-[active=true]:shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.04)] dark:text-muted-foreground dark:data-[active=true]:bg-card dark:data-[active=true]:text-foreground'

/** Table cells. Header is sticky when the table sits in a TableShell. */
export const th =
  'sticky top-0 z-[1] h-9 whitespace-nowrap border-b border-slate-200 bg-slate-50/95 px-3 text-left align-middle text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 backdrop-blur dark:border-border dark:bg-muted/80 dark:text-muted-foreground'
export const td = 'px-3 py-2.5 align-middle text-sm text-slate-700 dark:text-foreground'
export const num = 'text-right tabular-nums'
/** A body row: hairline, hover tint. Add `cursor-pointer` when clickable. */
export const tr = 'border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50/80 dark:border-border dark:hover:bg-muted/40'
/** Footer totals row. */
export const tfootRow = 'border-t border-slate-200 bg-slate-50/80 font-semibold text-slate-900 dark:border-border dark:bg-muted/50 dark:text-foreground'

/** Neutral form controls (the app inputs are gradient-tinted). */
export const fieldCls =
  'h-9 rounded-lg border-slate-300 bg-white bg-none text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-input dark:bg-input/30'

/** Legacy: neutral surface for a ui/dialog DialogContent. Prefer FormDialogContent. */
export const neutralDialog =
  '[&_h2]:font-sans ' +
  'max-h-[90dvh] overflow-y-auto rounded-2xl border-slate-200 bg-white bg-none shadow-[0_24px_64px_-12px_rgba(15,23,42,0.28)] sm:rounded-2xl dark:border-border dark:bg-card'
/** Surface for ui/alert-dialog AlertDialogContent. */
export const alertSurface =
  '[&_h2]:font-sans ' +
  'rounded-2xl border-slate-200 bg-white shadow-[0_24px_64px_-12px_rgba(15,23,42,0.28)] dark:border-border dark:bg-card'

/** Chart palette: the brand accent plus a slate ramp; semantic for +/-. */
export const chartColors = {
  brand: '#ea580c',
  brandSoft: '#fdba74',
  slate: ['#334155', '#64748b', '#94a3b8', '#cbd5e1'],
  positive: '#059669',
  negative: '#e11d48',
  grid: '#e2e8f0',
  axis: '#64748b',
} as const
