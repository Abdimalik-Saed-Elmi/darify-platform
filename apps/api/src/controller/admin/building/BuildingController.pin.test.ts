import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 17 (owner's ruling R10-C5): the building's map pin, through the handlers, on FakePrisma.
 * The pin is set by the create and edit calls (a body field `pin`), read by ONE new call
 * (GET /buildings/:id/location), and appears in no existing response. Invented data only.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: async () => undefined }));
vi.mock("@/utils/plan-limits", async (importActual) => ({ ...(await importActual<typeof import("@/utils/plan-limits")>()), checkPlanLimit: async () => undefined }));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));

import { registerCompanyCountryReader } from "@/areas/core/address/company-country-port";
import { readCompanyCountry } from "@/areas/platform/company-country";
import * as C from "./BuildingController";

const COMPANY = "0000000000000000000000c0";
const OTHER_COMPANY = "0000000000000000000000c1";
const USER = "000000000000000000000a5e";

function call(handler: (req: never, res: never) => Promise<unknown> | unknown, params: Record<string, string>, body: unknown = {}, extra: Record<string, unknown> = {}) {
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
  const req = { params, body, query: {}, originalUrl: "/api/v1/admin/buildings", get: () => undefined, user: { id: USER, email: "staff@example.invalid", role: "ADMIN", companyId: COMPANY }, ...extra } as unknown as Request;
  return Promise.resolve(handler(req as never, res as never)).then(() => out);
}

const MOGADISHU = { latitude: 2.0371, longitude: 45.3438, accuracyM: 8 };

async function register(body: Record<string, unknown> = {}) {
  const r = await call(C.createBuilding, {}, { name: "Waberi Heights", ...body });
  return r;
}

beforeEach(() => {
  registerCompanyCountryReader(readCompanyCountry);
  h.db = new FakePrisma({ schema: true });
  // The handlers refuse an id that is not 24 hex characters, so the fake hands out ObjectId-shaped ids.
  let seq = 0;
  h.db.nextId = () => (++seq).toString(16).padStart(24, "0");
  h.db.seed("company", { id: COMPANY, name: "Demo", country: "Somalia", currency: "USD", isActive: true, isDeleted: false });
  h.db.seed("company", { id: OTHER_COMPANY, name: "Other", country: "Somalia", currency: "USD", isActive: true, isDeleted: false });
});

