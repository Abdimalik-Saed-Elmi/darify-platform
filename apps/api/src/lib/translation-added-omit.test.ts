import fs from "fs";
import { createRequire } from "module";
import path from "path";
import { Prisma as MongoPrisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FROZEN_RESPONSE_OMIT } from "./prisma-client-options";
import {
  assertShimCoversEveryModel,
  mergeOmit,
  omitKeyOf,
  RENAMED_NOT_ADDED,
  translationAddedOmit,
  type DatamodelLike,
  type OmitConfig,
} from "./translation-added-omit";

/**
 * Ticket 55 - the ADR-018 shim, part 2: no column the translation ADDED reaches a frozen response.
 *
 * DB-free on purpose, so it runs in every suite run (a wholly skipped non-mongo file is a fault in
 * scripts/suite-shards.js). It loads the REAL generated PostgreSQL client and the REAL
 * src/lib/prisma.ts on the SUKAAN_DB=postgres branch, and judges the omit that client was
 * constructed with against an ORACLE THAT DOES NOT SHARE THE SHIM'S DERIVATION: the two schema
 * FILES, parsed as text. The shim reads the generated clients' DMMF; this reads the .prisma source.
 * If the Postgres client is stale - a column added to schema.postgres.prisma and the client not
 * regenerated - the two disagree and the column is named in the failure: that is the planted-column
 * catch (see the PR for both plants).
 *
 * WHAT IS HIDDEN, measured: legacyId on 146 shared models; companyId ADDED by ADR-054 on 9;
 * companyId RENAMED from parentCompanyId on 3 (UtilityCompany, UtilityCustomer, UtilityBill) -
 * EXCLUDED from the omit (RENAMED_NOT_ADDED) and restored to Mongo shape by the translation seam
 * (PR #28, postgres-translated-fields.ts). "Strips only what MongoDB never had" is true BY NAME;
 * without that exclusion it would be false BY VALUE for those three.
 *
 * The Postgres client is generated in CI by the "Generate the Prisma client" step
 * (`prisma generate --schema prisma/schema.postgres.prisma`); here a missing client is a FAILURE,
 * never a skip, because a shim that cannot be checked is not a shim that held.
 */

const API = path.resolve(__dirname, "..", "..");
const PG_CLIENT_DIR = path.join(API, "node_modules", ".prisma", "client-postgres");

/** model -> scalar field names, read from a .prisma file's text. Relations (a field typed as a model) are dropped. */
function scalarFieldsFromSchemaText(file: string): Map<string, Set<string>> {
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const blocks = [...text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map((m) => ({ name: m[1], body: m[2] }));
  const modelNames = new Set(blocks.map((b) => b.name));
  const out = new Map<string, Set<string>>();
  for (const b of blocks) {
    const fields = new Set<string>();
    for (const raw of b.body.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("//") || line.startsWith("@@")) continue;
      const m = /^(\w+)\s+(\w+)/.exec(line);
      if (!m) continue;
      if (modelNames.has(m[2])) continue; // a relation, not a column
      fields.add(m[1]);
    }
    out.set(b.name, fields);
  }
  return out;
}

/**
 * The oracle: every (model key, field) the PostgreSQL schema file has and the MongoDB schema file
 * does not, minus the declared renames (pinned against both files in their own test below).
 */
function addedByText(): Array<[string, string]> {
  const pg = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.postgres.prisma"));
  const mongo = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.prisma"));
  const out: Array<[string, string]> = [];
  for (const [model, fields] of pg) {
    const had = mongo.get(model);
    if (!had) continue;
    for (const f of fields) if (!had.has(f) && !RENAMED_NOT_ADDED[model]?.[f]) out.push([omitKeyOf(model), f]);
  }
  return out;
}

/**
 * Audit images and stored gateway payloads: evidence, not responses. EXAMPLES only - the guarantee
 * is the derived test "no Json field of either client is ever hidden", computed from the DMMF.
 */
const VERBATIM_RECORDS: Array<[string, string]> = [
  ["auditLog", "oldData"],
  ["auditLog", "newData"],
  ["auditLog", "metadata"],
  ["waafiPayTransaction", "rawResponse"],
  ["platformWaafiPayTransaction", "rawResponse"],
  ["smsMessage", "providerResponse"],
  ["smsMessage", "dlrPayload"],
];

