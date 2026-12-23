import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/business/pm/lease-history", () => ({ syncLeaseHistoryForUnit: async () => undefined }));
vi.mock("@/business/core/ownership.service", () => ({ writeOwnershipOccupancyCache: async () => undefined }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { syncUnitOccupancy } from "./unit-occupancy.service";
import type { DbClient } from "@/services/rent-schedule.service";

const C = "67d936100000000000000001";
const T0 = new Date("2025-01-01T00:00:00Z");

/**
 * Ledger review S7, D3: a sync whose mirror write failed after the profile write left the profile
 * right and the Unit's mirror column stale. The next sync must repair the mirror even though the
 * profile already agrees with the derived Occupancy.
 */
describe("syncUnitOccupancy self-heals a stale Unit.status mirror (ledger review S7, D3)", () => {
  function world(opts: { mirror: "AVAILABLE" | "OCCUPIED"; profile: "AVAILABLE" | "OCCUPIED" | null }) {
    const db = new FakePrisma({ schema: true });
    const building = db.seed("building", { companyId: C, name: "Hodan Towers", updatedAt: T0 });
    const unit = db.seed("unit", { companyId: C, buildingId: building.id, unitNumber: "101", floorNumber: 1, status: opts.mirror, monthlyRent: 450, updatedAt: T0 });
    if (opts.profile) db.seed("rentalProfile", { companyId: C, unitId: unit.id, monthlyRent: 450, status: opts.profile, updatedAt: T0 });
    db.seed("lease", { companyId: C, unitId: unit.id, status: "ACTIVE", occupantType: "TENANT", startDate: T0, isDeleted: false, updatedAt: T0 });
    return { db, unit };
  }

  it("profile already OCCUPIED, mirror stale at AVAILABLE: the mirror is rewritten", async () => {
    const { db, unit } = world({ mirror: "AVAILABLE", profile: "OCCUPIED" });
    expect(await syncUnitOccupancy(unit.id, db.asGlobalClient as unknown as DbClient)).toBe("RENTED");
    expect(db.all("unit").find((u) => u.id === unit.id)?.status).toBe("OCCUPIED");
    expect(db.all("rentalProfile").find((p) => p.unitId === unit.id)?.status).toBe("OCCUPIED");
  });

  it("both stale: profile and mirror both become OCCUPIED", async () => {
    const { db, unit } = world({ mirror: "AVAILABLE", profile: "AVAILABLE" });
    await syncUnitOccupancy(unit.id, db.asGlobalClient as unknown as DbClient);
    expect(db.all("unit").find((u) => u.id === unit.id)?.status).toBe("OCCUPIED");
    expect(db.all("rentalProfile").find((p) => p.unitId === unit.id)?.status).toBe("OCCUPIED");
  });

  it("a Unit without a profile gets one copied from its own columns, not from defaults (D2)", async () => {
    const { db, unit } = world({ mirror: "AVAILABLE", profile: null });
    await syncUnitOccupancy(unit.id, db.asGlobalClient as unknown as DbClient);
    const profile = db.all("rentalProfile").find((p) => p.unitId === unit.id);
    expect(profile).toMatchObject({ monthlyRent: 450, status: "OCCUPIED", companyId: C });
    expect(db.all("unit").find((u) => u.id === unit.id)?.status).toBe("OCCUPIED");
  });

  it("nothing to do: no write when profile and mirror both agree", async () => {
    const { db, unit } = world({ mirror: "OCCUPIED", profile: "OCCUPIED" });
    const before = JSON.stringify([db.all("unit"), db.all("rentalProfile")]);
    await syncUnitOccupancy(unit.id, db.asGlobalClient as unknown as DbClient);
    expect(JSON.stringify([db.all("unit"), db.all("rentalProfile")])).toBe(before);
  });
});
