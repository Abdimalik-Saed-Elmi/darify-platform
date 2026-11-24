'use client'

import { ArrowDownLeft, ArrowUpRight, Package, Plus } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useRouter } from '@/lib/portal-nav'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ItemsTab } from './ItemsTab'
import { CategoriesTab } from './CategoriesTab'
import { SupplyActionsProvider, useSupplyActions } from './SupplyActions'
import { PageHeader, tabPanelMotion, underlineTabsList, underlineTabsTrigger } from '@/components/business-kit'

export function InventoryHub() {
  return (
    <SupplyActionsProvider>
      <Hub />
    </SupplyActionsProvider>
  )
}

function Hub() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const activeTab = searchParams.get('tab') === 'categories' ? 'categories' : 'items'
  const { open } = useSupplyActions()

  const handleTabChange = (nextTab: string) => {
    router.replace(
      nextTab === 'categories' ? '/dashboard/admin/inventory?tab=categories' : '/dashboard/admin/inventory',
      { scroll: false },
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Package />}
        breadcrumbs={[{ label: 'Inventory' }, { label: 'Supplies' }]}
        title="Supplies"
        description="Stock the company keeps and uses up on repairs and running the buildings."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="flex-1 border-slate-300 bg-white sm:flex-none"
              onClick={() => open({ kind: 'use' })}
            >
              <ArrowUpRight /> Use
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1 border-slate-300 bg-white sm:flex-none"
              onClick={() => open({ kind: 'stock-in' })}
            >
              <ArrowDownLeft /> Stock In
            </Button>
            <Button size="sm" className="flex-1 sm:flex-none" onClick={() => open({ kind: 'new' })}>
              <Plus /> New item
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-5">
        <TabsList className={underlineTabsList}>
          <TabsTrigger value="items" className={underlineTabsTrigger}>
            Items
          </TabsTrigger>
          <TabsTrigger value="categories" className={underlineTabsTrigger}>
            Categories
          </TabsTrigger>
        </TabsList>
        <TabsContent value="items" className={cn('mt-0', tabPanelMotion)}>
          <ItemsTab />
        </TabsContent>
        <TabsContent value="categories" className={cn('mt-0', tabPanelMotion)}>
          <CategoriesTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
