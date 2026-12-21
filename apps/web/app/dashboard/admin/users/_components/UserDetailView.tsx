"use client";

import Link from "@/lib/portal-link";
import { isLockedLogin, usePortal } from "@/lib/portal";
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Edit,
  KeyRound,
  Mail,
  Phone,
  Shield,
  User,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatUserDate,
  USER_ROLE_LABELS,
  userDisplayTenantName,
  type CompanyUserRow,
} from "../types";

function userInitials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "U";
}

function ContactTile({
  label,
  value,
  icon: Icon,
  iconBg,
  iconColor,
  href,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  href?: string;
}) {
  const inner = (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-slate-300">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            iconBg,
          )}
        >
          <Icon className={cn("h-4 w-4", iconColor)} />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-1 truncate text-sm font-medium text-slate-900">{value}</p>
        </div>
      </div>
    </div>
  );
  if (href) {
    return (
      <Link href={href} className="block">
        {inner}
      </Link>
    );
  }
  return inner;
}

type Props = {
  user: CompanyUserRow;
};

export function UserDetailView({ user }: Props) {
  const locked = isLockedLogin(usePortal(), user.role);
  const buildings = user.staffAssignments
    ?.map((a) => a.building?.name)
    .filter(Boolean) as string[];

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/users"
          className="transition-colors hover:text-slate-900"
        >
          Users
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{user.name}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xl font-bold text-slate-600 shadow-sm">
              {userInitials(user.name)}
            </div>
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    user.isActive
                      ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-200",
                  )}
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {user.isActive ? "Active" : "Inactive"}
                </Badge>
                <Badge className="border-0 bg-slate-900 px-2.5 text-[11px] font-medium text-white hover:bg-slate-900">
                  {USER_ROLE_LABELS[user.role] ?? user.role}
                </Badge>
                <Badge
                  className={cn(
                    "border-0 px-2.5 text-[11px] font-medium",
                    user.twoFactorEnabled
                      ? "bg-sky-100 text-sky-700 hover:bg-sky-100"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-100",
                  )}
                >
                  2FA {user.twoFactorEnabled ? "On" : "Off"}
                </Badge>
              </div>
              <h1 className="truncate text-xl font-bold text-slate-900 md:text-2xl">
                {user.name}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {user.email}
                </span>
                {user.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {user.phone}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {!locked && (
              <Button className="bg-slate-900 hover:bg-slate-800" asChild>
                <Link href={`/dashboard/admin/users/${user.id}/edit`}>
                  <Edit className="mr-2 h-4 w-4" />
                  Edit
                </Link>
              </Button>
            )}
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/admin/users">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to List
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Role
              </p>
              <p className="mt-1.5 text-lg font-bold text-slate-900">
                {USER_ROLE_LABELS[user.role] ?? user.role}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Last login
              </p>
              <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-900">
                {user.lastLogin ? formatUserDate(user.lastLogin) : "Never"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Member since
              </p>
              <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-900">
                {formatUserDate(user.createdAt)}
              </p>
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <User className="h-4 w-4 text-slate-600" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">
                Account details
              </h2>
            </header>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <ContactTile
                label="Email"
                value={user.email}
                icon={Mail}
                iconBg="bg-blue-50"
                iconColor="text-blue-600"
              />
              <ContactTile
                label="Phone"
                value={user.phone?.trim() || "—"}
                icon={Phone}
                iconBg="bg-emerald-50"
                iconColor="text-emerald-600"
              />
            </div>
          </section>

          {user.role === "MANAGER" && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50">
                    <Building2 className="h-4 w-4 text-indigo-600" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Building assignments
                  </h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {buildings.length}
                </span>
              </header>
              {buildings.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-500">
                  No buildings assigned yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {user.staffAssignments.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                      <Building2 className="h-4 w-4 text-slate-400" />
                      <span className="text-sm font-medium text-slate-900">
                        {a.building?.name ?? "Building"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {user.role === "TENANT" && (
            <section className="overflow-hidden rounded-xl border border-violet-200/80 bg-white shadow-sm">
              <header className="flex items-center gap-3 border-b border-violet-100 bg-violet-50/50 px-5 py-4">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-100">
                  <KeyRound className="h-4 w-4 text-violet-600" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Linked tenant profile
                </h2>
              </header>
              {user.tenant ? (
                <div className="p-5">
                  <ContactTile
                    label="Tenant"
                    value={userDisplayTenantName(user.tenant)}
                    icon={Users}
                    iconBg="bg-violet-50"
                    iconColor="text-violet-600"
                    href={`/dashboard/admin/tenants/${user.tenant.id}`}
                  />
                </div>
              ) : (
                <p className="px-5 py-8 text-sm text-amber-700">
                  No tenant profile linked. Edit this user to assign a tenant.
                </p>
              )}
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="border-b border-slate-100 px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Shield className="h-4 w-4 text-slate-500" />
                Activity
              </h2>
            </header>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="flex justify-between px-4 py-3">
                <dt className="text-slate-600">Created</dt>
                <dd className="font-medium tabular-nums text-slate-900">
                  {formatUserDate(user.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="text-slate-600">Updated</dt>
                <dd className="font-medium tabular-nums text-slate-900">
                  {formatUserDate(user.updatedAt)}
                </dd>
              </div>
              <div className="flex justify-between bg-slate-50/80 px-4 py-3">
                <dt className="font-medium text-slate-700">Last login</dt>
                <dd className="font-bold tabular-nums text-slate-900">
                  {user.lastLogin ? formatUserDate(user.lastLogin) : "Never"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Account ID
            </p>
            <p className="mt-1 font-mono text-[11px] text-slate-600">{user.id}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
