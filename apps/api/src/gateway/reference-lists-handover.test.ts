import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #189 (P2-14): THE REFERENCE LISTS - EVERY ROUTE - ANSWER EXACTLY WHAT EXPRESS ANSWERED, RAW BYTES.
 *
 *   /admin|manager/units-of-measure                 GET, POST, PATCH /:unitId (the writes: authorize(ADMIN) too)
 *   /admin|manager/suppliers                        GET, POST, PATCH /:supplierId
 *   /admin|manager/inventory/categories             GET, POST, GET/PUT/DELETE /:categoryId
 *   /admin|manager/pos/products/categories          GET, POST, PUT/DELETE /:categoryId
 *
 * The shape of maintenance-handover.test.ts (#163). The reference is a RECORDING (ADR-057):
 * `__recordings__/reference-lists.json` was written by THIS file at the pinned ref - the last commit with these
 * registrations on Express - from the legacy app served directly, after checking that the gateway's fall-through
 * answered the same bytes:
 *
 *   P2_RECORD_REFERENCE_LISTS=1 npx vitest run src/gateway/reference-lists-handover.test.ts
 *
 * Without the variable the gateway's answer to every scenario must equal its recording: status, status message, every
 * raw header IN WIRE ORDER (only `Date` masked) and the body byte for byte - and leave the same rows. It holds what the
 * write comparator cannot: every READ (the lists with their search, includeInactive and counts, the one category read),
 * the two answers a 5xx makes the comparator refuse (a category name or description that is not a string: 500 on both),
 * the manager mount's refusal of the Units of Measure writes, the undecodable :param on each router, HEAD, a preflight,
 * the neighbours still on Express (/inventory/items, /pos/products) and the shared rate limiter's 429. Date is frozen;
 * a real JWT is minted per actor, so the REAL authenticate runs.
 *
 * ensureStockSetup (GET and POST /units-of-measure) keeps a once-per-Company set for the PROCESS, which both arms share
 * here: the Companies below are seeded already set up (units, and every item with a base unit), so it writes nothing on
 * either arm whichever runs first. Its writes are not compared here (see the comparator's bindings.ts exclusion).
 */
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "reference-lists-handover-secret-32chars!";
  return { db: null as unknown as import("@/test-support/fake-prisma").FakePrisma };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("whatsapp-web.js", () => {
  class Client {
    on() {
      return this;
    }
    async initialize() {
      throw new Error("no browser in the gateway test");
    }
    async destroy() {}
    async logout() {}
  }
  class LocalAuth {}
  class MessageMedia {}
  return { Client, LocalAuth, MessageMedia, default: { Client, LocalAuth, MessageMedia } };
});
vi.mock("child_process", async (importActual) => {
  const actual = await importActual<typeof import("child_process")>();
  const execSync = () => Buffer.alloc(0);
  return { ...actual, execSync, default: { ...actual, execSync } };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";

const RECORDING = path.join(__dirname, "__recordings__", "reference-lists.json");
const RECORD = process.env.P2_RECORD_REFERENCE_LISTS === "1";

const C = "665f0000000000000000c001";
const C_OFF = "665f0000000000000000c002";
const B1 = "665f0000000000000000b001";
const UM1 = "665f0000000000000000e101"; // piece
const UM2 = "665f0000000000000000e102"; // box
const UM3 = "665f0000000000000000e103"; // kg, inactive
const UM_OFF = "665f0000000000000000e1ff"; // C_OFF's piece
const S1 = "665f0000000000000000e201"; // BECO
const S2 = "665f0000000000000000e202"; // Hormuud Hardware, inactive
const S_OFF = "665f0000000000000000e2ff";
const IC1 = "665f0000000000000000e301"; // Electrical: one live supply
const IC2 = "665f0000000000000000e302"; // Plumbing: one deleted supply
const IC3 = "665f0000000000000000e303"; // Retired: deleted
const IC4 = "665f0000000000000000e304"; // Seasonal: inactive
const IC_OFF = "665f0000000000000000e3ff";
const PC1 = "665f0000000000000000e401"; // Drinks: one live product
const PC2 = "665f0000000000000000e402"; // Groceries: none
const PC3 = "665f0000000000000000e403"; // Gone: deleted
const PC_OFF = "665f0000000000000000e4ff";
const NONE = "665f0000000000000000e9ff";
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const BAD = "%E0%A4%A"; // a :param that does not decode
const users = {
  admin: { id: "665f0000000000000000a001", email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C },
  adminNoCompany: { id: "665f0000000000000000a002", email: "nocompany@x.test", name: "Nur", role: "ADMIN", companyId: null },
  adminOff: { id: "665f0000000000000000a003", email: "off@x.test", name: "Omar", role: "ADMIN", companyId: C_OFF },
  manager: { id: "665f0000000000000000a004", email: "manager@x.test", name: "Hassan", role: "MANAGER", companyId: C },
  managerUnassigned: { id: "665f0000000000000000a005", email: "unassigned@x.test", name: "Hodan", role: "MANAGER", companyId: C },
  tenant: { id: "665f0000000000000000a008", email: "tenant@x.test", name: "Tahliil", role: "TENANT", companyId: C },
  global: { id: "665f0000000000000000a009", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", companyId: null },
};
type Actor = keyof typeof users;

function fresh() {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  h.db.seed("company", { id: C_OFF, name: "Switched off", currency: "USD", timezone: "Africa/Mogadishu", isActive: false, isDeleted: false });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, password: "x", isDeleted: false, isActive: true });
  h.db.seed("building", { id: B1, companyId: C, name: "Hodan Towers", isDeleted: false, isActive: true });
  h.db.seed("staffAssignment", { id: "665f00000000000000005a01", companyId: C, userId: users.manager.id, buildingId: B1, role: "MANAGER", isActive: true, isDeleted: false });
  const at = (d: string) => new Date(d);
  const stamp = (d: string) => ({ createdAt: at(d), updatedAt: at(d) });
  h.db.seed("unitOfMeasure", { id: UM1, companyId: C, name: "piece", isActive: true, ...stamp("2026-11-01T08:00:00Z") });
  h.db.seed("unitOfMeasure", { id: UM2, companyId: C, name: "box", isActive: true, ...stamp("2026-11-01T08:00:01Z") });
  h.db.seed("unitOfMeasure", { id: UM3, companyId: C, name: "kg", isActive: false, ...stamp("2026-11-01T08:00:02Z") });
  h.db.seed("unitOfMeasure", { id: UM_OFF, companyId: C_OFF, name: "piece", isActive: true, ...stamp("2026-11-01T08:00:00Z") });
  h.db.seed("supplier", { id: S1, companyId: C, name: "BECO", phone: "+252616666886", email: null, address: null, notes: "Electricity supplier", isActive: true, ...stamp("2026-11-02T08:00:00Z") });
  h.db.seed("supplier", { id: S2, companyId: C, name: "Hormuud Hardware", phone: "+252615000000", email: "sales@hormuud.so", address: "KM4", notes: null, isActive: false, ...stamp("2026-11-02T09:00:00Z") });
  h.db.seed("supplier", { id: S_OFF, companyId: C_OFF, name: "Other Co Supplier", phone: null, email: null, address: null, notes: null, isActive: true, ...stamp("2026-11-02T10:00:00Z") });
  const cat = (model: string, id: string, companyId: string, name: string, extra: Record<string, unknown> = {}) =>
    h.db.seed(model, { id, companyId, name, description: null, isActive: true, isDeleted: false, ...stamp("2026-11-03T08:00:00Z"), ...extra });
  cat("inventoryCategory", IC1, C, "Electrical", { description: "Bulbs and cables" });
  cat("inventoryCategory", IC2, C, "Plumbing");
  cat("inventoryCategory", IC3, C, "Retired", { isDeleted: true, isActive: false });
  cat("inventoryCategory", IC4, C, "Seasonal", { isActive: false });
  cat("inventoryCategory", IC_OFF, C_OFF, "Electrical");
  cat("saleProductCategory", PC1, C, "Drinks");
  cat("saleProductCategory", PC2, C, "Groceries", { description: "Dry food" });
  cat("saleProductCategory", PC3, C, "Gone", { isDeleted: true, isActive: false });
  cat("saleProductCategory", PC_OFF, C_OFF, "Drinks");
  const item = { quantityOnHand: 5, minimumStockLevel: 1, location: null, notes: null, isActive: true, baseUnitId: UM1, buyingUnitId: null, buyingUnitSize: null, stockOpenedAt: null, ...stamp("2026-11-04T08:00:00Z") };
  h.db.seed("inventoryItem", { id: "665f0000000000000000f101", companyId: C, categoryId: IC1, name: "LED bulb 12W", isDeleted: false, ...item });
  h.db.seed("inventoryItem", { id: "665f0000000000000000f102", companyId: C, categoryId: IC2, name: "Old pipe", isDeleted: true, ...item });
  h.db.seed("saleProduct", {
    id: "665f0000000000000000f201", companyId: C, categoryId: PC1, name: "Drinking water 1.5 L", quantityOnHand: 24, unitOfMeasure: "piece", sellingPrice: 0.5, unitCost: 0.3,
    minimumStockLevel: 0, notes: null, isActive: true, isDeleted: false, baseUnitId: UM1, buyingUnitId: null, buyingUnitSize: null, stockOpenedAt: null, ...stamp("2026-11-04T09:00:00Z"),
  });
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor, kind: "valid" | "expired" | "bad-signature" = "valid"): string {
  const u = users[actor];
  const payload = { id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined };
  if (kind === "expired") return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET());
  return jwt.sign(payload, kind === "bad-signature" ? "another-secret-entirely-not-the-arms" : SECRET(), { expiresIn: "1h" });
}

type Scenario = {
  name: string;
  actor?: Actor | null;
  token?: "valid" | "expired" | "bad-signature";
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  raw?: string;
};
const A = "/api/v1/admin";
const M = "/api/v1/manager";
const LONG = "x".repeat(201);

/** In order. Do not reorder: the rate limiter's headers count every request before each one. */
const SCENARIOS: Scenario[] = [
  // ---- units of measure
  { name: "admin GET units 200, allowed Origin: active only, the seeded order", actor: "admin", method: "GET", path: `${A}/units-of-measure`, headers: { origin: ORIGIN } },
  { name: "admin GET units 200, includeInactive", actor: "admin", method: "GET", path: `${A}/units-of-measure?includeInactive=true` },
  { name: "admin GET units 400, user has no company", actor: "adminNoCompany", method: "GET", path: `${A}/units-of-measure` },
  { name: "admin GET units 200, company switched off: a read passes requireWritableCompany", actor: "adminOff", method: "GET", path: `${A}/units-of-measure` },
  { name: "manager GET units 200", actor: "manager", method: "GET", path: `${M}/units-of-measure?includeInactive=1` },
  { name: "manager GET units 403 MANAGER_NO_BUILDING", actor: "managerUnassigned", method: "GET", path: `${M}/units-of-measure` },
  { name: "GET units 401 no token", actor: null, method: "GET", path: `${A}/units-of-measure` },
  { name: "GET units 403 role MANAGER on the admin mount", actor: "manager", method: "GET", path: `${A}/units-of-measure` },
  { name: "HEAD units 200", actor: "admin", method: "HEAD", path: `${A}/units-of-measure` },
  { name: "admin POST unit 201", actor: "admin", method: "POST", path: `${A}/units-of-measure`, json: { name: "  tin   can " }, headers: { origin: ORIGIN } },
  { name: "admin POST unit 400, the name of another unit in another case", actor: "admin", method: "POST", path: `${A}/units-of-measure`, json: { name: "BOX" } },
  { name: "admin POST unit 400, an inactive unit's name", actor: "admin", method: "POST", path: `${A}/units-of-measure`, json: { name: "kg" } },
  { name: "admin POST unit 400, no name", actor: "admin", method: "POST", path: `${A}/units-of-measure`, json: {} },
  { name: "admin POST unit 400, malformed JSON", actor: "admin", method: "POST", path: `${A}/units-of-measure`, raw: "{\"name\":" },
  { name: "admin POST unit 403, company switched off", actor: "adminOff", method: "POST", path: `${A}/units-of-measure`, json: { name: "crate" } },
  { name: "manager POST unit 403: the route admits admins only", actor: "manager", method: "POST", path: `${M}/units-of-measure`, json: { name: "crate" } },
  { name: "admin PATCH unit 200, deactivate", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/${UM2}`, json: { isActive: false } },
  { name: "admin PATCH unit 200, activate with '1'", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/${UM3}`, json: { isActive: "1" } },
  { name: "admin PATCH unit 400, isActive missing", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/${UM2}`, json: { name: "boxes" } },
  { name: "admin PATCH unit 400, another company's unit", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/${UM_OFF}`, json: { isActive: false } },
  { name: "admin PATCH unit 400, a malformed id", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/not-an-id`, json: { isActive: false } },
  { name: "manager PATCH unit 403: the route admits admins only", actor: "manager", method: "PATCH", path: `${M}/units-of-measure/${UM2}`, json: { isActive: false } },
  // ---- suppliers
  { name: "admin GET suppliers 200: active only, by name", actor: "admin", method: "GET", path: `${A}/suppliers` },
  { name: "admin GET suppliers 200, includeInactive and a search on the phone", actor: "admin", method: "GET", path: `${A}/suppliers?includeInactive=true&search=61500` },
  { name: "admin GET suppliers 200, a search on the name, any case", actor: "admin", method: "GET", path: `${A}/suppliers?search=beco` },
  { name: "manager GET suppliers 200", actor: "manager", method: "GET", path: `${M}/suppliers` },
  { name: "admin POST supplier 201", actor: "admin", method: "POST", path: `${A}/suppliers`, json: { name: " Daallo   Traders ", phone: " +252 61 1 ", email: "Ops@Daallo.SO", notes: "  bulk  " } },
  { name: "admin POST supplier 400, another supplier's name in another case", actor: "admin", method: "POST", path: `${A}/suppliers`, json: { name: "hormuud  hardware" } },
  { name: "admin POST supplier 400, an email that is not one", actor: "admin", method: "POST", path: `${A}/suppliers`, json: { name: "Mail Co", email: "nope" } },
  { name: "admin POST supplier 400, no name", actor: "admin", method: "POST", path: `${A}/suppliers`, json: { phone: "1" } },
  { name: "manager POST supplier 201", actor: "manager", method: "POST", path: `${M}/suppliers`, json: { name: "Jubba Hardware" } },
  { name: "admin PATCH supplier 200, rename and deactivate", actor: "admin", method: "PATCH", path: `${A}/suppliers/${S1}`, json: { name: "BECO Power", isActive: "false" } },
  { name: "admin PATCH supplier 200, empty body keeps every field", actor: "admin", method: "PATCH", path: `${A}/suppliers/${S2}`, json: {} },
  { name: "admin PATCH supplier 400, another supplier's name", actor: "admin", method: "PATCH", path: `${A}/suppliers/${S1}`, json: { name: "HORMUUD HARDWARE" } },
  { name: "admin PATCH supplier 400, another company's supplier", actor: "admin", method: "PATCH", path: `${A}/suppliers/${S_OFF}`, json: { notes: "x" } },
  { name: "manager PATCH supplier 200", actor: "manager", method: "PATCH", path: `${M}/suppliers/${S1}`, json: { notes: "Pays monthly" } },
  { name: "PATCH supplier 401 expired token", actor: "admin", token: "expired", method: "PATCH", path: `${A}/suppliers/${S1}`, json: { notes: "x" } },
  // ---- inventory categories
  { name: "admin GET inventory categories 200: live and active, with item counts", actor: "admin", method: "GET", path: `${A}/inventory/categories` },
  { name: "admin GET inventory categories 200, includeInactive: deleted ones too", actor: "admin", method: "GET", path: `${A}/inventory/categories?includeInactive=true` },
  { name: "admin GET inventory categories 200, search any case", actor: "admin", method: "GET", path: `${A}/inventory/categories?search=PLUM` },
  { name: "manager GET inventory categories 200", actor: "manager", method: "GET", path: `${M}/inventory/categories` },
  { name: "admin GET inventory category 200 with its item count", actor: "admin", method: "GET", path: `${A}/inventory/categories/${IC1}` },
  { name: "admin GET inventory category 200, an inactive one", actor: "admin", method: "GET", path: `${A}/inventory/categories/${IC4}` },
  { name: "admin GET inventory category 404, deleted", actor: "admin", method: "GET", path: `${A}/inventory/categories/${IC3}` },
  { name: "admin GET inventory category 404, another company's", actor: "admin", method: "GET", path: `${A}/inventory/categories/${IC_OFF}` },
  { name: "HEAD inventory category 200", actor: "admin", method: "HEAD", path: `${A}/inventory/categories/${IC1}` },
  { name: "admin POST inventory category 201", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "  Painting ", description: "   " } },
  { name: "admin POST inventory category 201, a name differing only by case", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "electrical" } },
  { name: "admin POST inventory category 400, a taken name", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "Plumbing" } },
  { name: "admin POST inventory category 400, a deleted category's name (MongoDB's index covers deleted rows)", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "Retired" } },
  { name: "admin POST inventory category 201, 200 characters (#117)", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "c".repeat(200) } },
  { name: "admin POST inventory category 400, over 200 characters (#117)", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: LONG } },
  { name: "admin POST inventory category 400, blank name", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "  " } },
  { name: "admin POST inventory category 500, a name that is not a string", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: 5 } },
  { name: "admin POST inventory category 500, a description that is not a string", actor: "admin", method: "POST", path: `${A}/inventory/categories`, json: { name: "Tools", description: 7 } },
  { name: "manager POST inventory category 201", actor: "manager", method: "POST", path: `${M}/inventory/categories`, json: { name: "Garden" } },
  { name: "admin PUT inventory category 200, rename and deactivate", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC1}`, json: { name: " Electrical works ", description: "", isActive: "0" } },
  { name: "admin PUT inventory category 200, a number name is text", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC2}`, json: { name: 42 } },
  { name: "admin PUT inventory category 400, a taken name", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC2}`, json: { name: "Electrical" } },
  { name: "admin PUT inventory category 400, over 200 characters (#117)", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC2}`, json: { name: LONG } },
  { name: "admin PUT inventory category 400, blank name", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC2}`, json: { name: " " } },
  { name: "admin PUT inventory category 404, deleted", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC3}`, json: { name: "Back" } },
  { name: "admin PUT inventory category 500, a description that is not a string", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC2}`, json: { description: 7 } },
  { name: "manager PUT inventory category 200", actor: "manager", method: "PUT", path: `${M}/inventory/categories/${IC4}`, json: { isActive: true } },
  { name: "admin DELETE inventory category 200: its only supply is deleted", actor: "admin", method: "DELETE", path: `${A}/inventory/categories/${IC2}` },
  { name: "admin DELETE inventory category 400, it holds a live supply", actor: "admin", method: "DELETE", path: `${A}/inventory/categories/${IC1}` },
  { name: "admin DELETE inventory category 404, another company's", actor: "admin", method: "DELETE", path: `${A}/inventory/categories/${IC_OFF}` },
  { name: "manager DELETE inventory category 200", actor: "manager", method: "DELETE", path: `${M}/inventory/categories/${IC4}` },
  // ---- shop categories
  { name: "admin GET shop categories 200: live and active, with product counts", actor: "admin", method: "GET", path: `${A}/pos/products/categories` },
  { name: "admin GET shop categories 200, includeInactive and a search", actor: "admin", method: "GET", path: `${A}/pos/products/categories?includeInactive=1&search=o` },
  { name: "manager GET shop categories 200", actor: "manager", method: "GET", path: `${M}/pos/products/categories` },
  { name: "admin POST shop category 201", actor: "admin", method: "POST", path: `${A}/pos/products/categories`, json: { name: "Snacks", description: " Crisps " } },
  { name: "admin POST shop category 201, a name differing only by case", actor: "admin", method: "POST", path: `${A}/pos/products/categories`, json: { name: "DRINKS" } },
  { name: "admin POST shop category 400, a taken name", actor: "admin", method: "POST", path: `${A}/pos/products/categories`, json: { name: "Groceries" } },
  { name: "admin POST shop category 400, over 200 characters (#117)", actor: "admin", method: "POST", path: `${A}/pos/products/categories`, json: { name: LONG } },
  { name: "admin POST shop category 500, a name that is not a string", actor: "admin", method: "POST", path: `${A}/pos/products/categories`, json: { name: ["Drinks"] } },
  { name: "manager POST shop category 201", actor: "manager", method: "POST", path: `${M}/pos/products/categories`, json: { name: "Bakery" } },
  { name: "admin PUT shop category 200", actor: "admin", method: "PUT", path: `${A}/pos/products/categories/${PC2}`, json: { name: "Dry groceries", isActive: false } },
  { name: "admin PUT shop category 400, a taken name", actor: "admin", method: "PUT", path: `${A}/pos/products/categories/${PC2}`, json: { name: "Drinks" } },
  { name: "admin PUT shop category 400, over 200 characters (#117)", actor: "admin", method: "PUT", path: `${A}/pos/products/categories/${PC2}`, json: { name: LONG } },
  { name: "admin PUT shop category 404, deleted", actor: "admin", method: "PUT", path: `${A}/pos/products/categories/${PC3}`, json: { name: "Back" } },
  { name: "admin PUT shop category 404, another company's", actor: "admin", method: "PUT", path: `${A}/pos/products/categories/${PC_OFF}`, json: { name: "Mine" } },
  { name: "manager PUT shop category 200", actor: "manager", method: "PUT", path: `${M}/pos/products/categories/${PC1}`, json: { description: "Cold" } },
  { name: "admin DELETE shop category 200", actor: "admin", method: "DELETE", path: `${A}/pos/products/categories/${PC2}` },
  { name: "admin DELETE shop category 400, it holds a live product", actor: "admin", method: "DELETE", path: `${A}/pos/products/categories/${PC1}` },
  { name: "admin DELETE shop category 404, no such id", actor: "admin", method: "DELETE", path: `${A}/pos/products/categories/${NONE}` },
  { name: "manager DELETE shop category 200", actor: "manager", method: "DELETE", path: `${M}/pos/products/categories/${PC2}` },
  { name: "DELETE shop category 403 role TENANT", actor: "tenant", method: "DELETE", path: `${M}/pos/products/categories/${PC2}` },
  { name: "DELETE shop category 403 role GLOBAL_ADMIN", actor: "global", method: "DELETE", path: `${A}/pos/products/categories/${PC2}` },
  // ---- the edges of the paths
  { name: "undecodable :unitId (PATCH)", actor: "admin", method: "PATCH", path: `${A}/units-of-measure/${BAD}`, json: { isActive: true } },
  { name: "undecodable :unitId on the manager mount", actor: "manager", method: "PATCH", path: `${M}/units-of-measure/${BAD}`, json: { isActive: true } },
  { name: "undecodable :supplierId", actor: "admin", method: "PATCH", path: `${A}/suppliers/${BAD}`, json: {} },
  { name: "undecodable :categoryId (GET inventory)", actor: "admin", method: "GET", path: `${A}/inventory/categories/${BAD}` },
  { name: "undecodable :categoryId (DELETE shop, manager)", actor: "manager", method: "DELETE", path: `${M}/pos/products/categories/${BAD}` },
  { name: "undecodable :categoryId without a token: the guards first", actor: null, method: "GET", path: `${A}/inventory/categories/${BAD}` },
  { name: "trailing slash and upper case reach GET /units-of-measure", actor: "admin", method: "GET", path: `${A}/Units-Of-Measure/` },
  { name: "trailing slash reaches GET /pos/products/categories", actor: "admin", method: "GET", path: `${A}/pos/products/categories/` },
  { name: "query string on PUT is ignored", actor: "admin", method: "PUT", path: `${A}/inventory/categories/${IC4}?isActive=false`, json: { description: "Query" } },
  { name: "preflight OPTIONS on /suppliers/:supplierId, allowed Origin", actor: null, method: "OPTIONS", path: `${A}/suppliers/${S1}`, headers: { origin: ORIGIN, "access-control-request-method": "PATCH" } },
  { name: "neighbour: PUT /suppliers/:supplierId answers the legacy 404", actor: "admin", method: "PUT", path: `${A}/suppliers/${S1}`, json: {} },
  { name: "neighbour: DELETE /units-of-measure/:unitId answers the legacy 404", actor: "admin", method: "DELETE", path: `${A}/units-of-measure/${UM1}` },
  { name: "neighbour: PATCH /inventory/categories/:categoryId answers the legacy 404", actor: "admin", method: "PATCH", path: `${A}/inventory/categories/${IC1}`, json: {} },
  { name: "neighbour: GET /pos/products/categories/:categoryId answers the legacy 404 (no such read)", actor: "admin", method: "GET", path: `${A}/pos/products/categories/${PC1}` },
  { name: "neighbour still on Express: GET /inventory/items", actor: "admin", method: "GET", path: `${A}/inventory/items` },
  { name: "neighbour still on Express: GET /pos/products", actor: "admin", method: "GET", path: `${A}/pos/products` },
];

