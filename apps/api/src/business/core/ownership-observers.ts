import type { Prisma } from "@prisma/client";

/**
 * Ownership observers (Phase 0 step 8; ADR-025, ADR-041). Core writes Ownership and a Module needs
 * to react in the same transaction: pm's Management Mandate closes and opens on a change of Owner.
 * Core may not import pm (ADR-019), so core only publishes the write here and the Module registers
 * itself (src/business/pm/mandate/mandate.service.ts, on import). A composition-root pattern with no
 * composition root yet: the pm service is imported by every pm path that reads fee terms, so it is
 * wired wherever Ownerships are written through the application; `registeredOwnershipObservers`
 * lets a test or a script assert that.
 *
 * Observers are keyed by name, so a second import registers nothing twice. They run after the
 * Ownership rows and the Unit History are written, on the same client (inside the caller's
 * transaction when there is one); an observer that throws fails the write, as it should for a
 * money-bearing record.
 */

export type OwnershipWrite = {
  unitId: string;
  companyId: string;
  ownershipId: string;
  kind: "opened" | "changed";
};

export type OwnershipObserver = (db: Prisma.TransactionClient, write: OwnershipWrite) => Promise<void>;

const observers = new Map<string, OwnershipObserver>();

export function registerOwnershipObserver(name: string, observer: OwnershipObserver): void {
  observers.set(name, observer);
}

export function unregisterOwnershipObserver(name: string): void {
  observers.delete(name);
}

export function registeredOwnershipObservers(): string[] {
  return [...observers.keys()].sort();
}

export async function notifyOwnershipObservers(db: Prisma.TransactionClient, write: OwnershipWrite): Promise<void> {
  for (const observer of observers.values()) await observer(db, write);
}
