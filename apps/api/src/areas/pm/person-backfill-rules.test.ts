import { describe, expect, it } from "vitest";
import {
  planPersonBackfill,
  reconcilePersonCounts,
  type PersonBackfillInput,
  type PersonReconcileFacts,
  type TenantIn,
} from "./person-backfill-rules";

const C1 = "c1";
const C2 = "c2";
const blank: TenantIn["identity"] = {
  name: null, title: null, gender: null, email: null, phone: null, idType: null,
  nationalId: null, passportNumber: null, nationality: null, dateOfBirth: null, photoUrl: null,
};
const tenant = (id: string, over: Partial<TenantIn> & { email?: string | null } = {}): TenantIn => ({
  id,
  companyId: C1,
  userId: null,
  personId: null,
  notes: null,
  isDeleted: false,
  ...over,
  identity: { ...blank, name: `T ${id}`, email: over.email ?? null, ...(over.identity ?? {}) },
});
const owner = { id: "u-owner", companyId: C1, name: "Asha", email: "asha@example.so", phone: "61", isDeleted: false };
const flowProfile = (id: string, over: Partial<TenantIn> = {}) =>
  tenant(id, { email: "asha@example.so", notes: "Owner-occupied profile for Asha", ...over });

const input = (over: Partial<PersonBackfillInput> = {}): PersonBackfillInput => ({
  companies: [{ id: C1, name: "Hamar Homes", email: "info@hamar.so", phone: "1", isDeleted: false }],
  ownerUsers: [owner],
  tenants: [],
  ownerOccupantTenantIds: new Set(),
  fabricatedDomains: new Set(),
  existingPersons: [],
  ...over,
});

describe("planPersonBackfill: ADR-024 owner-occupier link", () => {
  it("links a profile to its Owner's Person only when all four conditions hold", () => {
    const plan = planPersonBackfill(input({ tenants: [flowProfile("t1")], ownerOccupantTenantIds: new Set(["t1"]) }));
    expect(plan.tenantActions).toEqual([{ kind: "link-owner", tenantId: "t1", ownerUserId: "u-owner" }]);
    expect(plan.candidates).toEqual([]);
  });

  it.each([
    ["systemFlow (not on an owner-occupied lease)", flowProfile("t1"), new Set<string>()],
    ["systemFlow (has a login)", flowProfile("t1", { userId: "u-x" }), new Set(["t1"])],
    ["sameCompany", flowProfile("t1", { companyId: C2 }), new Set(["t1"])],
    ["sameUsableEmail (different email)", flowProfile("t1", { identity: { ...blank, email: "other@example.so" } }), new Set(["t1"])],
    ["label", flowProfile("t1", { notes: "moved in" }), new Set(["t1"])],
  ])("does not link when %s fails, and logs the pair as a candidate", (_label, t, occ) => {
    const plan = planPersonBackfill(input({ tenants: [t], ownerOccupantTenantIds: occ }));
    expect(plan.tenantActions).toHaveLength(1);
    expect(plan.tenantActions[0].kind).toBe("create");
    expect(plan.candidates).toHaveLength(1);
    expect(plan.candidates[0].tenantId).toBe("t1");
  });

  it("(b) links nothing on an email whose domain is marked fabricated", () => {
    const plan = planPersonBackfill(
      input({ tenants: [flowProfile("t1")], ownerOccupantTenantIds: new Set(["t1"]), fabricatedDomains: new Set(["example.so"]) }),
    );
    expect(plan.tenantActions[0].kind).toBe("create");
    expect(plan.candidates[0].conditions).toEqual({ systemFlow: true, sameCompany: true, sameUsableEmail: false, label: true });
  });

  it("compares emails without case or surrounding spaces", () => {
    const t = flowProfile("t1", { identity: { ...blank, email: "  ASHA@Example.so " } });
    const plan = planPersonBackfill(input({ tenants: [t], ownerOccupantTenantIds: new Set(["t1"]) }));
    expect(plan.tenantActions[0].kind).toBe("link-owner");
  });
});

describe("planPersonBackfill: emails (ADR-022/ADR-038 fallback)", () => {
  it("(c) copies an owner's login email as it is and flags the Person for review", () => {
    const plan = planPersonBackfill(input());
    expect(plan.ownerPersons).toEqual([{ owner, emailNeedsReview: true }]);
  });

  it("flags a tenant Person whose email is an owner's login email, and no other", () => {
    const plan = planPersonBackfill(input({ tenants: [tenant("t1", { email: "ASHA@example.so" }), tenant("t2", { email: "x@y.so" })] }));
    const byId = Object.fromEntries(plan.tenantActions.map((a) => [a.tenantId, a]));
    expect(byId.t1).toMatchObject({ kind: "create", emailNeedsReview: true });
    expect(byId.t2).toMatchObject({ kind: "create", emailNeedsReview: false });
  });
});

