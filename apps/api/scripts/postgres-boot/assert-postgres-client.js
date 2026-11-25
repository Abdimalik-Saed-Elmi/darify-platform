/*
 * M1a step 1 — ASSERT THE GENERATED POSTGRES CLIENT IS REAL.
 *
 * `prisma generate` exiting 0 is not the claim. The claim is "a client that carries this schema's
 * models and enums", and the failure mode that cost two cycles on 24 November was a client that
 * existed and carried nothing. So this script counts `model` and `enum` declarations in
 * prisma/schema.postgres.prisma itself and requires that EVERY one of them is present in the
 * generated client — as a callable delegate for a model, as a value object for an enum.
 *
 * The verdict is the exit code (0 pass, 1 fail, 2 cannot answer), and it is also written to
 * verdict JSON on stdout so no verdict is ever grepped out of human output.
 *
 *   node scripts/postgres-boot/assert-postgres-client.js
 */
const fs = require("fs");
const path = require("path");

const API_ROOT = path.resolve(__dirname, "..", "..");
const SCHEMA = path.join(API_ROOT, "prisma", "schema.postgres.prisma");
const CLIENT_DIR = path.join(API_ROOT, "node_modules", ".prisma", "client-postgres");

function fail(code, message, extra) {
  console.log(JSON.stringify({ verdict: "FAIL", reason: message, ...extra }, null, 2));
  console.error(`ASSERT-POSTGRES-CLIENT: ${message}`);
  process.exit(code);
}

if (!fs.existsSync(SCHEMA)) fail(2, `schema not found: ${SCHEMA}`);
if (!fs.existsSync(CLIENT_DIR)) fail(2, `generated client directory not found: ${CLIENT_DIR}`);

const schemaText = fs.readFileSync(SCHEMA, "utf8");
const declaredModels = [...schemaText.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1]);
const declaredEnums = [...schemaText.matchAll(/^enum\s+(\w+)\s*\{/gm)].map((m) => m[1]);

if (declaredModels.length === 0 || declaredEnums.length === 0)
  fail(2, `schema parsed to ${declaredModels.length} models and ${declaredEnums.length} enums, which cannot be right`);

let mod;
try {
  mod = require(CLIENT_DIR);
} catch (e) {
  fail(2, `the generated client would not load: ${e.message}`);
}

const { PrismaClient, Prisma } = mod;
if (typeof PrismaClient !== "function") fail(1, "the generated module exports no PrismaClient constructor");

// The DMMF is what the client knows about the schema. A client generated from an empty datamodel
// still exports PrismaClient; it does not carry 149 models in its DMMF.
const dmmf = Prisma && Prisma.dmmf;
const dmmfModels = dmmf && dmmf.datamodel ? dmmf.datamodel.models.map((m) => m.name) : [];
const dmmfEnums = dmmf && dmmf.datamodel ? dmmf.datamodel.enums.map((e) => e.name) : [];

// A delegate is the thing application code actually calls. Instantiating needs no connection.
let client;
try {
  client = new PrismaClient({ datasources: { db: { url: "postgresql://unused:unused@127.0.0.1:1/unused" } } });
} catch (e) {
  fail(2, `the generated client would not instantiate: ${e.message}`);
}

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const missingDelegates = [];
for (const name of declaredModels) {
  const delegate = client[lower(name)];
  if (!delegate || typeof delegate.findMany !== "function") missingDelegates.push(name);
}
const missingDmmfModels = declaredModels.filter((m) => !dmmfModels.includes(m));
const missingEnumValues = [];
for (const name of declaredEnums) {
  const declaredValues = (schemaText.match(new RegExp(`^enum\\s+${name}\\s*\\{([^}]*)\\}`, "m")) || [, ""])[1]
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, "").trim())
    .filter((l) => /^\w+$/.test(l));
  // Prisma 6 exports an enum as a top-level named export of the client module; older layouts put
  // it under `Prisma.`. Both are looked for, because "absent" must mean absent, not "looked in one
  // place". (This is itself a fault this script found on its first run against a real client.)
  const generated = mod[name] || Prisma[name];
  if (!generated) {
    missingEnumValues.push({ enum: name, missing: declaredValues, reason: "enum object absent from the client" });
    continue;
  }
  const missing = declaredValues.filter((v) => generated[v] !== v);
  if (missing.length) missingEnumValues.push({ enum: name, missing, reason: "values absent from the generated enum" });
}
const missingDmmfEnums = declaredEnums.filter((e) => !dmmfEnums.includes(e));

const report = {
  schema: SCHEMA,
  clientDir: CLIENT_DIR,
  prismaClientVersion: (Prisma && Prisma.prismaVersion && Prisma.prismaVersion.client) || null,
  declared: { models: declaredModels.length, enums: declaredEnums.length },
  carried: { dmmfModels: dmmfModels.length, dmmfEnums: dmmfEnums.length, delegates: declaredModels.length - missingDelegates.length },
  missingDelegates,
  missingDmmfModels,
  missingDmmfEnums,
  missingEnumValues,
};

const ok =
  missingDelegates.length === 0 &&
  missingDmmfModels.length === 0 &&
  missingDmmfEnums.length === 0 &&
  missingEnumValues.length === 0;

console.log(JSON.stringify({ verdict: ok ? "PASS" : "FAIL", ...report }, null, 2));
client.$disconnect().catch(() => {});
process.exit(ok ? 0 : 1);
