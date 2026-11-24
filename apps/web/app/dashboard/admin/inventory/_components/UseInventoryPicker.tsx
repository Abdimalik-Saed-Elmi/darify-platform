'use client'

import Link from '@/lib/portal-link'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownCircle, Package } from 'lucide-react'
import { useRouter } from '@/lib/portal-nav'
import { apiFetch } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Label } from '@/components/ui/label'
import { useState } from 'react'
import type { InventoryItemRow } from './types'

export function UseInventoryPicker() {
  const router = useRouter()
  const [itemId, setItemId] = useState('')

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['inventory-items', 'usage-picker'],
    queryFn: async () => {
      const res = await apiFetch<{ items: InventoryItemRow[] }>(
        '/api/v1/admin/inventory/items?take=500&sortBy=name&sortOrder=asc',
      )
      if (!res.success) throw new Error(res.error || 'Failed to load inventory')
      return res.data?.items ?? []
    },
    staleTime: 30_000,
  })

  const activeItems = items.filter((i) => i.isActive && i.quantityOnHand > 0)

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <div className="rounded-xl bg-rose-100 p-2">
          <ArrowDownCircle className="h-5 w-5 text-rose-700" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Use Inventory</h1>
          <p className="text-sm text-slate-600">
            Select an item to record consumption or internal usage.
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 md:p-6">
        <div className="mx-auto max-w-md space-y-4">
          <div className="space-y-2">
            <Label required>Inventory item</Label>
            <SearchableSelect
              value={itemId}
              onValueChange={setItemId}
              placeholder={isLoading ? 'Loading…' : 'Select item with stock'}
              options={activeItems.map((i) => ({
                value: i.id,
                label: `${i.name} — ${i.quantityOnHand} on hand`,
              }))}
              disabled={isLoading}
            />
          </div>
          {activeItems.length === 0 && !isLoading ? (
            <p className="text-sm text-slate-500">No items with stock available.</p>
          ) : null}
          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              disabled={!itemId}
              onClick={() =>
                router.push(
                  `/dashboard/admin/inventory/${itemId}/usage${window.location.search}`,
                )
              }
            >
              Continue to record usage
            </Button>
            <Button variant="outline" asChild>
              <Link href="/dashboard/admin/inventory">All inventory</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-600">
        <Package className="mb-2 h-5 w-5 text-emerald-600" />
        Inventory items are for internal use only — they are not sold through the POS terminal.
      </div>
    </div>
  )
}
