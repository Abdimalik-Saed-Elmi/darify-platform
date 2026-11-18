"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api";
import { fetchOverrides, overridesKey } from "../../../_components/overrides-api";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import {
  Building,
  Mail,
  Phone,
  Globe,
  MapPin,
  CheckCircle,
  AlertCircle,
  Save,
  ArrowLeft,
  DollarSign,
  FileText,
  AlertTriangle,
  Clock,
} from "lucide-react";

type BusinessType = "REAL_ESTATE" | "PROPERTY_MANAGEMENT" | "DEVELOPER";

const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  REAL_ESTATE: "Real estate",
  PROPERTY_MANAGEMENT: "Property management",
  DEVELOPER: "Developer",
};

type Company = {
  id: string;
  name: string;
  code: string | null;
  phone: string;
  email: string;
  country: string;
  city: string;
  domain: string | null;
  address: string | null;
  taxNumber?: string | null;
  registrationNumber?: string | null;
  currency: string;
  timezone: string;
  isActive: boolean;
  maxBuildings: number;
  createdAt: string;
  updatedAt: string;
};

type CompanyAnalytics = {
  totalBookings: number;
  totalRevenue: number;
  avgBookingValue: number;
  conversionRate: number;
};

type CompanyFormData = {
  name: string;
  code: string;
  phone: string;
  email: string;
  country: string;
  city: string;
  domain: string;
  address: string;
  currency: string;
  timezone: string;
  taxNumber: string;
  registrationNumber: string;
  isActive: boolean;
  maxBuildings: number;
};

