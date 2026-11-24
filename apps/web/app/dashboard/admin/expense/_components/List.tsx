'use client'

import { Receipt, Tags } from 'lucide-react'
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ExpensesTab } from './ExpensesTab'
import { CategoriesTab } from './CategoriesTab'

export function ExpenseHub() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const tab = searchParams.get('tab')
  const activeTab = tab === 'categories' ? 'categories' : 'expenses'

  const handleTabChange = (nextTab: string) => {
    if (nextTab === 'categories') {
      router.replace('/dashboard/admin/expense?tab=categories')
      return
    }
    router.replace('/dashboard/admin/expense')
  }

  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-[2rem] border border-orange-200/60 bg-gradient-to-br from-orange-600 via-orange-700 to-zinc-900 p-8 text-white shadow-2xl shadow-orange-500/20 md:p-10">
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-amber-300/20 blur-2xl"
          aria-hidden
        />
        <div className="relative max-w-2xl space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/70">Finance</p>
          <h1 className="text-3xl font-black tracking-tight md:text-4xl">Expenses</h1>
          <p className="text-sm leading-relaxed text-white/85 md:text-base">
            Record operating costs and organize them by category and optional branch allocation.
          </p>
        </div>
      </header>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full gap-6">
        <TabsList className="h-11 w-full max-w-md bg-slate-100/90 p-1 md:w-fit">
          <TabsTrigger
            value="expenses"
            className="gap-2 rounded-xl data-[state=active]:bg-white data-[state=active]:text-orange-800 data-[state=active]:shadow-md"
          >
            <Receipt className="h-4 w-4" />
            Expense lines
          </TabsTrigger>
          <TabsTrigger
            value="categories"
            className="gap-2 rounded-xl data-[state=active]:bg-white data-[state=active]:text-orange-800 data-[state=active]:shadow-md"
          >
            <Tags className="h-4 w-4" />
            Categories
          </TabsTrigger>
        </TabsList>

        <TabsContent value="expenses" className="mt-0 outline-none">
          <ExpensesTab />
        </TabsContent>
        <TabsContent value="categories" className="mt-0 outline-none">
          <CategoriesTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
