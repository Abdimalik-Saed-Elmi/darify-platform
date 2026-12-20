/*
 * The parts of the load that need no database: new ids, one row's conversion, the written rules, and
 * which columns may name a record that is gone.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { Long, ObjectId } from "mongodb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "./import-data";
import { settled } from "./load/before";
import { kindOfLink } from "./counts/plan";
import { newId, oldIdsIn, translateInside } from "./load/ids";
import { convert, NotCovered, type Known, type SourceRow } from "./load/rows";
import { MAY_BE_LEFT_OUT, readRules, Rules, type Rule } from "./load/rules";
import { assertHere, stageName } from "./load/stage";

const { plans, order } = settled();
const A = "64a0000000000000000000a1";
const B = "64a0000000000000000000b2";
const C = "64a0000000000000000000c3";

const rule = (change: Partial<Rule>): Rule => ({
  model: "SmsMessage",
  column: "buildingId",
  reason: "missing-parent",
  action: "set-empty",
  why: "a test",
  decidedBy: "a test",
  date: "2026-12-20",
  ...change,
});

describe("new ids", () => {
  it("are the same on every run, and differ by model", () => {
    // Written down: a change of this value changes every id of an import.
    expect(newId("Company", A)).toBe("c3c05pftt0xpo01hwmfzyu2bf");
    expect(newId("Company", A.toUpperCase())).toBe(newId("Company", A));
    expect(newId("User", A)).not.toBe(newId("Company", A));
    expect(() => newId("Company", "not an id")).toThrow();
  });

  it("replace old ids inside text, lists and JSON, and nothing else", () => {
    const value = { [`k:${A}`]: [`x-${B}-y`, 3, null, `${A}${B}`], c: C };
    expect(oldIdsIn(value).sort()).toEqual([A, B, C]);
    expect(translateInside(value, (id) => (id === C ? undefined : `<${id.slice(-2)}>`))).toEqual({
      "k:<a1>": ["x-<b2>-y", 3, null, `${A}${B}`],
      c: C,
    });
  });
});

describe("one row", () => {
  const known = (models: Record<string, string[]>, refused: string[] = []): Known => ({
    modelsWith: (id) => models[id] ?? [],
    isRefused: (model, id) => refused.includes(`${model} ${id}`),
    isLater: () => false,
    fromParent: () => undefined,
  });
  const plan = plans.get("JournalEntry")!;
  const id = (text: string, column: string) =>
    plan.columns.find((c) => c.name === column)!.isObjectId ? new ObjectId(text) : text;
  const entry = (change: SourceRow = {}): SourceRow => ({
    _id: new ObjectId(A),
    companyId: id(B, "companyId"),
    date: new Date("2026-01-02T03:04:05.678Z"),
    memo: "m",
    sourceType: "MANUAL",
    postingKey: `${B}:MANUAL:${C}`,
    isManual: true,
    totalAmount: 0.1 + 0.2,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...change,
  });
  const company = { [B]: ["Company"] };
  const one = (change: SourceRow, models = company, refused: string[] = [], rules = new Rules()) =>
    convert(plan, entry(change), known(models, refused), rules);

  it("carries its values exactly", () => {
    const made = one({});
    expect(made.refusal).toBeUndefined();
    const { row } = made as { row: Record<string, unknown> };
    expect(row).toMatchObject({
      id: newId("JournalEntry", A),
      legacy_id: A,
      company_id: newId("Company", B),
      date: "2026-01-02T03:04:05.678Z",
      total_amount: 0.30000000000000004,
      // An id that names no imported row stays as it was.
      posting_key: `${newId("Company", B)}:MANUAL:${C}`,
    });
    expect(one({ totalAmount: -0 })).toMatchObject({ row: { total_amount: "-0" } });
  });

  it.each([
    ["missing-parent", "companyId", { companyId: id(C, "companyId") }],
    ["required-missing", "companyId", { companyId: null }],
    ["required-missing", "memo", { memo: undefined }],
    ["bad-type", "memo", { memo: 5 }],
    ["nul-character", "memo", { memo: "a\u0000" }],
    ["bad-type", "date", { date: "2026-01-01" }],
    ["bad-type", "date", { date: new Date(NaN) }],
    ["bad-number", "totalAmount", { totalAmount: Infinity }],
    ["bad-number", "totalAmount", { totalAmount: "1" }],
    ["bad-number", "totalAmount", { totalAmount: Long.fromString("9007199254740993") }],
    ["bad-number", "number", { number: 2 ** 31 }],
    ["bad-number", "number", { number: 1.5 }],
    ["bad-type", "id", { _id: "text" }],
  ])("refuses %s in %s", (reason, column, change) => {
    expect(one(change).refusal).toMatchObject({ reason, column });
  });

  it("names its own fault before its parent's, and a refused parent apart from a missing one", () => {
    const refused = [`Company ${B}`];
    expect(one({}, company, refused).refusal).toEqual({
      reason: "parent-refused",
      column: "companyId",
      pointsTo: B,
    });
    expect(one({ memo: 5 }, company, refused).refusal).toMatchObject({ column: "memo" });
  });

  it("keeps history that names a deleted record, and never when the id could name two tables", () => {
    const made = one({ sourceType: "EXPENSE", sourceId: id(C, "sourceId") });
    expect(made).toMatchObject({
      row: { source_id: newId("Expense", C) },
      kept: [{ column: "sourceId", kind: "target-deleted", target: "Expense", targetOldId: C }],
    });
    const log = plans.get("AuditLog")!;
    const line = (entityType: string) => ({
      _id: new ObjectId(A),
      entityType,
      entityId: log.columns.find((c) => c.name === "entityId")!.isObjectId ? new ObjectId(C) : C,
    });
    const fault = (models: Record<string, string[]>) =>
      convert(
        log,
        { ...line("INVOICE"), action: "CREATE", createdAt: new Date(0) },
        known(models),
        new Rules(),
      );
    expect(fault({}).refusal).toMatchObject({ reason: "ambiguous-target", pointsTo: C });
    expect(fault({ [C]: ["Invoice", "OwnerInvoice"] }).refusal).toMatchObject({
      reason: "ambiguous-target",
    });
  });

  it("carries what names no row here, and lists it when it is written like an id", () => {
    const when = { timestamp: new Date(0), createdAt: new Date(0), updatedAt: new Date(0) };
    const line = (entityType: string, entityId: string) =>
      convert(
        plans.get("AuditLog")!,
        { ...when, _id: new ObjectId(A), entityType, entityId, action: "CREATE", isDeleted: false },
        known({}),
        new Rules(),
      );
    expect(line("SYSTEM_FEE", C)).toMatchObject({
      row: { entity_id: C },
      kept: [{ column: "entityId", kind: "no-row-kind" }],
    });
    expect(line("PROCESS", "A_WORD")).toMatchObject({ row: { entity_id: "A_WORD" }, kept: [] });
  });

  it("stops on a kind that nobody declared", () => {
    expect(() => one({ sourceType: "PLANTED", sourceId: id(C, "sourceId") })).toThrow(NotCovered);
  });

  it("never gives a bill without isVoided the standard value", () => {
    const made = convert(
      plans.get("UtilityBill")!,
      { _id: new ObjectId(A) },
      known({}),
      new Rules(),
    );
    expect(made.refusal).toBeDefined();
    const bill = { model: "UtilityBill", column: "isVoided", reason: "required-missing" } as const;
    expect(() => new Rules([rule({ ...bill, action: "take-default" })], plans)).toThrow(
      "never takes its standard value",
    );
  });
});

describe("written rules", () => {
  it.each([
    [{ why: " " }, "why is missing"],
    [{ date: "today" }, "date is not like"],
    [{ column: "nothing" }, "no column that is imported"],
    [{ reason: "bad-enum" as const }, "missing-parent only"],
    [{ column: "companyId" }, "needs an optional link"],
    [{ action: "take-default" as const }, "required-missing only"],
    [
      { model: "Invoice", column: "leaseId", action: "leave-out" as const },
      "only messages and logs",
    ],
    [{ action: "guess" as never }, "action is not known"],
    // A payment without its lease, a lease or an invoice at a standard value: never by a rule.
    [{ model: "FinancialPayment", column: "leaseId" }, "only messages, logs"],
    ...[...plans.values()]
      .filter((p) => !MAY_BE_LEFT_OUT.includes(p.model))
      .flatMap((p) => p.columns.map((c) => ({ p, c })))
      .filter(
        ({ p, c }) => c.standard !== undefined && `${p.model}.${c.name}` !== "UtilityBill.isVoided",
      )
      .map(({ p, c }): [Partial<Rule>, string] => [
        { model: p.model, column: c.name, reason: "required-missing", action: "take-default" },
        "only messages, logs",
      ]),
  ])("refuses %o", (change, why) => {
    expect(() => new Rules([rule(change)], plans)).toThrow(why);
  });

  it("refuses two for one column and reason, and a file that is no list", () => {
    expect(() => new Rules([rule({}), rule({})], plans)).toThrow("another rule covers");
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "import-rules-")), "rules.json");
    fs.writeFileSync(file, "{}");
    expect(() => readRules(file, plans)).toThrow("not a list");
    fs.rmSync(path.dirname(file), { recursive: true });
  });
});

describe("a disk that is full", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "import-full-"));
  const full = () => {
    throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" });
  };
  /** An error the import does not know, from the first address it asks for. */
  const env = {
    get IMPORT_STAGE_MONGO_URI(): string {
      throw new TypeError("planted");
    },
  };
  const run = async (name: string) => {
    const printed: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((text) => printed.push(String(text)) > 0);
    const folder = path.join(out, name);
    const code = await main(["load", "--target=x", `--out=${folder}`], env);
    vi.restoreAllMocks();
    return { code, printed: printed.join(""), folder };
  };
  afterEach(() => void vi.restoreAllMocks());

  it("still ends with exit code 2 when the full error cannot be written", async () => {
    const kept = await run("kept");
    expect(kept.code).toBe(2);
    expect(fs.readFileSync(path.join(kept.folder, "private", "fault.txt"), "utf8")).toContain(
      "planted",
    );

    vi.spyOn(fs, "writeFileSync").mockImplementation(full);
    const lost = await run("lost");
    expect(lost.code).toBe(2);
    expect(lost.printed).toContain("could not be written to private/fault.txt");
    expect(lost.printed).not.toContain("planted");
    expect(
      JSON.parse(fs.readFileSync(path.join(lost.folder, "report.json"), "utf8")).exitCode,
    ).toBe(2);
  });

  it("ends with exit code 2 when the report itself cannot be written", async () => {
    vi.spyOn(fs, "writeSync").mockImplementation(full);
    const { code, printed } = await run("report");
    expect(code).toBe(2);
    expect(printed).toContain("the report could not be written");
    fs.rmSync(out, { recursive: true, force: true });
  });
});

