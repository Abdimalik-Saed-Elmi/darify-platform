'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, Building2, CalendarDays, Loader2, Receipt, Wallet } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { formatRate } from '@/lib/utility-margin'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { CancelWithReasonDialog } from '@/components/cancel-with-reason-dialog'
import { CashAndBankAccountSelect } from '@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect'
import { PaymentMethodSelect } from '@/app/dashboard/admin/financial/_components/PaymentMethodSelect'
import {
  FormDialogContent,
  EmptyState,
  cents,
  fieldCls,
  money,
  qty,
  DetailDialog,
  DetailSkeleton,
  StatTile,
  StatusPill,
  mutedLabel,
  type PillTone,
} from '@/components/business-kit'
import {
  fmtDay,
  invalidateBulkBills,
  isMetered,
  periodText,
  STATUS_LABEL,
  todayIso,
  UTILITY_LABEL,
  useBulkBill,
  type BulkBillDetail,
  type BulkBillPayment,
  type BulkBillStatus,
} from './bulk-bill-api'
import { UTILITY_ICON, UTILITY_TINT } from './NewBulkBillDialog'
import { DateInput } from "@/components/ui/date-input"

const STATUS_TONE: Record<BulkBillStatus | 'OVERDUE', PillTone> = {
  UNPAID: 'warning',
  PART_PAID: 'info',
  PAID: 'success',
  CANCELLED: 'neutral',
  OVERDUE: 'danger',
}

/** Unpaid / Part paid / Paid / Cancelled, plus Overdue when the due date has passed. */
export function BulkBillStatusBadge({ status, overdue, className }: { status: BulkBillStatus; overdue?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      <StatusPill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</StatusPill>
      {overdue ? <StatusPill tone={STATUS_TONE.OVERDUE}>Overdue</StatusPill> : null}
    </span>
  )
}

