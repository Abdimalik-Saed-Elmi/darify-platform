"use client";

import Link from "@/lib/portal-link";
import { UserCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TenantRow } from "./types";

function userInitials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "U";
}

type Props = {
  tenant: TenantRow;
  variant?: "table" | "compact";
};

export function TenantPortalUserCell({ tenant, variant = "table" }: Props) {
  const user = tenant.user;

  if (user) {
    return (
      <Link
        href={`/dashboard/admin/users/${user.id}`}
        className={cn(
          "group inline-flex max-w-[200px] items-center gap-1.5 rounded-md border border-emerald-200/80 bg-gradient-to-r from-emerald-50 to-teal-50 px-2 py-1 transition-all hover:border-emerald-300 hover:shadow-sm",
          variant === "compact" && "max-w-none",
        )}
        title="Manage portal user"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-[10px] font-bold text-white shadow-sm">
          {userInitials(user.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold text-slate-900 group-hover:text-emerald-800">
            {user.name}
          </span>
          <span className="flex items-center gap-1 text-[10px] text-emerald-700">
            <UserCheck className="h-3 w-3 shrink-0" />
            {user.isActive ? "Portal active" : "Inactive"}
          </span>
        </span>
      </Link>
    );
  }

  return (
    <span className="text-sm text-slate-400">No portal</span>
  );
}
