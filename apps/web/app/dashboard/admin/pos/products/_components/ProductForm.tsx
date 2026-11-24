'use client'

import { useState } from 'react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateSaleProductRelatedCaches } from '@/lib/admin-query-invalidation'
import { CategorySelectWithCreate } from '@/components/admin/CategorySelectWithCreate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  itemUnitsBody,
  UnitOfMeasureFields,
  type ItemUnitsValue,
} from '@/components/admin/UnitOfMeasureFields'
import { ArrowLeft, Info, ShoppingBag, Loader2 } from 'lucide-react'
import type { SaleProductCategoryRow } from './types'
import { DateInput } from "@/components/ui/date-input"

interface ProductFormProps {
  initialData?: {
    name?: string
    quantityOnHand?: number
    unitOfMeasure?: string
    baseUnitId?: string | null
    buyingUnitId?: string | null
    buyingUnitSize?: number | null
    unitCost?: number | null
    sellingPrice?: number
    minimumStockLevel?: number
    notes?: string | null
    categoryId?: string
    category?: { id: string; name: string }
  }
  productId?: string
  /** Stock has come in or been sold, so the base unit can no longer change. */
  baseUnitLocked?: boolean
}

const todayInputValue = () => {
  const now = new Date()
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
  return now.toISOString().slice(0, 10)
}

