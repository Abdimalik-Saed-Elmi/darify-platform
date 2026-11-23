/**
 * Pure rules for the Phase 0 step 5 Person backfill (no Prisma here; unit-tested).
 *
 * ADR-003: one Person per Tenant profile and per owner User, no merging, except
 * ADR-024: a system-created owner-occupier profile shares its Owner's Person when ALL four hold:
 *   (1) the profile was created by the system's own owner-occupier flow
 *       (read here as: it has no login and it is a party to a Lease with occupantType OWNER;
 *        `ensureTenantProfileForOwner` creates exactly such profiles);
 *   (2) it is in the same Company as the owner;
 *   (3) it has the same email as the owner's login, and that email is not on a domain marked
 *       fabricated (ADR-038). No domain is marked yet, so the set is empty and every email passes
 *       this half; a domain marked later links nothing already on it;
 *   (4) the owner-occupied label ("Owner-occupied profile for <name>") is present in its notes.
 * If any one fails, they are two Persons and the pair is logged as a candidate.
 * A login with several tenant profiles is left without a Person and logged (ADR-024).
 * ADR-022 + ADR-038 fallback: emails are copied as they are; a Person whose email came from (or
 * equals) an owner's login email is flagged `emailNeedsReview`.
 * ADR-030: soft-deleted sources are included and their flag is carried.
 *
 * READS A RETIRED VALUE, ON PURPOSE. One occupancy path (the owner, 23 November 2026, 17:00
 * section 1) retired occupantType OWNER: nothing writes it any more and the owner-occupier flow that
 * made these profiles is no longer called. This backfill is about rows that flow ALREADY wrote, so
 * condition (1) still reads the legacy value; it never writes it. On data with no such Lease the
 * set is empty and no profile is linked, which is the right answer. Nothing here changed.
 */

export const OWNER_OCCUPIED_LABEL = "Owner-occupied profile for ";

export type CompanyIn = { id: string; name: string; email: string | null; phone: string | null; isDeleted: boolean };
export type OwnerUserIn = {
  id: string;
  companyId: string | null;
  name: string;
  email: string;
  phone: string | null;
  isDeleted: boolean;
};
export type TenantIn = {
  id: string;
  companyId: string;
  userId: string | null;
  personId: string | null;
  notes: string | null;
  isDeleted: boolean;
  identity: {
    name: string | null;
    title: string | null;
    gender: string | null;
    email: string | null;
    phone: string | null;
    idType: string | null;
    nationalId: string | null;
    passportNumber: string | null;
    nationality: string | null;
    dateOfBirth: Date | null;
    photoUrl: string | null;
  };
};
export type ExistingPersonIn = { id: string; companyId: string; userId: string | null; isCompanySelf: boolean };

export type PersonBackfillInput = {
  companies: CompanyIn[];
  ownerUsers: OwnerUserIn[];
  tenants: TenantIn[];
  /** Tenant ids that are a party (any LeaseTenant row, deleted or not) to a Lease with occupantType OWNER. */
  ownerOccupantTenantIds: ReadonlySet<string>;
  /** Lower-cased email domains the human has marked fabricated (ADR-038). Empty until the domain report exists. */
  fabricatedDomains: ReadonlySet<string>;
  existingPersons: ExistingPersonIn[];
};

export type CandidateEntry = {
  tenantId: string;
  companyId: string;
  ownerUserId: string | null;
  /** Which of ADR-024's four conditions held. */
  conditions: { systemFlow: boolean; sameCompany: boolean; sameUsableEmail: boolean; label: boolean };
  reason: string;
  tenantIsDeleted: boolean;
};

export type UnlinkedLoginEntry = {
  userId: string;
  tenantIds: string[];
  liveProfiles: number;
  deletedProfiles: number;
  reason: string;
};

export type TenantAction =
  | { kind: "link-owner"; tenantId: string; ownerUserId: string }
  | { kind: "create"; tenantId: string; companyId: string; userId: string | null; emailNeedsReview: boolean; isDeleted: boolean; identity: TenantIn["identity"] };

export type PersonBackfillPlan = {
  companyPersons: CompanyIn[];
  ownerPersons: Array<{ owner: OwnerUserIn; emailNeedsReview: boolean }>;
  ownersWithoutCompany: OwnerUserIn[];
  tenantActions: TenantAction[];
  candidates: CandidateEntry[];
  unlinkedLogins: UnlinkedLoginEntry[];
};