export default function EditCompanyPage() {
  const router = useRouter();
  const params = useParams();
  const queryClient = useQueryClient();
  const companyId = params.id as string;

  const [activeStep, setActiveStep] = useState<string>("company");
  const [formProgress, setFormProgress] = useState<number>(0);
  const [hasFormErrors, setHasFormErrors] = useState<boolean>(false);
  const [analytics, setAnalytics] = useState<CompanyAnalytics | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  const [formData, setFormData] = useState<CompanyFormData>({
    name: "",
    code: "",
    phone: "",
    email: "",
    country: "",
    city: "",
    domain: "",
    address: "",
    currency: "USD",
    timezone: "Africa/Mogadishu",
    taxNumber: "",
    registrationNumber: "",
    isActive: true,
    maxBuildings: 5,
  });

  // Check if there are non-empty error messages
  useEffect(() => {
    const actualErrors = Object.values(errors).filter(error => error && error.trim() !== '');
    setHasFormErrors(actualErrors.length > 0);
  }, [errors]);

  // Calculate form completion percentage
  const calculateProgress = () => {
    const requiredFields = [
      "name",
      "email",
      "phone",
      "country",
      "city",
      "currency",
      "timezone",
    ];
    const filledFields = requiredFields.filter(field =>
      formData[field as keyof CompanyFormData]
    );
    return Math.floor((filledFields.length / requiredFields.length) * 100);
  };


  // Fetch company data
  const { data: company, isLoading: companyLoading } = useQuery({
    queryKey: ['company', companyId],
    queryFn: async () => {
      const response = await apiFetch(`/api/v1/global/company/get-by-id/${companyId}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch company");
      }
      return response.data;
    },
    enabled: !!companyId,
  });

  // Fetch company analytics
  const { data: analyticsData } = useQuery({
    queryKey: ['company-analytics', companyId],
    queryFn: async () => {
      const response = await apiFetch(`/api/v1/global/company/analytics/${companyId}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch analytics");
      }
      return response.data;
    },
    enabled: !!companyId,
  });

  // Update company mutation
  const updateMutation = useMutation({
    mutationFn: async (data: CompanyFormData) => {
      toast.info("Processing company update...", {
        description: "Preparing your submission",
        position: "top-center",
        duration: 2000
      });

      // Create FormData to handle both JSON data and file uploads
      const formDataObj = new FormData();

      // Add all company data as individual form fields
      formDataObj.append("name", data.name);
      formDataObj.append("code", data.code);
      formDataObj.append("phone", data.phone);
      formDataObj.append("email", data.email.toLowerCase());
      formDataObj.append("country", data.country);
      formDataObj.append("city", data.city);
      formDataObj.append("currency", data.currency);
      formDataObj.append("timezone", data.timezone);
      if (data.domain?.trim()) formDataObj.append("domain", data.domain.trim());
      if (data.address?.trim()) formDataObj.append("address", data.address.trim());
      if (data.taxNumber?.trim()) formDataObj.append("taxNumber", data.taxNumber.trim());
      if (data.registrationNumber?.trim())
        formDataObj.append("registrationNumber", data.registrationNumber.trim());
      formDataObj.append("isActive", data.isActive ? "true" : "false");
      /*
       * `maxBuildings` IS NOT SENT (the owner, 18 November 2026, item 2: "take the write away").
       *
       * It was appended on every submit, so with the API now refusing the field - because the
       * allowance is the plan's included count plus granted overrides, not a column somebody types -
       * every edit from this form would have come back 400. The API refusal names the override route;
       * the panel below shows what the allowance is and where it came from.
       */

      try {
        const response = await apiFetch(`/api/v1/global/company/update/${companyId}`, {
          method: 'PUT',
          body: formDataObj,
        });

        if (!response.success) {
          // Create a structured error object with validation details
          const errorObj = new Error(response.error || "Failed to update company");
          (errorObj as any).errors = response.errors;
          (errorObj as any).response = response;
          throw errorObj;
        }
        return response.data;
      } catch (error: any) {
        console.error("Company update error:", error);
        throw error;
      }
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['company', companyId] });
      queryClient.invalidateQueries({ queryKey: ['companies'] });
      toast.success("Company updated successfully!", {
        description: `${data?.name || 'Company'} has been updated successfully`,
        position: "top-center",
        duration: 3000,
      });
      setTimeout(() => {
        router.push("/dashboard/global/companies");
      }, 1500);
    },
    onError: (error: any) => {
      // Handle validation errors
      if (error.errors) {
        const validationErrors: Record<string, string> = {};

        // Process validation errors from the server
        Object.keys(error.errors).forEach(field => {
          if (field !== '_errors' && error.errors[field]?._errors) {
            validationErrors[field] = error.errors[field]._errors[0];
          }
        });

        // Set field-specific errors
        setErrors(validationErrors);

        // Show specific validation error messages
        const errorMessages = Object.values(validationErrors);
        if (errorMessages.length > 0) {
          toast.error("Validation Error", {
            description: errorMessages.join(", "),
            position: "top-center",
            duration: 6000,
          });
        } else {
          toast.error("Failed to update company", {
            description: error.message || "Please check your inputs and try again",
            position: "top-center",
            duration: 5000,
          });
        }
      } else {
        // Handle other types of errors
        const errorMessage = error.message || error.response?.error || "Failed to update company";

        // Check for specific error types and set field errors
        if (errorMessage.toLowerCase().includes('company email already registered')) {
          setErrors(prev => ({ ...prev, email: "Company email is already registered" }));
        } else if (errorMessage.toLowerCase().includes('company code already registered')) {
          setErrors(prev => ({ ...prev, code: "Company code is already taken" }));
        }

        toast.error("Failed to update company", {
          description: errorMessage,
          position: "top-center",
          duration: 5000,
        });
      }
    }
  });

  // Toggle company status mutation
  const toggleStatusMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/global/company/toggle-status/${companyId}`, {
        method: 'PATCH',
      });
      if (!response.success) {
        throw new Error(response.error || "Failed to toggle company status");
      }
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['company', companyId] });
      queryClient.invalidateQueries({ queryKey: ['companies'] });
      toast.success("Company status updated successfully!");
    },
    onError: (error: any) => {
      console.error("Error toggling company status:", error);
      toast.error(error.message || "Failed to update company status");
    }
  });

  // Update form data when company data is loaded
  useEffect(() => {
    if (company) {
      const c = company as Company;
      setFormData({
        name: c.name || "",
        code: c.code || "",
        phone: c.phone || "",
        email: c.email || "",
        country: c.country || "",
        city: c.city || "",
        domain: c.domain || "",
        address: c.address || "",
        currency: c.currency || "USD",
        timezone: c.timezone || "Africa/Mogadishu",
        taxNumber: c.taxNumber || "",
        registrationNumber: c.registrationNumber || "",
        isActive: c.isActive ?? true,
        maxBuildings: typeof c.maxBuildings === "number" ? c.maxBuildings : 5,
      });

      setFormProgress(calculateProgress());
    }
  }, [company]);

  // Update analytics when data is loaded
  useEffect(() => {
    if (analyticsData) {
      setAnalytics(analyticsData as CompanyAnalytics);
    }
  }, [analyticsData]);

  /*
   * The allowance, read from the API's SINGLE billing calculation rather than worked out again here -
   * the rule `overrides-api.ts` states in its own header: "a sentence worked out twice is worked out
   * nowhere." `buildingAllowance` is already the plan's included count plus the live grants, clamped.
   */
  const allowanceQuery = useQuery({
    queryKey: overridesKey(companyId),
    queryFn: () => fetchOverrides(companyId),
    enabled: Boolean(companyId),
  });

  const allowanceSentence = (() => {
    const billing = allowanceQuery.data?.billing;
    if (!billing) return "Set by the plan and by granted overrides.";
    if (billing.unlimitedBuildings) return `Unlimited \u00b7 ${billing.buildingsUsed} in use`;
    const parts: string[] = [];
    const planName = billing.plan?.name;
    const included = billing.pinned?.maxBuildings;
    parts.push(
      included == null
        ? "No plan, so the company's own fallback applies"
        : `${included} included${planName ? ` by ${planName}` : ""}`,
    );
    /*
     * Each live grant on its own, with its date and its reason, because that is the whole reason this
     * door exists. The granter's NAME is not shown: CompanyOverride carries reason, startsOn and
     * revokedAt, and the API does not return who created it, so the sentence says when and why and
     * not by whom rather than inventing a name.
     */
    for (const o of allowanceQuery.data?.overrides ?? []) {
      if (o.kind !== "extra_buildings" || o.revokedAt || !o.buildings) continue;
      const when = new Date(o.startsOn).toLocaleDateString(undefined, { day: "numeric", month: "short" });
      parts.push(`+${o.buildings} granted ${when}${o.reason ? ` \u00b7 ${o.reason}` : ""}`);
    }
    return `${parts.join(" \u00b7 ")} = ${billing.buildingAllowance} allowed, ${billing.buildingsUsed} in use`;
  })();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    // Kept for any other numeric field this branch may serve; `maxBuildings` has no input any more.
    if (name === "maxBuildings") {
      const n = parseInt(value, 10);
      setFormData((prev) => ({
        ...prev,
        maxBuildings: Number.isNaN(n) ? prev.maxBuildings : Math.max(1, n),
      }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
    setFormProgress(calculateProgress());
  };

  const handleSelectChange = (name: string, value: string | boolean | number) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
    setFormProgress(calculateProgress());
  };

  const validateStep = (step: string): boolean => {
    const newErrors: Record<string, string> = {};

    // Enhanced email validation regex
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

    if (step === "company") {
      if (!formData.name.trim()) {
        newErrors.name = "Company name is required";
      }
      if (!formData.email.trim()) {
        newErrors.email = "Email is required";
      } else if (!emailRegex.test(formData.email)) {
        newErrors.email = "Please enter a valid email address";
      }
      if (!formData.phone.trim()) {
        newErrors.phone = "Phone number is required";
      } else if (formData.phone.length < 7) {
        newErrors.phone = "Phone number must be at least 7 characters";
      }
      if (!formData.country.trim()) {
        newErrors.country = "Country is required";
      }
      if (!formData.city.trim()) {
        newErrors.city = "City is required";
      }
      if (!formData.currency.trim()) {
        newErrors.currency = "Currency is required";
      }
      if (!formData.timezone.trim()) {
        newErrors.timezone = "Timezone is required";
      }
    }

    setErrors(newErrors);
    setHasFormErrors(Object.keys(newErrors).length > 0);

    if (Object.keys(newErrors).length > 0) {
      toast.error("Please fix the errors below", {
        description: "Some required fields are missing or invalid",
        position: "top-center",
        duration: 5000,
      });
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep(activeStep)) {
      setActiveStep(activeStep === "company" ? "company" : "company");
    }
  };


  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!validateStep('company')) return;

    // Update company data
    updateMutation.mutate(formData);
  };

  const handleToggleStatus = () => {
    toggleStatusMutation.mutate();
  };

  if (companyLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="text-center p-8">
        <AlertCircle className="mx-auto h-12 w-12 text-red-500 mb-4" />
        <h2 className="text-xl font-semibold mb-2">Company Not Found</h2>
        <p className="text-muted-foreground mb-4">The company you're looking for doesn't exist.</p>
        <Button onClick={() => router.push("/dashboard/global/companies")}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Companies
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100">
      <div className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="/dashboard/global">Dashboard</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink href="/dashboard/global/companies">Companies</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbPage>Edit Company</BreadcrumbPage>
            </BreadcrumbList>
          </Breadcrumb>

          <div className="mt-4 flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-blue-800 bg-clip-text text-transparent">
                Edit Company
              </h1>
              <p className="text-slate-600 mt-1">Update company information</p>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-sm text-slate-500">Form Progress</div>
                <div className="flex items-center gap-2">
                  <Progress value={formProgress} className="w-24 h-2" />
                  <span className="text-sm font-medium text-slate-700">{formProgress}%</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Error Summary */}
        <AnimatePresence>
          {hasFormErrors && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg"
            >
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle className="h-5 w-5 text-red-500" />
                <h3 className="font-medium text-red-800">Please fix the following errors:</h3>
              </div>
              <ul className="text-sm text-red-700 space-y-1">
                {Object.entries(errors).map(([field, error]) => (
                  <li key={field}>• {error}</li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="max-w-4xl mx-auto">
          <Card className="border shadow-xl bg-white overflow-hidden">
            <CardHeader className="bg-gradient-to-r from-blue-50 to-white border-b">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-2xl bg-gradient-to-r from-blue-700 to-blue-900 bg-clip-text text-transparent">Edit Company</CardTitle>
                  <CardDescription>Update company information.</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={(company as any).isActive ? "default" : "outline"} className={(company as any).isActive ? "bg-green-100 text-green-800 border-green-200" : ""}>
                    {(company as any).isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-6">
              <AnimatePresence mode="wait">
                {hasFormErrors && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="h-5 w-5 text-red-500" />
                      <h3 className="font-medium text-red-800">Please fix the following errors:</h3>
                    </div>
                    <ul className="text-sm text-red-700 space-y-1">
                      {Object.entries(errors).map(([field, error]) => (
                        <li key={field}>• {error}</li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>

              <form id="companyForm" onSubmit={handleSubmit} autoComplete="off" className="animate-fade-in">
                <Tabs value={activeStep} onValueChange={setActiveStep} className="w-full">
                  <TabsList className="grid grid-cols-1 mb-8 p-1 bg-blue-100 rounded-lg">
                    <TabsTrigger value="company" className="data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-md transition-all duration-200">
                      <Building className="w-4 h-4 mr-2" />
                      Company Details
                    </TabsTrigger>
                  </TabsList>

                  {/* Company Details Tab */}
                  <TabsContent value="company" className="space-y-6 mt-4 animate-slide-up">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <Label htmlFor="name" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Building className="h-4 w-4 text-blue-500" /> Company Name *
                        </Label>
                        <Input
                          id="name"
                          name="name"
                          value={formData.name}
                          onChange={handleInputChange}
                          placeholder="Enter company name"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.name ? "border-red-500" : ""}`}
                        />
                        {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="code" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Building className="h-4 w-4 text-blue-500" /> Company Code
                        </Label>
                        <Input
                          id="code"
                          name="code"
                          value={formData.code}
                          onChange={handleInputChange}
                          placeholder="Enter company code"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.code ? "border-red-500" : formData.code ? "bg-green-50 border-green-300" : ""
                            }`}
                        />
                        {errors.code && <p className="text-red-500 text-xs mt-1">{errors.code}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="phone" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Phone className="h-4 w-4 text-blue-500" /> Phone Number *
                        </Label>
                        <Input
                          id="phone"
                          name="phone"
                          value={formData.phone}
                          onChange={handleInputChange}
                          placeholder="Enter phone number"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.phone ? "border-red-500" : ""}`}
                        />
                        {errors.phone && <p className="text-red-500 text-xs mt-1">{errors.phone}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="email" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Mail className="h-4 w-4 text-blue-500" /> Email Address *
                        </Label>
                        <Input
                          id="email"
                          name="email"
                          type="email"
                          value={formData.email}
                          onChange={handleInputChange}
                          placeholder="company@example.com"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.email ? "border-red-500" : ""}`}
                        />
                        {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="country" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Globe className="h-4 w-4 text-blue-500" /> Country *
                        </Label>
                        <Input
                          id="country"
                          name="country"
                          value={formData.country}
                          onChange={handleInputChange}
                          placeholder="Enter country"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.country ? "border-red-500" : ""}`}
                        />
                        {errors.country && <p className="text-red-500 text-xs mt-1">{errors.country}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="city" className="flex items-center gap-2 text-blue-700 font-medium">
                          <MapPin className="h-4 w-4 text-blue-500" /> City *
                        </Label>
                        <Input
                          id="city"
                          name="city"
                          value={formData.city}
                          onChange={handleInputChange}
                          placeholder="Enter city"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.city ? "border-red-500" : ""}`}
                        />
                        {errors.city && <p className="text-red-500 text-xs mt-1">{errors.city}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="currency" className="flex items-center gap-2 text-blue-700 font-medium">
                          <DollarSign className="h-4 w-4 text-blue-500" /> Currency *
                        </Label>
                        <Input
                          id="currency"
                          name="currency"
                          value={formData.currency}
                          onChange={handleInputChange}
                          placeholder="USD"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.currency ? "border-red-500" : ""}`}
                        />
                        {errors.currency && <p className="text-red-500 text-xs mt-1">{errors.currency}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="timezone" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Clock className="h-4 w-4 text-blue-500" /> Timezone *
                        </Label>
                        <Input
                          id="timezone"
                          name="timezone"
                          value={formData.timezone}
                          onChange={handleInputChange}
                          placeholder="Africa/Mogadishu"
                          className={`bg-white focus:ring-2 focus:ring-blue-200 transition-all ${errors.timezone ? "border-red-500" : ""}`}
                        />
                        {errors.timezone && <p className="text-red-500 text-xs mt-1">{errors.timezone}</p>}
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="domain" className="flex items-center gap-2 text-blue-700 font-medium">
                          <Globe className="h-4 w-4 text-blue-500" /> Domain
                        </Label>
                        <Input
                          id="domain"
                          name="domain"
                          value={formData.domain}
                          onChange={handleInputChange}
                          placeholder="example.com"
                          className="bg-white focus:ring-2 focus:ring-blue-200 transition-all"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="taxNumber" className="flex items-center gap-2 text-blue-700 font-medium">
                          <FileText className="h-4 w-4 text-blue-500" /> Tax number
                        </Label>
                        <Input
                          id="taxNumber"
                          name="taxNumber"
                          value={formData.taxNumber}
                          onChange={handleInputChange}
                          placeholder="Optional"
                          className="bg-white focus:ring-2 focus:ring-blue-200 transition-all"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="registrationNumber" className="flex items-center gap-2 text-blue-700 font-medium">
                          <FileText className="h-4 w-4 text-blue-500" /> Registration number
                        </Label>
                        <Input
                          id="registrationNumber"
                          name="registrationNumber"
                          value={formData.registrationNumber}
                          onChange={handleInputChange}
                          placeholder="Optional"
                          className="bg-white focus:ring-2 focus:ring-blue-200 transition-all"
                        />
                      </div>

                      {/*
                        THE ALLOWANCE IS SHOWN, NOT TYPED (the owner, 18 November 2026, item 2).
                        "Two doors to a price means the one that asks for a reason gets skipped." It
                        was a number input that wrote straight onto the Company; the only way to
                        change it now is an override, which records the reason, the dates and who
                        granted it.
                      */}
                      <div className="space-y-2">
                        <Label className="flex items-center gap-2 text-blue-700 font-medium">
                          <Building className="h-4 w-4 text-blue-500" /> Building allowance
                        </Label>
                        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                          {allowanceQuery.isPending ? (
                            <p className="text-sm text-slate-500">Reading the plan and the grants…</p>
                          ) : allowanceQuery.isError ? (
                            <p className="text-sm text-slate-500">
                              The allowance could not be read just now. It is set by the plan and by granted overrides.
                            </p>
                          ) : (
                            <p className="text-sm font-medium text-slate-900">{allowanceSentence}</p>
                          )}
                          <p className="mt-1 text-xs text-slate-500">
                            Set by the plan’s included count plus granted overrides. To widen it, grant an
                            extra-buildings override on this company’s selling page — a grant records its reason,
                            its dates and who gave it.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2 col-span-2">
                        <Label htmlFor="address" className="flex items-center gap-2 text-blue-700 font-medium">
                          <MapPin className="h-4 w-4 text-blue-500" /> Address
                        </Label>
                        <Textarea
                          id="address"
                          name="address"
                          value={formData.address}
                          onChange={handleInputChange}
                          placeholder="Enter company address"
                          rows={3}
                          className="bg-white focus:ring-2 focus:ring-blue-200 transition-all resize-none"
                        />
                      </div>

                      <div className="space-y-2 flex items-center">
                        <div className="flex-1">
                          <Label htmlFor="isActive" className="flex items-center gap-2 mb-2 text-blue-700 font-medium">
                            <CheckCircle className="h-4 w-4 text-blue-500" /> Company Status
                          </Label>
                          <div className="flex items-center space-x-3 bg-blue-50 p-3 rounded-md">
                            <Switch
                              id="isActive"
                              checked={formData.isActive}
                              onCheckedChange={(checked) => handleSelectChange("isActive", checked)}
                              className="data-[state=checked]:bg-green-500"
                            />
                            <Label htmlFor="isActive" className={formData.isActive ? "text-green-700 font-medium" : "text-blue-500"}>
                              {formData.isActive ? 'Active' : 'Inactive'}
                            </Label>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* <div className="flex justify-end pt-6">
                            <Button
                              type="button"
                          onClick={handleNextStep}
                          className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white shadow-md hover:shadow-lg transition-all"
                            >
                          Next Step <ArrowRight className="h-4 w-4" />
                            </Button>
                      </div> */}
                  </TabsContent>
                </Tabs>
              </form>
              {/* <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                  className="space-y-6"
                >
                  <div className="text-center mb-8">
                    <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                      <CheckCircle className="h-8 w-8 text-green-600" />
                                  </div>
                    <h2 className="text-2xl font-bold text-blue-800">Ready to Update</h2>
                    <p className="text-blue-500 mt-1">Please review the company details before continuing</p>
                                    </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <Card className="border shadow-md hover:shadow-lg transition-shadow">
                      <CardHeader className="bg-gradient-to-r from-blue-50 to-white border-b">
                        <CardTitle className="text-lg flex items-center text-blue-800">
                          <Building className="h-5 w-5 mr-2 text-blue-600" /> Company Details
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-3 p-5">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="text-sm text-blue-500">Type</div>
                          <div className="font-medium text-blue-800">
                            {formData.type === 'airline' ? 'Airline' : 
                             formData.type === 'agency' ? 'Agency' : 
                             formData.type === 'government' ? 'Government' : 'Unknown'}
                                    </div>
                          <div className="text-sm text-blue-500">Name</div>
                          <div className="font-medium text-blue-800">{formData.name}</div>
                          <div className="text-sm text-blue-500">Code</div>
                          <div className="font-medium text-blue-800">{formData.code || '-'}</div>
                          <div className="text-sm text-blue-500">Phone</div>
                          <div className="font-medium text-blue-800">{formData.phone}</div>
                          <div className="text-sm text-blue-500">Email</div>
                          <div className="font-medium text-blue-800">{formData.email}</div>
                          <div className="text-sm text-blue-500">Manager</div>
                          <div className="font-medium text-blue-800">{formData.manager}</div>
                          <div className="text-sm text-blue-500">Max Branches</div>
                          <div className="font-medium text-blue-800">{formData.maxBranches || '-'}</div>
                          <div className="text-sm text-blue-500">Status</div>
                          <div className="font-medium">
                            <Badge variant={formData.isActive ? "default" : "outline"} className={formData.isActive ? "bg-green-100 text-green-800 border-green-200" : ""}>
                              {formData.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                                </div>
                              </div>
                        {(formData.domain || formData.address) && (
                          <div className="pt-3 border-t">
                            {formData.domain && (
                              <div className="mb-2">
                                <div className="text-sm text-blue-500">Domain</div>
                                <div className="font-medium text-blue-800">{formData.domain}</div>
                            </div>
                            )}
                            {formData.address && (
                                        <div>
                                <div className="text-sm text-blue-500">Address</div>
                                <div className="font-medium text-blue-800">{formData.address}</div>
                                  </div>
                                )}
                                    </div>
                                  )}
                            </CardContent>
                          </Card>
                            </div>
                </motion.div> */}
            </CardContent>

            <CardFooter className="flex justify-between border-t p-6 bg-gradient-to-r from-blue-50 to-white">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/dashboard/global/companies")}
                className="border-blue-200 hover:bg-blue-50 transition-colors"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                form="companyForm"
                disabled={updateMutation.isPending}
                className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white shadow-md hover:shadow-lg transition-all"
              >
                {updateMutation.isPending ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    <span>Update Company</span>
                  </>
                )}
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
}