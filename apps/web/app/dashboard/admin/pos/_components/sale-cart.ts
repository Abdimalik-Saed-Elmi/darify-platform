'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PosCartLine, PosCatalogItem, PosPaymentStatus } from './types'
import { cents } from '@/components/business-kit'

/*
 * State and rules for the Sale screen's cart and checkout, kept apart from the
 * layout. Quantities never exceed stock on hand; the discount only counts for
 * users allowed to give one; Paid and Part paid need Paid into + method. The
 * server re-checks all of it.
 */

export type CatalogTile = PosCatalogItem & { categoryName: string }

export interface PickedTenant {
  id: string
  name: string
}

export const LAST_ACCOUNT_KEY = 'shop.sale.paidIntoAccountId'
export const LAST_METHOD_KEY = 'shop.sale.paymentMethodId'

export function readPref(key: string) {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
export function writePref(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: just don't remember */
  }
}

export function useSaleCart({ canDiscount }: { canDiscount: boolean }) {
  const [lines, setLines] = useState<PosCartLine[]>([])
  const [tenant, setTenant] = useState<PickedTenant | null>(null)
  const [unitId, setUnitId] = useState('')
  const [payMode, setPayMode] = useState<PosPaymentStatus>('PAID')
  const [amountPaidStr, setAmountPaidStr] = useState('')
  const [accountId, setAccountIdState] = useState('')
  const [methodId, setMethodIdState] = useState('')
  const [discountStr, setDiscountStr] = useState('')
  const [notes, setNotes] = useState('')

  // The cashier's last Paid into / method come back on the next sale.
  useEffect(() => {
    setAccountIdState((v) => v || readPref(LAST_ACCOUNT_KEY))
    setMethodIdState((v) => v || readPref(LAST_METHOD_KEY))
  }, [])
  const setAccountId = useCallback((v: string) => {
    setAccountIdState(v)
    writePref(LAST_ACCOUNT_KEY, v)
  }, [])
  const setMethodId = useCallback((v: string) => {
    setMethodIdState(v)
    writePref(LAST_METHOD_KEY, v)
  }, [])

  const inCart = useCallback(
    (productId: string) => lines.find((l) => l.productId === productId)?.quantity ?? 0,
    [lines],
  )

  /** Adds `n` (default 1), capped at stock. Returns false when nothing more fits. */
  const add = useCallback(
    (item: CatalogTile, n = 1): boolean => {
    const before = lines.find((l) => l.productId === item.id)?.quantity ?? 0
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === item.id)
      const current = idx >= 0 ? prev[idx].quantity : 0
      const next = Math.min(item.quantityOnHand, cents(current + n))
      if (next <= current) return prev
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx] = { ...copy[idx], quantity: next, quantityOnHand: item.quantityOnHand, unitPrice: item.unitPrice }
        return copy
      }
      return [
        ...prev,
        {
          productId: item.id,
          name: item.name,
          categoryName: item.categoryName,
          unitOfMeasure: item.unitOfMeasure,
          quantityOnHand: item.quantityOnHand,
          unitPrice: item.unitPrice,
          quantity: next,
        },
      ]
    })
    return before < item.quantityOnHand
    },
    [lines],
  )

  /** Sets a line's quantity, clamped to (0, stock]; 0 or less removes it. */
  const setQty = useCallback((productId: string, q: number) => {
    setLines((prev) =>
      prev
        .map((l) =>
          l.productId === productId ? { ...l, quantity: Math.min(l.quantityOnHand, cents(q)) } : l,
        )
        .filter((l) => l.quantity > 0),
    )
  }, [])

  const remove = useCallback((productId: string) => {
    setLines((prev) => prev.filter((l) => l.productId !== productId))
  }, [])

  /** Keep stock and price in step when the catalog refreshes. */
  const syncStock = useCallback((items: CatalogTile[]) => {
    const byId = new Map(items.map((i) => [i.id, i]))
    setLines((prev) => {
      let changed = false
      const next = prev.map((l) => {
        const item = byId.get(l.productId)
        const stock = item ? item.quantityOnHand : 0
        const price = item ? item.unitPrice : l.unitPrice
        if (stock === l.quantityOnHand && price === l.unitPrice) return l
        changed = true
        return { ...l, quantityOnHand: stock, unitPrice: price }
      })
      return changed ? next : prev
    })
  }, [])

  const subtotal = useMemo(() => cents(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)), [lines])
  const itemCount = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines])

  const discountValue = canDiscount && discountStr !== '' ? parseFloat(discountStr) : 0
  const discountError =
    canDiscount && discountStr !== ''
      ? Number.isNaN(discountValue) || discountValue < 0
        ? 'Discount must be zero or more'
        : Math.round(discountValue * 100) > Math.round(subtotal * 100)
          ? 'Discount cannot be more than the subtotal'
          : null
      : null
  const discount = discountError || Number.isNaN(discountValue) ? 0 : cents(discountValue)
  const total = cents(subtotal - discount)

  const takesMoney = payMode !== 'CUSTOMER_ACCOUNT'
  const partValue = parseFloat(amountPaidStr)
  const partPaidError =
    payMode === 'PARTIAL_PAID' &&
    amountPaidStr !== '' &&
    !(partValue > 0 && Math.round(partValue * 100) < Math.round(total * 100))
      ? 'More than zero and less than the total'
      : null
  const paidNow =
    payMode === 'PAID' ? total : payMode === 'CUSTOMER_ACCOUNT' ? 0 : Number.isNaN(partValue) ? 0 : cents(partValue)
  const owed = Math.max(0, cents(total - paidNow))

  const overStock = lines.find((l) => l.quantity > l.quantityOnHand)

  const problems: string[] = []
  if (lines.length === 0) problems.push('Add products to the cart')
  if (overStock) problems.push(`Only ${overStock.quantityOnHand} ${overStock.name} in stock`)
  if (!tenant) problems.push('Choose the Tenant')
  else if (!unitId) problems.push('Choose the Unit')
  if (discountError) problems.push(discountError)
  if (payMode === 'PARTIAL_PAID' && (amountPaidStr === '' || partPaidError)) problems.push('Enter the amount paid now')
  if (takesMoney && !accountId) problems.push('Choose where it was paid into')
  if (takesMoney && !methodId) problems.push('Choose the payment method')

  const reset = useCallback(() => {
    setLines([])
    setTenant(null)
    setUnitId('')
    setPayMode('PAID')
    setAmountPaidStr('')
    setDiscountStr('')
    setNotes('')
  }, [])

  const chooseTenant = useCallback((t: PickedTenant | null) => {
    setTenant(t)
    setUnitId('')
  }, [])

  return {
    lines,
    inCart,
    add,
    setQty,
    remove,
    syncStock,
    itemCount,
    subtotal,
    canDiscount,
    discountStr,
    setDiscountStr,
    discountError,
    discount,
    total,
    tenant,
    chooseTenant,
    unitId,
    setUnitId,
    payMode,
    setPayMode,
    takesMoney,
    amountPaidStr,
    setAmountPaidStr,
    partPaidError,
    paidNow,
    owed,
    accountId,
    setAccountId,
    methodId,
    setMethodId,
    notes,
    setNotes,
    problems,
    canCheckout: problems.length === 0,
    reset,
    /** The POST /pos/sales body. */
    body: () => ({
      tenantId: tenant?.id,
      unitId,
      paymentStatus: payMode,
      amountPaid: payMode === 'PARTIAL_PAID' ? partValue : undefined,
      paidIntoAccountId: takesMoney ? accountId : undefined,
      paymentMethodId: takesMoney ? methodId : undefined,
      notes: notes.trim() || null,
      discount: discount > 0 ? discount : undefined,
      lineItems: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    }),
  }
}

export type SaleCart = ReturnType<typeof useSaleCart>
