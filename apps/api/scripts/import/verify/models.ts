/*
 * Data import, step 5: what is compared, read from the two schemas. Nothing here comes from the load:
 * a mistake shared with it would hide itself.
 */
import fs from "fs";
import path from "path";
import type { PrismaField } from "../../../src/architecture/prisma-schema";
import { planInput } from "../counts/input";
import { CannotStart } from "../counts/read-only";

const VERDICTS = path.join(
  ...[__dirname, "..", "..", "..", "..", ".."],
  ...["docs", "scripts", "money-verdicts", "verdicts.json"],
);

export interface NumberColumn {
  /** Its name in the source. */
  field: string;
  column: string;
  kind: "float" | "whole" | "inside";
}
export interface Model {
  model: string;
  collection: string;
  table: string;
  numbers: NumberColumn[];
  /** The numbers that are an amount of money, or a rate or share of one. */
  currency: NumberColumn[];
  /** The field that names the company, on the row or on the row that `via` names. */
  company?: { field: string; via?: { field: string; collection: string } };
  fields: ReadonlyMap<string, string>;
}

/** Where the company is not simply `companyId`, read from the schema of the source. */
const COMPANY: Readonly<Record<string, readonly [string, string?, string?]>> = {
  UtilityCompany: ["parentCompanyId"],
  UtilityCustomer: ["parentCompanyId"],
  UtilityBill: ["parentCompanyId"],
  LeaseTenant: ["companyId", "leaseId", "Lease"],
  PayrollLine: ["companyId", "payrollId", "Payroll"],
  SalaryStructureAllowance: ["companyId", "salaryStructureId", "SalaryStructure"],
  SalaryStructureDeduction: ["companyId", "salaryStructureId", "SalaryStructure"],
  UtilityCompanyIntegrationSettings: ["parentCompanyId", "utilityCompanyId", "UtilityCompany"],
  UtilityCompanyPdfSettings: ["parentCompanyId", "utilityCompanyId", "UtilityCompany"],
  UtilityCompanySmsSettings: ["parentCompanyId", "utilityCompanyId", "UtilityCompany"],
  UtilityCompanyWhatsAppSettings: ["parentCompanyId", "utilityCompanyId", "UtilityCompany"],
};

const columnOf = (f: PrismaField) => /@map\("(\w+)"\)/.exec(f.attributes)?.[1] ?? f.name;

export interface JoinTable {
  table: string;
  model: string;
  list: string;
  collection: string;
  /** The two columns, each with the table it points to: the row with the list, then its member. */
  ends: { column: string; table: string }[];
}
export interface Shape {
  models: ReadonlyMap<string, Model>;
  joins: JoinTable[];
  /** Tables that must hold no row. */
  closed: string[];
}

export function shape(): Shape {
  const { declaration, postgres, prepared } = planInput();
  const { verdicts } = JSON.parse(fs.readFileSync(VERDICTS, "utf8")) as {
    verdicts: Record<string, { verdict: string }>;
  };
  const isCurrency = (label: string) =>
    ["MONEY", "RATE", "SPLIT"].includes(verdicts[label]?.verdict);
  const { live, join } = declaration.tables;
  const models = new Map<string, Model>();
  for (const model of [...live, ...Object.keys(declaration.tables.prepared)]) {
    const to = postgres.models.get(model)!;
    const from = prepared.models.get(model)!;
    const stored = to.fields.filter((f) => !postgres.models.has(f.type));
    const numbers = stored.flatMap((f): NumberColumn[] => {
      const kind =
        f.type === "Json" || f.isList
          ? "inside"
          : f.type === "Float"
            ? "float"
            : ["Int", "BigInt"].includes(f.type)
              ? "whole"
              : undefined;
      if (f.type === "Decimal") throw new CannotStart(`${model}.${f.name}: no rule for a decimal`);
      if (!kind || (kind === "inside" && !["Json", "Int", "Float"].includes(f.type))) return [];
      if (!from.fields.some((s) => s.name === f.name && s.type === f.type))
        throw new CannotStart(`${model}.${f.name} is not a number of the source's schema`);
      return [{ field: f.name, column: columnOf(f), kind }];
    });
    const [field, viaField, viaModel] = COMPANY[model] ?? ["companyId"];
    const has = stored.some((f) => f.name === "companyId");
    if (has && !viaField && !from.fields.some((f) => f.name === field))
      throw new CannotStart(`${model}: nothing says which source field names its company`);
    models.set(model, {
      model,
      collection: from.collection,
      table: to.collection,
      numbers,
      currency: numbers.filter((n) => isCurrency(`${model}.${n.field}`)),
      company: has
        ? {
            field,
            via: viaField
              ? { field: viaField, collection: prepared.models.get(viaModel!)!.collection }
              : undefined,
          }
        : model === "Company"
          ? { field: "_id" }
          : undefined,
      fields: new Map(stored.map((f) => [f.name, columnOf(f)])),
    });
  }
  const joins = Object.entries(join).map(([model, { from, owner, member }]): JoinTable => {
    const { collection: table, fields } = postgres.models.get(model)!;
    const [ownerModel, list] = from.split(".");
    return {
      model,
      table,
      list,
      collection: prepared.models.get(ownerModel)!.collection,
      ends: [owner, member].map((name) => ({
        column: columnOf(fields.find((f) => f.name === name)!),
        table: postgres.models.get(fields.find((f) => f.relationFields?.includes(name))!.type)!
          .collection,
      })),
    };
  });
  const filled = new Set([...models.keys(), ...Object.keys(join)]);
  const closed = [...postgres.models.values()]
    .filter((m) => !filled.has(m.name))
    .map((m) => m.collection);
  return { models, joins, closed };
}
