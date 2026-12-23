/**
 * Phase 0 step 5, UP: backfill core Persons (ADR-003, ADR-022, ADR-024, ADR-026, ADR-030, ADR-038).
 * NOT run automatically. Additive only: it creates core_persons rows and sets Tenant.personId.
 *
 *   - one organisation Person per Company (isCompanySelf, kind ORGANISATION);
 *   - one Person per owner User (role PROPERTY_OWNER) with a Company; Person.userId = the owner;
 *   - one Person per Tenant profile, except a system-created owner-occupier profile that meets all
 *     four ADR-024 conditions, which is linked to its Owner's Person;
 *   - a login with several tenant profiles is left without a Person (ADR-024) and logged;
 *   - emails are copied as they are; Persons whose email came from an owner's login are flagged
 *     `emailNeedsReview` (ADR-022/ADR-038 fallback: no domain is marked fabricated yet);
 *   - soft-deleted Companies, owners and Tenants are included and their flag is carried (ADR-030).
 * It then reconciles the counts and fails if they do not (live and deleted reported separately),
 * and writes two logs: the candidate log and the unlinked-login log (ADR-024).
 * It also creates two partial unique indexes: at most one Person per login, one self Person per Company.
 *
 * Safe to re-run: Tenants that already have a Person, logins that already have one and Companies that
 * already have a self Person are skipped. Each Person and its link are written in one transaction.
 * Tenant.personId is written with a raw update so the Tenant's updatedAt is not touched.
 *
 * Run `npx prisma db push` first. Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step5-person-up.ts --dry-run
 *   npx ts-node -r tsconfig-paths/register scripts/phase0-step5-person-up.ts
 * (or DRY_RUN=1). Logs go to PHASE0_LOG_DIR (default phase0-logs/). They hold personal data: do not commit.
 * Golden-master hook: GM_BEFORE_EXERCISE=scripts/phase0-step5-person-up.ts (default export).
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { createPerson } from "@/business/core/person.service";
import {
  isDeletedFlagMismatch,
  planPersonBackfill,
  reconcilePersonCounts,
  type PersonReconcileFacts,
  type TenantIn,
} from "@/business/pm/person-backfill-rules";

type Db = Prisma.TransactionClient & Pick<PrismaClient, "$transaction" | "$runCommandRaw">;

export type StepReport = {
  dryRun: boolean;
  created: Record<string, { live: number; deleted: number }>;
  linkedOwnerOccupierTenants: { live: number; deleted: number };
  candidates: number;
  unlinkedLogins: number;
  ownersWithoutCompany: number;
  reconcile: string[];
  logFiles: string[];
};

const split = <T>(rows: T[], isDeleted: (r: T) => boolean) => ({
  live: rows.filter((r) => !isDeleted(r)).length,
  deleted: rows.filter((r) => isDeleted(r)).length,
});

async function setTenantPerson(db: Db, tenantId: string, personId: string) {
  // Raw, so Tenant.updatedAt is not bumped by a link that is not a business change.
  await db.$runCommandRaw({
    update: "Tenant",
    updates: [{ q: { _id: { $oid: tenantId } }, u: { $set: { personId: { $oid: personId } } } }],
  });
}

export async function ensurePersonIndexes(db: Db) {
  await db.$runCommandRaw({
    createIndexes: "core_persons",
    indexes: [
      { key: { userId: 1 }, name: "core_persons_userId_unique", unique: true, partialFilterExpression: { userId: { $type: "objectId" } } },
      { key: { companyId: 1 }, name: "core_persons_companySelf_unique", unique: true, partialFilterExpression: { isCompanySelf: true } },
    ],
  });
}

export async function personBackfillUp(
  db: Db,
  opts: { dryRun: boolean; log: (m: string) => void; logDir: string; fabricatedDomains?: ReadonlySet<string> },
): Promise<StepReport> {
  const { dryRun, log } = opts;

  const [companies, ownerUsers, tenantRows, ownerLeases, existingPersons] = await Promise.all([
    db.company.findMany({ select: { id: true, name: true, email: true, phone: true, isDeleted: true }, orderBy: { id: "asc" } }),
    db.user.findMany({
      where: { role: "PROPERTY_OWNER" },
      select: { id: true, companyId: true, name: true, email: true, phone: true, isDeleted: true },
      orderBy: { id: "asc" },
    }),
    db.tenant.findMany({
      select: {
        id: true, companyId: true, userId: true, personId: true, notes: true, isDeleted: true,
        displayName: true, title: true, gender: true, contactEmail: true, contactPhone: true, idType: true,
        nationalId: true, passportNumber: true, nationality: true, dateOfBirth: true, photoUrl: true,
      },
      orderBy: { id: "asc" },
    }),
    db.lease.findMany({ where: { occupantType: "OWNER" }, select: { tenants: { select: { tenantId: true } } } }),
    db.person.findMany({ select: { id: true, companyId: true, userId: true, isCompanySelf: true } }),
  ]);

  const tenants: TenantIn[] = tenantRows.map((t) => ({
    id: t.id,
    companyId: t.companyId,
    userId: t.userId,
    personId: t.personId,
    notes: t.notes,
    isDeleted: t.isDeleted,
    identity: {
      name: t.displayName, title: t.title, gender: t.gender, email: t.contactEmail, phone: t.contactPhone,
      idType: t.idType, nationalId: t.nationalId, passportNumber: t.passportNumber, nationality: t.nationality,
      dateOfBirth: t.dateOfBirth, photoUrl: t.photoUrl,
    },
  }));
  const ownerOccupantTenantIds = new Set(ownerLeases.flatMap((l) => l.tenants.map((x) => x.tenantId)));

  const plan = planPersonBackfill({
    companies,
    ownerUsers,
    tenants,
    ownerOccupantTenantIds,
    fabricatedDomains: opts.fabricatedDomains ?? new Set(),
    existingPersons,
  });

  const creates = plan.tenantActions.filter((a) => a.kind === "create");
  const links = plan.tenantActions.filter((a) => a.kind === "link-owner");
  const tenantDeleted = new Map(tenants.map((t) => [t.id, t.isDeleted]));
  const report: StepReport = {
    dryRun,
    created: {
      companyPersons: split(plan.companyPersons, (c) => c.isDeleted),
      ownerPersons: split(plan.ownerPersons, (o) => o.owner.isDeleted),
      tenantPersons: split(creates, (a) => (a.kind === "create" ? a.isDeleted : false)),
    },
    linkedOwnerOccupierTenants: split(links, (a) => !!tenantDeleted.get(a.tenantId)),
    candidates: plan.candidates.length,
    unlinkedLogins: plan.unlinkedLogins.length,
    ownersWithoutCompany: plan.ownersWithoutCompany.length,
    reconcile: [],
    logFiles: [],
  };
  log(`${dryRun ? "[dry run] " : ""}step 5 Person backfill: ${JSON.stringify(report.created)}; owner-occupier links ${JSON.stringify(report.linkedOwnerOccupierTenants)}; candidates ${report.candidates}; unlinked logins ${report.unlinkedLogins}; owners without a Company (no Person) ${report.ownersWithoutCompany}`);

  // Logs are produced on a dry run too: they are what a human reviews before the real run.
  fs.mkdirSync(opts.logDir, { recursive: true });
  const candidateFile = path.join(opts.logDir, "step5-candidate-log.json");
  const unlinkedFile = path.join(opts.logDir, "step5-unlinked-login-log.json");
  fs.writeFileSync(candidateFile, JSON.stringify({ adr: "ADR-024", entries: plan.candidates }, null, 2) + "\n");
  fs.writeFileSync(
    unlinkedFile,
    JSON.stringify({ adr: "ADR-024", entries: plan.unlinkedLogins, ownersWithoutCompany: plan.ownersWithoutCompany.map((o) => o.id) }, null, 2) + "\n",
  );
  report.logFiles = [candidateFile, unlinkedFile];
  if (dryRun) return report;

  await ensurePersonIndexes(db);

  for (const c of plan.companyPersons) {
    await createPerson(db, {
      companyId: c.id,
      kind: "ORGANISATION",
      origin: "BACKFILL_COMPANY",
      isCompanySelf: true,
      identity: { name: c.name, email: c.email, phone: c.phone },
      isDeleted: c.isDeleted,
    });
  }
  const ownerPersonId = new Map(existingPersons.filter((p) => p.userId).map((p) => [p.userId as string, p.id]));
  for (const { owner, emailNeedsReview } of plan.ownerPersons) {
    const id = await createPerson(db, {
      companyId: owner.companyId as string,
      origin: "BACKFILL_OWNER_USER",
      identity: { name: owner.name, email: owner.email, phone: owner.phone },
      emailNeedsReview,
      isDeleted: owner.isDeleted,
      userId: owner.id,
    });
    ownerPersonId.set(owner.id, id);
  }
  for (const a of plan.tenantActions) {
    await db.$transaction(async (tx) => {
      const t = tx as unknown as Db;
      if (a.kind === "link-owner") {
        const pid = ownerPersonId.get(a.ownerUserId);
        if (!pid) throw new Error(`owner ${a.ownerUserId} has no Person`);
        await setTenantPerson(t, a.tenantId, pid);
      } else {
        const pid = await createPerson(t, {
          companyId: a.companyId,
          origin: "BACKFILL_TENANT",
          identity: a.identity,
          emailNeedsReview: a.emailNeedsReview,
          isDeleted: a.isDeleted,
          userId: a.userId,
        });
        await setTenantPerson(t, a.tenantId, pid);
      }
    });
  }

  report.reconcile = reconcilePersonCounts(await gatherReconcileFacts(db));
  log(report.reconcile.length ? `RECONCILE FAILED:\n  ${report.reconcile.join("\n  ")}` : "counts reconcile");
  log(`persons by origin (live/deleted): ${JSON.stringify(await personsByOrigin(db))}`);
  return report;
}

export async function personsByOrigin(db: Db) {
  const rows = await db.person.findMany({ select: { origin: true, isDeleted: true } });
  const out: Record<string, { live: number; deleted: number }> = {};
  for (const r of rows) {
    out[r.origin] ??= { live: 0, deleted: 0 };
    out[r.origin][r.isDeleted ? "deleted" : "live"] += 1;
  }
  return out;
}

export async function gatherReconcileFacts(db: Db): Promise<PersonReconcileFacts> {
  const [companies, owners, tenants, persons] = await Promise.all([
    db.company.findMany({ select: { id: true } }),
    db.user.findMany({ where: { role: "PROPERTY_OWNER", companyId: { not: null } }, select: { id: true } }),
    db.tenant.findMany({ select: { id: true, personId: true, isDeleted: true } }),
    db.person.findMany({ select: { id: true, companyId: true, userId: true, isCompanySelf: true, isDeleted: true } }),
  ]);
  const ownerIds = new Set(owners.map((o) => o.id));
  const personById = new Map(persons.map((p) => [p.id, p]));
  const ownerPersonIds = new Set(persons.filter((p) => p.userId && ownerIds.has(p.userId)).map((p) => p.id));
  const linked = tenants.filter((t) => t.personId && ownerPersonIds.has(t.personId));
  const notLinked = tenants.filter((t) => t.personId && !ownerPersonIds.has(t.personId));
  const selfCount = new Map<string, number>();
  for (const p of persons) if (p.isCompanySelf) selfCount.set(p.companyId, (selfCount.get(p.companyId) ?? 0) + 1);
  const loginCount = new Map<string, number>();
  for (const p of persons) if (p.userId) loginCount.set(p.userId, (loginCount.get(p.userId) ?? 0) + 1);
  return {
    companies: companies.length,
    ownerUsersWithCompany: owners.length,
    tenants: tenants.length,
    tenantsWithoutPerson: tenants.filter((t) => !t.personId || !personById.has(t.personId)).length,
    tenantsLinkedToOwner: linked.length,
    persons: { total: persons.length, companySelf: persons.filter((p) => p.isCompanySelf).length, ownerLogin: ownerPersonIds.size },
    distinctTenantPersonIds: new Set(notLinked.map((t) => t.personId)).size,
    companiesWithoutExactlyOneSelfPerson: companies.filter((c) => selfCount.get(c.id) !== 1).length,
    ownerUsersWithoutExactlyOnePerson: owners.filter((o) => loginCount.get(o.id) !== 1).length,
    deletedFlagMismatches: notLinked.filter((t) => isDeletedFlagMismatch({ tenantDeleted: t.isDeleted, personDeleted: personById.get(t.personId as string)?.isDeleted })).length,
  };
}

/** Golden-master hook (GM_BEFORE_EXERCISE). Fails the run if the counts do not reconcile. */
export default async function hook(client: unknown) {
  const report = await personBackfillUp(client as Db, {
    dryRun: false,
    log: (m) => console.log(`    ${m}`),
    logDir: process.env.PHASE0_LOG_DIR || path.join("golden-master-out", "phase0-logs"),
  });
  if (report.reconcile.length) throw new Error(`step 5 Person counts do not reconcile: ${report.reconcile.join("; ")}`);
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    const prisma = (await import("@/lib/prisma")).default;
    try {
      const report = await personBackfillUp(prisma as unknown as Db, {
        dryRun,
        log: console.log,
        logDir: process.env.PHASE0_LOG_DIR || "phase0-logs",
      });
      if (report.reconcile.length) process.exitCode = 1;
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
