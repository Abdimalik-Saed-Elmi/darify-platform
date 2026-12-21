import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { condition, conditions, readDdl } from "./counts/ddl";
import { planInput, sourcePlan } from "./counts/input";
import { KINDS, buildPlan, kindOfLink, type Plan } from "./counts/plan";
import { WriteRefused, assertReadOnly } from "./counts/read-only";
import { readable } from "./counts/report";
import { exitCodeOf, type Report, type Result } from "./counts/run";

const input = planInput();
const { plan } = sourcePlan([]);
const ids = plan.counts.map((c) => c.id);

/** Every check, one line per kind and model, so that a check that goes missing shows in a diff. */
function checkLines({ counts }: Plan): string[] {
  const lines = new Map<string, string[]>();
  for (const { kind, label } of counts) {
    const [, model, rest] = /^(\w+)\.(.+)$/.exec(label) ?? ["", label, "(all)"];
    const key = `${kind} | ${model}`;
    lines.set(key, [...(lines.get(key) ?? []), rest]);
  }
  return [...lines].map(([key, rest]) => `${key} | ${rest.sort().join("; ")}`).sort();
}

describe("the plan of counts", () => {
  it("is exactly the list in checks.txt", () => {
    // A wanted change: run this once with IMPORT_WRITE_CHECKS=1 and read the diff.
    const file = path.join(__dirname, "counts", "checks.txt");
    if (process.env.IMPORT_WRITE_CHECKS) fs.writeFileSync(file, `${checkLines(plan).join("\n")}\n`);
    const listed = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
    expect(checkLines(plan)).toEqual(listed);
  });

  it("asks each question once, and has at least one of every kind", () => {
    expect(new Set(ids).size).toBe(ids.length);
    const kinds = new Set<string>(plan.counts.map((c) => c.kind));
    expect(Object.keys(KINDS).filter((k) => !kinds.has(k))).toEqual(["knownMissing", "knownField"]);
  });

  it("covers every copied unique index and required column of the migrations", () => {
    const { ddl, declaration, postgres, live } = input;
    const table = new Map([...postgres.models.values()].map((m) => [m.collection, m.name]));
    const uniques = ddl.indexes.filter(
      (i) =>
        i.unique &&
        declaration.tables.live.includes(table.get(i.table)!) &&
        i.columns[0] !== "legacy_id",
    );
    expect(plan.counts.filter((c) => c.kind === "duplicate")).toHaveLength(uniques.length);
    // The money guards that only the migrations hold.
    for (const id of [
      "duplicate:FinancialPayment.companyId+gatewayReference",
      "duplicate:FinancialPayment.companyId+receiptNumber",
      "duplicate:UtilityCharge.companyId+unitId+type+periodStart",
      "duplicate:UtilityBill.unitId+billingPeriodStart+billingPeriodEnd",
    ])
      expect(ids).toContain(id);
    const missing = declaration.tables.live.flatMap((model) =>
      postgres.models
        .get(model)!
        .fields.filter(
          (f) =>
            !f.isOptional &&
            !f.isList &&
            !postgres.models.has(f.type) &&
            f.name !== "id" &&
            f.name in live.models[model],
        )
        .map((f) => `${model}.${f.name}`)
        .filter((c) => !ids.includes(`required:${c}`) && !ids.includes(`requiredDefault:${c}`)),
    );
    expect(missing).toEqual([]);
  });

  it("leaves nothing out without saying so", () => {
    const out = plan.leftOut.map((l) => l.what);
    expect(out).toContain("Rent invoices of one lease that bill the same days");
    // WaafiPayTransaction: a settlement's audit entry names the attempt by its referenceId (WaafiPay fixes, round 2).
    expect(out).toContain("AuditLog.entityId where entityType is PROCESS or SYSTEM_FEE or WaafiPayTransaction or PlatformWaafiPayTransaction");
    const { ddl, declaration, postgres } = input;
    const table = new Map([...postgres.models.values()].map((m) => [m.collection, m]));
    const said = [...out, ...plan.counts.map((c) => c.label)];
    const silent = ddl.foreignKeys
      .filter((k) => declaration.tables.live.includes(table.get(k.table)!.name))
      .map((k) => {
        const model = table.get(k.table)!;
        const field = (column: string) =>
          model.fields.find((f) => f.attributes.includes(`@map("${column}")`) || f.name === column)!
            .name;
        return `${model.name}.${k.columns.map(field).join("+")} -> ${table.get(k.target)!.name}`;
      })
      .filter((link) => !said.includes(link));
    expect(silent).toEqual([]);
  });

  it.each([
    ["JournalEntry.sourceId", ["Invoice"], "history"],
    ["JournalEntry.sourceId", ["Lease"], "reference"],
    // The company of a row that is not the audit log must be there.
    ["JournalEntry.sourceId", ["Company"], "reference"],
    ["AuditLog.entityId", ["Company"], "history"],
    ["AuditLog.companyId", ["Company"], "reference"],
    ["AuditLog.entityId", ["Ownership", "User"], "ambiguous"],
    ["AuditLog.entityId", ["Invoice", "OwnerInvoice"], "ambiguous"],
    ["AuditLog.entityId", ["FinancialPayment", "OwnerInvoicePayment"], "ambiguous"],
    ["AuditLog.entityId", ["Invoice", "Expense"], "history"],
    ["Expense.cancelledById", ["User"], "history"],
    ["JournalLine.ownerId", ["User"], "reference"],
  ])("judges a lost id of %s in %j as %s", (column, targets, kind) => {
    expect(kindOfLink(column, targets)).toBe(kind);
  });

  it("stops on a column type it has no check for", () => {
    const copy = planInput();
    copy.postgres.models.get("Unit")!.fields.find((f) => f.name === "floorNumber")!.type = "Bytes";
    expect(() => buildPlan(copy)).toThrow("no check is written for the type Bytes");
  });
});

