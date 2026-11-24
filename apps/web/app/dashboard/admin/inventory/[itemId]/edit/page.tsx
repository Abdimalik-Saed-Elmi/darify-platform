'use client'

import Link from '@/lib/portal-link'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import { InventoryItemForm } from '../../_components/InventoryItemForm'
import type { InventoryItemDetail } from '../../_components/types'

export default function EditInventoryItemPage() {
  const params = useParams()
  const itemId = params?.itemId as string

  const { data: item, isLoading, error } = useQuery({
    queryKey: ['inventory-item', itemId],
    queryFn: async () => {
      const response = await apiFetch<InventoryItemDetail>(
        `/api/v1/admin/inventory/items/${itemId}`,
      )
      if (!response.success) {
        throw new Error(formatApiError(response.error) || 'Failed to fetch item')
      }
      if (!response.data) throw new Error('Item not found')
      return response.data
    },
    enabled: !!itemId,
  })

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-8" aria-busy>
        <div className="h-8 w-56 animate-pulse rounded bg-slate-200/80" />
        <div className="h-96 w-full animate-pulse rounded-lg bg-slate-200/60" />
      </div>
    )
  }

  if (error || !item) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Item not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {error instanceof Error ? error.message : 'This inventory item does not exist.'}
        </p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/inventory">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to inventory
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <main className="min-h-screen bg-slate-50/60 [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans px-4 py-5 md:px-6 md:py-6 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <InventoryItemForm
          itemId={itemId}
          baseUnitLocked={item.baseUnitLocked}
          initialData={{
            name: item.name,
            minimumStockLevel: item.minimumStockLevel,
            location: item.location,
            notes: item.notes,
            categoryId: item.categoryId,
            category: item.category,
            baseUnitId: item.baseUnitId,
            buyingUnitId: item.buyingUnitId,
            buyingUnitSize: item.buyingUnitSize,
          }}
        />
      </div>
    </main>
  )
}