describe("ticket 55: the ADR-018 shim strips exactly the columns the translation added (PostgreSQL client)", () => {
  let constructedOmit: OmitConfig;
  let exportedOmit: OmitConfig | null;
  const saved = (globalThis as { __prisma?: unknown }).__prisma;

  beforeAll(async () => {
    if (!fs.existsSync(path.join(PG_CLIENT_DIR, "index.js"))) {
      throw new Error(
        `the PostgreSQL client is not generated at ${PG_CLIENT_DIR}; run ` +
          "`prisma generate --schema prisma/schema.postgres.prisma` - this test does not skip",
      );
    }
    // The app's own module, on its own postgres branch: a fresh module graph and no cached client.
    vi.resetModules();
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", "postgresql://shim:shim@127.0.0.1:1/never_connected");
    delete (globalThis as { __prisma?: unknown }).__prisma;
    const mod = (await import("./prisma")) as { default: { _globalOmit?: OmitConfig }; postgresResponseOmit: OmitConfig | null };
    exportedOmit = mod.postgresResponseOmit;
    constructedOmit = mod.default._globalOmit as OmitConfig;
    await (mod.default as unknown as { $disconnect(): Promise<void> }).$disconnect();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    (globalThis as { __prisma?: unknown }).__prisma = saved;
  });

  it("the client src/lib/prisma.ts constructs on PostgreSQL carries the shim (not only an exported constant)", () => {
    expect(exportedOmit).not.toBeNull();
    expect(constructedOmit).toBe(exportedOmit);
  });

  it("EVERY column schema.postgres.prisma adds to a model MongoDB has is hidden (oracle: the schema files)", () => {
    const added = addedByText();
    expect(added.filter(([, f]) => f === "legacyId").length).toBe(146); // legacyId on every shared model
    expect(added.filter(([, f]) => f === "companyId").length).toBe(9); // companyId ADDED by ADR-054
    /*
     * TICKET 64 (option C), CONDITION (a) OF THE COORDINATOR'S APPROVAL, PROVEN HERE AND NOT
     * DESCRIBED: the 16 PostgreSQL-GENERATED folded companion columns of
     * prisma/migrations-postgres/0004_text_search_folded_companions.sql are hidden by this shim,
     * like every other translation-added column. They are a translation artifact by definition - no
     * MongoDB document has a folded field - so a response carrying one is a response MongoDB cannot
     * produce, and every M2 lane would have to declare it as a difference. Nobody listed them: the
     * shim is a DMMF diff, so they were hidden the moment the PostgreSQL client was regenerated,
     * which is the only reason this count moved from 155 to 171.
     */
    const folded = added.filter(([, f]) => f.endsWith("Folded"));
    expect(folded.length).toBe(16);
    expect(folded.map(([m, f]) => `${m}.${f}`).sort()).toEqual([
      "auditLog.userNameFolded",
      "building.nameFolded",
      "facility.nameFolded",
      "inventoryCategory.nameFolded",
      "inventoryItem.nameFolded",
      "invoice.invoiceNumberFolded",
      "ownerInvoice.invoiceNumberFolded",
      "paymentMethod.nameFolded",
      "saleProduct.nameFolded",
      "saleProductCategory.nameFolded",
      "supplier.nameFolded",
      "unit.unitNumberFolded",
      "unitType.nameFolded",
      "user.nameFolded",
      "utilityCompany.nameFolded",
      "utilityCustomer.houseNoFolded",
    ]);
    expect(added.length).toBe(171); // 146 legacyId + 9 ADR-054 companyId + 16 ticket-64 folded companions
    const leaking = added.filter(([model, field]) => constructedOmit[model]?.[field] !== true).map(([m, f]) => `${m}.${f}`);
    expect(leaking, "translation-added columns a whole-row PostgreSQL read would put in a frozen body").toEqual([]);
  });

  it("legacyId on every shared model, and LeaseTenant.companyId (ADR-054), by name", () => {
    const pgText = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.postgres.prisma"));
    const mongoText = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.prisma"));
    const shared = [...pgText.keys()].filter((m) => mongoText.has(m));
    const withoutLegacy = shared.filter((m) => constructedOmit[omitKeyOf(m)]?.legacyId !== true);
    expect(withoutLegacy).toEqual([]);
    expect(constructedOmit.leaseTenant?.companyId).toBe(true);
  });

  it("it strips ONLY what MongoDB never had: no hidden translation field exists on the MongoDB model", () => {
    const mongoText = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.prisma"));
    const byKey = new Map([...mongoText].map(([m, f]) => [omitKeyOf(m), f]));
    const frozen = FROZEN_RESPONSE_OMIT as unknown as OmitConfig;
    const wrong: string[] = [];
    for (const [model, fields] of Object.entries(constructedOmit)) {
      for (const field of Object.keys(fields)) {
        if (frozen[model]?.[field]) continue; // part 1's own list, unchanged
        if (byKey.get(model)?.has(field)) wrong.push(`${model}.${field}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("part 1 is intact inside part 2: every FROZEN_RESPONSE_OMIT field is still hidden on PostgreSQL", () => {
    for (const [model, fields] of Object.entries(FROZEN_RESPONSE_OMIT as unknown as OmitConfig)) {
      for (const field of Object.keys(fields)) expect(constructedOmit[model]?.[field], `${model}.${field}`).toBe(true);
    }
  });

  it("verbatim records (audit images, gateway payloads) are never hidden fields - the named examples", () => {
    for (const [model, field] of VERBATIM_RECORDS) expect(constructedOmit[model]?.[field], `${model}.${field}`).toBeUndefined();
  });

  it("NO Json field of either client is ever hidden (derived from the DMMF, not a list)", () => {
    type Dm = { models: Array<{ name: string; fields: Array<{ name: string; type: string }> }> };
    const pgDm = createRequire(__filename)(PG_CLIENT_DIR).Prisma.dmmf.datamodel as Dm;
    const jsonOf = (dm: Dm) => dm.models.flatMap((m) => m.fields.filter((f) => f.type === "Json").map((f) => [omitKeyOf(m.name), f.name] as const));
    const mongoJson = jsonOf(MongoPrisma.dmmf.datamodel as unknown as Dm);
    const pgJson = jsonOf(pgDm);
    expect(mongoJson.length).toBe(26);
    expect(pgJson.length).toBeGreaterThanOrEqual(26);
    for (const [model, field] of VERBATIM_RECORDS) expect(pgJson.some(([m, f]) => m === model && f === field), `${model}.${field} is Json`).toBe(true);
    const hidden = [...mongoJson, ...pgJson].filter(([m, f]) => constructedOmit[m]?.[f]).map(([m, f]) => `${m}.${f}`);
    expect(hidden).toEqual([]);
  });

  it("RENAMED, NOT ADDED: each excluded pair is the Mongo field under a new name, and is NOT hidden", () => {
    const pgText = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.postgres.prisma"));
    const mongoText = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.prisma"));
    const pgDm = createRequire(__filename)(PG_CLIENT_DIR).Prisma.dmmf.datamodel as DatamodelLike;
    const mongoDm = MongoPrisma.dmmf.datamodel as unknown as DatamodelLike;
    const has = (dm: DatamodelLike, model: string, field: string) => !!dm.models.find((m) => m.name === model)?.fields.some((x) => x.name === field);
    const pairs = Object.entries(RENAMED_NOT_ADDED).flatMap(([model, byPg]) => Object.entries(byPg).map(([pgName, mongoName]) => ({ model, pgName, mongoName })));
    expect(pairs.map((p) => `${p.model}.${p.pgName}`).sort()).toEqual(["UtilityBill.companyId", "UtilityCompany.companyId", "UtilityCustomer.companyId"]);
    for (const { model, pgName, mongoName } of pairs) {
      const at = `${model}: ${mongoName} -> ${pgName}`;
      // both schema files AND both generated clients, so the exclusion fails loudly if either moves
      expect(mongoText.get(model)?.has(mongoName), `${at}: MongoDB schema has the old name`).toBe(true);
      expect(mongoText.get(model)?.has(pgName), `${at}: MongoDB schema lacks the new name`).toBe(false);
      expect(pgText.get(model)?.has(pgName), `${at}: PostgreSQL schema has the new name`).toBe(true);
      expect(pgText.get(model)?.has(mongoName), `${at}: PostgreSQL schema lacks the old name`).toBe(false);
      expect(has(mongoDm, model, mongoName), `${at}: MongoDB client has the old name`).toBe(true);
      expect(has(pgDm, model, pgName), `${at}: PostgreSQL client has the new name`).toBe(true);
      expect(constructedOmit[omitKeyOf(model)]?.[pgName], `${at}: never omitted`).toBeUndefined();
    }
  });
});

describe("ticket 55: the MongoDB client is not given the shim", () => {
  const saved = (globalThis as { __prisma?: unknown }).__prisma;
  afterAll(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    (globalThis as { __prisma?: unknown }).__prisma = saved;
  });

  it("with SUKAAN_DB unset, src/lib/prisma.ts constructs with FROZEN_RESPONSE_OMIT itself - the same object, nothing merged in", async () => {
    vi.resetModules();
    vi.stubEnv("SUKAAN_DB", "");
    delete (globalThis as { __prisma?: unknown }).__prisma;
    const mod = (await import("./prisma")) as { default: { _globalOmit?: unknown }; postgresResponseOmit: unknown };
    const options = (await import("./prisma-client-options")) as { FROZEN_RESPONSE_OMIT: unknown };
    expect(mod.postgresResponseOmit).toBeNull();
    expect(mod.default._globalOmit).toBe(options.FROZEN_RESPONSE_OMIT);
    expect(JSON.stringify(mod.default._globalOmit)).not.toContain("legacyId");
    await (mod.default as unknown as { $disconnect(): Promise<void> }).$disconnect();
  });
});

describe("ticket 55: the stale-client guard refuses to start", () => {
  const pgDm = (): DatamodelLike => createRequire(__filename)(PG_CLIENT_DIR).Prisma.dmmf.datamodel;
  const mongoDm = MongoPrisma.dmmf.datamodel as unknown as DatamodelLike;

  it("the real pair passes", () => {
    expect(() => assertShimCoversEveryModel(translationAddedOmit(pgDm(), mongoDm), pgDm(), mongoDm)).not.toThrow();
  });

  it("a 'Postgres' client that is really the Mongo schema (the shim would no-op) throws", () => {
    const omit = mergeOmit(FROZEN_RESPONSE_OMIT, translationAddedOmit(mongoDm, mongoDm));
    expect(() => assertShimCoversEveryModel(omit, mongoDm, mongoDm)).toThrow(/does not hide legacyId on 146 of 146/);
  });

  it("a stale client missing legacyId on one model throws, naming it", () => {
    const omit = translationAddedOmit(pgDm(), mongoDm);
    delete omit.lease.legacyId;
    expect(() => assertShimCoversEveryModel(omit, pgDm(), mongoDm)).toThrow(/on 1 of 146 shared model\(s\) \(Lease\)/);
  });
});

describe("translationAddedOmit / mergeOmit (pure)", () => {
  const dm = (models: Record<string, string[]>, relations: Record<string, string[]> = {}): DatamodelLike => ({
    models: Object.entries(models).map(([name, fields]) => ({
      name,
      fields: [...fields.map((f) => ({ name: f, kind: "scalar" })), ...(relations[name] ?? []).map((f) => ({ name: f, kind: "object" }))],
    })),
  });

  it("hides a Postgres-only scalar, keeps every field MongoDB has, ignores relations and Postgres-only models", () => {
    const out = translationAddedOmit(
      dm({ LeaseTenant: ["id", "leaseId", "legacyId", "companyId"], JoinOnly: ["legacyId", "a"] }, { LeaseTenant: ["company"] }),
      dm({ LeaseTenant: ["id", "leaseId"] }),
    );
    expect(out).toEqual({ leaseTenant: { legacyId: true, companyId: true } });
  });

  it("a RENAMED_NOT_ADDED pair is never hidden, even though MongoDB lacks the name", () => {
    const out = translationAddedOmit(dm({ UtilityBill: ["id", "legacyId", "companyId"] }), dm({ UtilityBill: ["id", "parentCompanyId"] }));
    expect(out).toEqual({ utilityBill: { legacyId: true } });
  });

  it("a model with nothing added gets no key; merging never un-hides", () => {
    expect(translationAddedOmit(dm({ Unit: ["id"] }), dm({ Unit: ["id"] }))).toEqual({});
    expect(mergeOmit({ unit: { propertyId: true } }, { unit: { legacyId: true } })).toEqual({ unit: { propertyId: true, legacyId: true } });
  });
});
