import type { AssocBuildingAttachment, AssocCommitteeOffice, AssocSharedPartKind, AssocVotingRule, BuildingOwnerOrigin, PeriodApportionment, Prisma } from "@prisma/client";
import { ObjectId } from "mongodb";
import { assertBuilding, attachBuildingRole, BuildingNotFoundError, detachBuildingRole, unitsOfBuilding } from "@/business/core/building-role.service";
import { assertMayAttach, assertMayDetach, BuildingRoleRuleError, OPEN_SLOT, openPeriod, toUtcDayKey } from "@/business/core/building-roles";
import { assertCompanyAdmin, assertOwnerGiven, type BuildingOwnerActor } from "@/business/core/building-owner";
import { assertOwnerPerson } from "@/business/core/building-owner.service";
import { changeMembership, createAssociation, type QuotaBasisRequest } from "@/business/assoc/association.service";
import { ownerLevyBalances } from "@/business/assoc/levy-payments.service";
import type { QuotaInput } from "@/business/assoc/quota-rules";
import { isModuleUsable } from "@/middlewares/module-switch";
import { AppError } from "@/utils/errors";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

/**
 * assoc's building attachment (Brief 16 item 4; BRIEF-16-contracts.md section 2, ruling D1).
 * `AssocBuildingAttachment` (`assoc_building_attachments`) says "this Building is run by this
 * Association from effectiveFrom to effectiveTo", with the Association's founding facts for it:
 * founding date, bylaws (date and the core Document, ADR-014), voting rule and quorum. The ONLY
 * writer of the table and of its two child tables, `AssocSharedPart` and `AssocCommitteeMember`
 * (src/business/assoc/building-attachment-single-writer.test.ts fails the build otherwise).
 *
 * This file holds the table access for the PERIOD ROW only:
 *   - which Units are members is the per-unit role table (`AssocUnit`). Attaching and detaching the
 *     Units is the bulk action built on top of this file, through `changeMembership`
 *     (association.service.ts), the only writer of AssocUnit and of the quotas;
 *   - shared parts and committee members are written by the functions the bulk action adds here.
 *
 * One Association at a time per Building: the periods the core rules see are every row of the
 * Building, in ANY Association, as `changeMembership` does for a Unit. The database holds it too
 * (ledger review F1): `openSlot` under a unique index on (companyId, buildingId, openSlot), with no
 * associationId in it (core building-roles.ts, `OPEN_SLOT`). The period row is the FIRST write of the
 * tick, before the Association and the memberships, so a tick the index refuses has created neither.
 *
 * Rows are never deleted: ending sets `effectiveTo` once, and attaching again is a new row. The rules
 * (one open period per Building, no overlap, UTC day keys) are the core building-attachment
 * service's, shared with pm and sales. No Unit Event is written here. Callers pass a transaction.
 *
 * THE BULK ACTIONS (Brief 16 item 4, BRIEF-16-contracts.md 3.2): `attachAssocBuilding`,
 * `updateAssocBuildingAttachment`, `changeSharedParts`, `changeCommittee`, `endAssocBuilding`. The truth
 * is held per Unit: which Units are in the Association is always `AssocUnit`, written ONLY through the
 * existing `changeMembership` / `createAssociation` (association.service.ts). THE RULE: through this path an
 * Association can never claim a Unit that is not in this Building (`UNIT_NOT_IN_BUILDING`, checked before
 * anything is written). Each write function checks that the Module is usable for writing (the route's gate
 * is not the only one: a job or an import calls these too), and every refusal carries a `code`.
 *
 * An EXISTING Association attached to a Building: `changeMembership` rewrites the WHOLE quota schedule, which
 * must cover exactly the Association's attached Units. So an Association that already holds Units in another
 * Building cannot be attached here (`ASSOCIATION_HAS_OTHER_UNITS`): its schedule could not be written
 * correctly from this Building's quotas alone. One that holds only Units of this Building may be, and then
 * `quotas` must cover all of them (the Units already attached are not attached again).
 * Ending: the Units are detached through `changeMembership` with `closing: true`, the one case where it
 * leaves no schedule (it refuses that otherwise: a schedule needs a Unit).
 *
 * THE HEAD OWNER (the owner's ruling of 23 November 2026, 17:00 section 2: "a building registered
 * through the association door must capture its owner like every other door"). The period row
 * carries `ownerPersonId`, a core Person, and it is REQUIRED to open one - here and not only on the
 * form. The rules and the sentences are core's (building-owner.ts, building-owner.service.ts), the
 * same ones Property Management and sales refuse with, so the three doors refuse alike; nothing
 * about the owner is decided in this file. Undated (BUILDINGS-AND-OWNERS section 10.4): no Levy, no
 * quota and no vote is computed from it.
 */

type Db = Prisma.TransactionClient;

/** A refusal with a stable code (and, where useful, the facts behind it in `details`). */
export class BuildingAttachmentError extends AppError {
  constructor(
    readonly code: string,
    message: string,
    statusCode = 409,
    readonly details?: unknown,
  ) {
    super(message, statusCode);
    this.name = "BuildingAttachmentError";
  }
}

