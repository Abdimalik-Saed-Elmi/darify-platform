'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Check, ChevronsUpDown, Loader2, Minus, Plus, ShoppingCart, StickyNote, Trash2, User } from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { tenantDisplayName } from '@/lib/tenant-display'
import { formatUnitContext } from '@/lib/format-unit-label'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  CashAndBankAccountSelect,
  useActiveCashAndBankAccounts,
} from '@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect'
import { PaymentMethodSelect } from '@/app/dashboard/admin/financial/_components/PaymentMethodSelect'
import type { PosCartLine, PosPaymentStatus } from './types'
import type { SaleCart } from './sale-cart'
import { useShopAccount, useTenantSearch, useTenantUnits } from './shop-data'
import { EmptyState, SkeletonBar, fieldCls, money, mutedLabel, qty } from '@/components/business-kit'

const PAY_MODES: { value: PosPaymentStatus; label: string }[] = [
  { value: 'PAID', label: 'Paid' },
  { value: 'PARTIAL_PAID', label: 'Part paid' },
  { value: 'CUSTOMER_ACCOUNT', label: 'Shop Account' },
]

/** The cart + checkout column of the Sale screen (also the phone cart dialog). */
export function SaleCartPanel({
  cart,
  onCheckout,
  pending,
}: {
  cart: SaleCart
  onCheckout: () => void
  pending: boolean
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-slate-100 p-4">
        <TenantUnitFields cart={cart} />
      </div>

      <div className="flex items-center justify-between px-4 pb-1 pt-3">
        <span className={mutedLabel}>Current sale</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
          {cart.lines.length} line{cart.lines.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {cart.lines.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart />}
            title="Cart is empty"
            body="Tap a product, or search with / and press Enter."
            className="py-10"
            compact
          />
        ) : (
          <ul className="divide-y divide-slate-100 px-1">
            {cart.lines.map((l, i) => (
              <CartLine key={l.productId} line={l} cart={cart} n={i + 1} />
            ))}
          </ul>
        )}
      </div>

      <CheckoutFooter cart={cart} onCheckout={onCheckout} pending={pending} />
    </div>
  )
}

