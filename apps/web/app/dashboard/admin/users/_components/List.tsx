"use client";

import React, { useMemo } from "react";
import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useQuery } from "@tanstack/react-query";
import {
  PlusIcon,
  Users,
  UserCheck,
  Shield,
  KeyRound,
  XCircle,
} from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import { columns, filterOptions } from "./Column";
import type { CompanyUserRow } from "../types";
import { usePortal } from "@/lib/portal";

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
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
            {value}
          </p>
          {sub && (
            <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
          )}
        </div>
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100",
            iconClass,
          )}
        >
          <Icon className="h-4 w-4 text-slate-600" />
        </div>
      </div>
    </div>
  );
}

export function UserList() {
  const router = useRouter();
  const { kind } = usePortal();

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ["admin-company-users"],
    queryFn: async () => {
      const response = await apiFetch<CompanyUserRow[]>("/api/v1/admin/users");
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to fetch users");
      }
      const list = response.data || [];
      return list.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });

  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive).length;
    const inactive = total - active;
    const managers = users.filter((u) => u.role === "MANAGER").length;
    const tenants = users.filter((u) => u.role === "TENANT").length;
    const admins = users.filter((u) => u.role === "ADMIN").length;
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const addedRecently = users.filter(
      (u) => new Date(u.createdAt).getTime() >= thirtyDaysAgo,
    ).length;
  const tenantsLinked = users.filter((u) => u.role === "TENANT" && u.tenant).length;

    return {
      total,
      active,
      inactive,
      managers,
      tenants,
      admins,
      addedRecently,
      tenantsLinked,
    };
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Users
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            {kind === "manager"
              ? "Manage accounts for your buildings — managers, owners, and tenant portal logins."
              : "Manage company accounts — admins, managers, owners, and tenant portal logins from one place."}
          </p>
        </div>

        <Link
          href="/dashboard/admin/users/new"
          className="inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          New User
        </Link>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Total users"
            value={stats.total}
            sub={
              stats.addedRecently > 0
                ? `${stats.addedRecently} added in last 30 days`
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
                : stats.total > 0
                  ? "All users active"
                  : undefined
            }
            icon={UserCheck}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Managers"
            value={stats.managers}
            sub={stats.admins > 0 ? `${stats.admins} admin${stats.admins > 1 ? "s" : ""}` : undefined}
            icon={Shield}
          />
          <StatCard
            label="Tenant logins"
            value={stats.tenants}
            sub={
              stats.tenants > 0
                ? `${stats.tenantsLinked} linked to profiles`
                : undefined
            }
            icon={KeyRound}
          />
        </div>
      )}

      {!isLoading && stats.total > 0 && stats.inactive > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900">
          <XCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <strong>{stats.inactive}</strong>{" "}
            {stats.inactive === 1 ? "user is" : "users are"} inactive and cannot
            sign in until reactivated.
          </span>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : users.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Users className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No users yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Add staff or tenant portal accounts. Managers need building
              assignments; tenant users must link to a tenant profile.
            </p>
            <button
              type="button"
              onClick={() => router.push("/dashboard/admin/users/new")}
              className="mt-4 inline-flex items-center rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first user
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={users}
            searchColumn="name"
            filterColumn="role"
            filterOptions={filterOptions}
            filterTitle="Role"
            variant="clean"
          />
        )}
      </div>
    </div>
  );
}
