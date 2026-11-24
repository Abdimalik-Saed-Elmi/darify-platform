'use client'

import { ColumnDef } from '@tanstack/react-table'
import Link from "@/lib/portal-link"
import { Ban, MoreHorizontal, Pencil, Building2, Tag } from 'lucide-react'
import { CancelWithReasonDialog } from '@/components/cancel-with-reason-dialog'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateExpenseRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DataTableColumnHeader } from '@/components/ui/data-table-column-header'
import { formatMoney as formatCompanyMoney } from '@/lib/money'

export interface ExpenseRow {
  id: string
  title: string
  amount: number
  description?: string | null
  createdAt: string
  branchId?: string | null
  categoryId: string
  category: { id: string; name: string }
  branch?: { id: string; name: string } | null
}

const money = (n: number) => formatCompanyMoney(n)

function ExpenseActions({ row }: { row: ExpenseRow }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)

  const deleteMutation = useMutation({
    mutationFn: async (reason: string) => {
      const response = await apiFetch(`/api/v1/admin/expenses/${row.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      if (!response.success) throw new Error(response.error || 'Failed to cancel')
    },
    onSuccess: async () => {
      adminToast({ title: 'Expense cancelled' })
      await invalidateExpenseRelatedCaches(queryClient)
      setOpen(false)
    },
    onError: (e: Error) =>
      adminToast({
        title: 'Error',
        description: e.message,
        variant: 'destructive',
      }),
  })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 p-0">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem asChild>
            <Link
              href={`/dashboard/admin/expense/${row.id}/edit`}
              className="flex cursor-pointer items-center gap-2"
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setOpen(true)}
            className="flex cursor-pointer items-center gap-2 text-red-600 focus:text-red-600"
          >
            <Ban className="h-4 w-4" />
            Cancel expense
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CancelWithReasonDialog
        open={open}
        onOpenChange={setOpen}
        title={`Cancel expense “${row.title}”?`}
        description={
          <p>
            {money(row.amount)} is undone (money back to its Cash &amp; Bank Account, any Owner Charge
            reversed). The expense stays on record as Cancelled with your reason.
          </p>
        }
        confirmLabel="Cancel expense"
        pending={deleteMutation.isPending}
        onConfirm={(reason) => deleteMutation.mutate(reason)}
      />
    </>
  )
}

export const expenseColumns: ColumnDef<ExpenseRow>[] = [
  {
    accessorKey: 'title',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
    cell: ({ row }) => (
      <div>
        <div className="font-semibold text-slate-900">{row.original.title}</div>
        {row.original.description ? (
          <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{row.original.description}</p>
        ) : null}
      </div>
    ),
  },
  {
    accessorKey: 'category.name',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Category" />,
    cell: ({ row }) => {
      const c = row.original.category
      return (
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
          <Tag className="h-3.5 w-3.5 text-orange-600" />
          {c.name}
        </span>
      )
    },
  },
  {
    accessorKey: 'branch.name',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Branch" />,
    cell: ({ row }) => {
      const b = row.original.branch
      if (!b) {
        return <span className="text-sm text-slate-400">Company-wide</span>
      }
      return (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
          <Building2 className="h-3.5 w-3.5 text-slate-400" />
          {b.name}
        </span>
      )
    },
  },
  {
    accessorKey: 'amount',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
    cell: ({ row }) => (
      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
        {money(row.original.amount)}
      </span>
    ),
  },
  {
    accessorKey: 'createdAt',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
    cell: ({ row }) => (
      <span className="text-sm text-slate-600">
        {new Date(row.original.createdAt).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}
      </span>
    ),
  },
  {
    id: 'actions',
    cell: ({ row }) => <ExpenseActions row={row.original} />,
  },
]
