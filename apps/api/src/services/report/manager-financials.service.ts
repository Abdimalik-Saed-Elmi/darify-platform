import type { ReportScope } from "./types";
import { getDashboardFinancials } from "./dashboard-financials.service";
import type { DateRange } from "./types";

export type ManagerFinancialsResult = Awaited<
  ReturnType<typeof getDashboardFinancials>
>;

export async function getManagerFinancials(input: {
  companyId: string;
  buildingIds: string[];
  period?: DateRange;
}): Promise<ManagerFinancialsResult> {
  const scope: ReportScope = {
    companyId: input.companyId,
    buildingIds: input.buildingIds,
  };

  return getDashboardFinancials(scope, input.period);
}
