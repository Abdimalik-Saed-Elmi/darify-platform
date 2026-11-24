export interface InventoryCategoryRow {
  id: string
  name: string
  description?: string | null
  isActive: boolean
  isDeleted: boolean
  itemCount?: number
}

export interface UnitRef {
  id: string
  name: string
}

export interface InventoryItemRow {
  id: string
  name: string
  quantityOnHand: number
  minimumStockLevel: number
  location?: string | null
  notes?: string | null
  isActive: boolean
  isLowStock?: boolean
  stockStatus?: StockStatus
  categoryId: string
  category: { id: string; name: string }
  baseUnitId?: string | null
  baseUnit?: UnitRef | null
  buyingUnitId?: string | null
  buyingUnit?: UnitRef | null
  buyingUnitSize?: number | null
  createdAt: string
  updatedAt: string
}

export interface InventoryUsageRow {
  id: string
  quantityUsed: number
  balanceAfter: number
  reason?: string | null
  projectReference?: string | null
  usedAt: string
  recordedBy: { id: string; name: string; email: string }
  /** Σ batch cost (cost is never typed). Legacy rows may have only unitCost. */
  totalCost?: number | null
  costMissing?: boolean
  unitCost?: number | null
  batchId?: string | null
  chargedToOwner?: boolean
  maintenanceRequest?: { id: string; title: string } | null
  unit?: { id: string; unitNumber: string } | null
}

/** One batch's share of a use, sale or loss, at that batch's cost. */
export interface DrawAllocation {
  batchId: string
  quantity: number
  costPerUnit: number
  costMissing: boolean
  cost: number
}

export interface DrawSplit {
  allocations: DrawAllocation[]
  totalCost: number
  /** Some of it comes from a cost-missing batch, so totalCost is a lower bound. */
  hasMissingCost: boolean
}

/** POST /inventory/items/:id/usages/preview */
export interface UsagePreview {
  split: DrawSplit | null
  error: string | null
  unitId: string | null
  owner: { id: string; name: string } | null
  canChargeToOwner: boolean
}

export type StockAdjustmentKind = 'QUANTITY_LOSS' | 'COST_WRITE_DOWN'
export type StockAdjustmentReason = 'DAMAGED' | 'EXPIRED' | 'MISSING' | 'OTHER'

export const STOCK_ADJUSTMENT_REASON_LABELS: Record<StockAdjustmentReason, string> = {
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  MISSING: 'Missing',
  OTHER: 'Other',
}

export type StockHistoryType =
  | 'OPENING'
  | 'STOCK_IN'
  | 'USE'
  | 'SALE'
  /** Stock put back by a voided Shop sale. */
  | 'SALE_VOID'
  | 'LOSS'
  | 'WRITE_DOWN'
  | 'OUT'

/** GET /inventory/items/:id/history — newest first. */
export interface StockHistoryRow {
  id: string
  type: StockHistoryType
  sourceId: string
  at: string
  quantityChange: number
  value: number | null
  costMissing: boolean
  user: { id: string; name: string | null } | null
  reason?: string | null
  note?: string | null
  reference?: string | null
  batchId?: string
  batches?: DrawAllocation[]
  costPerUnit?: number
  newCostPerUnit?: number | null
  maintenanceRequest?: { id: string; title: string } | null
  unit?: { id: string; unitNumber: string } | null
  chargedToOwner?: boolean
  /** SALE rows: the Shop sale the line belongs to. */
  sale?: { id: string; saleNumber: string }
}

/** One lot of a Supply that came in at one cost per unit (quantities in the base unit). */
export interface StockBatchRow {
  id: string
  source: 'OPENING' | 'STOCK_IN'
  receivedAt: string
  quantityReceived: number
  quantityLeft: number
  costPerUnit: number
  /** Opening batch of a Supply from before Stock Batches: cost not known yet. */
  costMissing: boolean
  expiresAt?: string | null
  reference?: string | null
  /** Stock In only. */
  supplierId?: string | null
  supplierName?: string | null
  paidFromAccountId?: string | null
  totalCost?: number | null
}

export interface StockSummary {
  batches: StockBatchRow[]
  quantityOnHand: number
  /** Σ quantity left × batch cost, cost-missing batches excluded. */
  value: number
  costMissingQuantity: number
}

export interface InventoryItemDetail extends InventoryItemRow {
  usages: InventoryUsageRow[]
  usageCount?: number
  stock: StockSummary
  baseUnitLocked?: boolean
}

export type StockBadge = 'LOW' | 'OUT' | 'EXPIRING_SOON'
export type StockStatusFilter = StockBadge

/** Low / Out / Expiring soon, worked out on the server (EXPIRING_SOON_WINDOW_DAYS, default 30). */
export interface StockStatus {
  level: 'OK' | 'LOW' | 'OUT'
  expiringSoon: boolean
  expiringQuantity: number
  nextExpiryAt: string | null
  badges: StockBadge[]
}

/** Counts across the items the search/category filters match; Expiring soon overlaps Low/Out. */
export interface StockStatusSummary {
  total: number
  ok: number
  low: number
  out: number
  expiringSoon: number
}
