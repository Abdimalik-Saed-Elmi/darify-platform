import { describe, expect, it } from "vitest";
import {
  ACTIVE_LEASE_WHERE,
  OCCUPANCIES,
  deriveOccupancy,
  isOccupied,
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

/*
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1): a Unit is occupied by a running
 * Lease or it is vacant, and nothing else. This file used to prove a three-way world (RENTED /
 * OWNER_OCCUPIED / VACANT). Those assertions were not loosened into passing; the ones that proved
 * the withdrawn distinction were removed, and where a legacy row can still carry the retired value
 * (occupantType OWNER) the test now proves the opposite of what it used to: that the value changes
 * NOTHING.
 */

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

describe("the two values", () => {
  it("there are exactly two occupancies", () => {
    expect([...OCCUPANCIES]).toEqual(["OCCUPIED", "VACANT"]);
  });
  it("occupied is occupied, vacant is not", () => {
    expect(isOccupied("OCCUPIED")).toBe(true);
    expect(isOccupied("VACANT")).toBe(false);
  });
});

describe("deriveOccupancy", () => {
  it("a Unit with no active Lease is vacant", () => {
    expect(deriveOccupancy(null)).toBe("VACANT");
    expect(deriveOccupancy(undefined)).toBe("VACANT");
  });
  it("a running Lease makes the Unit occupied", () => {
    expect(deriveOccupancy({ occupantType: "TENANT" })).toBe("OCCUPIED");
    expect(deriveOccupancy({})).toBe("OCCUPIED");
  });
  it("who the occupant is cannot change the answer: a legacy OWNER row is occupied, the same value", () => {
    expect(deriveOccupancy({ occupantType: "OWNER" })).toBe(
      deriveOccupancy({ occupantType: "TENANT" }),
    );
    expect(deriveOccupancy({ occupantType: "OWNER" })).toBe("OCCUPIED");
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
        lease({ status: "EXPIRED" }),
        lease({ status: "ACTIVE" }),
      ]),
    ).toBe("OCCUPIED");
    expect(
      occupancyFromLeases([
        lease({ status: "EXPIRED" }),
        lease({ status: "TERMINATED" }),
      ]),
    ).toBe("VACANT");
  });
  it("prefers the most recently started active lease if data has two", () => {
    const earlier = lease({ startDate: new Date("2025-01-01") });
    const later = lease({ startDate: new Date("2026-03-01") });
    expect(pickActiveLease([earlier, later])).toBe(later);
    expect(pickActiveLease([later, earlier])).toBe(later);
  });
  it("handles no leases", () => {
    expect(occupancyFromLeases([])).toBe("VACANT");
    expect(occupancyFromLeases(null)).toBe("VACANT");
  });
});

describe("expiring a lease leaves the Unit vacant", () => {
  it("ACTIVE → EXPIRED flips an occupied Unit to vacant", () => {
    const l = lease();
    expect(occupancyFromLeases([l])).toBe("OCCUPIED");
    expect(occupancyFromLeases([{ ...l, status: "EXPIRED" }])).toBe("VACANT");
    expect(unitStatusCache(occupancyFromLeases([{ ...l, status: "EXPIRED" }]))).toBe(
      "AVAILABLE",
    );
  });
});

describe("derived caches", () => {
  it("maps occupancy to the Unit.status cache", () => {
    expect(unitStatusCache("VACANT")).toBe("AVAILABLE");
    expect(unitStatusCache("OCCUPIED")).toBe("OCCUPIED");
  });
  it("maps occupancy to the Ownership.occupancyType cache, and never to the retired OWNER_OCCUPIED", () => {
    expect(ownershipOccupancyCache("VACANT")).toBe("VACANT");
    expect(ownershipOccupancyCache("OCCUPIED")).toBe("RENTAL");
    expect(OCCUPANCIES.map(ownershipOccupancyCache)).not.toContain("OWNER_OCCUPIED");
  });
});

describe("toOccupancy", () => {
  it("accepts the two domain words", () => {
    expect(toOccupancy("OCCUPIED")).toBe("OCCUPIED");
    expect(toOccupancy("occupied")).toBe("OCCUPIED");
    expect(toOccupancy("VACANT")).toBe("VACANT");
  });
  it("reads every legacy word for a let Unit as OCCUPIED: they no longer name different sets", () => {
    expect(toOccupancy("RENTED")).toBe("OCCUPIED");
    expect(toOccupancy("rented")).toBe("OCCUPIED");
    expect(toOccupancy("RENTAL")).toBe("OCCUPIED");
    expect(toOccupancy("OWNER_OCCUPIED")).toBe("OCCUPIED");
  });
  it("reads the legacy AVAILABLE as vacant, and anything else as no filter", () => {
    expect(toOccupancy("AVAILABLE")).toBe("VACANT");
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
  it("occupied = any active lease, with no clause on who occupies", () => {
    expect(occupancyUnitWhere("OCCUPIED")).toEqual({
      leases: { some: ACTIVE_LEASE_WHERE },
    });
    expect(JSON.stringify(occupancyUnitWhere("OCCUPIED"))).not.toContain("occupantType");
  });
});

describe("occupancyLabel", () => {
  /*
   * THE LABEL IS THE WIRE WORD, NOT THE INTERNAL ONE. This asserted "Occupied" until the ADR-018
   * reversal (23 November 2026): the key and its wording are a frozen response the web app keys its
   * badges off, so the wire stayed `RENTED` while the internal type became `OCCUPIED | VACANT`.
   * Removing the word broke every occupancy badge on the web, which has no "Occupied" label at all.
   *
   * It reads oddly for an owner living in his own unit and it is still right: under the ruling he IS
   * that lease's tenant and nothing else, so his unit is rented - to him.
   */
  it("uses the wire words the web app renders", () => {
    expect(occupancyLabel("OCCUPIED")).toBe("Rented");
    expect(occupancyLabel("VACANT")).toBe("Vacant");
  });
});

describe("resolveLeaseOccupant", () => {
  it("has one answer and takes nothing to change it", () => {
    expect(resolveLeaseOccupant()).toBe("TENANT");
    // No parameter at all: a request value cannot reach it, which is the point of the ruling.
    expect(resolveLeaseOccupant.length).toBe(0);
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
  it("marks a Unit with a running Lease occupied, a legacy OWNER row included", () => {
    for (const occupantType of ["TENANT", "OWNER"]) {
      const out = withDerivedOccupancy({
        status: "AVAILABLE",
        leases: [lease({ occupantType })],
      });
      // TWO WORDS, AND THEY ARE NOT THE SAME WORD. `occupancy` is the WIRE value (ADR-018: frozen,
      // and the web keys its badges and per-floor counts off this exact string), so it is `RENTED`
      // after the reversal of 23 November 2026. `status` is the Unit.status COLUMN, whose enum has
      // said OCCUPIED all along and is untouched by any of this.
      expect(out.occupancy).toBe("RENTED");
      expect(out.status).toBe("OCCUPIED");
    }
  });
});
