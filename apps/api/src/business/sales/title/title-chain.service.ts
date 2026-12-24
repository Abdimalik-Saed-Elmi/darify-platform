/**
 * The title evidence chain (Brief 8 section H). Somalia has no working land registry, so title is
 * evidenced, not looked up: prior owners in sequence with dates, witnesses with their identity
 * documents, elders' and municipal approvals, tax receipts, coordinates, and the documents behind
 * each link.
 *
 * What it reuses, rather than re-implements:
 * - every owner, witness, elder or official is a core Person (ADR-003), created through the core
 *   Person service; their identity numbers are the Person's own idType / nationalId / passportNumber;
 * - every document is a core Document (ADR-014), recorded through the core Document service, with
 *   the file in Spaces; TitleEvidence is sales' own attachment row, as ADR-014 prescribes;
 * - the plot's Address is a core Address (ADR-029), its Unit and Property the core ones (ADR-006);
 * - what happened is written to Unit History through the core service (ADR-012, ADR-044).
 *
 * A chain, its links and its evidence are never deleted. Sales area: reads core and platform only.
 */
import type { Prisma, TitleAcquisition, TitleDatePrecision, TitleEvidenceKind } from "@prisma/client";
import { createPerson, ensureCompanySelfPerson, isCompanySelfPerson, type PersonIdentity } from "@/business/core/person.service";
import { createAddressTx } from "@/business/core/address/address.service";
import type { AddressValues } from "@/business/core/address/address";
import { findCompanyDocument } from "@/business/core/document/document.service";
// ----- brief 9 AC -----
import { signDocumentUrls } from "@/business/core/document/document.service";
// ----- end brief 9 AC -----
import { appendUnitEvent } from "@/business/core/unit-history.service";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/utils/errors";
import { nullOrUnsetArms } from "@/utils/mongo-filters";
import { scoreTitleChain, type ChainForScore, type CompletenessResult } from "./title-completeness";
import { assertSalesRecordInScope, type SalesRecordScope } from "../record-scope";
import { countryBox, MAX_COORDINATE_DECIMALS, typedDecimals, validCoordinates, withinCountry } from "./title-match-rules";

type Db = Prisma.TransactionClient;

/** A Person given by id (an existing Person of the Company), or by identity (a new Person is recorded). */
export type PersonRef = { personId: string } | { identity: PersonIdentity & { name: string } };

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "an unrecorded date");

async function resolvePerson(db: Db, companyId: string, ref: PersonRef): Promise<{ id: string; name: string | null }> {
  if ("personId" in ref) {
    const p = await db.person.findFirst({ where: { id: ref.personId, companyId, isDeleted: false }, select: { id: true, name: true } });
    if (!p) throw new NotFoundError("Person not found in this Company");
    return p;
  }
  if (!ref.identity?.name?.trim()) throw new ValidationError("A new Person needs a name");
  const id = await createPerson(db, { companyId, origin: "RECORDED", identity: ref.identity });
  return { id, name: ref.identity.name };
}

// ----- brief 16 P3-A: the Company itself as a title-chain owner -----
/**
 * A title-chain OWNER: a Person as above, or the Company itself (its own Person, isCompanySelf),
 * given as `{ companySelf: true }` instead of a name and an identity number. Owners only: a witness,
 * an elder or an official is always a PersonRef.
 */
export type OwnerRef = PersonRef | { companySelf: true };

export const isCompanySelfRef = (ref: OwnerRef): ref is { companySelf: true } => "companySelf" in ref && ref.companySelf === true;

/**
 * The Company's own Person, recorded on first need through the core Person service, named after the
 * Company (sales may read platform's Company; core may not, so the name is handed in). One per
 * Company however often this is called (core: ensureCompanySelfPerson).
 */