describe("planPersonBackfill: logins (ADR-024 (d))", () => {
  it("gives a login with one profile to that profile's Person", () => {
    const plan = planPersonBackfill(input({ tenants: [tenant("t1", { userId: "u1" })] }));
    expect(plan.tenantActions[0]).toMatchObject({ kind: "create", userId: "u1" });
    expect(plan.unlinkedLogins).toEqual([]);
  });

  it("leaves a login with several profiles (deleted ones count) unlinked, and logs it", () => {
    const plan = planPersonBackfill(input({ tenants: [tenant("t1", { userId: "u1" }), tenant("t2", { userId: "u1", isDeleted: true })] }));
    expect(plan.tenantActions.map((a) => (a.kind === "create" ? a.userId : "linked"))).toEqual([null, null]);
    expect(plan.unlinkedLogins).toEqual([
      expect.objectContaining({ userId: "u1", tenantIds: ["t1", "t2"], liveProfiles: 1, deletedProfiles: 1 }),
    ]);
  });

  it("never gives an owner's login to a tenant profile's Person", () => {
    const plan = planPersonBackfill(input({ tenants: [tenant("t1", { userId: "u-owner" })] }));
    expect(plan.tenantActions[0]).toMatchObject({ kind: "create", userId: null });
    expect(plan.unlinkedLogins[0]).toMatchObject({ userId: "u-owner" });
  });
});

describe("planPersonBackfill: coverage, deleted rows, re-runs", () => {
  it("creates one company Person per Company and carries every deleted flag (ADR-030)", () => {
    const plan = planPersonBackfill(
      input({
        companies: [
          { id: C1, name: "A", email: null, phone: null, isDeleted: false },
          { id: C2, name: "B", email: null, phone: null, isDeleted: true },
        ],
        ownerUsers: [{ ...owner, isDeleted: true }],
        tenants: [tenant("t1", { isDeleted: true })],
      }),
    );
    expect(plan.companyPersons.map((c) => [c.id, c.isDeleted])).toEqual([[C1, false], [C2, true]]);
    expect(plan.ownerPersons[0].owner.isDeleted).toBe(true);
    expect(plan.tenantActions[0]).toMatchObject({ isDeleted: true });
  });

  it("skips an owner without a Company and reports it", () => {
    const plan = planPersonBackfill(input({ ownerUsers: [{ ...owner, companyId: null }] }));
    expect(plan.ownerPersons).toEqual([]);
    expect(plan.ownersWithoutCompany.map((o) => o.id)).toEqual(["u-owner"]);
  });

  it("is idempotent: what already has a Person is skipped", () => {
    const plan = planPersonBackfill(
      input({
        tenants: [tenant("t1", { personId: "p1" })],
        existingPersons: [
          { id: "p0", companyId: C1, userId: null, isCompanySelf: true },
          { id: "p2", companyId: C1, userId: "u-owner", isCompanySelf: false },
        ],
      }),
    );
    expect(plan.companyPersons).toEqual([]);
    expect(plan.ownerPersons).toEqual([]);
    expect(plan.tenantActions).toEqual([]);
  });
});

describe("reconcilePersonCounts", () => {
  const ok: PersonReconcileFacts = {
    companies: 1,
    ownerUsersWithCompany: 6,
    tenants: 33,
    tenantsWithoutPerson: 0,
    tenantsLinkedToOwner: 1,
    persons: { total: 39, companySelf: 1, ownerLogin: 6 },
    distinctTenantPersonIds: 32,
    companiesWithoutExactlyOneSelfPerson: 0,
    ownerUsersWithoutExactlyOnePerson: 0,
    deletedFlagMismatches: 0,
  };
  it("passes when every equality holds", () => {
    expect(reconcilePersonCounts(ok)).toEqual([]);
  });
  it.each<[string, Partial<PersonReconcileFacts>]>([
    ["a Tenant without a Person", { tenantsWithoutPerson: 1 }],
    ["two Tenants sharing a Person", { distinctTenantPersonIds: 31, persons: { total: 38, companySelf: 1, ownerLogin: 6 } }],
    ["an orphan Person", { persons: { total: 40, companySelf: 1, ownerLogin: 6 } }],
    ["a missing owner Person", { persons: { total: 38, companySelf: 1, ownerLogin: 5 } }],
    ["a deleted flag not carried", { deletedFlagMismatches: 1 }],
  ])("fails on %s", (_label, over) => {
    expect(reconcilePersonCounts({ ...ok, ...over }).length).toBeGreaterThan(0);
  });
});
