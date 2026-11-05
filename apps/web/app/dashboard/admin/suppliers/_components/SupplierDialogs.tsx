'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CashAndBankAccountSelect } from '@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect'
import { PaymentMethodSelect } from '@/app/dashboard/admin/financial/_components/PaymentMethodSelect'
import { cents, fieldCls, FormDialogContent, money } from '@/components/business-kit'
import { invalidateSupplierAccounts, supplierSend, todayIso, type Supplier, type SupplierBillRow } from './supplier-api'
import { DateInput } from "@/components/ui/date-input"

const textareaCls = 'border-slate-300 bg-white bg-none shadow-none'
const NO_BUILDING = '__company__'

// ------------------------------------------------------------ add / edit

/** Add a Supplier, or edit one (name, contact details, notes, active). Centered dialog. */
export function SupplierFormDialog({
  open,
  supplier,
  onClose,
  onSaved,
}: {
  open: boolean
  /** Editing this Supplier; null adds a new one. */
  supplier: Supplier | null
  onClose: () => void
  onSaved?: (s: Supplier) => void
}) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', notes: '', isActive: true })
  useEffect(() => {
    if (!open) return
    setForm({
      name: supplier?.name ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      address: supplier?.address ?? '',
      notes: supplier?.notes ?? '',
      isActive: supplier?.isActive ?? true,
    })
  }, [open, supplier])
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const save = useMutation({
    mutationFn: () =>
      supplierSend<Supplier>(
        supplier ? `/api/v1/admin/suppliers/${supplier.id}` : '/api/v1/admin/suppliers',
        {
          name: form.name,
          phone: form.phone || null,
          email: form.email || null,
          address: form.address || null,
          notes: form.notes || null,
          ...(supplier ? { isActive: form.isActive } : {}),
        },
        supplier ? 'PATCH' : 'POST',
      ),
    onSuccess: async (saved) => {
      adminToast({ title: supplier ? 'Supplier updated' : 'Supplier added', description: saved.name })
      await invalidateSupplierAccounts(queryClient)
      onSaved?.(saved)
      onClose()
    },
    onError: (e: Error) => adminToast({ title: 'Could not save', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">{supplier ? 'Edit Supplier' : 'Add a Supplier'}</DialogTitle>
          <DialogDescription>A business the Company buys goods or services from.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="sup-name" required>
              Name
            </Label>
            <Input id="sup-name" value={form.name} onChange={set('name')} className={fieldCls} autoFocus maxLength={120} placeholder="e.g. BECO, Hodan Hardware" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sup-phone">Phone</Label>
              <Input id="sup-phone" value={form.phone} onChange={set('phone')} className={fieldCls} inputMode="tel" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sup-email">Email</Label>
              <Input id="sup-email" type="email" value={form.email} onChange={set('email')} className={fieldCls} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sup-address">Address</Label>
            <Input id="sup-address" value={form.address} onChange={set('address')} className={fieldCls} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sup-notes">Notes</Label>
            <Textarea id="sup-notes" rows={2} value={form.notes} onChange={set('notes')} className={textareaCls} placeholder="Account number, contact person, terms…" />
          </div>
          {supplier ? (
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm">
              <span>
                <span className="font-medium text-slate-900">Active</span>
                <span className="block text-xs text-slate-500">Inactive Suppliers are hidden from pickers; their history stays.</span>
              </span>
              <Switch checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
            </label>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.name.trim() || save.isPending}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {supplier ? 'Save changes' : 'Add Supplier'}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------ new bill

type CategoryOption = { id: string; name: string; isActive: boolean; isDeleted: boolean }

/** A bill from the Supplier for goods or services bought on credit: owed until paid. */
export function NewSupplierBillDialog({ supplier, open, onClose }: { supplier: Supplier; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const blank = { description: '', amount: '', categoryId: '', billDate: todayIso(), dueDate: '', reference: '', buildingId: NO_BUILDING, notes: '' }
  const [form, setForm] = useState(blank)
  useEffect(() => {
    if (open) setForm({ ...blank, billDate: todayIso() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const { data: categories = [] } = useQuery({
    queryKey: ['expense-categories', 'active'],
    enabled: open,
    queryFn: async () => {
      const res = await apiFetch<CategoryOption[]>('/api/v1/admin/expenses/categories?includeInactive=true')
      if (!res.success) throw new Error(formatApiError(res.error))
      return res.data || []
    },
    staleTime: 60_000,
  })
  const { data: buildings = [] } = useQuery({
    queryKey: ['branches'],
    enabled: open,
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>('/api/v1/admin/branches')
      if (!res.success) throw new Error(formatApiError(res.error))
      return res.data || []
    },
    staleTime: 60_000,
  })

  const amount = parseFloat(form.amount)
  const amountOk = !Number.isNaN(amount) && amount > 0
  const save = useMutation({
    mutationFn: () =>
      supplierSend(`/${supplier.id}/bills`, {
        description: form.description,
        amount,
        categoryId: form.categoryId,
        billDate: form.billDate || undefined,
        dueDate: form.dueDate || undefined,
        reference: form.reference || undefined,
        buildingId: form.buildingId === NO_BUILDING ? undefined : form.buildingId,
        notes: form.notes || undefined,
      }),
    onSuccess: async () => {
      adminToast({ title: 'Supplier Bill added', description: `${money(amount)} owed to ${supplier.name}` })
      await invalidateSupplierAccounts(queryClient)
      onClose()
    },
    onError: (e: Error) => adminToast({ title: 'Could not add the bill', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">New bill from {supplier.name}</DialogTitle>
          <DialogDescription>Bought on credit: the cost goes to its Expense Category and the amount is owed to the Supplier until paid.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="sb-desc" required>
              What was bought
            </Label>
            <Input id="sb-desc" value={form.description} onChange={set('description')} className={fieldCls} maxLength={200} autoFocus placeholder="e.g. Pipe repairs, 3rd floor" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sb-amount" required>
                Amount
              </Label>
              <Input id="sb-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} className={cn(fieldCls, 'tabular-nums')} />
            </div>
            <div className="space-y-1.5">
              <Label required>Expense Category</Label>
              <SearchableSelect
                value={form.categoryId}
                onValueChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
                placeholder="Choose category"
                searchPlaceholder="Search categories…"
                emptyText="No active categories."
                options={categories.filter((c) => c.isActive && !c.isDeleted).map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sb-date">Bill date</Label>
              <DateInput id="sb-date" max={todayIso()} value={form.billDate} onValueChange={(v) => setForm((f) => ({ ...f, billDate: v }))} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sb-due">Due date</Label>
              <DateInput id="sb-due" min={form.billDate || undefined} value={form.dueDate} onValueChange={(v) => setForm((f) => ({ ...f, dueDate: v }))} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sb-ref">Supplier&apos;s bill no.</Label>
              <Input id="sb-ref" value={form.reference} onChange={set('reference')} className={fieldCls} placeholder="Optional" />
            </div>
            <div className="space-y-1.5">
              <Label>Building</Label>
              <SearchableSelect
                value={form.buildingId}
                onValueChange={(v) => setForm((f) => ({ ...f, buildingId: v }))}
                placeholder="Company-wide"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings."
                options={[{ value: NO_BUILDING, label: 'Company-wide' }, ...buildings.map((b) => ({ value: b.id, label: b.name }))]}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sb-notes">Note</Label>
            <Textarea id="sb-notes" rows={2} value={form.notes} onChange={set('notes')} className={textareaCls} />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.description.trim() || !amountOk || !form.categoryId || save.isPending}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {amountOk ? `Add bill · ${money(amount)}` : 'Add bill'}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------ pay a bill

/** Pay all or part of a Supplier Bill (or Bulk Utility Bill) from a Cash & Bank Account. */
export function PaySupplierBillDialog({ bill, supplierName, onClose }: { bill: SupplierBillRow | null; supplierName: string; onClose: () => void }) {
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

  const pay = useMutation({
    mutationFn: () => {
      if (!bill) throw new Error('No bill chosen')
      const path = bill.kind === 'UTILITY_BILL' ? `/api/v1/admin/bulk-utility-bills/${bill.id}/payments` : `/bills/${bill.id}/payments`
      return supplierSend(path, {
        amount: value,
        accountId,
        paymentMethodId: methodId || undefined,
        paidAt: paidAt || undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      })
    },
    onSuccess: async () => {
      const left = cents(balance - value)
      adminToast({ title: 'Payment recorded', description: left > 0 ? `${money(value)} paid · ${money(left)} still owed` : `${money(value)} paid · bill settled` })
      onClose()
      await invalidateSupplierAccounts(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Payment failed', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={!!bill} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Pay {supplierName}</DialogTitle>
          <DialogDescription>
            {bill ? (
              <>
                {bill.number} · {bill.description} — <b className="tabular-nums text-amber-700">{money(balance)}</b> owed.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            pay.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="sp-amount" required>
              Amount
            </Label>
            <div className="flex gap-2">
              <Input
                id="sp-amount"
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
              {amountError ?? (amount !== '' && !Number.isNaN(value) && value < balance ? `Part payment · ${money(cents(balance - value))} still owed after this` : '')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sp-from" required>
                Paid from
              </Label>
              <CashAndBankAccountSelect id="sp-from" value={accountId} onValueChange={setAccountId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-method">Method</Label>
              <PaymentMethodSelect id="sp-method" value={methodId} onValueChange={setMethodId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-date">Date</Label>
              <DateInput id="sp-date" value={paidAt} max={todayIso()} onChange={(e) => setPaidAt(e.target.value)} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-ref">Reference</Label>
              <Input id="sp-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={fieldCls} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-notes">Note</Label>
            <Textarea id="sp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pay.isPending || amount === '' || !!amountError || !accountId}>
              {pay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {amount !== '' && !amountError ? `Pay ${money(value)}` : 'Pay'}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------ payout

/**
 * Pay a Supplier what Tenants paid for its utility (a Supplier Payout), from
 * a Cash & Bank Account — never more than is payable now.
 */
export function PayoutDialog({
  open,
  supplierId,
  supplierName,
  payable,
  onClose,
}: {
  open: boolean
  supplierId: string
  supplierName: string
  payable: number
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [methodId, setMethodId] = useState('')
  const [paidAt, setPaidAt] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  useEffect(() => {
    if (!open) return
    setAmount(String(payable))
    setPaidAt(todayIso())
    setReference('')
    setNotes('')
  }, [open, payable])

  const value = parseFloat(amount)
  const amountError =
    amount === ''
      ? null
      : Number.isNaN(value) || value <= 0
        ? 'Enter an amount greater than zero'
        : Math.round(value * 100) > Math.round(payable * 100)
          ? `Cannot be more than the ${money(payable)} payable`
          : null

  const pay = useMutation({
    mutationFn: () =>
      supplierSend(`/${supplierId}/payouts`, {
        amount: value,
        accountId,
        paymentMethodId: methodId || undefined,
        paidAt: paidAt || undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    onSuccess: async () => {
      adminToast({ title: `${supplierName} paid`, description: `${money(value)} paid out` })
      onClose()
      await invalidateSupplierAccounts(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Payment failed', description: e.message, variant: 'destructive' }),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Pay {supplierName}</DialogTitle>
          <DialogDescription>
            What Tenants paid for its utility: <b className="tabular-nums text-amber-700">{money(payable)}</b> payable now.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            pay.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="po-amount" required>
              Amount
            </Label>
            <div className="flex gap-2">
              <Input
                id="po-amount"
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
              <Button type="button" variant="outline" className="h-9 shrink-0 border-slate-300" onClick={() => setAmount(String(payable))}>
                All {money(payable)}
              </Button>
            </div>
            <p className={cn('h-4 text-[11px]', amountError ? 'text-rose-600' : 'text-slate-500')}>
              {amountError ?? (amount !== '' && !Number.isNaN(value) && value < payable ? `${money(cents(payable - value))} still payable after this` : '')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="po-from" required>
                Paid from
              </Label>
              <CashAndBankAccountSelect id="po-from" value={accountId} onValueChange={setAccountId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="po-method">Method</Label>
              <PaymentMethodSelect id="po-method" value={methodId} onValueChange={setMethodId} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="po-date">Date</Label>
              <DateInput id="po-date" value={paidAt} max={todayIso()} onChange={(e) => setPaidAt(e.target.value)} className={fieldCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="po-ref">Reference</Label>
              <Input id="po-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={fieldCls} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-notes">Note</Label>
            <Textarea id="po-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="border-slate-300" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pay.isPending || amount === '' || !!amountError || !accountId}>
              {pay.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {amount !== '' && !amountError ? `Pay ${money(value)}` : 'Pay'}
            </Button>
          </DialogFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  )
}
