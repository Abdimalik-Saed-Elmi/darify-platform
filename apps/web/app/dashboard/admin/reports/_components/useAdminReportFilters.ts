"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import {
  buildReportQuery,
  defaultReportDateRange,
  type ReportGranularity,
} from "./types";
import type { BuildingOption } from "./BuildingFilter";

export function useAdminReportFilters(options?: { withGranularity?: boolean }) {
  const r = defaultReportDateRange();
  const [from, setFrom] = useState(r.from);
  const [to, setTo] = useState(r.to);
  const [buildingId, setBuildingId] = useState("");
  const [granularity, setGranularity] = useState<ReportGranularity>("monthly");

  const { data: buildings = [], isLoading: buildingsLoading } = useQuery({
    queryKey: ["admin", "buildings", "reports"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>("/api/v1/admin/buildings");
      if (!res.success || !res.data) throw new Error(res.error || "Buildings");
      return res.data;
    },
  });

  const queryString = buildReportQuery(
    options?.withGranularity
      ? { from, to, buildingId, granularity }
      : { from, to, buildingId },
  );

  return {
    from,
    to,
    buildingId,
    granularity,
    setFrom,
    setTo,
    setBuildingId,
    setGranularity,
    buildings,
    buildingsLoading,
    queryString,
  };
}