/**
 * THE LIMITER'S TWO WINDOWS. The legacy limiter allows 100 requests per IP in 15 minutes, and these scenarios are
 * more than that. The legacy app trusts one proxy (trust proxy 1), so a request that names X-Forwarded-For is counted
 * under that address: every scenario from WINDOW_2_FROM on is sent from 203.0.113.50, a second window of the same
 * limiter, and the 429 test below counts the first window on from where its scenarios left it.
 */
const WINDOW_2_FROM = "admin GET inventory categories 200: live and active, with item counts";
const WINDOW_2_IP = "203.0.113.50";
const inWindow2 = (s: Scenario) => SCENARIOS.indexOf(s) >= SCENARIOS.findIndex((x) => x.name === WINDOW_2_FROM);

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(inWindow2(s) ? { "x-forwarded-for": WINDOW_2_IP } : {}), ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor, s.token)}`;
  let body: string | undefined;
  if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
  } else if (s.raw !== undefined) {
    body = s.raw;
    headers["content-type"] = "application/json";
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: s.method, path: s.path, headers, body };
}

type Recorded = { name: string; request: { method: string; path: string }; answer: ReturnType<typeof comparable>; rows: unknown };
const rowsOf = async () => ({
  unitsOfMeasure: await h.db.asGlobalClient.unitOfMeasure.findMany({ orderBy: { id: "asc" } }),
  suppliers: await h.db.asGlobalClient.supplier.findMany({ orderBy: { id: "asc" } }),
  inventoryCategories: await h.db.asGlobalClient.inventoryCategory.findMany({ orderBy: { id: "asc" } }),
  saleProductCategories: await h.db.asGlobalClient.saleProductCategory.findMany({ orderBy: { id: "asc" } }),
  inventoryItems: await h.db.asGlobalClient.inventoryItem.findMany({ orderBy: { id: "asc" } }),
  saleProducts: await h.db.asGlobalClient.saleProduct.findMany({ orderBy: { id: "asc" } }),
});

async function run(base: string, s: Scenario): Promise<{ answer: RawAnswer; rows: unknown }> {
  fresh();
  const answer = await send(base, request(s));
  return { answer, rows: await rowsOf() };
}

let arms: Arms;
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];
const legacyAnswers: Array<{ answer: RawAnswer; rows: unknown }> = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway test: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
  // One pass per arm, in order, so each arm's rate limiter sees exactly the sequence the recording saw.
  for (const s of SCENARIOS) gatewayAnswers.push(await run(arms.after, s));
  for (const s of SCENARIOS) legacyAnswers.push(await run(arms.before, s));
}, 300_000);

afterAll(async () => {
  await arms?.close();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const at = (name: string) => {
  const i = SCENARIOS.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no scenario ${name}`);
  return i;
};
const status = (name: string) => gatewayAnswers[at(name)].answer.status;
const body = (name: string) => JSON.parse(gatewayAnswers[at(name)].answer.body.toString("utf8") || "null");
const names = (name: string) => (body(name).data as Array<{ name: string }>).map((r) => r.name);
type Rows = Record<"unitsOfMeasure" | "suppliers" | "inventoryCategories" | "saleProductCategories", Array<Record<string, unknown>>>;
const rowsAfter = (name: string) => gatewayAnswers[at(name)].rows as Rows;

