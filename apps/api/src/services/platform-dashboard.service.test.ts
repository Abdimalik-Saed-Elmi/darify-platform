import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE PLATFORM DASHBOARD (item 4; the owner, PLATFORM.md section 6, built 16 November 2026).
 *
 * Two things are worth pinning, and the second is a ruling rather than a behaviour:
 *
 *   1. the figures are the same arithmetic as a single company's own screen - "the sentence that
 *      will be repeated to the client... should come from the system rather than from memory";
 *   2. **the four money figures with no source are absent**, by his note of 05:10: "Not zero, not
 *      '—', not a card saying 'coming soon'. A dashboard that shows a figure it cannot compute
 *      teaches people to distrust the ones it can." The last case here fails if anybody adds an
 *      `invoiced`, `collected`, `outstanding` or `revenueByPlan` key before the invoice exists.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { platformDashboard } from "./platform-dashboard.service";
import { clearJobFailuresPort, registerJobFailuresPort } from "@/areas/platform/ports/job-failures";
import { registerBooksJobFailuresPort } from "@/services/books/job-failures.port";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AT = d("2026-11-16");
const DAY = 24 * 60 * 60 * 1000;

function plan(id: string, name: string, monthly: number, maxBuildings: number, perExtra = 20) {
  h.db.seed("subscriptionPlan", {
    id, name, monthlyPrice: monthly, setupPrice: 0, pricePerExtraBuilding: perExtra, maxBuildings,
    maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, retiredAt: null, isActive: true, isDeleted: false, sortOrder: 1,
  });
  return h.db.seed("subscriptionPlanVersion", {
    id: `${id}v1`, planId: id, version: 1, monthlyPrice: monthly, setupPrice: 0, pricePerExtraBuilding: perExtra,
    maxBuildings, maxStaffUsers: -1, effectiveFrom: d("2026-01-01"), reason: "The first price list",
  });
}

function company(id: string, name: string, opts: { planId?: string; versionId?: string; buildings?: number; createdAt?: Date; lastLogin?: Date | null; status?: string; trialEndsOn?: Date | null; buildingAt?: Date } = {}) {
  const membership = opts.planId
    ? h.db.seed("companyMembership", { id: `m-${id}`, companyId: id, planId: opts.planId, planVersionId: opts.versionId ?? null, startDate: d("2026-01-01"), endDate: d("2027-01-01"), status: opts.status ?? "ACTIVE" })
    : null;
  h.db.seed("company", {
    id, name, currentPlanId: opts.planId ?? null, currentMembershipId: membership?.id ?? null,
    isActive: true, isDeleted: false, createdAt: opts.createdAt ?? d("2026-02-01"),
  });
  for (let i = 0; i < (opts.buildings ?? 0); i += 1) {
    h.db.seed("building", { id: `${id}-b${i}`, companyId: id, name: `Block ${i}`, isDeleted: false, createdAt: opts.buildingAt ?? d("2026-10-01") });
  }
  h.db.seed("user", { id: `${id}-u1`, companyId: id, role: "ADMIN", name: "A", email: `${id}@x.test`, isActive: true, isDeleted: false, lastLogin: opts.lastLogin === undefined ? d("2026-11-15") : opts.lastLogin });
  if (opts.trialEndsOn !== undefined) {
    h.db.seed("entitlement", { companyId: id, capability: "assoc", status: "trial", source: "trial", startsOn: d("2026-01-01"), endsOn: null, trialEndsOn: opts.trialEndsOn });
  }
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  // The books answer platform's question about failed jobs (ADR-009): the same registration the app
  // makes at its composition root.
  registerBooksJobFailuresPort();
});

