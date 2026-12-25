'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle2,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  PackageOpen,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShoppingCart,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import Link from '@/lib/portal-link'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { formatApiError } from '@/lib/format-api-error'
import { invalidatePosRelatedCaches } from '@/lib/admin-query-invalidation'
import { useInBrowser } from '@/hooks/use-in-browser'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { PosSaleRow } from './types'
import { useShopPermissions } from './shop-permissions'
import { useShopCatalog, useShopSales } from './shop-data'
import { useSaleCart, type CatalogTile, type SaleCart } from './sale-cart'
import { SaleCartPanel } from './SaleCartPanel'
import { PrintReceiptButton, SaleReceipt } from './SaleReceipt'
import { DetailDialog, EmptyState, FormDialogContent, Kbd, SkeletonBar, money, qty, surface } from '@/components/business-kit'

/**
 * The Sale screen (ticket 01 decision: variant A classic POS — category chips
 * and product tiles on the left, cart and checkout on the right, a centered
 * full-screen cart dialog on phones — with variant B's keys: `/` search, arrows + Enter to add,
 * Ctrl+Enter to check out). Shows selling prices only, never cost.
 */
export function PosTerminal({ active = true }: { active?: boolean }) {
  const queryClient = useQueryClient()
  const { canDiscount } = useShopPermissions()
  const cart = useSaleCart({ canDiscount })

  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [hi, setHi] = useState(-1)
  const [mobileCart, setMobileCart] = useState(false)
  const [receipt, setReceipt] = useState<PosSaleRow | null>(null)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [focus, setFocus] = useState(false)
  // Remember the product view on this device.
  useEffect(() => {
    const saved = window.localStorage.getItem('pos-view')
    if (saved === 'list' || saved === 'grid') setView(saved)
  }, [])
  useEffect(() => window.localStorage.setItem('pos-view', view), [view])
  const searchRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  const { data: catalog = [], isLoading, error } = useShopCatalog()

  const allItems = useMemo<CatalogTile[]>(
    () => catalog.flatMap((c) => c.items.map((i) => ({ ...i, categoryName: c.name }))),
    [catalog],
  )
  const { syncStock } = cart
  useEffect(() => {
    if (catalog.length) syncStock(allItems)
  }, [allItems, catalog.length, syncStock])

  const term = search.trim().toLowerCase()
  const tiles = useMemo(
    () =>
      allItems.filter(
        (i) =>
          (category === 'all' || i.categoryId === category) &&
          (!term || i.name.toLowerCase().includes(term) || i.categoryName.toLowerCase().includes(term)),
      ),
    [allItems, category, term],
  )

  // The highlight follows the filter; searching highlights the first match.
  useEffect(() => {
    setHi(term && tiles.length ? 0 : -1)
  }, [term, category, tiles.length])

  const addTile = useCallback(
    (item: CatalogTile) => {
      if (!cart.add(item)) {
        adminToast({
          title: 'No more in stock',
          description: `All ${qty(item.quantityOnHand)} ${item.unitOfMeasure} of ${item.name} are in the cart.`,
          variant: 'destructive',
        })
      }
    },
    [cart],
  )

  const saleMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<PosSaleRow>('/api/v1/admin/pos/sales', {
        method: 'POST',
        body: JSON.stringify(cart.body()),
      })
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || 'Sale failed')
      return res.data
    },
    onSuccess: async (sale) => {
      setReceipt(sale)
      setMobileCart(false)
      cart.reset()
      setSearch('')
      adminToast({ title: 'Sale recorded', description: `${sale.saleNumber} · ${money(sale.grandTotal)}` })
      await invalidatePosRelatedCaches(queryClient)
    },
    onError: (e: Error) => adminToast({ title: 'Sale failed', description: e.message, variant: 'destructive' }),
  })

  const checkout = useCallback(() => {
    if (!cart.canCheckout || saleMutation.isPending) {
      if (cart.problems[0]) adminToast({ title: cart.problems[0], variant: 'destructive' })
      return
    }
    saleMutation.mutate()
  }, [cart.canCheckout, cart.problems, saleMutation])

  const columns = () => {
    const el = gridRef.current
    if (!el) return 1
    return Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
  }

  const moveHighlight = (key: string) => {
    if (!tiles.length) return
    const cols = columns()
    setHi((h) => {
      if (h < 0) return 0
      const step = key === 'ArrowDown' ? cols : key === 'ArrowUp' ? -cols : key === 'ArrowRight' ? 1 : -1
      const next = h + step
      return next < 0 || next >= tiles.length ? h : next
    })
  }

  // Keep the highlighted tile in view.
  useEffect(() => {
    if (hi < 0) return
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-tile-index="${hi}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [hi])

  // Page-wide keys: `/` search, arrows + Enter add, Ctrl+Enter check out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (receipt || !active) return
      const el = document.activeElement as HTMLElement | null
      const typing =
        !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      const inSearch = el === searchRef.current
      const inDialog = !!el?.closest('[role="dialog"], [role="listbox"], [cmdk-root]')

      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        checkout()
        return
      }
      if (inDialog) return
      if (e.key === '/' && !typing) {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (typing && !inSearch) return
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        // In the search box, left/right still move the caret until a tile is highlighted.
        if (inSearch && hi < 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return
        e.preventDefault()
        moveHighlight(e.key)
        return
      }
      if (e.key === 'Enter' && (inSearch || !el || el === document.body) && hi >= 0 && tiles[hi]) {
        e.preventDefault()
        addTile(tiles[hi])
        return
      }
      if (e.key === 'Escape' && focus && !inSearch && !typing) {
        setFocus(false)
        return
      }
      if (e.key === 'Escape' && inSearch) {
        if (search) setSearch('')
        else searchRef.current?.blur()
        setHi(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of allItems) m.set(i.categoryId, (m.get(i.categoryId) ?? 0) + 1)
    return m
  }, [allItems])

  return (
    <div
      className={cn(
        'flex flex-col gap-3',
        focus && 'fixed inset-0 z-50 bg-slate-100 p-3 animate-in fade-in-0 duration-200 sm:p-4 dark:bg-background',
      )}
    >
      <RegisterBar
        view={view}
        onView={setView}
        focus={focus}
        onFocus={setFocus}
        canClear={cart.lines.length > 0 || !!cart.tenant}
        onClear={() => {
          cart.reset()
          setSearch('')
          searchRef.current?.focus()
        }}
      />
    <div
      className={cn(
        'grid gap-4 pb-20 lg:grid-cols-[minmax(0,1fr)_26rem] lg:pb-0',
        focus ? 'min-h-0 flex-1' : 'lg:h-[calc(100dvh-20rem)] lg:min-h-[560px]',
      )}
    >
      {/* Catalogue */}
      <section className={cn(surface, 'flex min-h-0 flex-col overflow-hidden')}>
        <div className="space-y-3 border-b border-slate-100 p-3 sm:p-4">
          <div className="flex items-center gap-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products"
                aria-label="Search products"
                className="h-10 rounded-lg border-slate-200 bg-slate-50 bg-none pl-9 pr-9 text-sm shadow-none transition-colors focus-visible:bg-white"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 sm:block">
                <Kbd>/</Kbd>
              </span>
            </div>
          </div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]" role="group" aria-label="Category">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => <SkeletonBar key={i} className="h-8 w-20 shrink-0 rounded-full" />)
            ) : (
              <>
                <Chip active={category === 'all'} onClick={() => setCategory('all')} label="All" count={allItems.length} />
                {catalog.map((c) => (
                  <Chip
                    key={c.id}
                    active={category === c.id}
                    onClick={() => setCategory(c.id)}
                    label={c.name}
                    count={categoryCounts.get(c.id) ?? 0}
                  />
                ))}
              </>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 p-3 sm:p-4">
          {error ? (
            <EmptyState
              icon={<AlertCircle />}
              title="Could not load products"
              body={error instanceof Error ? error.message : undefined}
            />
          ) : isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="h-[8.5rem] rounded-xl border border-slate-200/80 bg-white p-3">
                  <div className="flex items-start gap-2.5">
                    <SkeletonBar className="h-9 w-9 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-1.5">
                      <SkeletonBar className="h-4 w-3/4" />
                      <SkeletonBar className="h-3 w-1/3" />
                    </div>
                  </div>
                  <SkeletonBar className="mt-6 h-5 w-1/2" />
                  <SkeletonBar className="mt-2 h-3 w-1/4" />
                </div>
              ))}
            </div>
          ) : allItems.length === 0 ? (
            <EmptyState
              icon={<PackageOpen />}
              title="No Shop Products in stock"
              body="Add products or bring stock in, and they show up here."
              action={
                <Button asChild size="sm" variant="outline" className="border-slate-300 bg-white">
                  <Link href="/dashboard/admin/pos/products">Go to Products</Link>
                </Button>
              }
            />
          ) : tiles.length === 0 ? (
            <EmptyState
              icon={<Search />}
              title="No products match"
              body="Try another search or category."
              action={
                <Button
                  size="sm"
                  variant="outline"
                  className="border-slate-300 bg-white"
                  onClick={() => {
                    setSearch('')
                    setCategory('all')
                  }}
                >
                  Clear
                </Button>
              }
            />
          ) : view === 'list' ? (
            <div ref={gridRef} className="grid grid-cols-1 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
              {tiles.map((p, idx) => (
                <ProductRow
                  key={p.id}
                  item={p}
                  index={idx}
                  inCart={cart.inCart(p.id)}
                  highlighted={idx === hi}
                  onAdd={() => {
                    setHi(idx)
                    addTile(p)
                  }}
                />
              ))}
            </div>
          ) : (
            <div ref={gridRef} className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {tiles.map((p, idx) => (
                <ProductTile
                  key={p.id}
                  item={p}
                  index={idx}
                  inCart={cart.inCart(p.id)}
                  highlighted={idx === hi}
                  onAdd={() => {
                    setHi(idx)
                    addTile(p)
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <div className="hidden items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-2 text-[11px] text-slate-500 lg:flex dark:border-border dark:bg-card">
          <span>
            {tiles.length} of {allItems.length} product{allItems.length === 1 ? '' : 's'}
            {category !== 'all' || term ? ' shown' : ''}
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Kbd>/</Kbd> search
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↑↓←→</Kbd> <Kbd>↵</Kbd> add
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Ctrl</Kbd> <Kbd>↵</Kbd> charge
            </span>
            {focus ? (
              <span className="flex items-center gap-1">
                <Kbd>Esc</Kbd> exit focus
              </span>
            ) : null}
          </span>
        </div>
      </section>

      {/* Cart (desktop) */}
      <aside className={cn(surface, 'hidden min-h-0 overflow-hidden lg:block')}>
        <SaleCartPanel cart={cart} onCheckout={checkout} pending={saleMutation.isPending} />
      </aside>

      {/* Cart (phone): a bar that opens the cart in a centered, full-screen dialog */}
      <MobileCartBar cart={cart} onOpen={() => setMobileCart(true)} />
      <DetailDialog
        open={mobileCart}
        onOpenChange={setMobileCart}
        a11yTitle="Cart"
        title="Cart"
        subtitle={`${qty(cart.itemCount)} item${cart.itemCount === 1 ? '' : 's'} · ${money(cart.total)}`}
        size="md"
        fill
      >
        <SaleCartPanel cart={cart} onCheckout={checkout} pending={saleMutation.isPending} />
      </DetailDialog>

      <Dialog open={!!receipt} onOpenChange={(o) => (!o ? setReceipt(null) : undefined)}>
        <FormDialogContent className="gap-4 bg-slate-50 sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <span className="flex h-11 w-11 animate-in zoom-in-50 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/50 duration-300">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <DialogTitle className="pt-1 text-lg font-semibold text-slate-900">Sale complete</DialogTitle>
            <DialogDescription className="text-xs">
              Stock{receipt && receipt.amountOwed > 0 ? ', the Shop Account' : ''}
              {receipt && receipt.amountPaid > 0 ? ' and Cash & Bank' : ''} are updated.
            </DialogDescription>
          </DialogHeader>
          {receipt ? (
            <div className="animate-in fade-in-0 zoom-in-95 duration-200">
              <SaleReceipt sale={receipt} />
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {receipt ? <PrintReceiptButton sale={receipt} /> : null}
            <Button
              onClick={() => {
                setReceipt(null)
                requestAnimationFrame(() => searchRef.current?.focus())
              }}
            >
              New sale
            </Button>
          </div>
        </FormDialogContent>
      </Dialog>
    </div>
    </div>
  )
}

// ------------------------------------------------------------ register bar

/** Start of today (local) as ISO, for "today's sales". */
const startOfToday = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
}

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/**
 * The till's top strip: date and time, what the shop sold today, the product
 * view, Clear sale and Focus mode (the terminal full screen).
 */
function RegisterBar({
  view,
  onView,
  focus,
  onFocus,
  canClear,
  onClear,
}: {
  view: 'grid' | 'list'
  onView: (v: 'grid' | 'list') => void
  focus: boolean
  onFocus: (f: boolean) => void
  canClear: boolean
  onClear: () => void
}) {
  const now = useClock()
  const inBrowser = useInBrowser()
  const today = useShopSales(`dateFrom=${encodeURIComponent(startOfToday())}&status=COMPLETED&take=500`)
  const sales = today.data?.sales ?? []
  const takings = sales.reduce((s, x) => s + x.grandTotal, 0)
  const collected = sales.reduce((s, x) => s + x.amountPaid, 0)

  return (
    <div className={cn(surface, 'flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-4')}>
      <div className="flex items-center gap-2.5">
        <span className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-foreground dark:text-background">
          <Store className="h-4 w-4" />
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" aria-hidden />
        </span>
        <div className="leading-tight">
          <p className="text-sm font-semibold text-slate-900 dark:text-foreground">Shop register</p>
          <p className="text-[11px] tabular-nums text-slate-500">
            {inBrowser
              ? `${now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
              : '\u00a0'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4 border-slate-200 sm:border-l sm:pl-5 dark:border-border">
        <Stat icon={<Receipt />} label="Sales today" value={today.isLoading ? '…' : String(sales.length)} />
        <Stat icon={<TrendingUp />} label="Takings" value={today.isLoading ? '…' : money(takings)} />
        <Stat icon={<Wallet />} label="Collected" value={today.isLoading ? '…' : money(collected)} className="hidden md:flex" />
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-muted" role="radiogroup" aria-label="Product view">
          {(
            [
              ['grid', LayoutGrid, 'Tiles'],
              ['list', List, 'List'],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              title={label}
              onClick={() => onView(v)}
              className={cn(
                'flex h-7 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:text-slate-900',
                view === v && 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:bg-card',
              )}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" className="h-8 border-slate-300 bg-white" disabled={!canClear} onClick={onClear}>
          <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Clear sale</span>
        </Button>
        <Button
          variant={focus ? 'default' : 'outline'}
          size="sm"
          className={cn('h-8', !focus && 'border-slate-300 bg-white')}
          onClick={() => onFocus(!focus)}
          title={focus ? 'Exit focus mode (Esc)' : 'Focus mode: the till full screen'}
        >
          {focus ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{focus ? 'Exit focus' : 'Focus'}</span>
        </Button>
      </div>
    </div>
  )
}

function Stat({ icon, label, value, className }: { icon: React.ReactNode; label: string; value: string; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-50 text-slate-400 [&_svg]:h-3.5 [&_svg]:w-3.5 dark:bg-muted">{icon}</span>
      <div className="leading-tight">
        <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-slate-400">{label}</p>
        <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-foreground">{value}</p>
      </div>
    </div>
  )
}

/** One product as a compact row (list view): many products, scanned fast. */
function ProductRow({
  item,
  index,
  inCart,
  highlighted,
  onAdd,
}: {
  item: CatalogTile
  index: number
  inCart: number
  highlighted: boolean
  onAdd: () => void
}) {
  const left = Math.max(0, item.quantityOnHand - inCart)
  const allIn = left <= 0
  return (
    <button
      type="button"
      data-tile-index={index}
      onClick={onAdd}
      aria-disabled={allIn}
      aria-label={`Add ${item.name}, ${money(item.unitPrice)}`}
      className={cn(
        'group flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-orange-50/40 focus-visible:outline-none',
        highlighted && 'bg-orange-50 ring-2 ring-inset ring-primary/60',
        allIn && 'opacity-60',
      )}
    >
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold uppercase', tintFor(item.name))} aria-hidden>
        {item.name.trim().charAt(0) || '·'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-900">{item.name}</span>
        <span className="block truncate text-[11px] text-slate-500">
          {item.categoryName} · per {item.unitOfMeasure}
        </span>
      </span>
      <span className={cn('w-20 text-right text-[11px] font-medium tabular-nums', allIn ? 'text-slate-400' : left <= 5 ? 'text-amber-700' : 'text-slate-500')}>
        {allIn ? 'All in cart' : `${qty(left)} left`}
      </span>
      {inCart > 0 ? (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold tabular-nums text-white">
          {qty(inCart)}
        </span>
      ) : (
        <span className="w-5" />
      )}
      <span className="w-24 text-right text-sm font-semibold tabular-nums text-slate-900">{money(item.unitPrice)}</span>
      <span className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-white">
        <Plus className="h-3.5 w-3.5" />
      </span>
    </button>
  )
}

function Chip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-all duration-150',
        active
          ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
      )}
    >
      {label}
      <span
        className={cn(
          'rounded-full px-1.5 text-[10px] font-semibold tabular-nums leading-4',
          active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500',
        )}
      >
        {count}
      </span>
    </button>
  )
}

/** Soft, stable avatar tint per product (neutral family + the brand). */
const TILE_TINTS = [
  'bg-orange-50 text-orange-700',
  'bg-slate-100 text-slate-700',
  'bg-sky-50 text-sky-700',
  'bg-emerald-50 text-emerald-700',
  'bg-violet-50 text-violet-700',
  'bg-amber-50 text-amber-700',
]
const tintFor = (name: string) =>
  TILE_TINTS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TILE_TINTS.length]

function ProductTile({
  item,
  index,
  inCart,
  highlighted,
  onAdd,
}: {
  item: CatalogTile
  index: number
  inCart: number
  highlighted: boolean
  onAdd: () => void
}) {
  const left = Math.max(0, item.quantityOnHand - inCart)
  const allIn = left <= 0
  return (
    <button
      type="button"
      data-tile-index={index}
      onClick={onAdd}
      aria-disabled={allIn}
      aria-label={`Add ${item.name}, ${money(item.unitPrice)}`}
      className={cn(
        'group relative flex h-[8.5rem] flex-col rounded-xl border border-slate-200/80 bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_2px_4px_rgba(15,23,42,0.04),0_8px_20px_-8px_rgba(15,23,42,0.18)] active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
        inCart > 0 && 'border-primary/60 ring-1 ring-primary/40',
        highlighted && 'ring-2 ring-primary ring-offset-2 ring-offset-slate-50',
        allIn && 'bg-slate-50 opacity-70 hover:translate-y-0 hover:border-slate-200 hover:shadow-none',
      )}
    >
      {inCart > 0 ? (
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 animate-in zoom-in-50 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold tabular-nums text-white shadow-sm duration-150">
          {qty(inCart)}
        </span>
      ) : null}
      <span className="flex min-w-0 items-start gap-2.5">
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold uppercase',
            tintFor(item.name),
          )}
          aria-hidden
        >
          {item.name.trim().charAt(0) || '·'}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 text-sm font-medium leading-tight text-slate-900">{item.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-slate-500">per {item.unitOfMeasure}</span>
        </span>
      </span>
      <span className="mt-auto flex items-end justify-between gap-2">
        <span className="text-lg font-semibold leading-none tracking-tight tabular-nums text-slate-900">
          {money(item.unitPrice)}
        </span>
        <span
          className={cn(
            'text-[11px] font-medium tabular-nums',
            allIn ? 'text-slate-400' : left <= 5 ? 'text-amber-700' : 'text-slate-500',
          )}
        >
          {allIn ? 'All in cart' : `${qty(left)} left`}
        </span>
      </span>
    </button>
  )
}

function MobileCartBar({ cart, onOpen }: { cart: SaleCart; onOpen: () => void }) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-40 lg:hidden">
      <Button
        className="h-12 w-full justify-between rounded-xl px-4 text-base font-semibold shadow-[0_10px_30px_-8px_rgba(234,88,12,0.55)]"
        onClick={onOpen}
      >
        <span className="flex items-center gap-2">
          <ShoppingCart className="h-4 w-4" /> Cart · {qty(cart.itemCount)}
        </span>
        <span className="tabular-nums">{money(cart.total)}</span>
      </Button>
    </div>
  )
}
