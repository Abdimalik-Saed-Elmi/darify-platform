'use client'

import Link from '@/lib/portal-link'
import { useParams } from 'next/navigation'
import { AlertCircle, ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TenantLedgerDetailView } from '../../_components/TenantLedgerDetailView'
import { useShopAccount } from '../../_components/shop-data'
import { DetailSkeleton, ShopPage, SkeletonBar, surface } from '@/components/business-kit'
import { cn } from '@/lib/utils'

export default function PosTenantLedgerPage() {
  const params = useParams()
  const tenantId = params?.tenantId as string
  const { data: ledger, isLoading, error } = useShopAccount(tenantId)

  return (
    <ShopPage>
      {isLoading ? (
        <div className="space-y-4" aria-busy>
          <SkeletonBar className="h-3.5 w-24" />
          <div className="space-y-1.5">
            <SkeletonBar className="h-7 w-52" />
            <SkeletonBar className="h-3.5 w-64" />
          </div>
          <div className={cn(surface, 'overflow-hidden')}>
            <DetailSkeleton />
          </div>
        </div>
      ) : error || !ledger ? (
        <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50">
            <AlertCircle className="h-6 w-6 text-rose-500" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Shop Account not found</h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            {error instanceof Error ? error.message : 'This Tenant has no Shop Account.'}
          </p>
          <Button variant="outline" className="mt-5 border-slate-300" asChild>
            <Link href="/dashboard/admin/pos?tab=ledger">
              <ChevronLeft className="h-4 w-4" /> Back to Shop Accounts
            </Link>
          </Button>
        </div>
      ) : (
        <div className="animate-in fade-in-0 duration-200">
          <TenantLedgerDetailView ledger={ledger} />
        </div>
      )}
    </ShopPage>
  )
}