describe("the platform dashboard", () => {
  it("adds up what every company pays, using the same arithmetic as their own screen", async () => {
    const v = plan("p1", "Growth", 100, 5);
    company("c1", "Hamar Homes", { planId: "p1", versionId: v.id, buildings: 3 });
    company("c2", "Dayax Estates", { planId: "p1", versionId: v.id, buildings: 7 }); // 2 over, at 20
    const out = await platformDashboard(AT);
    expect(out.money.recurringThisMonth).toBe(240); // 100 + (100 + 40)
    expect(out.companies.total).toBe(2);
  });

  it("lists the trials soonest first, with the days left, and says when one has ended", async () => {
    const v = plan("p1", "Growth", 100, 5);
    company("c1", "Later", { planId: "p1", versionId: v.id, trialEndsOn: d("2026-12-01") });
    company("c2", "Sooner", { planId: "p1", versionId: v.id, trialEndsOn: d("2026-11-20") });
    company("c3", "Over", { planId: "p1", versionId: v.id, trialEndsOn: d("2026-11-10") });
    const out = await platformDashboard(AT);
    expect(out.companies.trials.map((t) => t.name)).toEqual(["Over", "Sooner", "Later"]);
    expect(out.companies.trials[0].daysLeft).toBe(-6);
    expect(out.companies.inTrial).toBe(3);
  });

  it("puts the companies at or over their allowance on the upsell list, with the next plan", async () => {
    const small = plan("p1", "Starter", 50, 5);
    plan("p2", "Growth", 120, 20);
    company("c1", "At it", { planId: "p1", versionId: small.id, buildings: 5 });
    company("c2", "Over it", { planId: "p1", versionId: small.id, buildings: 8 });
    company("c3", "Nowhere near", { planId: "p1", versionId: small.id, buildings: 1 });
    const out = await platformDashboard(AT);
    expect(out.opportunity.nearOrOverAllowance.map((r) => r.name)).toEqual(["Over it", "At it"]);
    expect(out.opportunity.nearOrOverAllowance[0]).toMatchObject({ over: 3, nextPlan: { name: "Growth", monthlyPrice: 120 } });
    expect(out.opportunity.nearOrOverAllowance.some((r) => r.name === "Nowhere near")).toBe(false);
  });

  it("names the companies nobody has signed into for thirty days, and those that added no building in ninety", async () => {
    const v = plan("p1", "Growth", 100, 5);
    company("c1", "Busy", { planId: "p1", versionId: v.id, buildings: 1, lastLogin: new Date(AT.getTime() - 2 * DAY) });
    company("c2", "Quiet", { planId: "p1", versionId: v.id, buildings: 1, lastLogin: new Date(AT.getTime() - 45 * DAY) });
    company("c3", "Never", { planId: "p1", versionId: v.id, buildings: 1, lastLogin: null, buildingAt: d("2026-01-05") });
    const out = await platformDashboard(AT);
    expect(out.health.silent30Days.map((r) => r.name).sort()).toEqual(["Never", "Quiet"]);
    expect(out.opportunity.noNewBuildingIn90Days.map((r) => r.name)).toEqual(["Never"]);
  });

  it("reads the alarms and the failed jobs through the books' port", async () => {
    plan("p1", "Growth", 100, 5);
    company("c1", "Hamar Homes", { planId: "p1", buildings: 1 });
    h.db.seed("auditLog", { id: "a1", action: "PROCESS_FAULT", entityType: "PROCESS", entityId: "rent-posting", description: "The nightly run failed", companyId: null, companyName: null, createdAt: d("2026-11-15"), isDeleted: false });
    h.db.seed("postingFailure", { id: "f1", companyId: "c1", operation: "SCHEDULED_JOB", sourceType: "SCHEDULED_JOB", sourceId: "levy-arrears", errorName: "Error", errorMessage: "it fell over", createdAt: d("2026-11-14") });
    const out = await platformDashboard(AT);
    expect(out.health.alarms[0]).toMatchObject({ description: "The nightly run failed" });
    expect(out.health.failedJobs[0]).toMatchObject({ source: "SCHEDULED_JOB:levy-arrears", message: "Error: it fell over" });
  });

  it("refuses to pretend when the books' port is not wired, rather than showing an empty Health block", async () => {
    plan("p1", "Growth", 100, 5);
    company("c1", "Hamar Homes", { planId: "p1", buildings: 1 });
    clearJobFailuresPort();
    await expect(platformDashboard(AT)).rejects.toThrow(/job-failures port/);
    registerBooksJobFailuresPort();
  });

  it("SHOWS NO FIGURE IT CANNOT COMPUTE: there is no invoiced, collected, outstanding or revenue-by-plan", async () => {
    const v = plan("p1", "Growth", 100, 5);
    company("c1", "Hamar Homes", { planId: "p1", versionId: v.id, buildings: 1 });
    const out = await platformDashboard(AT);
    // Recurring revenue has a source and is here.
    expect(Object.keys(out.money)).toEqual(["recurringThisMonth", "recurringLastMonth", "changeOnLastMonth"]);
    // The other four arrive with the subscription invoice of his section 1, and not before.
    const asText = JSON.stringify(out);
    for (const absent of ["invoiced", "collected", "outstanding", "revenueByPlan"]) {
      expect(asText.includes(absent), absent).toBe(false);
    }
  });

  it("a company with no plan at all is counted, pays nothing, and breaks nothing", async () => {
    company("c1", "No plan yet", { buildings: 2 });
    const out = await platformDashboard(AT);
    expect(out.companies.total).toBe(1);
    expect(out.money.recurringThisMonth).toBe(0);
    expect(out.usage.perCompany[0]).toMatchObject({ name: "No plan yet", planName: null, buildings: 2, paysNow: 0 });
  });

  it("registers a port that answers, so the real reader and the test's are the same code", async () => {
    // Guarding against a test that passes because it stubbed the thing under test.
    let asked = 0;
    registerJobFailuresPort(async () => {
      asked += 1;
      return [];
    });
    company("c1", "Hamar Homes", {});
    await platformDashboard(AT);
    expect(asked).toBe(1);
    registerBooksJobFailuresPort();
  });
});
