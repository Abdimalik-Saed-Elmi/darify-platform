import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 8 H: the title and hold endpoints through their handlers, on FakePrisma (as the golden
 * master drives handlers). Invented data only.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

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

const COMPANY = "0000000000000000000000c0";
const USER = "000000000000000000000a5e";
/** brief 9 SA (R6-H-5): a second admin, who never worked on the deals, clears holds. */
const CLEARER = "000000000000000000c1ea01";
let asUser = USER;

function call(handler: (req: never, res: never) => Promise<unknown> | unknown, params: Record<string, string>, body: unknown = {}, query: Record<string, string> = {}, file?: unknown) {
  const out: { status: number; json?: any; text?: string; headers: Record<string, string> } = { status: 0, headers: {} };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(v: unknown) {
      out.json = v;
      return this;
    },
    send(v: string) {
      out.text = v;
      return this;
    },
    setHeader(k: string, v: string) {
      out.headers[k] = v;
    },
  } as unknown as Response;
  const req = { params, body, query, file, user: { id: asUser, email: "staff@example.invalid", role: "ADMIN", companyId: COMPANY } } as unknown as Request;
  return Promise.resolve(handler(req as never, res as never)).then(() => out);
}

describe("title endpoints (Brief 8 H)", () => {
  it("chain, owners, evidence, completeness; a blocked close gives 409 with a printable hold; a resolution lets it close", async () => {
    h.db = new FakePrisma({ schema: true });
    const g = h.db.asGlobalClient;
    const unit = await g.unit.create({ data: { companyId: COMPANY, unitNumber: "PLOT-1", floorNumber: 0 } });

    const created = await call(C.createChainForUnit, { unitId: unit.id }, { plotNumber: "12", latitude: 2.0469, longitude: 45.3182, address: { locality: "Hodan", city: "Mogadishu" } });
    expect(created.status).toBe(201);
    const chainId = created.json.data.chain.id;
    expect(created.json.data.completeness.score).toBe(10);
    expect((await call(C.createChainForUnit, { unitId: unit.id }, {})).status).toBe(409);
    expect((await call(C.createChainForUnit, { unitId: unit.id }, { latitude: 99 })).status).toBe(400);

    const l1 = await call(C.addLink, { chainId }, { owner: { identity: { name: "Prior Invented", nationalId: "SO11112222" } }, acquiredOn: "2001-01-01", relinquishedOn: "2015-06-01" });
    expect(l1.status).toBe(201);
    const l2 = await call(C.addLink, { chainId }, { owner: { identity: { name: "Seller Invented", nationalId: "SO33334444" } }, acquiredOn: "2015-06-01" });
    expect(l2.json.data.sequence).toBe(2);
    // brief 9 AC: an existing Document attached as evidence must be private (a public one is
    // refused: TitleController.private-acl.test.ts), so the fixture is a private one.
    const doc = await g.document.create({ data: { companyId: COMPANY, uploadedById: USER, name: "deed", fileName: "deed.pdf", type: "TITLE_SALE_DEED", url: "fallback://deed", fileSize: 1, fileType: "application/pdf", unitId: unit.id, visibility: "PRIVATE" } });
    const ev = await call(C.addEvidence, { chainId }, { kind: "SALE_DEED", titleLinkId: l2.json.data.id, documentId: doc.id });
    expect(ev.status).toBe(201);
    expect((await call(C.addEvidence, { chainId }, { kind: "SALE_DEED", documentId: "0000000000000000000000ff" })).status).toBe(404);

    // multipart: the file goes through uploadFile (Spaces unconfigured here, so its fallback) and
    // the core Document service records it, linked to the chain's Unit
    const file = { originalname: "elders.pdf", mimetype: "application/pdf", size: 3, buffer: Buffer.from("pdf"), fieldname: "file" };
    const up = await call(C.addEvidence, { chainId }, { kind: "ELDERS_APPROVAL", issuer: "Invented elders' council" }, {}, file);
    expect(up.status).toBe(201);
    const stored = await g.document.findFirst({ where: { id: up.json.data.documentId } });
    expect(stored).toMatchObject({ unitId: unit.id, type: "TITLE_ELDERS_APPROVAL", uploadedById: USER, companyId: COMPANY });

    const score = await call(C.getCompleteness, { chainId }, {});
    expect(score.json.data.score).toBe(75);
    expect(score.json.data.missing).toContain("No municipal approval with a document.");

    // two buyers on one Unit
    // brief 9 SA (re-check N-3): a hold is cleared only by a login linked to a Person.
    await g.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name: "Second Admin Invented", userId: CLEARER } });
    const b1 = await g.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name: "Buyer One" } });
    const b2 = await g.person.create({ data: { companyId: COMPANY, origin: "RECORDED", name: "Buyer Two" } });
    const d1 = await g.deal.create({ data: { companyId: COMPANY, listingId: COMPANY, unitId: unit.id, buyerPersonId: b1.id, state: "RESERVATION" } });
    const d2 = await g.deal.create({ data: { companyId: COMPANY, listingId: COMPANY, unitId: unit.id, buyerPersonId: b2.id, state: "CLOSING" } });

    const preview = await call(C.previewDoubleSale, { dealId: d2.id }, {});
    expect(preview.json.data.wouldBlock).toBe(true);
    expect(await g.doubleSaleHold.count({})).toBe(0);

    const refused = await call(C.checkDoubleSale, { dealId: d2.id }, {});
    expect(refused.status).toBe(409);
    expect(refused.json.code).toBe("DOUBLE_SALE_BLOCKED");
    expect(refused.json.error).toContain(d1.id);
    const holdId = refused.json.data.hold.id;

    const printed = await call(C.printHold, { holdId }, {});
    expect(printed.headers["Content-Type"]).toMatch(/text\/plain/);
    expect(printed.text).toContain("Buyer One");
    expect(printed.text).toContain("Seller Invented");
    expect((await call(C.listHolds, {}, {}, { status: "OPEN" })).json.data).toHaveLength(1);

    expect((await call(C.checkDoubleSale, { dealId: d2.id }, {})).json.data.hold.id).toBe(holdId);
    expect((await call(C.resolveHold, { holdId }, { outcome: "CLEARED", note: "too short", resolvedOn: new Date().toISOString() })).status).toBe(400);
    // brief 9 SA (R6-H-5): the user who raised the hold cannot clear it; a second admin can.
    const own = await call(C.resolveHold, { holdId }, { outcome: "CLEARED", note: "Buyer One withdrew in writing at the office meeting.", resolvedOn: new Date().toISOString() });
    expect([own.status, own.json.code]).toEqual([403, "HOLD_SELF_CLEARANCE_REFUSED"]);
    asUser = CLEARER;
    const resolved = await call(C.resolveHold, { holdId }, { outcome: "CLEARED", note: "Buyer One withdrew in writing at the office meeting.", resolvedOn: new Date().toISOString() });
    asUser = USER;
    expect(resolved.status).toBe(200);
    expect(resolved.json.data.resolvedByUserId).toBe(CLEARER);
    expect((await call(C.checkDoubleSale, { dealId: d2.id }, {})).status).toBe(200);

    const rules = await call(C.getRules, {}, {});
    expect(rules.json.data.matchThresholds.sameLocationRadiusM).toBe(15);
  });
});
