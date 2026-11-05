'use client'

import { useState } from 'react'
import { CreditCard, Receipt, Wallet } from 'lucide-react'
import Link from '@/lib/portal-link'
import { tenantDisplayName, tenantDisplayPhone } from '@/lib/tenant-display'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { PosTenantLedgerDetail } from './types'
import { isSaleVoided } from './types'
import { ReceivePaymentDialog, type ReceivePaymentTarget } from './ReceivePaymentDialog'
import {
  EmptyState,
  money,
  num,
  shortDate,
  tabPanelMotion,
  td,
  th,
  stickyTabsList,
  tr,
  Card,
  PageHeader,
  underlineTabsTrigger,
} from '@/components/business-kit'
import { SaleStatusBadge } from './SaleStatusBadge'

/** What the Tenant owes (and their phone) — the line under the name in the dialog and page headers. */
export function ShopAccountSubtitle({ ledger }: { ledger: PosTenantLedgerDetail }) {
  const owes = ledger.outstandingBalance > 0
  const phone = tenantDisplayPhone(ledger.tenant)
  return (
    <span>
        {owes ? (
          <>
            Owes <b className="tabular-nums text-amber-700">{money(ledger.outstandingBalance)}</b> on their Shop Account
          </>
        ) : (
          'Nothing owed on their Shop Account'
        )}
        {phone ? <span className="text-slate-400"> · {phone}</span> : null}
    </span>
  )
}

/** One Tenant's Shop Account: figures, sales and payments, and Receive payment. */
export function ShopAccountPanel({ ledger }: { ledger: PosTenantLedgerDetail }) {
  const [paying, setPaying] = useState<ReceivePaymentTarget | null>(null)
  const owes = ledger.outstandingBalance > 0
  const activeSales = ledger.sales.filter((s) => !isSaleVoided(s))

  return (
    <div>
      <div className="space-y-4 px-5 pb-4 pt-5 sm:px-6">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!owes}
          onClick={() =>
            setPaying({
              tenantId: ledger.tenant.id,
              tenantName: tenantDisplayName(ledger.tenant),
              owed: ledger.outstandingBalance,
            })
          }
        >
          <CreditCard /> Receive payment
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label="Owes now" value={money(ledger.outstandingBalance)} tone={owes ? 'amber' : undefined} />
        <Figure label="Bought" value={money(activeSales.reduce((s, x) => s + x.grandTotal, 0))} sub={`${activeSales.length} sale${activeSales.length === 1 ? '' : 's'}`} />
        <Figure label="Put on account" value={money(ledger.summary.totalOwedOnSales)} />
        <Figure label="Paid back" value={money(ledger.summary.totalPayments)} tone="emerald" sub={`${ledger.payments.length} payment${ledger.payments.length === 1 ? '' : 's'}`} />
      </div>
      </div>

      <Tabs defaultValue="sales" className="gap-0">
        <TabsList className={stickyTabsList}>
          <TabsTrigger value="sales" className={underlineTabsTrigger}>
            Sales <span className="ml-1 text-slate-400">{ledger.sales.length}</span>
          </TabsTrigger>
          <TabsTrigger value="payments" className={underlineTabsTrigger}>
            Payments <span className="ml-1 text-slate-400">{ledger.payments.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="sales" className={cn('mt-0 px-5 py-5 sm:px-6', tabPanelMotion)}>
          {ledger.sales.length === 0 ? (
            <EmptyState icon={<Receipt />} title="No sales yet" compact />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Sale</th>
                    <th className={cn(th, 'text-right')}>Total</th>
                    <th className={cn(th, 'hidden text-right sm:table-cell')}>Paid</th>
                    <th className={cn(th, 'text-right')}>Owed</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.sales.map((s) => {
                    const voided = isSaleVoided(s)
                    return (
                      <tr key={s.id} className={cn(tr, voided && 'text-slate-400')}>
                        <td className={td}>
                          <Link
                            href={`/dashboard/admin/pos?tab=sales&sale=${s.id}`}
                            className={cn('font-mono text-[13px] font-medium hover:underline', !voided && 'text-slate-900')}
                          >
                            {s.saleNumber}
                          </Link>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            {shortDate(s.soldAt)} · {s.unit.unitNumber}
                            <SaleStatusBadge paymentStatus={s.paymentStatus} status={s.status} />
                          </div>
                        </td>
                        <td className={cn(td, num, voided ? 'line-through' : 'text-slate-900')}>{money(s.grandTotal)}</td>
                        <td className={cn(td, num, 'hidden sm:table-cell', !voided && 'text-emerald-700')}>
                          {money(s.amountPaid)}
                        </td>
                        <td className={cn(td, num, !voided && (s.amountOwed > 0 ? 'text-amber-700' : 'text-slate-400'))}>
                          {money(s.amountOwed)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
        <TabsContent value="payments" className={cn('mt-0 px-5 py-5 sm:px-6', tabPanelMotion)}>
          {ledger.payments.length === 0 ? (
            <EmptyState icon={<Wallet />} title="No payments yet" compact />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={cn(th, 'text-right')}>Amount</th>
                    <th className={cn(th, 'hidden sm:table-cell')}>Paid into</th>
                    <th className={cn(th, 'text-right')}>Owed after</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.payments.map((p) => (
                    <tr key={p.id} className={tr}>
                      <td className={td}>
                        <div className="text-slate-700">{shortDate(p.paidAt)}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.recordedBy.name}
                          {p.notes ? ` · ${p.notes}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 sm:hidden">
                          {[p.paymentMethod?.name, p.paidIntoAccount?.name].filter(Boolean).join(' → ')}
                        </div>
                      </td>
                      <td className={cn(td, num, 'font-medium text-emerald-700')}>{money(p.amount)}</td>
                      <td className={cn(td, 'hidden text-slate-600 sm:table-cell')}>
                        {[p.paymentMethod?.name, p.paidIntoAccount?.name].filter(Boolean).join(' → ') || '—'}
                      </td>
                      <td className={cn(td, num, 'text-slate-600')}>{money(p.balanceAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ReceivePaymentDialog target={paying} onClose={() => setPaying(null)} />
    </div>
  )
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'amber' | 'emerald' }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 truncate text-lg font-semibold leading-6 tabular-nums text-slate-900',
          tone === 'amber' && 'text-amber-700',
          tone === 'emerald' && 'text-emerald-700',
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 h-4 truncate text-[11px] text-slate-500">{sub}</p>
    </div>
  )
}

/** The full-page Shop Account (/pos/ledger/[tenantId]). */
export function TenantLedgerDetailView({ ledger }: { ledger: PosTenantLedgerDetail }) {
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: 'Shop', href: '/dashboard/admin/pos' },
          { label: 'Shop Accounts', href: '/dashboard/admin/pos?tab=ledger' },
          { label: tenantDisplayName(ledger.tenant) },
        ]}
        title={tenantDisplayName(ledger.tenant)}
        description={<ShopAccountSubtitle ledger={ledger} />}
      />
      <Card className="overflow-hidden">
        <ShopAccountPanel ledger={ledger} />
      </Card>
    </div>
  )
}
