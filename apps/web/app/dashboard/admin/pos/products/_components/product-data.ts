'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import type { StockStatusSummary } from '@/app/dashboard/admin/inventory/_components/types'
import type { SaleProductCategoryRow, SaleProductDetail, SaleProductRow } from './types'

/*
 * Reads behind the Products page. Keys start with "sale-products" /
 * "sale-product", which invalidateSaleProductRelatedCaches() and
 * invalidatePosRelatedCaches() refresh after every sale, Stock In or edit.
 */

export interface ProductsListResponse {
  products: SaleProductRow[]
  total: number
  summary: StockStatusSummary
}

async function fetchProducts(query: string) {
  const res = await apiFetch<ProductsListResponse>(`/api/v1/admin/pos/products?${query}`)
  if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Failed to load products')
  return res.data
}

export function useShopProducts(query: string) {
  return useQuery({
    queryKey: ['sale-products', query],
    queryFn: () => fetchProducts(query),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

/** Every Shop Product, unfiltered — for the KPI strip. */
export function useAllShopProducts() {
  return useQuery({
    queryKey: ['sale-products', 'all'],
    queryFn: () => fetchProducts('take=500&sortBy=name&sortOrder=asc'),
    staleTime: 30_000,
  })
}

export function useShopProductCategories() {
  return useQuery({
    queryKey: ['sale-product-categories', 'active'],
    queryFn: async () => {
      const res = await apiFetch<SaleProductCategoryRow[]>('/api/v1/admin/pos/products/categories')
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load categories')
      return res.data || []
    },
    staleTime: 60_000,
  })
}

export function useShopProduct(productId: string | null | undefined) {
  return useQuery({
    queryKey: ['sale-product', productId],
    queryFn: async () => {
      const res = await apiFetch<SaleProductDetail>(`/api/v1/admin/pos/products/${productId}`)
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load the product')
      if (!res.data) throw new Error('Product not found')
      return res.data
    },
    enabled: !!productId,
  })
}

/** One Shop Product's line in GET /reports/stock-valuation (value at batch cost, today). */
export interface ProductValuationItem {
  itemId: string
  quantity: number
  value: number
  costMissingQuantity: number
}

/**
 * Stock value per Shop Product, from the Stock Valuation report. Only fetched
 * for roles that may see cost (`enabled`).
 */
export function useShopProductValuation(enabled: boolean) {
  return useQuery({
    // Under "sale-products" so sales and Stock Ins refresh it.
    queryKey: ['sale-products', 'valuation'],
    queryFn: async () => {
      const res = await apiFetch<{ items: ProductValuationItem[]; totals: { value: number } }>(
        '/api/v1/admin/reports/stock-valuation?kind=SHOP_PRODUCT',
      )
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Failed to load stock value')
      return res.data
    },
    enabled,
    staleTime: 30_000,
    retry: 1,
  })
}

/** Average cost per base unit of the stock that has a cost; null when none does. */
export function avgCostOf(v: ProductValuationItem | undefined): number | null {
  if (!v) return null
  const known = v.quantity - v.costMissingQuantity
  return known > 0 ? v.value / known : null
}
