import prisma from "@/lib/prisma";
import type { ReadResult } from "@/kernel/excel/read-rows";
import { resolveName, type Candidate } from "@/kernel/excel/resolve-name";
import { normaliseName } from "@/kernel/excel/sheet-declaration";
import { startOfUtcDay } from "@/utils/date-buckets";
import type { CellValue } from "@/kernel/excel/workbook";
import { unitAssignmentUpsertSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { createOwnershipRecord } from "@/services/ownership-creation.service";
import { OWNER_ROLE } from "./ownership.rows";
import { OWNERSHIP_SHEET } from "./ownership.sheet";

/**
 * TURNING READ ROWS INTO UNIT OWNERS, OR INTO REASONS (item Z, ticket 06).
 *
 * The same two halves as every other sheet - `planOwnershipImport` decides and writes nothing,
 * `createPlannedOwnerships` writes - so the dry run and the commit are one decision.
 *
 * WHAT IS NEW HERE IS THAT A ROW CAN BE LEFT ALONE. A row with no owner email and no date is
 * neither created nor rejected: the file is the export, and the export lists every unit so that
 * somebody can fill in the ones they know. Rejecting the untouched rows would mean the whole file is
 * refused unless they first delete two hundred lines by hand, and under the owner's whole-file
 * ruling that is not a small annoyance - it is the difference between the file working and not.
 *
 * A LEFT-ALONE ROW IS NOT VALIDATED BY THIS FILE. Its building and unit are not resolved, so a
 * misspelt building name in a row nobody filled in cannot stop the file.
 *
 * It does KEEP whatever the reader already said about it, and that is deliberate rather than
 * overlooked - a review found the first draft of this comment claiming it collected no reasons at
 * all. A row whose Unit number cell is empty, or whose Owner email holds a broken formula, still
 * rejects the whole file. It has to: a cell the reader could not read is not a cell somebody left
 * blank, and a `#REF!` in the Owner email column is exactly the row a person believes they filled
 * in. Silently skipping it would be the one failure this sheet cannot afford.
 *
 * THE FOUR WAYS A FILLED-IN ROW IS REFUSED, and each of them is here because the alternative writes
 * something nobody asked for:
 *
 *   1. THE UNIT ALREADY HAS AN OWNER. `openOwnership` would end that ownership at this row's start
 *      date, close its Management Mandate and freeze the fee terms on it (ADR-025). That is a change
 *      of owner with money consequences, and the form will not do it without `confirmReassign`. The
 *      reason NAMES the recorded owner, in their own spelling, rather than echoing the typed email
 *      back - the lesson from the units sheet.
 *
 *   2. AN EARLIER OWNERSHIP REACHES PAST THE DATE. Two ownerships may not cover one day; the
 *      intervals are half-open, [start, end), which is the shape `transferOwnership` already
 *      enforces (TRANSFER_INSIDE_EARLIER_OWNERSHIP) and ADR-046 attribution reads. The clash is
 *      named with its dates.
 *
 *   3. THE OWNER IS NOT ON THE SYSTEM. `Ownership.ownerId` is a required link to a login, and this
 *      file cannot create one (`ownership.sheet.ts` says why, at length). An email that belongs to
 *      somebody in the company with a different role says SO, rather than "no such owner" - that
 *      reason would send a person hunting for a record that is in front of them.
 *
 *   4. A DATE WITHOUT AN OWNER, OR AN OWNER WITHOUT A DATE. Half-filled is a mistake, not an
 *      instruction, and the date decides which rent periods the owner was the owner for - so it is
 *      never invented.
 */

const headerFor = (field: string): string =>
  OWNERSHIP_SHEET.columns.find((c) => c.field === field)?.header ?? field;

const dayInWords = (d: Date): string => d.toISOString().slice(0, 10);

export interface PlannedOwnershipRow {
  rowNumber: number;
  cells: CellValue[];
  reasons: string[];
  /** What would be created. Null for a row with reasons AND for a row that was left alone. */
  create: { unitId: string; unitNumber: string; ownerId: string; ownerEmail: string; startDate: Date } | null;
}

export interface OwnershipImportPlan {
  rows: PlannedOwnershipRow[];
  willCreate: number;
  rejected: number;
}

/** A role, as a person would say it: "a tenant login", "a staff login". */
function roleInWords(role: string): string {
  if (role === "TENANT") return "a tenant login";
  if (role === "PROPERTY_OWNER") return "an owner login";
  return "a staff login";
}

export async function planOwnershipImport(companyId: string, read: ReadResult): Promise<OwnershipImportPlan> {
  /*
   * Four reads for the whole file. The logins are read in ONE query over every live user of the
   * company rather than two - owners, then everybody else - because the second question only
   * arises for an email the first one missed, and splitting it would ask the database twice for the
   * same rows.
   */
  const [buildings, units, people, ownerships] = await Promise.all([
    prisma.building.findMany({ where: { companyId, isDeleted: false }, select: { id: true, name: true } }),
    prisma.unit.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, buildingId: true, unitNumber: true },
    }),
    prisma.user.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, name: true, email: true, role: true },
    }),
    prisma.ownership.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, unitId: true, ownerId: true, startDate: true, endDate: true, isActive: true },
    }),
  ]);

  const buildingCandidates: Candidate[] = buildings.map((b) => ({ id: b.id, name: b.name ?? "" }));
  const unitsOfBuilding = new Map<string, Candidate[]>();
  for (const u of units) {
    const buildingId = (u as { buildingId: string | null }).buildingId;
    const unitNumber = (u as { unitNumber: string | null }).unitNumber;
    if (!buildingId || !unitNumber) continue;
    unitsOfBuilding.set(buildingId, [...(unitsOfBuilding.get(buildingId) ?? []), { id: u.id, name: unitNumber }]);
  }

  const owners = people.filter((p) => p.role === OWNER_ROLE);
  const ownerCandidates: Candidate[] = owners.map((o) => ({ id: o.id, name: o.email ?? "" }));
  const nameOfOwner = new Map(owners.map((o) => [o.id, o.name ?? o.email ?? "that owner"]));
  /** Every live login of the company by email, so an email with the wrong role gets the honest reason. */
  const loginByEmail = new Map(people.map((p) => [normaliseName(p.email ?? ""), p]));

  /*
   * EVERY active Ownership of a unit, not the last one read. A jointly owned unit has two, and a
   * Map keyed on the unit id kept whichever came back second - so the refusal named one owner of a
   * unit that belongs to two. A review caught it.
   */
  const activeOf = new Map<string, (typeof ownerships)[number][]>();
  const historyOf = new Map<string, (typeof ownerships)[number][]>();
  for (const o of ownerships) {
    if (o.isActive) activeOf.set(o.unitId, [...(activeOf.get(o.unitId) ?? []), o]);
    historyOf.set(o.unitId, [...(historyOf.get(o.unitId) ?? []), o]);
  }

  const today = startOfUtcDay(new Date());
  const claimedInFile = new Map<string, number>();

  const rows: PlannedOwnershipRow[] = read.rows.map((row) => {
    const reasons = [...row.reasons];
    const typedEmail = typeof row.values.ownerEmail === "string" ? row.values.ownerEmail.trim() : "";
    const typedDate = row.values.startDate instanceof Date ? row.values.startDate : null;

    // ---- a row nobody filled in is left alone, and is not checked for anything
    if (!typedEmail && !typedDate) {
      return { rowNumber: row.rowNumber, cells: row.cells, reasons, create: null };
    }

    // ---- half-filled is a mistake, not an instruction
    if (!typedEmail) {
      reasons.push(
        `${headerFor("startDate")} is filled in but ${headerFor("ownerEmail")} is blank. Say who owns it, ` +
          `or clear the date to leave this unit alone.`,
      );
    }
    if (!typedDate) {
      reasons.push(
        `${headerFor("startDate")} is required when you name an owner: it decides which rent periods they ` +
          `were the owner for, so it is never guessed.`,
      );
    }

    // ---- the building and the unit, by the names the person typed
    const typedBuilding = typeof row.values.building === "string" ? row.values.building : "";
    let building: Candidate | null = null;
    if (typedBuilding.trim()) {
      const resolved = resolveName(typedBuilding, buildingCandidates, "building");
      if (resolved.ok) building = resolved.candidate;
      else reasons.push(`${headerFor("building")}: ${resolved.reason}`);
    }

    const typedUnit = typeof row.values.unitNumber === "string" ? row.values.unitNumber : "";
    let unit: Candidate | null = null;
    if (building && typedUnit.trim()) {
      const resolved = resolveName(typedUnit, unitsOfBuilding.get(building.id) ?? [], `unit in ${building.name}`);
      if (resolved.ok) unit = resolved.candidate;
      else reasons.push(`${headerFor("unitNumber")}: ${resolved.reason}`);
    }

    // ---- the owner, by the email on their login. A file cannot create one.
    let ownerId: string | null = null;
    if (typedEmail) {
      const resolved = resolveName(typedEmail, ownerCandidates, "owner with the email");
      if (resolved.ok) {
        ownerId = resolved.candidate.id;
      } else {
        const login = loginByEmail.get(normaliseName(typedEmail));
        if (login) {
          reasons.push(
            `${headerFor("ownerEmail")}: "${typedEmail}" is ${roleInWords(login.role)} in your company, not an ` +
              `owner. A spreadsheet will not change what somebody signs in as.`,
          );
        } else {
          reasons.push(
            `${headerFor("ownerEmail")}: ${resolved.reason} An owner has to be added on the owners screen ` +
              `before a unit can be given to them - this file cannot create a login.`,
          );
        }
      }
    }

    // ---- the date itself
    const startDate = typedDate ? startOfUtcDay(typedDate) : null;
    if (startDate && startDate.getTime() > today.getTime()) {
      reasons.push(
        `${headerFor("startDate")} is ${dayInWords(startDate)}, which has not happened yet. A unit cannot ` +
          `already be owned from a day in the future.`,
      );
    }

    // ---- create-only: the unit must have nobody against it
    const active = unit ? (activeOf.get(unit.id) ?? []) : [];
    if (unit && active.length) {
      const held = active.map((o) => nameOfOwner.get(o.ownerId) ?? "somebody").join(" and ");
      reasons.push(
        `${unit.name} already belongs to ${held} on the system, since ` +
          `${dayInWords(active[0].startDate)}. This file only records units that have nobody against ` +
          `them, so this row was not used - nothing about that ownership was changed. A change of owner is ` +
          `a sale, and it is made on the unit's own screen.`,
      );
    }

    /*
     * TWO OWNERSHIPS MAY NOT COVER ONE DAY. What this row would write is [startDate, no end), so
     * any recorded period that INTERSECTS it is a clash. A period [s, e) intersects it when e is
     * null, or when e is after startDate - and a period of no length at all (e equal to s, which
     * `openOwnership` itself writes when it closes an ownership on its own start date) covers no day
     * and so cannot clash with anything.
     *
     * This replaces three OR'd conditions that a review took apart: they flagged a zero-length
     * record as a clash, and they gave every clash the same words - including "use a date on or
     * after the day that ownership ended" to somebody whose clash is an owner recorded LATER, which
     * is advice they cannot act on. The two cases now say different things, because the person has
     * to do two different things.
     */
    if (unit && startDate && !active.length) {
      const clash = (historyOf.get(unit.id) ?? []).find(
        (o) =>
          o.endDate === null ||
          (o.endDate.getTime() > o.startDate.getTime() && o.endDate.getTime() > startDate.getTime()),
      );
      if (clash && clash.startDate.getTime() <= startDate.getTime()) {
        reasons.push(
          `An earlier owner of ${unit.name} held it from ${dayInWords(clash.startDate)} ` +
            `${clash.endDate ? `to ${dayInWords(clash.endDate)}` : "with no end recorded"}, so they still held ` +
            `it on ${dayInWords(startDate)}. Two owners cannot hold one unit on the same day. Use a date on ` +
            `or after the day that ownership ended.`,
        );
      } else if (clash) {
        reasons.push(
          `${unit.name} has an owner recorded from ${dayInWords(clash.startDate)}, which is after ` +
            `${dayInWords(startDate)}. This file records an owner with no end date, so it cannot record one ` +
            `who came before an owner you already have. Record this one on the unit's own screen, where the ` +
            `day it ended can be set.`,
        );
      }
    }

    // ---- the same unit twice in one file
    if (unit) {
      const firstRow = claimedInFile.get(unit.id);
      if (firstRow !== undefined) {
        reasons.push(`Row ${firstRow} of this file is the same unit. One unit, one owner - keep one of them.`);
      } else {
        claimedInFile.set(unit.id, row.rowNumber);
      }
    }

    /*
     * The form's own schema, so a sheet cannot set what the form would refuse. It is the assignment
     * form's (`PUT /units/:unitId/assignment`), asked the same question the form is asked: this
     * owner, from this date.
     *
     * WHAT THIS BUYS AND WHAT IT DOES NOT, because a review was right to call the first draft of
     * this comment overblown. `unitAssignmentUpsertSchema` today is `ownerId` non-empty and an
     * optional coercible date, so for a row that has both it CANNOT fail: nothing is caught here
     * now. What it buys is the next rule. The day somebody adds one to the assignment form - a date
     * not before the unit existed, an owner who must be active - the import gets it in the same
     * breath instead of drifting a release behind, which is the whole reason this engine refuses to
     * keep its own copy of the rules. The test below pins that it is consulted, so the wire cannot
     * be cut quietly.
     */
    if (ownerId && startDate) {
      const parsed = unitAssignmentUpsertSchema.safeParse({ ownerId, startDate });
      if (!parsed.success) {
        const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
        for (const [field, messages] of Object.entries(fieldErrors)) {
          for (const message of messages ?? []) reasons.push(`${headerFor(field)}: ${message}`);
        }
      }
    }

    const create =
      reasons.length === 0 && unit && ownerId && startDate
        ? { unitId: unit.id, unitNumber: unit.name, ownerId, ownerEmail: typedEmail, startDate }
        : null;

    return { rowNumber: row.rowNumber, cells: row.cells, reasons, create };
  });

  return {
    rows,
    willCreate: rows.filter((r) => r.create !== null).length,
    rejected: rows.filter((r) => r.reasons.length > 0).length,
  };
}

