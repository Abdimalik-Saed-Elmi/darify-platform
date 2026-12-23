import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 9 AC (R6-H-6, ADR-047(b), CONTRACT-REVIEW 5.6): title evidence through its handlers on
 * FakePrisma. The Spaces module is the real one (unconfigured here, so its fallback), except that
 * `generateSignedUrl` is replaced by a recognisable stub and `uploadFile` is wrapped to record its
 * arguments. The mocked-S3 checks of the upload itself are in src/lib/digitalocean-spaces.private.test.ts.
 * Invented data only.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma, uploads: [] as unknown[][] }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));
vi.mock("@/lib/digitalocean-spaces", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/digitalocean-spaces")>();
  return {
    ...real,
    uploadFile: async (...args: Parameters<typeof real.uploadFile>) => {
      h.uploads.push(args);
      return real.uploadFile(...args);
    },
    generateSignedUrl: async (url: string, expiresIn = 3600) => `${url}?signed=1&expires=${expiresIn}`,
  };
});

// #194 (P2-15): the title chain itself is NestJS's; the controller is built here as its module builds it, under the
// names the Express handlers had (the double-sale check and the holds are still Express's).
import * as ExpressTitle from "./TitleController";
import { SalesTitle } from "@/business/sales/title-chain/application/sales-title";
import { PrismaSalesTitle } from "@/business/sales/title-chain/infrastructure/prisma-sales-title";
import { SalesTitleController } from "@/business/sales/title-chain/presentation/sales-title.controller";
const salesTitle = new SalesTitleController(new SalesTitle(new PrismaSalesTitle()));
type H = (req: never, res: never) => Promise<void> | void;
const nestTitle = {
  getRules: ((req, res) => salesTitle.rules(req, res)) as H,
  getChainForUnit: ((req, res) => salesTitle.unitChain(req, res)) as H,
  createChainForUnit: ((req, res) => salesTitle.createChain(req, res)) as H,
  getChain: ((req, res) => salesTitle.chain(req, res)) as H,
  updateChain: ((req, res) => salesTitle.updateChain(req, res)) as H,
  addLink: ((req, res) => salesTitle.addLink(req, res)) as H,
  addEvidence: ((req, res) => salesTitle.addEvidence(req, res)) as H,
  getCompleteness: ((req, res) => salesTitle.completeness(req, res)) as H,
};
const C = { ...ExpressTitle, ...nestTitle };
import { activeCompanyCurrency } from "@/services/company-currency";
import { GetCompanyUnit } from "@/business/core/unit/application/read-units";
import { PrismaUnitRepository } from "@/business/core/unit/infrastructure/prisma-unit.repository";
import { unitFound } from "@/business/core/unit/presentation/unit.response";
import { pmUnitFacts } from "@/business/pm/unit-facts";
// #108: the Unit page is NestJS's (src/business/core/unit); its service is composed as the composition root composes it
// (kernel split K-C6: the Company currency handed in), and answered through the controller's own mapper.
const unitPage = new GetCompanyUnit(new PrismaUnitRepository(pmUnitFacts), pmUnitFacts, activeCompanyCurrency);
const getCompanyUnitById = async (req: Request, res: Response) => {
  const user = (req as unknown as { user: { id: string; role: string; companyId: string } }).user;
  const data = await unitPage.execute({ actor: { userId: user.id, role: user.role, companyId: user.companyId }, companyId: user.companyId, unitId: req.params.unitId as string });
  res.status(200).json(unitFound(data));
};
import { recordDocument } from "@/business/core/document/document.service";
import { PRIVATE_URL_TTL_SECONDS } from "@/lib/digitalocean-spaces";

const COMPANY = "0000000000000000000000c0";
const USER = "000000000000000000000a5e";

function call(handler: (req: never, res: never) => Promise<unknown> | unknown, params: Record<string, string>, body: unknown = {}, file?: unknown) {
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
  const req = { params, body, query: {}, file, user: { id: USER, email: "staff@example.invalid", role: "ADMIN", companyId: COMPANY } } as unknown as Request;
  return Promise.resolve(handler(req as never, res as never)).then(() => out);
}

async function setUp() {
  h.db = new FakePrisma({ schema: true });
  h.uploads.length = 0;
  const g = h.db.asGlobalClient;
  const building = await g.building.create({ data: { companyId: COMPANY, name: "Invented Block", address: "1 Invented Road", city: "Mogadishu", country: "Somalia", floors: 2 } });
  const unit = await g.unit.create({ data: { companyId: COMPANY, buildingId: building.id, unitNumber: "PLOT-9", floorNumber: 0 } });
  const chain = await call(C.createChainForUnit, { unitId: unit.id }, { plotNumber: "9" });
  expect(chain.status).toBe(201);
  const link = await call(C.addLink, { chainId: chain.json.data.chain.id }, { owner: { identity: { name: "Seller Invented", nationalId: "SO55556666" } }, acquiredOn: "2014-03-01" });
  return { g, unit, chainId: chain.json.data.chain.id as string, linkId: link.json.data.id as string };
}

