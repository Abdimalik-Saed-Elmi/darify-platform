'use client'

import { useQuery } from '@tanstack/react-query'
import { useParams } from 'next/navigation'
import Link from "@/lib/portal-link"
import { apiFetch } from '@/lib/api-client'
import { ExpenseForm } from '../../_components/ExpenseForm'
import { Loader, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function EditExpensePage() {
  const params = useParams()
  const expenseId = params.expenseId as string

  const { data: expense, isLoading, error } = useQuery({
    queryKey: ['expense', expenseId],
    queryFn: async () => {
      const response = await apiFetch(`/api/v1/admin/expenses/${expenseId}`)
      if (!response.success) throw new Error(response.error || 'Failed to fetch expense')
      return response.data
    },
  })

  if (isLoading) {
    return (
      <main
        className="min-h-screen p-4 md:p-8"
        style={{
          background:
            'radial-gradient(ellipse 120% 80% at 10% 0%, rgba(249,115,22,0.12) 0%, #fff7ed 22%, #fafafa 55%, #f8fafc 100%)',
        }}
      >
        <div className="mx-auto max-w-3xl flex items-center justify-center py-24">
          <Loader className="h-10 w-10 animate-spin text-orange-600" />
        </div>
      </main>
    )
  }

  if (error || !expense) {
    return (
      <main
        className="min-h-screen p-4 md:p-8"
        style={{
          background:
            'radial-gradient(ellipse 120% 80% at 10% 0%, rgba(249,115,22,0.12) 0%, #fff7ed 22%, #fafafa 55%, #f8fafc 100%)',
        }}
      >
        <div className="mx-auto max-w-3xl">
          <div className="rounded-3xl border border-rose-200/80 bg-white/90 p-8 shadow-xl backdrop-blur-sm">
            <div className="mb-4 flex items-center gap-3 text-rose-700">
              <AlertCircle className="h-7 w-7 shrink-0" />
              <h1 className="text-2xl font-black tracking-tight">Expense not found</h1>
            </div>
            <p className="mb-6 text-sm text-slate-600">
              {error instanceof Error ? error.message : 'This expense may have been removed.'}
            </p>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/dashboard/admin/expense">Back to expenses</Link>
            </Button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          'radial-gradient(ellipse 120% 80% at 10% 0%, rgba(249,115,22,0.12) 0%, #fff7ed 22%, #fafafa 55%, #f8fafc 100%)',
      }}
    >
      <div className="mx-auto max-w-3xl">
        <ExpenseForm initialData={expense} expenseId={expenseId} />
      </div>
    </main>
  )
}
