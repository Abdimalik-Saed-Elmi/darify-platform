import type {
  StockStatus,
  StockSummary,
  UnitRef,
} from '@/app/dashboard/admin/inventory/_components/types'

export interface SaleProductCategoryRow {
  id: string
  name: string
  description?: string | null
  isActive: boolean
  isDeleted: boolean
  productCount?: number
}

export interface SaleProductRow {
  id: string
  name: string
  quantityOnHand: number
  /** Name of the base Unit of Measure. */
  unitOfMeasure: string
  baseUnitId?: string | null
  buyingUnitId?: string | null
  buyingUnitSize?: number | null
  baseUnit?: UnitRef | null
  buyingUnit?: UnitRef | null
  sellingPrice: number
  /** Legacy: cost now lives on each Stock Batch. */
  unitCost?: number | null
  minimumStockLevel: number
  notes?: string | null
  isActive: boolean
  isLowStock?: boolean
  stockStatus?: StockStatus
  categoryId: string
  category: { id: string; name: string }
  createdAt: string
  updatedAt: string
}

export interface SaleProductStockReceiptRow {
  id: string
  quantityReceived: number
  balanceAfter: number
  notes?: string | null
  reference?: string | null
  receivedAt: string
  recordedBy: { id: string; name: string; email: string }
}

export interface SaleProductDetail extends SaleProductRow {
  stockReceipts: SaleProductStockReceiptRow[]
  stockReceiptCount?: number
  saleLineCount?: number
  stock?: StockSummary
  /** Stock has come in or been sold, so the base unit can no longer change. */
  baseUnitLocked?: boolean
}