export async function companySelfOwner(db: Db, companyId: string): Promise<{ id: string; name: string | null }> {
  const company = await db.company.findFirst({ where: { id: companyId }, select: { name: true } });
  if (!company) throw new NotFoundError("Company not found");
  const id = await ensureCompanySelfPerson(db, { companyId, name: company.name });
  const person = await db.person.findFirst({ where: { id, companyId }, select: { id: true, name: true } });
  return { id, name: person?.name ?? company.name };
}

/** The owner of a link, and whether it is the Company itself (however it was given: by the flag, or by its Person id). */
async function resolveOwner(db: Db, companyId: string, ref: OwnerRef): Promise<{ id: string; name: string | null; isCompanySelf: boolean }> {
  if (isCompanySelfRef(ref)) return { ...(await companySelfOwner(db, companyId)), isCompanySelf: true };
  const person = await resolvePerson(db, companyId, ref);
  return { ...person, isCompanySelf: "personId" in ref ? await isCompanySelfPerson(db, companyId, person.id) : false };
}

/**
 * Ledger review F4: naming the Company itself as a title holder is what lets a Unit with no Owner on
 * record be sold, so it is the Company administrator's alone. The routes are already ADMIN-only
 * (src/routes/admin/index.ts); this is the same rule in the service, read from the caller's record
 * scope (record-scope.ts: the whole Company is an administrator's scope, a Building list is not).
 */
export class CompanySelfOwnerNotAllowed extends ForbiddenError {
  readonly code = "NOT_COMPANY_ADMIN";
  constructor() {
    super("Only the company's administrator can record the company itself as an owner.");
    this.name = "CompanySelfOwnerNotAllowed";
  }
}
// ----- end brief 16 P3-A -----

async function loadChainOrThrow(db: Db, companyId: string, titleChainId: string, scope?: SalesRecordScope) {
  const chain = await db.titleChain.findFirst({ where: { id: titleChainId, companyId } });
  if (!chain) throw new NotFoundError("Title chain not found");
  // brief 9 SA: layer 4, the record scope.
  if (scope) await assertSalesRecordInScope(db, scope, { unitId: chain.unitId, what: `title chain ${chain.id}` });
  return chain;
}

export type CreateTitleChainInput = {
  companyId: string;
  unitId: string;
  plotNumber?: string | null;
  parcelNumber?: string | null;
  plotDescription?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coordinateAccuracyM?: number | null;
  /**
   * brief 9 SA (re-check N-1): the decimal places the reading was typed to. Omitted, it is read
   * from the values as typed, once, at entry; the stored value is what matching uses.
   */
  coordinateDecimals?: number | null;
  /** An existing core Address of the Company, or the values of a new one for this plot. */
  addressId?: string | null;
  address?: Partial<AddressValues> | null;
  byUserId?: string | null;
  byPersonId?: string | null;
  /** brief 9 SA: layer 4, the caller's record scope (omitted: the whole Company). */
  scope?: SalesRecordScope;
};

async function checkCoordinates(db: Db, companyId: string, lat: number | null | undefined, lng: number | null | undefined, acc: number | null | undefined) {
  const hasLat = lat !== undefined && lat !== null;
  const hasLng = lng !== undefined && lng !== null;
  if (hasLat !== hasLng) throw new ValidationError("Latitude and longitude must be given together");
  if (hasLat && !validCoordinates({ latitude: lat!, longitude: lng! })) throw new ValidationError("Coordinates are out of range");
  if (acc !== undefined && acc !== null && (!Number.isFinite(acc) || acc < 0)) throw new ValidationError("Coordinate accuracy must be a positive number of metres");
  // ----- brief 9 SA (review A3 H-9) -----
  // Coordinates are WGS84 decimal degrees. A reading outside the Company's country is refused: a
  // swapped latitude and longitude lands in the ocean, and a check that cannot place it misses it.
  if (hasLat) {
    const company = await db.company.findFirst({ where: { id: companyId }, select: { country: true } });
    if (company && countryBox(company.country) && !withinCountry(company.country, { latitude: lat!, longitude: lng! })) {
      throw new ValidationError(
        `Coordinates ${lat}, ${lng} are outside ${company.country}. Enter WGS84 decimal degrees, latitude first (for Mogadishu about 2.04, 45.34).`,
      );
    }
  }
  // ----- end brief 9 SA -----
}

