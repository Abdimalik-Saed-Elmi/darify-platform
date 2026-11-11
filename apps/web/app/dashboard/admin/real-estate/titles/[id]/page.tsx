"use client";

// Follows: app/dashboard/admin/units/[id]/page.tsx (catalogue rows 27-30, pattern 2). The page owns the queries and the three states.
// The route id is the unit's id: no endpoint lists chains or reads one by anything a register could hold, and a chain is one per unit.
// A unit with no chain shows the empty state with the action that opens it.

import Link from "@/lib/portal-link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, ScrollText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { useSalesUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { TitleDetailView } from "../_components/TitleDetailView";
import { TitleLocationDialog } from "../_components/TitleLocationDialog";
import { CompletenessPanel } from "../_components/CompletenessPanel";
import { titleHref, useUnitChain } from "../_components/title-api";

type UnitHead = { unitNumber: string; building?: { name: string } | null };

export default function TitleDetailPage() {
  const { readOnly } = useSalesUse();
  const params = useParams();
  const unitId = params?.id as string;
  const [openChain, setOpenChain] = useState(false);

  const unit = useQuery({
    queryKey: ["unit", unitId],
    enabled: !!unitId,
    queryFn: async () => {
      const res = await apiFetch<UnitHead>(`/api/v1/admin/units/${unitId}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch unit");
      if (!res.data) throw new Error("Unit not found");
      return res.data;
    },
  });
  const chain = useUnitChain(unitId);

  if (unit.isLoading || chain.isLoading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-900" />
        <p className="text-sm text-slate-500">Loading title evidence...</p>
      </div>
    );
  }

  if (unit.error || chain.error || !unit.data || !chain.data) {
    const err = unit.error ?? chain.error;
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
          <AlertCircle className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">Title evidence not found</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">{err instanceof Error ? err.message : "This unit does not exist."}</p>
        <Button variant="outline" className="mt-5" asChild>
          <Link href={titleHref.list}>
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to titles
          </Link>
        </Button>
      </div>
    );
  }

  const unitLabel = unit.data.building?.name ? `${unit.data.building.name} · ${unit.data.unitNumber}` : unit.data.unitNumber;

  if (!chain.data.chain) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <nav className="text-sm text-slate-500">
            <Link href={titleHref.list} className="transition-colors hover:text-slate-900">
              Titles
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-medium text-slate-900">{unitLabel}</span>
          </nav>
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <ScrollText className="h-6 w-6 text-slate-400" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No title chain yet</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                This unit has no title evidence. Open its chain to record the plot, its coordinates, the owners and their papers.
              </p>
              {!readOnly ? (
                <Button size="sm" className="mt-5" onClick={() => setOpenChain(true)}>
                  Open title chain
                </Button>
              ) : null}
            </div>
          </div>
          {chain.data.emptyScore && <CompletenessPanel completeness={chain.data.emptyScore} />}
        </div>
        <TitleLocationDialog open={openChain} onOpenChange={setOpenChain} unitId={unitId} chain={null} />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <TitleDetailView unitId={unitId} unitLabel={unitLabel} view={chain.data.chain} />
      </div>
    </main>
  );
}
