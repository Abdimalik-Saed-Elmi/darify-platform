// Follows: app/dashboard/admin/associations/_components/association-api.ts (catalogue rows 2-4, 24)
import { useQueries, useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { BuildingDetail } from "@/app/dashboard/admin/buildings/_components/types";

// Shape of GET /api/v1/admin/associations/:associationId/building-attachments (Brief 16 contract 3.2).
export type SharedPartKind =
  | "LIFT"
  | "STAIRS"
  | "ROOF"
  | "WATER_PUMP"
  | "GENERATOR"
  | "GUARD_HOUSE"
  | "GROUNDS"
  | "OTHER";

export const SHARED_PART_LABELS: Record<SharedPartKind, string> = {
  LIFT: "Lift",
  STAIRS: "Stairs",
  ROOF: "Roof",
  WATER_PUMP: "Water pump",
  GENERATOR: "Generator",
  GUARD_HOUSE: "Guard house",
  GROUNDS: "Grounds",
  OTHER: "Other",
};

export type CommitteeOffice = "CHAIR" | "TREASURER" | "SECRETARY" | "MEMBER";

export const OFFICE_LABELS: Record<CommitteeOffice, string> = {
  CHAIR: "Chair",
  TREASURER: "Treasurer",
  SECRETARY: "Secretary",
  MEMBER: "Member",
};

export type VotingRule = "BY_QUOTA" | "ONE_PER_UNIT";

export const VOTING_RULE_LABELS: Record<VotingRule, string> = {
  BY_QUOTA: "By quota",
  ONE_PER_UNIT: "One vote per unit",
};

export interface AssociationBuildingPeriod {
  id: string;
  /** Not in the contract's list for this route; the brief says the attachment gives it. */
  buildingId: string;
  associationId: string;
  associationName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  foundedOn: string | null;
  bylawsDatedOn: string | null;
  bylawsDocumentId: string | null;
  votingRule: VotingRule;
  quorumBasisPoints: number | null;
  unitCount: number;
  sharedParts: {
    id: string;
    kind: SharedPartKind;
    name: string;
    note?: string | null;
    effectiveFrom?: string;
    effectiveTo?: string | null;
  }[];
  committee: {
    id: string;
    personId: string;
    name: string | null;
    office: CommitteeOffice;
    effectiveFrom: string;
    effectiveTo: string | null;
  }[];
}

export function useAssociationBuildingAttachments(associationId: string) {
  return useQuery({
    queryKey: ["association-building-attachments", associationId],
    enabled: !!associationId,
    queryFn: async () => {
      const res = await apiFetch<{ periods: AssociationBuildingPeriod[] }>(
        `/api/v1/admin/associations/${associationId}/building-attachments`,
      );
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch building attachments");
      return res.data?.periods ?? [];
    },
  });
}

/** The same read the building page makes (buildings/[id]/page.tsx), one per building id. */
export function useBuildingsById(ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["building", id],
      queryFn: async () => {
        const res = await apiFetch<BuildingDetail>(`/api/v1/admin/buildings/${id}`);
        if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch building");
        if (!res.data) throw new Error("Building not found");
        return res.data;
      },
    })),
  });
}
