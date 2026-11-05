'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Ban, CircleDollarSign, FileText, Mail, MapPin, Pencil, Phone, Plus, Receipt, ShoppingBag, Truck, Wallet, Zap } from 'lucide-react'
import Link from '@/lib/portal-link'
import { adminToast } from '@/lib/admin-toast'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CancelWithReasonDialog } from '@/components/cancel-with-reason-dialog'
import {
  BizTable,
  BusinessPage,
  EmptyState,
  ErrorState,
  KpiCard,
  KpiGrid,
  money,
  num,
  PageHeader,
  Section,
  SkeletonBar,
  StatTile,
  StatusPill,
  TableShell,
  tabPanelMotion,
  td,
  tfootRow,
  th,
  tr,
  underlineTabsList,
  underlineTabsTrigger,
  type PillTone,
} from '@/components/business-kit'
import { NewSupplierBillDialog, PaySupplierBillDialog, PayoutDialog, SupplierFormDialog } from '../_components/SupplierDialogs'
import {
  BILL_STATUS_LABEL,
  fmtDay,
  invalidateSupplierAccounts,
  supplierSend,
  useSupplierProfile,
  type SupplierBillRow,
  type SupplierBillStatus,
  type SupplierPaymentRow,
} from '../_components/supplier-api'

const STATUS_TONE: Record<SupplierBillStatus, PillTone> = { UNPAID: 'warning', PART_PAID: 'info', PAID: 'success', CANCELLED: 'neutral' }

function BillStatus({ bill }: { bill: SupplierBillRow }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <StatusPill tone={STATUS_TONE[bill.status]}>{BILL_STATUS_LABEL[bill.status]}</StatusPill>
      {bill.overdue ? <StatusPill tone="danger">Overdue</StatusPill> : null}
    </span>
  )
}

/**
 * One Supplier's profile (admin): contact details, what it billed, what was
 * paid and what is still owed, its open bills (Pay), payments, purchases paid
 * at once, and a running statement.
 */
