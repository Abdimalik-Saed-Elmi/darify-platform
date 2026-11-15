"use client";

import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { defaultReportDateRange } from "./types";
import type { FilterOption } from "./ReportFilters";

export function useReportBuildings() {
  return useQuery({
    queryKey: ["admin", "buildings", "reports"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/buildings",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Buildings");
      return res.data.map((b) => ({ id: b.id, label: b.name }));
    },
  });
}

export function useReportTenants() {
  return useQuery({
    queryKey: ["admin", "tenants", "reports"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; displayName: string | null }>>(
        "/api/v1/admin/tenants?limit=500",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Tenants");
      return res.data.map((t) => ({
        id: t.id,
        label: t.displayName ?? "Tenant",
      }));
    },
  });
}

export function useReportAccounts() {
  return useQuery({
    queryKey: ["admin", "accounts", "reports"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/financial/accounts",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Accounts");
      return res.data.map((a) => ({ id: a.id, label: a.name }));
    },
  });
}

export function useReportCategories() {
  return useQuery({
    queryKey: ["admin", "expense-categories", "reports"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/expenses/categories",
      );
      if (!res.success || !res.data) throw new Error(res.error || "Categories");
      return res.data.map((c) => ({ id: c.id, label: c.name }));
    },
  });
}

/**
 * `startAllTime` opens the report with NO range applied — every row — while the picker still holds
 * the usual twelve-month default, so pressing Apply narrows it as before.
 *
 * The owner, 15 November 2026, 11:10 s4: the expenses report "is now the destination for a figure
 * that left the dashboard, and the dashboard's figure was All time. A number must not change
 * meaning because of where you arrived from." Only the caller that asks for it is affected; every
 * other report keeps the twelve months.
 */
export function useDateRangeFilters(defaultMonthsBack = 5, startAllTime = false) {
  const defaults = defaultReportDateRange();
  const [draftFrom, setDraftFrom] = useState(defaults.from);
  const [draftTo, setDraftTo] = useState(defaults.to);
  const [from, setFrom] = useState(startAllTime ? "" : defaults.from);
  const [to, setTo] = useState(startAllTime ? "" : defaults.to);

  const apply = useCallback(() => {
    setFrom(draftFrom);
    setTo(draftTo);
  }, [draftFrom, draftTo]);

  return {
    draftFrom,
    draftTo,
    setDraftFrom,
    setDraftTo,
    from,
    to,
    apply,
    defaultMonthsBack,
  };
}

export function useBuildingFilter(buildings: FilterOption[] = []) {
  const [draftBuildingId, setDraftBuildingId] = useState("_all");
  const [buildingId, setBuildingId] = useState("");

  const applyBuilding = useCallback(() => {
    setBuildingId(draftBuildingId === "_all" ? "" : draftBuildingId);
  }, [draftBuildingId]);

  return {
    draftBuildingId,
    setDraftBuildingId,
    buildingId,
    applyBuilding,
    buildings,
  };
}

export function buildReportParams(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) q.set(k, v);
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const PNL_PERIODS = [
  { value: "today", label: "Today" },
  { value: "this_week", label: "This Week" },
  { value: "this_month", label: "This Month" },
  { value: "this_year", label: "This Year" },
  { value: "custom", label: "Custom" },
] as const;

export const RENT_COLLECTION_PERIODS = [
  { value: "all_time", label: "All Time" },
  { value: "this_month", label: "This Month" },
  { value: "this_year", label: "This Year" },
  { value: "custom", label: "Custom Range" },
] as const;

export function useRentCollectionPeriod() {
  const [draftPeriod, setDraftPeriod] = useState("all_time");
  const [period, setPeriod] = useState("all_time");
  const dates = useDateRangeFilters();

  const apply = useCallback(() => {
    setPeriod(draftPeriod);
    if (draftPeriod === "custom") dates.apply();
  }, [draftPeriod, dates]);

  const queryString = useMemo(() => {
    const params: Record<string, string | undefined> = { period };
    if (period === "custom") {
      params.dateFrom = dates.from;
      params.dateTo = dates.to;
    }
    return buildReportParams(params);
  }, [period, dates.from, dates.to]);

  return {
    draftPeriod,
    setDraftPeriod,
    period,
    apply,
    queryString,
    draftFrom: dates.draftFrom,
    draftTo: dates.draftTo,
    setDraftFrom: dates.setDraftFrom,
    setDraftTo: dates.setDraftTo,
  };
}

export function usePnlPeriod() {
  const [draftPeriod, setDraftPeriod] = useState("this_month");
  const [period, setPeriod] = useState("this_month");
  const dates = useDateRangeFilters();

  const apply = useCallback(() => {
    setPeriod(draftPeriod);
    if (draftPeriod === "custom") dates.apply();
  }, [draftPeriod, dates]);

  const queryString = useMemo(() => {
    if (period === "custom") {
      return buildReportParams({ dateFrom: dates.from, dateTo: dates.to, period });
    }
    return buildReportParams({ period });
  }, [period, dates.from, dates.to]);

  const {
    apply: applyDates,
    draftFrom,
    draftTo,
    setDraftFrom,
    setDraftTo,
    from,
    to,
  } = dates;

  return {
    draftPeriod,
    setDraftPeriod,
    period,
    apply,
    queryString,
    showCustomDates: draftPeriod === "custom",
    draftFrom,
    draftTo,
    setDraftFrom,
    setDraftTo,
    from,
    to,
    applyDates,
  };
}
