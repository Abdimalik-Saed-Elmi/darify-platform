import { describe, expect, it } from "vitest";
import { findMoneyWriterSites, moneyWriterFailures, siteKey, MONEY_MODELS, PM_GUARDS } from "./money-writers";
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
      f.path === "src/controller/admin/financial/PaymentController.ts"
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
