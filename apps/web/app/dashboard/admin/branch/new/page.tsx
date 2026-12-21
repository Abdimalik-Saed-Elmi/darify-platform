'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { AlertCircle, ArrowRight, Building2, Users, Check } from 'lucide-react'
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from '@/lib/password-rules';

type BranchFormData = {
  name: string
  address: string
  city: string
  country: string
  phone: string
  email: string
  isHeadOffice: boolean
}

type BranchUser = {
  id: string
  name: string
  email: string
  password: string
  role: 'MANAGER' | 'CASHIER' | 'STOREKEEPER'
}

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

export default function NewBranchPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [activeStep, setActiveStep] = useState<'branch' | 'manager'>('branch')
  const [formProgress, setFormProgress] = useState(0)

  const [branchData, setBranchData] = useState<BranchFormData>({
    name: '',
    address: '',
    city: '',
    country: '',
    phone: '',
    email: '',
    isHeadOffice: false,
  })

  const [manager, setManager] = useState<BranchUser>({
    id: '1',
    name: '',
    email: '',
    password: '',
    role: 'MANAGER',
  })

  const [errors, setErrors] = useState<Record<string, string>>({})
  const [passwordStrength, setPasswordStrength] = useState(0)

  useEffect(() => {
    const requiredFields = ['name', 'city', 'country', 'phone', 'email']
    const filledFields = requiredFields.filter((field) => branchData[field as keyof BranchFormData])
    setFormProgress(Math.floor((filledFields.length / requiredFields.length) * 100))
  }, [branchData])

  const evaluatePasswordStrength = (password: string) => {
    if (!password) return 0
    let strength = 0
    if (password.length >= PASSWORD_MIN) strength += 25
    else if (password.length >= 6) strength += 15
    if (/[A-Z]/.test(password)) strength += 25
    if (/[0-9]/.test(password)) strength += 25
    if (/[^A-Za-z0-9]/.test(password)) strength += 25
    return Math.min(strength, 100)
  }

  const validateBranchStep = (): boolean => {
    const newErrors: Record<string, string> = {}

    if (!branchData.name.trim()) newErrors.name = 'Branch name is required'
    if (!branchData.city.trim()) newErrors.city = 'City is required'
    if (!branchData.country.trim()) newErrors.country = 'Country is required'
    if (!branchData.phone.trim()) newErrors.phone = 'Phone is required'
    if (!branchData.email.trim()) newErrors.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(branchData.email))
      newErrors.email = 'Please enter a valid email'

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const validateManagerStep = (): boolean => {
    const newErrors: Record<string, string> = {}

    if (!manager.name.trim()) newErrors.managerName = 'Manager name is required'
    if (!manager.email.trim()) newErrors.managerEmail = 'Manager email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manager.email))
      newErrors.managerEmail = 'Please enter a valid email'
    if (!manager.password.trim()) newErrors.password = 'Password is required'
    else if (manager.password.length < PASSWORD_MIN)
      newErrors.password = PASSWORD_TOO_SHORT

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      // Create branch
      const branchResponse = await apiFetch('/api/v1/admin/branches', {
        method: 'POST',
        body: JSON.stringify(branchData),
      })

      if (!branchResponse.success) {
        throw new Error(branchResponse.error || 'Failed to create branch')
      }

      const branchId = (branchResponse.data as any)?.id

      // Create branch manager
      if (manager.name) {
        const managerResponse = await apiFetch(`/api/v1/admin/branches/${branchId}/users`, {
          method: 'POST',
          body: JSON.stringify({
            name: manager.name,
            email: manager.email,
            password: manager.password,
            role: 'MANAGER',
          }),
        })

        if (!managerResponse.success) {
          console.warn('Branch created but failed to create manager:', managerResponse.error)
        }
      }

      return branchResponse.data
    },
    onSuccess: async (data) => {
      adminToast({
        title: 'Branch created successfully',
        description: `${branchData.name} is now ready to use.`,
      })
      const createdId =
        data && typeof data === 'object' && 'id' in data
          ? String((data as { id: string }).id)
          : undefined
      await invalidateBranchRelatedCaches(queryClient, {
        branchId: createdId,
      })
      router.push('/dashboard/admin/branch')
    },
    onError: (error: any) => {
      adminToast({
        title: 'Error',
        description: error.message || 'Failed to create branch',
        variant: 'destructive',
      })
    },
  })

  const handleBranchInputChange = (field: keyof BranchFormData, value: any) => {
    setBranchData((prev) => ({
      ...prev,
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

  const handleManagerInputChange = (field: keyof BranchUser, value: any) => {
    setManager((prev) => ({
      ...prev,
      [field]: value,
    }))

    if (field === 'password') {
      setPasswordStrength(evaluatePasswordStrength(value))
    }

    if (errors[field === 'name' ? 'managerName' : field === 'email' ? 'managerEmail' : field]) {
      setErrors((prev) => {
        const newErrors = { ...prev }
        const errorKey = field === 'name' ? 'managerName' : field === 'email' ? 'managerEmail' : field
        delete newErrors[errorKey]
        return newErrors
      })
    }
  }

  const handleNextStep = () => {
    if (validateBranchStep()) {
      setActiveStep('manager')
    }
  }

  const handleSubmit = () => {
    if (validateManagerStep()) {
      createMutation.mutate()
    }
  }

  return (
    <>
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-gradient-to-r from-gradient-start via-gradient-middle to-gradient-end shadow-sm px-6 md:px-8">
        <div className="flex items-center gap-2">
          <Building2 className="h-6 w-6 text-blue-600" />
          <div>
            <h2 className="text-lg font-bold text-slate-900">Create New Branch</h2>
            <p className="text-xs text-slate-600">Set up a new branch with manager account</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => router.back()}>
          <ArrowRight className="h-4 w-4 mr-2" />
          Back
        </Button>
      </header>

      {/* Main Content */}
      <div className="flex flex-1 flex-col gap-6 p-6 md:p-10 bg-gradient-to-b from-slate-50/50 to-white">
        <div className="mx-auto w-full max-w-4xl space-y-8">
          {/* Progress Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
                {activeStep === 'branch' ? 'Branch Information' : 'Manager Account'}
              </h1>
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-700">
                  Step {activeStep === 'branch' ? '1' : '2'} of 2
                </span>
                <span className="text-slate-600">{formProgress}%</span>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden shadow-sm">
              <div
                className="h-2 rounded-full bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 transition-all duration-300"
                style={{ width: `${formProgress}%` }}
              />
            </div>
          </div>

          {/* Form Section */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex border-b border-slate-200 bg-slate-50/50">
              <button
                onClick={() => setActiveStep('branch')}
                className={`flex-1 flex items-center justify-center gap-2 py-4 px-6 font-semibold transition-all border-b-2 ${activeStep === 'branch'
                    ? 'border-blue-600 text-blue-600 bg-blue-50/30'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Building2 className="h-5 w-5" />
                <span>Branch Details</span>
              </button>
              <button
                onClick={() => setActiveStep('manager')}
                className={`flex-1 flex items-center justify-center gap-2 py-4 px-6 font-semibold transition-all border-b-2 ${activeStep === 'manager'
                    ? 'border-blue-600 text-blue-600 bg-blue-50/30'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Users className="h-5 w-5" />
                <span>Manager Account</span>
              </button>
            </div>

            {/* Branch Info Tab */}
            {activeStep === 'branch' && (
              <div className="p-8 md:p-10 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-sm font-semibold text-slate-900">Branch Name *</label>
                    <Input
                      type="text"
                      placeholder="e.g., Downtown Branch"
                      value={branchData.name}
                      onChange={(e) => handleBranchInputChange('name', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.name && <p className="text-xs font-medium text-red-600">{errors.name}</p>}
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label className="text-sm font-semibold text-slate-900">Address</label>
                    <Input
                      type="text"
                      placeholder="Street address"
                      value={branchData.address}
                      onChange={(e) => handleBranchInputChange('address', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">City *</label>
                    <Input
                      type="text"
                      placeholder="City"
                      value={branchData.city}
                      onChange={(e) => handleBranchInputChange('city', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.city && <p className="text-xs font-medium text-red-600">{errors.city}</p>}
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Country *</label>
                    <Select value={branchData.country} onValueChange={(value) => handleBranchInputChange('country', value)}>
                      <SelectTrigger className="rounded-lg border-slate-300 bg-white shadow-sm">
                        <SelectValue placeholder="Select country" />
                      </SelectTrigger>
                      <SelectContent>
                        {COUNTRIES.map((country) => (
                          <SelectItem key={country} value={country}>
                            {country}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.country && <p className="text-xs font-medium text-red-600">{errors.country}</p>}
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Phone *</label>
                    <Input
                      type="tel"
                      placeholder="+1 (555) 000-0000"
                      value={branchData.phone}
                      onChange={(e) => handleBranchInputChange('phone', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.phone && <p className="text-xs font-medium text-red-600">{errors.phone}</p>}
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Email *</label>
                    <Input
                      type="email"
                      placeholder="branch@company.com"
                      value={branchData.email}
                      onChange={(e) => handleBranchInputChange('email', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.email && <p className="text-xs font-medium text-red-600">{errors.email}</p>}
                  </div>
                </div>

                <div className="flex gap-3 pt-6 border-t border-slate-200">
                  <Button
                    variant="outline"
                    onClick={() => router.back()}
                    className="px-8 py-2 rounded-lg font-semibold"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleNextStep}
                    className="flex-1 px-8 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 font-semibold text-white shadow-md hover:shadow-lg transition-all"
                  >
                    Continue to Manager <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {/* Manager Tab */}
            {activeStep === 'manager' && (
              <div className="p-8 md:p-10 space-y-6">
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
                  <div className="flex gap-3">
                    <AlertCircle className="h-5 w-5 flex-shrink-0 text-blue-600 mt-0.5" />
                    <div>
                      <p className="font-semibold text-blue-900 text-sm">Branch Manager Setup</p>
                      <p className="text-xs text-blue-700 mt-1">
                        Create the initial branch manager account. This user will have full access to manage branch operations.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Manager Name *</label>
                    <Input
                      type="text"
                      placeholder="Full name"
                      value={manager.name}
                      onChange={(e) => handleManagerInputChange('name', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.managerName && <p className="text-xs font-medium text-red-600">{errors.managerName}</p>}
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Manager Email *</label>
                    <Input
                      type="email"
                      placeholder="manager@branch.com"
                      value={manager.email}
                      onChange={(e) => handleManagerInputChange('email', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {errors.managerEmail && <p className="text-xs font-medium text-red-600">{errors.managerEmail}</p>}
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label className="text-sm font-semibold text-slate-900">Password *</label>
                    <Input
                      type="password"
                      placeholder={`Minimum ${PASSWORD_MIN} characters`}
                      value={manager.password}
                      onChange={(e) => handleManagerInputChange('password', e.target.value)}
                      className="rounded-lg border-slate-300 bg-white shadow-sm focus:ring-2 focus:ring-blue-500/20"
                    />
                    {manager.password && (
                      <div className="mt-3 space-y-2">
                        <div className="flex gap-1">
                          {[0, 25, 50, 75, 100].map((threshold, i) => (
                            <div
                              key={i}
                              className={`h-2 flex-1 rounded-full transition-all ${passwordStrength > threshold
                                  ? passwordStrength > 75
                                    ? 'bg-emerald-500'
                                    : passwordStrength > 50
                                      ? 'bg-blue-500'
                                      : 'bg-amber-500'
                                  : 'bg-slate-200'
                                }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs font-medium text-slate-600">
                          Strength: <span className={`font-bold ${passwordStrength < 25 ? 'text-red-600'
                              : passwordStrength < 50 ? 'text-amber-600'
                                : passwordStrength < 75 ? 'text-blue-600'
                                  : 'text-emerald-600'
                            }`}>
                            {passwordStrength < 25 ? 'Weak' : passwordStrength < 50 ? 'Fair' : passwordStrength < 75 ? 'Good' : 'Strong'}
                          </span>
                        </p>
                      </div>
                    )}
                    {errors.password && <p className="text-xs font-medium text-red-600">{errors.password}</p>}
                  </div>
                </div>

                <div className="flex gap-3 pt-6 border-t border-slate-200">
                  <Button
                    variant="outline"
                    onClick={() => setActiveStep('branch')}
                    className="px-8 py-2 rounded-lg font-semibold"
                  >
                    Back
                  </Button>
                  <Button
                    onClick={handleSubmit}
                    disabled={createMutation.isPending}
                    className="flex-1 px-8 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50"
                  >
                    {createMutation.isPending ? (
                      <>
                        <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent inline-block" />
                        Creating Branch...
                      </>
                    ) : (
                      <>
                        <Check className="mr-2 h-4 w-4 inline-block" />
                        Create Branch
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