describe("a building's map pin (R10-C5)", () => {
  it("registering a building with a pin keeps it on the Address and the new read returns it", async () => {
    const created = await register({ country: "Somalia", city: "Mogadishu", pin: MOGADISHU });
    expect(created.status).toBe(201);
    const id = created.json.data.id as string;

    const read = await call(C.getBuildingLocation, { buildingId: id });
    expect(read.status).toBe(200);
    expect(read.json).toEqual({ success: true, data: { country: "Somalia", pin: { latitude: 2.0371, longitude: 45.3438, accuracyM: 8 }, defaultCountry: "Somalia" } });

    // The precision is kept at entry, as the title chain keeps it.
    const address = await h.db.asGlobalClient.address.findFirst({ where: { companyId: COMPANY } });
    expect(address).toMatchObject({ latitude: 2.0371, longitude: 45.3438, coordinateAccuracyM: 8, coordinateDecimals: 4 });
  });

  it("no existing response gains a field: the create, edit, get and list answers carry no pin", async () => {
    const created = await register({ pin: MOGADISHU });
    const id = created.json.data.id as string;
    const edited = await call(C.updateBuilding, { buildingId: id }, { notes: "n", pin: MOGADISHU });
    const got = await call(C.getBuildingById, { buildingId: id });
    const list = await call(C.getAllBuildings, {});
    for (const r of [created.json.data, edited.json.data, got.json.data, list.json.data[0]]) {
      expect(Object.keys(r)).not.toContain("pin");
      expect(Object.keys(r)).not.toContain("latitude");
      expect(Object.keys(r)).not.toContain("longitude");
    }
  });

  it("a building with no pin reads pin null, and the Company's country is the default (Somalia when none is set)", async () => {
    const id = (await register({ country: "Kenya" })).json.data.id as string;
    expect((await call(C.getBuildingLocation, { buildingId: id })).json.data).toEqual({ country: "Kenya", pin: null, defaultCountry: "Somalia" });

    h.db.seed("company", { id: "0000000000000000000000c2", name: "Nairobi Co", country: "Kenya", currency: "USD", isActive: true, isDeleted: false });
    h.db.seed("building", { id: "0000000000000000000000b2", companyId: "0000000000000000000000c2", name: "Westlands", isDeleted: false, isActive: true });
    const other = await call(C.getBuildingLocation, { buildingId: "0000000000000000000000b2" }, {}, { user: { id: USER, role: "ADMIN", companyId: "0000000000000000000000c2" } });
    expect(other.json.data).toEqual({ country: null, pin: null, defaultCountry: "Kenya" });

    h.db.seed("company", { id: "0000000000000000000000c3", name: "No Country Co", country: "", currency: "USD", isActive: true, isDeleted: false });
    h.db.seed("building", { id: "0000000000000000000000b3", companyId: "0000000000000000000000c3", name: "Hamar", isDeleted: false, isActive: true });
    const none = await call(C.getBuildingLocation, { buildingId: "0000000000000000000000b3" }, {}, { user: { id: USER, role: "ADMIN", companyId: "0000000000000000000000c3" } });
    expect(none.json.data.defaultCountry).toBe("Somalia");
  });

  it("an edit that sends no pin changes nothing; a new reading replaces it; null clears it; null on no pin is a no-op", async () => {
    const id = (await register({ pin: MOGADISHU })).json.data.id as string;
    const pinOf = async () => (await call(C.getBuildingLocation, { buildingId: id })).json.data.pin;

    // Editing the address text and other fields keeps the pin (the Address is re-synced from the old fields).
    expect((await call(C.updateBuilding, { buildingId: id }, { city: "Hodan", streetAddress: "Maka Al Mukarama Rd", notes: "x" })).status).toBe(200);
    expect(await pinOf()).toEqual({ latitude: 2.0371, longitude: 45.3438, accuracyM: 8 });

    // A pin on its own is a valid edit and replaces the reading.
    expect((await call(C.updateBuilding, { buildingId: id }, { pin: { latitude: "2.05", longitude: "45.35" } })).status).toBe(200);
    expect(await pinOf()).toEqual({ latitude: 2.05, longitude: 45.35, accuracyM: null });

    expect((await call(C.updateBuilding, { buildingId: id }, { pin: null })).status).toBe(200);
    expect(await pinOf()).toBeNull();
    expect((await call(C.updateBuilding, { buildingId: id }, { pin: null })).status).toBe(200);
    expect(await pinOf()).toBeNull();
  });

  it("a pin outside the country is refused before anything is saved, with the title chain's words and a code", async () => {
    const refused = await register({ pin: { latitude: 45.3438, longitude: 2.0371 } });
    expect(refused.status).toBe(400);
    expect(refused.json.code).toBe("PIN_OUT_OF_COUNTRY");
    expect(refused.json.error).toContain("outside Somalia");
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: COMPANY } })).toBe(0);

    const id = (await register({ pin: MOGADISHU })).json.data.id as string;
    const edit = await call(C.updateBuilding, { buildingId: id }, { notes: "changed", pin: { latitude: 45.3, longitude: 2.0 } });
    expect([edit.status, edit.json.code]).toEqual([400, "PIN_OUT_OF_COUNTRY"]);
    expect((await call(C.getBuildingById, { buildingId: id })).json.data.notes).not.toBe("changed");
    expect((await call(C.getBuildingLocation, { buildingId: id })).json.data.pin).toEqual({ latitude: 2.0371, longitude: 45.3438, accuracyM: 8 });
  });

  it("a building in another country is checked against that country: only Somalia is boxed", async () => {
    const r = await register({ country: "Kenya", pin: { latitude: -1.2921, longitude: 36.8219 } });
    expect(r.status).toBe(201);
    // ...and when the edit changes the country to Somalia in the same call, the Somalia box applies.
    const edit = await call(C.updateBuilding, { buildingId: r.json.data.id }, { country: "Somalia", pin: { latitude: -1.2921, longitude: 36.8219 } });
    expect(edit.json.code).toBe("PIN_OUT_OF_COUNTRY");
  });

  it("a malformed pin is a 400 in the existing field-errors shape", async () => {
    for (const pin of [{ latitude: 120, longitude: 45 }, { latitude: 2 }, { latitude: null, longitude: 45 }, { latitude: 2, longitude: 45, accuracyM: -1 }, { latitude: 2, longitude: 45, decimals: 9 }, "2,45"]) {
      const r = await register({ pin });
      expect([r.status, Object.keys(r.json.error)], JSON.stringify(pin)).toEqual([400, ["pin"]]);
    }
  });

  it("the read is Company-scoped and manager-scoped, and a bad id is a plain 404", async () => {
    const id = (await register({ pin: MOGADISHU })).json.data.id as string;
    const foreign = await call(C.getBuildingLocation, { buildingId: id }, {}, { user: { id: USER, role: "ADMIN", companyId: OTHER_COMPANY } });
    expect([foreign.status, foreign.json.code]).toEqual([404, "BUILDING_NOT_FOUND"]);
    expect((await call(C.getBuildingLocation, { buildingId: "not-an-id" })).status).toBe(404);
    expect((await call(C.getBuildingLocation, { buildingId: "0000000000000000000000ff" })).status).toBe(404);

    const denied = await call(C.getBuildingLocation, { buildingId: id }, {}, { managerScope: { companyId: COMPANY, buildingIds: ["0000000000000000000000ee"] } });
    expect([denied.status, denied.json.code]).toEqual([403, "BUILDING_ACCESS_DENIED"]);
    const allowed = await call(C.getBuildingLocation, { buildingId: id }, {}, { managerScope: { companyId: COMPANY, buildingIds: [id] } });
    expect(allowed.status).toBe(200);
  });

  it("a deleted building has no location to read", async () => {
    const id = (await register({ pin: MOGADISHU })).json.data.id as string;
    await h.db.asGlobalClient.building.update({ where: { id }, data: { isDeleted: true } });
    expect((await call(C.getBuildingLocation, { buildingId: id })).status).toBe(404);
  });
});