/** Centered detail dialog for one Bulk Utility Bill (`?bill=<id>`): figures, payments, Pay and Cancel. */
export function BulkBillDetailDialog({ billId, onClose }: { billId: string | null; onClose: () => void }) {
  // Keep showing the last bill while the dialog animates out.
  const [shownId, setShownId] = useState<string | null>(null)
  useEffect(() => {
    if (billId) setShownId(billId)
  }, [billId])
  const { data: bill, error } = useBulkBill(shownId)
  const [paying, setPaying] = useState(false)
  const [cancellingBill, setCancellingBill] = useState(false)
  const [cancellingPayment, setCancellingPayment] = useState<BulkBillPayment | null>(null)
  const queryClient = useQueryClient()

  const cancelBill = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(`/api/v1/admin/bulk-utility-bills/${shownId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      if (!res.success) throw new Error(formatApiError(res.error))
    },
    onSuccess: async () => {
      adminToast({ title: 'Bill cancelled', description: 'Its Journal Entry was reversed.' })
      setCancellingBill(false)
      await invalidateBulkBills(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Could not cancel', description: e.message, variant: 'destructive' }),
  })

  const cancelPayment = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await apiFetch(`/api/v1/admin/bulk-utility-bills/payments/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      if (!res.success) throw new Error(formatApiError(res.error))
    },
    onSuccess: async () => {
      adminToast({ title: 'Payment cancelled', description: 'The money is back in its Cash & Bank Account.' })
      setCancellingPayment(null)
      await invalidateBulkBills(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Could not cancel', description: e.message, variant: 'destructive' }),
  })

  const ready = !!bill && bill.id === shownId
  const activePayments = ready ? bill.payments.filter((p) => !p.isCancelled) : []

  return (
    <>
      <DetailDialog
        open={!!billId}
        onOpenChange={(o) => (!o ? onClose() : undefined)}
        a11yTitle={ready ? `${UTILITY_LABEL[bill.utilityType]} bill, ${periodText(bill.periodStart, bill.periodEnd)}` : 'Bulk Utility Bill'}
        loading={!ready && !error}
        error={error}
        size="lg"
        skeleton={<DetailSkeleton tabs={0} stats={3} rows={4} />}
        eyebrow={
          ready ? (
            <>
              <BulkBillStatusBadge status={bill.status} overdue={bill.overdue} />
              {bill.reference ? <span className="text-[11px] text-slate-500">Bill no. {bill.reference}</span> : null}
            </>
          ) : undefined
        }
        title={
          ready ? (
            <span className="flex items-center gap-2.5">
              <UtilityIcon type={bill.utilityType} />
              <span className="min-w-0 truncate">
                {UTILITY_LABEL[bill.utilityType]} · {periodText(bill.periodStart, bill.periodEnd)}
              </span>
            </span>
          ) : undefined
        }
        subtitle={
          ready ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5" /> {bill.building.name}
              </span>
              <span>{bill.utilityCompany.name}</span>
              {bill.supplier ? <span>from {bill.supplier.name}</span> : null}
            </span>
          ) : undefined
        }
        footer={
          ready && bill.status !== 'CANCELLED' ? (
            <>
              {activePayments.length > 0 ? (
                <span className="mr-auto self-center text-[11px] text-slate-400">Cancel its payments to cancel the bill</span>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                className="border-slate-300 bg-white text-slate-700"
                disabled={activePayments.length > 0}
                title={activePayments.length > 0 ? 'Cancel its payments first' : undefined}
                onClick={() => setCancellingBill(true)}
              >
                <Ban /> Cancel bill
              </Button>
              <Button size="sm" disabled={bill.balance <= 0} onClick={() => setPaying(true)}>
                <Wallet /> {bill.balance > 0 ? 'Pay' : 'Paid in full'}
              </Button>
            </>
          ) : undefined
        }
      >
        {ready ? (
          <div className="space-y-5 px-5 py-5 sm:px-6">
            <div className="grid grid-cols-3 gap-3">
              <StatTile label="Total" value={money(bill.totalAmount)} />
              <StatTile label="Paid" value={money(bill.paidAmount)} tone={bill.paidAmount > 0 ? 'emerald' : undefined} />
              <StatTile
                label="Balance"
                value={bill.status === 'CANCELLED' ? '—' : money(bill.balance)}
                tone={bill.balance > 0 && bill.status !== 'CANCELLED' ? (bill.overdue ? 'rose' : 'amber') : undefined}
              />
            </div>

            {bill.status === 'CANCELLED' ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
                Cancelled {bill.cancelledAt ? fmtDay(bill.cancelledAt) : ''}
                {bill.cancelReason ? <> · “{bill.cancelReason}”</> : null}
              </div>
            ) : null}

            <BillFacts bill={bill} />

            <section>
              <h3 className={cn(mutedLabel, 'mb-2')}>Payments</h3>
              {bill.payments.length === 0 ? (
                <EmptyState
                  className="rounded-xl border border-dashed border-slate-200"
                  compact
                  icon={<Receipt />}
                  title="No payments yet"
                  body="Pay it in full or in parts from a Cash & Bank Account."
                />
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80">
                  {bill.payments.map((p) => (
                    <li
                      key={p.id}
                      className={cn(
                        'flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50/70',
                        p.isCancelled && 'bg-slate-50/70',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-sm font-medium tabular-nums text-slate-900', p.isCancelled && 'text-slate-400 line-through')}>
                          {money(p.amount)}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {fmtDay(p.paidAt)} · {p.account?.name ?? 'Cash & Bank'}
                          {p.paymentMethod ? ` · ${p.paymentMethod.name}` : ''}
                          {p.reference ? ` · ${p.reference}` : ''}
                        </p>
                        {p.isCancelled ? (
                          <p className="truncate text-[11px] text-rose-600">
                            Cancelled{p.cancelReason ? `: ${p.cancelReason}` : ''}
                          </p>
                        ) : null}
                      </div>
                      {!p.isCancelled ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-slate-500 hover:text-rose-700"
                          onClick={() => setCancellingPayment(p)}
                        >
                          Cancel
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </DetailDialog>

      <PayBulkBillDialog bill={paying && ready ? bill : null} onClose={() => setPaying(false)} />

      <CancelWithReasonDialog
        open={cancellingBill}
        onOpenChange={setCancellingBill}
        title="Cancel this bill?"
        description="The bill stays listed as Cancelled and its Journal Entry is reversed. You can enter the period again afterwards."
        confirmLabel="Cancel bill"
        pending={cancelBill.isPending}
        onConfirm={(reason) => cancelBill.mutate(reason)}
      />
      <CancelWithReasonDialog
        open={!!cancellingPayment}
        onOpenChange={(v) => (!v ? setCancellingPayment(null) : undefined)}
        title="Cancel this payment?"
        description={
          cancellingPayment
            ? `${money(cancellingPayment.amount)} goes back into ${cancellingPayment.account?.name ?? 'its Cash & Bank Account'} and the bill is owed again.`
            : ''
        }
        confirmLabel="Cancel payment"
        pending={cancelPayment.isPending}
        onConfirm={(reason) => cancellingPayment && cancelPayment.mutate({ id: cancellingPayment.id, reason })}
      />
    </>
  )
}

export function UtilityIcon({ type, className }: { type: BulkBillDetail['utilityType']; className?: string }) {
  const Icon = UTILITY_ICON[type]
  return (
    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', UTILITY_TINT[type], className)}>
      <Icon className="h-4 w-4" />
    </span>
  )
}

function BillFacts({ bill }: { bill: BulkBillDetail }) {
  const metered = isMetered(bill.utilityType)
  const unit = bill.unitLabel || bill.utilityCompany.unitLabel || 'units'
  const adjusted = bill.suggestedTotal !== null ? cents(bill.totalAmount - bill.suggestedTotal) : 0
  const rows: [string, React.ReactNode][] = [
    ...(metered
      ? ([
          ['Main meter usage', bill.usage !== null ? `${qty(bill.usage)} ${unit}` : '—'],
          ['Buying rate', bill.buyingRate !== null ? `${formatRate(bill.buyingRate)} per ${unit}` : 'Not set'],
        ] as [string, React.ReactNode][])
      : ([['Buying rate', bill.buyingRate !== null ? `${money(bill.buyingRate)} per Building` : 'Not set']] as [
          string,
          React.ReactNode,
        ][])),
    [
      'Suggested',
      bill.suggestedTotal !== null ? (
        <span>
          {money(bill.suggestedTotal)}
          {adjusted !== 0 ? (
            <span className="ml-1.5 text-[11px] text-slate-500">
              ({adjusted > 0 ? '+' : '−'}
              {money(Math.abs(adjusted))} on the paper bill)
            </span>
          ) : null}
        </span>
      ) : (
        '—'
      ),
    ],
    ['Bill date', fmtDay(bill.billDate)],
    [
      'Due',
      bill.dueDate ? (
        <span className={cn(bill.overdue && 'font-medium text-rose-700')}>
          {fmtDay(bill.dueDate)}
          {bill.overdue ? ' · overdue' : ''}
        </span>
      ) : (
        'No due date'
      ),
    ],
  ]
  return (
    <section className="rounded-xl border border-slate-200/80 p-4">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 sm:block">
            <dt className="text-xs font-medium text-slate-500">{k}</dt>
            <dd className="text-right tabular-nums text-slate-900 sm:mt-0.5 sm:text-left">{v}</dd>
          </div>
        ))}
      </dl>
      {bill.notes ? <p className="mt-3 whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{bill.notes}</p> : null}
      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
        <CalendarDays className="h-3 w-3" /> Period {fmtDay(bill.periodStart)} – {fmtDay(bill.periodEnd)}
      </p>
    </section>
  )
}

/** Pay all or part of a bill from a Cash & Bank Account; never more than its balance. */
function PayBulkBillDialog({ bill, onClose }: { bill: BulkBillDetail | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [methodId, setMethodId] = useState('')
  const [paidAt, setPaidAt] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const balance = bill?.balance ?? 0

  useEffect(() => {
    if (!bill) return
    setAmount(String(bill.balance))
    setPaidAt(todayIso())
    setReference('')
    setNotes('')
  }, [bill])

  const value = parseFloat(amount)
  const amountError =
    amount === ''
      ? null
      : Number.isNaN(value) || value <= 0
        ? 'Enter an amount greater than zero'
        : Math.round(value * 100) > Math.round(balance * 100)
          ? `Cannot be more than the ${money(balance)} balance`
          : null

  const mutation = useMutation({
    mutationFn: async () => {
      if (!bill) throw new Error('No bill chosen')
      const res = await apiFetch(`/api/v1/admin/bulk-utility-bills/${bill.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: value,
          accountId,
          paymentMethodId: methodId || undefined,
          paidAt: paidAt || undefined,
          reference: reference.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Payment failed')
    },
    onSuccess: async () => {
      const left = cents(balance - value)
      adminToast({
        title: 'Payment recorded',
        description: left > 0 ? `${money(value)} paid · ${money(left)} still owed` : `${money(value)} paid · bill settled`,
      })
      onClose()
      await invalidateBulkBills(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Payment failed', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={!!bill} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className='sm:max-w-md'>
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Pay Bulk Utility Bill</DialogTitle>
          <DialogDescription>
            {bill ? (
              <>
                {bill.building.name} · {UTILITY_LABEL[bill.utilityType]} {periodText(bill.periodStart, bill.periodEnd)} —{' '}
                <b className="tabular-nums text-amber-700">{money(balance)}</b> owed.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="bub-pay-amount" required>
              Amount
            </Label>
            <div className="flex gap-2">
              <Input
                id="bub-pay-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={!!amountError}
                className={cn(fieldCls, 'tabular-nums')}
                autoFocus
              />
              <Button type="button" variant="outline" className="h-9 shrink-0 border-slate-300" onClick={() => setAmount(String(balance))}>
                All {money(balance)}
              </Button>
            </div>
            <p className={cn('h-4 text-[11px]', amountError ? 'text-rose-600' : 'text-slate-500')}>
              {amountError ??
                (amount !== '' && !Number.isNaN(value) && value < balance
                  ? `Part payment · ${money(cents(balance - value))} still owed after this`
                  : '')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bub-pay-from" required>
                Paid from
              </Label>
              <CashAndBankAccountSelect id="bub-pay-from" value={accountId} onValueChange={setAccountId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bub-pay-method">Method</Label>
              <PaymentMethodSelect id="bub-pay-method" value={methodId} onValueChange={setMethodId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bub-pay-date">Date</Label>
              <DateInput id="bub-pay-date" value={paidAt} max={todayIso()} onChange={(e) => setPaidAt(e.target.value)} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bub-pay-ref">Reference</Label>
              <Input id="bub-pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={fieldCls} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bub-pay-notes">Note</Label>
            <Textarea
              id="bub-pay-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="border-slate-300 bg-white bg-none shadow-none"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
             
              disabled={mutation.isPending || amount === '' || !!amountError || !accountId}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : amount !== '' && !amountError ? (
                `Pay ${money(value)}`
              ) : (
                'Pay'
              )}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
