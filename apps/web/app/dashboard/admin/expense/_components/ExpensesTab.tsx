'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Plus,
  AlertCircle,
  Wallet,
  Building2,
  Filter,
  Hash,
  Tags,
} from 'lucide-react'
import { useRouter } from "@/lib/portal-nav";
import { apiFetch } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/ui/data-table'
import { expenseColumns, type ExpenseRow } from './ExpenseColumn'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Label } from '@/components/ui/label'
import { formatMoney as formatCompanyMoney } from '@/lib/money'

interface Branch {
  id: string
  name: string
}

interface ExpenseCategoryOption {
  id: string
  name: string
}

const money = (n: number) => formatCompanyMoney(n)

export function ExpensesTab() {
  const router = useRouter()
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350)
    return () => clearTimeout(t)
  }, [searchTerm])

  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      const response = await apiFetch<Branch[]>('/api/v1/admin/buildings')
      if (!response.success) throw new Error(response.error || 'Failed to load branches')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const { data: categoryOptions = [] } = useQuery({
    queryKey: ['expense-categories', 'active'],
    queryFn: async () => {
      const response = await apiFetch<ExpenseCategoryOption[]>('/api/v1/admin/expenses/categories')
      if (!response.success) throw new Error(response.error || 'Failed to load categories')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const queryParams = useMemo(() => {
    const params = new URLSearchParams()
    params.set('take', '100')
    if (debouncedSearch) params.set('search', debouncedSearch)
    if (branchFilter !== 'all') params.set('branchId', branchFilter)
    if (categoryFilter !== 'all') params.set('categoryId', categoryFilter)
    return params.toString()
  }, [debouncedSearch, branchFilter, categoryFilter])

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['expenses', queryParams],
    queryFn: async () => {
      const response = await apiFetch<{
        expenses: ExpenseRow[]
        total: number
        pages: number
      }>(`/api/v1/admin/expenses?${queryParams}`)
      if (!response.success) throw new Error(response.error || 'Failed to fetch expenses')
      return response.data
    },
    staleTime: 30_000,
  })

  const expenses = data?.expenses ?? []
  const totalAmount = useMemo(() => expenses.reduce((s, e) => s + e.amount, 0), [expenses])

  if (error) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-white/90 p-8 shadow-lg backdrop-blur-sm">
        <div className="mb-3 flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-6 w-6 shrink-0" />
          <h2 className="text-xl font-bold">Could not load expenses</h2>
        </div>
        <p className="text-sm text-slate-600">
          {error instanceof Error ? error.message : 'Unexpected error'}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white/80 p-6 shadow-sm backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">Expense register</h2>
          <p className="text-sm text-slate-600">
            Filter by branch or category. Totals reflect the current result set.
          </p>
        </div>
        <Button
          onClick={() => router.push('/dashboard/admin/expense/new')}
          className="h-11 shrink-0 rounded-full bg-gradient-to-r from-orange-600 to-orange-800 px-6 font-semibold text-white shadow-lg shadow-orange-500/25 hover:from-orange-500 hover:to-orange-700"
        >
          <Plus className="mr-2 h-4 w-4" />
          New expense
        </Button>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lines</p>
              <p className="mt-1 text-2xl font-black text-slate-900">{expenses.length}</p>
            </div>
            <div className="rounded-xl bg-orange-100 p-2.5">
              <Hash className="h-5 w-5 text-orange-600" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total</p>
              <p className="mt-1 text-2xl font-black tabular-nums text-slate-900">{money(totalAmount)}</p>
            </div>
            <div className="rounded-xl bg-amber-100 p-2.5">
              <Wallet className="h-5 w-5 text-amber-800" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Categories</p>
              <p className="mt-1 text-2xl font-black text-slate-900">{categoryOptions.length}</p>
            </div>
            <div className="rounded-xl bg-amber-100 p-2.5">
              <Tags className="h-5 w-5 text-amber-700" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Branches</p>
              <p className="mt-1 text-2xl font-black text-slate-900">{branches.length}</p>
            </div>
            <div className="rounded-xl bg-zinc-100 p-2.5">
              <Building2 className="h-5 w-5 text-zinc-600" />
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200/80 bg-white/85 p-6 shadow-sm backdrop-blur-sm">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-slate-700">
          <Filter className="h-4 w-4 text-orange-600" />
          <span className="text-sm font-semibold">Filters</span>
          {isFetching && !isLoading ? (
            <span className="text-xs text-slate-400">Updating…</span>
          ) : null}
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label className="text-xs font-medium text-slate-600">Search</Label>
            <input
              type="search"
              placeholder="Title or description…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm outline-none ring-primary/15 transition focus:border-primary focus:ring-2"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-medium text-slate-600">Branch</Label>
            <SearchableSelect
              value={branchFilter}
              onValueChange={setBranchFilter}
              placeholder="Branch"
              searchPlaceholder="Search branches…"
              emptyText="No branches found."
              className="rounded-xl border-slate-200 bg-white"
              options={[
                { value: "all", label: "All branches" },
                ...branches.map((b) => ({
                  value: b.id,
                  label: b.name,
                })),
              ]}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-medium text-slate-600">Category</Label>
            <SearchableSelect
              value={categoryFilter}
              onValueChange={setCategoryFilter}
              placeholder="Category"
              searchPlaceholder="Search categories…"
              emptyText="No categories found."
              className="rounded-xl border-slate-200 bg-white"
              options={[
                { value: "all", label: "All categories" },
                ...categoryOptions.map((c) => ({
                  value: c.id,
                  label: c.name,
                })),
              ]}
            />
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-orange-200 border-t-orange-600" />
            <p className="text-sm text-slate-500">Loading expenses…</p>
          </div>
        ) : expenses.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="rounded-2xl bg-slate-100 p-4">
              <Wallet className="h-8 w-8 text-slate-400" />
            </div>
            <h3 className="font-semibold text-slate-900">No expenses match</h3>
            <p className="max-w-sm text-sm text-slate-600">
              {debouncedSearch || branchFilter !== 'all' || categoryFilter !== 'all'
                ? 'Try clearing filters or adjust your search.'
                : 'Create categories first, then log your first expense.'}
            </p>
            <Button
              variant="outline"
              className="mt-2 rounded-full"
              onClick={() => router.push('/dashboard/admin/expense/new')}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add expense
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <DataTable columns={expenseColumns} data={expenses} dateFilter />
          </div>
        )}
      </section>
    </div>
  )
}
