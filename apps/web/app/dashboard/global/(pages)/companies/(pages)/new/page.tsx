"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import {
    Building2,
    Mail,
    Phone,
    User,
    Shield,
    Globe,
    MapPin,
    CheckCircle2,
    AlertCircle,
    RefreshCw,
    Copy,
    FileText,
    Image as ImageIcon,
    UploadCloud,
    Trash2,
    Eye,
    EyeOff,
    ChevronLeft,
    ChevronRight,
    Check,
    Info,
    Plus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type CompanyFormData = {
    businessType: "REAL_ESTATE" | "PROPERTY_MANAGEMENT" | "DEVELOPER";
    country: string;
    city: string;
    domain?: string;
    taxNumber?: string;
    registrationNumber?: string;
    currency: string;
    timezone: string;
    name: string;
    code: string;
    phone: string;
    email: string;
    logo: string;
    logoFile?: File | null;
    documents: { id: string; name: string; file: File | null }[];
    address: string;
    isActive: boolean;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    superAdminName: string;
    superAdminEmail: string;
    password: string;
    /** Phase 6: the plan this company starts on. Empty means "decide later", which is allowed. */
    planId: string;
};

/** What GET /api/v1/global/plans returns, of what this page needs. */
type PlanRow = {
    id: string;
    name: string;
    monthlyPrice: number;
    setupPrice: number;
    maxBuildings: number;
    maxUnits: number;
    maxStaffUsers: number;
    isActive: boolean;
};

type StepId = "company" | "documents" | "plan" | "admin" | "review";

/**
 * Phase 6 (R10-F16, decided on its default): "a guided sequence: company, then plan, then
 * entitlements, then integrations, then an invitation by which the admin sets their own password".
 * The plan step is the one that was missing - a company was created with no plan at all, and
 * somebody had to remember to assign one afterwards from a different screen.
 */
const STEPS: { id: StepId; title: string; description: string }[] = [
    { id: "company", title: "Company details", description: "Basic information & contact" },
    { id: "documents", title: "Branding & docs", description: "Logo and legal documents" },
    { id: "plan", title: "Plan", description: "What they are entitled to" },
    { id: "admin", title: "Administrator", description: "Who gets the invitation" },
    { id: "review", title: "Review & submit", description: "Verify before creating" },
];

const REQUIRED_FIELDS: (keyof CompanyFormData)[] = [
    "businessType", "name", "email", "phone", "country", "city",
    "currency", "timezone", "superAdminName", "superAdminEmail",
];

// ------------------------------------------------------------------
// Reusable Field component — professional look, consistent across form
// ------------------------------------------------------------------
function Field({
    label,
    htmlFor,
    required,
    error,
    hint,
    children,
}: {
    label: string;
    htmlFor?: string;
    required?: boolean;
    error?: string;
    hint?: string;
    children: React.ReactNode;
}) {
    return (
        <div className="space-y-1.5">
            <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
                {label}
                {required && <span className="text-red-500 ml-0.5">*</span>}
            </Label>
            {children}
            {error ? (
                <p className="flex items-start gap-1 text-xs text-red-600">
                    <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
                    <span>{error}</span>
                </p>
            ) : hint ? (
                <p className="text-xs text-slate-500">{hint}</p>
            ) : null}
        </div>
    );
}

/**
 * A plan's allowance, in words a person can read out to a client. The plans carry -1 for
 * "unlimited" (and 0 reads the same way on a limit nobody set), and the owner's rule is that no
 * screen ever prints a negative number as a limit.
 */
function allowance(value: number | null | undefined, noun: string): string {
    if (value === null || value === undefined || value < 0) return `Unlimited ${noun}s`;
    return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

/**
 * Phase 6: a password for an account nobody will ever sign in to with it. It satisfies the API's
 * rules so the row is never a weak password waiting to be guessed, and it is thrown away the moment
 * the request is sent - it is not stored, shown, copied or e-mailed.
 */
function unguessablePassword(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const body = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "");
    return `Aa1!${body}`;
}

const baseInput =
    "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";
const inputError = "border-red-300 focus-visible:ring-red-200 focus-visible:border-red-500";

