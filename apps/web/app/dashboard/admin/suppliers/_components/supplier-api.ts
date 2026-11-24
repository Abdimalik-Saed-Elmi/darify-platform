'use client'

import { useQuery, type QueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'

/** Supplier accounts (server: /api/v1/admin/supplier-accounts). Admin only. */

export type SupplierBillStatus = 'UNPAID' | 'PART_PAID' | 'PAID' | 'CANCELLED'

export type SupplierTotals = {
  billed: number
  paid: number
  outstanding: number
  overdue: number
  openBills: number
  paidAtPurchase: number
  totalBought: number
}

export type Supplier = {
  id: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  isActive: boolean
  createdAt: string
}

export type SupplierAccountRow = Supplier & { totals: SupplierTotals & { uncollected?: number }; lastActivity: string | null }

export type SupplierAccountList = {
  rows: SupplierAccountRow[]
  summary: { suppliers: number; billed: number; paid: number; outstanding: number; overdue: number; owingSuppliers: number }
}

export type SupplierBillRow = {
  id: string
  kind: 'BILL' | 'UTILITY_BILL'
  number: string
  reference: string | null
  description: string
  category: string | null
  building: string | null
  billDate: string
  dueDate: string | null
  totalAmount: number
  paidAmount: number
  balance: number
  status: SupplierBillStatus
  overdue: boolean
  cancelReason: string | null
}

export type SupplierPaymentRow = {
  id: string
  kind: 'PAYMENT' | 'UTILITY_PAYMENT'
  billId: string
  billNumber: string | null
  paidAt: string
  amount: number
  account: string | null
  reference: string | null
  isCancelled: boolean
  cancelReason: string | null
}

export type SupplierPurchaseRow = {
  id: string
  kind: 'EXPENSE' | 'STOCK_IN'
  date: string
  label: string
  amount: number
  account: string | null
}

export type StatementLine = {
  id: string
  kind: 'BILL' | 'UTILITY_BILL' | 'PAYMENT' | 'UTILITY_PAYMENT'
  date: string
  label: string
  detail: string | null
  charge: number
  payment: number
  balance: number
}

export type SuppliedUtility = {
  id: string
  name: string
  type: 'ELECTRICITY' | 'WATER' | 'WASTE'
  unitLabel: string | null
  sellingRate: number | null
  buyingRate: number | null
  charges: number
  unitsSold: number
  sold: number
  bills: number
  bought: number
  margin: number
  /** Its share of the invoiced charges (units × buying rate). */
  supplierShare: number
  firstChargedFrom: string | null
  /** Tenant side: Invoices carrying this utility, and Payments' share of it. */
  invoices: {
    id: string
    invoiceNumber: string
    invoiceDate: string
    tenant: string
    unit: string | null
    period: { start: string; end: string } | null
    units: number
    charged: number
    paid: number
    owed: number
  }[]
  tenantPayments: {
    id: string
    receiptNumber: string
    paidAt: string
    invoiceNumber: string
    tenant: string
    amount: number
    account: string | null
  }[]
  collected: number
  outstanding: number
  notInvoiced: number
}

export type SupplierProfile = {
  supplier: Supplier
  /** From the books: share on unpaid Invoices, all owed, open bills, and the utility part payable now. */
  ledger: { uncollected: number; owed: number; openBills: number; utilityPayable: number }
  /** In-house Utility Providers this Supplier supplies (sold to Tenants vs bought). */
  utilities: SuppliedUtility[]
  totals: SupplierTotals
  bills: SupplierBillRow[]
  payments: SupplierPaymentRow[]
  purchases: SupplierPurchaseRow[]
  statement: StatementLine[]
}

const BASE = '/api/v1/admin/supplier-accounts'

export async function supplierSend<T = unknown>(path: string, body: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<T> {
  const res = await apiFetch<T>(path.startsWith('/api/') ? path : `${BASE}${path}`, { method, body: JSON.stringify(body) })
  if (!res.success) throw new Error(formatApiError(res.error))
  return res.data as T
}

export function useSupplierAccounts(includeInactive: boolean) {
  return useQuery({
    queryKey: ['supplier-accounts', 'list', includeInactive],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const res = await apiFetch<SupplierAccountList>(`${BASE}${includeInactive ? '?includeInactive=true' : ''}`)
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
  })
}

export function useSupplierProfile(id: string) {
  return useQuery({
    queryKey: ['supplier-accounts', 'profile', id],
    queryFn: async () => {
      const res = await apiFetch<SupplierProfile>(`${BASE}/${id}`)
      if (!res.success || !res.data) throw new Error(formatApiError(res.error))
      return res.data
    },
  })
}

/** After any Supplier, bill or payment change: lists, profiles, pickers, cash balances and the books. */
export async function invalidateSupplierAccounts(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['supplier-accounts'] }),
    queryClient.invalidateQueries({ queryKey: ['suppliers'] }),
    queryClient.invalidateQueries({ queryKey: ['bulk-utility-bills'] }),
    queryClient.invalidateQueries({ queryKey: ['cash-and-bank-accounts'] }),
    queryClient.invalidateQueries({ queryKey: ['accounting'] }),
  ])
}

export const BILL_STATUS_LABEL: Record<SupplierBillStatus, string> = {
  UNPAID: 'Unpaid',
  PART_PAID: 'Part paid',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
}

/** Bill dates are calendar days stored as UTC midnight: format them in UTC. */
export const fmtDay = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—'

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
