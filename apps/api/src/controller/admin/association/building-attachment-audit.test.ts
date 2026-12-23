import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 16 review fix F3, the association half: the PATCH of a Building's association attachment
 * amends the bylaws, the voting rule and the quorum in place, so its audit row carries the row as it
 * was (`oldData`) beside what was sent. The real handler and service, on the in-memory client standing
 * in for the global prisma (as association-api.test.ts).
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { openAssocBuildingAttachment } from "@/business/assoc/building-attachment.service";
import { attachBuildingHandler } from "./BuildingAttachmentController";
import { AmendAssocBuildingAttachment, ChangeAssocCommittee, ChangeAssocSharedParts, ReadAssocBuildingPeriods } from "@/business/assoc/building-door/application/assoc-building-door";
import { PrismaAssocBuildingDoor } from "@/business/assoc/building-door/infrastructure/prisma-assoc-building-door";
import { AssocBuildingDoorController } from "@/business/assoc/building-door/presentation/assoc-building-door.controller";

// #110 (P2-12): the amendment is NestJS's; the controller is built here as its module builds it.
const assocDoor = (() => { const s = new PrismaAssocBuildingDoor(); return new AssocBuildingDoorController(new ReadAssocBuildingPeriods(s), new AmendAssocBuildingAttachment(s), new ChangeAssocSharedParts(s), new ChangeAssocCommittee(s)); })();
const updateBuildingAttachmentHandler = (req: never, res: Response) => assocDoor.amend(req, res);

const C = "665f0000000000000000c001";
/** The head owner the period row is opened with (the owner's ruling of 23 November 2026, 17:00 section 2). */
const HEAD_OWNER = "d0000000000000000000000a";
const ADMIN = { userId: "665f0000000000000000a001", role: "ADMIN", companyId: C };
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function call(handler: (req: never, res: Response) => unknown, params: object, body: object) {
  let status = 200;
  let out: { success: boolean; data?: Record<string, unknown>; code?: string; error?: unknown; details?: unknown } = { success: false };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: typeof out) {
      out = b;
      return res;
    },
  };
  const req = { params, query: {}, body, user: { id: "665f0000000000000000a001", email: "admin@example.test", role: "ADMIN", name: "Admin", companyId: C }, socket: { remoteAddress: "127.0.0.1" }, connection: { remoteAddress: "127.0.0.1" }, headers: {}, get: () => undefined };
  return Promise.resolve(handler(req as unknown as never, res as unknown as Response)).then(() => ({ status, body: out }));
}

let buildingId: string;
let attachmentId: string;
const audits = () => h.db.all("auditLog").filter((a) => a.entityType === "ASSOC_BUILDING_ATTACHMENT");

beforeEach(async () => {
  h.db = new FakePrisma({ schema: true });
  process.env.ENABLED_MODULES = "assoc";
  h.db.seed("entitlement", { companyId: C, capability: "assoc", status: "active", source: "manual_override", startsOn: new Date("2026-01-01T00:00:00Z"), endsOn: null, trialEndsOn: null });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  h.db.seed("person", { id: HEAD_OWNER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  buildingId = h.db.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false }).id as string;
  const associationId = h.db.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false }).id as string;
  const row = await h.db.runner.$transaction((tx) => openAssocBuildingAttachment(tx, { ownerPersonId: HEAD_OWNER, actor: ADMIN, companyId: C, buildingId, associationId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quorumBasisPoints: 5000 }));
  attachmentId = row.id;
});

describe("the association building PATCH keeps the before-image (Brief 16 review F3)", () => {
  it("a changed voting rule and quorum are audited with what they were", async () => {
    const res = await call(updateBuildingAttachmentHandler as (req: never, res: Response) => unknown, { buildingId }, { votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000 });
    expect(res.status).toBe(200);
    expect(h.db.all("assocBuildingAttachment")[0]).toMatchObject({ id: attachmentId, votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000 });
    expect(audits()).toHaveLength(1);
    expect(audits()[0]).toMatchObject({ action: "UPDATE", entityId: attachmentId, newData: { votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000 } });
    expect(audits()[0].oldData).toMatchObject({ id: attachmentId, votingRule: "BY_QUOTA", quorumBasisPoints: 5000, foundedOn: null, bylawsDocumentId: null });
  });

  it("a second change is audited against the first", async () => {
    const patch = updateBuildingAttachmentHandler as (req: never, res: Response) => unknown;
    await call(patch, { buildingId }, { quorumBasisPoints: 6000 });
    await call(patch, { buildingId }, { quorumBasisPoints: 7500 });
    expect(audits().map((a) => [(a.oldData as { quorumBasisPoints: number }).quorumBasisPoints, (a.newData as { quorumBasisPoints: number }).quorumBasisPoints])).toEqual([
      [5000, 6000],
      [6000, 7500],
    ]);
  });
});

/**
 * The owner's ruling of 23 November 2026, 17:00 section 2: "a building registered through the
 * association door must capture its owner like every other door". The real handler, its zod schema
 * and the service, through the HTTP door: the two owner keys are DECLARED on a schema that is still
 * `.strict()`, the refusals are core's and answer 409 in this door's word ("head owner") rather than
 * 500, and the audit row says who was named.
 */
