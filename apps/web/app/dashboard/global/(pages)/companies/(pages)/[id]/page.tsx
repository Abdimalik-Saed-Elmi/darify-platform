"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
    Building2,
    CheckCircle2,
    XCircle,
    ChevronLeft,
    FileText,
    Users,
    Layers,
    UserCircle,
    Pencil,
    Mail,
    Phone,
    MapPin,
    Globe,
    Hash,
    Briefcase,
    Clock,
    Eye,
    Home,
    AlertTriangle,
    DollarSign,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { type CompanyDocumentItem } from "../../_components/DocumentsSlider";
import { DocumentPreviewDialog } from "../../_components/DocumentPreviewDialog";
import { OverridesPanel } from "../../_components/OverridesPanel";

type CompanyUser = {
    id: string;
    email: string;
    name: string;
    role: string;
    phone: string | null;
    isActive: boolean;
    lastLogin: string | null;
    createdAt: string;
    updatedAt: string;
};

type CompanyBuilding = {
    id: string;
    name: string;
    city?: string | null;
    country?: string | null;
    isActive?: boolean;
    units?: { id: string }[];
};

type Company = {
    id: string;
    name: string;
    code?: string | null;
    businessType: string;
    email: string;
    phone: string;
    country: string;
    city: string;
    address: string | null;
    website: string | null;
    domain?: string | null;
    taxNumber: string | null;
    registrationNumber: string | null;
    currency: string;
    timezone: string;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    logo?: string | null;
    logoUrl?: string | null;
    users: CompanyUser[];
    branches?: CompanyBuilding[];
    buildings?: CompanyBuilding[];
    units?: { id: string }[];
    documents?: CompanyDocumentItem[];
};

