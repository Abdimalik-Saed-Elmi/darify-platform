/*
 * Data import, step 2: reads the files the plan is made from.
 */
import fs from "fs";
import path from "path";
import { parsePrismaSchema } from "../../../src/architecture/prisma-schema";
import type { LiveFields } from "../checks";
import { DECLARATION } from "../declaration";
import { readDdl } from "./ddl";
import { buildPlan, type Plan, type PlanInput } from "./plan";
import { CannotStart } from "./read-only";

const API = path.join(__dirname, "..", "..", "..");
const read = (...file: string[]) => fs.readFileSync(path.join(API, ...file), "utf8");

/** Enum name -> its values as a source row holds them. */
export function enumsOf(schemaText: string): Record<string, string[]> {
  const blocks = [...schemaText.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)];
  return Object.fromEntries(
    blocks.map(([, name, body]) => [
      name,
      [...body.matchAll(/^\s*([A-Za-z]\w*)/gm)].map((m) => m[1]),
    ]),
  );
}

export function planInput(): PlanInput {
  const postgresText = read("prisma", "schema.postgres.prisma");
  const folder = path.join("prisma", "migrations-postgres");
  const migrations = fs.readdirSync(path.join(API, folder)).filter((f) => f.endsWith(".sql"));
  return {
    declaration: DECLARATION,
    postgres: parsePrismaSchema(postgresText),
    prepared: parsePrismaSchema(read("prisma", "schema.prisma")),
    live: JSON.parse(read("scripts", "import", "live-fields.json")) as LiveFields,
    enums: enumsOf(postgresText),
    ddl: readDdl(migrations.sort().map((file) => read(folder, file))),
  };
}

export function sourcePlan(
  knownFields: readonly string[] = [],
  knownMissing: readonly string[] = [],
): { plan: Plan; schemaSha: string } {
  const input = planInput();
  if (knownFields.some((f) => !input.declaration.tables.live.includes(f.split(".")[0])))
    throw new CannotStart("--known-field does not name a collection that is copied");
  const plan = buildPlan({ ...input, knownFields, knownMissing });
  if (knownMissing.some((name) => !plan.collections.includes(name)))
    throw new CannotStart("--known-missing does not name a collection that is copied");
  return { plan, schemaSha: input.live.sourceSha };
}