export default function NewCompanyPage() {
    const router = useRouter();
    const queryClient = useQueryClient();

    const [activeStep, setActiveStep] = useState<StepId>("company");
    /** Phase 6: the invitation link, when no e-mail could carry it. */
    const [handover, setHandover] = useState<{ link: string; expires: string } | null>(null);

    // Phase 6: the plans to choose from. A platform with no plan yet still onboards - the step says
    // so and the company starts with none, which is what happens today for every company.
    const { data: plans = [], isLoading: plansLoading } = useQuery({
        queryKey: ["global", "plans", "onboarding"],
        queryFn: async () => {
            const res = await apiFetch<{ plans?: PlanRow[] }>("/api/v1/global/plans");
            if (!res.success || !res.data) return [] as PlanRow[];
            return (res.data.plans ?? []).filter((p) => p.isActive);
        },
        staleTime: 5 * 60 * 1000,
    });
    const [showPassword, setShowPassword] = useState(false);
    const [isGeneratingCode, setIsGeneratingCode] = useState(false);
    const [logoPreview, setLogoPreview] = useState<string | null>(null);

    const [formData, setFormData] = useState<CompanyFormData>({
        businessType: "PROPERTY_MANAGEMENT",
        country: "",
        city: "",
        domain: "",
        taxNumber: "",
        registrationNumber: "",
        currency: "USD",
        timezone: "Africa/Mogadishu",
        name: "",
        code: "",
        phone: "",
        email: "",
        logo: "",
        logoFile: null,
        documents: [{ id: "doc-1", name: "Business License", file: null }],
        address: "",
        isActive: true,
        primaryColor: null,
        secondaryColor: null,
        superAdminName: "",
        superAdminEmail: "",
        password: "",
        planId: "",
    });

    const [errors, setErrors] = useState<Record<string, string>>({});

    // -----------------------------------------------------------------
    // Derived
    // -----------------------------------------------------------------
    const progress = useMemo(() => {
        const filled = REQUIRED_FIELDS.filter((f) => !!formData[f]).length;
        return Math.round((filled / REQUIRED_FIELDS.length) * 100);
    }, [formData]);

    const passwordStrength = useMemo(() => {
        const pw = formData.password;
        if (!pw) return 0;
        let s = 0;
        if (pw.length >= 8) s += 25;
        else if (pw.length >= 6) s += 15;
        if (/[A-Z]/.test(pw)) s += 25;
        if (/[0-9]/.test(pw)) s += 25;
        if (/[^A-Za-z0-9]/.test(pw)) s += 25;
        return Math.min(s, 100);
    }, [formData.password]);

    const passwordLabel =
        passwordStrength === 0
            ? ""
            : passwordStrength < 40
                ? "Weak"
                : passwordStrength < 70
                    ? "Medium"
                    : "Strong";

    const passwordColor =
        passwordStrength < 40
            ? "bg-red-500"
            : passwordStrength < 70
                ? "bg-amber-500"
                : "bg-emerald-500";

    // -----------------------------------------------------------------
    // Handlers
    // -----------------------------------------------------------------
    const setField = <K extends keyof CompanyFormData>(name: K, value: CompanyFormData[K]) => {
        setFormData((prev) => ({ ...prev, [name]: value }));
        if (errors[name as string]) {
            setErrors((prev) => ({ ...prev, [name as string]: "" }));
        }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setField(name as keyof CompanyFormData, value as never);

        if (name === "email" || name === "superAdminEmail") {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
            if (value && !emailRegex.test(value)) {
                setErrors((prev) => ({ ...prev, [name]: "Invalid email format" }));
            }
        }
    };

    const addDocument = () => {
        setFormData((prev) => ({
            ...prev,
            documents: [...prev.documents, { id: `doc-${Date.now()}`, name: "", file: null }],
        }));
    };

    const removeDocument = (id: string) => {
        setFormData((prev) => ({
            ...prev,
            documents: prev.documents.filter((d) => d.id !== id),
        }));
    };

    const updateDocumentName = (id: string, name: string) => {
        setFormData((prev) => ({
            ...prev,
            documents: prev.documents.map((d) => (d.id === id ? { ...d, name } : d)),
        }));
    };

    const updateDocumentFile = (id: string, file: File | null) => {
        setFormData((prev) => ({
            ...prev,
            documents: prev.documents.map((d) => (d.id === id ? { ...d, file } : d)),
        }));
    };

    const validateFile = (file: File) => {
        const maxSize = 10 * 1024 * 1024;
        const allowed = ["image/jpeg", "image/png", "image/gif", "application/pdf"];
        if (file.size > maxSize) {
            toast.error("File too large", { description: "Maximum allowed is 10MB." });
            return false;
        }
        if (!allowed.includes(file.type)) {
            toast.error("Invalid file type", { description: "Only PDF, JPG, PNG, GIF accepted." });
            return false;
        }
        return true;
    };

    const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!validateFile(file)) return;
        setField("logoFile", file);
        setLogoPreview(URL.createObjectURL(file));
    };

    const handleDocumentFileChange = (e: React.ChangeEvent<HTMLInputElement>, id: string) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!validateFile(file)) return;
        updateDocumentFile(id, file);
    };

    const generateCompanyCode = async () => {
        if (!formData.name) {
            toast.error("Please enter a company name first");
            return;
        }
        setIsGeneratingCode(true);
        await new Promise((r) => setTimeout(r, 300));
        const prefix =
            formData.businessType === "REAL_ESTATE"
                ? "RE"
                : formData.businessType === "PROPERTY_MANAGEMENT"
                    ? "PM"
                    : "DV";
        const initials = formData.name
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => w[0])
            .join("")
            .toUpperCase();
        const year = new Date().getFullYear().toString().slice(2);
        const code = `${prefix}${initials}${year}`.slice(0, 8);
        setField("code", code);
        setIsGeneratingCode(false);
        toast.success(`Generated code: ${code}`);
    };

    const copyCode = async () => {
        if (!formData.code) return;
        await navigator.clipboard.writeText(formData.code);
        toast.success("Code copied to clipboard");
    };

    // -----------------------------------------------------------------
    // Validation
    // -----------------------------------------------------------------
    const validateStep = (step: StepId): boolean => {
        const e: Record<string, string> = {};
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

        if (step === "company") {
            if (!formData.businessType) e.businessType = "Business type is required";
            if (!formData.name) e.name = "Company name is required";
            if (!formData.email) e.email = "Company email is required";
            else if (!emailRegex.test(formData.email)) e.email = "Invalid email format";
            if (!formData.phone) e.phone = "Phone number is required";
            if (!formData.country) e.country = "Country is required";
            if (!formData.city) e.city = "City is required";
            if (!formData.currency) e.currency = "Currency is required";
            if (!formData.timezone) e.timezone = "Timezone is required";
            if (formData.domain) {
                try {
                    new URL(formData.domain);
                } catch {
                    e.domain = "Domain must be a valid URL";
                }
            }
        }
        if (step === "admin") {
            if (!formData.superAdminName) e.superAdminName = "Admin name is required";
            if (!formData.superAdminEmail) e.superAdminEmail = "Admin email is required";
            else if (!emailRegex.test(formData.superAdminEmail))
                e.superAdminEmail = "Invalid email format";
        }

        if (Object.keys(e).length > 0) {
            setErrors((prev) => ({ ...prev, ...e }));
            return false;
        }
        return true;
    };

    const goToStep = (id: StepId) => {
        // Allow navigating to any previous step freely, gate forward jumps
        const currentIdx = STEPS.findIndex((s) => s.id === activeStep);
        const targetIdx = STEPS.findIndex((s) => s.id === id);
        if (targetIdx <= currentIdx) {
            setActiveStep(id);
            return;
        }
        // Going forward — validate everything between
        for (let i = currentIdx; i < targetIdx; i++) {
            if (!validateStep(STEPS[i].id)) {
                setActiveStep(STEPS[i].id);
                return;
            }
        }
        setActiveStep(id);
    };

    const handleNext = () => {
        if (!validateStep(activeStep)) return;
        const idx = STEPS.findIndex((s) => s.id === activeStep);
        if (idx < STEPS.length - 1) {
            setActiveStep(STEPS[idx + 1].id);
        }
    };

    const handleBack = () => {
        const idx = STEPS.findIndex((s) => s.id === activeStep);
        if (idx > 0) {
            setActiveStep(STEPS[idx - 1].id);
        }
    };

    // -----------------------------------------------------------------
    // Submit
    // -----------------------------------------------------------------
    const createMutation = useMutation({
        mutationFn: async (data: CompanyFormData) => {
            const payload = {
                businessType: data.businessType,
                name: data.name,
                code: data.code,
                phone: data.phone,
                email: data.email.toLowerCase(),
                country: data.country,
                city: data.city,
                address: data.address || undefined,
                domain: data.domain || undefined,
                taxNumber: data.taxNumber || undefined,
                registrationNumber: data.registrationNumber || undefined,
                currency: data.currency,
                timezone: data.timezone,
                isActive: data.isActive,
                primaryColor: data.primaryColor || undefined,
                secondaryColor: data.secondaryColor || undefined,
                superAdminName: data.superAdminName,
                superAdminEmail: data.superAdminEmail.toLowerCase(),
                // Phase 6: the API still wants a password, so the account is never without one, and
                // this is the one it gets: generated here, never shown, never sent, never used. The
                // administrator's own password is the one they set from the invitation.
                password: unguessablePassword(),
            };
            const res = await apiFetch("/api/v1/global/company/setup", {
                method: "POST",
                body: payload as unknown,
            });
            if (!res.success) {
                const msg = typeof res.error === "string" ? res.error : (res.message || "Failed to create company");
                const err = new Error(msg);
                (err as unknown as { errors?: unknown }).errors = res.errors;
                throw err;
            }
            return res.data as {
                company?: { id: string; name: string };
                superAdmin?: { id: string };
                /** Whether the invitation e-mail went out. The create's shape is frozen (ADR-018). */
                emails?: { welcomeSent?: boolean; credentialsSent?: boolean };
            };
        },
        onSuccess: async (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ["companies"] });

            const companyId = data?.company?.id;
            if (companyId && variables.logoFile) {
                const fd = new FormData();
                fd.append("file", variables.logoFile);
                const r = await apiFetch(`/api/v1/global/company/upload/${companyId}/logo`, {
                    method: "POST",
                    body: fd,
                });
                if (!r.success) {
                    toast.warning("Company created, but logo upload failed");
                }
            }

            // Phase 6: the plan is assigned here, through the route that already does it, so a new
            // company is never left with none because somebody forgot a second screen.
            if (companyId && variables.planId) {
                const assigned = await apiFetch(`/api/v1/global/companies/${companyId}/assign-plan`, {
                    method: "POST",
                    body: { planId: variables.planId } as unknown,
                });
                if (!assigned.success) {
                    toast.warning("Company created, but the plan was not assigned", {
                        description: typeof assigned.error === "string" ? assigned.error : "Assign it from Billing.",
                    });
                }
            }

            toast.success("Company created successfully", {
                description: data?.company?.name || "",
            });

            // Phase 6: the administrator gets in through an invitation. The create e-mails one; if
            // that e-mail did not go out, this asks for a fresh one and stops on the link, because
            // leaving quietly would mean the administrator can never sign in.
            const adminId = data?.superAdmin?.id;
            if (adminId && !data?.emails?.credentialsSent) {
                const again = await apiFetch<{ link?: string; expiresAt?: string; emailSent?: boolean }>(
                    `/api/v1/global/user/invite/${adminId}`,
                    { method: "POST" },
                );
                const link = again.success ? again.data?.link : undefined;
                if (link) {
                    setHandover({ link, expires: again.data?.expiresAt ? `on ${again.data.expiresAt.slice(0, 10)}` : "" });
                    return;
                }
                if (!again.success) {
                    toast.warning("The company was created, but no invitation could be sent", {
                        description: "Send one from the company's page so the administrator can set a password.",
                    });
                }
            }
            setTimeout(() => router.push("/dashboard/global/companies"), 800);
        },
        onError: (error: Error & { errors?: Record<string, { _errors?: string[] }> }) => {
            if (error.errors) {
                const ve: Record<string, string> = {};
                Object.keys(error.errors).forEach((field) => {
                    const msgs = error.errors?.[field]?._errors;
                    if (field !== "_errors" && msgs?.[0]) ve[field] = msgs[0];
                });
                setErrors(ve);
                toast.error("Validation error", { description: Object.values(ve).join(", ") });
            } else {
                const msg = error.message || "Failed to create company";
                if (msg.toLowerCase().includes("company email")) {
                    setErrors((p) => ({ ...p, email: "Company email is already registered" }));
                } else if (msg.toLowerCase().includes("email already registered")) {
                    setErrors((p) => ({ ...p, superAdminEmail: "Admin email is already registered" }));
                }
                toast.error("Failed to create company", { description: msg });
            }
        },
    });

    const handleSubmit = () => {
        if (!validateStep("company") || !validateStep("admin")) {
            toast.error("Please fix the errors before submitting");
            return;
        }
        createMutation.mutate(formData);
    };

    const stepIndex = STEPS.findIndex((s) => s.id === activeStep);
    const isLast = activeStep === "review";

    // -----------------------------------------------------------------
    // Render
    // -----------------------------------------------------------------
    return (
        <div className="min-h-screen bg-slate-50">
            {/* Top bar */}
            <div className="border-b border-slate-200 bg-white">
                <div className="mx-auto max-w-6xl px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <Link
                            href="/dashboard/global/companies"
                            className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                            aria-label="Back"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </Link>
                        <div>
                            <h1 className="text-lg font-semibold text-slate-900 leading-tight">
                                Register new company
                            </h1>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Step {stepIndex + 1} of {STEPS.length} · {STEPS[stepIndex].title}
                            </p>
                        </div>
                    </div>

                    <div className="hidden md:flex items-center gap-3">
                        <div className="text-xs text-slate-500 tabular-nums">{progress}% complete</div>
                        <div className="h-1.5 w-40 bg-slate-200 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-slate-900 transition-all duration-300"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {handover ? (
                <div className="mx-auto max-w-3xl px-6 py-10">
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-6">
                        <h2 className="text-base font-semibold text-slate-900">
                            The company is created. Give this link to its administrator.
                        </h2>
                        <p className="mt-2 text-sm text-slate-700">
                            No e-mail could be sent, so this is the only copy. It lets them set their own password and
                            does nothing else, and it stops working {handover.expires || "in three days"}.
                        </p>
                        <div className="mt-4 flex items-center gap-2">
                            <input
                                readOnly
                                value={handover.link}
                                onFocus={(e) => e.currentTarget.select()}
                                className={cn(baseInput, "flex-1 font-mono text-xs")}
                            />
                            <Button
                                type="button"
                                onClick={() => {
                                    navigator.clipboard?.writeText(handover.link);
                                    toast.success("Link copied");
                                }}
                            >
                                Copy
                            </Button>
                        </div>
                        <div className="mt-6 flex items-center gap-3">
                            <Button type="button" onClick={() => router.push("/dashboard/global/companies")}>
                                Done
                            </Button>
                            <p className="text-xs text-slate-500">
                                If you lose it, send another from the company&apos;s page.
                            </p>
                        </div>
                    </div>
                </div>
            ) : (
            <div className="mx-auto max-w-6xl px-6 py-8">
                <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-8">
                    {/* Left: Step navigation */}
                    <aside className="lg:sticky lg:top-8 lg:self-start">
                        <nav aria-label="Form steps" className="space-y-1">
                            {STEPS.map((step, idx) => {
                                const isActive = step.id === activeStep;
                                const isComplete = idx < stepIndex;
                                return (
                                    <button
                                        key={step.id}
                                        type="button"
                                        onClick={() => goToStep(step.id)}
                                        className={cn(
                                            "w-full text-left flex items-start gap-3 rounded-lg p-3 transition-colors",
                                            isActive
                                                ? "bg-white border border-slate-200 shadow-sm"
                                                : "hover:bg-white/60 border border-transparent"
                                        )}
                                    >
                                        <div
                                            className={cn(
                                                "flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium shrink-0 transition-colors",
                                                isComplete && "bg-emerald-500 text-white",
                                                isActive && !isComplete && "bg-slate-900 text-white",
                                                !isActive && !isComplete && "bg-slate-200 text-slate-600"
                                            )}
                                        >
                                            {isComplete ? <Check className="h-4 w-4" /> : idx + 1}
                                        </div>
                                        <div className="min-w-0">
                                            <div
                                                className={cn(
                                                    "text-sm font-medium leading-tight",
                                                    isActive ? "text-slate-900" : "text-slate-700"
                                                )}
                                            >
                                                {step.title}
                                            </div>
                                            <div className="text-xs text-slate-500 mt-0.5">
                                                {step.description}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </nav>

                        <div className="hidden lg:block mt-6 rounded-lg border border-slate-200 bg-white p-4">
                            <div className="flex items-start gap-2.5">
                                <div className="p-1.5 rounded-md bg-blue-50">
                                    <Info className="h-3.5 w-3.5 text-blue-600" />
                                </div>
                                <div className="text-xs text-slate-600 leading-relaxed">
                                    Fields marked with <span className="text-red-500 font-medium">*</span> are
                                    required. Your progress is saved as you go through the steps.
                                </div>
                            </div>
                        </div>
                    </aside>

                    {/* Right: Form */}
                    <div>
                        <div className="rounded-lg border border-slate-200 bg-white">
                            {/* ---------- Step: Company ---------- */}
                            {activeStep === "company" && (
                                <div className="p-6 md:p-8">
                                    <SectionHeader
                                        title="Company information"
                                        description="Tell us about the company you're registering"
                                    />

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                        <Field
                                            label="Business type"
                                            htmlFor="businessType"
                                            required
                                            error={errors.businessType}
                                        >
                                            <Select
                                                value={formData.businessType}
                                                onValueChange={(v) =>
                                                    setField("businessType", v as CompanyFormData["businessType"])
                                                }
                                            >
                                                <SelectTrigger id="businessType" className={baseInput}>
                                                    <SelectValue placeholder="Select type" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="REAL_ESTATE">Real estate</SelectItem>
                                                    <SelectItem value="PROPERTY_MANAGEMENT">Property management</SelectItem>
                                                    <SelectItem value="DEVELOPER">Developer</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </Field>

                                        <Field
                                            label="Company name"
                                            htmlFor="name"
                                            required
                                            error={errors.name}
                                        >
                                            <Input
                                                id="name"
                                                name="name"
                                                value={formData.name}
                                                onChange={handleInputChange}
                                                placeholder="e.g. Nanzige Consultancy Services"
                                                className={cn(baseInput, errors.name && inputError)}
                                            />
                                        </Field>

                                        <Field
                                            label="Company code"
                                            htmlFor="code"
                                            error={errors.code}
                                            hint="Short identifier · max 8 characters"
                                        >
                                            <div className="flex gap-2">
                                                <div className="relative flex-1">
                                                    <Input
                                                        id="code"
                                                        name="code"
                                                        value={formData.code}
                                                        onChange={handleInputChange}
                                                        placeholder="e.g. PMNCS26"
                                                        maxLength={8}
                                                        className={cn(baseInput, "pr-16 uppercase tracking-wider font-mono", errors.code && inputError)}
                                                    />
                                                    {formData.code && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={copyCode}
                                                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors"
                                                                aria-label="Copy code"
                                                            >
                                                                <Copy className="h-3.5 w-3.5" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    onClick={generateCompanyCode}
                                                    disabled={!formData.name || isGeneratingCode}
                                                    className="h-10 px-3 border-slate-200 text-slate-700 hover:bg-slate-50"
                                                >
                                                    {isGeneratingCode ? (
                                                        <RefreshCw className="h-4 w-4 animate-spin" />
                                                    ) : (
                                                        <>
                                                            <RefreshCw className="h-4 w-4 mr-1.5 text-amber-500" />
                                                            Generate
                                                        </>
                                                    )}
                                                </Button>
                                            </div>
                                        </Field>

                                        <Field
                                            label="Email address"
                                            htmlFor="email"
                                            required
                                            error={errors.email}
                                        >
                                            <div className="relative">
                                                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="email"
                                                    name="email"
                                                    type="email"
                                                    value={formData.email}
                                                    onChange={handleInputChange}
                                                    placeholder="company@example.com"
                                                    className={cn(baseInput, "pl-9", errors.email && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <Field
                                            label="Phone number"
                                            htmlFor="phone"
                                            required
                                            error={errors.phone}
                                        >
                                            <div className="relative">
                                                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="phone"
                                                    name="phone"
                                                    value={formData.phone}
                                                    onChange={handleInputChange}
                                                    placeholder="+252 61 234 5678"
                                                    className={cn(baseInput, "pl-9", errors.phone && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <Field
                                            label="Domain"
                                            htmlFor="domain"
                                            error={errors.domain}
                                            hint="Optional · must include https://"
                                        >
                                            <div className="relative">
                                                <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="domain"
                                                    name="domain"
                                                    value={formData.domain || ""}
                                                    onChange={handleInputChange}
                                                    placeholder="https://example.com"
                                                    className={cn(baseInput, "pl-9", errors.domain && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <Field label="Country" htmlFor="country" required error={errors.country}>
                                            <Input
                                                id="country"
                                                name="country"
                                                value={formData.country}
                                                onChange={handleInputChange}
                                                placeholder="Somalia"
                                                className={cn(baseInput, errors.country && inputError)}
                                            />
                                        </Field>

                                        <Field label="City" htmlFor="city" required error={errors.city}>
                                            <div className="relative">
                                                <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="city"
                                                    name="city"
                                                    value={formData.city}
                                                    onChange={handleInputChange}
                                                    placeholder="Mogadishu"
                                                    className={cn(baseInput, "pl-9", errors.city && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <Field label="Currency" htmlFor="currency" required error={errors.currency}>
                                            <Select
                                                value={formData.currency}
                                                onValueChange={(v) => setField("currency", v)}
                                            >
                                                <SelectTrigger id="currency" className={baseInput}>
                                                    <SelectValue placeholder="Select currency" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="USD">USD — US Dollar</SelectItem>
                                                    <SelectItem value="SOS">SOS — Somali Shilling</SelectItem>
                                                    <SelectItem value="EUR">EUR — Euro</SelectItem>
                                                    <SelectItem value="GBP">GBP — British Pound</SelectItem>
                                                    <SelectItem value="AED">AED — UAE Dirham</SelectItem>
                                                    <SelectItem value="KES">KES — Kenyan Shilling</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </Field>

                                        <Field
                                            label="Timezone"
                                            htmlFor="timezone"
                                            required
                                            error={errors.timezone}
                                        >
                                            <Input
                                                id="timezone"
                                                name="timezone"
                                                value={formData.timezone}
                                                onChange={handleInputChange}
                                                placeholder="Africa/Mogadishu"
                                                className={cn(baseInput, errors.timezone && inputError)}
                                            />
                                        </Field>

                                        <div className="md:col-span-2">
                                            <Field label="Address" htmlFor="address">
                                                <Textarea
                                                    id="address"
                                                    name="address"
                                                    value={formData.address || ""}
                                                    onChange={handleInputChange}
                                                    placeholder="Street address, building, floor..."
                                                    rows={2}
                                                    className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900 resize-none"
                                                />
                                            </Field>
                                        </div>
                                    </div>

                                    {/* Legal info subsection */}
                                    <div className="mt-8 pt-6 border-t border-slate-100">
                                        <SectionHeader
                                            title="Legal information"
                                            description="Optional registration and tax details"
                                            small
                                        />
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                            <Field label="Tax number" htmlFor="taxNumber">
                                                <Input
                                                    id="taxNumber"
                                                    name="taxNumber"
                                                    value={formData.taxNumber || ""}
                                                    onChange={handleInputChange}
                                                    placeholder="e.g. TAX-12345"
                                                    className={baseInput}
                                                />
                                            </Field>
                                            <Field label="Registration number" htmlFor="registrationNumber">
                                                <Input
                                                    id="registrationNumber"
                                                    name="registrationNumber"
                                                    value={formData.registrationNumber || ""}
                                                    onChange={handleInputChange}
                                                    placeholder="e.g. REG-67890"
                                                    className={baseInput}
                                                />
                                            </Field>
                                        </div>
                                    </div>

                                    {/* Status */}
                                    <div className="mt-8 pt-6 border-t border-slate-100">
                                        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                                            <div>
                                                <Label className="text-sm font-medium text-slate-900">Company status</Label>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    Active companies can log in and use the platform immediately.
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2.5">
                                                <span
                                                    className={cn(
                                                        "text-xs font-medium",
                                                        formData.isActive ? "text-emerald-700" : "text-slate-500"
                                                    )}
                                                >
                                                    {formData.isActive ? "Active" : "Inactive"}
                                                </span>
                                                <Switch
                                                    checked={formData.isActive}
                                                    onCheckedChange={(c) => setField("isActive", c)}
                                                    className="data-[state=checked]:bg-emerald-500"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ---------- Step: Documents ---------- */}
                            {activeStep === "documents" && (
                                <div className="p-6 md:p-8">
                                    <SectionHeader
                                        title="Branding & documents"
                                        description="Upload a logo and any supporting legal documents"
                                    />

                                    {/* Logo upload */}
                                    <div className="rounded-lg border border-slate-200 p-5">
                                        <div className="flex items-start gap-5">
                                            <div className="shrink-0">
                                                <div className="h-24 w-24 rounded-lg border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden">
                                                    {logoPreview ? (
                                                        <div className="relative h-full w-full">
                                                            <Image
                                                                src={logoPreview}
                                                                alt="Logo preview"
                                                                fill
                                                                style={{ objectFit: "contain" }}
                                                                className="p-1"
                                                            />
                                                        </div>
                                                    ) : (
                                                        <ImageIcon className="h-7 w-7 text-slate-300" />
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <h3 className="text-sm font-medium text-slate-900">Company logo</h3>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    Recommended size: 256×256px · PNG, JPG, or GIF up to 10MB
                                                </p>
                                                <div className="flex items-center gap-2 mt-3">
                                                    <Label
                                                        htmlFor="logo-upload"
                                                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                                                    >
                                                        <UploadCloud className="h-3.5 w-3.5" />
                                                        {logoPreview ? "Replace logo" : "Upload logo"}
                                                    </Label>
                                                    {logoPreview && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setField("logoFile", null);
                                                                setLogoPreview(null);
                                                            }}
                                                            className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-red-600 hover:bg-red-50 transition-colors"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                            Remove
                                                        </button>
                                                    )}
                                                    <Input
                                                        id="logo-upload"
                                                        type="file"
                                                        accept=".jpg,.jpeg,.png,.gif"
                                                        onChange={handleLogoChange}
                                                        className="hidden"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Documents list */}
                                    <div className="mt-8">
                                        <div className="flex items-center justify-between mb-4">
                                            <h3 className="text-sm font-medium text-slate-900">Legal documents</h3>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={addDocument}
                                                className="h-8 border-slate-200 text-slate-700 hover:bg-slate-50"
                                            >
                                                <Plus className="h-3.5 w-3.5 mr-1" />
                                                Add document
                                            </Button>
                                        </div>

                                        <div className="space-y-3">
                                            {formData.documents.map((doc, idx) => (
                                                <div
                                                    key={doc.id}
                                                    className="rounded-lg border border-slate-200 p-4 hover:border-slate-300 transition-colors"
                                                >
                                                    <div className="flex items-start gap-3">
                                                        <div className="mt-1 p-1.5 rounded-md bg-slate-100">
                                                            <FileText className="h-4 w-4 text-slate-500" />
                                                        </div>

                                                        <div className="flex-1 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 min-w-0">
                                                            <Input
                                                                value={doc.name}
                                                                onChange={(e) => updateDocumentName(doc.id, e.target.value)}
                                                                placeholder={`Document ${idx + 1} name`}
                                                                className={cn(baseInput, "h-9 text-sm")}
                                                            />

                                                            <div className="flex items-center gap-2">
                                                                {doc.file ? (
                                                                    <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 text-xs text-emerald-700 min-w-0">
                                                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                                                        <span className="truncate max-w-[150px]">{doc.file.name}</span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => updateDocumentFile(doc.id, null)}
                                                                            className="text-emerald-600 hover:text-red-600 shrink-0 transition-colors"
                                                                            aria-label="Remove file"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <Label
                                                                        htmlFor={`doc-${doc.id}`}
                                                                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                                                                    >
                                                                        <UploadCloud className="h-3.5 w-3.5" />
                                                                        Upload file
                                                                    </Label>
                                                                )}
                                                                <Input
                                                                    id={`doc-${doc.id}`}
                                                                    type="file"
                                                                    accept=".pdf,image/*"
                                                                    onChange={(e) => handleDocumentFileChange(e, doc.id)}
                                                                    className="hidden"
                                                                />

                                                                {formData.documents.length > 1 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => removeDocument(doc.id)}
                                                                        className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors"
                                                                        aria-label="Remove document"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <p className="text-xs text-slate-500 mt-3 flex items-center gap-1.5">
                                            <Info className="h-3.5 w-3.5" />
                                            Accepted formats: PDF, JPG, PNG, GIF. Maximum 10MB per file.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* ---------- Step: Plan (phase 6, R10-F16) ---------- */}
                            {activeStep === "plan" && (
                                <div className="p-6 md:p-8">
                                    <SectionHeader
                                        title="Plan"
                                        description="What this company is entitled to. It can be changed later from Billing."
                                    />

                                    {plansLoading ? (
                                        <p className="text-sm text-slate-500">Reading the plans…</p>
                                    ) : plans.length === 0 ? (
                                        <div className="rounded-lg border border-amber-100 bg-amber-50/50 p-3.5 flex items-start gap-2.5">
                                            <Info className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                                            <div className="text-xs text-amber-900 leading-relaxed">
                                                There are no active plans to choose from. The company will be created
                                                without one — which is what happened to every company before this step
                                                existed — and a plan can be assigned from Billing afterwards.
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {plans.map((plan) => {
                                                const chosen = formData.planId === plan.id;
                                                return (
                                                    <button
                                                        type="button"
                                                        key={plan.id}
                                                        onClick={() => setFormData((p) => ({ ...p, planId: chosen ? "" : plan.id }))}
                                                        className={cn(
                                                            "text-left rounded-lg border p-4 transition-colors",
                                                            chosen
                                                                ? "border-slate-900 bg-slate-50"
                                                                : "border-slate-200 bg-white hover:border-slate-300",
                                                        )}
                                                    >
                                                        <div className="flex items-baseline justify-between gap-3">
                                                            <p className="text-sm font-semibold text-slate-900">{plan.name}</p>
                                                            <p className="text-sm font-bold text-slate-900 tabular-nums">
                                                                {plan.monthlyPrice}
                                                                <span className="text-xs font-medium text-slate-500"> / month</span>
                                                            </p>
                                                        </div>
                                                        {/*
                                                          * The owner, PLATFORM.md §3: "no screen ever prints a negative
                                                          * number as a limit. Unlimited is the word 'Unlimited'." The
                                                          * plans carry -1 for unlimited, and this card was printing it.
                                                          * And §2: "Units are free, and they are never counted for
                                                          * money… Buildings are the only thing that is counted" - so a
                                                          * unit allowance is not a price line and is not shown.
                                                          */}
                                                        <p className="mt-1.5 text-xs text-slate-500">
                                                            {allowance(plan.maxBuildings, "building")} ·{" "}
                                                            {allowance(plan.maxStaffUsers, "staff login")}
                                                            {plan.setupPrice ? ` · ${plan.setupPrice} to set up` : ""}
                                                        </p>
                                                        {chosen ? (
                                                            <p className="mt-2 text-xs font-semibold text-slate-900">Chosen</p>
                                                        ) : null}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}

                                    <p className="text-xs text-slate-500 mt-4 flex items-center gap-1.5">
                                        <Info className="h-3.5 w-3.5" />
                                        Choosing nothing is allowed: the company is created and the plan is assigned later.
                                    </p>
                                </div>
                            )}

                            {/* ---------- Step: Admin ---------- */}
                            {activeStep === "admin" && (
                                <div className="p-6 md:p-8">
                                    <SectionHeader
                                        title="The administrator"
                                        description="The one person who can sign in on day one. They set their own password."
                                    />

                                    <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3.5 mb-6 flex items-start gap-2.5">
                                        <Shield className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" />
                                        <div className="text-xs text-emerald-900 leading-relaxed">
                                            <strong>No password is e-mailed.</strong> When this company is created, this
                                            person receives a link and sets their own password; nobody here ever sees it.
                                            The password below exists only so the account is never without one — it is
                                            not sent anywhere, and it is not how they get in.
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                        <Field
                                            label="Full name"
                                            htmlFor="superAdminName"
                                            required
                                            error={errors.superAdminName}
                                        >
                                            <div className="relative">
                                                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="superAdminName"
                                                    name="superAdminName"
                                                    value={formData.superAdminName}
                                                    onChange={handleInputChange}
                                                    placeholder="e.g. Ahmed Hassan"
                                                    className={cn(baseInput, "pl-9", errors.superAdminName && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <Field
                                            label="Email address"
                                            htmlFor="superAdminEmail"
                                            required
                                            error={errors.superAdminEmail}
                                        >
                                            <div className="relative">
                                                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                <Input
                                                    id="superAdminEmail"
                                                    name="superAdminEmail"
                                                    type="email"
                                                    value={formData.superAdminEmail}
                                                    onChange={handleInputChange}
                                                    placeholder="admin@example.com"
                                                    className={cn(baseInput, "pl-9", errors.superAdminEmail && inputError)}
                                                />
                                            </div>
                                        </Field>

                                        <div className="md:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
                                            There is no password to type. The account is created with one nobody is ever
                                            told, and this person sets their own from the link they receive. If you need
                                            to send that link again later, the company's page has a button for it.
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ---------- Step: Review ---------- */}
                            {activeStep === "review" && (
                                <div className="p-6 md:p-8">
                                    <SectionHeader
                                        title="Review & submit"
                                        description="Verify the details below before creating the company"
                                    />

                                    <div className="space-y-5">
                                        <ReviewSection
                                            title="Company"
                                            onEdit={() => setActiveStep("company")}
                                            items={[
                                                ["Name", formData.name],
                                                ["Code", formData.code || "—"],
                                                ["Business type", formData.businessType.replaceAll("_", " ")],
                                                ["Email", formData.email],
                                                ["Phone", formData.phone],
                                                ["Country", formData.country],
                                                ["City", formData.city],
                                                ["Currency", formData.currency],
                                                ["Timezone", formData.timezone],
                                                ["Domain", formData.domain || "—"],
                                                ["Tax number", formData.taxNumber || "—"],
                                                ["Registration", formData.registrationNumber || "—"],
                                                ["Address", formData.address || "—"],
                                                [
                                                    "Status",
                                                    formData.isActive ? "Active" : "Inactive",
                                                ],
                                            ]}
                                        />

                                        <ReviewSection
                                            title="Branding & documents"
                                            onEdit={() => setActiveStep("documents")}
                                            items={[
                                                ["Logo", formData.logoFile?.name || "Not uploaded"],
                                                [
                                                    "Documents",
                                                    formData.documents.filter((d) => d.file).length +
                                                    " of " +
                                                    formData.documents.length +
                                                    " uploaded",
                                                ],
                                            ]}
                                        />

                                        <ReviewSection
                                            title="Plan"
                                            onEdit={() => setActiveStep("plan")}
                                            items={[
                                                [
                                                    "Plan",
                                                    plans.find((pl) => pl.id === formData.planId)?.name ||
                                                    "None - assign one later from Billing",
                                                ],
                                            ]}
                                        />

                                        <ReviewSection
                                            title="Administrator"
                                            onEdit={() => setActiveStep("admin")}
                                            items={[
                                                ["Name", formData.superAdminName],
                                                ["Email", formData.superAdminEmail],
                                                ["How they get in", "An invitation to set their own password"],
                                            ]}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* ---------- Footer / actions ---------- */}
                            <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-6 md:px-8 py-4 rounded-b-lg">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={stepIndex === 0 ? () => router.push("/dashboard/global/companies") : handleBack}
                                    className="text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                                >
                                    <ChevronLeft className="h-4 w-4 mr-1.5" />
                                    {stepIndex === 0 ? "Cancel" : "Back"}
                                </Button>

                                <div className="flex items-center gap-2">
                                    {!isLast ? (
                                        <Button
                                            type="button"
                                            onClick={handleNext}
                                            className="bg-slate-900 hover:bg-slate-800 text-white"
                                        >
                                            Continue
                                            <ChevronRight className="h-4 w-4 ml-1.5" />
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            onClick={handleSubmit}
                                            disabled={createMutation.isPending}
                                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                        >
                                            {createMutation.isPending ? (
                                                <>
                                                    <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                                                    Creating company...
                                                </>
                                            ) : (
                                                <>
                                                    <Building2 className="h-4 w-4 mr-1.5" />
                                                    Create company
                                                </>
                                            )}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            )}
        </div>
    );
}

// -----------------------------------------------------------------
// Small inline components
// -----------------------------------------------------------------
function SectionHeader({
    title,
    description,
    small,
}: {
    title: string;
    description?: string;
    small?: boolean;
}) {
    return (
        <div className={cn("mb-6", small && "mb-4")}>
            <h2 className={cn("font-semibold text-slate-900", small ? "text-sm" : "text-lg")}>
                {title}
            </h2>
            {description && (
                <p className={cn("text-slate-500 mt-0.5", small ? "text-xs" : "text-sm")}>
                    {description}
                </p>
            )}
        </div>
    );
}

function ReviewSection({
    title,
    items,
    onEdit,
}: {
    title: string;
    items: [string, string][];
    onEdit: () => void;
}) {
    return (
        <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h3 className="text-sm font-medium text-slate-900">{title}</h3>
                <button
                    type="button"
                    onClick={onEdit}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                    Edit
                </button>
            </div>
            <dl className="divide-y divide-slate-100">
                {items.map(([k, v]) => (
                    <div
                        key={k}
                        className="grid grid-cols-[140px_1fr] gap-3 px-4 py-2.5 text-sm"
                    >
                        <dt className="text-slate-500">{k}</dt>
                        <dd className="text-slate-900 wrap-break-word">{v}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
