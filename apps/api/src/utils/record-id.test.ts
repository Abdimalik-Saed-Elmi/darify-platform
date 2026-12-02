import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { ObjectId } from "mongodb";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * The provider is read once at module load (lib/db-provider.ts), so each arm loads the module fresh
 * under the environment it is about (the mongo-filters.test.ts method). Every case below fails if the
 * pattern accepts everything or nothing: each arm asserts one id it must accept AND one it must refuse.
 */
type RecordId = typeof import("./record-id");
async function load(sukaanDb: string | undefined): Promise<RecordId> {
  vi.resetModules();
  vi.stubEnv("SUKAAN_DB", sukaanDb === undefined ? "" : sukaanDb);
  return import("./record-id");
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const OBJECT_ID = "6afd5936cb73743928a01e33";
const CUID = "ccahlpnpxrisdr59plrc3z68r";

/*
 * THE IDS THE APPLICATION ITSELF WRITES ON POSTGRESQL (ticket 54 review blocker), produced by the
 * writers' own algorithms: new ObjectId().toHexString() (assoc building-attachment.service.ts for a
 * founded Association; stock.service.ts newStockRecordId) and the sha256 slice of person.service.ts
 * companySelfPersonId. The PostgreSQL arm must accept every one of them; the writers are unchanged.
 */
const WRITER_IDS = [
  { writer: "building-attachment.service founded Association", value: new ObjectId().toHexString() },
  { writer: "stock.service newStockRecordId", value: new ObjectId().toHexString() },
  { writer: "person.service companySelfPersonId", value: createHash("sha256").update(`core.person:company-self:${OBJECT_ID}`).digest("hex").slice(0, 24) },
];
/** Malformed on PostgreSQL: still refused before any query. */
const POSTGRES_MALFORMED = [
  "",
  OBJECT_ID.toUpperCase(),
  OBJECT_ID.slice(1),
  `${OBJECT_ID}0`,
  `${OBJECT_ID.slice(0, 12)}g${OBJECT_ID.slice(13)}`,
  CUID.toUpperCase(),
  `${CUID}x`,
  CUID.slice(0, 24),
  `x${CUID}`,
  `${OBJECT_ID}\n`,
  `${CUID}\nx`,
  "not-an-id",
];

describe("record-id on MongoDB: exactly the ObjectId regex it replaced", () => {
  for (const env of [undefined, "mongo", "anything-else"]) {
    it(`SUKAAN_DB=${String(env)}`, async () => {
      const { RECORD_ID_PATTERN } = await load(env);
      expect(RECORD_ID_PATTERN.source).toBe("^[0-9a-f]{24}$");
      expect(RECORD_ID_PATTERN.flags).toBe("i");
      expect(RECORD_ID_PATTERN.test(OBJECT_ID)).toBe(true);
      expect(RECORD_ID_PATTERN.test(OBJECT_ID.toUpperCase())).toBe(true);
      expect(RECORD_ID_PATTERN.test(CUID)).toBe(false);
      for (const id of WRITER_IDS) expect(RECORD_ID_PATTERN.test(id.value), id.writer).toBe(true);
      for (const bad of ["", OBJECT_ID.slice(1), `${OBJECT_ID}0`, `${OBJECT_ID}\n`, "not-an-id"]) expect(RECORD_ID_PATTERN.test(bad), JSON.stringify(bad)).toBe(false);
    });
  }
});

/*
 * TICKET 54: EVERY MIGRATED SITE, PINNED. scripts/objectid-sweep/pins.json holds each site's MongoDB
 * regex as it stood at origin/main 85af1bd1. Three things per site: the file still wraps exactly
 * those literals in recordIdPattern(...); on MongoDB recordIdPattern hands back THAT object, source
 * and flags byte-identical; on PostgreSQL it accepts a cuid AND a lowercase ObjectId-shaped id (the
 * shapes the application writes there, WRITER_IDS) and refuses a malformed one.
 */
type Pin = { file: string; patterns: { source: string; flags: string }[] };
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const PINS: Pin[] = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "apps/api/scripts/objectid-sweep/pins.json"), "utf8")).pins;
const WRAPPED_LITERAL = /recordIdPattern\(\/((?:\\.|[^/\n\\])+)\/([a-z]*)\)/g;

describe("ticket 54: every migrated site wraps exactly its own pinned regex", () => {
  it("the pin table is not empty", () => {
    expect(PINS.length).toBeGreaterThanOrEqual(17);
  });
  for (const pin of PINS) {
    it(pin.file, async () => {
      const text = fs.readFileSync(path.join(REPO_ROOT, pin.file), "utf8");
      const found = [...text.matchAll(WRAPPED_LITERAL)].map((m) => ({ source: m[1], flags: m[2] }));
      expect(found).toEqual(pin.patterns);

      const mongo = await load("mongo");
      for (const p of pin.patterns) {
        const site = new RegExp(p.source, p.flags);
        const got = mongo.recordIdPattern(site);
        expect(got).toBe(site);
        expect(got.source).toBe(p.source);
        expect(got.flags).toBe(p.flags);
        expect(got.test(OBJECT_ID)).toBe(true);
        expect(got.test(CUID)).toBe(false);
      }

      const postgres = await load("postgres");
      for (const p of pin.patterns) {
        const got = postgres.recordIdPattern(new RegExp(p.source, p.flags));
        expect(got.test(CUID)).toBe(true);
        expect(got.test(OBJECT_ID)).toBe(true);
        for (const id of WRITER_IDS) expect(got.test(id.value), id.writer).toBe(true);
        for (const bad of POSTGRES_MALFORMED) expect(got.test(bad), JSON.stringify(bad)).toBe(false);
      }
    });
  }
});

describe("ticket 54: recordIdPattern refuses a site pattern that is not an anchored 24-hex ObjectId", () => {
  const notObjectIds = [/.*/, /^.*$/, /^[0-9a-f]+$/i, /[0-9a-f]{24}/i, /^[0-9a-z]{24}$/i, /^[0-9a-f]{23,25}$/i, /^\w{24}$/, /^[0-9a-f]{24}$/im, /^[0-9a-z]{24}$/, /^[0-9a-f]{24}/, /[0-9a-f]{24}$/];
  for (const env of ["mongo", "postgres"]) {
    for (const bad of notObjectIds) {
      it(`SUKAAN_DB=${env}: ${String(bad)} throws`, async () => {
        const { recordIdPattern } = await load(env);
        expect(() => recordIdPattern(bad)).toThrow(/is not an anchored 24-hex ObjectId pattern/);
      });
    }
  }
});

describe("record-id on PostgreSQL: the cuid() shape OR a lowercase ObjectId-shaped id; malformed refused", () => {
  for (const env of ["postgres", "POSTGRES"]) {
    it(`SUKAAN_DB=${env}`, async () => {
      const { RECORD_ID_PATTERN } = await load(env);
      expect(RECORD_ID_PATTERN.test(CUID)).toBe(true);
      expect(RECORD_ID_PATTERN.test(OBJECT_ID)).toBe(true);
      for (const id of WRITER_IDS) expect(RECORD_ID_PATTERN.test(id.value), id.writer).toBe(true);
      for (const bad of POSTGRES_MALFORMED) expect(RECORD_ID_PATTERN.test(bad), JSON.stringify(bad)).toBe(false);
    });
  }
});