export function normaliseEmail(email: string | null | undefined): string | null {
  const t = (email ?? "").trim().toLowerCase();
  return t === "" ? null : t;
}

export function emailDomain(email: string | null): string | null {
  const e = normaliseEmail(email);
  if (!e) return null;
  const at = e.lastIndexOf("@");
  return at < 0 ? null : e.slice(at + 1);
}

export function hasOwnerOccupiedLabel(notes: string | null): boolean {
  return (notes ?? "").includes(OWNER_OCCUPIED_LABEL);
}

export function planPersonBackfill(input: PersonBackfillInput): PersonBackfillPlan {
  const companySelf = new Set(input.existingPersons.filter((p) => p.isCompanySelf).map((p) => p.companyId));
  const personByLogin = new Map(input.existingPersons.filter((p) => p.userId).map((p) => [p.userId as string, p.id]));

  const ownerEmails = new Set(input.ownerUsers.map((o) => normaliseEmail(o.email)).filter((e): e is string => !!e));
  const ownersByEmail = new Map<string, OwnerUserIn>();
  for (const o of input.ownerUsers) {
    const e = normaliseEmail(o.email);
    if (e) ownersByEmail.set(e, o); // User.email is globally unique, so one owner per email.
  }

  const companyPersons = input.companies.filter((c) => !companySelf.has(c.id));

  const ownerPersons: PersonBackfillPlan["ownerPersons"] = [];
  const ownersWithoutCompany: OwnerUserIn[] = [];
  for (const o of input.ownerUsers) {
    if (!o.companyId) {
      ownersWithoutCompany.push(o);
      continue;
    }
    if (personByLogin.has(o.id)) continue;
    ownerPersons.push({ owner: o, emailNeedsReview: normaliseEmail(o.email) !== null });
  }

  // Logins with tenant profiles: count every profile, deleted ones included (ADR-030).
  const profilesByLogin = new Map<string, TenantIn[]>();
  for (const t of input.tenants) {
    if (!t.userId) continue;
    const list = profilesByLogin.get(t.userId) ?? [];
    list.push(t);
    profilesByLogin.set(t.userId, list);
  }
  const unlinkedLogins: UnlinkedLoginEntry[] = [];
  for (const [userId, list] of profilesByLogin) {
    if (list.length > 1) {
      unlinkedLogins.push({
        userId,
        tenantIds: list.map((t) => t.id),
        liveProfiles: list.filter((t) => !t.isDeleted).length,
        deletedProfiles: list.filter((t) => t.isDeleted).length,
        reason: "login linked to several tenant profiles; left without a Person (ADR-024)",
      });
    }
  }
  // An owner's login is held by the owner's Person, never by a tenant profile's Person.
  const ownerIds = new Set(input.ownerUsers.map((o) => o.id));
  for (const [userId, list] of profilesByLogin) {
    if (list.length === 1 && ownerIds.has(userId)) {
      unlinkedLogins.push({
        userId,
        tenantIds: list.map((t) => t.id),
        liveProfiles: list.filter((t) => !t.isDeleted).length,
        deletedProfiles: list.filter((t) => t.isDeleted).length,
        reason: "tenant profile's login is an owner's login; the owner's Person holds it, the profile's Person gets no login",
      });
    }
  }
  const unlinkedSet = new Set(unlinkedLogins.map((u) => u.userId));

  const tenantActions: TenantAction[] = [];
  const candidates: CandidateEntry[] = [];
  for (const t of input.tenants) {
    if (t.personId) continue; // idempotent: already done

    const email = normaliseEmail(t.identity.email);
    const owner = email ? ownersByEmail.get(email) ?? null : null;
    const label = hasOwnerOccupiedLabel(t.notes);
    const systemFlow = !t.userId && input.ownerOccupantTenantIds.has(t.id);
    const sameCompany = !!owner && owner.companyId === t.companyId;
    const domain = emailDomain(email);
    const sameUsableEmail = !!owner && !!domain && !input.fabricatedDomains.has(domain);
    const conditions = { systemFlow, sameCompany, sameUsableEmail, label };
    const all = systemFlow && sameCompany && sameUsableEmail && label;

    if (all && owner) {
      tenantActions.push({ kind: "link-owner", tenantId: t.id, ownerUserId: owner.id });
      continue;
    }
    // A pair worth a human look: anything that points at an owner (label, owner-occupied lease,
    // or the email of an owner's login) but did not meet all four conditions.
    if (label || input.ownerOccupantTenantIds.has(t.id) || owner) {
      const failed = Object.entries(conditions)
        .filter(([, v]) => !v)
        .map(([k]) => k);
      candidates.push({
        tenantId: t.id,
        companyId: t.companyId,
        ownerUserId: owner?.id ?? null,
        conditions,
        reason: `not linked; failed: ${failed.join(", ")}`,
        tenantIsDeleted: t.isDeleted,
      });
    }

    const login = t.userId && !unlinkedSet.has(t.userId) && !personByLogin.has(t.userId) ? t.userId : null;
    tenantActions.push({
      kind: "create",
      tenantId: t.id,
      companyId: t.companyId,
      userId: login,
      emailNeedsReview: email !== null && ownerEmails.has(email),
      isDeleted: t.isDeleted,
      identity: t.identity,
    });
  }

  return { companyPersons, ownerPersons, ownersWithoutCompany, tenantActions, candidates, unlinkedLogins };
}

