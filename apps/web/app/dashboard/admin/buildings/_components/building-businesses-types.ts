// Follows: app/dashboard/admin/units/_components/unit-history-api.ts (catalogue row 35; pattern 24: types beside the hook)
// Shape of GET /api/v1/admin/buildings/:buildingId/businesses (Brief 16 contract 3.4; periods per 3.1 to 3.3).
// Dates are UTC-midnight day keys (ISO strings); money is integer minor units (ADR-010).

export type BuildingBusinessKey = "sales" | "assoc" | "pm";
export type BuildingBusinessUse = "full" | "read_only" | "none";

export type SalesBuildingPeriod = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  costMinor: number | null;
  currency: string | null;
  unitCount: number;
  soldCount: number;
  soldTotalMinor: number;
};

export type AssocBuildingPeriod = {
  id: string;
  associationId: string;
  associationName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  unitCount: number;
};

export type PmBuildingPeriod = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  unitCount: number;
};

type BusinessEntry<K extends BuildingBusinessKey, P> = {
  business: K;
  name: string;
  use: BuildingBusinessUse;
  periods: P[];
};

export type BuildingBusinessesResponse = {
  building: { id: string; name: string };
  businesses: Array<
    | BusinessEntry<"sales", SalesBuildingPeriod>
    | BusinessEntry<"assoc", AssocBuildingPeriod>
    | BusinessEntry<"pm", PmBuildingPeriod>
  >;
};