// ----- brief 9 SA (re-check N-1) -----
/**
 * The precision to record with a reading: the decimals given, else those of the values as typed.
 * Null when there is no reading. Recorded once, at entry; matching never re-reads it from the Float.
 */
function decimalsToRecord(lat: number | null | undefined, lng: number | null | undefined, given: number | null | undefined): number | null {
  if (lat === undefined || lat === null || lng === undefined || lng === null) return null;
  if (given !== undefined && given !== null) {
    if (!Number.isInteger(given) || given < 0 || given > MAX_COORDINATE_DECIMALS) {
      throw new ValidationError(`Coordinate decimals must be a whole number from 0 to ${MAX_COORDINATE_DECIMALS}`);
    }
    return given;
  }
  return typedDecimals(lat, lng);
}
// ----- end brief 9 SA -----

/** Opens the chain for a Unit. One chain per Unit: a second one is refused (409). */
export async function createTitleChain(db: Db, input: CreateTitleChainInput) {
  const unit = await db.unit.findFirst({ where: { id: input.unitId, companyId: input.companyId, isDeleted: false }, select: { id: true, propertyId: true, unitNumber: true } });
  if (!unit) throw new NotFoundError("Unit not found");
  if (input.scope) await assertSalesRecordInScope(db, input.scope, { unitId: unit.id, what: `unit ${unit.unitNumber}` });
  const existing = await db.titleChain.findFirst({ where: { unitId: unit.id }, select: { id: true } });
  if (existing) throw new ConflictError(`This Unit already has a title chain (${existing.id})`);
  await checkCoordinates(db, input.companyId, input.latitude, input.longitude, input.coordinateAccuracyM);

  let addressId: string | null = null;
  if (input.addressId) {
    const a = await db.address.findFirst({ where: { id: input.addressId, companyId: input.companyId, isDeleted: false }, select: { id: true } });
    if (!a) throw new NotFoundError("Address not found in this Company");
    addressId = a.id;
  } else if (input.address && Object.values(input.address).some((v) => !!v)) {
    addressId = await createAddressTx(db, { companyId: input.companyId, values: input.address });
  }

  const chain = await db.titleChain.create({
    data: {
      companyId: input.companyId,
      unitId: unit.id,
      propertyId: unit.propertyId ?? null,
      addressId,
      plotNumber: input.plotNumber ?? null,
      parcelNumber: input.parcelNumber ?? null,
      plotDescription: input.plotDescription ?? null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      coordinateAccuracyM: input.coordinateAccuracyM ?? null,
      coordinateDecimals: decimalsToRecord(input.latitude, input.longitude, input.coordinateDecimals),
      createdByUserId: input.byUserId ?? null,
    },
  });
  await appendUnitEvent(db, {
    companyId: input.companyId,
    unitId: unit.id,
    type: "TITLE_EVIDENCE_RECORDED",
    module: "sales",
    occurredOn: chain.createdAt,
    sourceKind: "TITLE_CHAIN",
    sourceRef: chain.id,
    personIds: [],
    authorisedByPersonId: input.byPersonId ?? null,
    text: `Title evidence chain opened for unit ${unit.unitNumber}`,
    facts: { kind: "CHAIN_OPENED", plotNumber: chain.plotNumber, parcelNumber: chain.parcelNumber, latitude: chain.latitude, longitude: chain.longitude },
  });
  return chain;
}

export type UpdateTitleChainLocationInput = Omit<CreateTitleChainInput, "unitId"> & { titleChainId: string };

/**
 * Changes how the plot is identified. Each change is written to Unit History with the values before
 * and after, so a location edited after a double-sale hold is visible. Editing never clears a hold:
 * a hold is cleared only by its resolution (double-sale.ts).
 */
