import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Brief 8 H: the same double-sale and title-chain cases (src/test-support/double-sale-suite.ts) on
 * a REAL local mongod through the real Prisma client, synthetic data only. Runs only when
 * TITLE_TEST_URL is set, and only against 127.0.0.1 (the pattern of counter-floor-survey.mongo.test.ts):
 *   TITLE_TEST_URL=mongodb://127.0.0.1:27147/?replicaSet=rs0&directConnection=true npx vitest run src/business/sales/double-sale.mongo.test.ts
 * It uses its own database (b8h_title_test): schema pushed once, collections emptied before each case.
 */
const URL = process.env.TITLE_TEST_URL;
const DB = "b8h_title_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";
if (local) process.env.DATABASE_URL = dbUrl;

import { spawnSync } from "child_process";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { defineDoubleSaleSuite } from "@/test-support/double-sale-suite";

let client: PrismaClient;
const COLLECTIONS = ["sales_title_chains", "sales_title_links", "sales_title_evidence", "sales_title_holds", "sales_deals", "sales_deal_events", "core_unit_events", "core_persons", "core_addresses", "Unit", "Document"];

if (local) {
  beforeAll(async () => {
    const root = path.resolve(__dirname, "..", "..", "..");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: dbUrl },
      encoding: "utf8",
      timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    client = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await client.$connect();
  }, 320_000);
  afterAll(async () => {
    await client?.$runCommandRaw({ dropDatabase: 1 });
    await client?.$disconnect();
    const global = (await import("@/lib/prisma")).default;
    await global.$disconnect();
  }, 120_000);
  // Orchestrator note 3: on MongoDB `where: { x: null }` does not match a field never written. A
  // hold or deal row with missing fields (written by an older build, a script, a partial restore)
  // must still block: the check fails closed.
  describe("rows with fields never written (real mongod)", { timeout: 60_000 }, () => {
    const hex = (n: number) => n.toString(16).padStart(24, "0");
    const oid = (n: number) => ({ $oid: hex(n) });
    const COMPANY = hex(0xc0);
    // G's required Deal fields, and nothing else.
    const G_DEAL = { companyId: oid(0xc0), listingId: oid(0x901), unitId: oid(0x501), buyerPersonId: oid(0x601), offerPriceMinor: 1000, currency: "USD", stateChangedAt: { $date: "2026-01-01T00:00:00Z" }, createdAt: { $date: "2026-01-01T00:00:00Z" }, updatedAt: { $date: "2026-01-01T00:00:00Z" } };
    const reset = async () => {
      for (const c of COLLECTIONS) await client.$runCommandRaw({ delete: c, deletes: [{ q: {}, limit: 0 }] });
    };
    const seedUnitAndDeal = async () => {
      await client.$runCommandRaw({ insert: "Unit", documents: [{ _id: oid(0x501), companyId: oid(0xc0), unitNumber: "RAW-1", floorNumber: 0, unitType: "PLOT" }] });
      await client.$runCommandRaw({ insert: "core_persons", documents: [{ _id: oid(0x601), companyId: oid(0xc0), origin: "RECORDED", kind: "INDIVIDUAL", isCompanySelf: false, emailNeedsReview: false, isDeleted: false, name: "Raw Buyer" }] });
      await client.$runCommandRaw({ insert: "sales_title_chains", documents: [{ _id: oid(0x701), companyId: oid(0xc0), unitId: oid(0x501), createdAt: { $date: "2026-01-01T00:00:00Z" }, updatedAt: { $date: "2026-01-01T00:00:00Z" } }] });
      // a deal written with only G's required fields (brief 9 SA, review A3 H-14: H's stub fields alone no
      // longer make a valid Deal, and Prisma refuses to read one)
      await client.$runCommandRaw({ insert: "sales_deals", documents: [{ ...G_DEAL, _id: oid(0x801), state: "CLOSING" }] });
    };

    it("an OPEN hold with no resolution fields at all still blocks the close", async () => {
      await reset();
      await seedUnitAndDeal();
      await client.$runCommandRaw({
        insert: "sales_title_holds",
        documents: [{ _id: oid(0xa01), companyId: oid(0xc0), dealId: oid(0x801), unitId: oid(0x501), status: "OPEN", fingerprint: "raw", matchKinds: ["SAME_UNIT"], matches: [], record: {}, raisedAt: { $date: "2026-01-02T00:00:00Z" } }],
      });
      const { assertNoDoubleSale, DoubleSaleBlocked } = await import("@/business/sales/double-sale");
      const err = await assertNoDoubleSale(client as never, { companyId: COMPANY, dealId: hex(0x801) }).catch((e) => e);
      expect(err).toBeInstanceOf(DoubleSaleBlocked);
      // brief 9 SA: the raw chain is empty, so a NO_TITLE_CHAIN hold is raised too (review A3 H-2); the raw
      // OPEN hold is still among the holds that block.
      expect(err.holds.map((h: { id: string }) => h.id)).toContain(hex(0xa01));
    });

    it("a hold with no status field at all refuses the close (it never lets it through)", async () => {
      await reset();
      await seedUnitAndDeal();
      await client.$runCommandRaw({
        insert: "sales_title_holds",
        documents: [{ _id: oid(0xa02), companyId: oid(0xc0), dealId: oid(0x801), unitId: oid(0x501), fingerprint: "raw2", matchKinds: [], matches: [], record: {}, raisedAt: { $date: "2026-01-02T00:00:00Z" } }],
      });
      const { assertNoDoubleSale } = await import("@/business/sales/double-sale");
      await expect(assertNoDoubleSale(client as never, { companyId: COMPANY, dealId: hex(0x801) })).rejects.toBeTruthy();
    });

    it("a second deal written outside the app, with only the contract fields, still counts as a live sale", async () => {
      await reset();
      await seedUnitAndDeal();
      await client.$runCommandRaw({ insert: "sales_deals", documents: [{ ...G_DEAL, _id: oid(0x802), state: "OFFER" }] });
      const { assertNoDoubleSale, DoubleSaleBlocked } = await import("@/business/sales/double-sale");
      const err = await assertNoDoubleSale(client as never, { companyId: COMPANY, dealId: hex(0x801) }).catch((e) => e);
      expect(err).toBeInstanceOf(DoubleSaleBlocked);
      expect((err.hold.matches as Array<{ key: string }>).map((m) => m.key)).toContain(`SAME_UNIT:${hex(0x802)}:LIVE`);
    });
  });

  defineDoubleSaleSuite(
    "real mongod",
    () => client as never,
    async () => {
      for (const c of COLLECTIONS) await client.$runCommandRaw({ delete: c, deletes: [{ q: {}, limit: 0 }] });
    },
    60_000,
  );
} else {
  describe.skip("double-sale detection (real mongod): TITLE_TEST_URL not set", () => it("skipped", () => {}));
}
