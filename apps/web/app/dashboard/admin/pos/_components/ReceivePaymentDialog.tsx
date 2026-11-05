'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidatePosRelatedCaches } from '@/lib/admin-query-invalidation'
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
import { CashAndBankAccountSelect } from '@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect'
import { PaymentMethodSelect } from '@/app/dashboard/admin/financial/_components/PaymentMethodSelect'
import { LAST_ACCOUNT_KEY, LAST_METHOD_KEY, readPref, writePref } from './sale-cart'
import {
  FormDialogContent,
  fieldCls,
  money,
} from '@/components/business-kit'

export interface ReceivePaymentTarget {
  tenantId: string
  tenantName: string
  owed: number
}

/** Receive money against a Tenant's Shop Account, into a Cash & Bank Account. */
export function ReceivePaymentDialog({
  target,
  onClose,
}: {
  target: ReceivePaymentTarget | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [accountId, setAccountId] = useState('')
  const [methodId, setMethodId] = useState('')
  const owed = target?.owed ?? 0

  useEffect(() => {
    if (!target) return
    setAmount('')
    setNotes('')
    setAccountId((v) => v || readPref(LAST_ACCOUNT_KEY))
    setMethodId((v) => v || readPref(LAST_METHOD_KEY))
  }, [target])

  const value = parseFloat(amount)
  const amountError =
    amount === ''
      ? null
      : Number.isNaN(value) || value <= 0
        ? 'Enter an amount greater than zero'
        : Math.round(value * 100) > Math.round(owed * 100)
          ? `Cannot be more than the ${money(owed)} owed`
          : null

  const mutation = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error('No Tenant chosen')
      if (amount === '' || amountError) throw new Error(amountError ?? 'Enter the amount')
      if (!accountId) throw new Error('Choose the Cash & Bank Account it was paid into')
      if (!methodId) throw new Error('Choose the payment method')
      const res = await apiFetch(`/api/v1/admin/pos/ledger/${target.tenantId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: value,
          paidIntoAccountId: accountId,
          paymentMethodId: methodId,
          notes: notes.trim() || null,
        }),
      })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Payment failed')
      return res.data
    },
    onSuccess: async () => {
      writePref(LAST_ACCOUNT_KEY, accountId)
      writePref(LAST_METHOD_KEY, methodId)
      adminToast({
        title: 'Payment received',
        description: `${money(value)} from ${target?.tenantName}`,
      })
      onClose()
      await invalidatePosRelatedCaches(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Payment failed', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={!!target} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className='sm:max-w-md'>
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Receive payment</DialogTitle>
          <DialogDescription>
            {target?.tenantName} owes <b className="tabular-nums text-amber-700">{money(owed)}</b> on their Shop Account.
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
            <Label htmlFor="shop-pay-amount" required>
              Amount
            </Label>
            <div className="flex gap-2">
              <Input
                id="shop-pay-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                aria-invalid={!!amountError}
                className={cn(fieldCls, 'tabular-nums')}
                autoFocus
              />
              <Button
                type="button"
                variant="outline"
                className="h-9 shrink-0 border-slate-300"
                onClick={() => setAmount(String(owed))}
              >
                All {money(owed)}
              </Button>
            </div>
            <p className={cn('h-4 text-[11px]', amountError ? 'text-rose-600' : 'text-slate-500')}>
              {amountError ??
                (amount !== '' && !Number.isNaN(value) && value < owed
                  ? `${money(Math.round((owed - value) * 100) / 100)} still owed after this`
                  : '')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="shop-pay-into" required>
                Paid into
              </Label>
              <CashAndBankAccountSelect id="shop-pay-into" value={accountId} onValueChange={setAccountId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shop-pay-method" required>
                Method
              </Label>
              <PaymentMethodSelect id="shop-pay-method" value={methodId} onValueChange={setMethodId} className={fieldCls} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shop-pay-notes">Note (optional)</Label>
            <Textarea
              id="shop-pay-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="border-slate-300 bg-white bg-none shadow-none"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
             
              disabled={mutation.isPending || amount === '' || !!amountError || !accountId || !methodId}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : amount !== '' && !amountError ? (
                `Receive ${money(value)}`
              ) : (
                'Receive payment'
              )}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
