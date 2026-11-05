'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidateInventoryRelatedCaches } from '@/lib/admin-query-invalidation'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { InventoryItemForm } from './InventoryItemForm'
import { InventoryStockInForm } from './InventoryStockInForm'
import { RecordUsageForm } from './RecordUsageForm'
import { useAllSupplies, useSupply } from './inventory-data'
import { FormDialogContent, alertSurface, qty, SkeletonBar } from '@/components/business-kit'

/*
 * One place that owns the Supplies dialogs (New item, Edit, Stock In, Use,
 * Delete) so the header, the table's row menu and the item dialog all open the
 * same ones. Each dialog wraps the existing form in its `embedded` mode; the
 * standalone pages (/inventory/new, /stock-in, /usage, /[id]/usage) still work.
 */

export type SupplyAction =
  | { kind: 'new' }
  | { kind: 'edit'; itemId: string }
  | { kind: 'stock-in'; itemId?: string }
  | { kind: 'use'; itemId?: string }
  | { kind: 'delete'; itemId: string; name: string }

export type DrawerTab = 'batches' | 'history' | 'repairs'

interface SupplyActionsValue {
  open: (action: SupplyAction) => void
  /** Open the item detail dialog (on the list page). */
  view: (itemId: string, tab?: DrawerTab) => void
  closeView: () => void
  viewing: { itemId: string; tab: DrawerTab } | null
  setViewTab: (tab: DrawerTab) => void
}

const SupplyActionsContext = createContext<SupplyActionsValue | null>(null)

export function useSupplyActions(): SupplyActionsValue {
  const ctx = useContext(SupplyActionsContext)
  if (!ctx) throw new Error('useSupplyActions must be used inside <SupplyActionsProvider>')
  return ctx
}

/** Keep `?item=<id>` in the address bar so the detail dialog can be linked to and survives a reload. */
function writeItemParam(itemId: string | null) {
  const url = new URL(window.location.href)
  if (itemId) url.searchParams.set('item', itemId)
  else url.searchParams.delete('item')
  window.history.replaceState(window.history.state, '', url.toString())
}

export function SupplyActionsProvider({
  children,
  onDeleted,
}: {
  children: ReactNode
  /** Called after a delete (e.g. leave the full item page). */
  onDeleted?: () => void
}) {
  const [action, setAction] = useState<SupplyAction | null>(null)
  const [viewing, setViewing] = useState<{ itemId: string; tab: DrawerTab } | null>(null)

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('item')
    if (fromUrl) setViewing({ itemId: fromUrl, tab: 'batches' })
  }, [])

  const view = useCallback((itemId: string, tab: DrawerTab = 'batches') => {
    setViewing({ itemId, tab })
    writeItemParam(itemId)
  }, [])
  const closeView = useCallback(() => {
    setViewing(null)
    writeItemParam(null)
  }, [])
  const setViewTab = useCallback(
    (tab: DrawerTab) => setViewing((v) => (v ? { ...v, tab } : v)),
    [],
  )

  const value = useMemo(
    () => ({ open: setAction, view, closeView, viewing, setViewTab }),
    [view, closeView, viewing, setViewTab],
  )
  const close = () => setAction(null)

  return (
    <SupplyActionsContext.Provider value={value}>
      {children}

      <ActionDialog
        open={action?.kind === 'new'}
        onClose={close}
        title="New Supply"
        description="Something the company keeps in stock and uses up, with its opening stock and cost."
      >
        <InventoryItemForm embedded onDone={close} />
      </ActionDialog>

      <ActionDialog
        open={action?.kind === 'edit'}
        onClose={close}
        title="Edit Supply"
        description="Name, category, units and thresholds. Stock changes only through Stock In, use or a Stock Adjustment."
      >
        {action?.kind === 'edit' ? <EditBody itemId={action.itemId} onDone={close} /> : null}
      </ActionDialog>

      <ActionDialog
        open={action?.kind === 'stock-in'}
        onClose={close}
        title="Stock In"
        description="A new Stock Batch, paid now from a Cash & Bank Account."
      >
        {action?.kind === 'stock-in' ? (
          <InventoryStockInForm
            key={action.itemId ?? 'any'}
            embedded
            defaultItemId={action.itemId}
            onDone={close}
          />
        ) : null}
      </ActionDialog>

      <ActionDialog
        open={action?.kind === 'use'}
        onClose={close}
        title="Use stock"
        description="Taken oldest batch first unless you pick one; the cost is what those batches cost."
      >
        {action?.kind === 'use' ? <UseBody initialItemId={action.itemId} onDone={close} /> : null}
      </ActionDialog>

      <DeleteDialog
        target={action?.kind === 'delete' ? action : null}
        onClose={close}
        onDeleted={() => {
          if (viewing && action?.kind === 'delete' && viewing.itemId === action.itemId) closeView()
          onDeleted?.()
        }}
      />
    </SupplyActionsContext.Provider>
  )
}

function ActionDialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogContent className="sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="text-lg font-semibold text-slate-900">{title}</DialogTitle>
          <DialogDescription className="text-sm text-slate-500">{description}</DialogDescription>
        </DialogHeader>
        {children}
      </FormDialogContent>
    </Dialog>
  )
}

function FormSkeleton() {
  return (
    <div className="grid gap-5 md:grid-cols-2" aria-busy>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className={i === 0 ? 'space-y-2 md:col-span-2' : 'space-y-2'}>
          <SkeletonBar className="h-3.5 w-24" />
          <SkeletonBar className="h-9 w-full" />
        </div>
      ))}
    </div>
  )
}

function EditBody({ itemId, onDone }: { itemId: string; onDone: () => void }) {
  const { data: item, error } = useSupply(itemId)
  if (error) return <p className="text-sm text-rose-700">{(error as Error).message}</p>
  if (!item) return <FormSkeleton />
  return (
    <InventoryItemForm
      embedded
      onDone={onDone}
      itemId={item.id}
      baseUnitLocked={item.baseUnitLocked}
      initialData={{
        name: item.name,
        minimumStockLevel: item.minimumStockLevel,
        location: item.location,
        notes: item.notes,
        categoryId: item.categoryId,
        category: item.category,
        baseUnitId: item.baseUnitId,
        buyingUnitId: item.buyingUnitId,
        buyingUnitSize: item.buyingUnitSize,
      }}
    />
  )
}

/** Use: pick a Supply with stock (unless one was given), then the usage form. */
function UseBody({ initialItemId, onDone }: { initialItemId?: string; onDone: () => void }) {
  const [itemId, setItemId] = useState(initialItemId ?? '')
  const { data: list, isLoading: listLoading } = useAllSupplies()
  const withStock = (list?.items ?? []).filter((i) => i.isActive && i.quantityOnHand > 0)
  const { data: item, error } = useSupply(itemId || null)

  return (
    <div className="space-y-5">
      {!initialItemId ? (
        <div className="space-y-2">
          <Label required>Supply</Label>
          <SearchableSelect
            value={itemId}
            onValueChange={setItemId}
            placeholder={listLoading ? 'Loading…' : 'Choose a Supply with stock'}
            searchPlaceholder="Search Supplies…"
            emptyText="No Supplies with stock."
            disabled={listLoading}
            options={withStock.map((i) => ({
              value: i.id,
              label: `${i.name} — ${qty(i.quantityOnHand)} ${i.baseUnit?.name ?? ''} on hand`,
            }))}
          />
        </div>
      ) : null}
      {!itemId ? null : error ? (
        <p className="text-sm text-rose-700">{(error as Error).message}</p>
      ) : !item ? (
        <FormSkeleton />
      ) : (
        <div className="animate-in fade-in-0 duration-200">
          {initialItemId ? (
            <p className="mb-4 text-sm text-slate-600">
              <span className="font-medium text-slate-900">{item.name}</span> ·{' '}
              {qty(item.quantityOnHand)} {item.baseUnit?.name ?? ''} available
            </p>
          ) : null}
          <RecordUsageForm key={item.id} item={item} embedded onDone={onDone} />
        </div>
      )}
    </div>
  )
}

function DeleteDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: { itemId: string; name: string } | null
  onClose: () => void
  onDeleted: () => void
}) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: async (itemId: string) => {
      const res = await apiFetch(`/api/v1/admin/inventory/items/${itemId}`, { method: 'DELETE' })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to delete')
    },
    onSuccess: async () => {
      adminToast({ title: 'Supply removed' })
      onClose()
      onDeleted()
      await invalidateInventoryRelatedCaches(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Error', description: e.message, variant: 'destructive' }),
  })

  return (
    <AlertDialog open={!!target} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <AlertDialogContent className={alertSurface}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this Supply?</AlertDialogTitle>
          <AlertDialogDescription>
            Remove <strong>{target?.name}</strong>? Its history stays in the records, but it will no
            longer appear in lists.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-rose-600 hover:bg-rose-700"
            disabled={mutation.isPending}
            onClick={(e) => {
              e.preventDefault()
              if (target) mutation.mutate(target.itemId)
            }}
          >
            {mutation.isPending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
