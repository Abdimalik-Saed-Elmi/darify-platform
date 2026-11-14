"use client";
import React, { useMemo } from "react";
import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS } from "@/components/ui/data-table-cells";
import { PlusIcon, Building2, Users, Layers, CheckCircle2, XCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api";
import Link from "next/link";
import { Columns, filterOptions, type Company } from "./Column";
import { cn } from "@/lib/utils";

const getCompanies = async (): Promise<Company[]> => {
    const result = await apiFetch<Company[]>("/api/v1/global/company/get");
    if (!result.success) {
        throw new Error(result.error || "Failed to fetch companies");
    }
    const companies = result.data || [];
    return companies.sort(
        (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
};

function countCompanyUnits(c: Company) {
    if (c.units?.length != null) return c.units.length;
    return (c.buildings ?? []).reduce((s, b) => s + (b.units?.length ?? 0), 0);
}

function countCompanyBuildings(c: Company) {
    return c.branches?.length ?? c.buildings?.length ?? 0;
}

function StatCard({
    label,
    value,
    sub,
    icon: Icon,
    iconClass,
}: {
    label: string;
    value: number | string;
    sub?: string;
    icon: React.ElementType;
    iconClass?: string;
}) {
    return (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                        {label}
                    </p>
                    <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                        {value}
                    </p>
                    {sub && (
                        <p className="text-xs text-slate-500 mt-0.5 truncate">{sub}</p>
                    )}
                </div>
                <div
                    className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100",
                        iconClass
                    )}
                >
                    <Icon className="h-4 w-4 text-slate-600" />
                </div>
            </div>
        </div>
    );
}

export function CompanyList() {
    const { data: companies = [], isLoading, error } = useQuery({
        queryKey: ["companies"],
        queryFn: getCompanies,
    });

    const stats = useMemo(() => {
        const total = companies.length;
        const active = companies.filter((c) => c.isActive).length;
        const inactive = total - active;
        const totalUsers = companies.reduce((sum, c) => sum + (c.users?.length || 0), 0);
        const totalBuildings = companies.reduce((sum, c) => sum + countCompanyBuildings(c), 0);
        const totalUnits = companies.reduce((sum, c) => sum + countCompanyUnits(c), 0);

        const byType = companies.reduce<Record<string, number>>((acc, c) => {
            const key = c.businessType?.replace(/_/g, " ") || "Unknown";
            acc[key] = (acc[key] || 0) + 1;
            return acc;
        }, {});

        const topType = Object.entries(byType).sort((a, b) => b[1] - a[1])[0];

        const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const addedRecently = companies.filter(
            (c) => c.createdAt && new Date(c.createdAt).getTime() >= thirtyDaysAgo
        ).length;

        return {
            total,
            active,
            inactive,
            totalUsers,
            totalBuildings,
            totalUnits,
            topType,
            addedRecently,
        };
    }, [companies]);

    if (error) {
        return (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                Error loading companies: {(error as Error).message}
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                        Companies
                    </h1>
                    <p className="text-sm text-slate-500 mt-1 max-w-xl">
                        Manage registered property companies on the platform. View status,
                        portfolio size, and user accounts from one place.
                    </p>
                </div>

                <Link
                    href="/dashboard/global/companies/new"
                    className="inline-flex items-center justify-center shrink-0 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 transition-colors"
                >
                    <PlusIcon className="h-4 w-4 mr-2" />
                    New Company
                </Link>
            </div>

            {!isLoading && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatCard
                        label="Total companies"
                        value={stats.total}
                        sub={
                            stats.addedRecently > 0
                                ? `${stats.addedRecently} added in last 30 days`
                                : stats.topType
                                    ? `Most common: ${stats.topType[0]}`
                                    : undefined
                        }
                        icon={Building2}
                    />
                    <StatCard
                        label="Active"
                        value={stats.active}
                        sub={
                            stats.inactive > 0
                                ? `${stats.inactive} inactive`
                                : "All companies active"
                        }
                        icon={CheckCircle2}
                        iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
                    />
                    <StatCard
                        label="Platform users"
                        value={stats.totalUsers}
                        sub={
                            stats.total > 0
                                ? `Across ${stats.total} ${stats.total === 1 ? "company" : "companies"}`
                                : undefined
                        }
                        icon={Users}
                    />
                    <StatCard
                        label="Portfolio units"
                        value={stats.totalUnits}
                        sub={
                            stats.totalBuildings > 0
                                ? `${stats.totalBuildings} buildings total`
                                : "No buildings yet"
                        }
                        icon={Layers}
                    />
                </div>
            )}

            {!isLoading && stats.total > 0 && stats.inactive > 0 && (
                <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">
                    <XCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                        <strong>{stats.inactive}</strong>{" "}
                        {stats.inactive === 1 ? "company is" : "companies are"} inactive and
                        cannot access the platform until reactivated.
                    </span>
                </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-white">
                {isLoading ? (
                    <div className="p-4">
                        <DataTableSkeleton />
                    </div>
                ) : companies.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 mb-4">
                            <Building2 className="h-6 w-6 text-slate-400" />
                        </div>
                        <h2 className="text-sm font-medium text-slate-900">No companies yet</h2>
                        <p className="text-sm text-slate-500 mt-1 max-w-sm">
                            Register your first property management company to start onboarding
                            buildings, tenants, and users.
                        </p>
                        <Link
                            href="/dashboard/global/companies/new"
                            className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors"
                        >
                            <PlusIcon className="h-4 w-4 mr-2" />
                            Register first company
                        </Link>
                    </div>
                ) : (
                    <DataTable
                        columns={Columns}
                        data={companies}
                        filterColumn="isActive"
                        searchColumn="name"
                        filterOptions={filterOptions}
                        tableClassName={COMPACT_TABLE_CLASS}
                    />
                )}
            </div>
        </div>
    );
}
