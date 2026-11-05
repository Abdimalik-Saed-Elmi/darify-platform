'use client'

import { useEffect, useState } from 'react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateSaleProductRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ArrowLeft, ArrowUpCircle, Loader2 } from 'lucide-react'
import { formatMoney } from '@/lib/money'
import {
  ACTIVE_CASH_AND_BANK_QUERY_KEY,
  CashAndBankAccountSelect,
} from '@/app/dashboard/admin/financial/_components/CashAndBankAccountSelect'
import { SupplierSelect } from '@/app/dashboard/admin/_components/SupplierSelect'
import type { SaleProductRow } from './types'
import { DateInput } from "@/components/ui/date-input"

/**
 * Stock In for a Shop Product: a new Stock Batch, paid now from a Cash & Bank
 * Account. Same form as a Supply's Stock In.
 */
export function ProductStockInForm() {
  const router = useRouter()
  const queryClient = useQueryClient()

  const [itemId, setItemId] = useState('')
  const [quantityReceived, setQuantityReceived] = useState('')
  const [costPerUnit, setCostPerUnit] = useState('')
  const [inBuyingUnit, setInBuyingUnit] = useState(false)
  const [cashAndBankAccountId, setCashAndBankAccountId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [notes, setNotes] = useState('')
  const [reference, setReference] = useState('')
  const [receivedAt, setReceivedAt] = useState(() => {
    const now = new Date()
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
    return now.toISOString().slice(0, 16)
  })

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['sale-products', 'stock-in-picker'],
    queryFn: async () => {
      const res = await apiFetch<{ products: SaleProductRow[] }>(
        '/api/v1/admin/pos/products?take=500&sortBy=name&sortOrder=asc',
      )
      if (!res.success) throw new Error(res.error || 'Failed to load products')
      return res.data?.products ?? []
    },
    staleTime: 30_000,
  })

  // Opened from a product's page: /pos/products/stock-in?productId=…
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('productId')
    if (fromUrl) setItemId(fromUrl)
  }, [])

  const activeItems = items.filter((i) => i.isActive)
  const selected = activeItems.find((i) => i.id === itemId)
  const buyingUnit =
    selected?.buyingUnit && selected.buyingUnitSize ? selected.buyingUnit : null
  const useBuyingUnit = inBuyingUnit && !!buyingUnit
  const enteredUnitName = useBuyingUnit ? buyingUnit?.name : selected?.baseUnit?.name

  useEffect(() => {
    // A newly picked item is entered in its buying unit when it has one.
    setInBuyingUnit(!!(selected?.buyingUnit && selected.buyingUnitSize))
  }, [selected?.id, selected?.buyingUnit?.id, selected?.buyingUnitSize])

  const qtyNum = parseFloat(quantityReceived)
  const costNum = parseFloat(costPerUnit)
  const preview =
    selected && qtyNum > 0 && costNum >= 0
      ? {
          baseQty: useBuyingUnit ? qtyNum * (selected.buyingUnitSize ?? 1) : qtyNum,
          baseCost: useBuyingUnit ? costNum / (selected.buyingUnitSize ?? 1) : costNum,
          total: Math.round(qtyNum * costNum * 100) / 100,
        }
      : null

  const mutation = useMutation({
    mutationFn: async () => {
      const qty = parseFloat(quantityReceived)
      if (!itemId) throw new Error('Select a product')
      if (Number.isNaN(qty) || qty <= 0) throw new Error('Quantity must be greater than zero')
      const cost = parseFloat(costPerUnit)
      if (Number.isNaN(cost) || cost < 0) throw new Error('Cost per unit is required')
      if (!cashAndBankAccountId) throw new Error('Choose the Cash & Bank Account it was paid from')

      const res = await apiFetch(`/api/v1/admin/pos/products/${itemId}/stock-in`, {
        method: 'POST',
        body: JSON.stringify({
          quantity: qty,
          inBuyingUnit: useBuyingUnit,
          costPerUnit: cost,
          cashAndBankAccountId,
          supplierId: supplierId || null,
          expiresAt: expiresAt || null,
          notes: notes.trim() || null,
          reference: reference.trim() || null,
          receivedAt: receivedAt ? new Date(receivedAt).toISOString() : undefined,
        }),
      })
      if (!res.success) throw new Error(res.error || 'Failed to receive stock')
      return res
    },
    onSuccess: async () => {
      adminToast({ title: 'Stock received' })
      await Promise.all([
        invalidateSaleProductRelatedCaches(queryClient),
        queryClient.invalidateQueries({ queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY }),
      ])
      router.push(`/dashboard/admin/pos/products/${itemId}`)
    },
    onError: (e: Error) =>
      adminToast({ title: 'Error', description: e.message, variant: 'destructive' }),
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="border-slate-200" asChild>
          <Link href="/dashboard/admin/pos/products" aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-gradient-to-b from-orange-500 to-orange-600 p-2 shadow-[0_4px_12px_-2px_rgba(234,88,12,0.35)]">
            <ArrowUpCircle className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">Add product stock</h1>
            <p className="text-sm text-slate-600">
              Stock In for a Shop Product: a new Stock Batch, paid now from a Cash & Bank Account.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)] md:p-6">
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label required>Product</Label>
              <SearchableSelect
                value={itemId}
                onValueChange={setItemId}
                placeholder={isLoading ? 'Loading…' : 'Select product'}
                options={activeItems.map((i) => ({
                  value: i.id,
                  label: `${i.name} — ${i.quantityOnHand} ${i.baseUnit?.name ?? i.unitOfMeasure} on hand`,
                }))}
                disabled={isLoading}
              />
              {selected ? (
                <p className="text-xs text-slate-500">
                  Current stock: {selected.quantityOnHand} {selected.baseUnit?.name ?? selected.unitOfMeasure}
                </p>
              ) : null}
            </div>
            {buyingUnit ? (
              <div className="space-y-2 md:col-span-2">
                <Label>Counted in</Label>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                  {[
                    {
                      value: true,
                      label: `${buyingUnit.name} (${selected?.buyingUnitSize} ${selected?.baseUnit?.name ?? ''})`,
                    },
                    { value: false, label: selected?.baseUnit?.name ?? 'Base unit' },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setInBuyingUnit(opt.value)}
                      className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${
                        useBuyingUnit === opt.value
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="psi-qty" required>
                Quantity received{enteredUnitName ? ` (${enteredUnitName})` : ''}
              </Label>
              <Input
                id="psi-qty"
                type="number"
                min={0.0001}
                step="any"
                value={quantityReceived}
                onChange={(e) => setQuantityReceived(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="psi-cost" required>
                Cost per unit
              </Label>
              <Input
                id="psi-cost"
                type="number"
                min={0}
                step="any"
                value={costPerUnit}
                onChange={(e) => setCostPerUnit(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
                placeholder={enteredUnitName ? `Per ${enteredUnitName}` : undefined}
                required
              />
              <p className="text-xs text-slate-500">
                {enteredUnitName ? `Cost of one ${enteredUnitName}.` : 'Cost of one unit.'}
              </p>
            </div>
            {preview ? (
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-900 md:col-span-2">
                <span className="font-semibold">Total paid {formatMoney(preview.total)}</span>
                {useBuyingUnit ? (
                  <span className="text-emerald-800/80">
                    {' '}
                    · stores {Math.round(preview.baseQty * 1e6) / 1e6} {selected?.baseUnit?.name} at{' '}
                    {formatMoney(preview.baseCost, undefined, {
                      decimals: Number.isInteger(Math.round(preview.baseCost * 1e4) / 100) ? 2 : 4,
                    })}{' '}
                    each
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="psi-account" required>
                Paid from
              </Label>
              <CashAndBankAccountSelect
                id="psi-account"
                value={cashAndBankAccountId}
                onValueChange={setCashAndBankAccountId}
              />
              <p className="text-xs text-slate-500">
                Everything is paid when bought; there is no buying on credit.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="psi-supplier">Supplier (optional)</Label>
              <SupplierSelect
                id="psi-supplier"
                value={supplierId}
                onValueChange={setSupplierId}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="psi-date">Date / time</Label>
              <Input
                id="psi-date"
                type="datetime-local"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="psi-expiry">Expiry date (optional)</Label>
              <DateInput
                id="psi-expiry"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="psi-ref">Reference (optional)</Label>
              <Input
                id="psi-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="psi-notes">Notes (optional)</Label>
              <Textarea
                id="psi-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="resize-none rounded-xl"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-6">
            <Button type="submit" disabled={mutation.isPending || !itemId || !cashAndBankAccountId} className="px-8">
              {mutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                'Receive stock'
              )}
            </Button>
            <Button type="button" variant="outline" asChild>
              <Link href="/dashboard/admin/pos/products">Cancel</Link>
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