export async function updateTitleChainLocation(db: Db, input: UpdateTitleChainLocationInput) {
  const chain = await loadChainOrThrow(db, input.companyId, input.titleChainId, input.scope);
  const lat = input.latitude !== undefined ? input.latitude : chain.latitude;
  const lng = input.longitude !== undefined ? input.longitude : chain.longitude;
  await checkCoordinates(db, input.companyId, lat, lng, input.coordinateAccuracyM);
  const data: Prisma.TitleChainUpdateInput = {};
  const keys = ["plotNumber", "parcelNumber", "plotDescription", "latitude", "longitude", "coordinateAccuracyM", "coordinateDecimals"] as const;
  // brief 9 SA (re-check N-1): a new reading records its precision; an edit that gives none keeps the Float's.
  const readingChanged = (input.latitude !== undefined && input.latitude !== chain.latitude) || (input.longitude !== undefined && input.longitude !== chain.longitude);
  const edits: Partial<Record<(typeof keys)[number], unknown>> = { ...input };
  if (readingChanged || input.coordinateDecimals !== undefined) edits.coordinateDecimals = decimalsToRecord(lat, lng, input.coordinateDecimals);
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of keys) {
    if (edits[k] !== undefined && edits[k] !== chain[k]) {
      (data as Record<string, unknown>)[k] = edits[k];
      before[k] = chain[k];
      after[k] = edits[k];
    }
  }
  // Round 7 N-1: the precision is part of the reading. When the reading changes, the fact carries the
  // precision even if it is unchanged, so the H-3 replay reads the earlier reading's own precision
  // and never has to guess (a fact with the reading and no precision is from before this was kept).
  if (readingChanged && !("coordinateDecimals" in after)) {
    before.coordinateDecimals = chain.coordinateDecimals;
    after.coordinateDecimals = edits.coordinateDecimals ?? chain.coordinateDecimals;
  }
  if (input.addressId !== undefined && input.addressId !== chain.addressId) {
    if (input.addressId) {
      const a = await db.address.findFirst({ where: { id: input.addressId, companyId: input.companyId, isDeleted: false }, select: { id: true } });
      if (!a) throw new NotFoundError("Address not found in this Company");
    }
    data.addressId = input.addressId;
    before.addressId = chain.addressId;
    after.addressId = input.addressId;
  } else if (input.address && Object.values(input.address).some((v) => !!v)) {
    const id = await createAddressTx(db, { companyId: input.companyId, values: input.address });
    data.addressId = id;
    before.addressId = chain.addressId;
    after.addressId = id;
  }
  if (!Object.keys(after).length) return chain;
  const updated = await db.titleChain.update({ where: { id: chain.id }, data });
  await appendUnitEvent(db, {
    companyId: input.companyId,
    unitId: chain.unitId,
    type: "TITLE_EVIDENCE_RECORDED",
    module: "sales",
    occurredOn: updated.updatedAt,
    sourceKind: "TITLE_CHAIN",
    sourceRef: chain.id,
    personIds: [],
    authorisedByPersonId: input.byPersonId ?? null,
    text: `Title chain location changed: ${Object.keys(after).join(", ")}`,
    facts: { kind: "CHAIN_LOCATION_CHANGED", before, after },
  });
  return updated;
}

export type AddTitleLinkInput = {
  companyId: string;
  titleChainId: string;
  /** A Person, or (brief 16 P3-A) `{ companySelf: true }`: the Company itself. */
  owner: OwnerRef;
  acquiredOn?: Date | null;
  acquiredOnPrecision?: TitleDatePrecision;
  relinquishedOn?: Date | null;
  relinquishedOnPrecision?: TitleDatePrecision;
  acquiredBy?: TitleAcquisition;
  note?: string | null;
  byUserId?: string | null;
  byPersonId?: string | null;
  /** brief 9 SA: layer 4, the caller's record scope (omitted: the whole Company). */
  scope?: SalesRecordScope;
  /**
   * brief 11 S11 (R7-SA-8, SA's option (d)): set only by recordSaleOnTitleChain, the Deal whose
   * close wrote this link. Its Unit Event is then LINK_RECORDED_BY_SALE, which the double-sale
   * check reads; no controller passes it.
   */
  saleDealId?: string | null;
};

