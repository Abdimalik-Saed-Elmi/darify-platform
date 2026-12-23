import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * THE OWNER, DRIVEN THROUGH THE REAL HANDLERS (the owner's ruling of 18 November 2026, 21:10 section
 * 5; BUILDINGS-AND-OWNERS section 10). The shape of
 * src/routes/admin/sales/building-attachment-audit.test.ts: the controller, its zod schema and the
 * service, over the in-memory client.
 *
 * WHY IT EXISTS, SAID PLAINLY. The first version of this work had the rule in core, the field on the
 * form, and NOTHING in between: the form sent `ownerPersonId`, the attach schema was not strict, so
 * zod stripped it, and the building was saved with a red asterisk answered and no owner recorded. A
 * money reviewer found it by probing the schemas. Nothing on either side was red, because no test
 * drove a request from the body a form actually sends through to the row that is actually written.
 * This file is that test. It fails if the field is dropped anywhere along the way.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { attachPmBuildingHandler, endPmBuildingHandler } from "@/business/pm/building-attachment.controller";
import { ChangePmBuildingOwner, ReadPmBuildingPeriods } from "@/business/pm/building-door/application/pm-building-door";
import { PrismaPmBuildingDoor } from "@/business/pm/building-door/infrastructure/prisma-pm-building-door";
import { PmBuildingDoorController } from "@/business/pm/building-door/presentation/pm-building-door.controller";

// #110 (P2-12): the periods read and the owner change are NestJS's; the controller is built here as its module builds it.
const pmDoor = (() => { const store = new PrismaPmBuildingDoor(); return new PmBuildingDoorController(new ReadPmBuildingPeriods(store), new ChangePmBuildingOwner(store)); })();
const listPmBuildingAttachments = (req: Request, res: Response) => pmDoor.list(req as never, res);
const changePmBuildingOwnerHandler = (req: Request, res: Response) => pmDoor.owner(req as never, res);
import { companySelfPersonId } from "@/business/core/person.service";

const C = "c0000000000000000000000a";
/** Real 24-hex ids: the handler answers 404 for a building id that is not shaped like one. */
const BUILDING = "b0000000000000000000000a";
const UNIT_101 = "e0000000000000000000000a";
const UNIT_102 = "e0000000000000000000000b";
const HODAN = "d0000000000000000000000a";
const CALI = "d0000000000000000000000b";
const ADMIN = { id: "a1", companyId: C, role: "ADMIN", name: "Amina", email: "amina@example.test" };
const MANAGER = { id: "m1", companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test" };

type Answer = { status: number; body: { success: boolean; data?: Record<string, unknown>; code?: string; error?: unknown } };

function call(handler: (req: Request, res: Response) => unknown, params: object, body: object = {}, user: object = ADMIN): Promise<Answer> {
  let status = 200;
  let out: Answer["body"] = { success: false };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Answer["body"]) {
      out = b;
      return res;
    },
  };
  const req = { params, query: {}, body, user, socket: { remoteAddress: "127.0.0.1" }, headers: {}, ip: "127.0.0.1", get: () => undefined };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body: out }));
}