/**
 * Record every planned owner, in ONE transaction, so a file lands whole or not at all.
 *
 * Through `createOwnershipRecord`, which is the path the assignment form takes: it calls core's
 * `openOwnership` - the ONLY code allowed to write an Ownership, pinned by
 * `src/areas/core/ownership-single-writer.test.ts` - which writes the Unit History (ADR-012) and
 * notifies the observers so pm's Management Mandate follows in the same transaction (ADR-025), and
 * then refreshes the Occupancy cache through its own single writer. Everything this import does not
 * know about a unit's owner happens because it did not try to do it itself.
 */
export class UnitOwnerTakenError extends Error {
  readonly code = "UNIT_OWNER_TAKEN";
  constructor(readonly unitNumber: string) {
    super(
      `${unitNumber} was given an owner while this file was being checked. Nothing was created. ` +
        `Download the file again and upload it once more.`,
    );
    this.name = "UnitOwnerTakenError";
  }
}

export async function createPlannedOwnerships(
  companyId: string,
  plan: OwnershipImportPlan,
): Promise<{ id: string; name: string; rowNumber: number }[]> {
  const creatable = plan.rows.filter(
    (r): r is PlannedOwnershipRow & { create: NonNullable<PlannedOwnershipRow["create"]> } => r.create !== null,
  );
  if (creatable.length === 0) return [];

  return prisma.$transaction(async (tx) => {
    const made: { id: string; name: string; rowNumber: number }[] = [];
    for (const row of creatable) {
      const { unitId, unitNumber, ownerId, ownerEmail, startDate } = row.create;
      /*
       * THE CHECK THAT HAS TO BE IN HERE, not only in the plan. A review found that create-only was
       * a read taken BEFORE the transaction opened: `openOwnership` ends every active Ownership of
       * the unit at this row's start date and closes its Management Mandate with it (ADR-025), so an
       * ownership recorded between the plan and the commit - a clerk pressing Assign, a second
       * upload of the same file - would have been ended by a file that had already decided there was
       * nobody there. Milliseconds wide, and a change of owner with money consequences.
       *
       * Throwing rolls the whole transaction back, so nothing lands, which is the invariant that
       * matters. The engine's handler answers that as a 500 saying nothing was created: true, and
       * less useful than a 422. Turning a named refusal from a commit into a 422 is a change to the
       * shared controller, and it should be made when a second sheet needs it rather than bent
       * around this one.
       */
      const taken = await tx.ownership.findFirst({
        where: { unitId, companyId, isDeleted: false, isActive: true },
        select: { id: true },
      });
      if (taken) throw new UnitOwnerTakenError(unitNumber);

      const created = await createOwnershipRecord({ unitId, companyId, ownerId, startDate }, tx);
      made.push({ id: created.id, name: `${unitNumber} - ${ownerEmail}`, rowNumber: row.rowNumber });
    }
    return made;
  });
}
