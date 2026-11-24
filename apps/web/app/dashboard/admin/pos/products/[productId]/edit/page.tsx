'use client'

import Link from '@/lib/portal-link'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import { ProductForm } from '../../_components/ProductForm'
import type { SaleProductDetail } from '../../_components/types'

export default function EditProductPage() {
  const params = useParams()
  const productId = params?.productId as string

  const { data: product, isLoading, error } = useQuery({
    queryKey: ['sale-product', productId],
    queryFn: async () => {
      const response = await apiFetch<SaleProductDetail>(
        `/api/v1/admin/pos/products/${productId}`,
      )
      if (!response.success) {
        throw new Error(formatApiError(response.error) || 'Failed to fetch product')
      }
      if (!response.data) throw new Error('Product not found')
      return response.data
    },
    enabled: !!productId,
  })

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-emerald-600" />
      </div>
    )
  }

  if (error || !product) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <AlertCircle className="mb-4 h-12 w-12 text-red-500" />
        <h2 className="text-lg font-semibold">Product not found</h2>
        <Button variant="outline" className="mt-5" asChild>
          <Link href="/dashboard/admin/pos/products">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to products
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <main className="min-h-screen bg-slate-50/60 [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans px-0 py-1 md:px-2 md:py-2">
      <div className="mx-auto max-w-3xl">
        <ProductForm
          productId={productId}
          initialData={product}
          baseUnitLocked={product.baseUnitLocked}
        />
      </div>
    </main>
  )
}
