import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 17 (owner's ruling: unit photographs, same fix as the building photographs). With no object
 * store configured, uploadFile returns `fallback://...`, which no browser can load. A small web image
 * is then kept as a data URL on the unit and its Documents. With a real store the URL is the store's
 * and is not touched. Invented data only.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));

import { UploadUnitGallery, UploadUnitImage } from "./unit-pictures";
import { PrismaUnitRepository } from "../infrastructure/prisma-unit.repository";
import { SpacesUnitPictureStore } from "../infrastructure/spaces-unit-picture-store";
import { UnitRuleError } from "../domain/unit";
import { pmUnitFacts } from "@/business/pm/unit-facts";
import { browserUrlForUploadedImage as shared } from "@/utils/uploaded-image-url";

/*
 * #108: the upload handlers are NestJS's application services now (UnitCompanyController.ts is deleted); this file
 * moved with them and drives them through their real repository and picture store, as the module binds them.
 */
const writable = { readOnlyReason: async () => null };
const store = new SpacesUnitPictureStore();
const repo = new PrismaUnitRepository(pmUnitFacts);
const ACTOR = { userId: "000000000000000000000a5e", role: "ADMIN", companyId: "0000000000000000000000c0" };
const C = {
  uploadUnitImage: (files: unknown[], unitId = "0000000000000000000000d1") =>
    new UploadUnitImage(repo, store, writable).execute({ actor: ACTOR, companyId: ACTOR.companyId, unitId, files: files as never }),
  uploadUnitGallery: (files: unknown[], unitId = "0000000000000000000000d1") =>
    new UploadUnitGallery(repo, store, writable).execute({ actor: ACTOR, companyId: ACTOR.companyId, unitId, files: files as never }),
};

const COMPANY = "0000000000000000000000c0";
const USER = "000000000000000000000a5e";
const BUILDING = "0000000000000000000000b1";
const UNIT = "0000000000000000000000d1";

// A 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const file = (over: Record<string, unknown> = {}) => ({ fieldname: "image", originalname: "front.png", mimetype: "image/png", size: PNG.length, buffer: PNG, ...over });

/** The service's answer as the controller maps it: the value, or the rule refusal's status. */
async function call<T>(run: () => Promise<T>): Promise<{ status: number; value?: T }> {
  try {
    return { status: 200, value: await run() };
  } catch (e) {
    if (e instanceof UnitRuleError) return { status: e.statusCode };
    throw e;
  }
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: COMPANY, name: "Demo", country: "Somalia", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("user", { id: USER, companyId: COMPANY, role: "ADMIN", name: "Ayan", email: "a@x.test", isDeleted: false, isActive: true });
  h.db.seed("building", { id: BUILDING, companyId: COMPANY, name: "Dayax Apartments", isDeleted: false, isActive: true });
  h.db.seed("unit", { id: UNIT, companyId: COMPANY, buildingId: BUILDING, unitNumber: "A1", isDeleted: false, isActive: true });
});

const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;

describe("uploaded unit photographs are loadable by a browser (brief 17)", () => {
  it("with no object store, the cover photograph is kept as a data URL on the unit and its Document, never fallback://", async () => {
    const r = await call(() => C.uploadUnitImage([file()]));
    expect(r.status).toBe(200);
    expect(r.value).toBe(DATA_PNG);
    expect((await h.db.asGlobalClient.unit.findFirst({ where: { id: UNIT } }))?.imageUrl).toBe(DATA_PNG);
    expect(await h.db.asGlobalClient.document.findFirst({ where: { unitId: UNIT, type: "UNIT_COVER" } })).toMatchObject({ url: DATA_PNG });
  });

  it("gallery photographs are the same", async () => {
    const r = await call(() => C.uploadUnitGallery([file({ fieldname: "gallery", originalname: "lounge.png" }), file({ fieldname: "gallery_1", originalname: "kitchen.png" })]));
    expect(r.status).toBe(200);
    expect(r.value!.map((d: { url: string }) => d.url)).toEqual([DATA_PNG, DATA_PNG]);
    const docs = await h.db.asGlobalClient.document.findMany({ where: { unitId: UNIT, type: "UNIT_GALLERY" } });
    expect(docs.map((d: { url: string }) => d.url)).toEqual([DATA_PNG, DATA_PNG]);
  });

  it("a unit of another company is still refused and nothing is stored", async () => {
    h.db.seed("unit", { id: "0000000000000000000000d2", companyId: "0000000000000000000000c9", unitNumber: "Z9", isDeleted: false, isActive: true });
    const out = await call(() => C.uploadUnitImage([file()], "0000000000000000000000d2"));
    expect(out.status).toBe(404);
    expect(await h.db.asGlobalClient.document.findFirst({ where: { unitId: "0000000000000000000000d2" } })).toBeNull();
  });

  it("the unit picture store answers the kernel's one browser-URL function (the building photographs use it too)", () => {
    expect(store.browserUrl("fallback://x.png", file() as never)).toBe(shared("fallback://x.png", file() as never));
  });

  it("only a small web image: a larger one or another type keeps the URL it was given; a real store URL is untouched", () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    expect(shared("fallback://x-big.png", { mimetype: "image/png", buffer: big })).toBe("fallback://x-big.png");
    expect(shared("fallback://x-plan.pdf", { mimetype: "application/pdf", buffer: PNG })).toBe("fallback://x-plan.pdf");
    const stored = "https://fra1.digitaloceanspaces.com/skyport-documents/companies/c0/front.png";
    expect(shared(stored, { mimetype: "image/png", buffer: PNG })).toBe(stored);
  });
});
