'use client'

import { useEffect, useState } from 'react'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AlertCircle, ArrowLeft, Building2, BarChart3, Save, Users, MapPin, Globe, Phone, Mail } from 'lucide-react'

interface Branch {
  id: string
  name: string
  address?: string
  city: string
  country: string
  phone: string
  email: string
  isHeadOffice: boolean
  isActive: boolean
  totalUsers?: number
  totalCustomers?: number
  totalWarehouses?: number
  createdAt: string
}

type BranchFormData = Omit<Branch, 'id' | 'createdAt' | 'totalUsers' | 'totalCustomers' | 'totalWarehouses'>

const COUNTRIES = [
  'United States',
  'Canada',
  'United Kingdom',
  'Australia',
  'Somalia',
  'Kenya',
  'Uganda',
  'Nigeria',
  'South Africa',
  'Other',
]

export default function BranchDetailPage() {
  const router = useRouter()
  const params = useParams()
  const queryClient = useQueryClient()
  const branchId = params?.branchId as string

  const [isEditing, setIsEditing] = useState(false)
  const [formData, setFormData] = useState<BranchFormData | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const { data: branchData, isLoading, error } = useQuery({
    queryKey: ['branch', branchId],
    queryFn: async () => {
      const response = await apiFetch<Branch>(`/api/v1/admin/branches/${branchId}`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch branch')
      }
      return response.data
    },
    enabled: !!branchId,
  })

  useEffect(() => {
    if (branchData) {
      setFormData({
        name: branchData.name,
        address: branchData.address || '',
        city: branchData.city,
        country: branchData.country,
        phone: branchData.phone,
        email: branchData.email,
        isHeadOffice: branchData.isHeadOffice,
        isActive: branchData.isActive,
      })
    }
  }, [branchData])

  const updateMutation = useMutation({
    mutationFn: async (data: BranchFormData) => {
      const response = await apiFetch(`/api/v1/admin/branches/${branchId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to update branch')
      }
      return response.data
    },
    onSuccess: async () => {
      adminToast({
        title: 'Branch updated',
        description: 'Branch information has been saved successfully.',
      })
      await invalidateBranchRelatedCaches(queryClient, { branchId })
      setIsEditing(false)
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to update branch',
        variant: 'destructive',
      })
    },
  })

  const validateForm = (): boolean => {
    if (!formData) return false

    const newErrors: Record<string, string> = {}

    if (!formData.name.trim()) newErrors.name = 'Branch name is required'
    if (!formData.city.trim()) newErrors.city = 'City is required'
    if (!formData.country.trim()) newErrors.country = 'Country is required'
    if (!formData.phone.trim()) newErrors.phone = 'Phone is required'
    if (!formData.email.trim()) newErrors.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))
      newErrors.email = 'Please enter a valid email'

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleInputChange = (field: keyof BranchFormData, value: any) => {
    if (!formData) return
    setFormData((prev) => ({
      ...prev!,
      [field]: value,
    }))
    if (errors[field]) {
      setErrors((prev) => {
        const newErrors = { ...prev }
        delete newErrors[field]
        return newErrors
      })
    }
  }

  const handleSave = () => {
    if (validateForm() && formData) {
      updateMutation.mutate(formData)
    }
  }

  const resetForm = () => {
    if (!branchData) return
    setFormData({
      name: branchData.name,
      address: branchData.address || '',
      city: branchData.city,
      country: branchData.country,
      phone: branchData.phone,
      email: branchData.email,
      isHeadOffice: branchData.isHeadOffice,
      isActive: branchData.isActive,
    })
    setErrors({})
  }

  const inputClassName =
    'rounded-xl border-slate-200 bg-white shadow-sm transition-all focus-visible:ring-2 focus-visible:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500 disabled:opacity-100'

  if (isLoading) {
    return (
      <main className="min-h-screen p-4 md:p-8" style={{ background: 'radial-gradient(1200px circle at 8% 2%, #bfdbfe 0%, #eff6ff 32%, #fefce8 100%)' }}>
        <div className="mx-auto max-w-7xl space-y-8">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => router.back()}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white/80" />
            ))}
          </div>
          <div className="space-y-4 rounded-3xl border border-slate-200 bg-white/90 p-8 shadow-sm">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-200" />
            ))}
          </div>
        </div>
      </main>
    )
  }

  if (error || !branchData) {
    return (
      <main className="min-h-screen p-4 md:p-8" style={{ background: 'radial-gradient(1200px circle at 8% 2%, #bfdbfe 0%, #eff6ff 32%, #fefce8 100%)' }}>
        <div className="mx-auto max-w-7xl">
          <Button variant="outline" onClick={() => router.back()} className="mb-6">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <div className="rounded-3xl border border-red-200 bg-red-50/95 p-8 shadow-sm">
            <div className="flex gap-3">
              <AlertCircle className="h-6 w-6 flex-shrink-0 text-red-600" />
              <div>
                <h2 className="font-semibold text-red-900">Failed to load branch</h2>
                <p className="mt-1 text-sm text-red-700">
                  {error instanceof Error ? error.message : 'Something went wrong'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen p-4 md:p-8" style={{ background: 'radial-gradient(1200px circle at 8% 2%, #bfdbfe 0%, #eff6ff 32%, #fefce8 100%)' }}>
      <div className="mx-auto max-w-7xl space-y-8">
        {/* Header */}
        <div className="rounded-3xl border border-white/60 bg-white/75 p-6 shadow-sm backdrop-blur-sm md:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <Button variant="ghost" size="icon" onClick={() => router.back()} className="rounded-xl bg-white/80 shadow-sm">
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                  <Building2 className="h-3.5 w-3.5" />
                  Branch Profile
                </div>
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-slate-900">{branchData.name}</h1>
                  <p className="mt-1 flex items-center gap-2 text-sm text-slate-600">
                    <MapPin className="h-4 w-4 text-slate-500" />
                    {branchData.city}, {branchData.country}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${branchData.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'
                      }`}
                  >
                    {branchData.isActive ? 'Active' : 'Inactive'}
                  </span>
                  {branchData.isHeadOffice && (
                    <span className="inline-flex items-center rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                      Head Office
                    </span>
                  )}
                </div>
              </div>
            </div>
            {!isEditing && (
              <Button
                onClick={() => setIsEditing(true)}
                className="rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-6 shadow-sm transition-all hover:from-blue-700 hover:to-indigo-700 hover:shadow-md"
              >
                Edit Branch
              </Button>
            )}
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: 'Team Members',
              value: branchData.totalUsers || 0,
              icon: <Users className="h-5 w-5 text-cyan-700" />,
              tone: 'bg-cyan-100',
            },
            {
              label: 'Customers',
              value: branchData.totalCustomers || 0,
              icon: <Building2 className="h-5 w-5 text-indigo-700" />,
              tone: 'bg-indigo-100',
            },
            {
              label: 'Warehouses',
              value: branchData.totalWarehouses || 0,
              icon: <BarChart3 className="h-5 w-5 text-amber-700" />,
              tone: 'bg-amber-100',
            },
            {
              label: 'Location',
              value: branchData.country,
              icon: <Globe className="h-5 w-5 text-emerald-700" />,
              tone: 'bg-emerald-100',
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-600">{stat.label}</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">{stat.value}</p>
                </div>
                <div className={`rounded-xl p-2.5 ${stat.tone}`}>{stat.icon}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Main Content */}
        <div className="rounded-3xl border border-slate-200 bg-white/95 shadow-sm">
          <Tabs defaultValue="details" className="w-full">
            <TabsList className="h-auto w-full rounded-t-3xl border-b border-slate-200 bg-slate-50 p-2">
              <TabsTrigger
                value="details"
                className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold data-[state=active]:bg-white data-[state=active]:text-blue-700 data-[state=active]:shadow-sm"
              >
                <Building2 className="h-4 w-4" />
                Details
              </TabsTrigger>
              <TabsTrigger
                value="settings"
                className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold data-[state=active]:bg-white data-[state=active]:text-blue-700 data-[state=active]:shadow-sm"
              >
                <BarChart3 className="h-4 w-4" />
                Settings
              </TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="space-y-6 p-6 md:p-8">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <label className="text-sm font-semibold text-slate-900">Branch Name</label>
                  <Input
                    type="text"
                    value={formData?.name || ''}
                    onChange={(e) => handleInputChange('name', e.target.value)}
                    disabled={!isEditing}
                    className={inputClassName}
                  />
                  {errors.name && <p className="text-xs text-red-600">{errors.name}</p>}
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label className="text-sm font-semibold text-slate-900">Address</label>
                  <Input
                    type="text"
                    value={formData?.address || ''}
                    onChange={(e) => handleInputChange('address', e.target.value)}
                    disabled={!isEditing}
                    className={inputClassName}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">City</label>
                  <Input
                    type="text"
                    value={formData?.city || ''}
                    onChange={(e) => handleInputChange('city', e.target.value)}
                    disabled={!isEditing}
                    className={inputClassName}
                  />
                  {errors.city && <p className="text-xs text-red-600">{errors.city}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">Country</label>
                  <Select
                    value={formData?.country || ''}
                    onValueChange={(value) => handleInputChange('country', value)}
                    disabled={!isEditing}
                  >
                    <SelectTrigger className={inputClassName} disabled={!isEditing}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRIES.map((country) => (
                        <SelectItem key={country} value={country}>
                          {country}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.country && <p className="text-xs text-red-600">{errors.country}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">Phone</label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="tel"
                      value={formData?.phone || ''}
                      onChange={(e) => handleInputChange('phone', e.target.value)}
                      disabled={!isEditing}
                      className={`${inputClassName} pl-9`}
                    />
                  </div>
                  {errors.phone && <p className="text-xs text-red-600">{errors.phone}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">Email</label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="email"
                      value={formData?.email || ''}
                      onChange={(e) => handleInputChange('email', e.target.value)}
                      disabled={!isEditing}
                      className={`${inputClassName} pl-9`}
                    />
                  </div>
                  {errors.email && <p className="text-xs text-red-600">{errors.email}</p>}
                </div>
              </div>

              {isEditing && (
                <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setIsEditing(false)
                      resetForm()
                    }}
                    className="flex-1 rounded-full"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleSave}
                    disabled={updateMutation.isPending}
                    className="flex-1 rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 shadow-sm transition-all hover:from-emerald-700 hover:to-teal-700"
                  >
                    {updateMutation.isPending ? (
                      <>
                        <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="mr-2 h-4 w-4" />
                        Save Changes
                      </>
                    )}
                  </Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="settings" className="space-y-6 p-6 md:p-8">
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex gap-3">
                  <AlertCircle className="h-5 w-5 flex-shrink-0 text-blue-600" />
                  <p className="text-sm text-blue-700">
                    {branchData.isHeadOffice
                      ? 'This is the head office branch and cannot be modified.'
                      : 'Branch configuration and additional settings.'}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Status</p>
                  <p className="mt-2 text-base font-semibold text-slate-900">
                    {branchData.isActive ? 'Branch is active' : 'Branch is inactive'}
                  </p>
                  <div
                    className={`mt-4 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${branchData.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'
                      }`}
                  >
                    {branchData.isActive ? 'Active' : 'Inactive'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Type</p>
                  <p className="mt-2 text-base font-semibold text-slate-900">
                    {branchData.isHeadOffice ? 'Head Office' : 'Regular Branch'}
                  </p>
                  <div
                    className={`mt-4 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${branchData.isHeadOffice ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-700'
                      }`}
                  >
                    {branchData.isHeadOffice ? 'Head Office' : 'Branch'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Created</p>
                  <p className="mt-2 text-base font-semibold text-slate-900">
                    {new Date(branchData.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </p>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </main>
  )
}
