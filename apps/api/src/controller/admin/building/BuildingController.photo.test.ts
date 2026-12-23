import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 17 (owner's ruling: uploaded building photographs render as broken images). With no object
 * store configured, uploadFile returns `fallback://...`, which no browser can load. A small web image
 * is then kept as a data URL, so the building page, the list and the association page (which read the
 * same imageUrl and Documents) show it. With a real store the URL is the store's and is not touched.
 * Invented data only.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));

import * as C from "./BuildingController";
import { BuildingController as NestBuildingController } from "@/business/core/building/presentation/building.controller";
import { UploadBuildingCover, UploadBuildingGallery } from "@/business/core/building/application/upload-building-pictures";
import { PrismaBuildingRepository } from "@/business/core/building/infrastructure/prisma-building.repository";
import { ObjectStoreBuildingPictures } from "@/business/core/building/infrastructure/object-store.building-pictures";

// #107 (B2/B3): the picture uploads are NestJS's now; these calls go through its controller and services, wired
// as building.module.ts wires them (the Company writable: its guard is the route's, not under test here). The URL
// rule itself (browserUrlForUploadedImage) is still exported from BuildingController for the unit photographs.
const writable = { readOnlyReason: async () => null };
const nest = new NestBuildingController(
  undefined as never,
  undefined as never,
  undefined as never,
  new UploadBuildingCover(new PrismaBuildingRepository(), new ObjectStoreBuildingPictures(), writable),
  new UploadBuildingGallery(new PrismaBuildingRepository(), new ObjectStoreBuildingPictures(), writable),
  undefined as never,
);
const uploadBuildingImage = (req: never, res: never) => nest.uploadCover(req, res);
const uploadBuildingGallery = (req: never, res: never) => nest.uploadGallery(req, res);

const COMPANY = "0000000000000000000000c0";
const USER = "000000000000000000000a5e";
const BUILDING = "0000000000000000000000b1";

// A 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const file = (over: Record<string, unknown> = {}) => ({ fieldname: "image", originalname: "front.png", mimetype: "image/png", size: PNG.length, buffer: PNG, ...over });

function call(handler: (req: never, res: never) => Promise<unknown> | unknown, files: unknown[]) {
  const out: { status: number; json?: any } = { status: 0 };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(v: unknown) {
      out.json = v;
      return this;
    },
  } as unknown as Response;
  const req = { params: { buildingId: BUILDING }, body: {}, query: {}, files, user: { id: USER, email: "staff@example.invalid", role: "ADMIN", companyId: COMPANY } } as unknown as Request;
  return Promise.resolve(handler(req as never, res as never)).then(() => out);
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: COMPANY, name: "Demo", country: "Somalia", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("user", { id: USER, companyId: COMPANY, role: "ADMIN", name: "Ayan", email: "a@x.test", isDeleted: false, isActive: true });
  h.db.seed("building", { id: BUILDING, companyId: COMPANY, name: "Dayax Apartments", isDeleted: false, isActive: true });
});

const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;

describe("uploaded building photographs are loadable by a browser (brief 17)", () => {
  it("with no object store, the cover photograph is kept as a data URL on the building and its Document, never fallback://", async () => {
    const r = await call(uploadBuildingImage, [file()]);
    expect(r.status).toBe(200);
    expect(r.json.url).toBe(DATA_PNG);
    expect((await h.db.asGlobalClient.building.findFirst({ where: { id: BUILDING } }))?.imageUrl).toBe(DATA_PNG);
    expect(await h.db.asGlobalClient.document.findFirst({ where: { buildingId: BUILDING, type: "BUILDING_COVER" } })).toMatchObject({ url: DATA_PNG });
  });

  it("gallery photographs are the same", async () => {
    const r = await call(uploadBuildingGallery, [file({ fieldname: "gallery", originalname: "lobby.png" }), file({ fieldname: "gallery_1", originalname: "roof.png" })]);
    expect(r.status).toBe(200);
    expect(r.json.data.map((d: { url: string }) => d.url)).toEqual([DATA_PNG, DATA_PNG]);
  });

  it("only a small web image: a larger one or another type keeps the URL it was given", () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    expect(C.browserUrlForUploadedImage("fallback://x-big.png", { mimetype: "image/png", buffer: big })).toBe("fallback://x-big.png");
    expect(C.browserUrlForUploadedImage("fallback://x-deed.pdf", { mimetype: "application/pdf", buffer: PNG })).toBe("fallback://x-deed.pdf");
    expect(C.browserUrlForUploadedImage("fallback://x-logo.svg", { mimetype: "image/svg+xml", buffer: PNG })).toBe("fallback://x-logo.svg");
    expect(C.browserUrlForUploadedImage("fallback://x-empty.png", { mimetype: "image/png", buffer: Buffer.alloc(0) })).toBe("fallback://x-empty.png");
  });

  it("with a real object store the stored https URL is returned untouched", () => {
    const stored = "https://fra1.digitaloceanspaces.com/skyport-documents/companies/c0/front.png";
    expect(C.browserUrlForUploadedImage(stored, { mimetype: "image/png", buffer: PNG })).toBe(stored);
  });
});