/**
 * Appends the next owner to the chain (sequence = last + 1). The oldest known owner is sequence 1;
 * the current owner, the seller, is the last. Dates may be unknown; the completeness score says so.
 */
export async function addTitleLink(db: Db, input: AddTitleLinkInput) {
  const chain = await loadChainOrThrow(db, input.companyId, input.titleChainId, input.scope);
  if (input.acquiredOn && input.relinquishedOn && input.relinquishedOn < input.acquiredOn) {
    throw new ValidationError("An owner cannot give up title before acquiring it");
  }
  const owner = await resolveOwner(db, input.companyId, input.owner);
  if (owner.isCompanySelf && input.scope && input.scope.buildingIds !== null) throw new CompanySelfOwnerNotAllowed();
  const last = await db.titleLink.findFirst({ where: { titleChainId: chain.id }, orderBy: { sequence: "desc" }, select: { sequence: true } });
  const link = await db.titleLink.create({
    data: {
      companyId: input.companyId,
      titleChainId: chain.id,
      sequence: (last?.sequence ?? 0) + 1,
      ownerPersonId: owner.id,
      acquiredOn: input.acquiredOn ?? null,
      acquiredOnPrecision: input.acquiredOnPrecision ?? "DAY",
      relinquishedOn: input.relinquishedOn ?? null,
      relinquishedOnPrecision: input.relinquishedOnPrecision ?? "DAY",
      acquiredBy: input.acquiredBy ?? "PURCHASE",
      note: input.note ?? null,
      recordedByUserId: input.byUserId ?? null,
    },
  });
  await appendUnitEvent(db, {
    companyId: input.companyId,
    unitId: chain.unitId,
    type: "TITLE_EVIDENCE_RECORDED",
    module: "sales",
    occurredOn: link.acquiredOn ?? link.createdAt,
    sourceKind: "TITLE_LINK",
    sourceRef: link.id,
    personIds: [owner.id],
    authorisedByPersonId: input.byPersonId ?? null,
    text: `Title evidence: ${owner.name ?? "an owner"} held title from ${day(link.acquiredOn)}${link.relinquishedOn ? ` to ${day(link.relinquishedOn)}` : ""}`,
    facts: input.saleDealId
      ? { kind: "LINK_RECORDED_BY_SALE", sequence: link.sequence, acquiredOn: link.acquiredOn, relinquishedOn: link.relinquishedOn, acquiredBy: link.acquiredBy, dealId: input.saleDealId }
      : {
          kind: "LINK_RECORDED",
          sequence: link.sequence,
          acquiredOn: link.acquiredOn,
          relinquishedOn: link.relinquishedOn,
          acquiredBy: link.acquiredBy,
          // Ledger review F4: the history says, in a stored fact, that this owner is the Company itself.
          ...(owner.isCompanySelf ? { ownerIsCompanySelf: true } : {}),
        },
  });
  return link;
}

// ----- brief 9 SA (Brief 9 B; R6-H-3) -----
/**
 * A sale that closes through the system is written onto the Unit's title chain, in the closing
 * transaction: the seller's link is given its end date (only when it has none: a recorded date is
 * never changed) and the buyer is appended as the new current owner. Without this every sale made a
 * hold on the next resale (R6-H-3); with the seller check (review A3 H-1) it is what lets the buyer
 * resell, and what stops the previous owner selling the Unit again.
 *
 * Fails closed: a Unit with no chain, or with no owner on it, cannot get here (the double-sale
 * check refuses its close); if one does, the close is refused rather than left off the chain.
 */
