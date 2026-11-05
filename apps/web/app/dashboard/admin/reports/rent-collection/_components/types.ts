export type PeriodMode = "all" | "month" | "year" | "custom";

export type RentCollectionFilterState = {
  periodMode: PeriodMode;
  month: string;
  year: string;
  customFrom: string;
  customTo: string;
  buildingId: string;
  status: string;
};

export function defaultRentCollectionFilters(): RentCollectionFilterState {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return {
    periodMode: "all",
    month: `${y}-${m}`,
    year: String(y),
    customFrom: `${y}-${m}-01`,
    customTo: now.toISOString().slice(0, 10),
    buildingId: "",
    status: "_all",
  };
}

export function periodLabelFromFilters(
  filters: RentCollectionFilterState,
): string {
  if (filters.periodMode === "all") return "All time";
  if (filters.periodMode === "month") {
    const [y, m] = filters.month.split("-").map(Number);
    return new Date(y, (m || 1) - 1, 1).toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }
  if (filters.periodMode === "year") return filters.year;
  return `${filters.customFrom} – ${filters.customTo}`;
}

export function buildRentCollectionQuery(
  filters: RentCollectionFilterState,
): string {
  const params = new URLSearchParams();
  params.set("periodMode", filters.periodMode);

  if (filters.periodMode === "month") {
    params.set("month", filters.month);
  }
  if (filters.periodMode === "year") {
    params.set("year", filters.year);
  }
  if (filters.periodMode === "custom") {
    if (filters.customFrom) params.set("dateFrom", filters.customFrom);
    if (filters.customTo) params.set("dateTo", filters.customTo);
  }
  if (filters.buildingId) params.set("buildingId", filters.buildingId);
  if (filters.status !== "_all") params.set("status", filters.status);

  const s = params.toString();
  return s ? `?${s}` : "";
}

export const YEAR_OPTIONS = (() => {
  const current = new Date().getFullYear();
  return Array.from({ length: 12 }, (_, i) => String(current - 10 + i));
})();
