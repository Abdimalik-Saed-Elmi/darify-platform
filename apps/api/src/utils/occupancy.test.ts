import { describe, expect, it } from "vitest";
import {
  ACTIVE_LEASE_WHERE,
  deriveOccupancy,
  occupancyFromLeases,
  occupancyLabel,
  occupancyUnitWhere,
  ownershipOccupancyCache,
  pickActiveLease,
  toOccupancy,
  unitStatusCache,
  resolveLeaseOccupant,
  withDerivedOccupancy,
} from "./occupancy";

const lease = (
  over: Partial<{
    status: string;
    occupantType: string;
    isDeleted: boolean;
    startDate: Date;
  }> = {},
) => ({
  status: "ACTIVE",
  occupantType: "TENANT",
  isDeleted: false,
  startDate: new Date("2026-01-01"),
  ...over,
});

describe("deriveOccupancy", () => {
  it("a Unit with no active Lease is vacant", () => {
    expect(deriveOccupancy(null)).toBe("VACANT");
    expect(deriveOccupancy(undefined)).toBe("VACANT");
  });
  it("a tenant Lease makes the Unit rented", () => {
    expect(deriveOccupancy({ occupantType: "TENANT" })).toBe("RENTED");
  });
  it("an owner-occupier Lease makes the Unit owner-occupied", () => {
    expect(deriveOccupancy({ occupantType: "OWNER" })).toBe("OWNER_OCCUPIED");
  });
});

describe("pickActiveLease / occupancyFromLeases", () => {
  it("ignores leases that are not ACTIVE", () => {
    for (const status of [
      "PENDING",
      "EXPIRED",
      "TERMINATED",
      "CANCELLED",
      "RENEWED",
    ]) {
      expect(occupancyFromLeases([lease({ status })])).toBe("VACANT");
    }
  });
  it("ignores deleted leases", () => {
    expect(occupancyFromLeases([lease({ isDeleted: true })])).toBe("VACANT");
  });
  it("uses the active lease among historical ones", () => {
    expect(
      occupancyFromLeases([
        lease({ status: "EXPIRED", occupantType: "TENANT" }),
        lease({ status: "ACTIVE", occupantType: "OWNER" }),
      ]),
    ).toBe("OWNER_OCCUPIED");
  });
  it("prefers the most recently started active lease if data has two", () => {
    const picked = pickActiveLease([
      lease({ occupantType: "TENANT", startDate: new Date("2025-01-01") }),
      lease({ occupantType: "OWNER", startDate: new Date("2026-03-01") }),
    ]);
    expect(picked?.occupantType).toBe("OWNER");
  });
  it("handles no leases", () => {
    expect(occupancyFromLeases([])).toBe("VACANT");
    expect(occupancyFromLeases(null)).toBe("VACANT");
  });
});

describe("expiring a lease leaves the Unit vacant", () => {
  it("ACTIVE → EXPIRED flips a rented Unit to vacant", () => {
    const l = lease();
    expect(occupancyFromLeases([l])).toBe("RENTED");
    expect(occupancyFromLeases([{ ...l, status: "EXPIRED" }])).toBe("VACANT");
    expect(unitStatusCache(occupancyFromLeases([{ ...l, status: "EXPIRED" }]))).toBe(
      "AVAILABLE",
    );
  });
});

describe("derived caches", () => {
  it("maps occupancy to the Unit.status cache", () => {
    expect(unitStatusCache("VACANT")).toBe("AVAILABLE");
    expect(unitStatusCache("RENTED")).toBe("OCCUPIED");
    expect(unitStatusCache("OWNER_OCCUPIED")).toBe("OCCUPIED");
  });
  it("maps occupancy to the Ownership.occupancyType cache", () => {
    expect(ownershipOccupancyCache("VACANT")).toBe("VACANT");
    expect(ownershipOccupancyCache("RENTED")).toBe("RENTAL");
    expect(ownershipOccupancyCache("OWNER_OCCUPIED")).toBe("OWNER_OCCUPIED");
  });
});

