import prisma from "@/lib/prisma";
import { computeBilling, overrideIsLive, type LiveOverride, type PinnedPricing } from "@/services/company-override.service";
// Billing may not read core (ADR-009): platform holds the building reader, as it does for the
// single-company picture. The architecture check refused the direct read twice before this.
import { buildingCountsByCompany } from "@/areas/platform/ports/building-count";
import { PROCESS_FAULT_AUDIT_ACTION } from "@/lib/process-fault";
// A PostingFailure is the books' (ADR-009), and billing may not read books: books plugs its own
// reader into platform's port, and the dashboard asks platform. The check refused the direct read.
import { recentJobFailures } from "@/areas/platform/ports/job-failures";

/**
 * THE PLATFORM DASHBOARD (item 4; the owner, PLATFORM.md section 6, built 16 November 2026).
 *
 * His blocks, in the order he set them, and the order is the point - money first, then who the
 * companies are, then the one that pays for the rest:
 *
 *   Money        recurring revenue this month, and the change on last month
 *   Companies    total, new this month, in trial (WITH END DATES, soonest first), past due, off
 *   Opportunity  over or within one of their building allowance, with what they pay and what the
 *                next plan would cost; and companies that have added no building in 90 days
 *   Health       alarms by company, failed scheduled jobs, companies nobody has signed into in 30 days
 *   Usage        buildings and logins against allowance; the biggest companies by buildings
 *
 * WHAT IS DELIBERATELY NOT HERE (his ruling of 05:10, after my measurement found they had no
 * source):
 *
 *   "Four money figures with no source: leave them out of the screen entirely. Not zero, not '—',
 *    not a card saying 'coming soon'. A dashboard that shows a figure it cannot compute teaches
 *    people to distrust the ones it can. Recurring revenue goes in, because it has a source.
 *    Invoiced, collected, outstanding and revenue-by-plan arrive with section 1's invoice and not
 *    before."
 *
 * So this file computes no invoiced, collected, outstanding or revenue-by-plan, and returns no keys
 * for them. There is nothing to hide on the screen because there is nothing in the data.
 *
 * It reads in a handful of batched queries rather than per company, and it works the money out with
 * `computeBilling` - the same function the single-company read uses - so the figure on this screen
 * and the figure on a company's own screen cannot drift.
 */

const DAY = 24 * 60 * 60 * 1000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const startOfMonth = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
const startOfPrevMonth = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - 1, 1));

export type PlatformDashboard = Awaited<ReturnType<typeof platformDashboard>>;

