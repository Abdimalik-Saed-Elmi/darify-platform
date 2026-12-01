import path from "path";
import { createRequire } from "module";
import { describe, expect, it } from "vitest";
import { Prisma as MongoPrisma } from "@prisma/client";
import { FROZEN_RESPONSE_OMIT } from "./prisma-client-options";
import { buildTranslator, missingOnPostgres, RENAMED_SCALARS, type DmmfModel } from "./postgres-translated-fields";
import { invertRenames, mergeOmit, omitKeyOf, RENAMED_NOT_ADDED, translationAddedOmit, type DatamodelLike } from "./translation-added-omit";

/*
 * THE MERGED STATE of ticket 55 (PR #27, the omit) and ticket 53 (PR #28, the translator), on the
 * REAL generated clients. CI generates the PostgreSQL client ("Generate the Prisma client" step), so
 * a missing client here is a FAILURE, never a skip - as in translation-added-omit.test.ts.
 *
 * (iii) is tested by COMPOSITION, because CI's PostgreSQL holds no lane schema: a row of each renamed
 * model carrying every PostgreSQL scalar is put through exactly what the PostgreSQL client does -
 * Prisma's global omit (the real `postgresResponseOmit` computation: FROZEN_RESPONSE_OMIT merged with
 * translationAddedOmit of the real clients) removes the omitted top-level scalars, then the real
 * translator rewrites the row. The same three reads against a real PostgreSQL through src/lib/prisma.ts
 * are scripts/m2/probe-translated-fields.ts section 3, committed under review-fixes/.
 */

const API = path.resolve(__dirname, "..", "..");
const pgModule = createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres"));
const pgDm = pgModule.Prisma.dmmf.datamodel as DatamodelLike & { models: DmmfModel[] };
const mongoDm = MongoPrisma.dmmf.datamodel as unknown as DatamodelLike & { models: DmmfModel[] };
const RENAMED_MODELS = ["UtilityBill", "UtilityCompany", "UtilityCustomer"];
const fieldsOf = (dm: DatamodelLike, model: string) => new Set(dm.models.find((m) => m.name === model)?.fields.map((f) => f.name) ?? []);
const omit = mergeOmit(FROZEN_RESPONSE_OMIT, translationAddedOmit(pgDm, mongoDm));

describe("merged state: one source of truth for the renames, in opposite directions", () => {
  it("RENAMED_NOT_ADDED is exactly the inversion of RENAMED_SCALARS (Postgres -> Mongo vs Mongo -> Postgres)", () => {
    expect(Object.keys(RENAMED_SCALARS).sort()).toEqual(RENAMED_MODELS);
    expect(RENAMED_NOT_ADDED).toEqual(invertRenames(RENAMED_SCALARS));
    for (const m of RENAMED_MODELS) {
      expect(RENAMED_SCALARS[m]).toEqual({ parentCompanyId: "companyId" });
      expect(RENAMED_NOT_ADDED[m]).toEqual({ companyId: "parentCompanyId" });
    }
  });
  it("THE TRAP: passing RENAMED_SCALARS un-inverted would re-hide companyId", () => {
    // What a drop-in swap would compute: the lookup asks for PostgreSQL names among Mongo-name keys.
    for (const m of RENAMED_MODELS) {
      expect(RENAMED_SCALARS[m]?.["companyId"]).toBeUndefined();
      expect(RENAMED_NOT_ADDED[m]?.["companyId"]).toBe("parentCompanyId");
    }
  });
  it("invertRenames refuses two renames onto one PostgreSQL name", () => {
    expect(() => invertRenames({ M: { a: "x", b: "x" } })).toThrow(/M\.x/);
  });
});

