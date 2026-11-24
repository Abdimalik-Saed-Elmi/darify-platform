"use client";

// Follows: app/dashboard/admin/reports/_components/ReportFilters.tsx (a select in a card above a report) and
// units/_components/List.tsx:44-102 (one filter kept in the URL with router.replace(..., { scroll: false })).
// The menu routes are flat and take the association as ?association=<id>; this picks it when it is absent, then renders the screen.
// The association list is section 2's useAssociations (associations/_components/association-api.ts), the one read of GET /associations.

import { Suspense, type ReactNode } from "react";
import { useRouter } from "@/lib/portal-nav";
import { usePathname, useSearchParams } from "next/navigation";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useAssociations } from "../../_components/association-api";

function Scope({ title, children }: { title: string; children: (associationId: string) => ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const id = search.get("association") ?? "";
  const { data: associations = [], isLoading } = useAssociations();

  const picker = (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:max-w-md">
      <Label className="text-sm font-medium text-slate-700">Association</Label>
      <SearchableSelect
        value={id}
        onValueChange={(v) => router.replace(`${pathname}?association=${encodeURIComponent(v)}`, { scroll: false })}
        placeholder={isLoading ? "Loading associations…" : "Select association"}
        searchPlaceholder="Search associations…"
        emptyText="No associations found."
        options={associations.map((a) => ({ value: a.id, label: a.name }))}
      />
    </div>
  );

  if (!id) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="max-w-xl text-sm text-muted-foreground">Choose an association to see its {title.toLowerCase()}.</p>
          </div>
          {picker}
        </div>
      </main>
    );
  }
  return (
    <>
      <div className="bg-slate-50 px-4 pt-4 md:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">{picker}</div>
      </div>
      {children(id)}
    </>
  );
}

export function AssociationScope(props: { title: string; children: (associationId: string) => ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Scope {...props} />
    </Suspense>
  );
}
