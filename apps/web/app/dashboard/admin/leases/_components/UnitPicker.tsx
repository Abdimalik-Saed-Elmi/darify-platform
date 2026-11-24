"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { UnitRow } from "../../units/_components/types";

type Props = {
  buildingId: string;
  value: string;
  onChange: (unitId: string) => void;
  error?: string;
};

export function UnitPicker({ buildingId, value, onChange, error }: Props) {
  const [search, setSearch] = useState("");

  const { data: units = [], isFetching } = useQuery({
    queryKey: ["units", "lease-form", buildingId, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", "100");
      params.set("buildingId", buildingId);
      params.set("forLeaseAssignment", "true");
      if (search.trim()) params.set("search", search.trim());
      const res = await apiFetch<UnitRow[]>(
        `/api/v1/admin/units?${params.toString()}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load units");
      }
      return sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber);
    },
    enabled: !!buildingId,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!buildingId) onChange("");
  }, [buildingId, onChange]);

  if (!buildingId) {
    return (
      <div className="space-y-2">
        <Label required>Unit</Label>
        <p className="text-sm text-slate-500">Select a building first.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label required>Unit</Label>
      <Input
        placeholder="Search unit number…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white">
        {isFetching ? (
          <p className="p-3 text-sm text-slate-500">Loading…</p>
        ) : units.length === 0 ? (
          <p className="p-3 text-sm text-slate-500">No units found.</p>
        ) : (
          units.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => onChange(u.id)}
              className={`flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-violet-50 ${value === u.id ? "bg-violet-100 font-medium" : ""
                }`}
            >
              <span>{u.unitNumber}</span>
              <span className="text-xs text-slate-500">Fl. {u.floorNumber}</span>
            </button>
          ))
        )}
      </div>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
    </div>
  );
}