export async function recordSaleOnTitleChain(
  db: Db,
  input: { companyId: string; unitId: string; dealId: string; buyerPersonId: string; closedOn: Date; byUserId?: string | null; byPersonId?: string | null },
) {
  const chain = await db.titleChain.findFirst({ where: { companyId: input.companyId, unitId: input.unitId } });
  if (!chain) throw new ConflictError("The unit has no title chain, so the sale cannot be recorded on it; the sale is not closed");
  const last = await db.titleLink.findFirst({ where: { titleChainId: chain.id }, orderBy: { sequence: "desc" } });
  if (!last) throw new ConflictError("The unit's title chain has no owner, so the sale cannot be recorded on it; the sale is not closed");
  if (!last.relinquishedOn) {
    const ended = await db.titleLink.updateMany({
      where: { id: last.id, OR: nullOrUnsetArms("relinquishedOn", "TitleLink") },
      data: { relinquishedOn: input.closedOn, relinquishedOnPrecision: "DAY" },
    });
    if (ended.count === 1) {
      await appendUnitEvent(db, {
        companyId: input.companyId,
        unitId: chain.unitId,
        type: "TITLE_EVIDENCE_RECORDED",
        module: "sales",
        occurredOn: input.closedOn,
        sourceKind: "TITLE_LINK",
        sourceRef: last.id,
        personIds: [last.ownerPersonId],
        authorisedByPersonId: input.byPersonId ?? null,
        text: `Title evidence: the seller gave up title on ${day(input.closedOn)}, by sale deal ${input.dealId}`,
        facts: { kind: "LINK_ENDED_BY_SALE", sequence: last.sequence, relinquishedOn: input.closedOn, dealId: input.dealId },
      });
    }
  }
  return addTitleLink(db, {
    companyId: input.companyId,
    titleChainId: chain.id,
    owner: { personId: input.buyerPersonId },
    acquiredOn: input.closedOn,
    acquiredOnPrecision: "DAY",
    acquiredBy: "PURCHASE",
    note: `Bought through sale deal ${input.dealId}`,
    byUserId: input.byUserId ?? null,
    byPersonId: input.byPersonId ?? null,
    saleDealId: input.dealId, // brief 11 S11 (R7-SA-8, option (d))
  });
}
// ----- end brief 9 SA -----

export type AddTitleEvidenceInput = {
  companyId: string;
  titleChainId: string;
  /** The link (transfer) the evidence is behind; null for evidence about the whole chain. */
  titleLinkId?: string | null;
  kind: TitleEvidenceKind;
  /** A witness, elder or official. Required for a WITNESS. */
  person?: PersonRef | null;
  /** A core Document of the Company (stored through the core Document service). */
  documentId?: string | null;
  issuedOn?: Date | null;
  reference?: string | null;
  issuer?: string | null;
  note?: string | null;
  byUserId?: string | null;
  byPersonId?: string | null;
  /** brief 9 SA: layer 4, the caller's record scope (omitted: the whole Company). */
  scope?: SalesRecordScope;
  now?: Date;
};