export type BuildingAttachmentDeps = {
  /** Default: the Company's Current Use of assoc allows writing (platform entitlements, layers 0 and 1). */
  isModuleOn?: (companyId: string) => Promise<boolean> | boolean;
};

async function assertAssocWritable(companyId: string, deps: BuildingAttachmentDeps) {
  const on = await (deps.isModuleOn ?? ((c: string) => isModuleUsable("assoc", c, "write")))(companyId);
  if (!on) throw new BuildingAttachmentError("MODULE_DISABLED", "This needs the Association Management module.", 403);
}

/** An open effective-dated row: effectiveTo null or never written (the MongoDB note in association.service.ts). */
const OPEN = { OR: nullOrUnsetArms("effectiveTo", ["AssocUnit", "AssocSharedPart", "AssocCommitteeMember"]) };
const KIND = "ASSOC_BUILDING_ATTACHMENT" as const;
const day = (d: Date) => toUtcDayKey(d);
const dayOrNull = (d: Date | null | undefined) => (d ? day(d) : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export type OpenAssocBuildingAttachment = {
  companyId: string;
  buildingId: string;
  associationId: string;
  effectiveFrom: Date;
  foundedOn?: Date | null;
  bylawsDatedOn?: Date | null;
  /** A core Document id. */
  bylawsDocumentId?: string | null;
  votingRule: AssocVotingRule;
  /** Basis points: 10000 = 100%. */
  quorumBasisPoints?: number | null;
  byUserId?: string | null;
  /**
   * THE HEAD OWNER, AND IT IS REQUIRED (the owner's ruling of 23 November 2026, 17:00 section 2; the
   * field itself is the ruling of 18 November 2026, 21:10 section 5 - one owner record, and the KIND
   * IS THE ATTACHMENT, so the same Person is a building's owner under Property Management, its
   * seller in sales and its head owner here). Required in the SERVICE and not only on the form,
   * because a job or an import never passes a request schema. The core Person the form chose, or the
   * Company's own Person when "This company owns it" was clicked (the controller resolves that click
   * to an id before the transaction opens).
   */
  ownerPersonId: string;
  /** Who is recording it: the Company's administrator, checked again by the core rule. */
  actor: BuildingOwnerActor;
};
export type CloseAssocBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };

/**
 * The head owner is given, the caller is this Company's administrator, and the Person is this
 * Company's and live. Core's own three checks, in core's words for this door ("head owner"), run by
 * BOTH writers below: the tick, so a tick naming nobody is refused before it has written anything,
 * and the period row's own writer, so no caller can reach the create without them. The caller has
 * already checked the Building (`assertBuilding`), so a call naming another Company's building still
 * answers `BuildingNotFoundError` first, as it did before this field existed (ADR-018).
 */
async function assertHeadOwner(db: Db, args: { companyId: string; ownerPersonId: string; actor: BuildingOwnerActor }) {
  assertOwnerGiven("ASSOC_BUILDING_ATTACHMENT", { ownerPersonId: args.ownerPersonId });
  assertCompanyAdmin(args.actor, args.companyId, "ASSOC_BUILDING_ATTACHMENT");
  await assertOwnerPerson(db, args.companyId, "ASSOC_BUILDING_ATTACHMENT", args.ownerPersonId);
}

/** Every period of the Building in ANY Association, closed ones included, oldest first. */
export const listAssocBuildingAttachmentPeriods = (db: Db, companyId: string, buildingId: string) =>
  db.assocBuildingAttachment.findMany({ where: { companyId, buildingId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });

export async function openAssocBuildingAttachment(db: Db, args: OpenAssocBuildingAttachment) {
  await assertBuilding(db, args.companyId, args.buildingId);
  await assertHeadOwner(db, args);
  return attachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "ASSOC_BUILDING_ATTACHMENT", effectiveFrom: args.effectiveFrom }, {
    periods: () => listAssocBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    create: (effectiveFrom) =>
      db.assocBuildingAttachment.create({
        data: {
          companyId: args.companyId,
          associationId: args.associationId,
          buildingId: args.buildingId,
          effectiveFrom,
          effectiveTo: null,
          openSlot: OPEN_SLOT,
          foundedOn: args.foundedOn ?? null,
          bylawsDatedOn: args.bylawsDatedOn ?? null,
          bylawsDocumentId: args.bylawsDocumentId ?? null,
          votingRule: args.votingRule,
          quorumBasisPoints: args.quorumBasisPoints ?? null,
          ownerPersonId: args.ownerPersonId,
          // Somebody was asked and answered. The constant is honest HERE, as it is in sales and unlike
          // on the pm period row: this function cannot reach this line without a head owner (the
          // refusals are at its top and the id is written on this same row), so RECORDED with nothing
          // behind it is unreachable. A row written before 23 November 2026 keeps NOT_ASKED.
          ownerOrigin: "RECORDED",
          attachedById: args.byUserId ?? null,
          detachedById: null,
        },
      }),
  });
}

