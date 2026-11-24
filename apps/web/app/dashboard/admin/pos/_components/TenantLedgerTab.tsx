'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, BookOpen, CreditCard, Crown, Search, Users, Wallet, CalendarClock } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useRouter } from '@/lib/portal-nav'
import { tenantDisplayName, tenantDisplayPhone } from '@/lib/tenant-display'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { PosLedgerSummary } from './types'
import { useSalesThisMonth, useShopAccount, useShopAccounts } from './shop-data'
import { ReceivePaymentDialog, type ReceivePaymentTarget } from './ReceivePaymentDialog'
import { ShopAccountPanel, ShopAccountSubtitle } from './TenantLedgerDetailView'
import {
  DetailDialog,
  EmptyState,
  KpiCard,
  KpiGrid,
  SearchField,
  Segmented,
  SkeletonBar,
  money,
  num,
  surface,
  td,
  tfootRow,
  th,
} from '@/components/business-kit'

type Scope = 'owing' | 'all'

/** Shop Accounts: everyone who owes (or every buyer), Receive payment, a detail dialog per Tenant (?account=). */
export function TenantLedgerTab() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const openTenantId = searchParams.get('account')

  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [scope, setScope] = useState<Scope>('owing')
  const [paying, setPaying] = useState<ReceivePaymentTarget | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(t)
  }, [searchTerm])

  const queryParams = useMemo(() => {
    const p = new URLSearchParams()
    if (debouncedSearch) p.set('search', debouncedSearch)
    if (scope === 'owing') p.set('hasBalance', 'true')
    return p.toString()
  }, [debouncedSearch, scope])

  const { data: rows = [], isLoading, isFetching, isPlaceholderData, error } = useShopAccounts(queryParams)
  const owingAll = useShopAccounts('hasBalance=true')
  const month = useSalesThisMonth()

  const owing = owingAll.data ?? []
  const totalOwed = owing.reduce((s, r) => s + r.outstandingBalance, 0)
  const largest = owing.reduce<PosLedgerSummary | null>(
    (m, r) => (!m || r.outstandingBalance > m.outstandingBalance ? r : m),
    null,
  )
  const sorted = useMemo(
    () => [...rows].sort((a, b) => b.outstandingBalance - a.outstandingBalance),
    [rows],
  )

  const openAccount = (id: string | null) => {
    const p = new URLSearchParams(searchParams.toString())
    p.set('tab', 'ledger')
    if (id) p.set('account', id)
    else p.delete('account')
    router.replace(`/dashboard/admin/pos?${p.toString()}`, { scroll: false })
  }

  const receive = (r: PosLedgerSummary) =>
    setPaying({ tenantId: r.tenant.id, tenantName: tenantDisplayName(r.tenant), owed: r.outstandingBalance })

  const filtered = !!debouncedSearch

  return (
    <div className="space-y-4">
      <KpiGrid>
        <KpiCard
          label="Owed to the Shop"
          icon={<Wallet />}
          value={money(totalOwed)}
          tone={totalOwed > 0 ? 'amber' : undefined}
          sub="across all Shop Accounts"
          loading={owingAll.isLoading}
        />
        <KpiCard
          label="Tenants owing"
          icon={<Users />}
          value={owing.length}
          sub={owing.length ? 'with a balance above zero' : 'everyone is paid up'}
          loading={owingAll.isLoading}
          active={scope === 'owing'}
          onClick={() => setScope('owing')}
        />
        <KpiCard
          label="Put on account this month"
          icon={<CalendarClock />}
          value={money(month.owed)}
          sub={`from ${month.count} sale${month.count === 1 ? '' : 's'} this month`}
          loading={month.loading}
        />
        <KpiCard
          label="Largest balance"
          icon={<Crown />}
          value={largest ? money(largest.outstandingBalance) : '—'}
          sub={largest ? tenantDisplayName(largest.tenant) : undefined}
          loading={owingAll.isLoading}
          onClick={largest ? () => openAccount(largest.tenant.id) : undefined}
        />
      </KpiGrid>

      <section className={cn(surface, 'overflow-hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
          <SearchField
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search Tenant name, phone, email"
            className="sm:w-64"
          />
          <Segmented<Scope>
            ariaLabel="Show"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'owing', label: 'Owing' },
              { value: 'all', label: 'Everyone who bought' },
            ]}
          />
        </div>

        {error ? (
          <EmptyState
            icon={<AlertCircle />}
            title="Could not load Shop Accounts"
            body={error instanceof Error ? error.message : 'Unexpected error'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Tenant</th>
                  <th className={cn(th, 'hidden text-right md:table-cell')}>Sales</th>
                  <th className={cn(th, 'hidden text-right md:table-cell')}>Bought</th>
                  <th className={cn(th, 'hidden text-right sm:table-cell')}>Paid back</th>
                  <th className={cn(th, 'text-right')}>Owes</th>
                  <th className="w-px" />
                </tr>
              </thead>
              {isLoading ? (
                <TableSkeleton />
              ) : (
                <tbody
                  className={cn(
                    'divide-y divide-slate-100 transition-opacity duration-150',
                    isFetching && isPlaceholderData && 'opacity-60',
                  )}
                >
                  {sorted.map((r) => (
                    <AccountRow key={r.tenant.id} row={r} onOpen={() => openAccount(r.tenant.id)} onReceive={() => receive(r)} />
                  ))}
                </tbody>
              )}
              {!isLoading && sorted.length > 0 ? (
                <tfoot>
                  <tr className={tfootRow}>
                    <td className={td}>
                      {sorted.length} Tenant{sorted.length === 1 ? '' : 's'}
                    </td>
                    <td className="hidden md:table-cell" />
                    <td className="hidden md:table-cell" />
                    <td className="hidden sm:table-cell" />
                    <td className={cn(td, num, 'text-amber-700')}>
                      {money(sorted.reduce((s, r) => s + r.outstandingBalance, 0))}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!isLoading && sorted.length === 0 ? (
              filtered ? (
                <EmptyState icon={<Search />} title="No Shop Accounts match" body="Try another name, phone or email." />
              ) : scope === 'owing' ? (
                <EmptyState
                  icon={<BookOpen />}
                  title="Nobody owes the Shop"
                  body="Sales put on a Shop Account, or part paid, show up here until they are paid back."
                  action={
                    <Button variant="outline" size="sm" className="border-slate-300" onClick={() => setScope('all')}>
                      Show everyone who bought
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={<BookOpen />} title="No Shop Accounts yet" body="A Tenant gets one with their first sale." />
              )
            ) : null}
          </div>
        )}
      </section>

      <ShopAccountDialog tenantId={openTenantId} onClose={() => openAccount(null)} />
      <ReceivePaymentDialog target={paying} onClose={() => setPaying(null)} />
    </div>
  )
}

function AccountRow({ row, onOpen, onReceive }: { row: PosLedgerSummary; onOpen: () => void; onReceive: () => void }) {
  const owes = row.outstandingBalance > 0
  const phone = tenantDisplayPhone(row.tenant)
  return (
    <tr
      className="group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:bg-orange-50/40 focus-visible:outline-none"
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      aria-label={`Open ${tenantDisplayName(row.tenant)}'s Shop Account`}
    >
      <td className={cn(td, 'max-w-[16rem]')}>
        <div className="truncate font-medium text-slate-900">{tenantDisplayName(row.tenant)}</div>
        <div className="truncate text-[11px] text-slate-500">
          {phone ?? row.tenant.contactEmail ?? '—'}
          <span className="md:hidden">
            {' '}
            · {row.saleCount} sale{row.saleCount === 1 ? '' : 's'}
          </span>
        </div>
      </td>
      <td className={cn(td, num, 'hidden text-slate-600 md:table-cell')}>{row.saleCount}</td>
      <td className={cn(td, num, 'hidden text-slate-700 md:table-cell')}>{money(row.totalSales)}</td>
      <td className={cn(td, num, 'hidden text-emerald-700 sm:table-cell')}>{money(row.totalPayments)}</td>
      <td className={cn(td, num, 'whitespace-nowrap font-semibold', owes ? 'text-amber-700' : 'text-slate-400')}>
        {money(row.outstandingBalance)}
      </td>
      <td className="pr-3 text-right" onClick={(e) => e.stopPropagation()}>
        {owes ? (
          <Button
            size="sm"
            variant="outline"
            className="h-8 whitespace-nowrap border-slate-300 bg-white"
            onClick={onReceive}
            aria-label={`Receive payment from ${tenantDisplayName(row.tenant)}`}
          >
            <CreditCard /> <span className="hidden sm:inline">Receive payment</span>
          </Button>
        ) : null}
      </td>
    </tr>
  )
}

function ShopAccountDialog({ tenantId, onClose }: { tenantId: string | null; onClose: () => void }) {
  const [shownId, setShownId] = useState<string | null>(tenantId)
  useEffect(() => {
    if (tenantId) setShownId(tenantId)
  }, [tenantId])
  const { data: ledger, error } = useShopAccount(shownId)
  const ready = !!ledger && ledger.tenant.id === shownId

  return (
    <DetailDialog
      open={!!tenantId}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      a11yTitle={ready ? `${tenantDisplayName(ledger.tenant)} Shop Account` : 'Shop Account'}
      loading={!ready && !error}
      error={error}
      size="lg"
      eyebrow={<span className="text-xs font-medium text-slate-500">Shop Account</span>}
      title={ready ? tenantDisplayName(ledger.tenant) : undefined}
      subtitle={ready ? <ShopAccountSubtitle ledger={ledger} /> : undefined}
    >
      {ready ? <ShopAccountPanel ledger={ledger} /> : null}
    </DetailDialog>
  )
}

function TableSkeleton() {
  return (
    <tbody className="divide-y divide-slate-100" aria-busy>
      {Array.from({ length: 6 }).map((_, i) => (
        <tr key={i}>
          <td className={td}>
            <SkeletonBar className="h-4 w-36" />
            <SkeletonBar className="mt-1.5 h-3 w-24" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-6" />
          </td>
          <td className={cn(td, 'hidden md:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={cn(td, 'hidden sm:table-cell')}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className={td}>
            <SkeletonBar className="ml-auto h-4 w-16" />
          </td>
          <td className="pr-3">
            <SkeletonBar className="ml-auto h-8 w-8 sm:w-32" />
          </td>
        </tr>
      ))}
    </tbody>
  )
}