export async function addTitleEvidence(db: Db, input: AddTitleEvidenceInput) {
  const chain = await loadChainOrThrow(db, input.companyId, input.titleChainId, input.scope);
  // Brief 9 SA (review A3 H-12, P15): a receipt or approval cannot be dated in the future (one day's
  // grace for time zones). The score reads no clock, so the date is checked here, at entry.
  if (input.issuedOn && input.issuedOn.getTime() > (input.now ?? new Date()).getTime() + 86_400_000) {
    throw new ValidationError("Evidence cannot be dated in the future");
  }
  if (input.titleLinkId) {
    const link = await db.titleLink.findFirst({ where: { id: input.titleLinkId, titleChainId: chain.id }, select: { id: true } });
    if (!link) throw new NotFoundError("Title link not found on this chain");
  }
  if (input.kind === "WITNESS" && !input.person) throw new ValidationError("A witness must be a Person");
  if (input.kind === "WITNESS" && !input.titleLinkId) throw new ValidationError("A witness witnesses a transfer: give the title link");
  const person = input.person ? await resolvePerson(db, input.companyId, input.person) : null;
  if (input.documentId) {
    const doc = await findCompanyDocument(db, { companyId: input.companyId, documentId: input.documentId });
    if (!doc) throw new NotFoundError("Document not found in this Company");
  }
  const evidence = await db.titleEvidence.create({
    data: {
      companyId: input.companyId,
      titleChainId: chain.id,
      titleLinkId: input.titleLinkId ?? null,
      kind: input.kind,
      personId: person?.id ?? null,
      documentId: input.documentId ?? null,
      issuedOn: input.issuedOn ?? null,
      reference: input.reference ?? null,
      issuer: input.issuer ?? null,
      note: input.note ?? null,
      recordedByUserId: input.byUserId ?? null,
    },
  });
  await appendUnitEvent(db, {
    companyId: input.companyId,
    unitId: chain.unitId,
    type: "TITLE_EVIDENCE_RECORDED",
    module: "sales",
    occurredOn: evidence.issuedOn ?? evidence.createdAt,
    sourceKind: "TITLE_EVIDENCE",
    sourceRef: evidence.id,
    personIds: person ? [person.id] : [],
    authorisedByPersonId: input.byPersonId ?? null,
    text: `Title evidence added: ${input.kind.toLowerCase().replace(/_/g, " ")}${person?.name ? ` (${person.name})` : ""}${evidence.documentId ? ", with a document" : ""}`,
    facts: { kind: "EVIDENCE_RECORDED", evidenceKind: input.kind, titleLinkId: evidence.titleLinkId, hasDocument: !!evidence.documentId, reference: evidence.reference },
  });
  return evidence;
}

const PERSON_SELECT = { id: true, name: true, idType: true, nationalId: true, passportNumber: true, phone: true, isCompanySelf: true, isDeleted: true } as const;
export type PersonView = { id: string; name: string | null; idType: string | null; nationalId: string | null; passportNumber: string | null; phone: string | null; isCompanySelf: boolean; isDeleted: boolean };

// ----- brief 9 AC -----
// `visibility` is selected so that a private Document's URL is signed when the view is read
// (R6-H-6, ADR-047(b)): the stored URL of a private object is a dead link, and is never returned.
const DOCUMENT_SELECT = { id: true, name: true, fileName: true, type: true, url: true, fileType: true, uploadedAt: true, isDeleted: true, visibility: true } as const;
type DocumentRow = Prisma.DocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;
// ----- end brief 9 AC -----

/**
 * Whole chains, batched: links with their owners, evidence with its Persons and Documents, the
 * Address and the Unit (physical fields only, BRIEF-8-contracts A3). Seven queries, however many
 * chains, so the double-sale check can read a Company's chains in one pass.
 */