describe("the staging server", () => {
  it.each([
    [{ me: "127.0.0.1:27017", hosts: ["127.0.0.1:27017"] }, false],
    [{ me: "localhost:27017", hosts: ["localhost:27017", "db.example.test:27017"] }, true],
    [{ me: "db.example.test:27017", hosts: ["db.example.test:27017"] }, true],
    [{}, true],
  ])("is refused when it names a member elsewhere: %o", (hello, refused) => {
    const ask = () => assertHere(hello);
    if (refused) expect(ask).toThrow("another computer");
    else expect(ask).not.toThrow();
  });
});

describe("the staging address", () => {
  it.each([
    undefined,
    "mongodb://127.0.0.1:27017/darify",
    "mongodb://user:secret@127.0.0.1/import_stage_a",
    "mongodb://db.example.test/import_stage_a",
    "mongodb://127.0.0.1,db.example.test/import_stage_a",
    "mongodb+srv://db.example.test/import_stage_a",
  ])("refuses %s without repeating it", (uri) => {
    let message = "";
    try {
      stageName(uri);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe("");
    expect(message).not.toMatch(/secret|example/);
  });
  it("takes a copy on this computer", () => {
    expect(stageName("mongodb://127.0.0.1:27018/import_stage_a?replicaSet=rs0")).toBe(
      "import_stage_a",
    );
  });
});

it("lets only these columns name a record that is gone", () => {
  const found = [...plans.values()].flatMap((plan) =>
    plan.columns
      .filter(({ name, link, hasForeignKey }) => {
        if (hasForeignKey) return false;
        const each = link?.target
          ? [[link.target]]
          : Object.values(link?.to ?? {}).map((t) => [t].flat());
        return each.some((to) => kindOfLink(`${plan.model}.${name}`, to as string[]) === "history");
      })
      .map((c) => `${plan.model}.${c.name}`),
  );
  expect(found.sort()).toEqual([
    "AccountTransaction.referenceId",
    "AuditLog.entityId",
    "AuditLog.userId",
    "BulkUtilityBill.cancelledById",
    "BulkUtilityBill.createdById",
    "BulkUtilityBillPayment.cancelledById",
    "BulkUtilityBillPayment.recordedById",
    "CompanyWaafiPaySettings.updatedByUserId",
    "Document.uploadedById",
    "Expense.cancelledById",
    "FinancialPayment.cancelledById",
    "JournalEntry.createdById",
    "JournalEntry.sourceId",
    "OwnerInvoice.cancelledById",
    "OwnerInvoice.createdById",
    "OwnerInvoicePayment.cancelledById",
    "OwnerLedgerTransaction.referenceId",
    "ScheduledDemoMessage.createdById",
    "SubscriptionPlanVersion.createdById",
    "SupplierBill.cancelledById",
    "SupplierBill.createdById",
    "SupplierPayment.cancelledById",
    "SupplierPayment.recordedById",
    "UtilityCharge.createdById",
    "WaafiPayTransaction.initiatedByUserId",
  ]);
});

it("loads every model after the ones it names", () => {
  expect(new Set(order).size).toBe(order.length);
  expect([...plans.keys()].filter((m) => !order.includes(m))).toEqual([]);
});
