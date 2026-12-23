import type { Prisma } from "@prisma/client";
import { assertBuilding, unitsOfBuilding } from "@/business/core/building-role.service";
import { createPerson } from "@/business/core/person.service";
import { assertCompanyDocumentPrivate } from "@/business/core/document/document.service";
import { NotFoundError, ValidationError } from "@/utils/errors";
import { SalesBuildingRuleError } from "@/business/sales/building-attachment.service";
import type { SalesRecordScope } from "@/business/sales/record-scope";
import {
  addTitleEvidence,
  addTitleLink,
  companySelfOwner,
  createTitleChain,
  isCompanySelfRef,
  type AddTitleEvidenceInput,
  type AddTitleLinkInput,
  type CreateTitleChainInput,
  type OwnerRef,
  type PersonRef,
} from "@/business/sales/title/title-chain.service";

/**
 * The building-level title chain (Brief 16, contract 3.1, ruling D3): entered once, WRITTEN TO EACH
 * UNIT'S OWN CHAIN. `TitleChain` stays one per Unit; the closing rules and the double-sale check read
 * the Unit's chain exactly as before. Both functions are thin loops over the existing title-chain
 * service functions (`createTitleChain`, `addTitleLink`, `addTitleEvidence`) and change none of them.
 * The caller's one transaction covers the whole building: a refusal on any Unit (coordinates out of
 * range, a person not found, a unit outside the caller's record scope) leaves no Unit changed.
 *
 * Nothing here writes a table directly. A Person given by identity is recorded ONCE (through the core
 * Person service, as the title service does) and then named by id for every Unit, so a building of
 * forty flats does not create forty copies of one owner.
 */

type Db = Prisma.TransactionClient;

type Attribution = { byUserId?: string | null; byPersonId?: string | null; scope?: SalesRecordScope };

export type BuildingChainFields = Omit<CreateTitleChainInput, "companyId" | "unitId" | "addressId" | "address" | "byUserId" | "byPersonId" | "scope">;
export type BuildingChainLink = Omit<AddTitleLinkInput, "companyId" | "titleChainId" | "byUserId" | "byPersonId" | "scope" | "saleDealId">;
export type BuildingEvidence = Omit<AddTitleEvidenceInput, "companyId" | "titleChainId" | "titleLinkId" | "byUserId" | "byPersonId" | "scope" | "now"> & {
  documentId: string;
  /** Which owner's transfer the evidence is behind, by the link's sequence on each Unit's chain. */
  linkSequence?: number | null;
};

/** A new Person is recorded once; an existing one is named as it is (each Unit's call checks it). */
async function recordPersonOnce(db: Db, companyId: string, ref: PersonRef): Promise<{ personId: string }> {
  if ("personId" in ref) return ref;
  if (!ref.identity?.name?.trim()) throw new ValidationError("A new Person needs a name");
  return { personId: await createPerson(db, { companyId, origin: "RECORDED", identity: ref.identity }) };
}

/**
 * brief 16 P3-A: an owner may be the Company itself (`{ companySelf: true }`); its own Person is read,
 * or recorded on first need, once for the whole building and then named by id like any other.
 */
async function recordOwnerOnce(db: Db, companyId: string, ref: OwnerRef): Promise<{ personId: string }> {
  if (isCompanySelfRef(ref)) return { personId: (await companySelfOwner(db, companyId)).id };
  return recordPersonOnce(db, companyId, ref);
}

async function liveUnits(db: Db, companyId: string, buildingId: string) {
  await assertBuilding(db, companyId, buildingId);
  const units = await unitsOfBuilding(db, companyId, buildingId);
  if (!units.length) throw new SalesBuildingRuleError("BUILDING_HAS_NO_UNITS", "This building has no units yet, so there is no title chain to write.");
  return units;
}

/**
 * Opens a chain, with the same location fields, and appends the same owners in order, on every Unit of
 * the Building that has no chain. A Unit that already has one is left out and named in `skipped`.
 */
