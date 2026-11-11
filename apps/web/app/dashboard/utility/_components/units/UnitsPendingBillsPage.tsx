"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Search } from "lucide-react";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  getActiveUtilityCompanyId,
  setActiveUtilityCompanyId,
} from "@/lib/utility-active-company";
import { formatUnitDisplay } from "@/lib/format-unit-label";
import { UnitSearchCombobox } from "../bills/UnitSearchCombobox";
import { companyHeaders, type OccupiedUnit } from "../bills/bill-form-utils";
import type { AssignedUtilityCompany } from "../types";
import { UnitPendingBillsView } from "./UnitPendingBillsView";
import type { UnitPendingBillsStatement } from "./types";

export function UnitsPendingBillsPage() {
  const [companyId, setCompanyId] = useState(
    () => getActiveUtilityCompanyId() ?? "",
  );
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [selectedUnit, setSelectedUnit] = useState<OccupiedUnit | null>(null);

  const { data: companies = [] } = useQuery({
    queryKey: ["utility-my-companies"],
    queryFn: async () => {
      const res = await apiFetch<AssignedUtilityCompany[]>(
        "/api/v1/utility/my-companies",
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!companies.length) return;
    const valid =
      companyId && companies.some((c) => c.id === companyId)
        ? companyId
        : (companies.find((c) => c.isActiveContext)?.id ?? companies[0].id);
    if (valid !== companyId) {
      setCompanyId(valid);
      setActiveUtilityCompanyId(valid);
    }
  }, [companies, companyId]);

  const statementQuery = useQuery({
    queryKey: ["utility-unit-pending-bills", selectedUnitId, companyId],
    enabled: !!selectedUnitId && !!companyId,
    queryFn: async () => {
      const res = await apiFetch<UnitPendingBillsStatement>(
        `/api/v1/utility/units/${selectedUnitId}/pending-bills`,
        { headers: companyHeaders(companyId) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error));
      }
      return res.data;
    },
  });

  const headerSubtitle = useMemo(() => {
    if (!selectedUnit) {
      return "Search a unit to view its profile and all pending service bills in one statement.";
    }
    return `Pending waste, water, and electricity bills for ${formatUnitDisplay(selectedUnit.unitNumber)}.`;
  }, [selectedUnit]);

  return (
    <div className="space-y-6">
      <div className="print:hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-teal-600 via-emerald-500 to-cyan-500" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-end md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-teal-50 to-emerald-50 ring-1 ring-teal-100">
              <Building2 className="h-7 w-7 text-teal-600" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                Units
              </h1>
              <p className="mt-1 max-w-xl text-sm text-slate-500">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="w-full max-w-md space-y-1.5">
            <label
              htmlFor="utility-unit-search"
              className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              <Search className="h-3.5 w-3.5" />
              Search unit
            </label>
            <UnitSearchCombobox
              id="utility-unit-search"
              companyId={companyId}
              value={selectedUnitId}
              selectedUnit={selectedUnit}
              scope="all-assigned"
              placeholder="Search by unit number, building, or tenant…"
              onSelect={(unit) => {
                setSelectedUnit(unit);
                setSelectedUnitId(unit.id);
              }}
              onClear={() => {
                setSelectedUnit(null);
                setSelectedUnitId("");
              }}
            />
          </div>
        </div>
      </div>

      {!selectedUnitId ? (
        <div className="print:hidden rounded-xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
          <Building2 className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            Select a unit to open its service statement
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Pending waste, water, and electricity bills appear together with
            the unit profile and one downloadable PDF.
          </p>
        </div>
      ) : statementQuery.isLoading ? (
        <p className="print:hidden text-sm text-slate-500">
          Loading unit statement…
        </p>
      ) : statementQuery.error ? (
        <p className="print:hidden text-sm text-red-600">
          {(statementQuery.error as Error).message}
        </p>
      ) : statementQuery.data ? (
        <UnitPendingBillsView statement={statementQuery.data} />
      ) : null}
    </div>
  );
}
