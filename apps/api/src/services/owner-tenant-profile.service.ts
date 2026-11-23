import type { Prisma } from "@prisma/client";
import { UserRole } from "@prisma/client";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import { OWNER_OCCUPIED_LABEL } from "@/areas/pm/person-backfill-rules";
import { linkTenantToOwnerPerson } from "@/areas/pm/person-links";

/**
 * THE OWNER'S TENANT PROFILE — the one act that makes "the owner lives in his own unit" recordable.
 *
 * One occupancy path (the owner, 23 November 2026, 17:00 section 1): "the owner is stated when the
 * building is registered, and that is the end of the owner question. From that point everything is a
 * tenant. Even the owner, if he wants to live in his own unit, is handled as a tenant and as nothing
 * else." So his Lease is an ordinary Lease that names him in `tenants`.
 *
 * WHY THIS FILE HAD TO EXIST BEFORE THE RULING COULD LAND. `tenants` takes Tenant-PROFILE ids, not
 * Person ids. Under the old second path the Lease service quietly made the profile for the caller
 * (`ensureTenantProfileForOwner`); removing that path removed the only maker, which left the exact
 * case the ruling exists to serve — the owner-occupier — IMPOSSIBLE TO RECORD: the validator says
 * "name his Person in tenants" and nothing could produce the id to name. The alternative was a
 * hand-made profile on the ordinary tenant screen, which is how an owner acquires a SECOND Person
 * and is the thing ADR-024 exists to prevent.
 *
 * THE RULING IS WHY THIS IS A DELIBERATE ACT AND NOT A SIDE EFFECT. The Lease service does not call
 * this. A Lease must name a tenant that already exists, for the owner exactly as for anyone else —
 * because a create that invents its own counterparty is how the first path came to have two sets of
 * rules. Somebody asks for the owner's profile; then the Lease is ordinary.
 *
 * WHAT IT GUARANTEES, and it is the whole value: the profile it returns shares the OWNER'S Person
 * (ADR-024, ADR-003 — one Person, no merging). Not a profile that happens to carry his email.
 */

/** The owner's Tenant profile, and whether this call is what created it. */
export type OwnerTenantProfile = {
  tenantId: string;
  personId: string;
  displayName: string | null;
  created: boolean;
};

const ownerSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
} as const;

/**
 * Find-or-create the Tenant profile that is this Owner, in his own Company. Idempotent: the second
 * call returns the first call's row with `created: false`.
 *
 * MUST be given a transaction. It takes no default - the create and the Person link cannot be two
 * steps, so there is no "call it alone" form. This sentence used to say `tx` defaulted to the client;
 * that default was removed on 23 November 2026 and the sentence outlived it by twenty lines, which is
 * how a reader meets the false half first.
 *
 * It refuses rather than guesses in three places, and each refusal is a case that used to end in a
 * wrong link or a duplicate identity:
 *   - the login is not a live PROPERTY_OWNER of this Company ("Owner not found");
 *   - the Owner has no Person and one cannot be made (an inconsistency, not a user error);
 *   - a candidate profile carries somebody else's Person (`linkTenantToOwnerPerson` throws).
 */
/*
 * THE TRANSACTION IS REQUIRED, with no default, and that changed on 23 November 2026 after an
 * independent review. It used to default to the global client "so a route can call it alone" - and
 * called that way the create and the link are TWO NON-ATOMIC STEPS. A failure between them leaves a
 * Tenant profile carrying the owner-occupied label with NO personId, which the next call will not
 * find (it matches on personId) and will therefore duplicate, while the ADR-024 backfill may later
 * link it on the label. One Person with two profiles is the outcome ADR-024 exists to prevent, so
 * the one thing this function must never do is half of its job.
 *
 * The endpoint wraps it in `prisma.$transaction`. Nothing else may call it without one.
 */
export async function ensureOwnerTenantProfile(
  ownerId: string,
  companyId: string,
  tx: Prisma.TransactionClient,
): Promise<OwnerTenantProfile> {
  const owner = await tx.user.findFirst({
    where: {
      id: ownerId,
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
    },
    select: ownerSelect,
  });
  if (!owner) {
    throw new Error("Owner not found");
  }

  /*
   * The Owner's Person FIRST, because it is the thing we match on. Matching on the Person rather
   * than on the email is the correction this file carries: `ensureTenantProfileForOwner` looked up
   * `tenant.contactEmail === owner.email` and returned whatever it found, so a profile belonging to
   * a different human who shared the address became the Owner's tenant — and then the ADR-024 link
   * step, seeing a row it had not created, gave that row its own Person and said nothing. The Lease
   * named a stranger. A Person id cannot be shared by accident.
   */
  const personId = await ensureOwnerPerson(tx, ownerId);
  if (!personId) {
    // Unreachable through the check above (a live PROPERTY_OWNER with a Company is exactly what
    // ensureOwnerPerson will make a Person for). Named rather than left to a null-dereference,
    // because the next line would otherwise match EVERY profile with no Person.
    throw new Error("Owner has no Person; the login is not a property owner of a company");
  }

  /*
   * Oldest first, deterministically. Several profiles may legitimately share the Owner's Person
   * (ADR-024 shares the Person; it does not promise one profile), and a non-deterministic pick would
   * put a different tenant on the Lease on two identical calls.
   */
  const existing = await tx.tenant.findFirst({
    where: { companyId, personId, isDeleted: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, displayName: true },
  });
  if (existing) {
    return {
      tenantId: existing.id,
      personId,
      displayName: existing.displayName,
      created: false,
    };
  }

  const created = await tx.tenant.create({
    data: {
      companyId,
      displayName: owner.name,
      contactEmail: owner.email,
      contactPhone: owner.phone ?? undefined,
      /*
       * The withdrawn word survives HERE and nowhere else, and it is not naming an occupancy kind.
       * `OWNER_OCCUPIED_LABEL` is the string every existing ADR-024 rule matches with `.includes()`
       * to tell "the system made this profile for an owner" from "a clerk typed it in"
       * (person-backfill-rules condition 4). Writing the same string keeps rows this flow makes
       * classified exactly as rows the old flow made — renaming it would leave the new rows
       * unrecognised by the rules that read it, which is a worse lie than a dated word in a notes
       * field. The rows are not relying on it for their link: `personId` below is set outright.
       */
      notes: `${OWNER_OCCUPIED_LABEL}${owner.name}`,
      isActive: true,
    },
    select: { id: true, displayName: true },
  });

  /*
   * NOT `syncTenantPerson`. That is the writer for a profile that is its own identity, and it would
   * create a SECOND Person from the fields just copied off the Owner — the duplicate ADR-024 exists
   * to prevent, produced by the very call meant to prevent it. This points the new row at the
   * Person that already is the Owner.
   */
  await linkTenantToOwnerPerson(tx, created.id, ownerId, companyId);

  return {
    tenantId: created.id,
    personId,
    displayName: created.displayName,
    created: true,
  };
}
