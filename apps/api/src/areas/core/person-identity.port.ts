import type { Prisma } from "@prisma/client";
import { clearLoginFromPersons, ensureOwnerPerson, relinkLoginToProfilePersons } from "./person.service";

/**
 * THE PERSON IDENTITY PORT: the one named platform -> core edge (Q4-14; ADR-019 and ADR-041
 * amendments, brief 6).
 *
 * Platform reads nothing (ADR-019). But platform's user screens write login identity (name, phone,
 * role, deletion, the link to a tenant profile), and Person is core (ADR-003, ADR-026). Without this
 * port those writes leave Person stale. This file is the only core code platform may import, and
 * only from the files listed in `src/architecture/ruled-edges.ts`. The architecture test fails if
 * any other platform file imports core, if a listed caller imports any other core file, if platform
 * touches the Person delegate or its collection directly, or if a second ruled edge is declared.
 *
 * The port adds no rule of its own: each function is a call into the step 5 Person service that pm's
 * writers already use, so platform and pm keep Person in step the same way.
 *
 * What it does not do, on purpose:
 * - It never copies User.email to Person.email, or back (ADR-026; round 4 Q4-15).
 * - It returns nothing, so no platform response can change because of it (ADR-018).
 * - It reads no module record. Callers that know a login's tenant profiles pass their Person ids.
 *
 * Phase 1 task P1-L revisits the layering (platform/core) with the Q4-14 count in hand; if the
 * layering flips, this port becomes an ordinary downward call and the ruled edge is deleted.
 */

type Db = Prisma.TransactionClient;

/**
 * After a platform write that creates a login, edits its name or phone, soft-deletes it or changes
 * its role. For an owner login (PROPERTY_OWNER with a Company) the Person is created if missing and
 * takes the login's name, phone and deleted flag: the same call pm's owner screens make
 * (`syncOwnerPerson` -> `ensureOwnerPerson`). For any other login it does nothing: a tenant's
 * identity comes from the tenant profile, and staff have no Person in Phase 0 (Q4-13).
 */
export async function loginIdentityChanged(db: Db, userId: string): Promise<void> {
  await ensureOwnerPerson(db, userId);
}

/**
 * After a platform write that links a login to a tenant profile, moves it to another, or unlinks
 * it. `profilePersonIds` are the Persons of every tenant profile that holds the login after the
 * write, deleted ones included (ADR-030). The ADR-024 rule is core's `relinkLoginToProfilePersons`,
 * the same function pm's `relinkTenantLogin` calls.
 */
export async function loginProfilesChanged(db: Db, userId: string, profilePersonIds: readonly (string | null)[]): Promise<void> {
  await relinkLoginToProfilePersons(db, userId, profilePersonIds);
}

/**
 * After a platform write that ends a login's link to a human: a hard delete, or a tenant login
 * changed to another role and unlinked from its profiles. The Person stays, because a Person is
 * never deleted by the app and Ownerships and Unit Events refer to it; it only stops pointing at
 * the login. Without this, a tenant login turned owner would make `ensureOwnerPerson` adopt the
 * tenant's Person as the owner's, which is the guess ADR-003 and ADR-024 forbid.
 */
export async function loginReleased(db: Db, userId: string): Promise<void> {
  await clearLoginFromPersons(db, userId);
}
