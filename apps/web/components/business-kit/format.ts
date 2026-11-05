import { formatMoney } from '@/lib/money'

/** Money in the Company currency; nulls render as zero. */
export const money = (n: number | null | undefined) => formatMoney(n ?? 0)

/** Base-unit costs keep sub-cent precision (a box of 3 at $1 is $0.3333 each). */
export const unitCost = (n: number) =>
  formatMoney(n, undefined, { decimals: Number.isInteger(Math.round(n * 1e4) / 100) ? 2 : 4 })

export const qty = (n: number) =>
  Number.isInteger(n) ? n.toLocaleString() : (Math.round(n * 1e4) / 1e4).toLocaleString()

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export const dateTime = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

export const timeOnly = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(iso))

/** Round to cents, the way the server does. */
export const cents = (n: number) => Math.round(n * 100) / 100