export async function loadTitleChainViews(db: Db, where: { companyId: string; titleChainIds?: string[]; unitId?: string }) {
  const chains = await db.titleChain.findMany({
    where: { companyId: where.companyId, ...(where.titleChainIds ? { id: { in: where.titleChainIds } } : {}), ...(where.unitId ? { unitId: where.unitId } : {}) },
    orderBy: { id: "asc" },
  });
  if (!chains.length) return [];
  const chainIds = chains.map((c) => c.id);
  const addressIds = [...new Set(chains.flatMap((c) => (c.addressId ? [c.addressId] : [])))];
  const [links, evidence, addresses, units] = await Promise.all([
    db.titleLink.findMany({ where: { titleChainId: { in: chainIds } }, orderBy: [{ titleChainId: "asc" }, { sequence: "asc" }] }),
    db.titleEvidence.findMany({ where: { titleChainId: { in: chainIds } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    addressIds.length ? db.address.findMany({ where: { id: { in: addressIds } } }) : Promise.resolve([] as Prisma.AddressGetPayload<object>[]),
    db.unit.findMany({ where: { id: { in: chains.map((c) => c.unitId) } }, select: { id: true, unitNumber: true, buildingId: true, propertyId: true } }),
  ]);
  const personIds = [...new Set([...links.map((l) => l.ownerPersonId), ...evidence.flatMap((e) => (e.personId ? [e.personId] : []))])];
  const documentIds = [...new Set(evidence.flatMap((e) => (e.documentId ? [e.documentId] : [])))];
  const [persons, documents] = await Promise.all([
    personIds.length ? db.person.findMany({ where: { id: { in: personIds } }, select: PERSON_SELECT }) : Promise.resolve([] as Prisma.PersonGetPayload<{ select: typeof PERSON_SELECT }>[]),
    // ----- brief 9 AC -----
    // Signed at read time, with PRIVATE_URL_TTL_SECONDS expiry; public Documents keep their URL.
    documentIds.length
      ? db.document.findMany({ where: { id: { in: documentIds } }, select: DOCUMENT_SELECT }).then((rows) => signDocumentUrls(rows))
      : Promise.resolve([] as Awaited<ReturnType<typeof signDocumentUrls<DocumentRow>>>),
    // ----- end brief 9 AC -----
  ]);
  const personOf = new Map(persons.map((p) => [p.id, p as PersonView]));
  const docOf = new Map(documents.map((d) => [d.id, d]));
  const addressOf = new Map(addresses.map((a) => [a.id, a]));
  const unitOf = new Map(units.map((u) => [u.id, u]));
  return chains.map((chain) => ({
    chain,
    unit: unitOf.get(chain.unitId) ?? null,
    address: chain.addressId ? addressOf.get(chain.addressId) ?? null : null,
    links: links
      .filter((l) => l.titleChainId === chain.id)
      .sort((a, b) => a.sequence - b.sequence)
      .map((l) => ({ ...l, owner: personOf.get(l.ownerPersonId) ?? null })),
    evidence: evidence
      .filter((e) => e.titleChainId === chain.id)
      .map((e) => ({
        ...e,
        person: e.personId ? personOf.get(e.personId) ?? null : null,
        document: e.documentId ? docOf.get(e.documentId) ?? null : null,
      })),
  }));
}

/** One whole chain, by id or by Unit, or null. */
export async function loadTitleChainView(db: Db, where: { companyId: string; titleChainId?: string; unitId?: string }) {
  if (!where.titleChainId && !where.unitId) return null;
  const [view] = await loadTitleChainViews(db, { companyId: where.companyId, ...(where.titleChainId ? { titleChainIds: [where.titleChainId] } : {}), unitId: where.unitId });
  return view ?? null;
}

export type TitleChainView = NonNullable<Awaited<ReturnType<typeof loadTitleChainView>>>;

/** The chain in the shape the pure scorer reads. A deleted Document backs nothing. */
export function chainForScore(view: TitleChainView | null): ChainForScore | null {
  if (!view) return null;
  return {
    latitude: view.chain.latitude,
    longitude: view.chain.longitude,
    coordinateAccuracyM: view.chain.coordinateAccuracyM,
    coordinateDecimals: view.chain.coordinateDecimals,
    plotNumber: view.chain.plotNumber,
    parcelNumber: view.chain.parcelNumber,
    addressId: view.chain.addressId,
    links: view.links.map((l) => ({ id: l.id, sequence: l.sequence, ownerName: l.owner?.name ?? null, owner: l.owner, companySelf: l.owner?.isCompanySelf === true, acquiredOn: l.acquiredOn, relinquishedOn: l.relinquishedOn })),
    evidence: view.evidence.map((e) => ({
      kind: e.kind,
      linkId: e.titleLinkId,
      documentId: e.document && !e.document.isDeleted ? e.documentId : null,
      // brief 9 SA (re-check N-4): the paper is known by its stored object; no content hash is recorded at upload yet (AC's call site).
      documentKey: e.document && !e.document.isDeleted ? e.document.url || e.documentId : null,
      issuedOn: e.issuedOn,
      person: e.person,
    })),
  };
}

export function titleChainCompleteness(view: TitleChainView | null): CompletenessResult {
  return scoreTitleChain(chainForScore(view));
}
