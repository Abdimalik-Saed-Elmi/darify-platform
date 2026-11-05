'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, CircleDollarSign, Plus, Receipt, Truck, Wallet } from 'lucide-react'
import { useRouter } from '@/lib/portal-nav'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  BizTable,
  BusinessPage,
  EmptyState,
  ErrorState,
  FilterBar,
  KpiCard,
  KpiGrid,
  money,
  num,
  PageHeader,
  SearchField,
  Segmented,
  SkeletonRows,
  StatusPill,
  TableShell,
  td,
  th,
  tr,
} from '@/components/business-kit'
import { SupplierFormDialog } from './_components/SupplierDialogs'
import { fmtDay, useSupplierAccounts } from './_components/supplier-api'

type Filter = 'all' | 'owing' | 'overdue'

/**
 * Suppliers (admin): every business the Company buys from, with what it was
 * billed, what was paid and what is still owed (Owed to Suppliers' detail).
 */
export default function SuppliersPage() {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [showInactive, setShowInactive] = useState(false)
  const [adding, setAdding] = useState(false)
  const { data, isLoading, error } = useSupplierAccounts(showInactive)

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.rows ?? [])
      .filter((r) => (filter === 'owing' ? r.totals.outstanding > 0 : filter === 'overdue' ? r.totals.overdue > 0 : true))
      .filter((r) => !q || [r.name, r.phone, r.email].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => b.totals.outstanding - a.totals.outstanding || a.name.localeCompare(b.name))
  }, [data, search, filter])
  const s = data?.summary

  return (
    <BusinessPage>
      <PageHeader
        icon={<Truck />}
        breadcrumbs={[{ label: 'Financial' }, { label: 'Suppliers' }]}
        title="Suppliers"
        description="Who the Company buys from: their share Tenants still owe, what is payable to them, and what was paid out."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add Supplier
          </Button>
        }
      />

      <KpiGrid cols={4}>
        <KpiCard label="Payable to Suppliers" icon={<Wallet />} tone="brand" loading={isLoading} value={money(s?.outstanding)} sub={`${s?.owingSuppliers ?? 0} Supplier${s?.owingSuppliers === 1 ? '' : 's'} to pay`} />
        <KpiCard
          label="Overdue"
          icon={<AlertTriangle />}
          tone={s?.overdue ? 'rose' : undefined}
          loading={isLoading}
          value={money(s?.overdue)}
          sub="Past the due date"
        />
        <KpiCard label="Uncollected" icon={<Receipt />} loading={isLoading} value={money((data?.rows ?? []).reduce((t, r) => t + (r.totals.uncollected ?? 0), 0))} sub="Suppliers' share Tenants owe" />
        <KpiCard label="Paid out" icon={<CircleDollarSign />} tone="emerald" loading={isLoading} value={money(s?.paid)} sub="Payouts and bill payments" />
      </KpiGrid>

      <TableShell
        toolbar={
          <FilterBar
            actions={
              <label className="flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-slate-600">
                <Switch checked={showInactive} onCheckedChange={setShowInactive} aria-label="Show inactive Suppliers" />
                Show inactive
              </label>
            }
          >
            <SearchField value={search} onChange={setSearch} placeholder="Search name, phone or email…" />
            <Segmented
              value={filter}
              onChange={setFilter}
              ariaLabel="Filter Suppliers"
              options={[
                { value: 'all', label: 'All', count: data?.rows.length },
                { value: 'owing', label: 'Owing', count: data?.rows.filter((r) => r.totals.outstanding > 0).length },
                { value: 'overdue', label: 'Overdue', count: data?.rows.filter((r) => r.totals.overdue > 0).length },
              ]}
            />
          </FilterBar>
        }
        footer={data ? <span>{rows.length} of {data.rows.length} Suppliers</span> : undefined}
      >
        {error ? (
          <ErrorState message={error instanceof Error ? error.message : 'Could not load Suppliers'} />
        ) : (
          <BizTable className="min-w-[760px]">
            <thead>
              <tr>
                <th className={th}>Supplier</th>
                <th className={cn(th, 'text-right')}>Uncollected</th>
                <th className={cn(th, 'text-right')}>Paid out</th>
                <th className={cn(th, 'text-right')}>Payable</th>
                <th className={th}>Status</th>
                <th className={th}>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <SkeletonRows cols={6} />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<Truck />}
                      title={data?.rows.length ? 'No Supplier matches' : 'No Suppliers yet'}
                      body={data?.rows.length ? 'Try another search or filter.' : 'Add the businesses you buy from, then record their bills and payments.'}
                      action={
                        data?.rows.length ? undefined : (
                          <Button size="sm" onClick={() => setAdding(true)}>
                            <Plus className="h-4 w-4" /> Add Supplier
                          </Button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className={cn(tr, 'cursor-pointer')} onClick={() => router.push(`/dashboard/admin/suppliers/${r.id}`)}>
                    <td className={td}>
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">
                          {r.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{r.name}</p>
                          <p className="truncate text-xs text-slate-500">{[r.phone, r.email].filter(Boolean).join(' · ') || 'No contact details'}</p>
                        </div>
                      </div>
                    </td>
                    <td className={cn(td, num, (r.totals.uncollected ?? 0) > 0 ? 'text-amber-700' : 'text-slate-400')}>{money(r.totals.uncollected ?? 0)}</td>
                    <td className={cn(td, num, 'text-emerald-700')}>{money(r.totals.paid)}</td>
                    <td className={cn(td, num, r.totals.outstanding > 0 ? 'font-semibold text-slate-900' : 'text-slate-400')}>{money(r.totals.outstanding)}</td>
                    <td className={td}>
                      <span className="inline-flex flex-wrap gap-1">
                        {!r.isActive ? (
                          <StatusPill tone="neutral">Inactive</StatusPill>
                        ) : r.totals.overdue > 0 ? (
                          <StatusPill tone="danger">Overdue</StatusPill>
                        ) : r.totals.outstanding > 0 ? (
                          <StatusPill tone="warning">
                            {r.totals.openBills ? `${r.totals.openBills} open bill${r.totals.openBills === 1 ? '' : 's'}` : 'To pay'}
                          </StatusPill>
                        ) : (
                          <StatusPill tone="success">Settled</StatusPill>
                        )}
                      </span>
                    </td>
                    <td className={cn(td, 'text-slate-500')}>{r.lastActivity ? fmtDay(r.lastActivity) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </BizTable>
        )}
      </TableShell>

      <SupplierFormDialog
        open={adding}
        supplier={null}
        onClose={() => setAdding(false)}
        onSaved={(s) => router.push(`/dashboard/admin/suppliers/${s.id}`)}
      />
    </BusinessPage>
  )
}
