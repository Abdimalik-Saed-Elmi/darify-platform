import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FROZEN_RESPONSE_OMIT } from "./prisma-client-options";
import { mergeOmit, omitKeyOf, translationAddedOmit, type DatamodelLike, type OmitConfig } from "./translation-added-omit";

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

/** The oracle: every (model key, field) the PostgreSQL schema file has and the MongoDB schema file does not. */
function addedByText(): Array<[string, string]> {
  const pg = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.postgres.prisma"));
  const mongo = scalarFieldsFromSchemaText(path.join(API, "prisma", "schema.prisma"));
  const out: Array<[string, string]> = [];
  for (const [model, fields] of pg) {
    const had = mongo.get(model);
    if (!had) continue;
    for (const f of fields) if (!had.has(f)) out.push([omitKeyOf(model), f]);
  }
  return out;
}

/**
 * Audit images and stored gateway payloads: evidence, not responses. They are Json values, which a
 * global omit never descends into, and none of them may be hidden as a field either.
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
    expect(added.length).toBeGreaterThan(146); // legacyId on 146 shared models + ADR-054's companyId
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

  it("verbatim records (audit images, gateway payloads) are never hidden fields", () => {
    for (const [model, field] of VERBATIM_RECORDS) expect(constructedOmit[model]?.[field], `${model}.${field}`).toBeUndefined();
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

  it("a model with nothing added gets no key; merging never un-hides", () => {
    expect(translationAddedOmit(dm({ Unit: ["id"] }), dm({ Unit: ["id"] }))).toEqual({});
    expect(mergeOmit({ unit: { propertyId: true } }, { unit: { legacyId: true } })).toEqual({ unit: { propertyId: true, legacyId: true } });
  });
});