let buildingId: string;
let unitIds: string[];
const ownerRows = () => h.db.all("pmBuildingOwner");
const openOwner = () => ownerRows().find((r) => r.effectiveTo == null);
const audits = () => h.db.all("auditLog").filter((a) => a.entityType === "PM_BUILDING_ATTACHMENT");

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  buildingId = h.db.seed("building", { id: BUILDING, companyId: C, name: "Hodan Tower", isDeleted: false }).id as string;
  unitIds = [
    [UNIT_101, "101"],
    [UNIT_102, "102"],
  ].map(([id, unitNumber]) => h.db.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, isDeleted: false }).id as string);
  h.db.seed("person", { id: HODAN, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  h.db.seed("person", { id: CALI, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Cali Nuur", isDeleted: false });
});

const tick = (body: object = {}) => call(attachPmBuildingHandler, { buildingId }, { effectiveFrom: "2026-01-01", unitIds, ...body });

describe("the building's owner, from the request body to the row (the owner's ruling, 21:10 section 5)", () => {
  it("the owner the form sent is RECORDED, and the audit row names them", async () => {
    const out = await tick({ ownerPersonId: HODAN });
    expect(out.status).toBe(201);
    expect(ownerRows()).toHaveLength(1);
    expect(openOwner()).toMatchObject({ companyId: C, buildingId, ownerPersonId: HODAN, effectiveTo: null, recordedByUserId: "a1" });
    expect(openOwner()?.effectiveFrom).toEqual(new Date("2026-01-01T00:00:00.000Z"));
    // The read shows them, with their name (section 10.4: record them, SHOW them).
    const read = (await call(listPmBuildingAttachments, { buildingId })).body.data as { periods: Array<Record<string, unknown>> };
    expect(read.periods[0]).toMatchObject({ ownerPersonId: HODAN, ownerName: "Hodan Yusuf", ownerIsCompanySelf: false, ownerFrom: "2026-01-01T00:00:00.000Z" });
    // Somebody was asked and answered, and the row says so (schema `BuildingOwnerOrigin`): a query for
    // the attachments nobody was ever asked about must not hand this one back.
    expect(read.periods[0]).toMatchObject({ ownerOrigin: "RECORDED" });
    expect(h.db.all("pmBuildingAttachment")[0]).toMatchObject({ ownerOrigin: "RECORDED" });
    expect(audits()[0]?.description).toContain("Hodan Yusuf");
  });

  it("no owner is REFUSED, and nothing at all is written: not the period, not a unit's role", async () => {
    const out = await tick();
    expect(out.status).toBe(409);
    expect(out.body.code).toBe("OWNER_REQUIRED");
    expect(String(out.body.error)).toContain("This company owns it");
    expect(ownerRows()).toEqual([]);
    expect(h.db.all("pmBuildingAttachment")).toEqual([]);
    expect(h.db.all("rentalUnit")).toEqual([]);
    expect(h.db.all("unitEvent")).toEqual([]);
    expect(audits()).toEqual([]);
  });

  it("a person who is not this company's live Person is refused by name", async () => {
    const theirs = h.db.seed("person", { id: "d00000000000000000000099", companyId: "c000000000000000000000bb", kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Another company's", isDeleted: false });
    expect((await tick({ ownerPersonId: theirs.id })).body.code).toBe("OWNER_NOT_FOUND");
    const gone = h.db.seed("person", { id: "d00000000000000000000098", companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Deleted", isDeleted: true });
    expect((await tick({ ownerPersonId: gone.id })).body.code).toBe("OWNER_NOT_FOUND");
    // An id that is not an id is the schema's refusal, and it never reaches the service.
    expect((await tick({ ownerPersonId: "Hodan Yusuf" })).status).toBe(400);
    expect(h.db.all("pmBuildingAttachment")).toEqual([]);
  });

  it("\"This company owns it\" attaches the company's OWN Person, made on first use: one row, no new concept", async () => {
    const out = await tick({ companyOwnsIt: true });
    expect(out.status).toBe(201);
    expect(openOwner()?.ownerPersonId).toBe(companySelfPersonId(C));
    const self = h.db.all("person").filter((p) => p.isCompanySelf === true);
    expect(self).toHaveLength(1);
    expect(self[0]).toMatchObject({ companyId: C, kind: "ORGANISATION", name: "Hamar Homes" });
    const read = (await call(listPmBuildingAttachments, { buildingId })).body.data as { periods: Array<Record<string, unknown>> };
    expect(read.periods[0]).toMatchObject({ ownerIsCompanySelf: true, ownerName: "Hamar Homes" });
  });

  it("a person AND the one click at once is refused: the two say different things", async () => {
    const out = await tick({ ownerPersonId: HODAN, companyOwnsIt: true });
    expect(out.body.code).toBe("OWNER_AMBIGUOUS");
    expect(h.db.all("pmBuildingAttachment")).toEqual([]);
  });

  it("a manager cannot record an owner, and writes nothing (the route is admin-only; the service checks again)", async () => {
    const out = await call(attachPmBuildingHandler, { buildingId }, { effectiveFrom: "2026-01-01", unitIds, ownerPersonId: HODAN }, MANAGER);
    expect(out.status).toBe(403);
    expect(out.body.code).toBe("NOT_COMPANY_ADMIN");
    expect(h.db.all("pmBuildingAttachment")).toEqual([]);
    expect(ownerRows()).toEqual([]);
  });

  it("a change of owner closes the period on record and opens a new one; the old one stays answerable", async () => {
    await tick({ ownerPersonId: HODAN });
    const out = await call(changePmBuildingOwnerHandler, { buildingId }, { effectiveFrom: "2026-06-01", ownerPersonId: CALI });
    expect(out.status).toBe(200);
    expect(ownerRows()).toHaveLength(2);
    const [first, second] = ownerRows();
    expect(first).toMatchObject({ ownerPersonId: HODAN, endedByUserId: "a1" });
    expect(first.effectiveTo).toEqual(new Date("2026-06-01T00:00:00.000Z"));
    expect(second).toMatchObject({ ownerPersonId: CALI, effectiveTo: null, recordedByUserId: "a1" });
    expect(audits().some((a) => String(a.description).includes("changed to Cali Nuur"))).toBe(true);
    // Nothing of the letting moved: a change of the building's owner is a change of record.
    //
    // READ THIS FOR WHAT IT IS. The `rentalUnit` line is the real one: the tick seeded those rows, so
    // "none closed" is a fact about rows that exist. The three below are empty BEFORE as well as after,
    // so what they prove is that this change CREATES no Mandate, Ownership or journal line - not that
    // it would leave a populated Mandate alone. That it cannot MODIFY one is held elsewhere: the
    // Mandate is not in this file's writers at all, and the owner row's own single-writer pin
    // (src/business/pm/building-owner-single-writer.test.ts) is what forbids an edit.
    expect(h.db.all("rentalUnit").filter((r) => r.effectiveTo != null)).toEqual([]);
    expect(h.db.all("managementMandate")).toEqual([]);
    expect(h.db.all("ownership")).toEqual([]);
    expect(h.db.all("journalLine")).toEqual([]);
    // Naming the same owner again, or a day before the owner on record began, is refused.
    expect((await call(changePmBuildingOwnerHandler, { buildingId }, { effectiveFrom: "2026-07-01", ownerPersonId: CALI })).body.code).toBe("OWNER_UNCHANGED");
    expect((await call(changePmBuildingOwnerHandler, { buildingId }, { effectiveFrom: "2026-05-01", ownerPersonId: HODAN })).body.code).toBe("OWNER_CHANGE_BEFORE_START");
    expect(ownerRows()).toHaveLength(2);
  });

  it("ending the building's period ends the owner period on the same day, and a re-tick opens a new one", async () => {
    await tick({ ownerPersonId: HODAN });
    expect((await call(endPmBuildingHandler, { buildingId }, { effectiveTo: "2026-04-01" })).status).toBe(200);
    expect(openOwner()).toBeUndefined();
    expect(ownerRows()[0].effectiveTo).toEqual(new Date("2026-04-01T00:00:00.000Z"));
    expect(ownerRows()[0].endedByUserId).toBe("a1");
    // An ended attachment answers with no owner on record, and the period is still there.
    const read = (await call(listPmBuildingAttachments, { buildingId })).body.data as { periods: Array<Record<string, unknown>> };
    expect(read.periods[0]).toMatchObject({ effectiveTo: "2026-04-01T00:00:00.000Z", ownerPersonId: HODAN });
    const again = await call(attachPmBuildingHandler, { buildingId }, { effectiveFrom: "2026-05-01", unitIds, ownerPersonId: CALI });
    expect(again.status).toBe(201);
    expect(ownerRows()).toHaveLength(2);
    expect(openOwner()).toMatchObject({ ownerPersonId: CALI });
  });
});
