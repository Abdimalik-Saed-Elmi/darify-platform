'use client'

import { useState } from 'react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateInventoryRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CategorySelectWithCreate } from '@/components/admin/CategorySelectWithCreate'
import {
  itemUnitsBody,
  UnitOfMeasureFields,
  type ItemUnitsValue,
} from '@/components/admin/UnitOfMeasureFields'
import { ArrowLeft, Info, Package, Loader2 } from 'lucide-react'
import type { InventoryCategoryRow } from './types'
import { DateInput } from "@/components/ui/date-input"

interface InventoryItemFormProps {
  initialData?: {
    name?: string
    minimumStockLevel?: number
    location?: string | null
    notes?: string | null
    categoryId?: string
    category?: { id: string; name: string }
    baseUnitId?: string | null
    buyingUnitId?: string | null
    buyingUnitSize?: number | null
  }
  itemId?: string
  /** Stock is already counted in the base unit, so it can no longer change. */
  baseUnitLocked?: boolean
  /** Render just the form (inside a dialog); `onDone` runs after save or cancel. */
  embedded?: boolean
  onDone?: () => void
}

const todayInputValue = () => {
  const now = new Date()
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
  return now.toISOString().slice(0, 10)
}

export function InventoryItemForm({
  initialData,
  itemId,
  baseUnitLocked,
  embedded,
  onDone,
}: InventoryItemFormProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const isEditing = !!itemId

  const initialCategoryId = initialData?.categoryId ?? initialData?.category?.id ?? ''

  const [name, setName] = useState(initialData?.name ?? '')
  const [units, setUnits] = useState<ItemUnitsValue>({
    baseUnitId: initialData?.baseUnitId ?? '',
    buyingUnitId: initialData?.buyingUnitId ?? '',
    buyingUnitSize:
      initialData?.buyingUnitSize != null ? String(initialData.buyingUnitSize) : '',
  })
  const [openingStock, setOpeningStock] = useState('')
  const [openingCostPerUnit, setOpeningCostPerUnit] = useState('')
  const [openingDate, setOpeningDate] = useState(todayInputValue)
  const [minimumStockLevel, setMinimumStockLevel] = useState(
    initialData?.minimumStockLevel !== undefined ? String(initialData.minimumStockLevel) : '0',
  )
  const [location, setLocation] = useState(initialData?.location ?? '')
  const [notes, setNotes] = useState(initialData?.notes ?? '')
  const [categoryId, setCategoryId] = useState(initialCategoryId)

  const { data: categories = [], refetch: refetchCategories } = useQuery({
    queryKey: ['inventory-categories', 'active'],
    queryFn: async () => {
      const response = await apiFetch<InventoryCategoryRow[]>(
        '/api/v1/admin/inventory/categories?includeInactive=true',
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
      if (!name.trim()) throw new Error('Name is required')
      if (!categoryId) throw new Error('Category is required')
      if (!selectedCategoryExists) throw new Error('Please select an active category')
      if (Number.isNaN(minStock) || minStock < 0) throw new Error('Valid minimum stock level is required')

      const body: Record<string, unknown> = {
        name: name.trim(),
        minimumStockLevel: minStock,
        location: location.trim() || null,
        notes: notes.trim() || null,
        categoryId,
        ...itemUnitsBody(units),
      }

      if (isEditing) {
        const res = await apiFetch(`/api/v1/admin/inventory/items/${itemId}`, {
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

      const res = await apiFetch('/api/v1/admin/inventory/items', {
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
      adminToast({
        title: isEditing ? 'Item updated' : 'Item created',
      })
      await invalidateInventoryRelatedCaches(queryClient)
      if (onDone) onDone()
      else router.push('/dashboard/admin/inventory')
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  const formNode = (
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="inv-name" required>
                Name
              </Label>
              <Input
                id="inv-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Doors"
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
                dialogTitle="New inventory category"
                dialogDescription="Use clear names so your team categorizes inventory consistently."
                namePlaceholder="e.g. Building Materials"
                onCategoryCreated={async () => {
                  await refetchCategories()
                  await invalidateInventoryRelatedCaches(queryClient)
                }}
                createCategory={async (data) => {
                  const res = await apiFetch<{ id: string; name: string }>(
                    '/api/v1/admin/inventory/categories',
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
              idPrefix="inv"
              value={units}
              onChange={setUnits}
              baseUnitLocked={baseUnitLocked}
            />

            {isEditing ? (
              <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 md:col-span-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                Quantity on hand cannot be edited. It changes only through Stock In, usage, or a
                Stock Adjustment.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="inv-opening-qty" required>
                    Opening stock
                  </Label>
                  <Input
                    id="inv-opening-qty"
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
                  <Label htmlFor="inv-opening-cost" required>
                    Opening cost per unit
                  </Label>
                  <Input
                    id="inv-opening-cost"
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
                  <Label htmlFor="inv-opening-date" required>
                    Opening date
                  </Label>
                  <DateInput
                    id="inv-opening-date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="inv-min">Minimum stock level</Label>
              <Input
                id="inv-min"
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
              <Label htmlFor="inv-location">Location / Warehouse (optional)</Label>
              <Input
                id="inv-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Main warehouse, Building A store"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="inv-notes">Notes (optional)</Label>
              <Textarea
                id="inv-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                className="resize-none rounded-xl"
                placeholder="Supplier, specifications, storage instructions…"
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
                'Save item'
              )}
            </Button>
            {embedded ? (
              <Button type="button" variant="outline" onClick={onDone}>
                Cancel
              </Button>
            ) : (
              <Button type="button" variant="outline" asChild>
                <Link href="/dashboard/admin/inventory">Cancel</Link>
              </Button>
            )}
          </div>
        </form>
  )

  if (embedded) return formNode

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="border-slate-200" asChild>
          <Link href="/dashboard/admin/inventory" aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-gradient-to-b from-orange-500 to-orange-600 p-2 shadow-[0_4px_12px_-2px_rgba(234,88,12,0.35)]">
            <Package className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {isEditing ? 'Edit item' : 'New inventory item'}
            </h1>
            <p className="text-sm text-slate-600">
              {isEditing
                ? 'Update details, units, category, or thresholds.'
                : 'Add an internal stock item for consumption and operations.'}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_1px_3px_rgba(15,23,42,0.06)] md:p-6">
        {formNode}
      </div>
    </div>
  )
}
