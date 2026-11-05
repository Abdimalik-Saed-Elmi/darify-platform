"use client";

import { Mail, Phone, ShieldCheck } from "lucide-react";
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
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-100 px-4 py-4">
        <h2 className="text-sm font-semibold text-slate-900">Portal Access</h2>
        <p className="text-xs text-slate-500">No login linked yet</p>
      </header>
      <div className="p-4">
        <p className="text-sm leading-relaxed text-slate-600">
          This tenant does not have a portal account. An administrator can
          create one from the company admin portal.
        </p>
      </div>
    </section>
  );
}
