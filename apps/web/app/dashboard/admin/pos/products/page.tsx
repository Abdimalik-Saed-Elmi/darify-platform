'use client'

import { ArrowDownLeft, Boxes, Plus, ShoppingCart } from 'lucide-react'
import Link from '@/lib/portal-link'
import { Button } from '@/components/ui/button'
import { PageHeader, ShopPage } from '@/components/business-kit'
import { ProductsTab } from './_components/ProductsTab'

export default function ProductsPage() {
  return (
    <ShopPage>
      <PageHeader
        icon={<Boxes />}
        breadcrumbs={[{ label: 'Shop', href: '/dashboard/admin/pos' }, { label: 'Products' }]}
        title="Products"
        description="What the Shop sells to Tenants, with stock on hand and selling prices."
        actions={
          <>
            <Button variant="outline" size="sm" className="flex-1 border-slate-300 bg-white sm:flex-none" asChild>
              <Link href="/dashboard/admin/pos">
                <ShoppingCart /> New sale
              </Link>
            </Button>
            <Button variant="outline" size="sm" className="flex-1 border-slate-300 bg-white sm:flex-none" asChild>
              <Link href="/dashboard/admin/pos/products/stock-in">
                <ArrowDownLeft /> Stock In
              </Link>
            </Button>
            <Button size="sm" className="flex-1 sm:flex-none" asChild>
              <Link href="/dashboard/admin/pos/products/new">
                <Plus /> New product
              </Link>
            </Button>
          </>
        }
      />
      <ProductsTab />
    </ShopPage>
  )
}