describe("toOccupancy", () => {
  it("accepts the domain words and legacy filter values", () => {
    expect(toOccupancy("RENTED")).toBe("RENTED");
    expect(toOccupancy("rented")).toBe("RENTED");
    expect(toOccupancy("RENTAL")).toBe("RENTED");
    expect(toOccupancy("OWNER_OCCUPIED")).toBe("OWNER_OCCUPIED");
    expect(toOccupancy("VACANT")).toBe("VACANT");
    expect(toOccupancy("AVAILABLE")).toBe("VACANT");
    expect(toOccupancy("OCCUPIED")).toBe("OCCUPIED");
    expect(toOccupancy("MAINTENANCE")).toBeNull();
    expect(toOccupancy("")).toBeNull();
    expect(toOccupancy(undefined)).toBeNull();
  });
});

describe("occupancyUnitWhere", () => {
  it("vacant = no active lease", () => {
    expect(occupancyUnitWhere("VACANT")).toEqual({
      leases: { none: ACTIVE_LEASE_WHERE },
    });
  });
  it("occupied = any active lease", () => {
    expect(occupancyUnitWhere("OCCUPIED")).toEqual({
      leases: { some: ACTIVE_LEASE_WHERE },
    });
  });
  it("rented / owner-occupied filter by the active lease's occupant", () => {
    expect(occupancyUnitWhere("RENTED")).toEqual({
      leases: { some: { ...ACTIVE_LEASE_WHERE, occupantType: "TENANT" } },
    });
    expect(occupancyUnitWhere("OWNER_OCCUPIED")).toEqual({
      leases: { some: { ...ACTIVE_LEASE_WHERE, occupantType: "OWNER" } },
    });
  });
});

describe("occupancyLabel", () => {
  it("uses the glossary words", () => {
    expect(occupancyLabel("RENTED")).toBe("Rented");
    expect(occupancyLabel("OWNER_OCCUPIED")).toBe("Owner-occupied");
    expect(occupancyLabel("VACANT")).toBe("Vacant");
  });
});

describe("resolveLeaseOccupant", () => {
  it("an explicit occupantType wins", () => {
    expect(resolveLeaseOccupant({ occupantType: "OWNER" })).toBe("OWNER");
    expect(
      resolveLeaseOccupant({
        occupantType: "TENANT",
        occupancyType: "OWNER_OCCUPIED",
      }),
    ).toBe("TENANT");
  });
  it("falls back to the requested owner-occupied assignment", () => {
    expect(resolveLeaseOccupant({ occupancyType: "OWNER_OCCUPIED" })).toBe(
      "OWNER",
    );
    expect(resolveLeaseOccupant({ occupancyType: "RENTAL" })).toBe("TENANT");
  });
  it("keeps the current occupant on edit when nothing is requested", () => {
    expect(resolveLeaseOccupant({ current: "OWNER" })).toBe("OWNER");
    expect(resolveLeaseOccupant({})).toBe("TENANT");
  });
  it("does not depend on the Ownership's cached occupancy", () => {
    // A vacant owned Unit (cache VACANT) can still get an owner-occupier Lease.
    expect(
      resolveLeaseOccupant({ occupantType: "OWNER", occupancyType: "VACANT" }),
    ).toBe("OWNER");
  });
});

describe("withDerivedOccupancy", () => {
  it("replaces a stale Unit.status with the derived one and adds occupancy", () => {
    const unit = {
      id: "u1",
      status: "MAINTENANCE",
      leases: [lease({ status: "EXPIRED" })],
    };
    const out = withDerivedOccupancy(unit);
    expect(out.occupancy).toBe("VACANT");
    expect(out.status).toBe("AVAILABLE");
    expect(out.id).toBe("u1");
  });
  it("marks a Unit with an owner-occupier Lease occupied", () => {
    const out = withDerivedOccupancy({
      status: "AVAILABLE",
      leases: [lease({ occupantType: "OWNER" })],
    });
    expect(out.occupancy).toBe("OWNER_OCCUPIED");
    expect(out.status).toBe("OCCUPIED");
  });
});
