export type PosPaymentStatus = 'PAID' | 'PARTIAL_PAID' | 'CUSTOMER_ACCOUNT'

export const POS_PAYMENT_STATUS_LABELS: Record<PosPaymentStatus, string> = {
  PAID: 'Paid',
  PARTIAL_PAID: 'Part paid',
  CUSTOMER_ACCOUNT: 'Shop Account',
}

export type PosSaleStatus = 'COMPLETED' | 'VOIDED'

/** Sales from before voiding have no status: they are completed. */
export const isSaleVoided = (sale: { status?: PosSaleStatus | null }) => sale.status === 'VOIDED'

export interface PosCatalogItem {
  id: string
  name: string
  quantityOnHand: number
  unitOfMeasure: string
  sellingPrice: number
  unitPrice: number
  categoryId: string
}

export interface PosCatalogCategory {
  id: string
  name: string
  items: PosCatalogItem[]
}

export interface PosTenantUnitOption {
  leaseId: string
  unit: {
    id: string
    unitNumber: string
    building: { id: string; name: string }
  }
}

export interface PosSaleLineItemRow {
  id: string
  itemName: string
  categoryName: string
  quantity: number
  unitPrice: number
  lineTotal: number
  product?: {
    id: string
    name: string
    category: { id: string; name: string }
  }
}

export interface PosSaleRow {
  id: string
  saleNumber: string
  /** Net of discount: what the Tenant pays. */
  grandTotal: number
  /** Before the discount; null on older sales (= grandTotal). */
  subtotal?: number | null
  discountAmount?: number | null
  status?: PosSaleStatus | null
  voidedAt?: string | null
  voidReason?: string | null
  voidedBy?: { id: string; name: string } | null
  amountPaid: number
  amountOwed: number
  paymentStatus: PosPaymentStatus
  notes?: string | null
  soldAt: string
  tenant: {
    id: string
    displayName?: string | null
    contactEmail?: string | null
    contactPhone?: string | null
  }
  unit: {
    id: string
    unitNumber: string
    building: { id: string; name: string }
  }
  cashier: { id: string; name: string; email: string }
  /** Paid / part paid: where the money landed and how it was paid. */
  paidIntoAccount?: { id: string; name: string } | null
  paymentMethod?: { id: string; name: string } | null
  lineItems: PosSaleLineItemRow[]
}

export interface PosTenantPaymentRow {
  id: string
  amount: number
  balanceAfter: number
  notes?: string | null
  paidAt: string
  recordedBy: { id: string; name: string; email: string }
  paidIntoAccount?: { id: string; name: string } | null
  paymentMethod?: { id: string; name: string } | null
  unit?: {
    id: string
    unitNumber: string
    building: { id: string; name: string }
  } | null
}

export interface PosLedgerSummary {
  tenant: {
    id: string
    displayName?: string | null
    contactEmail?: string | null
    contactPhone?: string | null
  }
  saleCount: number
  totalSales: number
  totalPaidOnSales: number
  totalOwedOnSales: number
  totalPayments: number
  outstandingBalance: number
}

export interface PosTenantLedgerDetail {
  tenant: PosLedgerSummary['tenant']
  outstandingBalance: number
  summary: {
    /** A count of sales (voided included), not money. */
    totalSales: number
    totalOwedOnSales: number
    totalPayments: number
  }
  sales: PosSaleRow[]
  payments: PosTenantPaymentRow[]
}

export interface PosCartLine {
  productId: string
  name: string
  categoryName: string
  unitOfMeasure: string
  quantityOnHand: number
  unitPrice: number
  quantity: number
}
