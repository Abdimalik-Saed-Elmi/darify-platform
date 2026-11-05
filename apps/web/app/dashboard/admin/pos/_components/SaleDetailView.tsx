'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, BookOpen, Loader2, Trash2 } from 'lucide-react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidatePosRelatedCaches } from '@/lib/admin-query-invalidation'
import { tenantDisplayName } from '@/lib/tenant-display'
import { formatUnitContext } from '@/lib/format-unit-label'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { PosSaleRow } from './types'
import { isSaleVoided } from './types'
import { useShopPermissions } from './shop-permissions'
import { PrintReceiptButton, SaleReceipt } from './SaleReceipt'
import {
  FormDialogContent,
  dateTime,
  money,
  num,
  qty,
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

/** Number, status and date of a sale — the detail dialog header. */
export function SaleHeading({ sale, as: As = 'h2' }: { sale: PosSaleRow; as?: 'h1' | 'h2' }) {
  return (
    <div className="min-w-0">
      <div className="flex min-h-5 flex-wrap items-center gap-1.5">
        <SaleStatusBadge paymentStatus={sale.paymentStatus} status={sale.status} />
        {isSaleVoided(sale) ? <SaleStatusBadge paymentStatus={sale.paymentStatus} /> : null}
      </div>
      <As className="mt-1 font-mono text-xl font-semibold tracking-tight text-slate-900">{sale.saleNumber}</As>
      <p className="mt-0.5 text-sm text-slate-500">
        {dateTime(sale.soldAt)} · {tenantDisplayName(sale.tenant)}
      </p>
    </div>
  )
}

/** Everything about one sale: figures, lines, the Receipt, and Void for admins. */
export function SaleDetailPanel({ sale, onRemoved }: { sale: PosSaleRow; onRemoved?: () => void }) {
  const { canVoid } = useShopPermissions()
  const router = useRouter()
  const voided = isSaleVoided(sale)
  const [voidOpen, setVoidOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const discount = sale.discountAmount ?? 0
  const subtotal = sale.subtotal ?? sale.grandTotal
  const paidVia = [sale.paymentMethod?.name, sale.paidIntoAccount ? `into ${sale.paidIntoAccount.name}` : null]
    .filter(Boolean)
    .join(' ')
  const pad = 'px-5 sm:px-6'

  return (
    <div>
      <div className={cn('space-y-4 pb-4 pt-5', pad)}>
        <div className="flex flex-wrap gap-2">
          <PrintReceiptButton sale={sale} className="h-8 px-3 text-sm" />
          <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
            <Link href={`/dashboard/admin/pos/ledger/${sale.tenant.id}`}>
              <BookOpen /> Shop Account
            </Link>
          </Button>
          {canVoid ? (
            <span className="ml-auto flex gap-2">
              {!voided ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                  onClick={() => setVoidOpen(true)}
                >
                  <Ban /> Void sale
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                className="border-rose-300 bg-white text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                onClick={() => setRemoveOpen(true)}
              >
                <Trash2 /> Remove
              </Button>
            </span>
          ) : null}
        </div>

        {voided ? (
          <div className="rounded-lg border border-rose-200/80 bg-rose-50 px-3.5 py-3 text-sm text-rose-900">
            <p className="font-medium">
              Voided{sale.voidedAt ? ` ${dateTime(sale.voidedAt)}` : ''}
              {sale.voidedBy?.name ? ` by ${sale.voidedBy.name}` : ''}
            </p>
            {sale.voidReason ? <p className="mt-0.5">{sale.voidReason}</p> : null}
            <p className="mt-1 text-xs text-rose-800">
              The stock went back to its batches, the amount paid left its Cash &amp; Bank Account again, and the
              amount owed no longer counts on the Shop Account.
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Total" value={money(sale.grandTotal)} sub={discount > 0 ? `after ${money(discount)} off` : undefined} struck={voided} />
          <Figure label="Paid" value={money(sale.amountPaid)} tone="emerald" sub={paidVia || undefined} />
          <Figure label="Owed" value={money(sale.amountOwed)} tone={sale.amountOwed > 0 ? 'amber' : undefined} sub="on Shop Account" />
          <Figure label="Cashier" value={sale.cashier.name} small />
        </div>
      </div>

      <Tabs defaultValue="details" className="gap-0">
        <TabsList className={stickyTabsList}>
          <TabsTrigger value="details" className={underlineTabsTrigger}>
            Details
          </TabsTrigger>
          <TabsTrigger value="receipt" className={underlineTabsTrigger}>
            Receipt
          </TabsTrigger>
        </TabsList>
        <TabsContent value="details" className={cn('mt-0 space-y-4 py-5', pad, tabPanelMotion)}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Tenant</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{tenantDisplayName(sale.tenant)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Unit</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {formatUnitContext(sale.unit.building.name, sale.unit.unitNumber)}
              </dd>
            </div>
            {sale.notes ? (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Note</dt>
                <dd className="mt-0.5 text-slate-700">{sale.notes}</dd>
              </div>
            ) : null}
          </dl>

          <div className="overflow-x-auto rounded-xl border border-slate-200/80">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Product</th>
                  <th className={cn(th, 'text-right')}>Qty</th>
                  <th className={cn(th, 'text-right')}>Price</th>
                  <th className={cn(th, 'text-right')}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {sale.lineItems.map((l) => (
                  <tr key={l.id} className={tr}>
                    <td className={td}>
                      <div className="font-medium text-slate-900">{l.itemName}</div>
                      <div className="text-[11px] text-slate-500">{l.categoryName}</div>
                    </td>
                    <td className={cn(td, num)}>{qty(l.quantity)}</td>
                    <td className={cn(td, num, 'text-slate-600')}>{money(l.unitPrice)}</td>
                    <td className={cn(td, num, 'font-medium text-slate-900')}>{money(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50/80 text-sm">
                {discount > 0 ? (
                  <>
                    <tr>
                      <td colSpan={3} className={cn(td, 'py-1.5 text-right text-slate-600')}>
                        Subtotal
                      </td>
                      <td className={cn(td, num, 'py-1.5')}>{money(subtotal)}</td>
                    </tr>
                    <tr>
                      <td colSpan={3} className={cn(td, 'py-1.5 text-right text-slate-600')}>
                        Discount
                      </td>
                      <td className={cn(td, num, 'py-1.5 text-rose-700')}>−{money(discount)}</td>
                    </tr>
                  </>
                ) : null}
                <tr>
                  <td colSpan={3} className={cn(td, 'text-right font-semibold text-slate-900')}>
                    Total
                  </td>
                  <td className={cn(td, num, 'text-base font-semibold text-slate-900', voided && 'line-through')}>
                    {money(sale.grandTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </TabsContent>
        <TabsContent value="receipt" className={cn('mt-0 bg-slate-50/60 py-6', pad, tabPanelMotion)}>
          <SaleReceipt sale={sale} />
        </TabsContent>
      </Tabs>

      <VoidSaleDialog sale={sale} open={voidOpen} onOpenChange={setVoidOpen} />
      <VoidSaleDialog
        sale={sale}
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        remove
        onRemoved={() => (onRemoved ? onRemoved() : router.push('/dashboard/admin/pos?tab=sales'))}
      />
    </div>
  )
}

function Figure({
  label,
  value,
  sub,
  tone,
  small,
  struck,
}: {
  label: string
  value: string
  sub?: string
  tone?: 'emerald' | 'amber'
  small?: boolean
  struck?: boolean
}) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 truncate font-semibold tabular-nums text-slate-900',
          small ? 'text-sm leading-6' : 'text-lg leading-6',
          tone === 'emerald' && 'text-emerald-700',
          tone === 'amber' && 'text-amber-700',
          struck && 'line-through decoration-rose-500/70',
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 h-4 truncate text-[11px] text-slate-500">{sub}</p>
    </div>
  )
}

/**
 * Void a sale (it stays listed as Voided), or remove it from the lists
 * (`remove`): a sale not yet voided is voided first, so the same reason and
 * rules apply; its stock, cash and books history is kept either way.
 */
export function VoidSaleDialog({
  sale,
  open,
  onOpenChange,
  remove,
  onRemoved,
}: {
  sale: PosSaleRow
  open: boolean
  onOpenChange: (o: boolean) => void
  remove?: boolean
  onRemoved?: () => void
}) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const alreadyVoided = isSaleVoided(sale)
  const needsReason = !alreadyVoided
  const voidMutation = useMutation({
    mutationFn: async () => {
      if (needsReason && !reason.trim()) throw new Error('A reason is required')
      const res = remove
        ? await apiFetch(`/api/v1/admin/pos/sales/${sale.id}`, { method: 'DELETE', body: JSON.stringify({ reason: reason.trim() }) })
        : await apiFetch(`/api/v1/admin/pos/sales/${sale.id}/void`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) })
      if (!res.success) throw new Error(formatApiError(res.error) || (remove ? 'Remove failed' : 'Void failed'))
      return res.data
    },
    onSuccess: async () => {
      adminToast(
        remove
          ? { title: 'Sale removed', description: `${sale.saleNumber} no longer appears in the lists` }
          : { title: 'Sale voided', description: `${sale.saleNumber} was voided` },
      )
      onOpenChange(false)
      setReason('')
      await invalidatePosRelatedCaches(queryClient)
      if (remove) onRemoved?.()
    },
    onError: (e: Error) =>
      adminToast({ title: remove ? 'Could not remove' : 'Void failed', description: e.message, variant: 'destructive' }),
  })

  const undoText = (
    <>
      The stock goes back to the batches it came from
      {sale.amountPaid > 0 ? `, ${money(sale.amountPaid)} leaves ${sale.paidIntoAccount?.name ?? 'its Cash & Bank Account'} again` : ''}
      {sale.amountOwed > 0 ? `, and ${money(sale.amountOwed)} comes off the Shop Account` : ''}.
    </>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent className='sm:max-w-md'>
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">
            {remove ? `Remove ${sale.saleNumber}?` : `Void ${sale.saleNumber}?`}
          </DialogTitle>
          <DialogDescription>
            {remove ? (
              alreadyVoided ? (
                <>It was voided, so its stock and money are already back. It disappears from the sales lists; the stock and Cash &amp; Bank history keep it. This cannot be undone.</>
              ) : (
                <>{undoText} Then the sale disappears from the sales lists. This cannot be undone.</>
              )
            ) : (
              <>{undoText} The sale stays listed as Voided. This cannot be undone.</>
            )}
          </DialogDescription>
        </DialogHeader>
        {needsReason ? (
          <div className="space-y-2">
            <Label htmlFor="void-reason" required>
              Reason
            </Label>
            <Textarea
              id="void-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="e.g. Rang up twice"
              className="border-slate-300 bg-white bg-none shadow-none"
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" className="border-slate-300" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => voidMutation.mutate()}
            disabled={voidMutation.isPending || (needsReason && !reason.trim())}
          >
            {voidMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {remove ? 'Removing…' : 'Voiding…'}
              </>
            ) : remove ? (
              alreadyVoided ? 'Remove sale' : 'Void and remove'
            ) : (
              'Void sale'
            )}
          </Button>
        </DialogFooter>
      </FormDialogContent>
    </Dialog>
  )
}

/** The full-page view of a sale (/pos/sales/[saleId]). */
export function SaleDetailView({ sale }: { sale: PosSaleRow }) {
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: 'Shop', href: '/dashboard/admin/pos' },
          { label: 'Sales', href: '/dashboard/admin/pos?tab=sales' },
          { label: sale.saleNumber },
        ]}
        title={<span className="font-mono">{sale.saleNumber}</span>}
        meta={<SaleStatusBadge paymentStatus={sale.paymentStatus} status={sale.status} />}
        description={`${dateTime(sale.soldAt)} · ${tenantDisplayName(sale.tenant)}`}
      />
      <Card className="overflow-hidden">
        <SaleDetailPanel sale={sale} />
      </Card>
    </div>
  )
}