export async function closeAssocBuildingAttachment(db: Db, args: CloseAssocBuildingAttachment) {
  return detachBuildingRole(db, { companyId: args.companyId, buildingId: args.buildingId, kind: "ASSOC_BUILDING_ATTACHMENT", effectiveTo: args.effectiveTo }, {
    periods: () => listAssocBuildingAttachmentPeriods(db, args.companyId, args.buildingId),
    // The slot is freed in the write that ends the period: a closed row holds its own id (ledger review F1).
    close: (id, effectiveTo) => db.assocBuildingAttachment.update({ where: { id }, data: { effectiveTo, openSlot: id, detachedById: args.byUserId ?? null } }),
  });
}

// ------------------------------------------------------------------ helpers

async function unitNumbersOf(db: Db, companyId: string, unitIds: string[]): Promise<(id: string) => string> {
  if (!unitIds.length) return (id) => id;
  const rows = await db.unit.findMany({ where: { id: { in: unitIds }, companyId }, select: { id: true, unitNumber: true } });
  const numbers = new Map(rows.map((u) => [u.id, u.unitNumber]));
  return (id) => numbers.get(id) ?? id;
}

/** The Building's open period, or the core refusal (NOT_ATTACHED / ALREADY_DETACHED). */
async function openRowOf(db: Db, companyId: string, buildingId: string): Promise<AssocBuildingAttachment> {
  const periods = await listAssocBuildingAttachmentPeriods(db, companyId, buildingId);
  const open = openPeriod(periods);
  if (open) return open;
  throw new BuildingRoleRuleError(
    periods.length ? "ALREADY_DETACHED" : "NOT_ATTACHED",
    periods.length ? "This building's period in Association Management has already ended." : "This building is not in Association Management.",
  );
}

