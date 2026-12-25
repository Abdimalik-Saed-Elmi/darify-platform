'use client'

import { useState } from 'react'
import Link from "@/lib/portal-link"
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateExpenseRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ArrowLeft, Receipt, Loader2 } from 'lucide-react'

const NONE_BRANCH = '__none__'
const NONE_ACCOUNT = '__none__'

interface Branch {
  id: string
  name: string
}

interface CategoryOption {
  id: string
  name: string
  isActive?: boolean
  isDeleted?: boolean
}

interface ExpenseFormProps {
  initialData?: {
    title?: string
    amount?: number
    description?: string | null
    categoryId?: string
    branchId?: string | null
    category?: { id: string; name: string }
    accountId?: string | null
    account?: { id: string; name: string }
  }
  expenseId?: string
}

export function ExpenseForm({ initialData, expenseId }: ExpenseFormProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const isEditing = !!expenseId

  const initialCategoryId = initialData?.categoryId ?? initialData?.category?.id ?? ''

  const [title, setTitle] = useState(initialData?.title ?? '')
  const [amount, setAmount] = useState(
    initialData?.amount !== undefined ? String(initialData.amount) : ''
  )
  const [description, setDescription] = useState(initialData?.description ?? '')
  const [categoryId, setCategoryId] = useState(initialCategoryId)
  const [branchId, setBranchId] = useState<string>(
    initialData?.branchId ? initialData.branchId : NONE_BRANCH
  )
  const [accountId, setAccountId] = useState<string>(
    initialData?.accountId ?? initialData?.account?.id ?? NONE_ACCOUNT
  )

  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      const response = await apiFetch<Branch[]>('/api/v1/admin/buildings')
      if (!response.success) throw new Error(response.error || 'Failed to load branches')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['expense-categories', 'active'],
    queryFn: async () => {
      const response = await apiFetch<CategoryOption[]>(
        '/api/v1/admin/expenses/categories?includeInactive=true'
      )
      if (!response.success) throw new Error(response.error || 'Failed to load categories')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const { data: accounts = [] } = useQuery({
    queryKey: ['financial-accounts'],
    queryFn: async () => {
      const response = await apiFetch<Array<{ id: string; name: string }>>(
        '/api/v1/admin/financial/accounts'
      )
      if (!response.success) throw new Error(response.error || 'Failed to load accounts')
      return response.data || []
    },
    staleTime: 60_000,
  })

  const activeCategories = categories.filter((category) => !category.isDeleted && category.isActive)
  const selectedCategoryExists = activeCategories.some((category) => category.id === categoryId)

  const mutation = useMutation({
    mutationFn: async () => {
      const amountNum = parseFloat(amount)
      if (!title.trim()) throw new Error('Title is required')
      if (!categoryId) throw new Error('Category is required')
      if (!selectedCategoryExists) {
        throw new Error('Please select an active category')
      }
      if (Number.isNaN(amountNum) || amountNum < 0) throw new Error('Valid amount is required')

      if (isEditing) {
        const body = {
          title: title.trim(),
          amount: amountNum,
          description: description.trim() || null,
          categoryId,
          branchId: branchId === NONE_BRANCH ? null : branchId,
          accountId: accountId === NONE_ACCOUNT ? null : accountId,
        }
        const res = await apiFetch(`/api/v1/admin/expenses/${expenseId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        })
        if (!res.success) throw new Error(res.error || 'Update failed')
        return res
      }

      const payload: Record<string, unknown> = {
        title: title.trim(),
        amount: amountNum,
        description: description.trim() || null,
        categoryId,
      }
      if (branchId !== NONE_BRANCH) {
        payload.branchId = branchId
      }
      if (accountId !== NONE_ACCOUNT) {
        payload.accountId = accountId
      }
      const res = await apiFetch('/api/v1/admin/expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (!res.success) throw new Error(res.error || 'Create failed')
      return res
    },
    onSuccess: async (res) => {
      adminToast({
        title: isEditing ? 'Expense updated' : 'Expense recorded',
        description: res.warning?.message,
      })
      await invalidateExpenseRelatedCaches(queryClient)
      router.push('/dashboard/admin/expense')
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="rounded-xl border-slate-200" asChild>
          <Link href="/dashboard/admin/expense" aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-orange-100 p-2">
            <Receipt className="h-5 w-5 text-orange-800" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">
              {isEditing ? 'Edit expense' : 'New expense'}
            </h1>
            <p className="text-sm text-slate-600">
              {isEditing ? 'Update amount, category, or branch allocation.' : 'Log a cost for your company.'}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-lg backdrop-blur-sm md:p-8">
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="exp-title" required>
                Title
              </Label>
              <Input
                id="exp-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. January rent"
                className="rounded-xl"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="exp-amount" required>
                Amount
              </Label>
              <Input
                id="exp-amount"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="rounded-xl font-mono tabular-nums"
                required
              />
            </div>
            <div className="space-y-2">
              <Label required>Category</Label>
              <SearchableSelect
                value={categoryId}
                onValueChange={setCategoryId}
                placeholder="Select category"
                searchPlaceholder="Search categories…"
                emptyText="No active categories — create one first."
                className="rounded-xl"
                options={activeCategories.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
              {!categoryId && activeCategories.length > 0 && (
                <p className="text-xs text-rose-600">Category is required.</p>
              )}
              {categoryId && !selectedCategoryExists && (
                <p className="text-xs text-rose-600">
                  The selected category is inactive or deleted. Please choose an active category.
                </p>
              )}
              {activeCategories.length === 0 && (
                <p className="text-xs text-slate-500">
                  Create categories from{' '}
                  <Link href="/dashboard/admin/expense?tab=categories" className="font-medium text-primary underline underline-offset-2">
                    Expense Categories
                  </Link>
                  .
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Paid from (Cash &amp; Bank, optional)</Label>
              <SearchableSelect
                value={accountId}
                onValueChange={setAccountId}
                placeholder="No account"
                searchPlaceholder="Search Cash & Bank…"
                emptyText="No Cash & Bank Accounts found."
                className="rounded-xl"
                options={[
                  { value: NONE_ACCOUNT, label: 'No account' },
                  ...accounts.map((a) => ({
                    value: a.id,
                    label: a.name,
                  })),
                ]}
              />
              <p className="text-xs text-slate-500">
                When set, the expense debits this account balance.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Company (optional)</Label>
              <SearchableSelect
                value={branchId}
                onValueChange={setBranchId}
                placeholder="Company-wide"
                searchPlaceholder="Search companies…"
                emptyText="No companies found."
                className="rounded-xl"
                options={[
                  { value: NONE_BRANCH, label: 'Company-wide (no company)' },
                  ...branches.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
              <p className="text-xs text-slate-500">
                Leave company-wide for costs that are not tied to a single location.
              </p>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="exp-desc">Notes (optional)</Label>
              <Textarea
                id="exp-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className="rounded-xl resize-none"
                placeholder="Invoice reference, vendor, period covered…"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-6">
            <Button
              type="submit"
              disabled={mutation.isPending || activeCategories.length === 0 || !selectedCategoryExists}
              className="rounded-full px-8 font-semibold"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : isEditing ? (
                'Save changes'
              ) : (
                'Save expense'
              )}
            </Button>
            <Button type="button" variant="outline" className="rounded-full" asChild>
              <Link href="/dashboard/admin/expense">Cancel</Link>
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
