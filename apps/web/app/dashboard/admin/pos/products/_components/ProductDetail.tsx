'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, Lock, Pencil, Trash2 } from 'lucide-react'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidateSaleProductRelatedCaches } from '@/lib/admin-query-invalidation'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { StockBatchesSection } from '@/app/dashboard/admin/inventory/_components/StockBatchesSection'
import { StockHistorySection } from '@/app/dashboard/admin/inventory/_components/StockHistorySection'
import { StockStatusBadges } from '@/app/dashboard/admin/inventory/_components/StockStatusBadges'
import { useShopPermissions } from '../../_components/shop-permissions'
import {
  Card,
  DetailDialog,
  PageHeader,
  StatusPill,
  alertSurface,
  money,
  qty,
  stickyTabsList,
  tabPanelMotion,
  underlineTabsTrigger,
  unitCost,
} from '@/components/business-kit'
import { useShopProduct } from './product-data'
import type { SaleProductDetail } from './types'

/** "Category · sold per unit · bought by …" line under a product name. */
export function productMeta(product: SaleProductDetail) {
  const unitName = product.baseUnit?.name ?? product.unitOfMeasure
  return `${product.category.name} · sold per ${unitName}${
    product.buyingUnit && product.buyingUnitSize
      ? ` · bought by the ${product.buyingUnit.name} of ${qty(product.buyingUnitSize)}`
      : ''
  }`
}

/** Stock badges plus Inactive, for headers. */
export function ProductBadges({ product }: { product: SaleProductDetail }) {
  return (
    <>
      <StockStatusBadges status={product.stockStatus} />
      {!product.isActive ? <StatusPill tone="neutral">Inactive</StatusPill> : null}
    </>
  )
}

/** Figures, actions and Batches / History for one Shop Product (detail dialog and full page). */
export function ProductDetailPanel({ product, onDeleted }: { product: SaleProductDetail; onDeleted?: () => void }) {
  const { canSeeCost } = useShopPermissions()
  const [deleting, setDeleting] = useState(false)
  const unitName = product.baseUnit?.name ?? product.unitOfMeasure
  const level = product.stockStatus?.level
  const stock = product.stock
  const knownQty = stock ? stock.quantityOnHand - stock.costMissingQuantity : 0
  const avg = stock && knownQty > 0 ? stock.value / knownQty : null
  const margin = avg != null ? product.sellingPrice - avg : null
  const marginPct = margin != null && product.sellingPrice > 0 ? (margin / product.sellingPrice) * 100 : null
  const pad = 'px-5 sm:px-6'

  return (
    <div>
      <div className={cn('space-y-4 pb-4 pt-5', pad)}>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild>
            <Link href={`/dashboard/admin/pos/products/stock-in?productId=${product.id}`}>
              <ArrowDownLeft /> Stock In
            </Link>
          </Button>
          <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
            <Link href={`/dashboard/admin/pos/products/${product.id}/edit`}>
              <Pencil /> Edit
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            onClick={() => setDeleting(true)}
          >
            <Trash2 /> Delete
          </Button>
        </div>

        <div className={cn('grid grid-cols-2 gap-3', canSeeCost ? 'sm:grid-cols-4' : 'sm:grid-cols-3')}>
          <Figure
            label="On hand"
            value={`${qty(product.quantityOnHand)} ${unitName}`}
            tone={level === 'OUT' ? 'rose' : level === 'LOW' ? 'amber' : undefined}
            sub={`min ${qty(product.minimumStockLevel)}`}
          />
          <Figure label="Selling price" value={money(product.sellingPrice)} sub={`per ${unitName}`} />
          {canSeeCost ? (
            <>
              <Figure
                label="Stock value"
                value={money(stock?.value ?? 0)}
                sub={stock?.costMissingQuantity ? `${qty(stock.costMissingQuantity)} with no cost` : 'at batch cost'}
                subTone={stock?.costMissingQuantity ? 'amber' : undefined}
              />
              <Figure
                label="Margin"
                value={margin != null ? money(margin) : '—'}
                tone={margin != null && margin < 0 ? 'rose' : 'emerald'}
                sub={avg != null ? `avg cost ${unitCost(avg)}${marginPct != null ? ` · ${Math.round(marginPct)}%` : ''}` : 'no cost yet'}
              />
            </>
          ) : (
            <Figure label="Retail value" value={money(product.quantityOnHand * product.sellingPrice)} sub="on hand × price" />
          )}
        </div>

        {product.notes ? (
          <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
            <span className="font-medium text-slate-700">Notes:</span> {product.notes}
          </p>
        ) : null}
      </div>

      {canSeeCost ? (
        <Tabs defaultValue="batches" className="gap-0">
          <TabsList className={stickyTabsList}>
            <TabsTrigger value="batches" className={underlineTabsTrigger}>
              Batches
            </TabsTrigger>
            <TabsTrigger value="history" className={underlineTabsTrigger}>
              History
            </TabsTrigger>
          </TabsList>
          <TabsContent value="batches" className={cn('mt-0 py-5', pad, tabPanelMotion)}>
            {stock ? (
              <StockBatchesSection itemId={product.id} kind="SHOP_PRODUCT" stock={stock} unitName={unitName} />
            ) : null}
          </TabsContent>
          <TabsContent value="history" className={cn('mt-0 py-5', pad, tabPanelMotion)}>
            <StockHistorySection itemId={product.id} kind="SHOP_PRODUCT" unitName={unitName} />
          </TabsContent>
        </Tabs>
      ) : (
        <p className={cn('flex items-center gap-2 border-t border-slate-100 py-6 text-sm text-slate-500', pad)}>
          <Lock className="h-4 w-4" /> Batches and history show cost, so only admins and Building Managers see them.
        </p>
      )}

      <DeleteProductDialog
        product={product}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={onDeleted}
      />
    </div>
  )
}