export default function SupplierProfilePage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const { data, isLoading, error } = useSupplierProfile(id)
  const [editing, setEditing] = useState(false)
  const [newBill, setNewBill] = useState(false)
  const [paying, setPaying] = useState<SupplierBillRow | null>(null)
  const [payingOut, setPayingOut] = useState(false)
  const [cancelBill, setCancelBill] = useState<SupplierBillRow | null>(null)
  const [cancelPayment, setCancelPayment] = useState<SupplierPaymentRow | null>(null)

  const cancelBillMut = useMutation({
    mutationFn: ({ bill, reason }: { bill: SupplierBillRow; reason: string }) =>
      supplierSend(bill.kind === 'UTILITY_BILL' ? `/api/v1/admin/bulk-utility-bills/${bill.id}/cancel` : `/bills/${bill.id}/cancel`, { reason }),
    onSuccess: async () => {
      adminToast({ title: 'Bill cancelled', description: 'Its Journal Entry was reversed.' })
      setCancelBill(null)
      await invalidateSupplierAccounts(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Could not cancel', description: e.message, variant: 'destructive' }),
  })
  const cancelPaymentMut = useMutation({
    mutationFn: ({ p, reason }: { p: SupplierPaymentRow; reason: string }) =>
      supplierSend(p.kind === 'UTILITY_PAYMENT' ? `/api/v1/admin/bulk-utility-bills/payments/${p.id}/cancel` : `/payments/${p.id}/cancel`, { reason }),
    onSuccess: async () => {
      adminToast({ title: 'Payment cancelled', description: 'The money is back in its Cash & Bank Account.' })
      setCancelPayment(null)
      await invalidateSupplierAccounts(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Could not cancel', description: e.message, variant: 'destructive' }),
  })

  const supplier = data?.supplier
  const t = data?.totals
  const openBills = (data?.bills ?? []).filter((b) => b.status !== 'CANCELLED' && b.balance > 0)
  const activePaymentsOf = (billId: string) => (data?.payments ?? []).filter((p) => p.billId === billId && !p.isCancelled).length

  if (error) {
    return (
      <BusinessPage width="6xl">
        <ErrorState message={error instanceof Error ? error.message : 'Could not load the Supplier'} />
      </BusinessPage>
    )
  }

  return (
    <BusinessPage width="6xl">
      <PageHeader
        icon={<Truck />}
        breadcrumbs={[{ label: 'Suppliers', href: '/dashboard/admin/suppliers' }, { label: supplier?.name ?? 'Supplier' }]}
        title={supplier?.name ?? <SkeletonBar className="h-7 w-56" />}
        meta={supplier && !supplier.isActive ? <StatusPill tone="neutral">Inactive</StatusPill> : undefined}
        description={
          supplier ? (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {supplier.phone ? (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> {supplier.phone}
                </span>
              ) : null}
              {supplier.email ? (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" /> {supplier.email}
                </span>
              ) : null}
              {supplier.address ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> {supplier.address}
                </span>
              ) : null}
              {!supplier.phone && !supplier.email && !supplier.address ? 'No contact details yet' : null}
            </span>
          ) : undefined
        }
        actions={
          supplier ? (
            <>
              <Button variant="outline" className="border-slate-300 bg-white" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              {openBills.length ? (
                <Button variant="outline" className="border-slate-300 bg-white" onClick={() => setPaying(openBills[openBills.length - 1] ?? null)}>
                  <Receipt className="h-4 w-4" /> Pay oldest bill
                </Button>
              ) : null}
              <Button variant="outline" className="border-slate-300 bg-white" disabled={!data?.ledger.utilityPayable} onClick={() => setPayingOut(true)}>
                <Wallet className="h-4 w-4" /> Pay supplier
              </Button>
              <Button onClick={() => setNewBill(true)}>
                <Plus className="h-4 w-4" /> New bill
              </Button>
            </>
          ) : undefined
        }
      />

      <KpiGrid cols={4}>
        <KpiCard
          label="Payable now"
          icon={<Wallet />}
          tone="brand"
          loading={isLoading}
          value={money(data?.ledger.owed)}
          sub={
            data?.ledger.openBills
              ? `${money(data.ledger.utilityPayable)} utility + ${money(data.ledger.openBills)} bills`
              : 'Owed to Suppliers (from the books)'
          }
        />
        <KpiCard
          label="Uncollected"
          icon={<Zap />}
          tone={data?.ledger.uncollected ? 'amber' : undefined}
          loading={isLoading}
          value={money(data?.ledger.uncollected)}
          sub="Its share Tenants have not paid yet"
        />
        <KpiCard
          label="Paid out"
          icon={<CircleDollarSign />}
          tone="emerald"
          loading={isLoading}
          value={money(data ? data.payments.filter((p) => !p.isCancelled).reduce((s, p) => s + p.amount, 0) : 0)}
          sub={`${data?.payments.filter((p) => !p.isCancelled).length ?? 0} payment${data?.payments.filter((p) => !p.isCancelled).length === 1 ? '' : 's'}`}
        />
        <KpiCard
          label="Bills"
          icon={<Receipt />}
          tone={t?.overdue ? 'rose' : undefined}
          loading={isLoading}
          value={money(t?.billed)}
          sub={t?.overdue ? `${money(t.overdue)} overdue` : `${t?.openBills ?? 0} open`}
        />
      </KpiGrid>

      {data?.utilities.map((u) => (
        <Section
          key={u.id}
          title={
            <span className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-500" /> {u.name}
              <span className="text-xs font-normal text-slate-500">· supplies your in-house {u.type.toLowerCase()}</span>
            </span>
          }
          description={
            u.buyingRate !== null || u.sellingRate !== null
              ? `Buying ${u.buyingRate !== null ? money(u.buyingRate) : '—'} · selling ${u.sellingRate !== null ? money(u.sellingRate) : '—'}${u.unitLabel ? ` per ${u.unitLabel}` : ''}`
              : undefined
          }
          actions={
            <Button size="sm" variant="outline" className="border-slate-300 bg-white" asChild>
              <Link href="/dashboard/admin/utilities/bulk-bills">
                <Plus className="h-3.5 w-3.5" /> Add a bill from {supplier?.name}
              </Link>
            </Button>
          }
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Invoiced to Tenants" value={money(u.sold)} sub={`${u.invoices.length} Invoice${u.invoices.length === 1 ? '' : 's'}`} />
            <StatTile label="Collected" value={money(u.collected)} sub={`${u.tenantPayments.length} payment${u.tenantPayments.length === 1 ? '' : 's'}`} tone="emerald" />
            <StatTile label="Still owed by Tenants" value={money(u.outstanding)} sub={u.notInvoiced ? `+ ${money(u.notInvoiced)} not invoiced yet` : 'on open Invoices'} tone={u.outstanding ? 'amber' : undefined} />
            <StatTile
              label="Units sold"
              value={u.unitsSold ? `${u.unitsSold.toLocaleString()} ${u.unitLabel ?? ''}` : '—'}
              sub={u.firstChargedFrom ? `since ${fmtDay(u.firstChargedFrom)}` : undefined}
            />
          </div>
          {u.supplierShare > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>
                {supplier?.name}&apos;s share{' '}
                <b className="tabular-nums text-slate-900">{money(u.supplierShare)}</b>
                {u.sold ? <span className="text-slate-400"> ({Math.round((u.supplierShare / (u.sold - u.notInvoiced || u.sold)) * 1000) / 10}% of invoiced)</span> : null}
              </span>
              <span>
                = payable <b className="tabular-nums text-slate-900">{money(data?.ledger.owed ?? 0)}</b> + uncollected{' '}
                <b className="tabular-nums text-slate-900">{money(data?.ledger.uncollected ?? 0)}</b>
                {data && !data.payments.length && Math.abs(data.ledger.owed + data.ledger.uncollected - u.supplierShare) > 0.05 ? (
                  <span className="ml-1 text-amber-700">(still updating)</span>
                ) : null}
              </span>
              <span>
                Your margin <b className="tabular-nums text-emerald-700">{money(u.sold - u.notInvoiced - u.supplierShare)}</b>
              </span>
            </div>
          ) : null}
          {u.bills > 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              Bought from {supplier?.name}: <b className="tabular-nums text-slate-700">{money(u.bought)}</b> on {u.bills} bill{u.bills === 1 ? '' : 's'} · margin{' '}
              <b className={cn('tabular-nums', u.margin < 0 ? 'text-rose-700' : 'text-emerald-700')}>{money(u.margin)}</b>
            </p>
          ) : null}
        </Section>
      ))}

      {supplier?.notes ? (
        <Section bodyClassName="text-sm text-slate-600 whitespace-pre-line">
          <span className="mr-2 inline-flex items-center gap-1.5 font-medium text-slate-900">
            <FileText className="h-4 w-4 text-slate-400" /> Notes
          </span>
          {supplier.notes}
        </Section>
      ) : null}

      <Tabs key={data?.utilities.length ? 'u' : 'n'} defaultValue={data?.utilities.length ? `u-${data.utilities[0].id}` : 'bills'}>
        <TabsList className={underlineTabsList}>
          {data?.utilities.map((u) => (
            <TabsTrigger key={u.id} value={`u-${u.id}`} className={underlineTabsTrigger}>
              <Zap className="mr-1 h-3.5 w-3.5 text-amber-500" />
              {u.type === 'ELECTRICITY' ? 'Electricity' : u.type === 'WATER' ? 'Water' : 'Waste'} invoices
              <span className="ml-1.5 text-xs text-slate-400">{u.invoices.length}</span>
            </TabsTrigger>
          ))}
          <TabsTrigger value="bills" className={underlineTabsTrigger}>
            Bills {data ? <span className="ml-1.5 text-xs text-slate-400">{data.bills.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="payments" className={underlineTabsTrigger}>
            Payments {data ? <span className="ml-1.5 text-xs text-slate-400">{data.payments.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="statement" className={underlineTabsTrigger}>
            Statement
          </TabsTrigger>
          <TabsTrigger value="purchases" className={underlineTabsTrigger}>
            Paid at purchase {data ? <span className="ml-1.5 text-xs text-slate-400">{data.purchases.length}</span> : null}
          </TabsTrigger>
        </TabsList>

        {/* -------------------------------------------- utility (tenant side) */}
        {data?.utilities.map((u) => (
          <TabsContent key={u.id} value={`u-${u.id}`} className={cn(tabPanelMotion, 'mt-4 space-y-4')}>
            <TableShell footer={<span>Tenant Invoices carrying {u.name} charges — the {u.type.toLowerCase()} part of each, what was paid and what is still owed.</span>}>
              <BizTable className="min-w-[820px]">
                <thead>
                  <tr>
                    <th className={th}>Invoice</th>
                    <th className={th}>Tenant · Unit</th>
                    <th className={th}>Period</th>
                    <th className={cn(th, 'text-right')}>Units</th>
                    <th className={cn(th, 'text-right')}>Charged</th>
                    <th className={cn(th, 'text-right')}>Paid</th>
                    <th className={cn(th, 'text-right')}>Owed</th>
                  </tr>
                </thead>
                <tbody>
                  {!u.invoices.length ? (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState icon={<Zap />} title="No Invoices with these charges yet" />
                      </td>
                    </tr>
                  ) : (
                    u.invoices.map((i) => (
                      <tr key={i.id} className={tr}>
                        <td className={td}>
                          <Link href={`/dashboard/admin/financial/invoices/${i.id}`} className="font-medium text-slate-900 hover:text-primary hover:underline">
                            {i.invoiceNumber}
                          </Link>
                          <span className="block text-xs text-slate-500">{fmtDay(i.invoiceDate)}</span>
                        </td>
                        <td className={td}>
                          {i.tenant}
                          {i.unit ? <span className="block text-xs text-slate-500">Unit {i.unit}</span> : null}
                        </td>
                        <td className={cn(td, 'text-xs text-slate-500')}>{i.period ? `${fmtDay(i.period.start)} – ${fmtDay(i.period.end)}` : '—'}</td>
                        <td className={cn(td, num, 'text-slate-600')}>{i.units ? `${i.units.toLocaleString()} ${u.unitLabel ?? ''}` : '—'}</td>
                        <td className={cn(td, num)}>{money(i.charged)}</td>
                        <td className={cn(td, num, 'text-emerald-700')}>{money(i.paid)}</td>
                        <td className={cn(td, num, i.owed > 0 ? 'font-semibold text-amber-700' : 'text-slate-400')}>{money(i.owed)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {u.invoices.length ? (
                  <tfoot>
                    <tr className={tfootRow}>
                      <td className={td} colSpan={4}>
                        Total
                      </td>
                      <td className={cn(td, num)}>{money(u.invoices.reduce((s, i) => s + i.charged, 0))}</td>
                      <td className={cn(td, num)}>{money(u.collected)}</td>
                      <td className={cn(td, num)}>{money(u.outstanding)}</td>
                    </tr>
                  </tfoot>
                ) : null}
              </BizTable>
            </TableShell>

            <TableShell footer={<span>Each Tenant Payment&apos;s {u.type.toLowerCase()} share, as the Invoice split it.</span>}>
              <BizTable className="min-w-[680px]">
                <thead>
                  <tr>
                    <th className={th}>Paid</th>
                    <th className={th}>Receipt</th>
                    <th className={th}>Tenant · Invoice</th>
                    <th className={th}>Into</th>
                    <th className={cn(th, 'text-right')}>{u.type === 'ELECTRICITY' ? 'Electricity' : u.type === 'WATER' ? 'Water' : 'Waste'} paid</th>
                  </tr>
                </thead>
                <tbody>
                  {!u.tenantPayments.length ? (
                    <tr>
                      <td colSpan={5}>
                        <EmptyState icon={<Wallet />} title="No payments of these charges yet" compact />
                      </td>
                    </tr>
                  ) : (
                    u.tenantPayments.map((p) => (
                      <tr key={p.id} className={tr}>
                        <td className={cn(td, 'tabular-nums')}>{fmtDay(p.paidAt)}</td>
                        <td className={cn(td, 'font-mono text-xs')}>{p.receiptNumber}</td>
                        <td className={td}>
                          {p.tenant}
                          <span className="block text-xs text-slate-500">{p.invoiceNumber}</span>
                        </td>
                        <td className={cn(td, 'text-slate-600')}>{p.account ?? '—'}</td>
                        <td className={cn(td, num, 'font-medium text-emerald-700')}>{money(p.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </BizTable>
            </TableShell>
          </TabsContent>
        ))}

        {/* ------------------------------------------------------------ bills */}
        <TabsContent value="bills" className={cn(tabPanelMotion, 'mt-4')}>
          <TableShell>
            <BizTable className="min-w-[860px]">
              <thead>
                <tr>
                  <th className={th}>Bill</th>
                  <th className={th}>Dates</th>
                  <th className={cn(th, 'text-right')}>Total</th>
                  <th className={cn(th, 'text-right')}>Paid</th>
                  <th className={cn(th, 'text-right')}>Balance</th>
                  <th className={th}>Status</th>
                  <th className={cn(th, 'text-right')} />
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <SkeletonRowsLocal cols={7} />
                ) : !data?.bills.length ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        icon={<Receipt />}
                        title="No bills yet"
                        body="Add a bill when this Supplier sells on credit; pay it now or later, in full or in parts."
                        action={
                          <Button size="sm" onClick={() => setNewBill(true)}>
                            <Plus className="h-4 w-4" /> New bill
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  data.bills.map((b) => (
                    <tr key={`${b.kind}-${b.id}`} className={cn(tr, b.status === 'CANCELLED' && 'opacity-60')}>
                      <td className={td}>
                        <p className="font-medium text-slate-900">
                          {b.number}
                          {b.kind === 'UTILITY_BILL' ? <StatusPill tone="info" dot={false} className="ml-2">Utility</StatusPill> : null}
                        </p>
                        <p className="max-w-[300px] truncate text-xs text-slate-500">
                          {b.description}
                          {b.category ? ` · ${b.category}` : ''}
                          {b.building ? ` · ${b.building}` : ''}
                        </p>
                        {b.status === 'CANCELLED' && b.cancelReason ? <p className="text-xs text-rose-600">Cancelled: {b.cancelReason}</p> : null}
                      </td>
                      <td className={cn(td, 'text-xs text-slate-500')}>
                        <div>Billed {fmtDay(b.billDate)}</div>
                        <div className={cn(b.overdue && 'font-medium text-rose-700')}>{b.dueDate ? `Due ${fmtDay(b.dueDate)}` : 'No due date'}</div>
                      </td>
                      <td className={cn(td, num)}>{money(b.totalAmount)}</td>
                      <td className={cn(td, num, 'text-emerald-700')}>{money(b.paidAmount)}</td>
                      <td className={cn(td, num, b.balance > 0 && b.status !== 'CANCELLED' ? 'font-semibold text-slate-900' : 'text-slate-400')}>
                        {b.status === 'CANCELLED' ? '—' : money(b.balance)}
                      </td>
                      <td className={td}>
                        <BillStatus bill={b} />
                      </td>
                      <td className={cn(td, 'text-right')}>
                        {b.status !== 'CANCELLED' ? (
                          <span className="inline-flex gap-1">
                            {b.balance > 0 ? (
                              <Button size="sm" className="h-7" onClick={() => setPaying(b)}>
                                <Wallet className="h-3.5 w-3.5" /> Pay
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-slate-500 hover:text-rose-700"
                              disabled={activePaymentsOf(b.id) > 0}
                              title={activePaymentsOf(b.id) > 0 ? 'Cancel its payments first' : 'Cancel this bill'}
                              onClick={() => setCancelBill(b)}
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </BizTable>
          </TableShell>
        </TabsContent>

        {/* --------------------------------------------------------- payments */}
        <TabsContent value="payments" className={cn(tabPanelMotion, 'mt-4')}>
          <TableShell>
            <BizTable className="min-w-[680px]">
              <thead>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>For bill</th>
                  <th className={th}>Paid from</th>
                  <th className={cn(th, 'text-right')}>Amount</th>
                  <th className={cn(th, 'text-right')} />
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <SkeletonRowsLocal cols={5} />
                ) : !data?.payments.length ? (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState icon={<Wallet />} title="No payments yet" body="Pay an open bill from its row in Bills." />
                    </td>
                  </tr>
                ) : (
                  data.payments.map((p) => (
                    <tr key={`${p.kind}-${p.id}`} className={cn(tr, p.isCancelled && 'opacity-60')}>
                      <td className={cn(td, 'tabular-nums')}>{fmtDay(p.paidAt)}</td>
                      <td className={td}>
                        {p.billNumber ?? '—'}
                        {p.reference ? <span className="block text-xs text-slate-500">Ref. {p.reference}</span> : null}
                        {p.isCancelled ? <span className="block text-xs text-rose-600">Cancelled{p.cancelReason ? `: ${p.cancelReason}` : ''}</span> : null}
                      </td>
                      <td className={cn(td, 'text-slate-600')}>{p.account ?? '—'}</td>
                      <td className={cn(td, num, 'font-medium', p.isCancelled ? 'text-slate-400 line-through' : 'text-slate-900')}>{money(p.amount)}</td>
                      <td className={cn(td, 'text-right')}>
                        {!p.isCancelled ? (
                          <Button size="sm" variant="ghost" className="h-7 text-xs text-slate-500 hover:text-rose-700" onClick={() => setCancelPayment(p)}>
                            Cancel
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </BizTable>
          </TableShell>
        </TabsContent>

        {/* -------------------------------------------------------- statement */}
        <TabsContent value="statement" className={cn(tabPanelMotion, 'mt-4')}>
          <TableShell footer={<span>Bills add to what is owed; payments take it off. Cancelled bills and payments are left out.</span>}>
            <BizTable className="min-w-[680px]">
              <thead>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Details</th>
                  <th className={cn(th, 'text-right')}>Billed</th>
                  <th className={cn(th, 'text-right')}>Paid</th>
                  <th className={cn(th, 'text-right')}>Balance</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <SkeletonRowsLocal cols={5} />
                ) : !data?.statement.length ? (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState icon={<FileText />} title="Nothing on the statement yet" />
                    </td>
                  </tr>
                ) : (
                  data.statement.map((l) => (
                    <tr key={`${l.kind}-${l.id}`} className={tr}>
                      <td className={cn(td, 'tabular-nums')}>{fmtDay(l.date)}</td>
                      <td className={td}>
                        <span className="font-medium text-slate-900">{l.label}</span>
                        {l.detail ? <span className="block max-w-[340px] truncate text-xs text-slate-500">{l.detail}</span> : null}
                      </td>
                      <td className={cn(td, num)}>{l.charge ? money(l.charge) : ''}</td>
                      <td className={cn(td, num, 'text-emerald-700')}>{l.payment ? money(l.payment) : ''}</td>
                      <td className={cn(td, num, 'font-medium text-slate-900')}>{money(l.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {data?.statement.length ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td} colSpan={2}>
                      Owed now
                    </td>
                    <td className={cn(td, num)}>{money(data.totals.billed)}</td>
                    <td className={cn(td, num)}>{money(data.totals.paid)}</td>
                    <td className={cn(td, num)}>{money(data.totals.outstanding)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </BizTable>
          </TableShell>
        </TabsContent>

        {/* -------------------------------------------------------- purchases */}
        <TabsContent value="purchases" className={cn(tabPanelMotion, 'mt-4')}>
          <TableShell footer={<span>Expenses and Stock Ins linked to this Supplier, paid when bought — never owed.</span>}>
            <BizTable className="min-w-[600px]">
              <thead>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>What</th>
                  <th className={th}>Paid from</th>
                  <th className={cn(th, 'text-right')}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <SkeletonRowsLocal cols={4} />
                ) : !data?.purchases.length ? (
                  <tr>
                    <td colSpan={4}>
                      <EmptyState icon={<ShoppingBag />} title="No purchases paid at once" body="Choose this Supplier on an Expense or a Stock In to see it here." />
                    </td>
                  </tr>
                ) : (
                  data.purchases.map((p) => (
                    <tr key={`${p.kind}-${p.id}`} className={tr}>
                      <td className={cn(td, 'tabular-nums')}>{fmtDay(p.date)}</td>
                      <td className={td}>
                        {p.label}
                        <span className="block text-xs text-slate-500">{p.kind === 'EXPENSE' ? 'Expense' : 'Stock In'}</span>
                      </td>
                      <td className={cn(td, 'text-slate-600')}>{p.account ?? '—'}</td>
                      <td className={cn(td, num, 'font-medium text-slate-900')}>{money(p.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </BizTable>
          </TableShell>
        </TabsContent>
      </Tabs>

      {supplier ? (
        <>
          <SupplierFormDialog open={editing} supplier={supplier} onClose={() => setEditing(false)} />
          <NewSupplierBillDialog supplier={supplier} open={newBill} onClose={() => setNewBill(false)} />
          <PaySupplierBillDialog bill={paying} supplierName={supplier.name} onClose={() => setPaying(null)} />
          <PayoutDialog open={payingOut} supplierId={supplier.id} supplierName={supplier.name} payable={data?.ledger.utilityPayable ?? 0} onClose={() => setPayingOut(false)} />
        </>
      ) : null}
      <CancelWithReasonDialog
        open={!!cancelBill}
        onOpenChange={(v) => (!v ? setCancelBill(null) : undefined)}
        title="Cancel this bill?"
        description="The bill stays listed as Cancelled and its Journal Entry is reversed, so nothing is owed for it any more."
        confirmLabel="Cancel bill"
        pending={cancelBillMut.isPending}
        onConfirm={(reason) => cancelBill && cancelBillMut.mutate({ bill: cancelBill, reason })}
      />
      <CancelWithReasonDialog
        open={!!cancelPayment}
        onOpenChange={(v) => (!v ? setCancelPayment(null) : undefined)}
        title="Cancel this payment?"
        description={cancelPayment ? `${money(cancelPayment.amount)} goes back into ${cancelPayment.account ?? 'its Cash & Bank Account'} and the bill is owed again.` : ''}
        confirmLabel="Cancel payment"
        pending={cancelPaymentMut.isPending}
        onConfirm={(reason) => cancelPayment && cancelPaymentMut.mutate({ p: cancelPayment, reason })}
      />
    </BusinessPage>
  )
}

function SkeletonRowsLocal({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 4 }, (_, r) => (
        <tr key={r} aria-hidden>
          {Array.from({ length: cols }, (__, c) => (
            <td key={c} className={td}>
              <SkeletonBar className={cn('h-4', c === 0 ? 'w-40' : 'ml-auto w-16')} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}
