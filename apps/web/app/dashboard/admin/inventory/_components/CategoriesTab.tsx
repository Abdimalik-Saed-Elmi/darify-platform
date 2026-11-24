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
import { invalidateInventoryRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Card,
  EmptyState,
  ErrorState,
  FormDialogContent,
  SkeletonRows,
  StatusPill,
  TableShell,
  alertSurface,
  num,
  sectionTitleCls,
  td,
  th,
  tr,
} from '@/components/business-kit'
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
import type { InventoryCategoryRow } from './types'

export function CategoriesTab() {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<InventoryCategoryRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<InventoryCategoryRow | null>(null)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isActive, setIsActive] = useState(true)

  const { data: categories = [], isLoading, error } = useQuery({
    queryKey: ['inventory-categories', 'manage'],
    queryFn: async () => {
      const response = await apiFetch<InventoryCategoryRow[]>(
        '/api/v1/admin/inventory/categories?includeInactive=true',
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

  const openEdit = (row: InventoryCategoryRow) => {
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
        const res = await apiFetch(`/api/v1/admin/inventory/categories/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        if (!res.success) throw new Error(res.error || 'Update failed')
        return res
      }
      const res = await apiFetch('/api/v1/admin/inventory/categories', {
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
      await invalidateInventoryRelatedCaches(queryClient)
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
      const res = await apiFetch(`/api/v1/admin/inventory/categories/${id}`, {
        method: 'DELETE',
      })
      if (!res.success) throw new Error(res.error || 'Delete failed')
    },
    onSuccess: async () => {
      adminToast({ title: 'Category deleted' })
      await invalidateInventoryRelatedCaches(queryClient)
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
      <Card>
        <ErrorState message={error instanceof Error ? `Could not load categories: ${error.message}` : 'Could not load categories'} />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className={sectionTitleCls}>Categories</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Group items (e.g. Building Materials, Electrical, Plumbing).
          </p>
        </div>
        <Button onClick={openCreate} size="sm" className="shrink-0">
          <Plus className="h-4 w-4" />
          New category
        </Button>
      </section>

      <TableShell>
        {isLoading ? (
          <table className="w-full min-w-[560px] text-sm">
            <tbody aria-busy>
              <SkeletonRows rows={5} cols={4} widths={['w-40', 'w-14', 'w-8 ml-auto', 'w-16 ml-auto']} />
            </tbody>
          </table>
        ) : categories.length === 0 ? (
          <EmptyState
            icon={<Tags />}
            title="No categories yet"
            body="Create a category before adding inventory items."
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Create category
              </Button>
            }
          />
        ) : (
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Status</th>
                <th className={cn(th, 'text-right')}>Items</th>
                <th className={cn(th, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((row) => (
                <tr key={row.id} className={cn(tr, 'group', row.isDeleted && 'opacity-50')}>
                  <td className={td}>
                    <div className="font-medium text-slate-900">{row.name}</div>
                    {row.description ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{row.description}</p>
                    ) : null}
                  </td>
                  <td className={td}>
                    {!row.isActive ? (
                      <StatusPill tone="neutral">Inactive</StatusPill>
                    ) : row.isDeleted ? (
                      <StatusPill tone="danger">Deleted</StatusPill>
                    ) : (
                      <StatusPill tone="success">Active</StatusPill>
                    )}
                  </td>
                  <td className={cn(td, num)}>{row.itemCount ?? 0}</td>
                  <td className={cn(td, 'text-right')}>
                    <div className="flex justify-end gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-500 hover:text-slate-900"
                        onClick={() => openEdit(row)}
                        aria-label={`Edit ${row.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => setDeleteTarget(row)}
                        aria-label={`Delete ${row.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableShell>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <FormDialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit category' : 'New category'}</DialogTitle>
            <DialogDescription>
              Use clear names so your team categorizes inventory consistently.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="inv-cat-name">Name</Label>
              <Input
                id="inv-cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Building Materials"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inv-cat-desc">Description (optional)</Label>
              <Textarea
                id="inv-cat-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="resize-none rounded-xl"
                placeholder="Internal notes…"
              />
            </div>
            {editing ? (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Active</p>
                  <p className="text-xs text-slate-500">
                    Inactive categories cannot be picked for new items
                  </p>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            ) : null}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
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
        </FormDialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent className={alertSurface}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? (
                <>
                  Remove <strong>{deleteTarget.name}</strong>? Only allowed if no items use it.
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
