"use client";

// Follows: app/dashboard/admin/accounting/_components/TenantReceivablePanel.tsx on a ui/ page shell
// (header as financial/payments/_components/List.tsx; breadcrumb as units/_components/UnitDetailView.tsx). Catalogue row 13.

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LevyArrearsPanel } from "../_components/LevyArrearsPanel";
import { levyHref, useAssociation } from "../_components/levy-api";

export default function LevyArrearsPage() {
  const params = useParams();
  const id = params?.id as string;
  const association = useAssociation(id);
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <nav className="text-sm text-slate-500">
          <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
            Associations
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <Link href={levyHref.association(id)} className="transition-colors hover:text-slate-900">
            {association.data?.name ?? "Association"}
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium text-slate-900">Arrears</span>
        </nav>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Arrears</h1>
            <p className="max-w-xl text-sm text-muted-foreground">
              What each owner owes in levies, how overdue it is, and any credit they hold.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={levyHref.payments(id)}>Payments</Link>
            </Button>
          </div>
        </div>
        <LevyArrearsPanel associationId={id} />
      </div>
    </main>
  );
}
