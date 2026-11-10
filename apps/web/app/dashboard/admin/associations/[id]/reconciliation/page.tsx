"use client";

// Follows: app/dashboard/admin/accounting/account-balances/page.tsx (HealthCheckPanel) on a ui/ page shell. Catalogue row 17.

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LevyReconciliationPanel } from "../_components/LevyReconciliationPanel";
import { levyHref, useAssociation } from "../_components/levy-api";

export default function LevyReconciliationPage() {
  const params = useParams();
  const id = params?.id as string;
  const association = useAssociation(id);
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <nav className="text-sm text-slate-500">
          <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
            Associations
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <Link href={levyHref.association(id)} className="transition-colors hover:text-slate-900">
            {association.data?.name ?? "Association"}
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium text-slate-900">Reconciliation</span>
        </nav>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Reconciliation</h1>
            <p className="max-w-xl text-sm text-muted-foreground">
              Bank, fund, arrears and owner credit, term by term, at a month end.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={levyHref.statement(id)}>Association statement</Link>
            </Button>
          </div>
        </div>
        <LevyReconciliationPanel associationId={id} />
      </div>
    </main>
  );
}