function CartLine({ line, cart, n }: { line: PosCartLine; cart: SaleCart; n: number }) {
  const atMax = line.quantity >= line.quantityOnHand
  const over = line.quantity > line.quantityOnHand
  return (
    <li className="animate-in fade-in-0 slide-in-from-right-2 px-3 py-3 duration-200">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-semibold tabular-nums text-slate-500">
            {n}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">{line.name}</p>
            <p className="text-xs tabular-nums text-slate-500">
              {qty(line.quantity)} × {money(line.unitPrice)} / {line.unitOfMeasure}
            </p>
          </div>
        </div>
        <p className="text-sm font-semibold tabular-nums text-slate-900">{money(line.unitPrice * line.quantity)}</p>
      </div>
      <div className="mt-2 flex items-center gap-2 pl-7">
        <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <button
            type="button"
            className="p-1.5 text-slate-600 transition-colors hover:bg-slate-100"
            onClick={() => cart.setQty(line.productId, line.quantity - 1)}
            aria-label={`One less ${line.name}`}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <QtyInput line={line} onCommit={(q) => cart.setQty(line.productId, q)} />
          <button
            type="button"
            className="p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30"
            disabled={atMax}
            onClick={() => cart.setQty(line.productId, line.quantity + 1)}
            aria-label={`One more ${line.name}`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        {atMax ? (
          <span className={cn('text-[11px] font-medium', over ? 'text-rose-700' : 'text-amber-700')}>
            {over ? `Only ${qty(line.quantityOnHand)} left now` : `All ${qty(line.quantityOnHand)} in stock`}
          </span>
        ) : null}
        <button
          type="button"
          className="ml-auto rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
          onClick={() => cart.remove(line.productId)}
          aria-label={`Remove ${line.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  )
}

/** Typed quantity, committed on blur / Enter and clamped to stock by the cart. */
function QtyInput({ line, onCommit }: { line: PosCartLine; onCommit: (q: number) => void }) {
  const [draft, setDraft] = useState(String(line.quantity))
  useEffect(() => setDraft(String(line.quantity)), [line.quantity])
  const commit = () => {
    const q = parseFloat(draft)
    if (Number.isNaN(q) || q <= 0) setDraft(String(line.quantity))
    else onCommit(q)
  }
  return (
    <input
      className="w-12 border-x border-slate-200 bg-white py-1 text-center text-sm font-medium tabular-nums outline-none focus:bg-orange-50/50"
      value={draft}
      inputMode="decimal"
      aria-label={`Quantity of ${line.name}`}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          commit()
        }
      }}
    />
  )
}

function TenantUnitFields({ cart }: { cart: SaleCart }) {
  const { data: units = [], isLoading: unitsLoading } = useTenantUnits(cart.tenant?.id ?? '')
  const { data: account, isLoading: balanceLoading } = useShopAccount(cart.tenant?.id)
  const { setUnitId, unitId } = cart

  // One leased Unit: pick it straight away.
  useEffect(() => {
    if (!unitId && units.length === 1) setUnitId(units[0].unit.id)
  }, [units, unitId, setUnitId])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-slate-700">Tenant</span>
        <TenantCombobox cart={cart} />
      </div>
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-slate-700">Unit</span>
        <Select value={unitId} onValueChange={setUnitId} disabled={!cart.tenant || units.length === 0}>
          <SelectTrigger className={cn(fieldCls, 'w-full')} aria-label="Unit">
            <SelectValue placeholder={cart.tenant && unitsLoading ? 'Loading…' : 'Unit'} />
          </SelectTrigger>
          <SelectContent>
            {units.map((u) => (
              <SelectItem key={u.unit.id} value={u.unit.id}>
                {formatUnitContext(u.unit.building.name, u.unit.unitNumber)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="col-span-2 h-4 text-[11px] text-slate-500">
        {!cart.tenant ? null : !unitsLoading && units.length === 0 ? (
          <span className="inline-flex items-center gap-1 text-amber-700">
            <AlertCircle className="h-3 w-3" /> No active Lease — this Tenant can&apos;t buy on a Unit
          </span>
        ) : balanceLoading ? (
          <SkeletonBar className="h-3 w-40" />
        ) : account ? (
          <>
            Shop Account:{' '}
            <b className={cn('tabular-nums', account.outstandingBalance > 0 ? 'text-amber-700' : 'text-slate-700')}>
              {account.outstandingBalance > 0 ? `${money(account.outstandingBalance)} owed` : 'nothing owed'}
            </b>
          </>
        ) : null}
      </div>
    </div>
  )
}

function TenantCombobox({ cart }: { cart: SaleCart }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])
  const { data: tenants = [], isFetching } = useTenantSearch(debounced)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Tenant"
          className={cn(fieldCls, 'w-full justify-between px-3 font-normal hover:bg-slate-50')}
        >
          <span className={cn('flex min-w-0 items-center gap-2 truncate', !cart.tenant && 'text-slate-500')}>
            <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{cart.tenant?.name ?? 'Choose Tenant'}</span>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-[16rem] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search name, phone, email…" value={search} onValueChange={setSearch} />
          <CommandList>
            {isFetching && tenants.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching…
              </div>
            ) : (
              <CommandEmpty>No Tenants found.</CommandEmpty>
            )}
            <CommandGroup>
              {tenants.map((t) => {
                const name = tenantDisplayName(t)
                return (
                  <CommandItem
                    key={t.id}
                    value={t.id}
                    onSelect={() => {
                      cart.chooseTenant({ id: t.id, name })
                      setOpen(false)
                    }}
                  >
                    <Check className={cn('h-4 w-4', cart.tenant?.id === t.id ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    {t.contactPhone ? <span className="text-xs text-slate-400">{t.contactPhone}</span> : null}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function usePaymentMethodIds() {
  return useQuery({
    queryKey: ['financial-payment-methods'],
    queryFn: async () => {
      const res = await apiFetch<{ id: string; name: string; isActive?: boolean }[]>(
        '/api/v1/admin/financial/payment-methods',
      )
      if (!res.success) throw new Error('Failed to load payment methods')
      return res.data ?? []
    },
    staleTime: 60_000,
  })
}

/** Next round amounts above the total (cash a customer may hand over). */
function quickAmounts(total: number): number[] {
  const out = new Set<number>()
  for (const step of [1, 5, 10, 20, 50, 100]) {
    const up = Math.ceil(total / step) * step
    if (up > total) out.add(up)
    if (out.size >= 3) break
  }
  return [...out].slice(0, 3)
}

/**
 * Cash received → change due, for a sale paid now. A helper for the cashier
 * only: what is recorded is still the sale total.
 */
function CashTender({ total }: { total: number }) {
  const [received, setReceived] = useState('')
  useEffect(() => setReceived(''), [total])
  const cash = parseFloat(received)
  const has = received !== '' && !Number.isNaN(cash)
  const change = has ? Math.round((cash - total) * 100) / 100 : 0
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
      <div className="flex items-center gap-2">
        <label htmlFor="cash-received" className="shrink-0 text-xs font-medium text-slate-700">
          Cash received
        </label>
        <Input
          id="cash-received"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          value={received}
          onChange={(e) => setReceived(e.target.value)}
          placeholder={total.toFixed(2)}
          className={cn(fieldCls, 'h-8 flex-1 text-right tabular-nums')}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setReceived(total.toFixed(2))}
          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900"
        >
          Exact
        </button>
        {quickAmounts(total).map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => setReceived(a.toFixed(2))}
            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium tabular-nums text-slate-600 hover:border-slate-300 hover:text-slate-900"
          >
            {money(a)}
          </button>
        ))}
        <span
          className={cn(
            'ml-auto text-xs font-semibold tabular-nums',
            !has ? 'text-slate-400' : change < 0 ? 'text-rose-600' : 'text-emerald-700',
          )}
        >
          {!has ? 'Change —' : change < 0 ? `Short ${money(-change)}` : `Change ${money(change)}`}
        </span>
      </div>
    </div>
  )
}

function CheckoutFooter({ cart, onCheckout, pending }: { cart: SaleCart; onCheckout: () => void; pending: boolean }) {
  const [noteOpen, setNoteOpen] = useState(false)
  const { data: accounts } = useActiveCashAndBankAccounts()
  const { data: methods } = usePaymentMethodIds()
  const { accountId, setAccountId, methodId, setMethodId } = cart

  // A remembered account or method that is no longer active is dropped.
  useEffect(() => {
    if (accounts && accountId && !accounts.some((a) => a.id === accountId)) setAccountId('')
  }, [accounts, accountId, setAccountId])
  useEffect(() => {
    if (methods && methodId && !methods.some((m) => m.id === methodId && m.isActive !== false)) setMethodId('')
  }, [methods, methodId, setMethodId])

  const chargeLabel =
    cart.payMode === 'CUSTOMER_ACCOUNT' ? `Put ${money(cart.total)} on Shop Account` : `Charge ${money(cart.total)}`

  return (
    <div className="space-y-3 border-t border-slate-200 bg-slate-50/80 p-4">
      <div className="space-y-1.5 text-sm">
        <div className="flex justify-between text-slate-600">
          <span>
            Subtotal · {qty(cart.itemCount)} item{cart.itemCount === 1 ? '' : 's'}
          </span>
          <span className="tabular-nums">{money(cart.subtotal)}</span>
        </div>
        {cart.canDiscount ? (
          <div className="flex items-center justify-between gap-3 text-slate-600">
            <label htmlFor="sale-discount">Discount</label>
            <div className="w-28">
              <Input
                id="sale-discount"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={cart.discountStr}
                onChange={(e) => cart.setDiscountStr(e.target.value)}
                placeholder="0.00"
                aria-invalid={!!cart.discountError}
                className={cn(fieldCls, 'h-8 text-right tabular-nums')}
              />
            </div>
          </div>
        ) : null}
        {cart.discountError ? <p className="text-right text-[11px] text-rose-600">{cart.discountError}</p> : null}
        <div className="flex items-baseline justify-between border-t border-dashed border-slate-200 pt-2.5">
          <span className="text-sm font-semibold uppercase tracking-wide text-slate-500">Total</span>
          <span
            key={cart.total}
            className="animate-in fade-in-0 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-slate-900 duration-200"
          >
            {money(cart.total)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/60 p-1" role="radiogroup" aria-label="Payment">
        {PAY_MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={cart.payMode === m.value}
            onClick={() => cart.setPayMode(m.value)}
            className={cn(
              'rounded-md px-2 py-2 text-xs font-medium text-slate-600 transition-all hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
              cart.payMode === m.value &&
                'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.04)]',
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {cart.takesMoney ? (
        <div className="grid grid-cols-2 gap-2">
          {cart.payMode === 'PARTIAL_PAID' ? (
            <div className="col-span-2 grid gap-1">
              <label htmlFor="sale-part-paid" className="text-xs font-medium text-slate-700">
                Amount paid now
              </label>
              <Input
                id="sale-part-paid"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={cart.amountPaidStr}
                onChange={(e) => cart.setAmountPaidStr(e.target.value)}
                placeholder="0.00"
                aria-invalid={!!cart.partPaidError}
                className={cn(fieldCls, 'tabular-nums')}
              />
              <span className={cn('h-4 text-[11px]', cart.partPaidError ? 'text-rose-600' : 'text-slate-500')}>
                {cart.partPaidError ??
                  (cart.paidNow > 0 && cart.owed > 0 ? `${money(cart.owed)} goes on the Shop Account` : '')}
              </span>
            </div>
          ) : null}
          <div className="grid min-w-0 gap-1">
            <label htmlFor="sale-paid-into" className="text-xs font-medium text-slate-700">
              Paid into
            </label>
            <CashAndBankAccountSelect id="sale-paid-into" value={accountId} onValueChange={setAccountId} className={fieldCls} />
          </div>
          <div className="grid min-w-0 gap-1">
            <label htmlFor="sale-method" className="text-xs font-medium text-slate-700">
              Method
            </label>
            <PaymentMethodSelect id="sale-method" value={methodId} onValueChange={setMethodId} className={fieldCls} />
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-amber-200/70 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Nothing paid now — {money(cart.total)} goes on {cart.tenant ? `${cart.tenant.name}’s` : 'the Tenant’s'} Shop
          Account.
        </p>
      )}

      {cart.payMode === 'PAID' && cart.total > 0 ? <CashTender total={cart.total} /> : null}

      {noteOpen || cart.notes ? (
        <Textarea
          value={cart.notes}
          onChange={(e) => cart.setNotes(e.target.value)}
          rows={2}
          placeholder="Note on the receipt (optional)"
          className="min-h-0 resize-none border-slate-300 bg-white bg-none text-sm shadow-none"
          autoFocus={noteOpen && !cart.notes}
        />
      ) : (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800"
          onClick={() => setNoteOpen(true)}
        >
          <StickyNote className="h-3.5 w-3.5" /> Add a note
        </button>
      )}

      <Button
        type="button"
        className="h-12 w-full justify-between rounded-lg text-base font-semibold shadow-[0_1px_2px_rgba(234,88,12,0.25),0_6px_16px_-4px_rgba(234,88,12,0.45)] disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none disabled:opacity-100"
        disabled={!cart.canCheckout || pending}
        onClick={onCheckout}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          <span className="truncate">{pending ? 'Recording sale…' : cart.canCheckout ? chargeLabel : cart.problems[0]}</span>
        </span>
        {cart.canCheckout && !pending ? (
          <span className="hidden items-center gap-1 rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-medium text-white/80 lg:inline-flex">
            Ctrl ↵
          </span>
        ) : null}
      </Button>
    </div>
  )
}