function formatDate(dateString: string) {
    return new Date(dateString).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function formatBusinessType(type: string) {
    return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function getInitials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
}

function countBuildings(company: Company): number {
    if (Array.isArray(company.branches)) return company.branches.length;
    if (Array.isArray(company.buildings)) return company.buildings.length;
    return 0;
}

function countUnits(company: Company): number {
    if (Array.isArray(company.units)) return company.units.length;
    if (!Array.isArray(company.buildings)) return 0;
    return company.buildings.reduce(
        (sum: number, b) => sum + (b.units?.length ?? 0),
        0
    );
}

function getBuildings(company: Company): CompanyBuilding[] {
    if (Array.isArray(company.buildings) && company.buildings.length > 0) {
        return company.buildings;
    }
    if (Array.isArray(company.branches)) return company.branches as CompanyBuilding[];
    return [];
}

function MetricCard({
    label,
    value,
    color,
}: {
    label: string;
    value: number | string;
    color: "blue" | "green" | "amber" | "purple" | "red";
}) {
    const colors = {
        blue: "text-blue-600",
        green: "text-emerald-600",
        amber: "text-amber-600",
        purple: "text-violet-600",
        red: "text-red-600",
    };
    return (
        <div className="rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                {label}
            </p>
            <p className={cn("text-2xl font-bold tabular-nums mt-1", colors[color])}>
                {value}
            </p>
        </div>
    );
}

function ContactTile({
    icon: Icon,
    label,
    value,
    href,
    iconBg,
    iconColor,
}: {
    icon: React.ElementType;
    label: string;
    value: string;
    href?: string;
    iconBg: string;
    iconColor: string;
}) {
    const inner = (
        <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/50 px-4 py-3.5 h-full">
            <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", iconBg)}>
                <Icon className={cn("h-5 w-5", iconColor)} />
            </div>
            <div className="min-w-0">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="text-sm font-medium text-slate-900 truncate mt-0.5">{value}</p>
            </div>
        </div>
    );

    if (href) {
        return (
            <a href={href} className="block hover:opacity-90 transition-opacity">
                {inner}
            </a>
        );
    }
    return inner;
}

function Panel({
    title,
    icon: Icon,
    badge,
    children,
    headerClass,
}: {
    title: string;
    icon?: React.ElementType;
    badge?: string | number;
    children: React.ReactNode;
    headerClass?: string;
}) {
    return (
        <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div
                className={cn(
                    "flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-100",
                    headerClass
                )}
            >
                <div className="flex items-center gap-2">
                    {Icon && <Icon className="h-4 w-4 opacity-80" />}
                    <h2 className="text-sm font-semibold">{title}</h2>
                </div>
                {badge != null && (
                    <Badge variant="secondary" className="text-xs font-normal">
                        {badge}
                    </Badge>
                )}
            </div>
            <div className="p-5">{children}</div>
        </div>
    );
}

export default function CompanyDetailsPage() {
    const params = useParams();
    const companyId = params.id as string;

    const [docDialogOpen, setDocDialogOpen] = useState(false);
    const [docDialogIndex, setDocDialogIndex] = useState(0);

    const { data: company, isLoading, error } = useQuery({
        queryKey: ["company", companyId],
        queryFn: async () => {
            const response = await apiFetch(
                `/api/v1/global/company/get-by-id/${companyId}`
            );
            if (!response.success || !response.data) {
                throw new Error(response.error ?? "Failed to fetch company details");
            }
            return response.data as Company;
        },
        enabled: !!companyId,
    });

    const openDocument = (index: number) => {
        setDocDialogIndex(index);
        setDocDialogOpen(true);
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
                <p className="text-sm text-slate-500">Loading company profile...</p>
            </div>
        );
    }

    if (error || !company) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-center px-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 mb-4">
                    <XCircle className="h-6 w-6 text-red-500" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">Company not found</h2>
                <p className="text-sm text-slate-500 mt-1 max-w-sm">
                    {error instanceof Error ? error.message : "This company does not exist."}
                </p>
                <Button variant="outline" className="mt-5" asChild>
                    <Link href="/dashboard/global/companies">
                        <ChevronLeft className="mr-1.5 h-4 w-4" />
                        Back to list
                    </Link>
                </Button>
            </div>
        );
    }

    const buildingCount = countBuildings(company);
    const unitCount = countUnits(company);
    const userCount = company.users?.length ?? 0;
    const docCount = company.documents?.length ?? 0;
    const buildings = getBuildings(company);
    const documents = company.documents ?? [];
    const website = company.website || company.domain;
    const logoSrc = withImageCacheBust(
        company.logoUrl || company.logo,
        company.updatedAt,
    );
    const propertyOwnerCount = (company.users ?? []).filter(
        (u) => u.role === "PROPERTY_OWNER"
    ).length;

    const sortedDocs = [...documents].sort((a, b) => {
        const da = new Date(a.uploadedAt || a.createdAt || 0).getTime();
        const db = new Date(b.uploadedAt || b.createdAt || 0).getTime();
        return db - da;
    });

    return (
        <div className="space-y-6 pb-8">
            {/* Breadcrumb */}
            <nav className="text-sm text-slate-500">
                <Link href="/dashboard/global/companies" className="hover:text-indigo-600 transition-colors">
                    Companies
                </Link>
                <span className="mx-2 text-slate-300">/</span>
                <span className="text-slate-900 font-medium">{company.name}</span>
            </nav>

            {/* Profile header */}
            <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                    <div className="flex items-start gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 text-white text-xl font-bold shadow-md overflow-hidden ring-4 ring-violet-100">
                            {logoSrc ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={logoSrc}
                                    alt=""
                                    className="h-full w-full object-cover"
                                />
                            ) : (
                                getInitials(company.name)
                            )}
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-2xl font-bold text-slate-900">
                                    {company.name}
                                </h1>
                                <Badge
                                    className={cn(
                                        "text-xs border-0",
                                        company.isActive
                                            ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                            : "bg-red-100 text-red-700 hover:bg-red-100"
                                    )}
                                >
                                    {company.isActive ? "Active" : "Inactive"}
                                </Badge>
                            </div>
                            <p className="text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span className="inline-flex items-center gap-1">
                                    <Mail className="h-3.5 w-3.5" />
                                    {company.email}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <Phone className="h-3.5 w-3.5" />
                                    {company.phone}
                                </span>
                            </p>
                            <p className="text-xs text-slate-400 mt-1">
                                {formatBusinessType(company.businessType)}
                                {company.code && ` · ${company.code}`}
                                {" · "}
                                {company.city}, {company.country}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                            asChild
                            className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
                        >
                            <Link href={`/dashboard/global/companies/${company.id}/edit`}>
                                <Pencil className="h-4 w-4 mr-2" />
                                Edit
                            </Link>
                        </Button>
                        <Button variant="outline" className="border-slate-200" asChild>
                            <Link href="/dashboard/global/companies">
                                <ChevronLeft className="h-4 w-4 mr-2" />
                                Back to list
                            </Link>
                        </Button>
                    </div>
                </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard label="Users" value={userCount} color="blue" />
                <MetricCard label="Buildings" value={buildingCount} color="green" />
                <MetricCard label="Units" value={unitCount} color="amber" />
                <MetricCard label="Documents" value={docCount} color="purple" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Main column */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Contact grid */}
                    <Panel title="Contact Information" icon={Mail}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <ContactTile
                                icon={Mail}
                                label="Email"
                                value={company.email}
                                href={`mailto:${company.email}`}
                                iconBg="bg-blue-100"
                                iconColor="text-blue-600"
                            />
                            <ContactTile
                                icon={Phone}
                                label="Phone"
                                value={company.phone}
                                href={`tel:${company.phone}`}
                                iconBg="bg-emerald-100"
                                iconColor="text-emerald-600"
                            />
                            <ContactTile
                                icon={MapPin}
                                label="Location"
                                value={`${company.city}, ${company.country}`}
                                iconBg="bg-amber-100"
                                iconColor="text-amber-600"
                            />
                            <ContactTile
                                icon={Globe}
                                label="Website"
                                value={website ?? "Not set"}
                                href={
                                    website
                                        ? website.startsWith("http")
                                            ? website
                                            : `https://${website}`
                                        : undefined
                                }
                                iconBg="bg-violet-100"
                                iconColor="text-violet-600"
                            />
                        </div>
                        {company.address && (
                            <p className="text-sm text-slate-600 mt-4 pt-4 border-t border-slate-100">
                                <span className="text-slate-500">Address: </span>
                                {company.address}
                            </p>
                        )}
                    </Panel>

                    {/* Buildings */}
                    {buildings.length > 0 && (
                        <Panel
                            title="Buildings"
                            icon={Home}
                            badge={buildings.length}
                        >
                            <div className="space-y-3">
                                {buildings.map((b) => (
                                    <div
                                        key={b.id}
                                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-gradient-to-r from-emerald-50/80 to-white px-4 py-3 border-l-4 border-l-emerald-500"
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100">
                                                <Building2 className="h-4 w-4 text-emerald-700" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-slate-900 truncate">
                                                    {b.name}
                                                </p>
                                                <p className="text-xs text-slate-500">
                                                    {[b.city, b.country].filter(Boolean).join(", ") ||
                                                        "—"}
                                                    {" · "}
                                                    {b.units?.length ?? 0} units
                                                </p>
                                            </div>
                                        </div>
                                        <Badge
                                            className={cn(
                                                "shrink-0 border-0 text-xs",
                                                b.isActive !== false
                                                    ? "bg-emerald-100 text-emerald-700"
                                                    : "bg-slate-100 text-slate-600"
                                            )}
                                        >
                                            {b.isActive !== false ? "Active" : "Inactive"}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        </Panel>
                    )}

                    {/* Documents table */}
                    <Panel
                        title="Documents"
                        icon={FileText}
                        badge={docCount || undefined}
                    >
                        {sortedDocs.length > 0 ? (
                            <div className="overflow-x-auto -mx-1">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="border-b border-slate-100 text-left">
                                            <th className="pb-3 pl-1 font-medium text-slate-500 text-xs uppercase tracking-wide">
                                                Name
                                            </th>
                                            <th className="pb-3 font-medium text-slate-500 text-xs uppercase tracking-wide hidden sm:table-cell">
                                                Type
                                            </th>
                                            <th className="pb-3 font-medium text-slate-500 text-xs uppercase tracking-wide hidden md:table-cell">
                                                Size
                                            </th>
                                            <th className="pb-3 font-medium text-slate-500 text-xs uppercase tracking-wide hidden md:table-cell">
                                                Date
                                            </th>
                                            <th className="pb-3 pr-1 font-medium text-slate-500 text-xs uppercase tracking-wide text-right">
                                                Actions
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {sortedDocs.map((doc, idx) => (
                                            <tr key={doc.id} className="group hover:bg-slate-50/80">
                                                <td className="py-3 pl-1">
                                                    <div className="flex items-center gap-2">
                                                        <FileText className="h-4 w-4 text-violet-500 shrink-0" />
                                                        <span className="font-medium text-slate-900 truncate max-w-[180px]">
                                                            {doc.name}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="py-3 text-slate-600 hidden sm:table-cell">
                                                    {doc.type}
                                                </td>
                                                <td className="py-3 text-slate-600 hidden md:table-cell">
                                                    {doc.fileSize != null
                                                        ? `${(doc.fileSize / 1024).toFixed(1)} KB`
                                                        : "—"}
                                                </td>
                                                <td className="py-3 text-slate-600 hidden md:table-cell">
                                                    {doc.uploadedAt || doc.createdAt
                                                        ? formatDate(
                                                              doc.uploadedAt || doc.createdAt!
                                                          )
                                                        : "—"}
                                                </td>
                                                <td className="py-3 pr-1 text-right">
                                                    <Button
                                                        size="sm"
                                                        className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white"
                                                        onClick={() => openDocument(idx)}
                                                    >
                                                        <Eye className="h-3.5 w-3.5 mr-1.5" />
                                                        View
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="py-10 text-center text-sm text-slate-500">
                                <FileText className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                                No documents uploaded for this company.
                            </div>
                        )}
                    </Panel>
                </div>

                {/* Sidebar */}
                <div className="space-y-6">
                    {/* Overview card - orange header like tenant financial summary */}
                    <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                        <div className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3.5 text-white">
                            <DollarSign className="h-4 w-4" />
                            <h2 className="text-sm font-semibold">Company Overview</h2>
                        </div>
                        <div className="p-5 space-y-0">
                            {[
                                ["Status", company.isActive ? "Active" : "Inactive"],
                                ["Business type", formatBusinessType(company.businessType)],
                                ["Currency", company.currency],
                                ["Timezone", company.timezone],
                                ["Property owners", String(propertyOwnerCount)],
                                ["Registered", formatDate(company.createdAt)],
                            ].map(([label, value]) => (
                                <div
                                    key={label}
                                    className="flex items-center justify-between py-2.5 border-b border-slate-100 last:border-0 text-sm"
                                >
                                    <span className="text-slate-500">{label}</span>
                                    <span className="font-medium text-slate-900 text-right">
                                        {value}
                                    </span>
                                </div>
                            ))}
                            {(company.taxNumber || company.registrationNumber) && (
                                <>
                                    {company.registrationNumber && (
                                        <div className="flex items-center justify-between py-2.5 border-b border-slate-100 text-sm">
                                            <span className="text-slate-500">Registration</span>
                                            <span className="font-mono text-xs text-slate-900">
                                                {company.registrationNumber}
                                            </span>
                                        </div>
                                    )}
                                    {company.taxNumber && (
                                        <div className="flex items-center justify-between py-2.5 text-sm">
                                            <span className="text-slate-500">Tax number</span>
                                            <span className="font-mono text-xs text-slate-900">
                                                {company.taxNumber}
                                            </span>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {!company.isActive && (
                            <div className="mx-5 mb-5 flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900">
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                                This company is inactive. Users cannot sign in until reactivated.
                            </div>
                        )}
                    </div>

                    {/* Team */}
                    <Panel title="Team Members" icon={Users} badge={userCount || undefined}>
                        {company.users && company.users.length > 0 ? (
                            <ul className="space-y-3">
                                {company.users.map((user) => (
                                    <li
                                        key={user.id}
                                        className="flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5"
                                    >
                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 text-xs font-bold text-white">
                                            {getInitials(user.name)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-slate-900 truncate">
                                                {user.name}
                                            </p>
                                            <p className="text-xs text-slate-500 truncate">
                                                {user.email}
                                            </p>
                                        </div>
                                        <Badge
                                            variant="secondary"
                                            className="text-[10px] shrink-0 capitalize"
                                        >
                                            {user.role.replace(/_/g, " ").toLowerCase()}
                                        </Badge>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-slate-500 text-center py-6">
                                No team members yet.
                            </p>
                        )}
                    </Panel>

                    {/* Quick legal */}
                    {(company.code || company.updatedAt) && (
                        <Panel title="System Info" icon={Clock}>
                            <div className="space-y-3 text-sm">
                                {company.code && (
                                    <div className="flex items-center gap-2 text-slate-700">
                                        <Hash className="h-4 w-4 text-slate-400" />
                                        <span className="text-slate-500">Code:</span>
                                        <span className="font-mono font-medium">{company.code}</span>
                                    </div>
                                )}
                                <div className="flex items-center gap-2 text-slate-700">
                                    <Briefcase className="h-4 w-4 text-slate-400" />
                                    <span className="text-slate-500">Updated:</span>
                                    <span>{formatDate(company.updatedAt)}</span>
                                </div>
                            </div>
                        </Panel>
                    )}
                </div>
            </div>

            {/*
              * Item 3 of the platform build (the owner, PLATFORM.md section 2): what we gave THIS
              * company on top of its plan, and what it therefore pays. The figure comes from the
              * API's one calculation, not from this screen.
              */}
            <div className="mt-6">
                <OverridesPanel companyId={company.id} />
            </div>

            <DocumentPreviewDialog
                open={docDialogOpen}
                onOpenChange={setDocDialogOpen}
                documents={sortedDocs}
                initialIndex={docDialogIndex}
                companyName={company.name}
            />
        </div>
    );
}
