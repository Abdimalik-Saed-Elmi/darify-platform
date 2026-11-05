"use client";

import Link from "@/lib/portal-link";
import {
  ArrowRight,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TenantDetailData } from "./types";

type Props = {
  tenant: TenantDetailData;
};

export function TenantPortalAccessCard({ tenant }: Props) {
  const user = tenant.user;

  if (user) {
    return (
      <section className="overflow-hidden rounded-xl border border-emerald-200/80 bg-white shadow-sm">
        <header className="relative overflow-hidden border-b border-emerald-100 bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-600 px-4 py-4">
          <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Portal Access</h2>
              <p className="text-xs text-emerald-100">Tenant can sign in to the app</p>
            </div>
          </div>
        </header>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">{user.name}</p>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                user.isActive
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-600",
              )}
            >
              {user.isActive ? "Active" : "Inactive"}
            </span>
          </div>
          <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2.5 text-xs text-slate-600">
            <p className="flex items-center gap-2 truncate">
              <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {user.email}
            </p>
            {user.phone && (
              <p className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {user.phone}
              </p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full border-emerald-200 text-emerald-800 hover:bg-emerald-50"
            asChild
          >
            <Link href={`/dashboard/admin/users/${user.id}`}>
              <UserCheck className="mr-2 h-4 w-4" />
              View user account
              <ArrowRight className="ml-auto h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-violet-200/80 bg-white shadow-sm">
      <header className="relative overflow-hidden border-b border-violet-100 bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 px-4 py-4">
        <div className="absolute -left-4 bottom-0 h-20 w-20 rounded-full bg-white/10 blur-xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
            <KeyRound className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Portal Access</h2>
            <p className="text-xs text-violet-100">No login linked yet</p>
          </div>
        </div>
      </header>
      <div className="space-y-4 p-4">
        <p className="text-sm leading-relaxed text-slate-600">
          Give this tenant a secure portal account so they can view leases, pay rent,
          and receive Messages and Reminders.
        </p>
        <ul className="space-y-2 text-xs text-slate-500">
          <li className="flex items-center gap-2">
            <UserCheck className="h-3.5 w-3.5 text-violet-500" />
            Pre-filled from tenant profile
          </li>
          <li className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-violet-500" />
            Role locked to Tenant
          </li>
        </ul>
        <Button
          className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700"
          asChild
        >
          <Link href={`/dashboard/admin/tenants/${tenant.id}/create-user`}>
            <KeyRound className="mr-2 h-4 w-4" />
            Create portal user
            <ArrowRight className="ml-auto h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
