import { describe, expect, it } from "vitest";
import {
  NO_PLAN_DEFAULT_MAX_BUILDINGS,
  NO_PLAN_DEFAULT_MAX_STAFF_USERS,
  exceedsLimit,
  isStaffRole,
  needsStaffSeat,
  resolvePlanLimits,
} from "./plan-limit-rules";

describe("resolvePlanLimits", () => {
  it("uses the active Plan's limits", () => {
    expect(
      resolvePlanLimits({
        maxBuildings: 3,
        currentPlan: {
          maxBuildings: 10,
          maxUnits: 200,
          maxStaffUsers: 15,
          isActive: true,
        },
      }),
    ).toEqual({
      maxBuildings: 10,
      maxUnits: 200,
      maxStaffUsers: 15,
      hasActivePlan: true,
    });
  });

  it("without a Plan, caps Buildings by Company.maxBuildings and does not reuse it as the Unit limit", () => {
    const limits = resolvePlanLimits({ maxBuildings: 3, currentPlan: null });
    expect(limits.maxBuildings).toBe(3);
    expect(limits.maxUnits).toBe(-1);
    expect(limits.maxStaffUsers).toBe(NO_PLAN_DEFAULT_MAX_STAFF_USERS);
    expect(limits.hasActivePlan).toBe(false);
  });

  it("treats an inactive Plan like no Plan", () => {
    const limits = resolvePlanLimits({
      maxBuildings: 4,
      currentPlan: {
        maxBuildings: 10,
        maxUnits: 200,
        maxStaffUsers: 15,
        isActive: false,
      },
    });
    expect(limits).toEqual({
      maxBuildings: 4,
      maxUnits: -1,
      maxStaffUsers: NO_PLAN_DEFAULT_MAX_STAFF_USERS,
      hasActivePlan: false,
    });
  });

  it("falls back to the default Building cap when the Company is missing", () => {
    expect(resolvePlanLimits(null).maxBuildings).toBe(
      NO_PLAN_DEFAULT_MAX_BUILDINGS,
    );
  });
});

describe("exceedsLimit", () => {
  it("never exceeds an unlimited (negative) limit", () => {
    expect(exceedsLimit(1000, 1, -1)).toBe(false);
  });
  it("allows reaching the limit exactly", () => {
    expect(exceedsLimit(4, 1, 5)).toBe(false);
  });
  it("rejects going past the limit", () => {
    expect(exceedsLimit(5, 1, 5)).toBe(true);
    expect(exceedsLimit(3, 3, 5)).toBe(true);
  });
});

describe("isStaffRole", () => {
  it("counts admin, manager and property-owner logins as staff", () => {
    expect(isStaffRole("ADMIN")).toBe(true);
    expect(isStaffRole("MANAGER")).toBe(true);
    expect(isStaffRole("PROPERTY_OWNER")).toBe(true);
  });
  it("does not count tenant or platform logins", () => {
    expect(isStaffRole("TENANT")).toBe(false);
    expect(isStaffRole("GLOBAL_ADMIN")).toBe(false);
    expect(isStaffRole("UTILITY_ADMIN")).toBe(false);
  });
});

describe("needsStaffSeat", () => {
  it("a new Employee with login enabled and a staff role takes a seat", () => {
    expect(needsStaffSeat({ loginEnabled: true, role: "MANAGER" })).toBe(true);
  });
  it("an Employee without login takes no seat", () => {
    expect(needsStaffSeat({ loginEnabled: false, role: "MANAGER" })).toBe(
      false,
    );
  });
  it("a tenant-role login takes no staff seat", () => {
    expect(needsStaffSeat({ loginEnabled: true, role: "TENANT" })).toBe(false);
  });
  it("an Employee already holding a staff login takes no new seat", () => {
    expect(
      needsStaffSeat(
        { loginEnabled: true, role: "ADMIN" },
        { loginEnabled: true, role: "MANAGER", userId: "u1" },
      ),
    ).toBe(false);
  });
  it("re-enabling login on an Employee takes a seat", () => {
    expect(
      needsStaffSeat(
        { loginEnabled: true, role: "MANAGER" },
        { loginEnabled: false, role: "MANAGER", userId: "u1" },
      ),
    ).toBe(true);
  });
  it("switching a tenant-role login to a staff role takes a seat", () => {
    expect(
      needsStaffSeat(
        { loginEnabled: true, role: "MANAGER" },
        { loginEnabled: true, role: "TENANT", userId: "u1" },
      ),
    ).toBe(true);
  });
});