describe("the default country for a new building (owner's ruling of 14 November)", () => {
  it("is the Company's country when it has one, else Somalia, and never another Company's", async () => {
    h.db.seed("company", { id: "0000000000000000000000c2", name: "Nairobi Co", country: "Kenya", currency: "USD", isActive: true, isDeleted: false });
    h.db.seed("company", { id: "0000000000000000000000c3", name: "No Country Co", country: "", currency: "USD", isActive: true, isDeleted: false });
    const as = (companyId: string) => call(C.getBuildingLocationDefaults, {}, {}, { user: { id: USER, role: "ADMIN", companyId } });
    expect(await as("0000000000000000000000c2")).toEqual({ status: 200, json: { success: true, data: { defaultCountry: "Kenya" } } });
    expect((await as("0000000000000000000000c3")).json.data).toEqual({ defaultCountry: "Somalia" });
    // The demo Company is Somalia; the Kenyan Company's answer above did not come from it, and this one is not Kenya's.
    expect((await as(COMPANY)).json.data).toEqual({ defaultCountry: "Somalia" });
    expect((await as(OTHER_COMPANY)).json.data).toEqual({ defaultCountry: "Somalia" });
  });

  it("agrees with the location read's defaultCountry", async () => {
    const id = (await register({ country: "Kenya" })).json.data.id as string;
    const read = await call(C.getBuildingLocation, { buildingId: id });
    const defaults = await call(C.getBuildingLocationDefaults, {});
    expect(defaults.json.data.defaultCountry).toBe(read.json.data.defaultCountry);
  });
});