// ------------------------------------------------------------------ reconciliation

export type PersonReconcileFacts = {
  companies: number;
  ownerUsersWithCompany: number;
  tenants: number;
  tenantsWithoutPerson: number;
  /** Tenants linked to their Owner's Person under ADR-024. */
  tenantsLinkedToOwner: number;
  /** Every Person, and those that are a Company itself or hold an owner login. Counted by role, not origin. */
  persons: { total: number; companySelf: number; ownerLogin: number };
  /** Distinct personIds held by Tenants that are not owner-linked. */
  distinctTenantPersonIds: number;
  companiesWithoutExactlyOneSelfPerson: number;
  ownerUsersWithoutExactlyOnePerson: number;
  /** Non-owner-linked Tenants whose Person's deleted flag is wrong for the Tenant's: see isDeletedFlagMismatch. */
  deletedFlagMismatches: number;
};

/**
 * The step 5 reconcile's deleted-flag check for one non-owner-linked Tenant and its Person.
 * The backfill creates a deleted Tenant's Person deleted (ADR-030), but since brief 16 (ledger review
 * F3) a profile deleted at runtime leaves its Person live, so "deleted Tenant, live Person" is a
 * correct state and is not counted. Still counted: a live Tenant whose Person is deleted, and a Tenant
 * whose Person is missing. What this gives up: a backfill that created a deleted Tenant's Person live
 * is no longer caught here (planPersonBackfill's own test still pins that the flag is carried).
 */
export function isDeletedFlagMismatch(input: { tenantDeleted: boolean; personDeleted: boolean | undefined }): boolean {
  if (input.personDeleted === undefined) return true;
  return input.personDeleted && !input.tenantDeleted;
}

/** Returns one line per broken equality; empty means the counts reconcile. */
export function reconcilePersonCounts(f: PersonReconcileFacts): string[] {
  const out: string[] = [];
  const eq = (label: string, a: number, b: number) => {
    if (a !== b) out.push(`${label}: ${a} != ${b}`);
  };
  eq("company Persons = Companies", f.persons.companySelf, f.companies);
  eq("owner Persons = owner Users with a Company", f.persons.ownerLogin, f.ownerUsersWithCompany);
  eq("tenant Persons = Tenants - owner-linked Tenants", f.distinctTenantPersonIds, f.tenants - f.tenantsLinkedToOwner);
  eq("all Persons = company + owner + tenant Persons (no orphan, no overlap)", f.persons.total, f.persons.companySelf + f.persons.ownerLogin + f.distinctTenantPersonIds);
  eq("Tenants without a Person", f.tenantsWithoutPerson, 0);
  eq("Companies without exactly one self Person", f.companiesWithoutExactlyOneSelfPerson, 0);
  eq("owner Users without exactly one Person", f.ownerUsersWithoutExactlyOnePerson, 0);
  eq("deleted-flag mismatches", f.deletedFlagMismatches, 0);
  return out;
}
