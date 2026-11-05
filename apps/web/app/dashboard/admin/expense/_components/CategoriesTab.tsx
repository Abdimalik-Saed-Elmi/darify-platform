'use client'

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Pencil,
  Trash2,
  Tags,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateExpenseRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

interface ExpenseCategoryRow {
  id: string
  name: string
  description?: string | null
  isActive: boolean
  isDeleted: boolean
  expenseCount?: number
}

export function CategoriesTab() {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ExpenseCategoryRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ExpenseCategoryRow | null>(null)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isActive, setIsActive] = useState(true)

  const { data: categories = [], isLoading, error } = useQuery({
    queryKey: ['expense-categories', 'manage'],
    queryFn: async () => {
      const response = await apiFetch<ExpenseCategoryRow[]>(
        '/api/v1/admin/expenses/categories?includeInactive=true'
      )
      if (!response.success) throw new Error(response.error || 'Failed to load categories')
      return response.data || []
    },
    staleTime: 30_000,
  })

  const openCreate = () => {
    setEditing(null)
    setName('')
    setDescription('')
    setIsActive(true)
    setDialogOpen(true)
  }

  const openEdit = (row: ExpenseCategoryRow) => {
    setEditing(row)
    setName(row.name)
    setDescription(row.description || '')
    setIsActive(row.isActive)
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        ...(editing ? { isActive } : {}),
      }
      if (!payload.name) throw new Error('Name is required')

      if (editing) {
        const res = await apiFetch(`/api/v1/admin/expenses/categories/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        if (!res.success) throw new Error(res.error || 'Update failed')
        return res
      }
      const res = await apiFetch('/api/v1/admin/expenses/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: payload.name,
          description: payload.description,
        }),
      })
      if (!res.success) throw new Error(res.error || 'Create failed')
      return res
    },
    onSuccess: async () => {
      adminToast({
        title: editing ? 'Category updated' : 'Category created',
      })
      await invalidateExpenseRelatedCaches(queryClient)
      setDialogOpen(false)
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/v1/admin/expenses/categories/${id}`, { method: 'DELETE' })
      if (!res.success) throw new Error(res.error || 'Delete failed')
    },
    onSuccess: async () => {
      adminToast({ title: 'Category deleted' })
      await invalidateExpenseRelatedCaches(queryClient)
      setDeleteTarget(null)
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  if (error) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-white/90 p-8 shadow-lg">
        <div className="flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-6 w-6" />
          <h2 className="text-lg font-bold">Could not load categories</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          {error instanceof Error ? error.message : 'Error'}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white/80 p-6 shadow-sm backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Expense categories</h2>
          <p className="mt-1 text-sm text-slate-600">
            Group expenses (e.g. Rent, Utilities, Payroll). Every expense must use one category.
          </p>
        </div>
        <Button
          onClick={openCreate}
          className="h-11 shrink-0 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-6 font-semibold text-white shadow-lg shadow-amber-500/25"
        >
          <Plus className="mr-2 h-4 w-4" />
          New category
        </Button>
      </section>

      <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white/90 shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20">
            <Loader2 className="h-8 w-8 animate-spin text-orange-600" />
            <p className="text-sm text-slate-500">Loading categories…</p>
          </div>
        ) : categories.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
            <div className="rounded-2xl bg-orange-50 p-4">
              <Tags className="h-8 w-8 text-orange-600" />
            </div>
            <h3 className="font-semibold text-slate-900">No categories yet</h3>
            <p className="max-w-sm text-sm text-slate-600">
              Create a category (e.g. &quot;rent&quot;, &quot;Utilities&quot;) before logging expenses.
            </p>
            <Button onClick={openCreate} className="mt-1 rounded-full">
              <Plus className="mr-2 h-4 w-4" />
              Create category
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Expenses</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((row) => (
                  <tr
                    key={row.id}
                    className={cn(
                      'transition-colors hover:bg-orange-50/40',
                      row.isDeleted && 'opacity-50'
                    )}
                  >
                    <td className="px-5 py-4">
                      <div className="font-semibold text-slate-900">{row.name}</div>
                      {row.description ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{row.description}</p>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      {!row.isActive ? (
                        <span className="text-xs font-medium text-slate-400">Inactive</span>
                      ) : row.isDeleted ? (
                        <span className="text-xs font-medium text-rose-600">Deleted</span>
                      ) : (
                        <span className="text-xs font-medium text-emerald-600">Active</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums text-slate-700">
                      {row.expenseCount ?? 0}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => openEdit(row)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-red-600 hover:bg-red-50 hover:text-red-700"
                          onClick={() => setDeleteTarget(row)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md rounded-2xl border-slate-200 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit category' : 'New category'}</DialogTitle>
            <DialogDescription>
              Use clear names so your team books expenses consistently.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cat-name">Name</Label>
              <Input
                id="cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. rent, Utilities"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cat-desc">Description (optional)</Label>
              <Textarea
                id="cat-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="rounded-xl resize-none"
                placeholder="Internal notes…"
              />
            </div>
            {editing ? (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Active</p>
                  <p className="text-xs text-slate-500">Inactive categories cannot be picked for new expenses</p>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            ) : null}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" className="rounded-xl" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              className="rounded-xl"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : editing ? (
                'Save changes'
              ) : (
                'Create'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? (
                <>
                  Remove <strong>{deleteTarget.name}</strong>? Only allowed if no expenses use it.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-red-600 hover:bg-red-700"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