export function ProductForm({ initialData, productId, baseUnitLocked }: ProductFormProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const isEditing = !!productId

  const initialCategoryId = initialData?.categoryId ?? initialData?.category?.id ?? ''

  const [name, setName] = useState(initialData?.name ?? '')
  const [openingStock, setOpeningStock] = useState('')
  const [openingCostPerUnit, setOpeningCostPerUnit] = useState('')
  const [openingDate, setOpeningDate] = useState(todayInputValue)
  const [units, setUnits] = useState<ItemUnitsValue>({
    baseUnitId: initialData?.baseUnitId ?? '',
    buyingUnitId: initialData?.buyingUnitId ?? '',
    buyingUnitSize:
      initialData?.buyingUnitSize != null ? String(initialData.buyingUnitSize) : '',
  })
  const [sellingPrice, setSellingPrice] = useState(
    initialData?.sellingPrice != null ? String(initialData.sellingPrice) : '',
  )
  const [minimumStockLevel, setMinimumStockLevel] = useState(
    initialData?.minimumStockLevel !== undefined ? String(initialData.minimumStockLevel) : '0',
  )
  const [notes, setNotes] = useState(initialData?.notes ?? '')
  const [categoryId, setCategoryId] = useState(initialCategoryId)

  const {
    data: categories = [],
    refetch: refetchCategories,
  } = useQuery({
    queryKey: ['sale-product-categories', 'active'],
    queryFn: async () => {
      const response = await apiFetch<SaleProductCategoryRow[]>(
        '/api/v1/admin/pos/products/categories?includeInactive=true',
      )
      if (!response.success) throw new Error(response.error || 'Failed to load categories')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const activeCategories = categories.filter((c) => !c.isDeleted && c.isActive)
  const selectedCategoryExists = activeCategories.some((c) => c.id === categoryId)

  const mutation = useMutation({
    mutationFn: async () => {
      const minStock = parseFloat(minimumStockLevel)
      const price = parseFloat(sellingPrice)
      if (!name.trim()) throw new Error('Name is required')
      if (!categoryId) throw new Error('Category is required')
      if (!selectedCategoryExists) throw new Error('Please select an active category')
      if (Number.isNaN(minStock) || minStock < 0) throw new Error('Valid minimum stock level is required')
      if (Number.isNaN(price) || price < 0) throw new Error('Valid selling price is required')

      const body: Record<string, unknown> = {
        name: name.trim(),
        ...itemUnitsBody(units),
        sellingPrice: price,
        minimumStockLevel: minStock,
        notes: notes.trim() || null,
        categoryId,
      }

      if (isEditing) {
        const res = await apiFetch(`/api/v1/admin/pos/products/${productId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        })
        if (!res.success) throw new Error(res.error || 'Update failed')
        return res
      }

      const qty = parseFloat(openingStock)
      const cost = parseFloat(openingCostPerUnit)
      if (Number.isNaN(qty) || qty < 0) throw new Error('Opening stock is required')
      if (Number.isNaN(cost) || cost < 0) throw new Error('Opening cost per unit is required')
      if (!openingDate) throw new Error('Opening date is required')

      const res = await apiFetch('/api/v1/admin/pos/products', {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          openingStock: qty,
          openingCostPerUnit: cost,
          openingDate,
        }),
      })
      if (!res.success) throw new Error(res.error || 'Create failed')
      return res
    },
    onSuccess: async () => {
      adminToast({ title: isEditing ? 'Product updated' : 'Product created' })
      await invalidateSaleProductRelatedCaches(queryClient)
      router.push('/dashboard/admin/pos/products')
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
            <ShoppingBag className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">
              {isEditing ? 'Edit product' : 'New sellable product'}
            </h1>
            <p className="text-sm text-slate-600">
              {isEditing
                ? 'Update pricing, units, or category. Stock changes through Stock In, sales, or a Stock Adjustment.'
                : 'Products appear in the POS terminal and have their own stock levels.'}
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
              <Label htmlFor="prod-name" required>
                Name
              </Label>
              <Input
                id="prod-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Bottled water 500ml"
                required
              />
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label required>Category</Label>
              <CategorySelectWithCreate
                value={categoryId}
                onValueChange={setCategoryId}
                categories={categories}
                placeholder="Select category"
                searchPlaceholder="Search categories…"
                emptyText="No categories yet — create one with +."
                dialogTitle="New product category"
                dialogDescription="Categories group products in the POS terminal and product list."
                namePlaceholder="e.g. Beverages"
                onCategoryCreated={async () => {
                  await refetchCategories()
                  await invalidateSaleProductRelatedCaches(queryClient)
                }}
                createCategory={async (data) => {
                  const res = await apiFetch<{ id: string; name: string }>(
                    '/api/v1/admin/pos/products/categories',
                    {
                      method: 'POST',
                      body: JSON.stringify(data),
                    },
                  )
                  if (!res.success || !res.data?.id) {
                    throw new Error(res.error || 'Failed to create category')
                  }
                  return res.data
                }}
              />
            </div>

            <UnitOfMeasureFields
              idPrefix="prod"
              value={units}
              onChange={setUnits}
              baseUnitLocked={baseUnitLocked}
            />

            {isEditing ? (
              <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 md:col-span-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                Quantity on hand cannot be edited. It changes only through Stock In, sales, or a
                Stock Adjustment.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="prod-opening-qty" required>
                    Opening stock
                  </Label>
                  <Input
                    id="prod-opening-qty"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={openingStock}
                    onChange={(e) => setOpeningStock(e.target.value)}
                    className="rounded-xl font-mono tabular-nums"
                    placeholder="In the base unit"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prod-opening-cost" required>
                    Opening cost per unit
                  </Label>
                  <Input
                    id="prod-opening-cost"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={openingCostPerUnit}
                    onChange={(e) => setOpeningCostPerUnit(e.target.value)}
                    className="rounded-xl font-mono tabular-nums"
                    placeholder="Per base unit"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prod-opening-date" required>
                    Opening date
                  </Label>
                  <DateInput
                    id="prod-opening-date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    required
                  />
                </div>
              </>
            )}


            <div className="space-y-2">
              <Label htmlFor="prod-price" required>
                Selling price
              </Label>
              <Input
                id="prod-price"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="prod-min">Minimum stock level</Label>
              <Input
                id="prod-min"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={minimumStockLevel}
                onChange={(e) => setMinimumStockLevel(e.target.value)}
                className="rounded-xl font-mono tabular-nums"
              />
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="prod-notes">Notes (optional)</Label>
              <Textarea
                id="prod-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                className="resize-none rounded-xl"
                placeholder="Supplier, storage instructions, pricing notes…"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-6">
            <Button
              type="submit"
              disabled={mutation.isPending || !categoryId || !selectedCategoryExists}
              className="rounded-full px-8 font-semibold"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : isEditing ? (
                'Save changes'
              ) : (
                'Save product'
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