export async function platformDashboard(at: Date = new Date()) {
  const monthStart = startOfMonth(at);
  const prevMonthStart = startOfPrevMonth(at);
  const ninetyDaysAgo = new Date(at.getTime() - 90 * DAY);
  const thirtyDaysAgo = new Date(at.getTime() - 30 * DAY);

  const [companies, plans, versions, memberships, overrides, buildings, users, entitlements] = await Promise.all([
    prisma.company.findMany({
      where: { isDeleted: false },
      select: { id: true, name: true, currentPlanId: true, currentMembershipId: true, isActive: true, createdAt: true },
    }),
    prisma.subscriptionPlan.findMany({
      where: { isDeleted: false },
      select: { id: true, name: true, monthlyPrice: true, setupPrice: true, pricePerExtraBuilding: true, maxBuildings: true, maxStaffUsers: true, retiredAt: true, sortOrder: true },
    }),
    prisma.subscriptionPlanVersion.findMany({
      select: { id: true, planId: true, version: true, monthlyPrice: true, setupPrice: true, pricePerExtraBuilding: true, maxBuildings: true, maxStaffUsers: true },
    }),
    prisma.companyMembership.findMany({
      select: { id: true, companyId: true, planId: true, planVersionId: true, status: true, startDate: true, endDate: true },
    }),
    prisma.companyOverride.findMany({ where: { revokedAt: null } }),
    buildingCountsByCompany(),
    prisma.user.findMany({
      where: { isDeleted: false, companyId: { not: null } },
      select: { id: true, companyId: true, role: true, lastLogin: true, isActive: true },
    }),
    prisma.entitlement.findMany({ select: { companyId: true, capability: true, status: true, trialEndsOn: true, endsOn: true } }),
  ]);

  const planById = new Map(plans.map((p) => [p.id, p]));
  const versionById = new Map(versions.map((v) => [v.id, v]));
  const latestVersionByPlan = new Map<string, (typeof versions)[number]>();
  for (const v of versions) {
    const seen = latestVersionByPlan.get(v.planId);
    if (!seen || v.version > seen.version) latestVersionByPlan.set(v.planId, v);
  }
  const membershipByCompany = new Map<string, (typeof memberships)[number]>();
  for (const m of memberships) {
    const seen = membershipByCompany.get(m.companyId);
    if (!seen || m.startDate > seen.startDate) membershipByCompany.set(m.companyId, m);
  }
  const overridesByCompany = new Map<string, LiveOverride[]>();
  for (const o of overrides) {
    if (!overrideIsLive(o, at)) continue;
    const list = overridesByCompany.get(o.companyId) ?? [];
    list.push(o);
    overridesByCompany.set(o.companyId, list);
  }
  const buildingsByCompany = buildings;
  const staffByCompany = new Map<string, { logins: number; lastLogin: Date | null }>();
  for (const u of users) {
    if (!u.companyId) continue;
    const row = staffByCompany.get(u.companyId) ?? { logins: 0, lastLogin: null };
    if (["ADMIN", "MANAGER"].includes(u.role) && u.isActive) row.logins += 1;
    if (u.lastLogin && (!row.lastLogin || u.lastLogin > row.lastLogin)) row.lastLogin = u.lastLogin;
    staffByCompany.set(u.companyId, row);
  }

  /** One company's whole picture, from the shared arithmetic. */
  const rows = companies.map((c) => {
    const membership = membershipByCompany.get(c.id);
    const plan = c.currentPlanId ? planById.get(c.currentPlanId) ?? null : null;
    const pinnedVersion = membership?.planVersionId ? versionById.get(membership.planVersionId) ?? null : null;
    const pinned: PinnedPricing | null = pinnedVersion
      ? {
          monthlyPrice: pinnedVersion.monthlyPrice,
          setupPrice: pinnedVersion.setupPrice,
          pricePerExtraBuilding: pinnedVersion.pricePerExtraBuilding,
          maxBuildings: pinnedVersion.maxBuildings,
          maxStaffUsers: pinnedVersion.maxStaffUsers,
        }
      : plan
        ? {
            monthlyPrice: plan.monthlyPrice,
            setupPrice: plan.setupPrice,
            pricePerExtraBuilding: plan.pricePerExtraBuilding,
            maxBuildings: plan.maxBuildings,
            maxStaffUsers: plan.maxStaffUsers,
          }
        : null;
    const live = overridesByCompany.get(c.id) ?? [];
    const b = buildingsByCompany.get(c.id) ?? { count: 0, newest: null };
    const staff = staffByCompany.get(c.id) ?? { logins: 0, lastLogin: null };
    const sums = computeBilling(pinned, live, b.count);
    const ents = entitlements.filter((e) => e.companyId === c.id);

    return {
      companyId: c.id,
      name: c.name,
      isActive: c.isActive,
      createdAt: c.createdAt,
      planId: plan?.id ?? null,
      planName: plan?.name ?? null,
      pinnedVersion: pinnedVersion?.version ?? null,
      membershipStatus: membership?.status ?? null,
      membershipEndDate: membership?.endDate ?? null,
      buildings: b.count,
      newestBuildingAt: b.newest,
      staffLogins: staff.logins,
      staffAllowance: pinned?.maxStaffUsers ?? 0,
      lastLogin: staff.lastLogin,
      trialEndsOn: ents.map((e) => e.trialEndsOn).filter(Boolean).sort((x, y) => (x! > y! ? 1 : -1))[0] ?? null,
      inTrial: ents.some((e) => e.status === "trial"),
      switchedOffModules: ents.filter((e) => e.status === "suspended" || e.status === "archived").map((e) => e.capability),
      ...sums,
    };
  });

  const recurringThisMonth = round2(rows.reduce((n, r) => n + r.effectiveMonthly, 0));
  // Last month's recurring: the same arithmetic over the companies that existed then. It is an
  // honest figure because every input is dated; it is not a stored history, and it does not pretend
  // to be one.
  const lastMonthRows = rows.filter((r) => r.createdAt < monthStart);
  const recurringLastMonth = round2(lastMonthRows.reduce((n, r) => n + r.effectiveMonthly, 0));

  const [alarms, jobFailures] = await Promise.all([
    prisma.auditLog.findMany({
      where: { action: PROCESS_FAULT_AUDIT_ACTION },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, entityId: true, description: true, companyId: true, companyName: true, createdAt: true },
    }),
    recentJobFailures(20),
  ]);

  const nextPlanFor = (r: (typeof rows)[number]) => {
    // "What the next plan would cost": the cheapest plan still on sale whose building allowance is
    // bigger than what this company is entitled to. It writes itself, in his words, but only when
    // there IS a bigger plan - otherwise the honest answer is none.
    const current = r.buildingAllowance;
    const candidates = plans
      .filter((p) => !p.retiredAt && (p.maxBuildings < 0 || current < 0 ? p.maxBuildings < 0 : p.maxBuildings > current))
      .sort((a, b) => a.monthlyPrice - b.monthlyPrice);
    const next = candidates[0];
    return next ? { id: next.id, name: next.name, monthlyPrice: next.monthlyPrice, maxBuildings: next.maxBuildings } : null;
  };

  return {
    asOf: at,
    money: {
      /** The only money figure with a source today (his 05:10 ruling). */
      recurringThisMonth,
      recurringLastMonth,
      changeOnLastMonth: round2(recurringThisMonth - recurringLastMonth),
    },
    companies: {
      total: rows.length,
      newThisMonth: rows.filter((r) => r.createdAt >= monthStart).length,
      newLastMonth: rows.filter((r) => r.createdAt >= prevMonthStart && r.createdAt < monthStart).length,
      inTrial: rows.filter((r) => r.inTrial).length,
      // "Past due" on this screen is a membership that has run out or been cancelled: the statuses
      // the store actually has are ACTIVE, EXPIRING_SOON, EXPIRED and CANCELLED. Nothing is switched
      // off by it - his ruling of 05:10 - it is a list for a person to act on.
      pastDue: rows.filter((r) => r.membershipStatus === "EXPIRED" || r.membershipStatus === "CANCELLED").length,
      expiringSoon: rows.filter((r) => r.membershipStatus === "EXPIRING_SOON").length,
      switchedOff: rows.filter((r) => !r.isActive).length,
      /** In trial, with the end date, soonest first: "a trial nobody notices ending is a client lost in silence." */
      trials: rows
        .filter((r) => r.inTrial || r.trialEndsOn)
        .sort((a, b) => (a.trialEndsOn?.getTime() ?? Infinity) - (b.trialEndsOn?.getTime() ?? Infinity))
        .slice(0, 20)
        .map((r) => ({ companyId: r.companyId, name: r.name, trialEndsOn: r.trialEndsOn, daysLeft: r.trialEndsOn ? Math.ceil((r.trialEndsOn.getTime() - at.getTime()) / DAY) : null })),
    },
    opportunity: {
      /** Over, or within one of, their building allowance - the upsell list. */
      nearOrOverAllowance: rows
        .filter((r) => !r.unlimitedBuildings && r.buildingAllowance >= 0 && r.buildings >= r.buildingAllowance - 1)
        .sort((a, b) => b.buildings - b.buildingAllowance - (a.buildings - a.buildingAllowance))
        .slice(0, 20)
        .map((r) => ({
          companyId: r.companyId,
          name: r.name,
          planName: r.planName,
          buildings: r.buildings,
          allowance: r.buildingAllowance,
          over: r.buildingsOverAllowance,
          paysNow: r.effectiveMonthly,
          nextPlan: nextPlanFor(r),
        })),
      /** "The other kind of conversation": nothing added in 90 days. */
      noNewBuildingIn90Days: rows
        .filter((r) => r.buildings > 0 && r.newestBuildingAt && r.newestBuildingAt < ninetyDaysAgo)
        .sort((a, b) => (a.newestBuildingAt!.getTime() ?? 0) - (b.newestBuildingAt!.getTime() ?? 0))
        .slice(0, 20)
        .map((r) => ({ companyId: r.companyId, name: r.name, buildings: r.buildings, newestBuildingAt: r.newestBuildingAt })),
    },
    health: {
      alarms: alarms.map((a) => ({ id: a.id, companyId: a.companyId, companyName: a.companyName, what: a.entityId, description: a.description, at: a.createdAt })),
      failedJobs: jobFailures,
      /** "A client who stopped using it cancels three months later; this is the only warning we get." */
      silent30Days: rows
        .filter((r) => !r.lastLogin || r.lastLogin < thirtyDaysAgo)
        .sort((a, b) => (a.lastLogin?.getTime() ?? 0) - (b.lastLogin?.getTime() ?? 0))
        .slice(0, 20)
        .map((r) => ({ companyId: r.companyId, name: r.name, lastLogin: r.lastLogin })),
    },
    usage: {
      perCompany: rows
        .map((r) => ({
          companyId: r.companyId,
          name: r.name,
          planName: r.planName,
          pinnedVersion: r.pinnedVersion,
          buildings: r.buildings,
          buildingAllowance: r.buildingAllowance,
          unlimitedBuildings: r.unlimitedBuildings,
          staffLogins: r.staffLogins,
          staffAllowance: r.staffAllowance,
          paysNow: r.effectiveMonthly,
          discountAmount: r.discountAmount,
          discountPercent: r.discountPercent,
          extraBuildingsGranted: r.extraBuildingsGranted,
          switchedOffModules: r.switchedOffModules,
        }))
        .sort((a, b) => b.buildings - a.buildings),
      /** "Who we cannot afford to lose." */
      biggestByBuildings: rows
        .slice()
        .sort((a, b) => b.buildings - a.buildings)
        .slice(0, 10)
        .map((r) => ({ companyId: r.companyId, name: r.name, buildings: r.buildings, paysNow: r.effectiveMonthly })),
    },
  };
}
