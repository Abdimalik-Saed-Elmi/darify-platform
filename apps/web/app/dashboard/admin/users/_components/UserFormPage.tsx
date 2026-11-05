"use client";

import Link from "@/lib/portal-link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserForm, type UserFormValues } from "./UserForm";
import type { Building } from "../../buildings/_components/types";
import type { TenantRow } from "../../tenants/_components/types";
import type { CompanyUserRow } from "../types";

type Props = {
  mode: "create" | "edit";
  title: string;
  description: string;
  buildings: Building[];
  tenants: TenantRow[];
  initialUser?: CompanyUserRow | null;
  submitting: boolean;
  onSubmit: (values: UserFormValues) => void;
  onCancel: () => void;
};

export function UserFormPage({
  mode,
  title,
  description,
  buildings,
  tenants,
  initialUser,
  submitting,
  onSubmit,
  onCancel,
}: Props) {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="-ml-2 gap-2 text-slate-600">
          <Link href="/dashboard/admin/users">
            <ChevronLeft className="h-4 w-4" />
            Back to users
          </Link>
        </Button>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
          <div className="border-b border-slate-100 px-6 py-6 md:px-10">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
              {title}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
          </div>
          <div className="px-6 py-8 md:px-10">
            <UserForm
              key={initialUser?.id ?? "new"}
              mode={mode}
              buildings={buildings}
              tenants={tenants}
              initialUser={initialUser}
              submitting={submitting}
              onSubmit={onSubmit}
              onCancel={onCancel}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
