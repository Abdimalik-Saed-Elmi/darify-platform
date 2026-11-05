'use client'

import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import type {
  InventoryCategoryRow,
  InventoryItemDetail,
  InventoryItemRow,
  InventoryUsageRow,
  StockStatusSummary,
} from './types'

/*
 * Reads behind the Supplies page. Query keys start with the prefixes that
 * invalidateInventoryRelatedCaches() refreshes ("inventory-items",
 * "inventory-item", "inventory-usages"), so every Stock In, use, adjustment or
 * edit refreshes the cards, chart and table without extra wiring.
 */

export interface SuppliesListResponse {
  items: InventoryItemRow[]
  total: number
  pages: number
  summary: StockStatusSummary
}

async function fetchSupplies(query: string): Promise<SuppliesListResponse> {
  const res = await apiFetch<SuppliesListResponse>(`/api/v1/admin/inventory/items?${query}`)
  if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Failed to load Supplies')
  return res.data
}

/** The table: filtered by search / category / status; keeps the old rows while new ones load. */
export function useSupplies(query: string) {
  return useQuery({
    queryKey: ['inventory-items', query],
    queryFn: () => fetchSupplies(query),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

/** Every Supply, unfiltered — for the cards, the attention list and the pickers. */
export function useAllSupplies() {
  return useQuery({
    queryKey: ['inventory-items', 'all'],
    queryFn: () => fetchSupplies('take=500&sortBy=name&sortOrder=asc'),
    staleTime: 30_000,
  })
}

export function useSupplyCategories() {
  return useQuery({
    queryKey: ['inventory-categories', 'active'],
    queryFn: async () => {
      const res = await apiFetch<InventoryCategoryRow[]>('/api/v1/admin/inventory/categories')
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load categories')
      return res.data || []
    },
    staleTime: 60_000,
  })
}

export function useSupply(itemId: string | null | undefined) {
  return useQuery({
    queryKey: ['inventory-item', itemId],
    queryFn: async () => {
      const res = await apiFetch<InventoryItemDetail>(`/api/v1/admin/inventory/items/${itemId}`)
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load the Supply')
      if (!res.data) throw new Error('Supply not found')
      return res.data
    },
    enabled: !!itemId,
  })
}

/** One Supply's line in GET /reports/stock-valuation (value at batch cost, today). */
export interface SupplyValuationItem {
  itemId: string
  name: string
  categoryName: string | null
  quantity: number
  value: number
  costMissingQuantity: number
}

export interface SupplyValuation {
  asOf: string
  items: SupplyValuationItem[]
  totals: { value: number; itemCount: number; costMissingQuantity: number }
}

/** Stock value per Supply and in total, from the Stock Valuation report (today, Supplies only). */
export function useSupplyValuation() {
  return useQuery({
    // Under "inventory-items" so stock movements refresh it.
    queryKey: ['inventory-items', 'valuation'],
    queryFn: async () => {
      const res = await apiFetch<SupplyValuation>('/api/v1/admin/reports/stock-valuation?kind=SUPPLY')
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Failed to load stock value')
      return res.data
    },
    staleTime: 30_000,
    retry: 1,
  })
}

export const startOfMonth = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), 1)

/** Most Supplies whose usages we fetch to total "Used this month" on the client. */
export const USED_THIS_MONTH_ITEM_CAP = 40

export function usageCost(u: InventoryUsageRow): number {
  if (u.totalCost != null) return u.totalCost
  if (u.unitCost != null) return u.unitCost * u.quantityUsed
  return 0
}

/**
 * "Used this month" at batch cost. There is no company-wide usage total on the
 * server yet, so this sums each Supply's usages. Only Supplies touched this
 * month (updatedAt — every use writes quantityOnHand) are fetched, at most
 * USED_THIS_MONTH_ITEM_CAP of them; past the cap it reports `tooMany`.
 */
export function useUsedThisMonth(items: InventoryItemRow[] | undefined) {
  const from = startOfMonth()
  const touched = (items ?? []).filter((i) => new Date(i.updatedAt) >= from)
  const tooMany = touched.length > USED_THIS_MONTH_ITEM_CAP
  const results = useQueries({
    queries: (tooMany ? [] : touched).map((i) => ({
      queryKey: ['inventory-usages', i.id, 'recent'],
      queryFn: async () => {
        const res = await apiFetch<{ usages: InventoryUsageRow[] }>(
          `/api/v1/admin/inventory/items/${i.id}/usages?take=200`,
        )
        if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load usages')
        return res.data?.usages ?? []
      },
      staleTime: 60_000,
    })),
  })

  const loading = !items || results.some((r) => r.isLoading)
  const failed = results.some((r) => r.isError)
  let total = 0
  let count = 0
  let costMissing = false
  for (const r of results) {
    for (const u of r.data ?? []) {
      if (new Date(u.usedAt) < from) continue
      total += usageCost(u)
      count += 1
      if (u.costMissing) costMissing = true
    }
  }
  return {
    total: Math.round(total * 100) / 100,
    count,
    costMissing,
    loading: !tooMany && loading,
    unavailable: tooMany || failed,
  }
}