function Figure({
  label,
  value,
  sub,
  tone,
  subTone,
}: {
  label: string
  value: string
  sub?: string
  tone?: 'amber' | 'rose' | 'emerald'
  subTone?: 'amber'
}) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 truncate text-lg font-semibold leading-6 tabular-nums text-slate-900',
          tone === 'amber' && 'text-amber-700',
          tone === 'rose' && 'text-rose-700',
          tone === 'emerald' && 'text-emerald-700',
        )}
      >
        {value}
      </p>
      <p className={cn('mt-0.5 h-4 truncate text-[11px] text-slate-500', subTone === 'amber' && 'text-amber-700')}>{sub}</p>
    </div>
  )
}

export function DeleteProductDialog({
  product,
  open,
  onOpenChange,
  onDeleted,
}: {
  product: { id: string; name: string }
  open: boolean
  onOpenChange: (o: boolean) => void
  onDeleted?: () => void
}) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/pos/products/${product.id}`, { method: 'DELETE' })
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to delete')
    },
    onSuccess: async () => {
      adminToast({ title: 'Product deleted', description: product.name })
      onOpenChange(false)
      onDeleted?.()
      await invalidateSaleProductRelatedCaches(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  })
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className={cn(alertSurface, 'sm:max-w-md')}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {product.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It disappears from the Sale screen. Past sales keep their lines as they were sold.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="border-slate-300">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-rose-600 text-white hover:bg-rose-700"
            onClick={(e) => {
              e.preventDefault()
              mutation.mutate()
            }}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Centered detail dialog for one Shop Product on the Products page (?product=). */
export function ProductDetailDialog({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const [shownId, setShownId] = useState<string | null>(productId)
  useEffect(() => {
    if (productId) setShownId(productId)
  }, [productId])
  const { data: product, error } = useShopProduct(shownId)
  const ready = !!product && product.id === shownId

  return (
    <DetailDialog
      open={!!productId}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      a11yTitle={ready ? product.name : 'Shop Product'}
      loading={!ready && !error}
      error={error}
      size="xl"
      eyebrow={ready ? <ProductBadges product={product} /> : undefined}
      title={ready ? product.name : undefined}
      subtitle={ready ? productMeta(product) : undefined}
    >
      {ready ? <ProductDetailPanel product={product} onDeleted={onClose} /> : null}
    </DetailDialog>
  )
}

/** The full-page Shop Product (/pos/products/[productId]). */
export function ProductDetailView({ product }: { product: SaleProductDetail }) {
  const router = useRouter()
  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: 'Shop', href: '/dashboard/admin/pos' },
          { label: 'Products', href: '/dashboard/admin/pos/products' },
          { label: product.name },
        ]}
        title={product.name}
        meta={<ProductBadges product={product} />}
        description={productMeta(product)}
      />
      <Card className="overflow-hidden">
        <ProductDetailPanel product={product} onDeleted={() => router.push('/dashboard/admin/pos/products')} />
      </Card>
    </div>
  )
}
