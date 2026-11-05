import type { QueryClient } from '@tanstack/react-query'
import {
  invalidateInventoryRelatedCaches,
  invalidateSaleProductRelatedCaches,
} from '@/lib/admin-query-invalidation'

/** Supplies and Shop Products share the Stock Batch screens; only the API differs. */
export type StockItemKind = 'SUPPLY' | 'SHOP_PRODUCT'

export function stockItemApiBase(kind: StockItemKind, itemId: string): string {
  return kind === 'SHOP_PRODUCT'
    ? `/api/v1/admin/pos/products/${itemId}`
    : `/api/v1/admin/inventory/items/${itemId}`
}

export function stockHistoryQueryKey(kind: StockItemKind, itemId: string) {
  return [kind === 'SHOP_PRODUCT' ? 'sale-product-history' : 'inventory-item-history', itemId]
}

/** After stock or cost changed: refresh the item, its lists and its history. */
export async function invalidateStockItemCaches(
  queryClient: QueryClient,
  kind: StockItemKind,
  itemId: string,
) {
  await (kind === 'SHOP_PRODUCT'
    ? invalidateSaleProductRelatedCaches(queryClient)
    : invalidateInventoryRelatedCaches(queryClient))
  await queryClient.invalidateQueries({ queryKey: stockHistoryQueryKey(kind, itemId) })
}