describe("merged state on the REAL clients", () => {
  it("reverse asserts: MongoDB LACKS companyId and PostgreSQL LACKS parentCompanyId on the three models", () => {
    for (const m of RENAMED_MODELS) {
      expect(fieldsOf(mongoDm, m).has("companyId"), `${m}: MongoDB client lacks companyId`).toBe(false);
      expect(fieldsOf(mongoDm, m).has("parentCompanyId"), `${m}: MongoDB client has parentCompanyId`).toBe(true);
      expect(fieldsOf(pgDm, m).has("parentCompanyId"), `${m}: PostgreSQL client lacks parentCompanyId`).toBe(false);
      expect(fieldsOf(pgDm, m).has("companyId"), `${m}: PostgreSQL client has companyId`).toBe(true);
    }
  });
  it("(i) every RENAMED_SCALARS target is absent from translationAddedOmit(real pg, real mongo) and from the constructed omit", () => {
    const added = translationAddedOmit(pgDm, mongoDm);
    for (const [model, renames] of Object.entries(RENAMED_SCALARS)) {
      for (const pgName of Object.values(renames)) {
        expect(added[omitKeyOf(model)]?.[pgName], `${model}.${pgName} not in translationAddedOmit`).toBeUndefined();
        expect(omit[omitKeyOf(model)]?.[pgName], `${model}.${pgName} not in the constructed omit`).toBeUndefined();
      }
      // and the shim is live on the same model: legacyId IS hidden, so (i) is not a vacuous empty omit
      expect(omit[omitKeyOf(model)]?.legacyId).toBe(true);
    }
  });
  it("(ii) buildTranslator(real pg, real mongo) builds, and its completeness diff is exactly the six fields", () => {
    expect(missingOnPostgres(pgDm.models, mongoDm.models)).toEqual([
      "PromoCode.companyIds",
      "User.utilityCompanyIds",
      "UtilityBill.parentCompanyId",
      "UtilityCompany.assignedBuildingIds",
      "UtilityCompany.parentCompanyId",
      "UtilityCustomer.parentCompanyId",
    ]);
    expect(() => buildTranslator(pgDm.models, mongoDm.models)).not.toThrow();
  });
  it("(iii) findFirst() with no select on each renamed model returns parentCompanyId (omit, then translator)", () => {
    const t = buildTranslator(pgDm.models, mongoDm.models);
    for (const model of RENAMED_MODELS) {
      const scalars = pgDm.models.find((m) => m.name === model)!.fields.filter((f) => f.kind !== "object");
      const dbRow = Object.fromEntries(scalars.map((f) => [f.name, `${model}.${f.name}`]));
      const args = t.args(model, "findFirst", undefined) as { include?: Record<string, unknown> } | undefined;
      // the global omit, as Prisma applies it: drop every omitted top-level scalar
      const hidden = omit[omitKeyOf(model)] ?? {};
      const afterOmit: Record<string, unknown> = Object.fromEntries(Object.entries(dbRow).filter(([k]) => !hidden[k]));
      // the join include the translator asked for comes back as rows (UtilityCompany only)
      for (const rel of Object.keys(args?.include ?? {})) afterOmit[rel] = [];
      const row = t.result(model, "findFirst", afterOmit) as Record<string, unknown>;
      expect(row.parentCompanyId, `${model}: parentCompanyId present`).toBe(`${model}.companyId`);
      expect("companyId" in row, `${model}: no companyId key leaks`).toBe(false);
      expect("legacyId" in row, `${model}: legacyId still hidden`).toBe(false);
      // and the row's key set is exactly the MongoDB model's scalars
      const mongoScalars = mongoDm.models.find((m) => m.name === model)!.fields.filter((f) => f.kind !== "object").map((f) => f.name);
      const hiddenOnMongoToo = Object.keys(FROZEN_RESPONSE_OMIT[omitKeyOf(model) as keyof typeof FROZEN_RESPONSE_OMIT] ?? {});
      expect(Object.keys(row).sort(), `${model}: the frozen MongoDB shape`).toEqual(mongoScalars.filter((f) => !hiddenOnMongoToo.includes(f)).sort());
    }
  });
});
