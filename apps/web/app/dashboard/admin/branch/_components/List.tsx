'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, AlertCircle, Building2, Users, ShoppingCart, TrendingUp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { apiFetch } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/ui/data-table'
import { columns } from './Column'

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

export function BranchList() {
  const router = useRouter()
  const [searchTerm, setSearchTerm] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      const response = await apiFetch<Branch[]>('/api/v1/admin/branches')
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch branches')
      }
      return response.data || []
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  })

  const filteredBranches = (data || []).filter(
    (branch) =>
      branch.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      branch.city?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      branch.address?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  // Calculate stats
  const stats = {
    totalBranches: data?.length || 0,
    activeBranches: data?.filter((b) => b.isActive).length || 0,
    totalUsers: data?.reduce((sum, b) => sum + (b.metrics?.totalUsers || 0), 0) || 0,
    totalCustomers: data?.reduce((sum, b) => sum + (b.metrics?.totalCustomers || 0), 0) || 0,
  }

  if (error) {
    return (
      <div className="mx-auto max-w-7xl rounded-3xl border border-rose-200 bg-white/85 p-8 shadow-2xl backdrop-blur">
        <div className="mb-4 flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-6 w-6" />
          <h1 className="text-2xl font-black">Failed to Load Branches</h1>
        </div>
        <p className="mb-6 text-sm text-slate-600">{error instanceof Error ? error.message : 'Unexpected error'}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-8 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <h1 className="text-3xl font-black text-slate-900">Branch Management</h1>
            <p className="text-sm text-slate-600">
              Manage all branches across your company. Create, update, and monitor branch operations.
            </p>
          </div>
          <Button
            onClick={() => router.push('/dashboard/admin/branch/new')}
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 font-semibold text-white shadow-lg hover:shadow-xl"
          >
            <Plus className="h-5 w-5" />
            New Branch
          </Button>
        </div>
      </section>

      {/* Stats Cards Section */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 font-medium">Total Branches</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{stats.totalBranches}</p>
            </div>
            <div className="rounded-lg bg-blue-100 p-3">
              <Building2 className="h-6 w-6 text-blue-600" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 font-medium">Active Branches</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{stats.activeBranches}</p>
            </div>
            <div className="rounded-lg bg-emerald-100 p-3">
              <TrendingUp className="h-6 w-6 text-emerald-600" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 font-medium">Team Members</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{stats.totalUsers}</p>
            </div>
            <div className="rounded-lg bg-purple-100 p-3">
              <Users className="h-6 w-6 text-purple-600" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-600 font-medium">Total Customers</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{stats.totalCustomers}</p>
            </div>
            <div className="rounded-lg bg-amber-100 p-3">
              <ShoppingCart className="h-6 w-6 text-amber-600" />
            </div>
          </div>
        </div>
      </div>

      {/* Filter Section */}
      <section className="rounded-3xl border border-slate-200 bg-white/85 p-6 shadow-sm backdrop-blur">
        <input
          type="text"
          placeholder="Search branches by name, city, or address..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />
      </section>

      {/* Data Table Section */}
      <section className="rounded-3xl border border-slate-200 bg-white/90 shadow-sm p-6">
        {isLoading ? (
          <div className="flex items-center justify-center p-12">
            <div className="animate-pulse space-y-4">
              <div className="h-12 w-full rounded-lg bg-slate-200" />
              <div className="h-12 w-full rounded-lg bg-slate-200" />
              <div className="h-12 w-full rounded-lg bg-slate-200" />
            </div>
          </div>
        ) : filteredBranches.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 p-12">
            <div className="rounded-full bg-slate-100 p-4">
              <AlertCircle className="h-6 w-6 text-slate-600" />
            </div>
            <div className="text-center">
              <h3 className="font-semibold text-slate-900">No branches found</h3>
              <p className="text-sm text-slate-600">
                {searchTerm ? 'Try adjusting your search' : 'Create your first branch to get started'}
              </p>
            </div>
          </div>
        ) : (
            <div className="overflow-x-auto">
              <DataTable columns={columns} data={filteredBranches} />
            </div>
        )}
      </section>
    </div>
  )
}
