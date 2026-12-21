'use client'

import { useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { adminToast } from '@/lib/admin-toast'
import { invalidateBranchRelatedCaches } from '@/lib/admin-query-invalidation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DataTable } from '@/components/ui/data-table'
import { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft, MoreHorizontal, Plus, AlertCircle, Trash2, Edit, Users, Check, X } from 'lucide-react'
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from '@/lib/password-rules';

interface BranchUser {
  id: string
  name: string
  email: string
  role: 'MANAGER' | 'CASHIER' | 'STOREKEEPER'
  isActive: boolean
  createdAt: string
}

interface CreateUserData {
  name: string
  email: string
  password: string
  role: 'MANAGER' | 'CASHIER' | 'STOREKEEPER'
}

const ROLES = [
  { value: 'MANAGER', label: 'Manager', icon: '👔' },
  { value: 'CASHIER', label: 'Cashier', icon: '💳' },
  { value: 'STOREKEEPER', label: 'Storekeeper', icon: '📦' },
]

export default function BranchUsersPage() {
  const router = useRouter()
  const params = useParams()
  const queryClient = useQueryClient()
  const branchId = params?.branchId as string

  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [searchFilter, setSearchFilter] = useState('')
  const [formData, setFormData] = useState<CreateUserData>({
    name: '',
    email: '',
    password: '',
    role: 'MANAGER',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['branch-users', branchId],
    queryFn: async () => {
      const response = await apiFetch<{ users?: BranchUser[] } | BranchUser[]>(`/api/v1/admin/branches/${branchId}/users`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch users')
      }

      // Support both payload shapes:
      // 1) data: BranchUser[]
      // 2) data: { users: BranchUser[] }
      const data = response.data
      if (Array.isArray(data)) return data
      if (data && Array.isArray(data.users)) return data.users
      return []
    },
    enabled: !!branchId,
  })

  const createMutation = useMutation({
    mutationFn: async (data: CreateUserData) => {
      const response = await apiFetch(`/api/v1/admin/branches/${branchId}/users`, {
        method: 'POST',
        body: JSON.stringify(data),
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to create user')
      }
      return response.data
    },
    onSuccess: async () => {
      adminToast({
        title: 'User created',
        description: 'Staff member has been added successfully.',
      })
      await invalidateBranchRelatedCaches(queryClient, { branchId })
      setShowCreateDialog(false)
      setFormData({ name: '', email: '', password: '', role: 'MANAGER' })
      setErrors({})
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to create user',
        variant: 'destructive',
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await apiFetch(`/api/v1/admin/branches/${branchId}/users/${userId}`, {
        method: 'DELETE',
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to delete user')
      }
      return response.data
    },
    onSuccess: async () => {
      adminToast({
        title: 'User removed',
        description: 'Staff member has been removed from the branch.',
      })
      await invalidateBranchRelatedCaches(queryClient, { branchId })
      setShowDeleteDialog(false)
      setSelectedUserId(null)
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to delete user',
        variant: 'destructive',
      })
    },
  })

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {}

    if (!formData.name.trim()) newErrors.name = 'Name is required'
    if (!formData.email.trim()) newErrors.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))
      newErrors.email = 'Invalid email'
    if (!formData.password.trim()) newErrors.password = 'Password is required'
    else if (formData.password.length < PASSWORD_MIN)
      newErrors.password = PASSWORD_TOO_SHORT

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleCreateUser = () => {
    if (validateForm()) {
      createMutation.mutate(formData)
    }
  }

  const handleDeleteUser = (userId: string) => {
    setSelectedUserId(userId)
    setShowDeleteDialog(true)
  }

  const filteredUsers = users.filter(
    (user) =>
      user.name.toLowerCase().includes(searchFilter.toLowerCase()) ||
      user.email.toLowerCase().includes(searchFilter.toLowerCase()) ||
      user.role.toLowerCase().includes(searchFilter.toLowerCase())
  )

  const columns: ColumnDef<BranchUser>[] = [
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => {
        const name = row.getValue('name') as string
        return (
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-semibold">
              {name.charAt(0).toUpperCase()}
            </div>
            {name}
          </div>
        )
      },
    },
    {
      accessorKey: 'email',
      header: 'Email',
      cell: ({ row }) => (
        <div className="text-slate-600 font-medium">{row.getValue('email')}</div>
      ),
    },
    {
      accessorKey: 'role',
      header: 'Role',
      cell: ({ row }) => {
        const role = row.getValue('role') as string
        const roleConfig = {
          MANAGER: { badge: 'bg-purple-100 text-purple-700 border-purple-200', icon: '👔' },
          CASHIER: { badge: 'bg-blue-100 text-blue-700 border-blue-200', icon: '💳' },
          STOREKEEPER: { badge: 'bg-amber-100 text-amber-700 border-amber-200', icon: '📦' },
        }
        const config = roleConfig[role as keyof typeof roleConfig]
        return (
          <span className={`rounded-full px-4 py-2 text-xs font-bold border-2 flex items-center gap-2 w-fit ${config.badge}`}>
            <span>{config.icon}</span>
            {role}
          </span>
        )
      },
    },
    {
      accessorKey: 'isActive',
      header: 'Status',
      cell: ({ row }) => {
        const isActive = row.getValue('isActive') as boolean
        return (
          <span
            className={`rounded-full px-4 py-2 text-xs font-bold border-2 w-fit flex items-center gap-2 transition-all ${isActive
                ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
          >
            <span>{isActive ? '✓' : '○'}</span>
            {isActive ? 'Active' : 'Inactive'}
          </span>
        )
      },
    },
    {
      accessorKey: 'createdAt',
      header: 'Joined',
      cell: ({ row }) => {
        const date = new Date(row.getValue('createdAt') as string)
        return <div className="text-slate-600 font-medium">{date.toLocaleDateString()}</div>
      },
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="hover:bg-blue-100 h-10 w-10 rounded-xl">
              <MoreHorizontal className="h-5 w-5 text-slate-600" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-xl border-2 border-slate-200 shadow-lg space-y-1 p-2">
            <DropdownMenuItem
              className="text-red-600 font-semibold rounded-lg cursor-pointer hover:bg-red-50 transition-colors"
              onClick={() => handleDeleteUser(row.original.id)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Remove Member
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]

  return (
    <main className="min-h-screen" style={{ background: 'radial-gradient(ellipse 80% 50% at 50% 0%, #bfdbfe 0%, #dbeafe 20%, #f0f9ff 40%, #fafafa 100%)' }}>
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 md:px-8 md:py-12">

        {/* Premium Header */}
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="inline-flex rounded-2xl bg-blue-600/10 p-3 backdrop-blur-sm">
                <Button variant="ghost" size="icon" onClick={() => router.back()} className="h-auto w-auto p-0 text-blue-600 hover:text-blue-700">
                  <ArrowLeft className="h-6 w-6" />
                </Button>
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-gradient-to-br from-blue-500 to-cyan-600 p-2">
                    <Users className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-700">Branch Staff</h1>
                    <p className="text-sm text-slate-600">Manage and organize your team members</p>
                  </div>
                </div>
              </div>
            </div>
            <Button
              onClick={() => setShowCreateDialog(true)}
              className="rounded-full bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white font-semibold shadow-lg hover:shadow-xl transition-all duration-300 group"
            >
              <Plus className="mr-2 h-5 w-5 group-hover:scale-110 transition-transform" />
              Add Staff Member
            </Button>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {[
              { label: 'Total Members', value: users.length, icon: '👥', color: 'from-blue-500 to-cyan-500' },
              { label: 'Managers', value: users.filter(u => u.role === 'MANAGER').length, icon: '👔', color: 'from-purple-500 to-pink-500' },
              { label: 'Cashiers', value: users.filter(u => u.role === 'CASHIER').length, icon: '💳', color: 'from-emerald-500 to-teal-500' },
              { label: 'Active', value: users.filter(u => u.isActive).length, icon: '✓', color: 'from-green-500 to-emerald-500' },
            ].map((stat, idx) => (
              <div key={idx} className="rounded-2xl bg-white/70 backdrop-blur-md border border-white/50 p-4 shadow-sm hover:shadow-md transition-shadow">
                <div className="text-2xl mb-2">{stat.icon}</div>
                <div className="text-sm text-slate-600">{stat.label}</div>
                <div className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r">{stat.value}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Search Section */}
        <div className="rounded-2xl bg-white/70 backdrop-blur-md border border-white/50 p-6 shadow-sm">
          <Input
            type="text"
            placeholder="🔍 Search by name, email, or role..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            className="rounded-xl border-slate-200 bg-white text-lg py-3 shadow-sm focus:shadow-lg transition-shadow"
          />
        </div>

        {/* Users Table */}
        <div className="rounded-3xl bg-white/80 backdrop-blur-md border border-white/50 shadow-lg overflow-hidden p-4">
          {isLoading ? (
            <div className="p-12 text-center">
              <div className="inline-block h-12 w-12 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
              <p className="mt-4 text-lg text-slate-600 font-medium">Loading staff members...</p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-12 text-center space-y-4">
              <div className="text-6xl">👥</div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">No staff members found</h3>
                <p className="mt-2 text-sm text-slate-600">
                  {searchFilter ? 'No users match your search criteria.' : 'Start by adding your first team member to this branch.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto ">
              <DataTable columns={columns} data={filteredUsers} />
            </div>
          )}
        </div>
      </div>

      {/* Create User Dialog - SUPER COOL */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="bg-gradient-to-br from-white via-blue-50/30 to-white border-white/60 shadow-2xl rounded-3xl max-w-lg backdrop-blur-sm">
          <DialogHeader className="space-y-3 border-b-2 border-blue-100/30 pb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-gradient-to-br from-blue-500 to-cyan-600 p-3">
                <Plus className="h-6 w-6 text-white" />
              </div>
              <div>
                <DialogTitle className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-cyan-600">
                  Add Staff Member
                </DialogTitle>
                <DialogDescription className="text-slate-600 mt-1">
                  Create a new account for your team member
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {/* Name Field */}
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-600">1</span>
                Full Name
              </label>
              <Input
                type="text"
                placeholder="e.g., John Doe"
                value={formData.name}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, name: e.target.value }))
                  if (errors.name) setErrors((prev) => ({ ...prev, name: '' }))
                }}
                className="rounded-xl border-2 border-slate-200 bg-white/50 py-3 text-base shadow-sm hover:border-blue-300 focus:border-blue-500 focus:shadow-md transition-all"
              />
              {errors.name && (
                <p className="flex items-center gap-1 text-xs text-red-600 font-medium">
                  <X className="h-3 w-3" /> {errors.name}
                </p>
              )}
            </div>

            {/* Email Field */}
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-cyan-100 text-xs font-bold text-cyan-600">2</span>
                Email Address
              </label>
              <Input
                type="email"
                placeholder="john@example.com"
                value={formData.email}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, email: e.target.value }))
                  if (errors.email) setErrors((prev) => ({ ...prev, email: '' }))
                }}
                className="rounded-xl border-2 border-slate-200 bg-white/50 py-3 text-base shadow-sm hover:border-cyan-300 focus:border-cyan-500 focus:shadow-md transition-all"
              />
              {errors.email && (
                <p className="flex items-center gap-1 text-xs text-red-600 font-medium">
                  <X className="h-3 w-3" /> {errors.email}
                </p>
              )}
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-600">3</span>
                Password
              </label>
              <Input
                type="password"
                placeholder="••••••••"
                value={formData.password}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, password: e.target.value }))
                  if (errors.password) setErrors((prev) => ({ ...prev, password: '' }))
                }}
                className="rounded-xl border-2 border-slate-200 bg-white/50 py-3 text-base shadow-sm hover:border-violet-300 focus:border-violet-500 focus:shadow-md transition-all"
              />
              {errors.password && (
                <p className="flex items-center gap-1 text-xs text-red-600 font-medium">
                  <X className="h-3 w-3" /> {errors.password}
                </p>
              )}
            </div>

            {/* Role Field */}
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-600">4</span>
                Role
              </label>
              <Select value={formData.role} onValueChange={(value: any) => setFormData((prev) => ({ ...prev, role: value }))}>
                <SelectTrigger className="rounded-xl border-2 border-slate-200 bg-white/50 py-3 hover:border-amber-300 focus:border-amber-500 focus:ring-0 transition-all">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-2 border-slate-200 shadow-lg">
                  {ROLES.map((role) => (
                    <SelectItem key={role.value} value={role.value} className="cursor-pointer">
                      <span className="flex items-center gap-2">
                        <span className="text-lg">{role.icon}</span>
                        <span>{role.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex gap-3 border-t-2 border-blue-100/30 pt-6">
            <Button
              onClick={() => setShowCreateDialog(false)}
              variant="outline"
              className="flex-1 rounded-xl border-2 border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 transition-all"
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreateUser}
              disabled={createMutation.isPending}
              className="flex-1 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white font-semibold shadow-lg hover:shadow-xl transition-all duration-300 flex items-center justify-center gap-2"
            >
              {createMutation.isPending ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Creating...
                </>
              ) : (
                <>
                  <Check className="h-5 w-5" />
                  Create Member
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog - SUPER COOL */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="bg-gradient-to-br from-white via-red-50/20 to-white border-white/60 shadow-2xl rounded-3xl max-w-sm backdrop-blur-sm">
          <DialogHeader className="space-y-3 border-b-2 border-red-100/30 pb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-gradient-to-br from-red-500 to-orange-600 p-3">
                <Trash2 className="h-6 w-6 text-white" />
              </div>
              <div>
                <DialogTitle className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-red-600 to-orange-600">
                  Remove Staff Member?
                </DialogTitle>
                <DialogDescription className="text-slate-600 mt-1">
                  This action cannot be undone
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <div className="rounded-2xl bg-red-50/50 border-2 border-red-200/50 p-4 flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-red-600 mt-0.5 flex-shrink-0" />
              <p className="text-sm text-slate-700">
                The staff member will be removed from this branch immediately. They won't be able to access branch resources.
              </p>
            </div>
          </div>

          <div className="flex gap-3 border-t-2 border-red-100/30 pt-6">
            <Button
              onClick={() => setShowDeleteDialog(false)}
              variant="outline"
              className="flex-1 rounded-xl border-2 border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 transition-all"
            >
              Keep Member
            </Button>
            <Button
              onClick={() => selectedUserId && deleteMutation.mutate(selectedUserId)}
              disabled={deleteMutation.isPending}
              className="flex-1 rounded-xl bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-700 hover:to-orange-700 text-white font-semibold shadow-lg hover:shadow-xl transition-all duration-300 flex items-center justify-center gap-2"
            >
              {deleteMutation.isPending ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Removing...
                </>
              ) : (
                <>
                  <Trash2 className="h-5 w-5" />
                  Remove
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  )
}
