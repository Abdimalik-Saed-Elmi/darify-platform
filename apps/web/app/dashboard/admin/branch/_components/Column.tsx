'use client'

import { ColumnDef } from '@tanstack/react-table'
import { MoreHorizontal, Edit, Trash2, ToggleLeft, ToggleRight, MapPin, Users, Building2 } from 'lucide-react'
import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { adminToast } from '@/lib/admin-toast'
import { invalidateBranchRelatedCaches } from '@/lib/admin-query-invalidation'

interface Branch {
  id: string
  name: string
  address?: string
  city?: string
  country?: string
  phone?: string
  email?: string
  isHeadOffice: boolean
  isActive: boolean
  createdAt: string
  metrics: {
    totalUsers: number
    activeUsers: number
    totalCustomers: number
    totalWarehouses: number
  }
}

function BranchActions({ branch }: { branch: Branch }) {
  const queryClient = useQueryClient()
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showUpdateDialog, setShowUpdateDialog] = useState(false)

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/branches/${branch.id}`, {
        method: 'DELETE',
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to delete branch')
      }
      return response
    },
    onSuccess: async () => {
      adminToast({
        title: 'Branch deleted',
        description: `${branch.name} has been deleted successfully.`,
      })
      await invalidateBranchRelatedCaches(queryClient, { branchId: branch.id })
      setShowDeleteDialog(false)
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to delete branch',
        variant: 'destructive',
      })
    },
  })

  const toggleStatusMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/branches/${branch.id}/toggle-status`, {
        method: 'PATCH',
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to toggle branch status')
      }
      return response
    },
    onSuccess: async () => {
      adminToast({
        title: 'Status updated',
        description: `Branch is now ${branch.isActive ? 'inactive' : 'active'}.`,
      })
      await invalidateBranchRelatedCaches(queryClient, { branchId: branch.id })
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to update branch status',
        variant: 'destructive',
      })
    },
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
            <Link href={`/dashboard/admin/branch/${branch.id}`} className="flex items-center gap-2 cursor-pointer">
              <Edit className="h-4 w-4" />
              Edit Branch
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/dashboard/admin/branch/${branch.id}/users`} className="flex items-center gap-2 cursor-pointer">
              <Users className="h-4 w-4" />
              Manage Users
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/dashboard/admin/branch/${branch.id}/report`} className="flex items-center gap-2 cursor-pointer">
              <Building2 className="h-4 w-4" />
              View Report
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => toggleStatusMutation.mutate()}
            disabled={toggleStatusMutation.isPending}
            className="flex items-center gap-2"
          >
            {branch.isActive ? (
              <>
                <ToggleLeft className="h-4 w-4" />
                Deactivate
              </>
            ) : (
              <>
                <ToggleRight className="h-4 w-4" />
                Activate
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setShowDeleteDialog(true)}
            className="flex items-center gap-2 text-red-600"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Branch</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{branch.name}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex gap-3">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export const columns: ColumnDef<Branch>[] = [
  {
    accessorKey: 'name',
    header: 'Branch Name',
    cell: ({ row }) => {
      const branch = row.original
      return (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-900">{branch.name}</span>
            {branch.isHeadOffice && (
              <span className="inline-flex rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                Head Office
              </span>
            )}
          </div>
          {branch.city && (
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3 w-3" />
              {branch.city}, {branch.country || 'N/A'}
            </div>
          )}
        </div>
      )
    },
  },
  {
    accessorKey: 'metrics.totalUsers',
    header: 'Team',
    cell: ({ row }) => {
      const metrics = row.original.metrics
      return (
        <div className="space-y-1">
          <div className="font-semibold text-slate-900">{metrics.totalUsers}</div>
          <div className="text-xs text-slate-500">{metrics.activeUsers} active</div>
        </div>
      )
    },
  },
  {
    accessorKey: 'metrics.totalCustomers',
    header: 'Customers',
    cell: ({ row }) => <span className="font-semibold text-slate-900">{row.original.metrics.totalCustomers}</span>,
  },
  {
    accessorKey: 'metrics.totalWarehouses',
    header: 'Warehouses',
    cell: ({ row }) => <span className="font-semibold text-slate-900">{row.original.metrics.totalWarehouses}</span>,
  },
  {
    accessorKey: 'isActive',
    header: 'Status',
    cell: ({ row }) => {
      const isActive = row.original.isActive
      return (
        <span
          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
            }`}
        >
          {isActive ? 'Active' : 'Inactive'}
        </span>
      )
    },
  },
  {
    accessorKey: 'createdAt',
    header: 'Created',
    cell: ({ row }) => {
      const date = new Date(row.original.createdAt)
      return <span className="text-sm text-slate-600">{date.toLocaleDateString()}</span>
    },
  },
  {
    id: 'actions',
    cell: ({ row }) => <BranchActions branch={row.original} />,
  },
]
