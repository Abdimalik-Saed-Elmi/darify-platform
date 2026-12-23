import { describe, expect, it } from "vitest";
import { findMoneyWriterSites, moneyWriterFailures, siteKey, ASSOC_MONEY_MODELS, ASSOC_MONEY_WRITERS, MONEY_MODELS, PM_GUARDS } from "./money-writers";
import { KNOWN_MONEY_WRITERS } from "./known-money-writers";
import { readSourceFiles } from "./load-repo";

/**
 * RULING I (the owner, 14 November 2026): the pinned build check.
 *
 *   "A run-time gate is only called by code that remembers to call it; the pinned check is what
 *    catches the writer that forgets. That is why this is worth more than the gate I was asking
 *    for."
 *
 * And from the plan: *"A planted ungated money writer must FAIL THE BUILD — not a lint warning,
 * not a review note. When it lands, the honest sentence in the report is not 'we fixed eleven'; it
 * is 'a twelfth cannot be added silently'."*
 *
 * So the second case below is the one that matters: it plants a money writer in a new file and
 * requires this check to refuse it. If that case ever stops failing, the check has stopped working
 * and the sentence above stops being true.
 */
const files = readSourceFiles() as Array<{ path: string; text: string }>;

describe("ruling I: a money writer that is not accounted for fails the build", () => {
  it("passes on today's repository", () => {
    const failures = moneyWriterFailures(files, KNOWN_MONEY_WRITERS);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("FAILS on a planted ungated money writer — the whole point of the check", () => {
    const planted = [
      ...files,
      {
        path: "src/services/financial/quietly-added.service.ts",
        text: [
          'import prisma from "@/lib/prisma";',
          "export async function chargeTheFlat(companyId: string, unitId: string) {",
          "  return prisma.invoice.create({ data: { companyId, unitId, rentAmount: 300 } as never });",
          "}",
        ].join("\n"),
      },
    ];
    const failures = moneyWriterFailures(planted, KNOWN_MONEY_WRITERS);
    expect(failures, failures.join("\n")).toHaveLength(1);
    expect(failures[0]).toMatch(/quietly-added\.service\.ts:3 creates a money record \(invoice\) in chargeTheFlat/);
    expect(failures[0]).toMatch(/on no line of KNOWN_MONEY_WRITERS/);
  });

  it("FAILS on a second money writer added to a file that already has a guarded one", () => {
    // The hole a "does this file mention a guard?" check would leave: the file is gated, so a new
    // site inside it would pass. The pin is per site, so it does not.
    const patched = files.map((f) =>
      f.path === "src/business/pm/payments/infrastructure/payment-handlers.ts"
        ? { ...f, text: `${f.text}\nexport async function alsoCharges(tx: never) {\n  return (tx as never as { financialPayment: { create: (a: unknown) => unknown } }).financialPayment.create({});\n}\n` }
        : f,
    );
    const failures = moneyWriterFailures(patched, KNOWN_MONEY_WRITERS);
    expect(failures.some((f) => /alsoCharges/.test(f))).toBe(true);
  });

  it("fails on a stale entry: a listed site that writes no money any more", () => {
    const listed = [...KNOWN_MONEY_WRITERS, { site: "src/services/gone.service.ts::vanished::invoice", basis: "a basis long enough to pass the length test" }];
    const failures = moneyWriterFailures(files, listed);
    expect(failures).toEqual([expect.stringMatching(/stale entry: src\/services\/gone\.service\.ts::vanished::invoice/)]);
  });

  it("fails on an entry whose basis says nothing", () => {
    const listed = KNOWN_MONEY_WRITERS.map((entry, i) => (i === 0 ? { ...entry, basis: "existing" } : entry));
    const failures = moneyWriterFailures(files, listed);
    expect(failures).toEqual([expect.stringMatching(/has no real basis/)]);
  });

  it("fails on a basis that names a guard which does not exist", () => {
    const listed = KNOWN_MONEY_WRITERS.map((entry, i) =>
      i === 0 ? { ...entry, basis: "Guarded by guardSomethingImagined, which is not one of the six and never was." } : entry,
    );
    const failures = moneyWriterFailures(files, listed);
    expect(failures).toEqual([expect.stringMatching(/names "guardSomethingImagined", which is not a guard or scope check this code has/)]);
  });

  it("does not count a money write shown inside a comment", () => {
    const sites = findMoneyWriterSites([
      {
        path: "src/services/example.service.ts",
        text: ["/**", " * const payment = await tx.financialPayment.create(...);", " */", "export const x = 1;"].join("\n"),
      },
    ]);
    expect(sites).toEqual([]);
  });

  it("does not read tests, test support, the demo seed or this folder", () => {
    const sites = findMoneyWriterSites([
      { path: "src/services/a.test.ts", text: "prisma.invoice.create({});" },
      { path: "src/test-support/fake.ts", text: "prisma.invoice.create({});" },
      { path: "src/prisma/demo-company.ts", text: "prisma.invoice.create({});" },
      { path: "src/architecture/known-money-writers.ts", text: "prisma.invoice.create({});" },
    ]);
    expect(sites).toEqual([]);
  });

  it("every guard a basis may name still exists in the code", () => {
    // If a guard is renamed or removed, nothing in src mentions it any more and this fails - so
    // the list cannot go on citing a protection that is already gone.
    const everything = files.map((f) => f.text).join("\n");
    for (const guard of PM_GUARDS) expect(everything.includes(guard), guard).toBe(true);
  });

  it("every money model it watches is a real Prisma model", async () => {
    const { Prisma } = await import("@prisma/client");
    const models = new Set(Prisma.dmmf.datamodel.models.map((m) => m.name[0].toLowerCase() + m.name.slice(1)));
    for (const model of MONEY_MODELS) expect(models.has(model), model).toBe(true);
  });

  it("the list is in step with the repository, site for site", () => {
    const found = new Set(findMoneyWriterSites(files).map(siteKey));
    const listed = new Set(KNOWN_MONEY_WRITERS.map((e) => e.site));
    expect([...found].filter((s) => !listed.has(s))).toEqual([]);
    expect([...listed].filter((s) => !found.has(s))).toEqual([]);
  });
});

/**
 * CONTROL 1 OVER THE ASSOCIATION'S MONEY (the owner's ruling 3, 16 November 2026, 20:30).
 *
 * Specification §3.8.1 claimed this control was BUILT: "one writer, the posting service, enforced by
 * the architecture test". It was not. What was enforced was one writer for the association's ROLE
 * AND QUOTA tables, and a money-writer register whose eight models were every one of them Property
 * Management's. A new writer of a levy, a levy payment or a fund movement was caught by nothing.
 *
 *   "This is the find of the night and it is worth more than the two estimates... A specification
 *    that says a control exists is worse than one that says it does not, because nobody goes
 *    looking."
 *
 * The cases below are the control, as planted failures. The first is the one that matters: a levy
 * created in a file that is not the association's money writer. If it ever stops failing, control 1
 * has gone back to being a sentence in a document.
 */
describe("control 1: the association's money has one writer, and now it is enforced", () => {
  const plant = (path: string, body: string) => [...files, { path, text: body }];

  it("FAILS on a levy raised outside the association's money writer — control 1, as a test", () => {
    const failures = moneyWriterFailures(
      plant(
        "src/services/report/helpful-levy-fix.service.ts",
        [
          'import prisma from "@/lib/prisma";',
          "export async function tidyUpTheArrears(associationId: string) {",
          "  return prisma.levy.create({ data: { associationId, amount: 40 } as never });",
          "}",
        ].join("\n"),
      ),
      KNOWN_MONEY_WRITERS,
    );
    const control1 = failures.filter((f) => /ASSOCIATION money record/.test(f));
    expect(control1, failures.join("\n")).toHaveLength(1);
    expect(control1[0]).toMatch(/helpful-levy-fix\.service\.ts:3 creates an ASSOCIATION money record \(levy\) in tidyUpTheArrears/);
    expect(control1[0]).toMatch(/the association's money has ONE writer/);
    expect(control1[0]).toMatch(/This is other people's money/);
  });

  it("FAILS the same way for every one of the association's money models, not just the levy", () => {
    for (const model of ["levy", "levyAllocation", "levyPayment", "levyRun"]) {
      const failures = moneyWriterFailures(
        plant("src/services/report/elsewhere.service.ts", `import prisma from "@/lib/prisma";\nexport async function moveIt() {\n  return prisma.${model}.create({ data: {} as never });\n}\n`),
        KNOWN_MONEY_WRITERS,
      );
      expect(failures.some((f) => f.includes(`ASSOCIATION money record (${model})`)), model).toBe(true);
    }
  });

  it("does NOT fire inside the association's own money writers, or it would refuse the code it protects", () => {
    // The same write, in the file that is allowed to do it, is not a control-1 failure. (It is still
    // required to be on the register, which is the other half and is tested above.)
    const failures = moneyWriterFailures(
      files.map((f) =>
        f.path === "src/business/assoc/levy-run.service.ts"
          ? { ...f, text: `${f.text}\nexport async function anotherLevySite(tx: never) {\n  return (tx as never as { levy: { create: (a: unknown) => unknown } }).levy.create({});\n}\n` }
          : f,
      ),
      KNOWN_MONEY_WRITERS,
    );
    expect(failures.filter((f) => /ASSOCIATION money record/.test(f))).toEqual([]);
    // ...and it is still caught as an unaccounted site, per site, the way PM's are.
    expect(failures.some((f) => /anotherLevySite/.test(f))).toBe(true);
  });

  it("the association's four models are in the register at all, which is the thing that was missing", () => {
    for (const model of ASSOC_MONEY_MODELS) expect(MONEY_MODELS as readonly string[]).toContain(model);
    expect(ASSOC_MONEY_WRITERS.length, "two files: the association raises money in one and receives it in the other").toBe(2);
    // Every named writer exists. A control naming a file that is gone protects nothing.
    for (const path of ASSOC_MONEY_WRITERS) expect(files.some((f) => f.path === path), path).toBe(true);
  });

  it("and every association site on the register really is inside one of those writers", () => {
    const assocSites = findMoneyWriterSites(files).filter((s) => (ASSOC_MONEY_MODELS as readonly string[]).includes(s.model));
    expect(assocSites.length, "four sites, measured 16 November 2026").toBe(4);
    for (const s of assocSites) {
      expect(ASSOC_MONEY_WRITERS as readonly string[], siteKey(s)).toContain(s.path);
      expect(KNOWN_MONEY_WRITERS.map((k) => k.site), siteKey(s)).toContain(siteKey(s));
    }
  });
});

/**
 * THE FOUR SPELLINGS THE CHECK USED TO WALK PAST (row 17 of the gate audit, closed 17 November 2026).
 *
 * The audit called this row PARTLY proved: every planted failure it had was `x.model.create(` on ONE
 * line, so four shapes would have gone by - a line-wrapped call, `upsert`, `createManyAndReturn`, and a
 * delegate held in a variable. None existed in `src` when the hole was named (I checked: the four lines
 * ending in a money delegate are all reads), so this closes it before something arrives through it.
 *
 * The last case cost the most to get right, and it is a NEGATIVE control: widening the alias pattern to
 * any receiver immediately reported `const invoice = tx.invoice;` in the WaafiPay path, where `tx` is a
 * transaction RECORD and `tx.invoice` is its relation. A check that cries wolf is how a real violation
 * gets waved through.
 */
describe("the four spellings a one-line regex walks past", () => {
  const plant = (text: string) => [...files, { path: "src/services/financial/planted.service.ts", text }];
  const failuresFor = (text: string) =>
    moneyWriterFailures(plant(text), KNOWN_MONEY_WRITERS).filter((f) => f.includes("planted.service"));

  it("PLANTED: a line-wrapped create, which the formatter produces and this codebase already has for reads", () => {
    const f = failuresFor(
      [
        'import prisma from "@/lib/prisma";',
        "export async function wrapped(companyId: string) {",
        "  return prisma.invoice",
        "    .create({ data: { companyId } as never });",
        "}",
      ].join("\n"),
    );
    expect(f, f.join("\n")).toHaveLength(1);
    expect(f[0]).toContain("creates a money record (invoice) in wrapped");
  });

  it("PLANTED: upsert, which creates a row when none matches", () => {
    const f = failuresFor(
      [
        'import prisma from "@/lib/prisma";',
        "export async function upserted(companyId: string) {",
        '  return prisma.financialPayment.upsert({ where: { id: "x" }, create: { companyId } as never, update: {} });',
        "}",
      ].join("\n"),
    );
    expect(f, f.join("\n")).toHaveLength(1);
    expect(f[0]).toContain("financialPayment");
  });

  it("PLANTED: createManyAndReturn", () => {
    const f = failuresFor(
      [
        'import prisma from "@/lib/prisma";',
        "export async function manyAndReturn(companyId: string) {",
        "  return prisma.rentSchedule.createManyAndReturn({ data: [{ companyId }] as never });",
        "}",
      ].join("\n"),
    );
    expect(f, f.join("\n")).toHaveLength(1);
    expect(f[0]).toContain("rentSchedule");
  });

  it("PLANTED: a delegate put into a variable, where the create may be anywhere afterwards", () => {
    const f = failuresFor(
      [
        'import prisma from "@/lib/prisma";',
        "export async function aliased(companyId: string) {",
        "  const inv = prisma.invoice;",
        "  return inv.create({ data: { companyId } as never });",
        "}",
      ].join("\n"),
    );
    expect(f, f.join("\n")).toHaveLength(1);
    expect(f[0]).toContain("creates a money record (invoice) in aliased");
  });

  it("AND DOES NOT CRY WOLF: a record's relation is not a delegate", () => {
    // `tx` here is a WaafiPay transaction record, exactly as in waafi-invoice-payment.service.ts:1080,
    // which the first version of the alias pattern reported as a money writer. It is not one.
    const f = failuresFor(
      [
        "export async function fromRecord(tx: { invoice: { isDeleted: boolean } | null }) {",
        "  const invoice = tx.invoice;",
        "  return invoice?.isDeleted ?? false;",
        "}",
      ].join("\n"),
    );
    expect(f, f.join("\n")).toEqual([]);
  });
});
