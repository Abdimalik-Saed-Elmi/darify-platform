'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCompanyBranding } from '@/hooks/useCompanyBranding'
import { tenantDisplayName } from '@/lib/tenant-display'
import { formatUnitContext } from '@/lib/format-unit-label'
import { cn } from '@/lib/utils'
import type { PosSaleRow } from './types'
import { POS_PAYMENT_STATUS_LABELS, isSaleVoided } from './types'
import { dateTime, money, qty } from '@/components/business-kit'

/*
 * The printable Receipt for a Shop sale: number, Tenant, Unit, lines at the
 * selling price, discount, total, paid, owed, and the Cash & Bank Account and
 * method. Sale reads never carry cost, so neither does the Receipt.
 *
 * Printing renders one copy straight into <body> and hides every other body
 * child for print, so only the Receipt reaches paper — even when it is shown
 * inside a dialog.
 */

const PRINT_ROOT_ID = 'shop-receipt-print'
const PRINT_CSS = `
#${PRINT_ROOT_ID} { display: none; }
@media print {
  @page { margin: 6mm; }
  html, body { background: #fff !important; overflow: visible !important; height: auto !important; }
  body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
  #${PRINT_ROOT_ID} { display: block !important; }
  #${PRINT_ROOT_ID} .shop-receipt { box-shadow: none !important; border: 0 !important; margin: 0 auto !important; max-width: 80mm !important; padding: 0 !important; }
}`

export function SaleReceipt({ sale, className }: { sale: PosSaleRow; className?: string }) {
  const { companyName, phone, address } = useCompanyBranding()
  const voided = isSaleVoided(sale)
  const discount = sale.discountAmount ?? 0
  const subtotal = sale.subtotal ?? sale.grandTotal
  const paidVia = [sale.paymentMethod?.name, sale.paidIntoAccount?.name].filter(Boolean)

  return (
    <div
      className={cn(
        'shop-receipt relative mx-auto w-full max-w-[22rem] overflow-hidden rounded-md border border-slate-200 bg-white p-5 font-mono text-[12px] leading-relaxed text-slate-800 shadow-sm',
        className,
      )}
    >
      {voided ? (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          aria-hidden
        >
          <span className="-rotate-12 rounded border-4 border-rose-500/40 px-4 py-1 text-4xl font-black tracking-widest text-rose-500/40">
            VOID
          </span>
        </div>
      ) : null}
      <div className="text-center">
        <p className="text-sm font-bold uppercase tracking-wide">{companyName}</p>
        <p className="text-[11px] text-slate-500">Shop receipt</p>
        {address || phone ? (
          <p className="text-[11px] text-slate-500">{[address, phone].filter(Boolean).join(' · ')}</p>
        ) : null}
      </div>
      <Dashed />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-[11px]">
        <dt className="text-slate-500">Receipt</dt>
        <dd className="text-right font-semibold">{sale.saleNumber}</dd>
        <dt className="text-slate-500">Date</dt>
        <dd className="text-right">{dateTime(sale.soldAt)}</dd>
        <dt className="text-slate-500">Tenant</dt>
        <dd className="text-right">{tenantDisplayName(sale.tenant)}</dd>
        <dt className="text-slate-500">Unit</dt>
        <dd className="text-right">{formatUnitContext(sale.unit.building.name, sale.unit.unitNumber)}</dd>
        <dt className="text-slate-500">Cashier</dt>
        <dd className="text-right">{sale.cashier.name}</dd>
      </dl>
      <Dashed />
      <table className="w-full">
        <tbody>
          {sale.lineItems.map((l) => (
            <tr key={l.id} className="align-top">
              <td className="pb-1.5 pr-2">
                {l.itemName}
                <div className="text-[11px] text-slate-500">
                  {qty(l.quantity)} × {money(l.unitPrice)}
                </div>
              </td>
              <td className="pb-1.5 text-right tabular-nums">{money(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dashed />
      {discount > 0 ? (
        <>
          <Row label="Subtotal" value={money(subtotal)} />
          <Row label="Discount" value={`−${money(discount)}`} />
        </>
      ) : null}
      <Row label="TOTAL" value={money(sale.grandTotal)} strong />
      <Dashed />
      <Row label="Payment" value={POS_PAYMENT_STATUS_LABELS[sale.paymentStatus]} />
      <Row label="Paid" value={money(sale.amountPaid)} />
      {sale.amountPaid > 0 && paidVia.length ? (
        <p className="text-right text-[11px] text-slate-500">{paidVia.join(' → ')}</p>
      ) : null}
      <Row label="Owed (Shop Account)" value={money(sale.amountOwed)} strong={sale.amountOwed > 0} />
      {voided ? (
        <>
          <Dashed />
          <p className="text-center text-[11px] font-semibold text-rose-700">
            VOIDED{sale.voidedAt ? ` ${dateTime(sale.voidedAt)}` : ''}
          </p>
          {sale.voidReason ? <p className="text-center text-[11px] text-slate-600">{sale.voidReason}</p> : null}
        </>
      ) : null}
      {sale.notes ? <p className="mt-3 text-[11px] text-slate-600">Note: {sale.notes}</p> : null}
      <p className="mt-4 text-center text-[11px] text-slate-500">Thank you!</p>
    </div>
  )
}

function Dashed() {
  return <div className="my-3 border-t border-dashed border-slate-300" />
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'text-[13px] font-bold')}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

/** Print button: mounts one Receipt copy in <body>, prints it, then removes it. */
export function PrintReceiptButton({
  sale,
  className,
  label = 'Print receipt',
  variant = 'outline',
}: {
  sale: PosSaleRow
  className?: string
  label?: string
  variant?: 'outline' | 'default'
}) {
  const [printing, setPrinting] = useState(false)

  useEffect(() => {
    if (!printing) return
    // Let the portal paint first, then print (window.print blocks until done).
    const id = requestAnimationFrame(() => {
      window.print()
      setPrinting(false)
    })
    return () => cancelAnimationFrame(id)
  }, [printing])

  return (
    <>
      <Button
        type="button"
        variant={variant}
        className={cn(variant === 'outline' && 'border-slate-300', className)}
        onClick={() => setPrinting(true)}
      >
        <Printer className="h-4 w-4" /> {label}
      </Button>
      {printing && typeof document !== 'undefined'
        ? createPortal(
            <div id={PRINT_ROOT_ID}>
              <style>{PRINT_CSS}</style>
              <SaleReceipt sale={sale} />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