describe("title evidence is private, signed on read (brief 9 AC)", () => {
  it("an existing PUBLIC documentId attached as evidence is refused (422 DOCUMENT_NOT_PRIVATE), and nothing is recorded", async () => {
    const { g, unit, chainId, linkId } = await setUp();
    // a Unit document uploaded through the PM screens: public-read, no visibility written
    const pmDoc = await g.document.create({ data: { companyId: COMPANY, uploadedById: USER, name: "id scan", fileName: "id-scan-witness.jpg", type: "UNIT_DOCUMENT", url: "https://spaces.invalid/b/units/c/other/x-id-scan-witness.jpg", fileSize: 1, fileType: "image/jpeg", unitId: unit.id } });
    const refused = await call(C.addEvidence, { chainId }, { kind: "WITNESS", titleLinkId: linkId, person: { identity: { name: "Witness Invented", nationalId: "SO77778888" } }, documentId: pmDoc.id });
    expect(refused.status).toBe(422);
    expect(refused.json.code).toBe("DOCUMENT_NOT_PRIVATE");
    expect(await g.titleEvidence.count({})).toBe(0);
    // an explicit `visibility: null` (written by recordDocument for a public row) is refused too
    const nullDoc = await g.document.create({ data: { companyId: COMPANY, uploadedById: USER, name: "n", fileName: "n.pdf", type: "UNIT_DOCUMENT", url: "https://spaces.invalid/b/n.pdf", fileSize: 1, fileType: "application/pdf", unitId: unit.id, visibility: null } });
    expect((await call(C.addEvidence, { chainId }, { kind: "TAX_RECEIPT", documentId: nullDoc.id })).status).toBe(422);
    // a Document of another Company is still the service's 404, as before
    expect((await call(C.addEvidence, { chainId }, { kind: "TAX_RECEIPT", documentId: "0000000000000000000000ff" })).status).toBe(404);
  });

  it("an uploaded file goes up private with no filename in its URL, is recorded PRIVATE, and is read back signed", async () => {
    const { g, unit, chainId, linkId } = await setUp();
    const file = { originalname: "passport-ahmed-warsame.jpg", mimetype: "image/jpeg", size: 3, buffer: Buffer.from("jpg"), fieldname: "file" };
    const up = await call(C.addEvidence, { chainId }, { kind: "WITNESS", titleLinkId: linkId, person: JSON.stringify({ identity: { name: "Witness Invented", nationalId: "SO77778888" } }) }, file);
    expect(up.status).toBe(201);
    expect(h.uploads).toHaveLength(1);
    expect((h.uploads[0][3] as { visibility?: string }).visibility).toBe("private");

    const stored = await g.document.findFirst({ where: { id: up.json.data.documentId } });
    expect(stored).toMatchObject({ visibility: "PRIVATE", type: "TITLE_WITNESS", unitId: unit.id });
    expect(stored!.url).toMatch(/^fallback:\/\/private\/units\//);
    expect(stored!.url.toLowerCase()).not.toContain("ahmed");

    // the chain view (title-chain.service read site) returns the signed URL, never the stored one
    const view = await call(C.getChain, { chainId });
    const doc = view.json.data.evidence[0].document;
    expect(doc.url).toBe(`${stored!.url}?signed=1&expires=${PRIVATE_URL_TTL_SECONDS}`);

    // so does the Unit documents list (the Unit page, src/business/core/unit), which keeps its shape
    const unitRes = await call(getCompanyUnitById, { unitId: unit.id });
    expect(unitRes.status).toBe(200);
    const listed = unitRes.json.data.documents.find((d: { id: string }) => d.id === stored!.id);
    expect(listed.url).toBe(`${stored!.url}?signed=1&expires=${PRIVATE_URL_TTL_SECONDS}`);
    // (FakePrisma does not apply a select nested in an include, so the exact field list is the real
    // client's; what this handler adds, `visibility`, is dropped before the response.)
    expect(listed).not.toHaveProperty("visibility");
  });

  it("a public Unit document in the Unit documents list keeps its stored URL, unsigned", async () => {
    const { g, unit } = await setUp();
    const pub = await g.document.create({ data: { companyId: COMPANY, uploadedById: USER, name: "photo", fileName: "front.jpg", type: "UNIT_DOCUMENT", url: "https://spaces.invalid/b/units/c/other/x-front.jpg", fileSize: 1, fileType: "image/jpeg", unitId: unit.id } });
    const unitRes = await call(getCompanyUnitById, { unitId: unit.id });
    const listed = unitRes.json.data.documents.find((d: { id: string }) => d.id === pub.id);
    expect(listed.url).toBe(pub.url);
    expect(listed).not.toHaveProperty("visibility");
  });

  it("core recordDocument refuses a TITLE_* Document that is not private", async () => {
    h.db = new FakePrisma({ schema: true });
    const base = { companyId: COMPANY, uploadedById: USER, name: "x", fileName: "x.pdf", type: "TITLE_SALE_DEED", url: "https://spaces.invalid/b/x.pdf", fileSize: 1, fileType: "application/pdf" };
    await expect(recordDocument(h.db.asGlobalClient as never, base)).rejects.toMatchObject({ code: "DOCUMENT_NOT_PRIVATE", statusCode: 422 });
    const ok = await recordDocument(h.db.asGlobalClient as never, { ...base, visibility: "PRIVATE" });
    expect((await h.db.asGlobalClient.document.findFirst({ where: { id: ok.id } }))!.visibility).toBe("PRIVATE");
    // a non-title Document is unaffected, and gets an explicit null
    const pm = await recordDocument(h.db.asGlobalClient as never, { ...base, type: "UNIT_COVER" });
    expect((await h.db.asGlobalClient.document.findFirst({ where: { id: pm.id } }))!.visibility).toBeNull();
  });
});