describe("the association door captures the head owner (ruling of 23 November 2026, 17:00 section 2)", () => {
  const REQUIRED = `Name this building's head owner. Search for them by name, phone or ID; if they are not on record yet, add them here. If the company owns the building itself, choose "This company owns it".`;
  let target: string;
  let unitIds: string[];
  beforeEach(() => {
    const propertyId = h.db.seed("property", { companyId: C, name: "Bakaaro Plot", isDeleted: false }).id as string;
    target = h.db.seed("building", { companyId: C, name: "Bakaaro Court", propertyId, isDeleted: false }).id as string;
    // Ids given, and shaped like ObjectIds: the body's quota lines go through the request schema, which
    // refuses anything else, and the in-memory client's own ids are not that shape.
    unitIds = ["201", "202"].map((unitNumber) => h.db.seed("unit", { id: `665f00000000000000000${unitNumber}`, companyId: C, propertyId, buildingId: target, unitNumber, floorNumber: 2, isDeleted: false }).id as string);
  });
  const post = (extra: object) =>
    call(attachBuildingHandler as (req: never, res: Response) => unknown, { buildingId: target }, { effectiveFrom: "2026-02-01", votingRule: "BY_QUOTA", quotas: unitIds.map((unitId) => ({ unitId, basisPoints: 5000 })), ...extra });
  const rowsOf = () => h.db.all("assocBuildingAttachment").filter((r) => r.buildingId === target);
  const nothingWritten = () => {
    expect(rowsOf()).toEqual([]);
    expect(h.db.all("association")).toHaveLength(1); // the one seeded above: no second Association
    expect(h.db.all("assocUnit")).toEqual([]);
    expect(audits()).toEqual([]);
  };

  it("an attach WITH a head owner records the Person, says RECORDED, answers them by name and audits who was named", async () => {
    const res = await post({ ownerPersonId: HEAD_OWNER });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ buildingId: target, ownerPersonId: HEAD_OWNER, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerOrigin: "RECORDED" });
    expect(rowsOf()).toEqual([expect.objectContaining({ ownerPersonId: HEAD_OWNER, ownerOrigin: "RECORDED" })]);
    expect(audits()).toHaveLength(1);
    expect(audits()[0]).toMatchObject({ action: "CREATE", newData: { ownerPersonId: HEAD_OWNER, headOwnerName: "Hodan Yusuf" } });
    expect(String(audits()[0].description)).toContain("head owner Hodan Yusuf");
  });

  it("'This company owns it' is one click: the Company's own Person is the head owner, one row and no new concept", async () => {
    const res = await post({ companyOwnsIt: true });
    expect(res.status).toBe(201);
    const selves = h.db.all("person").filter((p) => p.isCompanySelf === true);
    expect(selves).toEqual([expect.objectContaining({ companyId: C, name: "Hamar Homes" })]);
    expect(rowsOf()).toEqual([expect.objectContaining({ ownerPersonId: selves[0].id, ownerOrigin: "RECORDED" })]);
    expect(res.body.data).toMatchObject({ ownerPersonId: selves[0].id, ownerName: "Hamar Homes", ownerIsCompanySelf: true, ownerOrigin: "RECORDED" });
  });

  it("an attach naming NOBODY is refused 409 OWNER_REQUIRED in this door's own word, and nothing is written", async () => {
    const res = await post({});
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ success: false, code: "OWNER_REQUIRED", error: REQUIRED });
    nothingWritten();
  });

  it("a Person who is not this Company's live Person is refused by name (409 OWNER_NOT_FOUND), and nothing is written", async () => {
    const theirs = h.db.seed("person", { id: "d00000000000000000000099", companyId: "665f0000000000000000c0ff", kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Theirs", isDeleted: false }).id as string;
    const res = await post({ ownerPersonId: theirs });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      success: false,
      code: "OWNER_NOT_FOUND",
      error: "That head owner is not on this company's records. Search for them by name, phone or ID, or add them here.",
      details: { kind: "ASSOC_BUILDING_ATTACHMENT", ownerPersonId: theirs },
    });
    nothingWritten();
  });

  it("a named person AND the one click together are refused (409 OWNER_AMBIGUOUS), and nothing is written", async () => {
    const res = await post({ ownerPersonId: HEAD_OWNER, companyOwnsIt: true });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ success: false, code: "OWNER_AMBIGUOUS", error: 'Choose either a person as the head owner or "This company owns it", not both.' });
    nothingWritten();
  });

  it("the schema is STILL strict: the owner keys were declared, not the schema loosened - a mistyped key, a malformed id and `companyOwnsIt: false` are each 400", async () => {
    for (const extra of [{ ownerPersonId: HEAD_OWNER, ownerPersonID: HEAD_OWNER }, { ownerPersonId: HEAD_OWNER, headOwnerId: HEAD_OWNER }, { ownerPersonId: "not-an-id" }, { companyOwnsIt: false }]) {
      const res = await post(extra);
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect(res.body).toMatchObject({ success: false, code: "VALIDATION_FAILED" });
    }
    nothingWritten();
  });
});
