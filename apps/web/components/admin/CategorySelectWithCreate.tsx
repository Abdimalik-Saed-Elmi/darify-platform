'use client'

import { useState } from 'react'
import { Plus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { adminToast } from '@/lib/admin-toast'
import { cn } from '@/lib/utils'

export interface CategorySelectOption {
  id: string
  name: string
  isActive?: boolean
  isDeleted?: boolean
}

interface CategorySelectWithCreateProps {
  value: string
  onValueChange: (value: string) => void
  categories: CategorySelectOption[]
  createCategory: (data: {
    name: string
    description?: string | null
  }) => Promise<{ id: string; name?: string }>
  onCategoryCreated?: (category: { id: string; name: string }) => void | Promise<void>
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  dialogTitle?: string
  dialogDescription?: string
  showDescription?: boolean
  namePlaceholder?: string
  descriptionPlaceholder?: string
  className?: string
  selectClassName?: string
}

export function CategorySelectWithCreate({
  value,
  onValueChange,
  categories,
  createCategory,
  onCategoryCreated,
  placeholder = 'Select category',
  searchPlaceholder = 'Search categories…',
  emptyText = 'No categories yet — create one with +.',
  dialogTitle = 'New category',
  dialogDescription = 'Add a category to organize items consistently.',
  showDescription = true,
  namePlaceholder = 'e.g. Beverages',
  descriptionPlaceholder = 'Optional notes…',
  className,
  selectClassName,
}: CategorySelectWithCreateProps) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  const activeCategories = categories.filter((c) => !c.isDeleted && c.isActive !== false)

  const openCreate = () => {
    setName('')
    setDescription('')
    setDialogOpen(true)
  }

  const handleCreate = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      adminToast({
        title: 'Name required',
        description: 'Enter a category name.',
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      const created = await createCategory({
        name: trimmedName,
        description: description.trim() || null,
      })
      await onCategoryCreated?.({
        id: created.id,
        name: created.name ?? trimmedName,
      })
      onValueChange(created.id)
      adminToast({ title: 'Category created' })
      setDialogOpen(false)
    } catch (e) {
      adminToast({
        title: 'Error',
        description: e instanceof Error ? e.message : 'Failed to create category',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className={cn('flex gap-2', className)}>
        <SearchableSelect
          value={value}
          onValueChange={onValueChange}
          placeholder={placeholder}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
          className={cn('flex-1 rounded-xl', selectClassName)}
          options={activeCategories.map((c) => ({
            value: c.id,
            label: c.name,
          }))}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10 shrink-0 rounded-xl border-slate-200"
          onClick={openCreate}
          aria-label="Create category"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md rounded-2xl border-slate-200 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cat-create-name" required>
                Name
              </Label>
              <Input
                id="cat-create-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={namePlaceholder}
                className="rounded-xl"
                autoFocus
              />
            </div>
            {showDescription ? (
              <div className="space-y-2">
                <Label htmlFor="cat-create-desc">Description (optional)</Label>
                <Textarea
                  id="cat-create-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  className="resize-none rounded-xl"
                  placeholder={descriptionPlaceholder}
                />
              </div>
            ) : null}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              onClick={handleCreate}
              disabled={saving || !name.trim()}
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating…
                </>
              ) : (
                'Create'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
