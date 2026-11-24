'use client'

import Link from '@/lib/portal-link'
import { useParams } from 'next/navigation'
import { AlertCircle, ChevronLeft } from 'lucide-react'
import { useRouter } from '@/lib/portal-nav'
import { Button } from '@/components/ui/button'
import { InventoryDetailView } from '../_components/InventoryDetailView'
import { SupplyActionsProvider } from '../_components/SupplyActions'
import { useSupply } from '../_components/inventory-data'
import { SkeletonBar } from '@/components/business-kit'

export default function InventoryItemDetailPage() {
  const params = useParams()
  const router = useRouter()
  const itemId = params?.itemId as string
  const { data: item, isLoading, error } = useSupply(itemId)

  return (
    <main className="min-h-screen bg-slate-50/60 [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans px-4 py-5 md:px-6 md:py-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        {isLoading ? (
          <DetailSkeleton />
        ) : error || !item ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50">
              <AlertCircle className="h-6 w-6 text-rose-500" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">Supply not found</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {error instanceof Error ? error.message : 'This Supply does not exist.'}
            </p>
            <Button variant="outline" className="mt-5" asChild>
              <Link href="/dashboard/admin/inventory">
                <ChevronLeft className="mr-1.5 h-4 w-4" />
                Back to Supplies
              </Link>
            </Button>
          </div>
        ) : (
          <SupplyActionsProvider onDeleted={() => router.push('/dashboard/admin/inventory')}>
            <div className="animate-in fade-in-0 duration-200">
              <InventoryDetailView item={item} />
            </div>
          </SupplyActionsProvider>
        )}
      </div>
    </main>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="space-y-2">
        <SkeletonBar className="h-3 w-32" />
        <SkeletonBar className="h-8 w-64" />
        <SkeletonBar className="h-3.5 w-48" />
      </div>
      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBar key={i} className="h-14 w-full" />
          ))}
        </div>
        <SkeletonBar className="h-8 w-72" />
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBar key={i} className="h-11 w-full" />
        ))}
      </div>
    </div>
  )
}
