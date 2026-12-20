/*
 * Data import: writes live-fields.json, the model, field and type names of the live schema.
 *
 *   git -C <live clone> show <sha>:prisma/schema.prisma > live.prisma
 *   ts-node --transpile-only scripts/import/generate-live-fields.ts <sha> live.prisma
 *
 * The live schema is private and this repository is public, so a name is written only when
 * prisma/schema.prisma already holds the same model, field and type. The rest are counted in the file
 * and named on the terminal only. Relation fields store nothing and are left out.
 */
import fs from "fs";
import path from "path";
import { parsePrismaSchema, type PrismaSchema } from "../../src/architecture/prisma-schema";
import type { LiveFields } from "./checks";

export function liveFields(sha: string, live: PrismaSchema, published: PrismaSchema) {
  const models: LiveFields["models"] = {};
  const withheld: string[] = [];
  for (const model of live.models.values()) {
    const known = published.models.get(model.name);
    if (!known) {
      withheld.push(model.name);
      continue;
    }
    models[model.name] = {};
    for (const field of model.fields) {
      if (live.models.has(field.type)) continue;
      const same = known.fields.find((f) => f.name === field.name);
      if (same?.type === field.type && same.isList === field.isList) {
        models[model.name][field.name] = field.type + (field.isList ? "[]" : "");
      } else withheld.push(`${model.name}.${field.name}`);
    }
  }
  return { file: { sourceSha: sha, withheld: withheld.length, models }, withheld };
}

if (require.main === module) {
  const [sha, livePath] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(sha ?? "") || !livePath)
    throw new Error("usage: <full sha> <live schema file>");
  const read = (file: string) => parsePrismaSchema(fs.readFileSync(file, "utf8"));
  const published = read(path.join(__dirname, "..", "..", "prisma", "schema.prisma"));
  const { file, withheld } = liveFields(sha, read(livePath), published);
  fs.writeFileSync(path.join(__dirname, "live-fields.json"), `${JSON.stringify(file, null, 2)}\n`);
  process.stdout.write(
    `${Object.keys(file.models).length} models; withheld: ${withheld.join(", ") || "none"}\n`,
  );
}