describe("reading the migrations", () => {
  it("drops an index that a later file drops, and reads its replacement", () => {
    const { indexes } = readDdl([
      'CREATE UNIQUE INDEX "a" ON "t"("x");',
      '-- CREATE UNIQUE INDEX in a comment\nDROP INDEX "a";\nCREATE UNIQUE INDEX "b" ON "t" ("x") WHERE "gone" = false;',
    ]);
    expect(indexes).toEqual([
      { name: "b", table: "t", columns: ["x"], unique: true, where: '"gone" = false' },
    ]);
  });

  it("stops on a statement it cannot read", () => {
    expect(() => readDdl(['CREATE UNIQUE INDEX "a" ON "t"(lower("x"));'])).toThrow("CREATE INDEX");
    const exclude = (name: string) => [
      `ALTER TABLE "invoice" ADD CONSTRAINT "${name}" EXCLUDE USING gist ("lease_id" WITH =);`,
    ];
    const known = "invoice_lease_rent_period_live_excl";
    expect(readDdl(exclude(known)).exclusions).toEqual([known]);
    expect(input.ddl.exclusions).toEqual([known]);
    expect(() => readDdl(exclude("another_excl"))).toThrow("EXCLUDE constraint another_excl");
    expect(() => readDdl(['CREATE TABLE "t" (EXCLUDE USING gist ("a" WITH =));'])).toThrow(
      "1 EXCLUDE constraints could not be read",
    );
    expect(() => readDdl(['ALTER TABLE t ADD FOREIGN KEY ("x") REFERENCES "u"("id");'])).toThrow(
      "foreign keys",
    );
    expect(() => condition('lower("x") = 1', (c) => c)).toThrow("cannot read");
    expect(() => condition('"x" =', (c) => c)).toThrow("cannot read");
  });

  it("turns a CHECK into the same condition", () => {
    const body = `("k" = 'A' AND COALESCE("v", 0) = 0)\n OR ("k" IS NULL AND "v" <= 100)`;
    expect(conditions(body, (c) => c)).toEqual({
      $or: [
        { $and: [{ $eq: ["$k", "A"] }, { $eq: [{ $ifNull: ["$v", 0] }, 0] }] },
        { $and: [{ $eq: [{ $ifNull: ["$k", null] }, null] }, { $lte: ["$v", 100] }] },
      ],
    });
  });
});

describe("the read-only guard", () => {
  it.each([
    { find: "Unit", filter: { $where: "sleep(1)" } },
    { find: "Unit", filter: { $expr: { $function: { body: "", args: [], lang: "js" } } } },
    {
      aggregate: "Unit",
      pipeline: [{ $group: { _id: null, a: { $accumulator: { init: "", lang: "js" } } } }],
    },
    { aggregate: "Unit", pipeline: [{ $match: {} }, { $out: "Copy" }] },
    { aggregate: "Unit", pipeline: [{ $merge: "Copy" }] },
    {
      aggregate: "Unit",
      pipeline: [{ $lookup: { from: "User", as: "u", pipeline: [{ $out: "Copy" }] } }],
    },
    { aggregate: "Unit", pipeline: [{ $facet: { a: [{ $out: "Copy" }] } }] },
    { aggregate: "Unit", pipeline: [{ $unionWith: { coll: "User", pipeline: [] } }] },
    { aggregate: "Unit" },
    {},
  ])("refuses %j", (command) => {
    expect(() => assertReadOnly(command)).toThrow(WriteRefused);
  });

  it("is in the only file here that can open a database", () => {
    const files = ["count-source.ts"].concat(
      fs.readdirSync(path.join(__dirname, "counts")).map((f) => `counts/${f}`),
    );
    const opens = files.filter((file) => {
      const text = fs.readFileSync(path.join(__dirname, file), "utf8");
      const imports = [...text.matchAll(/^import (?!type )[\s\S]*? from "([^"]+)";/gm)];
      return (
        /\b(require|import)\(/.test(text) || imports.some((m) => /^(mongodb|@prisma)/.test(m[1]))
      );
    });
    expect(opens).toEqual(["counts/read-only.ts"]);
  });
});

describe("the verdict", () => {
  const result = (status: Result["status"], found: number | null): Result => ({
    id: "type:Unit.status",
    kind: "type",
    collection: "Unit",
    label: "Unit.status",
    status,
    found,
    why: status === "COULD NOT RUN" ? "MaxTimeMSExpired" : undefined,
  });

  it("puts a count that could not run above everything else", () => {
    const ok = result("OK", 0);
    const bad = result("NEEDS A DECISION", 4);
    const lost = result("COULD NOT RUN", null);
    expect(exitCodeOf([ok])).toBe(0);
    expect(exitCodeOf([ok, bad])).toBe(1);
    expect(exitCodeOf([ok, bad, lost])).toBe(2);
  });

  it("shows it as not run, never as a number", () => {
    const text = readable({
      verdict: "COULD NOT RUN",
      exitCode: 2,
      rowsRead: { Unit: null },
      notThere: [],
      leftOut: [],
      results: [result("COULD NOT RUN", null)],
    } as unknown as Report);
    expect(text).toContain("[COULD NOT RUN]");
    expect(text).toContain("Unit.status: could not run (MaxTimeMSExpired)");
    expect(text).toMatch(/Unit +could not be read/);
    expect(text).not.toMatch(/Unit\.status: \d/);
  });
});
