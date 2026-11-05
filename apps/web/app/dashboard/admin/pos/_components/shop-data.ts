'use client'

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import type { TenantRow } from '../../tenants/_components/types'
import type {
  PosCatalogCategory,
  PosLedgerSummary,
  PosSaleRow,
  PosTenantLedgerDetail,
  PosTenantUnitOption,
} from './types'

/*
 * Reads behind the Shop pages. Query keys start with the prefixes that
 * invalidatePosRelatedCaches() refreshes ("pos-catalog", "pos-sales",
 * "pos-sale", "pos-ledgers", "pos-ledger", "sale-products"…), so every sale,
 * payment and void refreshes the screens without extra wiring.
 */

async function get<T>(path: string, fallback: string): Promise<T> {
  const res = await apiFetch<T>(path)
  if (!res.success) throw new Error(formatApiError(res.error) || fallback)
  return res.data as T
}

/** Sellable Shop Products in stock, grouped by category. Selling price only — never cost. */
export function useShopCatalog() {
  return useQuery({
    queryKey: ['pos-catalog', 'all'],
    queryFn: async () =>
      (await get<PosCatalogCategory[]>('/api/v1/admin/pos/catalog', 'Failed to load products')) ?? [],
    staleTime: 30_000,
  })
}

export function useTenantSearch(search: string) {
  return useQuery({
    queryKey: ['tenants', 'picker', search],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '30' })
      if (search) params.set('search', search)
      return (await get<TenantRow[]>(`/api/v1/admin/tenants?${params}`, 'Failed to load tenants')) ?? []
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

/** The Units a Tenant has an active Lease on. */
export function useTenantUnits(tenantId: string) {
  return useQuery({
    queryKey: ['pos-tenant-units', tenantId],
    queryFn: async () =>
      (await get<PosTenantUnitOption[]>(`/api/v1/admin/pos/tenant-units/${tenantId}`, 'Failed to load units')) ??
      [],
    enabled: !!tenantId,
    staleTime: 30_000,
  })
}

export interface SalesListResponse {
  sales: PosSaleRow[]
  total: number
  pages: number
}

export function useShopSales(query: string, enabled = true) {
  return useQuery({
    queryKey: ['pos-sales', query],
    queryFn: () => get<SalesListResponse>(`/api/v1/admin/pos/sales?${query}`, 'Failed to load sales'),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled,
  })
}

export function useShopSale(saleId: string | null | undefined) {
  return useQuery({
    queryKey: ['pos-sale', saleId],
    queryFn: async () => {
      const sale = await get<PosSaleRow>(`/api/v1/admin/pos/sales/${saleId}`, 'Failed to load the sale')
      if (!sale) throw new Error('Sale not found')
      return sale
    },
    enabled: !!saleId,
  })
}

export function useShopAccounts(query: string) {
  return useQuery({
    queryKey: ['pos-ledgers', query],
    queryFn: async () =>
      (await get<PosLedgerSummary[]>(
        `/api/v1/admin/pos/ledger${query ? `?${query}` : ''}`,
        'Failed to load Shop Accounts',
      )) ?? [],
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

export function useShopAccount(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ['pos-ledger', tenantId],
    queryFn: async () => {
      const ledger = await get<PosTenantLedgerDetail>(
        `/api/v1/admin/pos/ledger/${tenantId}`,
        'Failed to load the Shop Account',
      )
      if (!ledger) throw new Error('Shop Account not found')
      return ledger
    },
    enabled: !!tenantId,
    staleTime: 15_000,
  })
}

/** YYYY-MM-DD of the first day of this month, local time. */
export function monthStartIso(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

/**
 * This month's completed sales (the list caps at 200 per page). There is no
 * sales total endpoint yet, so the KPI figures are summed here; past 200 the
 * figures cover the latest 200 and say so.
 */
export function useSalesThisMonth() {
  const query = new URLSearchParams({
    take: '200',
    sortBy: 'soldAt',
    sortOrder: 'desc',
    status: 'COMPLETED',
    dateFrom: monthStartIso(),
  }).toString()
  const q = useShopSales(query)
  const sales = q.data?.sales ?? []
  let total = 0
  let paid = 0
  let owed = 0
  let discount = 0
  for (const s of sales) {
    total += s.grandTotal
    paid += s.amountPaid
    owed += s.amountOwed
    discount += s.discountAmount ?? 0
  }
  return {
    loading: q.isLoading,
    error: q.error,
    count: q.data?.total ?? 0,
    capped: (q.data?.total ?? 0) > sales.length,
    total: Math.round(total * 100) / 100,
    paid: Math.round(paid * 100) / 100,
    owed: Math.round(owed * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    sales,
  }
}
