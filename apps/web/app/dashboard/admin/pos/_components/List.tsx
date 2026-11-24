'use client'

import { Package, Store } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import Link from '@/lib/portal-link'
import { useRouter } from '@/lib/portal-nav'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PosTerminal } from './PosTerminal'
import { SalesTab } from './SalesTab'
import { TenantLedgerTab } from './TenantLedgerTab'
import { PageHeader, tabPanelMotion, underlineTabsList, underlineTabsTrigger } from '@/components/business-kit'

const TABS = {
  terminal: { title: 'New sale', blurb: 'Sell Shop Products to a Tenant, paid now or on their Shop Account.' },
  sales: { title: 'Sales', blurb: 'Every Shop sale, what was paid and what is still owed.' },
  ledger: { title: 'Shop Accounts', blurb: 'Tenants who bought on credit, and what each one owes.' },
} as const
type TabKey = keyof typeof TABS

/** The Shop: Sale screen, Sales list and Shop Accounts, as underline tabs. */
export function PosHub() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const tab = searchParams.get('tab')
  const activeTab: TabKey = tab === 'sales' ? 'sales' : tab === 'ledger' ? 'ledger' : 'terminal'

  const handleTabChange = (next: string) => {
    router.replace(next === 'terminal' ? '/dashboard/admin/pos' : `/dashboard/admin/pos?tab=${next}`, {
      scroll: false,
    })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Store />}
        breadcrumbs={[{ label: 'Shop' }, { label: TABS[activeTab].title }]}
        title={TABS[activeTab].title}
        description={<span className="hidden sm:inline">{TABS[activeTab].blurb}</span>}
        actions={
          <Button variant="outline" size="sm" className="border-slate-300 bg-white" asChild>
            <Link href="/dashboard/admin/pos/products">
              <Package /> Products
            </Link>
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-5">
        <TabsList className={underlineTabsList}>
          <TabsTrigger value="terminal" className={underlineTabsTrigger}>
            New sale
          </TabsTrigger>
          <TabsTrigger value="sales" className={underlineTabsTrigger}>
            Sales
          </TabsTrigger>
          <TabsTrigger value="ledger" className={underlineTabsTrigger}>
            Shop Accounts
          </TabsTrigger>
        </TabsList>
        {/* The Sale screen stays mounted so a half-built cart survives a look at Sales. */}
        <TabsContent value="terminal" forceMount className={cn('mt-0 data-[state=inactive]:hidden', tabPanelMotion)}>
          <PosTerminal active={activeTab === 'terminal'} />
        </TabsContent>
        <TabsContent value="sales" className={cn('mt-0', tabPanelMotion)}>
          <SalesTab />
        </TabsContent>
        <TabsContent value="ledger" className={cn('mt-0', tabPanelMotion)}>
          <TenantLedgerTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