export async function createTitleChainsForBuilding(
  db: Db,
  args: { companyId: string; buildingId: string; chain: BuildingChainFields; links: BuildingChainLink[] } & Attribution,
) {
  const { companyId, buildingId } = args;
  const units = await liveUnits(db, companyId, buildingId);
  const have = new Set((await db.titleChain.findMany({ where: { companyId, unitId: { in: units.map((u) => u.id) } }, select: { unitId: true } })).map((c) => c.unitId));
  const attribution: Attribution = { byUserId: args.byUserId, byPersonId: args.byPersonId, scope: args.scope };
  const links: BuildingChainLink[] = [];
  for (const l of args.links) links.push({ ...l, owner: await recordOwnerOnce(db, companyId, l.owner) });

  const created: Array<{ unitId: string; chainId: string }> = [];
  const skipped: Array<{ unitId: string; reason: string }> = [];
  for (const u of units) {
    if (have.has(u.id)) {
      skipped.push({ unitId: u.id, reason: `Unit ${u.unitNumber} already has a title chain.` });
      continue;
    }
    const chain = await createTitleChain(db, { ...args.chain, companyId, unitId: u.id, ...attribution });
    for (const l of links) await addTitleLink(db, { ...l, companyId, titleChainId: chain.id, ...attribution });
    created.push({ unitId: u.id, chainId: chain.id });
  }
  return { created, skipped };
}

/**
 * Attaches one existing PRIVATE Document as evidence to the chain of every Unit of the Building that
 * does not already carry it. `skipped` names each chain left out, or each Unit that has no chain yet
 * (`chainId` null), with the reason.
 */
export async function addEvidenceForBuilding(
  db: Db,
  args: { companyId: string; buildingId: string; evidence: BuildingEvidence } & Attribution,
) {
  const { companyId, buildingId, evidence } = args;
  const units = await liveUnits(db, companyId, buildingId);
  // The same private-document rule as the single-chain call, asked once.
  const doc = await assertCompanyDocumentPrivate(db, { companyId, documentId: evidence.documentId, purpose: "title evidence" });
  if (!doc) throw new NotFoundError("Document not found in this Company");
  const chains = await db.titleChain.findMany({ where: { companyId, unitId: { in: units.map((u) => u.id) } }, select: { id: true, unitId: true } });
  const chainOf = new Map(chains.map((c) => [c.unitId, c.id]));
  const { linkSequence, person, ...rest } = evidence;
  const who = person ? await recordPersonOnce(db, companyId, person) : null;
  const attribution: Attribution = { byUserId: args.byUserId, byPersonId: args.byPersonId, scope: args.scope };

  const attached: string[] = [];
  const skipped: Array<{ chainId: string | null; unitId: string; reason: string }> = [];
  for (const u of units) {
    const chainId = chainOf.get(u.id);
    if (!chainId) {
      skipped.push({ chainId: null, unitId: u.id, reason: `Unit ${u.unitNumber} has no title chain yet.` });
      continue;
    }
    if (await db.titleEvidence.findFirst({ where: { companyId, titleChainId: chainId, documentId: evidence.documentId }, select: { id: true } })) {
      skipped.push({ chainId, unitId: u.id, reason: `Unit ${u.unitNumber}'s chain already carries this document.` });
      continue;
    }
    let titleLinkId: string | null = null;
    if (linkSequence) {
      const link = await db.titleLink.findFirst({ where: { titleChainId: chainId, sequence: linkSequence }, select: { id: true } });
      if (!link) {
        skipped.push({ chainId, unitId: u.id, reason: `Unit ${u.unitNumber}'s chain has no owner number ${linkSequence}.` });
        continue;
      }
      titleLinkId = link.id;
    }
    await addTitleEvidence(db, { ...rest, person: who, companyId, titleChainId: chainId, titleLinkId, ...attribution });
    attached.push(chainId);
  }
  return { attached, skipped };
}
