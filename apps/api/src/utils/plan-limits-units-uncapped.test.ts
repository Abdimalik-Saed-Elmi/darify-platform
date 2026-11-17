import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * UNITS ARE NEVER COUNTED (the owner's un-record ruling 4, 16 November 2026):
 *
 *   "The 20-flat cap comes out. `checkPlanLimit("units")` enforces a limit against my own ruling that
 *    units are never counted. **Remove the cap, not the field** — the field is pinned in a frozen
 *    response and you were right to leave it. And tell me plainly afterwards whether any seeded
 *    company is currently sitting at that wall."
 *
 * **The answer to his question is yes, and by more than double.** Counted from `src/prisma/demo-company.ts`:
 * ten floors of four units across Hodan Towers, Bakara Plaza and Waberi Heights, plus 305 and 306
 * added later — **42 units**. The Starter plan in `src/prisma/seed.ts:45` holds `maxUnits: 20`, and
 * `assignStarterTrialToCompanies` puts every planless company on Starter. So the demo company has been
 * sitting 22 units past its own cap. The seed never tripped the check because it writes through Prisma
 * directly; a person adding a unit through the screens would have been refused.
 *
 * `subscription-plan.service.ts` had already said this in words — "there is no unit allowance in it…
 * no price is ever computed from it: Units are free, and they are never counted for money" — while
 * this function went on enforcing whatever `maxUnits` happened to hold. The words and the code
 * disagreed, and the code won.
 *
 * The last two cases are the ones that matter most: **buildings and staff are still capped.** A ruling
 * that removed one limit must not quietly remove the others.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";

const C = "665f0000000000000000c001";
const PLAN = "665f0000000000000000pl01";

function seed(opts: { units?: number; buildings?: number; staff?: number } = {}) {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("subscriptionPlan", {
    id: PLAN,
    name: "Starter",
    monthlyPrice: 99,
    setupPrice: 650,
    maxBuildings: 1,
    maxUnits: 20,
    maxStaffUsers: 2,
    currentVersion: 1,
    isActive: true,
    isDeleted: false,
    sortOrder: 1,
  });
  h.db.seed("company", { id: C, name: "Hamar Homes", currentPlanId: PLAN, isDeleted: false, isActive: true });
  for (let i = 0; i < (opts.units ?? 0); i += 1) {
    h.db.seed("unit", { companyId: C, unitNumber: `U${i}`, floorNumber: 1, isDeleted: false });
  }
  for (let i = 0; i < (opts.buildings ?? 0); i += 1) {
    h.db.seed("building", { companyId: C, name: `B${i}`, isDeleted: false, isActive: true });
  }
  for (let i = 0; i < (opts.staff ?? 0); i += 1) {
    h.db.seed("user", { companyId: C, email: `s${i}@x.test`, role: "ADMIN", isDeleted: false, isActive: true });
  }
}

beforeEach(() => seed());

describe("the unit cap is gone, and the others are not", () => {
  it("a company at the old wall of 20 may add another unit", async () => {
    seed({ units: 20 });
    await expect(checkPlanLimit(C, "units", 1)).resolves.toBeUndefined();
  });

  it("THE DEMO COMPANY'S OWN NUMBER: 42 units on a plan that caps at 20, and a 43rd is allowed", async () => {
    seed({ units: 42 });
    await expect(checkPlanLimit(C, "units", 1)).resolves.toBeUndefined();
  });

  it("and a bulk add of a hundred at once is allowed, because units are never counted", async () => {
    seed({ units: 42 });
    await expect(checkPlanLimit(C, "units", 100)).resolves.toBeUndefined();
  });

  it("BUT BUILDINGS ARE STILL CAPPED — the ruling removed one limit, not all of them", async () => {
    seed({ buildings: 1 });
    await expect(checkPlanLimit(C, "buildings", 1)).rejects.toBeInstanceOf(PlanLimitError);
  });

  it("AND STAFF ARE STILL CAPPED", async () => {
    seed({ staff: 2 });
    await expect(checkPlanLimit(C, "staff", 1)).rejects.toBeInstanceOf(PlanLimitError);
  });
});
