import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MembershipStatus } from "@prisma/client";

/**
 * S6: a CANCELLED membership keeps access until its paid period ends, then is
 * read-only exactly like a lapsed one. Immediate revocation is Company.isActive.
 */

const findUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({
  default: {
    company: {
      findUnique: (...args: unknown[]) =>
        (findUnique as (...a: unknown[]) => unknown)(...args),
    },
  },
}));
vi.mock("@/utils/platform-integration-settings", () => ({
  getOrCreatePlatformIntegrationSettings: async () => ({ expiringSoonDays: 5 }),
}));

import { deriveMembershipStatus, resolveCompanyAccess } from "./company-access";

const NOW = new Date("2026-11-06T12:00:00Z");
const daysFromNow = (d: number) => new Date(NOW.getTime() + d * 24 * 60 * 60 * 1000);

function companyWith(membership: { status: MembershipStatus; endDate: Date } | null) {
  findUnique.mockResolvedValue({ isActive: true, isDeleted: false, currentMembership: membership });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  findUnique.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("deriveMembershipStatus", () => {
  it("derives EXPIRED for a CANCELLED membership whose end date has passed", () => {
    expect(deriveMembershipStatus(daysFromNow(-1), 5, MembershipStatus.CANCELLED)).toBe(
      MembershipStatus.EXPIRED,
    );
  });

  it("keeps CANCELLED while the cancelled membership's paid period is still running", () => {
    expect(deriveMembershipStatus(daysFromNow(30), 5, MembershipStatus.CANCELLED)).toBe(
      MembershipStatus.CANCELLED,
    );
    expect(deriveMembershipStatus(daysFromNow(2), 5, MembershipStatus.CANCELLED)).toBe(
      MembershipStatus.CANCELLED,
    );
  });

  it("leaves non-cancelled memberships unchanged", () => {
    expect(deriveMembershipStatus(daysFromNow(30), 5, MembershipStatus.ACTIVE)).toBe(MembershipStatus.ACTIVE);
    expect(deriveMembershipStatus(daysFromNow(30), 5)).toBe(MembershipStatus.ACTIVE);
    expect(deriveMembershipStatus(daysFromNow(3), 5, MembershipStatus.ACTIVE)).toBe(MembershipStatus.EXPIRING_SOON);
    expect(deriveMembershipStatus(daysFromNow(-1), 5, MembershipStatus.ACTIVE)).toBe(MembershipStatus.EXPIRED);
    expect(deriveMembershipStatus(daysFromNow(-1), 5, MembershipStatus.EXPIRING_SOON)).toBe(MembershipStatus.EXPIRED);
    expect(deriveMembershipStatus(daysFromNow(30), 5, MembershipStatus.EXPIRED)).toBe(MembershipStatus.ACTIVE);
  });
});

describe("resolveCompanyAccess", () => {
  it("makes a Company read-only once its CANCELLED membership's end date has passed", async () => {
    companyWith({ status: MembershipStatus.CANCELLED, endDate: daysFromNow(-1) });
    expect(await resolveCompanyAccess("c1")).toEqual({
      readOnly: true,
      reason: "MEMBERSHIP_EXPIRED",
      membershipStatus: MembershipStatus.EXPIRED,
    });
  });

  it("keeps a Company writable until its CANCELLED membership's end date", async () => {
    companyWith({ status: MembershipStatus.CANCELLED, endDate: daysFromNow(10) });
    expect(await resolveCompanyAccess("c1")).toEqual({
      readOnly: false,
      membershipStatus: MembershipStatus.CANCELLED,
    });
  });

  it("is unchanged for ACTIVE memberships and for a Company with no membership", async () => {
    companyWith({ status: MembershipStatus.ACTIVE, endDate: daysFromNow(30) });
    expect(await resolveCompanyAccess("c1")).toEqual({ readOnly: false, membershipStatus: MembershipStatus.ACTIVE });

    companyWith({ status: MembershipStatus.ACTIVE, endDate: daysFromNow(-1) });
    expect(await resolveCompanyAccess("c1")).toEqual({
      readOnly: true,
      reason: "MEMBERSHIP_EXPIRED",
      membershipStatus: MembershipStatus.EXPIRED,
    });

    companyWith(null);
    expect(await resolveCompanyAccess("c1")).toEqual({ readOnly: false });
  });

  it("keeps Company.isActive=false as the immediate read-only switch, whatever the membership", async () => {
    findUnique.mockResolvedValue({
      isActive: false,
      isDeleted: false,
      currentMembership: { status: MembershipStatus.CANCELLED, endDate: daysFromNow(30) },
    });
    expect(await resolveCompanyAccess("c1")).toEqual({ readOnly: true, reason: "COMPANY_DISABLED" });
  });
});