describe("#189: every reference-list route through the gateway answers its Express recording, byte for byte", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
    }
    const recorded: Recorded[] = SCENARIOS.map((s, i) => {
      const r = request(s);
      return { name: s.name, request: { method: r.method, path: r.path }, answer: comparable(legacyAnswers[i].answer), rows: JSON.parse(JSON.stringify(legacyAnswers[i].rows)) };
    });
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by reference-lists-handover.test.ts with P2_RECORD_REFERENCE_LISTS=1 at the pinned ref (the last commit with the reference lists' registrations on Express). Raw answers of the legacy app served directly; Date masked; bodies base64.",
          scenarios: recorded,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it.skipIf(RECORD)("every scenario: the gateway's raw answer and the rows it left equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) {
      const rec = recording.scenarios[i];
      const got = comparable(gatewayAnswers[i].answer);
      expect({ name: rec.name, status: got.status, headers: got.headers, body: Buffer.from(got.body, "base64").toString("utf8") }).toEqual({
        name: rec.name,
        status: rec.answer.status,
        headers: rec.answer.headers,
        body: Buffer.from(rec.answer.body, "base64").toString("utf8"),
      });
      expect(got, rec.name).toEqual(rec.answer);
      expect(JSON.parse(JSON.stringify(gatewayAnswers[i].rows)), rec.name).toEqual(rec.rows);
    }
  });

  it("the scenarios answer what they are named for (so a recording of the wrong thing cannot pass)", () => {
    expect(names("admin GET units 200, allowed Origin: active only, the seeded order")).toEqual(expect.arrayContaining(["piece", "box"]));
    expect(names("admin GET units 200, allowed Origin: active only, the seeded order")).not.toContain("kg");
    expect(names("admin GET units 200, includeInactive")).toContain("kg");
    expect(body("admin GET units 400, user has no company")).toEqual({ success: false, error: "Company ID required" });
    expect(status("admin GET units 200, company switched off: a read passes requireWritableCompany")).toBe(200);
    expect(body("manager GET units 403 MANAGER_NO_BUILDING").code).toBe("MANAGER_NO_BUILDING");
    expect(body("GET units 403 role MANAGER on the admin mount").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(body("admin POST unit 201")).toMatchObject({ success: true, data: { name: "tin can" }, message: "Unit of Measure added" });
    for (const n of ["admin POST unit 400, the name of another unit in another case", "admin POST unit 400, an inactive unit's name", "admin POST unit 400, no name"]) expect(status(n), n).toBe(400);
    expect(body("admin POST unit 403, company switched off").code).toBe("COMPANY_READ_ONLY");
    expect(body("manager POST unit 403: the route admits admins only")).toMatchObject({ code: "INSUFFICIENT_PERMISSIONS", current: "MANAGER" });
    expect(body("admin PATCH unit 200, deactivate")).toMatchObject({ data: { id: UM2, isActive: false }, message: "Unit of Measure deactivated" });
    expect(body("admin PATCH unit 200, activate with '1'").message).toBe("Unit of Measure activated");
    expect(body("admin PATCH unit 400, isActive missing")).toEqual({ success: false, error: "isActive is required" });
    expect(body("admin PATCH unit 400, another company's unit")).toEqual({ success: false, error: "Unit of Measure not found" });
    expect(body("manager PATCH unit 403: the route admits admins only").current).toBe("MANAGER");
    expect(names("admin GET suppliers 200: active only, by name")).toEqual(["BECO"]);
    expect(names("admin GET suppliers 200, includeInactive and a search on the phone")).toEqual(["Hormuud Hardware"]);
    expect(names("admin GET suppliers 200, a search on the name, any case")).toEqual(["BECO"]);
    expect(body("admin POST supplier 201").data).toMatchObject({ name: "Daallo Traders", email: "ops@daallo.so", notes: "bulk" });
    for (const n of ["admin POST supplier 400, another supplier's name in another case", "admin POST supplier 400, an email that is not one", "admin POST supplier 400, no name", "admin PATCH supplier 400, another supplier's name"]) expect(status(n), n).toBe(400);
    expect(rowsAfter("admin PATCH supplier 200, rename and deactivate").suppliers.find((r) => r.id === S1)).toMatchObject({ name: "BECO Power", isActive: false });
    expect(body("admin PATCH supplier 400, another company's supplier")).toEqual({ success: false, error: "Supplier not found" });
    expect(body("PATCH supplier 401 expired token").code).toBe("TOKEN_EXPIRED");
    expect(body("admin GET inventory categories 200: live and active, with item counts").data).toEqual([
      expect.objectContaining({ name: "Electrical", itemCount: 1 }),
      expect.objectContaining({ name: "Plumbing", itemCount: 1 }),
    ]);
    expect(names("admin GET inventory categories 200, includeInactive: deleted ones too")).toEqual(["Electrical", "Plumbing", "Retired", "Seasonal"]);
    expect(names("admin GET inventory categories 200, search any case")).toEqual(["Plumbing"]);
    expect(body("admin GET inventory category 200 with its item count").data).toMatchObject({ id: IC1, itemCount: 1 });
    expect(status("admin GET inventory category 200, an inactive one")).toBe(200);
    for (const n of ["admin GET inventory category 404, deleted", "admin GET inventory category 404, another company's"]) expect(body(n), n).toEqual({ success: false, error: "Inventory category not found" });
    expect(body("admin POST inventory category 201").data).toMatchObject({ name: "Painting", description: null });
    expect(status("admin POST inventory category 201, a name differing only by case")).toBe(201);
    expect(body("admin POST inventory category 400, a taken name")).toEqual({ success: false, error: "A category with this name already exists for your company" });
    expect(status("admin POST inventory category 400, a deleted category's name (MongoDB's index covers deleted rows)")).toBe(400);
    expect(status("admin POST inventory category 201, 200 characters (#117)")).toBe(201);
    for (const n of ["admin POST inventory category 400, over 200 characters (#117)", "admin PUT inventory category 400, over 200 characters (#117)", "admin POST shop category 400, over 200 characters (#117)", "admin PUT shop category 400, over 200 characters (#117)"]) {
      expect(body(n), n).toEqual({ success: false, error: "Name must be 200 characters or fewer" });
    }
    expect(body("admin POST inventory category 400, blank name")).toEqual({ success: false, error: "Category name is required" });
    for (const n of ["admin POST inventory category 500, a name that is not a string", "admin POST inventory category 500, a description that is not a string"]) expect(body(n), n).toEqual({ success: false, error: "Failed to create inventory category" });
    expect(rowsAfter("admin PUT inventory category 200, rename and deactivate").inventoryCategories.find((r) => r.id === IC1)).toMatchObject({ name: "Electrical works", description: null, isActive: false });
    expect(body("admin PUT inventory category 200, a number name is text").data.name).toBe("42");
    expect(status("admin PUT inventory category 400, a taken name")).toBe(400);
    expect(body("admin PUT inventory category 400, blank name")).toEqual({ success: false, error: "Category name cannot be empty" });
    expect(status("admin PUT inventory category 404, deleted")).toBe(404);
    expect(body("admin PUT inventory category 500, a description that is not a string")).toEqual({ success: false, error: "Failed to update inventory category" });
    expect(body("admin DELETE inventory category 200: its only supply is deleted")).toEqual({ success: true, message: "Inventory category deleted successfully" });
    expect(rowsAfter("admin DELETE inventory category 200: its only supply is deleted").inventoryCategories.find((r) => r.id === IC2)).toMatchObject({ isDeleted: true, isActive: false });
    expect(body("admin DELETE inventory category 400, it holds a live supply").error).toBe("Cannot delete category that has inventory items. Reassign or remove items first.");
    expect(status("admin DELETE inventory category 404, another company's")).toBe(404);
    expect(body("admin GET shop categories 200: live and active, with product counts").data).toEqual([
      expect.objectContaining({ name: "Drinks", productCount: 1 }),
      expect.objectContaining({ name: "Groceries", productCount: 0 }),
    ]);
    expect(names("admin GET shop categories 200, includeInactive and a search")).toEqual(["Gone", "Groceries"]);
    expect(body("admin POST shop category 201").data).toMatchObject({ name: "Snacks", description: "Crisps" });
    expect(status("admin POST shop category 201, a name differing only by case")).toBe(201);
    expect(body("admin POST shop category 400, a taken name")).toEqual({ success: false, error: "A category with this name already exists" });
    expect(body("admin POST shop category 500, a name that is not a string")).toEqual({ success: false, error: "Failed to create product category" });
    expect(body("admin PUT shop category 200").data).toMatchObject({ name: "Dry groceries", isActive: false });
    expect(status("admin PUT shop category 400, a taken name")).toBe(400);
    for (const n of ["admin PUT shop category 404, deleted", "admin PUT shop category 404, another company's"]) expect(body(n), n).toEqual({ success: false, error: "Product category not found" });
    expect(body("admin DELETE shop category 200")).toEqual({ success: true, message: "Product category deleted successfully" });
    expect(body("admin DELETE shop category 400, it holds a live product").error).toBe("Cannot delete category that has products. Reassign or remove products first.");
    expect(status("admin DELETE shop category 404, no such id")).toBe(404);
    expect(body("DELETE shop category 403 role TENANT").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(body("DELETE shop category 403 role GLOBAL_ADMIN").code).toBe("INSUFFICIENT_PERMISSIONS");
    expect(status("undecodable :categoryId without a token: the guards first")).toBe(401);
    expect(status("trailing slash and upper case reach GET /units-of-measure")).toBe(200);
    expect(status("trailing slash reaches GET /pos/products/categories")).toBe(200);
    expect(body("query string on PUT is ignored").data).toMatchObject({ id: IC4, description: "Query", isActive: false });
    expect(status("preflight OPTIONS on /suppliers/:supplierId, allowed Origin")).toBe(204);
    for (const n of ["neighbour: GET /pos/products/categories/:categoryId answers the legacy 404 (no such read)", "neighbour: PUT /suppliers/:supplierId answers the legacy 404", "neighbour: DELETE /units-of-measure/:unitId answers the legacy 404", "neighbour: PATCH /inventory/categories/:categoryId answers the legacy 404"]) {
      expect(body(n).error, n).toBe("Route not found");
    }
    for (const n of ["neighbour still on Express: GET /inventory/items", "neighbour still on Express: GET /pos/products"]) expect(status(n), n).toBe(200);
  });
});

