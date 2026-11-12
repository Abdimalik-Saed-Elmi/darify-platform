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
import { openAssocBuildingAttachment } from "@/areas/assoc/building-attachment.service";
import { updateBuildingAttachmentHandler } from "./BuildingAttachmentController";

const C = "665f0000000000000000c001";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function call(handler: (req: never, res: Response) => unknown, params: object, body: object) {
  let status = 200;
  let out: { success: boolean; data?: Record<string, unknown>; code?: string } = { success: false };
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
  buildingId = h.db.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false }).id as string;
  const associationId = h.db.seed("association", { companyId: C, name: "Hodan Tower Owners", isDeleted: false }).id as string;
  const row = await h.db.runner.$transaction((tx) => openAssocBuildingAttachment(tx, { companyId: C, buildingId, associationId, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quorumBasisPoints: 5000 }));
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
