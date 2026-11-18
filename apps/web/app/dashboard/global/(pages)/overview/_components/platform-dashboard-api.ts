// Follows: app/dashboard/global/(pages)/plans/_components/plans-api.ts (route-local types and one
// fetcher; catalogue rows 37, 38, 39).
import { apiFetch } from "@/lib/api-client";

/**
 * THE PLATFORM DASHBOARD'S ONE READ (item 4; the owner, PLATFORM.md section 6).
 *
 * Four money figures he asked for are NOT in this type, and that is the ruling rather than an
 * omission (his note of 05:10): "Four money figures with no source: leave them out of the screen
 * entirely. Not zero, not '—', not a card saying 'coming soon'. A dashboard that shows a figure it
 * cannot compute teaches people to distrust the ones it can." Invoiced, collected, outstanding and
 * revenue-by-plan arrive with the subscription invoice of his section 1, and not before.
 */
export type PlatformDashboard = {
  asOf: string;
  money: { recurringThisMonth: number; recurringLastMonth: number; changeOnLastMonth: number };
  companies: {
    total: number;
    newThisMonth: number;
    newLastMonth: number;
    inTrial: number;
    pastDue: number;
    /** Memberships the store marks EXPIRING_SOON. The API has always sent it; the console reads it. */
    expiringSoon: number;
    switchedOff: number;
    trials: Array<{ companyId: string; name: string; trialEndsOn: string | null; daysLeft: number | null }>;
  };
  opportunity: {
    nearOrOverAllowance: Array<{
      companyId: string;
      name: string;
      planName: string | null;
      buildings: number;
      allowance: number;
      over: number;
      paysNow: number;
      nextPlan: { id: string; name: string; monthlyPrice: number; maxBuildings: number } | null;
    }>;
    noNewBuildingIn90Days: Array<{ companyId: string; name: string; buildings: number; newestBuildingAt: string | null }>;
  };
  health: {
    alarms: Array<{ id: string; companyId: string | null; companyName: string | null; what: string | null; description: string | null; at: string }>;
    failedJobs: Array<{ id: string; companyId: string | null; source: string; message: string; at: string }>;
    silent30Days: Array<{ companyId: string; name: string; lastLogin: string | null }>;
  };
  usage: {
    perCompany: Array<{
      companyId: string;
      name: string;
      planName: string | null;
      pinnedVersion: number | null;
      buildings: number;
      buildingAllowance: number;
      unlimitedBuildings: boolean;
      staffLogins: number;
      staffAllowance: number;
      paysNow: number;
      discountAmount: number;
      discountPercent: number;
      extraBuildingsGranted: number;
      switchedOffModules: string[];
    }>;
    biggestByBuildings: Array<{ companyId: string; name: string; buildings: number; paysNow: number }>;
  };
};

export const PLATFORM_DASHBOARD_KEY = ["global", "dashboard", "platform"] as const;

export async function fetchPlatformDashboard(): Promise<PlatformDashboard> {
  const res = await apiFetch<PlatformDashboard>("/api/v1/global/dashboard/platform");
  if (!res.success || !res.data) throw new Error(typeof res.error === "string" ? res.error : "Could not load the platform dashboard");
  return res.data;
}

/** An allowance in words; no screen prints a negative number as a limit. */
export const allowanceWords = (value: number, noun: string) =>
  value < 0 ? `Unlimited ${noun}s` : `${value} ${noun}${value === 1 ? "" : "s"}`;
