"use client";

import React, { useMemo } from "react";
import { DataTable } from "@/components/ui/data-table";
import {
    PlusIcon,
    Users,
    CheckCircle2,
    XCircle,
    Shield,
    UserCircle,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api";
import Link from "next/link";
import { Columns, filterOptions, type User } from "./Columns";
import { cn } from "@/lib/utils";

const getUsers = async (): Promise<User[]> => {
    const result = await apiFetch<User[]>("/api/v1/global/user/get");
    if (!result.success) {
        throw new Error(result.error || "Failed to fetch users");
    }
    const users = result.data || [];
    return users.sort(
        (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
};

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

function formatRole(role: string) {
    if (role === "globalAdmin") return "Global Admin";
    return role.charAt(0).toUpperCase() + role.slice(1);
}

export function UserList() {
    const { data: users = [], isLoading, error } = useQuery({
        queryKey: ["users"],
        queryFn: getUsers,
    });

    const stats = useMemo(() => {
        const total = users.length;
        const active = users.filter((u) => u.isActive).length;
        const inactive = total - active;

        const byRole = users.reduce<Record<string, number>>((acc, u) => {
            const key = formatRole(u.role);
            acc[key] = (acc[key] || 0) + 1;
            return acc;
        }, {});

        const topRole = Object.entries(byRole).sort((a, b) => b[1] - a[1])[0];
        const admins = users.filter(
            (u) => u.role === "globalAdmin" || u.role === "admin"
        ).length;

        const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const addedRecently = users.filter(
            (u) => u.createdAt && new Date(u.createdAt).getTime() >= thirtyDaysAgo
        ).length;

        return { total, active, inactive, topRole, admins, addedRecently };
    }, [users]);

    if (error) {
        return (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                Error loading users: {(error as Error).message}
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                        Users
                    </h1>
                    <p className="text-sm text-slate-500 mt-1 max-w-xl">
                        Manage platform user accounts, roles, and access. View status and
                        account details from one place.
                    </p>
                </div>

                <Link
                    href="/dashboard/global/user/new"
                    className="inline-flex items-center justify-center shrink-0 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 transition-colors"
                >
                    <PlusIcon className="h-4 w-4 mr-2" />
                    New User
                </Link>
            </div>

            {!isLoading && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatCard
                        label="Total users"
                        value={stats.total}
                        sub={
                            stats.addedRecently > 0
                                ? `${stats.addedRecently} added in last 30 days`
                                : stats.topRole
                                    ? `Most common: ${stats.topRole[0]}`
                                    : undefined
                        }
                        icon={Users}
                    />
                    <StatCard
                        label="Active"
                        value={stats.active}
                        sub={
                            stats.inactive > 0
                                ? `${stats.inactive} inactive`
                                : "All users active"
                        }
                        icon={CheckCircle2}
                        iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
                    />
                    <StatCard
                        label="Administrators"
                        value={stats.admins}
                        sub={
                            stats.total > 0
                                ? `${Math.round((stats.admins / stats.total) * 100)}% of all users`
                                : undefined
                        }
                        icon={Shield}
                        iconClass="bg-violet-50 [&_svg]:text-violet-600"
                    />
                    <StatCard
                        label="Standard users"
                        value={stats.total - stats.admins}
                        sub={
                            stats.topRole && stats.topRole[0] !== "Admin"
                                ? `Includes ${stats.topRole[0]} role`
                                : "Non-admin accounts"
                        }
                        icon={UserCircle}
                        iconClass="bg-blue-50 [&_svg]:text-blue-600"
                    />
                </div>
            )}

            {!isLoading && stats.total > 0 && stats.inactive > 0 && (
                <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">
                    <XCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                        <strong>{stats.inactive}</strong>{" "}
                        {stats.inactive === 1 ? "user is" : "users are"} inactive and
                        cannot sign in until reactivated.
                    </span>
                </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-white">
                {isLoading ? (
                    <div className="p-4">
                        <DataTableSkeleton />
                    </div>
                ) : users.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 mb-4">
                            <Users className="h-6 w-6 text-slate-400" />
                        </div>
                        <h2 className="text-sm font-medium text-slate-900">No users yet</h2>
                        <p className="text-sm text-slate-500 mt-1 max-w-sm">
                            Create your first platform user to grant access to companies and
                            global administration tools.
                        </p>
                        <Link
                            href="/dashboard/global/user/new"
                            className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors"
                        >
                            <PlusIcon className="h-4 w-4 mr-2" />
                            Add first user
                        </Link>
                    </div>
                ) : (
                    <DataTable
                        columns={Columns}
                        data={users}
                        filterColumn="isActive"
                        searchColumn="name"
                        filterOptions={filterOptions}
                    />
                )}
            </div>
        </div>
    );
}
