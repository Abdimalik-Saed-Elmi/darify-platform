import type { RentScheduleRow } from "../../leases/_components/types";

export interface AggregatedScheduleRow {
  schedule: RentScheduleRow;
  leaseId: string;
  contractNumber: string | null;
  tenantName: string;
  buildingName: string;
  unitNumber: string;
}
