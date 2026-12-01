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

describe("record-id on MongoDB: exactly the ObjectId regex it replaced", () => {
  for (const env of [undefined, "mongo", "anything-else"]) {
    it(`SUKAAN_DB=${String(env)}`, async () => {
      const { RECORD_ID_PATTERN } = await load(env);
      expect(RECORD_ID_PATTERN.source).toBe("^[0-9a-f]{24}$");
      expect(RECORD_ID_PATTERN.flags).toBe("i");
      expect(RECORD_ID_PATTERN.test(OBJECT_ID)).toBe(true);
      expect(RECORD_ID_PATTERN.test(OBJECT_ID.toUpperCase())).toBe(true);
      expect(RECORD_ID_PATTERN.test(CUID)).toBe(false);
    });
  }
});

describe("record-id on PostgreSQL: the cuid() shape, and an ObjectId is refused", () => {
  for (const env of ["postgres", "POSTGRES"]) {
    it(`SUKAAN_DB=${env}`, async () => {
      const { RECORD_ID_PATTERN } = await load(env);
      expect(RECORD_ID_PATTERN.test(CUID)).toBe(true);
      expect(RECORD_ID_PATTERN.test(OBJECT_ID)).toBe(false);
      expect(RECORD_ID_PATTERN.test(CUID.toUpperCase())).toBe(false);
      expect(RECORD_ID_PATTERN.test(`${CUID}x`)).toBe(false);
      expect(RECORD_ID_PATTERN.test("")).toBe(false);
    });
  }
});