describe("#189: the routes left Express - nothing is live twice", () => {
  // GET /pos/products/categories is not in the list: alone, the legacy app routes it to GET /pos/products/:productId
  // (productId "categories"), which stays on Express - the gateway serves the Nest route first.
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const name of [
      "admin GET units 200, allowed Origin: active only, the seeded order",
      "admin POST unit 201",
      "admin PATCH unit 200, deactivate",
      "manager GET units 200",
      "admin GET suppliers 200: active only, by name",
      "admin POST supplier 201",
      "admin PATCH supplier 200, rename and deactivate",
      "manager POST supplier 201",
      "admin GET inventory categories 200: live and active, with item counts",
      "admin GET inventory category 200 with its item count",
      "admin POST inventory category 201",
      "admin PUT inventory category 200, rename and deactivate",
      "admin DELETE inventory category 200: its only supply is deleted",
      "manager DELETE inventory category 200",
      "admin POST shop category 201",
      "admin PUT shop category 200",
      "admin DELETE shop category 200",
      "manager PUT shop category 200",
    ]) {
      expect(legacyAnswers[at(name)].answer.status, name).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, name).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    const want: string[] = [];
    for (const m of ["admin", "manager"]) {
      const X = `/api/v1/${m}`;
      want.push(`get ${X}/units-of-measure`, `post ${X}/units-of-measure`, `patch ${X}/units-of-measure/:unitId`);
      want.push(`get ${X}/suppliers`, `post ${X}/suppliers`, `patch ${X}/suppliers/:supplierId`);
      want.push(`get ${X}/inventory/categories`, `post ${X}/inventory/categories`);
      for (const v of ["get", "put", "delete"]) want.push(`${v} ${X}/inventory/categories/:categoryId`);
      want.push(`get ${X}/pos/products/categories`, `post ${X}/pos/products/categories`);
      for (const v of ["put", "delete"]) want.push(`${v} ${X}/pos/products/categories/:categoryId`);
    }
    expect(routes).toEqual(expect.arrayContaining(want));
  });
});

describe("#189: the rate limiter counts Nest-routed and legacy requests in one window", () => {
  it("after the scenarios, list reads meet the 429 at the request number the recording met it", async () => {
    let n = SCENARIOS.findIndex((x) => x.name === WINDOW_2_FROM);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(100);
    expect(SCENARIOS.length - n).toBeLessThan(100);
    let last: RawAnswer | null = null;
    for (;;) {
      n++;
      fresh();
      last = await send(arms.after, request({ name: "rate", actor: "admin", method: "GET", path: `${A}/suppliers` }));
      if (last.status === 429) break;
      expect(n).toBeLessThan(200);
    }
    const answer = comparable(last);
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[]; rateLimit?: { refusedAtRequest: number; answer: ReturnType<typeof comparable> } };
    if (RECORD) {
      recording.rateLimit = { refusedAtRequest: n, answer };
      fs.writeFileSync(RECORDING, JSON.stringify(recording, null, 2) + "\n");
    }
    expect({ refusedAtRequest: n, answer }).toEqual(recording.rateLimit);
    expect(last.body.toString("utf8")).toBe("Too many requests from this IP, please try again later.");
  }, 120_000);
});