async function assertLivePersons(db: Db, companyId: string, personIds: string[]) {
  const ids = [...new Set(personIds)];
  if (!ids.length) return;
  const rows = await db.person.findMany({ where: { id: { in: ids }, companyId, isDeleted: false }, select: { id: true, isCompanySelf: true } });
  const found = new Set(rows.map((p) => p.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) throw new BuildingAttachmentError("COMMITTEE_PERSON_NOT_FOUND", "A committee member must be a Person of your company.", 400, { personIds: missing });
  // brief 16 P3-A (ledger review F3): the Company's own Person sits on no committee.
  const company = rows.filter((p) => p.isCompanySelf === true).map((p) => p.id);
  if (company.length) throw new BuildingAttachmentError("COMMITTEE_PERSON_IS_COMPANY", "The company itself cannot be a committee member.", 400, { personIds: company });
}

async function assertBylawsDocument(db: Db, companyId: string, documentId: string | null | undefined) {
  if (!documentId) return;
  const doc = await db.document.findFirst({ where: { id: documentId, companyId, isDeleted: false }, select: { id: true } });
  if (!doc) throw new BuildingAttachmentError("BYLAWS_DOCUMENT_NOT_FOUND", "The bylaws document was not found in your company.", 400, { documentId });
}

function assertTerm(from: Date, to: Date | null, what: string) {
  if (to && to.getTime() < from.getTime()) throw new BuildingAttachmentError("END_BEFORE_START", `${what} cannot end before it begins.`, 400);
}

function assertQuorum(q: number | null | undefined) {
  if (q != null && (!Number.isInteger(q) || q < 1 || q > 10_000)) throw new BuildingAttachmentError("INVALID_QUORUM", "The quorum must be between 0.01% and 100%.", 400);
}

export type SharedPartInput = { kind: AssocSharedPartKind; name: string; note?: string | null; effectiveFrom?: Date; effectiveTo?: Date | null };
export type CommitteeInput = { personId: string; office: AssocCommitteeOffice; effectiveFrom?: Date; effectiveTo?: Date | null };

async function writeSharedParts(db: Db, a: { companyId: string; buildingId: string; attachment: AssocBuildingAttachment; byUserId?: string | null }, items: SharedPartInput[]) {
  for (const it of items) {
    const name = it.name?.trim();
    if (!name) throw new BuildingAttachmentError("SHARED_PART_NAME_REQUIRED", "A shared part needs a name.", 400);
    const from = day(it.effectiveFrom ?? a.attachment.effectiveFrom);
    const to = dayOrNull(it.effectiveTo);
    assertTerm(from, to, `The shared part ${name}`);
    await db.assocSharedPart.create({
      data: {
        companyId: a.companyId,
        attachmentId: a.attachment.id,
        associationId: a.attachment.associationId,
        buildingId: a.buildingId,
        kind: it.kind,
        name,
        note: it.note?.trim() || null,
        effectiveFrom: from,
        effectiveTo: to,
        attachedById: a.byUserId ?? null,
        detachedById: null,
      },
    });
  }
}

async function writeCommittee(db: Db, a: { companyId: string; attachment: AssocBuildingAttachment; byUserId?: string | null }, items: CommitteeInput[]) {
  for (const it of items) {
    const from = day(it.effectiveFrom ?? a.attachment.effectiveFrom);
    const to = dayOrNull(it.effectiveTo);
    assertTerm(from, to, "A term of office");
    await db.assocCommitteeMember.create({
      data: {
        companyId: a.companyId,
        attachmentId: a.attachment.id,
        associationId: a.attachment.associationId,
        personId: it.personId,
        office: it.office,
        effectiveFrom: from,
        effectiveTo: to,
        attachedById: a.byUserId ?? null,
        detachedById: null,
      },
    });
  }
}

// ------------------------------------------------------------------ attach (the tick)

export type AttachAssocBuilding = {
  companyId: string;
  buildingId: string;
  effectiveFrom: Date;
  /** An existing Association, or: */
  associationId?: string | null;
  /** ... a new one (name defaults to the Building's name; its Property is the Building's). */
  association?: { name?: string; periodApportionment?: PeriodApportionment };
  foundedOn?: Date | null;
  bylawsDatedOn?: Date | null;
  bylawsDocumentId?: string | null;
  votingRule: AssocVotingRule;
  quorumBasisPoints?: number | null;
  sharedParts?: SharedPartInput[];
  committee?: CommitteeInput[];
  /** The complete quota schedule: every Unit named must be a live Unit of THIS Building. */
  quotas: QuotaInput[];
  /** The quota tool, stage one: the same schedule by its basis, computed by `changeMembership` (then `quotas` is empty). */
  quotaBasis?: QuotaBasisRequest | null;
  byUserId?: string | null;
  /** The head owner: REQUIRED, as on the period row (`OpenAssocBuildingAttachment`). */
  ownerPersonId: string;
  /** Who is recording it: the Company's administrator. */
  actor: BuildingOwnerActor;
};

/**
 * The tick: one transaction (the caller's). Opens the period row FIRST (ledger review F1: the index on
 * the open slot of the Building refuses a second tick there), creates the Association when none is
 * given, writes the shared parts and the committee, and attaches the Units named in `quotas` through
 * `changeMembership`. Refuses, before writing anything: `OWNER_REQUIRED`, `NOT_COMPANY_ADMIN` and
 * `OWNER_NOT_FOUND` (the head owner, core's refusals), `ALREADY_ATTACHED`, `BUILDING_HAS_NO_UNITS`,
 * `UNIT_NOT_IN_BUILDING`, `COMMITTEE_PERSON_NOT_FOUND`, `ASSOCIATION_HAS_OTHER_UNITS`; and, from
 * `changeMembership`, a quota schedule that does not cover the Units or sum to 100%.
 */
export async function attachAssocBuilding(db: Db, input: AttachAssocBuilding, deps: BuildingAttachmentDeps = {}) {
  const { companyId, buildingId } = input;
  await assertAssocWritable(companyId, deps);
  const building = await assertBuilding(db, companyId, buildingId);
  // The head owner, straight after the Building and before any other question is asked of the tick:
  // a form that named nobody is told so first, not after its quotas have been put right.
  await assertHeadOwner(db, input);
  const from = day(input.effectiveFrom);
  if (input.associationId && input.association) throw new BuildingAttachmentError("ASSOCIATION_AND_NEW_GIVEN", "Name an existing Association or describe a new one, not both.", 400);
  assertQuorum(input.quorumBasisPoints);
  assertMayAttach(KIND, await listAssocBuildingAttachmentPeriods(db, companyId, buildingId), from);

  // THE RULE: every Unit the Association would claim is a live Unit of this Building.
  const quotaUnitIds = [...new Set(input.quotaBasis ? input.quotaBasis.units.map((u) => u.unitId) : input.quotas.map((q) => q.unitId))];
  const inBuilding = await unitsOfBuilding(db, companyId, buildingId);
  if (!quotaUnitIds.length) {
    throw new BuildingAttachmentError(
      "BUILDING_HAS_NO_UNITS",
      inBuilding.length ? "Name at least one Unit of the Building with its quota." : "This Building has no Units yet. Add its Units first.",
      409,
      { buildingUnitCount: inBuilding.length },
    );
  }
  const allowed = new Set(inBuilding.map((u) => u.id));
  const foreign = quotaUnitIds.filter((id) => !allowed.has(id));
  if (foreign.length) {
    const label = await unitNumbersOf(db, companyId, foreign);
    throw new BuildingAttachmentError(
      "UNIT_NOT_IN_BUILDING",
      `Unit(s) ${foreign.map(label).join(", ")} are not in ${building.name}. An Association can only take Units of the Building it is attached to.`,
      409,
      { units: foreign.map((id) => ({ unitId: id, unitNumber: label(id) })) },
    );
  }
  const committee = input.committee ?? [];
  await assertLivePersons(db, companyId, committee.map((c) => c.personId));
  await assertBylawsDocument(db, companyId, input.bylawsDocumentId);

  // An existing Association is checked, or the id of a new one is chosen, before anything is written.
  let associationId: string;
  let toAttach: string[] | null = null; // null: createAssociation attaches the Units itself
  if (input.associationId) {
    const a = await db.association.findFirst({ where: { id: input.associationId, companyId, isDeleted: false }, select: { id: true } });
    if (!a) throw new BuildingAttachmentError("ASSOCIATION_NOT_FOUND", "Association not found", 404);
    associationId = a.id;
    const open = await db.assocUnit.findMany({ where: { companyId, associationId, ...OPEN }, select: { unitId: true } });
    const elsewhere = open.map((r) => r.unitId).filter((id) => !allowed.has(id));
    if (elsewhere.length) {
      const label = await unitNumbersOf(db, companyId, elsewhere);
      throw new BuildingAttachmentError(
        "ASSOCIATION_HAS_OTHER_UNITS",
        `This Association already holds Unit(s) ${elsewhere.map(label).join(", ")} outside ${building.name}, so it cannot be attached to this Building here.`,
        409,
        { units: elsewhere.map((id) => ({ unitId: id, unitNumber: label(id) })) },
      );
    }
    const already = new Set(open.map((r) => r.unitId));
    toAttach = quotaUnitIds.filter((id) => !already.has(id));
  } else {
    // The id of the new Association, chosen here so the period row can name it and be written first.
    associationId = new ObjectId().toHexString();
  }

  // THE FIRST WRITE (ledger review F1): the period row, under the unique index on the open slot of
  // the Building. Two ticks at once both pass the reads above; the index refuses the second one HERE
  // (`ALREADY_ATTACHED`), before it has created an Association or attached a Unit.
  const attachment = await openAssocBuildingAttachment(db, {
    companyId,
    buildingId,
    associationId,
    effectiveFrom: from,
    foundedOn: dayOrNull(input.foundedOn),
    bylawsDatedOn: dayOrNull(input.bylawsDatedOn),
    bylawsDocumentId: input.bylawsDocumentId,
    votingRule: input.votingRule,
    quorumBasisPoints: input.quorumBasisPoints,
    byUserId: input.byUserId,
    ownerPersonId: input.ownerPersonId,
    actor: input.actor,
  });
  if (!input.associationId) {
    await createAssociation(db, {
      id: associationId,
      companyId,
      name: input.association?.name?.trim() || building.name,
      propertyId: building.propertyId,
      periodApportionment: input.association?.periodApportionment,
      effectiveFrom: from,
      quotas: input.quotas,
      quotaBasis: input.quotaBasis,
      byUserId: input.byUserId,
    });
  }
  await writeSharedParts(db, { companyId, buildingId, attachment, byUserId: input.byUserId }, input.sharedParts ?? []);
  await writeCommittee(db, { companyId, attachment, byUserId: input.byUserId }, committee);
  if (toAttach) await changeMembership(db, { companyId, associationId, effectiveFrom: from, attach: toAttach, quotas: input.quotas, quotaBasis: input.quotaBasis, byUserId: input.byUserId });
  return { attachmentId: attachment.id, associationId, createdAssociation: !input.associationId };
}

// ------------------------------------------------------------------ update, shared parts, committee

export type UpdateAssocBuildingAttachment = {
  companyId: string;
  buildingId: string;
  foundedOn?: Date | null;
  bylawsDatedOn?: Date | null;
  bylawsDocumentId?: string | null;
  votingRule?: AssocVotingRule;
  quorumBasisPoints?: number | null;
};

/** Amends the descriptive facts of the OPEN period (never its Building, Association or dates). */
export async function updateAssocBuildingAttachment(db: Db, input: UpdateAssocBuildingAttachment, deps: BuildingAttachmentDeps = {}) {
  await assertAssocWritable(input.companyId, deps);
  await assertBuilding(db, input.companyId, input.buildingId);
  const open = await openRowOf(db, input.companyId, input.buildingId);
  const patch: Prisma.AssocBuildingAttachmentUncheckedUpdateInput = {};
  if (input.foundedOn !== undefined) patch.foundedOn = dayOrNull(input.foundedOn);
  if (input.bylawsDatedOn !== undefined) patch.bylawsDatedOn = dayOrNull(input.bylawsDatedOn);
  if (input.bylawsDocumentId !== undefined) {
    await assertBylawsDocument(db, input.companyId, input.bylawsDocumentId);
    patch.bylawsDocumentId = input.bylawsDocumentId;
  }
  if (input.votingRule !== undefined) patch.votingRule = input.votingRule;
  if (input.quorumBasisPoints !== undefined) {
    assertQuorum(input.quorumBasisPoints);
    patch.quorumBasisPoints = input.quorumBasisPoints;
  }
  if (!Object.keys(patch).length) return open;
  return db.assocBuildingAttachment.update({ where: { id: open.id }, data: { ...patch } });
}

type EndInput = { id: string; effectiveTo: Date };

/** Adds shared parts to, and ends shared parts of, the OPEN period. Rows are ended by date, never edited or deleted. */
export async function changeSharedParts(
  db: Db,
  input: { companyId: string; buildingId: string; add?: SharedPartInput[]; end?: EndInput[]; byUserId?: string | null },
  deps: BuildingAttachmentDeps = {},
) {
  const { companyId, buildingId } = input;
  await assertAssocWritable(companyId, deps);
  await assertBuilding(db, companyId, buildingId);
  const attachment = await openRowOf(db, companyId, buildingId);
  const ends = input.end ?? [];
  const ids = ends.map((e) => e.id);
  if (new Set(ids).size !== ids.length) throw new BuildingAttachmentError("DUPLICATE_ROW", "A shared part is named twice.", 400);
  const rows = ids.length ? await db.assocSharedPart.findMany({ where: { id: { in: ids }, companyId, attachmentId: attachment.id } }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new BuildingAttachmentError("SHARED_PART_NOT_FOUND", "A shared part to end was not found on this Building's attachment.", 404, { ids: missing });
  const done = rows.filter((r) => r.effectiveTo != null);
  if (done.length) throw new BuildingAttachmentError("SHARED_PART_ALREADY_ENDED", "A shared part is already ended.", 409, { ids: done.map((r) => r.id) });
  for (const e of ends) assertTerm(byId.get(e.id)!.effectiveFrom, day(e.effectiveTo), `The shared part ${byId.get(e.id)!.name}`);
  await writeSharedParts(db, { companyId, buildingId, attachment, byUserId: input.byUserId }, input.add ?? []);
  for (const e of ends) {
    await db.assocSharedPart.update({ where: { id: e.id }, data: { effectiveTo: day(e.effectiveTo), detachedById: input.byUserId ?? null } });
  }
  return attachment;
}

/** Adds committee terms to, and ends committee terms of, the OPEN period. */
export async function changeCommittee(
  db: Db,
  input: { companyId: string; buildingId: string; add?: CommitteeInput[]; end?: EndInput[]; byUserId?: string | null },
  deps: BuildingAttachmentDeps = {},
) {
  const { companyId, buildingId } = input;
  await assertAssocWritable(companyId, deps);
  await assertBuilding(db, companyId, buildingId);
  const attachment = await openRowOf(db, companyId, buildingId);
  const add = input.add ?? [];
  await assertLivePersons(db, companyId, add.map((c) => c.personId));
  const ends = input.end ?? [];
  const ids = ends.map((e) => e.id);
  if (new Set(ids).size !== ids.length) throw new BuildingAttachmentError("DUPLICATE_ROW", "A committee term is named twice.", 400);
  const rows = ids.length ? await db.assocCommitteeMember.findMany({ where: { id: { in: ids }, companyId, attachmentId: attachment.id } }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new BuildingAttachmentError("COMMITTEE_MEMBER_NOT_FOUND", "A committee term to end was not found on this Building's attachment.", 404, { ids: missing });
  const done = rows.filter((r) => r.effectiveTo != null);
  if (done.length) throw new BuildingAttachmentError("COMMITTEE_MEMBER_ALREADY_ENDED", "A committee term is already ended.", 409, { ids: done.map((r) => r.id) });
  for (const e of ends) assertTerm(byId.get(e.id)!.effectiveFrom, day(e.effectiveTo), "A term of office");
  await writeCommittee(db, { companyId, attachment, byUserId: input.byUserId }, add);
  for (const e of ends) {
    await db.assocCommitteeMember.update({ where: { id: e.id }, data: { effectiveTo: day(e.effectiveTo), detachedById: input.byUserId ?? null } });
  }
  return attachment;
}

// ------------------------------------------------------------------ end

/**
 * Ends the Building's period. Refused (`BUILDING_HAS_OPEN_LEVIES`, 409, with `details`) while the
 * Association has an unpaid Levy for a Unit of this Building, a levy run still ISSUING, or a latest
 * reconciliation that does not match; and (`ASSOCIATION_HAS_OTHER_UNITS`) while it holds Units elsewhere,
 * whose quota schedule this call could not write. Otherwise detaches the Building's Units through
 * `changeMembership` and closes the period and its open children. Nothing is deleted.
 */
export async function endAssocBuilding(db: Db, input: { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null }, deps: BuildingAttachmentDeps = {}) {
  const { companyId, buildingId } = input;
  await assertAssocWritable(companyId, deps);
  const building = await assertBuilding(db, companyId, buildingId);
  const to = day(input.effectiveTo);
  const open = assertMayDetach(KIND, await listAssocBuildingAttachmentPeriods(db, companyId, buildingId), to);
  const associationId = open.associationId;

  const buildingUnits = await db.unit.findMany({ where: { companyId, buildingId }, select: { id: true, unitNumber: true } });
  const inBuilding = new Map(buildingUnits.map((u) => [u.id, u.unitNumber]));

  // Money first: nothing about a Building's Levies is ended under it.
  const balances = await ownerLevyBalances(db, { companyId, associationId });
  const unpaid = balances.filter((b) => b.remainingMinor > 0 && inBuilding.has(b.levy.unitId));
  const running = await db.levyRun.findMany({ where: { companyId, associationId, status: "ISSUING" }, select: { id: true, periodStart: true } });
  const latest = await db.assocReconciliation.findFirst({
    where: { companyId, associationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, status: true, periodEnd: true },
  });
  const unmatched = latest && latest.status !== "MATCHED" ? latest : null;
  if (unpaid.length || running.length || unmatched) {
    const why: string[] = [];
    if (unpaid.length) why.push(`${unpaid.length} unpaid levy(ies) on Units of ${building.name}`);
    if (running.length) why.push(`${running.length} levy run(s) still being issued`);
    if (unmatched) why.push("the latest reconciliation does not match");
    throw new BuildingAttachmentError("BUILDING_HAS_OPEN_LEVIES", `${building.name} cannot leave the Association yet: ${why.join("; ")}.`, 409, {
      unpaidLevies: unpaid.map((b) => ({
        levyId: b.levy.id,
        levyNumber: b.levy.levyNumber,
        unitId: b.levy.unitId,
        unitNumber: inBuilding.get(b.levy.unitId) ?? null,
        remainingMinor: b.remainingMinor,
      })),
      levyRunsInProgress: running.map((r) => ({ id: r.id, periodStart: iso(r.periodStart) })),
      reconciliation: unmatched ? { id: unmatched.id, status: unmatched.status, periodEnd: iso(unmatched.periodEnd) } : null,
    });
  }

  const attached = await db.assocUnit.findMany({ where: { companyId, associationId, ...OPEN }, select: { unitId: true } });
  const mine = attached.map((r) => r.unitId).filter((id) => inBuilding.has(id));
  const elsewhere = attached.map((r) => r.unitId).filter((id) => !inBuilding.has(id));
  if (elsewhere.length) {
    const label = await unitNumbersOf(db, companyId, elsewhere);
    throw new BuildingAttachmentError("ASSOCIATION_HAS_OTHER_UNITS", `The Association also holds Unit(s) ${elsewhere.map(label).join(", ")} outside ${building.name}. Move those first.`, 409, {
      units: elsewhere.map((id) => ({ unitId: id, unitNumber: label(id) })),
    });
  }
  if (mine.length) await changeMembership(db, { companyId, associationId, effectiveFrom: to, detach: mine, quotas: [], closing: true, byUserId: input.byUserId });

  for (const p of await db.assocSharedPart.findMany({ where: { companyId, attachmentId: open.id, ...OPEN } })) {
    await db.assocSharedPart.update({ where: { id: p.id }, data: { effectiveTo: p.effectiveFrom.getTime() > to.getTime() ? p.effectiveFrom : to, detachedById: input.byUserId ?? null } });
  }
  for (const m of await db.assocCommitteeMember.findMany({ where: { companyId, attachmentId: open.id, ...OPEN } })) {
    await db.assocCommitteeMember.update({ where: { id: m.id }, data: { effectiveTo: m.effectiveFrom.getTime() > to.getTime() ? m.effectiveFrom : to, detachedById: input.byUserId ?? null } });
  }
  const closed = await closeAssocBuildingAttachment(db, { companyId, buildingId, effectiveTo: to, byUserId: input.byUserId });
  return { attachmentId: closed.id, associationId, detachedUnitIds: mine };
}

// ------------------------------------------------------------------ reads

export type AssocBuildingPeriod = {
  id: string;
  buildingId: string;
  associationId: string;
  associationName: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  foundedOn: string | null;
  bylawsDatedOn: string | null;
  bylawsDocumentId: string | null;
  votingRule: AssocVotingRule;
  quorumBasisPoints: number | null;
  /** This Building's Units attached to the Association at any time in the period. */
  unitCount: number;
  sharedParts: { id: string; kind: AssocSharedPartKind; name: string; note: string | null; effectiveFrom: string; effectiveTo: string | null }[];
  committee: { id: string; personId: string; name: string | null; office: AssocCommitteeOffice; effectiveFrom: string; effectiveTo: string | null }[];
  /** The HEAD OWNER on record, and their name for the screen (section 10.4: record them, SHOW them). The same four fields sales returns for its seller. */
  ownerPersonId: string | null;
  ownerName: string | null;
  ownerIsCompanySelf: boolean;
  /**
   * RECORDED or NOT_ASKED (schema `BuildingOwnerOrigin`): returned so a screen can tell "nobody was
   * ever asked about this period" (every row before 23 November 2026) from "the head owner went missing".
   */
  ownerOrigin: BuildingOwnerOrigin;
};

const byStart = <T extends { effectiveFrom: Date; id: string }>(a: T, b: T) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.id.localeCompare(b.id);

async function shapePeriods(db: Db, companyId: string, rows: AssocBuildingAttachment[]): Promise<AssocBuildingPeriod[]> {
  if (!rows.length) return [];
  const attachmentIds = rows.map((r) => r.id);
  const associationIds = [...new Set(rows.map((r) => r.associationId))];
  const buildingIds = [...new Set(rows.map((r) => r.buildingId))];
  const associations = await db.association.findMany({ where: { id: { in: associationIds }, companyId }, select: { id: true, name: true } });
  const parts = await db.assocSharedPart.findMany({ where: { companyId, attachmentId: { in: attachmentIds } } });
  const members = await db.assocCommitteeMember.findMany({ where: { companyId, attachmentId: { in: attachmentIds } } });
  const persons = members.length
    ? await db.person.findMany({ where: { id: { in: [...new Set(members.map((m) => m.personId))] }, companyId }, select: { id: true, name: true } })
    : [];
  // The head owners of these periods, by one read, so a screen gets a name and not an id. A period
  // that predates the field has none, and that is answered as null rather than as a blank name.
  const headOwnerIds = [...new Set(rows.map((r) => r.ownerPersonId).filter((id): id is string => !!id))];
  const headOwners = headOwnerIds.length ? await db.person.findMany({ where: { id: { in: headOwnerIds }, companyId }, select: { id: true, name: true, isCompanySelf: true } }) : [];
  const headOwnerOf = new Map(headOwners.map((p) => [p.id, p]));
  const units = await db.unit.findMany({ where: { companyId, buildingId: { in: buildingIds } }, select: { id: true, buildingId: true } });
  const roles = units.length
    ? await db.assocUnit.findMany({
        where: { companyId, associationId: { in: associationIds }, unitId: { in: units.map((u) => u.id) } },
        select: { associationId: true, unitId: true, effectiveFrom: true, effectiveTo: true },
      })
    : [];
  const nameOf = new Map(associations.map((a) => [a.id, a.name]));
  const personName = new Map(persons.map((p) => [p.id, p.name ?? null]));
  const buildingOfUnit = new Map(units.map((u) => [u.id, u.buildingId]));

  return [...rows].sort(byStart).map((r) => {
    const from = r.effectiveFrom.getTime();
    const to = r.effectiveTo ? r.effectiveTo.getTime() : Infinity;
    const counted = new Set(
      roles
        .filter((x) => x.associationId === r.associationId && buildingOfUnit.get(x.unitId) === r.buildingId)
        .filter((x) => x.effectiveFrom.getTime() < to && (x.effectiveTo == null || x.effectiveTo.getTime() > from))
        .map((x) => x.unitId),
    );
    return {
      id: r.id,
      buildingId: r.buildingId,
      associationId: r.associationId,
      associationName: nameOf.get(r.associationId) ?? null,
      effectiveFrom: r.effectiveFrom.toISOString(),
      effectiveTo: iso(r.effectiveTo),
      foundedOn: iso(r.foundedOn),
      bylawsDatedOn: iso(r.bylawsDatedOn),
      bylawsDocumentId: r.bylawsDocumentId ?? null,
      votingRule: r.votingRule,
      quorumBasisPoints: r.quorumBasisPoints ?? null,
      unitCount: counted.size,
      sharedParts: parts
        .filter((p) => p.attachmentId === r.id)
        .sort(byStart)
        .map((p) => ({ id: p.id, kind: p.kind, name: p.name, note: p.note ?? null, effectiveFrom: p.effectiveFrom.toISOString(), effectiveTo: iso(p.effectiveTo) })),
      committee: members
        .filter((m) => m.attachmentId === r.id)
        .sort(byStart)
        .map((m) => ({
          id: m.id,
          personId: m.personId,
          name: personName.get(m.personId) ?? null,
          office: m.office,
          effectiveFrom: m.effectiveFrom.toISOString(),
          effectiveTo: iso(m.effectiveTo),
        })),
      ownerPersonId: r.ownerPersonId ?? null,
      ownerName: r.ownerPersonId ? (headOwnerOf.get(r.ownerPersonId)?.name ?? null) : null,
      ownerIsCompanySelf: r.ownerPersonId ? (headOwnerOf.get(r.ownerPersonId)?.isCompanySelf ?? false) : false,
      ownerOrigin: r.ownerOrigin,
    };
  });
}

/** Every period of the Building in any Association, oldest first, in the contract's shape (3.2). The building page imports this by name. */
export async function readAssocBuildingPeriods(db: Db, companyId: string, buildingId: string): Promise<AssocBuildingPeriod[]> {
  await assertBuilding(db, companyId, buildingId);
  return shapePeriods(db, companyId, await listAssocBuildingAttachmentPeriods(db, companyId, buildingId));
}

/** Every period of one Association, across its Buildings, oldest first (the association page, item 7). */
export async function readAssocBuildingPeriodsOfAssociation(db: Db, companyId: string, associationId: string): Promise<AssocBuildingPeriod[]> {
  const a = await db.association.findFirst({ where: { id: associationId, companyId, isDeleted: false }, select: { id: true } });
  if (!a) throw new BuildingAttachmentError("ASSOCIATION_NOT_FOUND", "Association not found", 404);
  const rows = await db.assocBuildingAttachment.findMany({ where: { companyId, associationId }, orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });
  return shapePeriods(db, companyId, rows);
}

export { BuildingNotFoundError, BuildingRoleRuleError };
