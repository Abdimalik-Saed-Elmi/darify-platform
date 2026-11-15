// ----- brief 17, P2-1 slice 7 (the owner's rulings R9-25, R9-26, R9-27 of 13 November) -----
// Permanent pins and negative tests for the three inversions: the payment-rail port, the opaque
// ids on the rail row, and the two report files mapped by name. Each negative test runs the real
// checker over an in-memory, edited copy; nothing on disk is touched.
import { describe, expect, it } from "vitest";
import { AREA_REGISTER, OPAQUE_REFERENCE_MODELS, RESERVED_PLACEMENTS } from "./area-register";
import { checkCode } from "./code-check";
import { CODE_AREA_MAP, makeAreaResolver } from "./code-area-map";
import { KNOWN_CODE_VIOLATIONS } from "./known-code-violations";
import { KNOWN_UNMAPPED_FILES } from "./known-unmapped";
import { KNOWN_SCHEMA_VIOLATIONS } from "./known-violations";
import { readSchema, readSourceFiles } from "./load-repo";
import mirrorSnapshot from "./mirror-snapshot.json";
import { OPAQUE_REFERENCE_FIELDS } from "./opaque-references";
import { isRelationField, parsePrismaSchema } from "./prisma-schema";
import { checkSchema } from "./schema-check";

const REAL_SCHEMA = readSchema();

/** Insert field lines just before the closing brace of `model <name> {`. */
function addToModel(schema: string, model: string, ...lines: string[]): string {
  const start = schema.search(new RegExp(`^model ${model} \\{`, "m"));
  if (start < 0) throw new Error(`no model ${model}`);
  const end = schema.indexOf("\n}", start);
  return `${schema.slice(0, end)}\n  ${lines.join("\n  ")}${schema.slice(end)}`;
}

const run = (schemaText: string, overrides: Partial<Parameters<typeof checkSchema>[0]> = {}) =>
  checkSchema({
    schemaText,
    register: AREA_REGISTER,
    allowlist: KNOWN_SCHEMA_VIOLATIONS,
    mirrorSnapshot,
    opaqueReferenceModels: OPAQUE_REFERENCE_MODELS,
    reservedPlacements: RESERVED_PLACEMENTS,
    opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS,
    ...overrides,
  });

const resolve = makeAreaResolver(CODE_AREA_MAP);
const areaOfModel = new Map(AREA_REGISTER.map((e) => [e.model, e.area]));
const coreMirrors = run(REAL_SCHEMA).coreMirrors;
const check = (files: { path: string; text: string }[]) => checkCode({ files, areaOfFile: resolve, areaOfModel, coreMirrors, allowlist: [] });
// Every crossing in the real source files, allowlisted or not, worked out once (outside any test's time limit).
const REAL_CROSSINGS = check(readSourceFiles()).violations;

const RAIL_IDS = ["WaafiPayTransaction.invoiceId", "WaafiPayTransaction.tenantId", "WaafiPayTransaction.financialPaymentId"];
const WEBHOOK = "src/controller/public/WaafiPayWebhookController.ts";
const PM_WAAFI = "src/services/financial/waafi-invoice-payment.service.ts";

describe("R9-26: the payment-rail row names pm's records by opaque id only", () => {
  it("WaafiPayTransaction declares one relation, to its Company; Invoice and Tenant hold no list of rail rows", () => {
    const schema = parsePrismaSchema(REAL_SCHEMA);
    const rail = schema.models.get("WaafiPayTransaction")!;
    expect(rail.fields.filter((f) => isRelationField(schema, f)).map((f) => `${f.name} -> ${f.type}`)).toEqual(["company -> Company"]);
    // The three ids are still there: no data changes.
    expect(rail.fields.filter((f) => ["invoiceId", "tenantId", "financialPaymentId"].includes(f.name)).map((f) => f.name)).toEqual(["invoiceId", "tenantId", "financialPaymentId"]);
    for (const m of ["Invoice", "Tenant"]) {
      expect(schema.models.get(m)!.fields.filter((f) => f.type === "WaafiPayTransaction").map((f) => f.name), m).toEqual([]);
    }
  });

  it("the three ids are declared opaque, each with a rationale, and the schema allowlist holds nothing of the rail row", () => {
    for (const field of RAIL_IDS) {
      const listed = OPAQUE_REFERENCE_FIELDS.find((o) => o.field === field);
      expect(listed, field).toBeDefined();
      expect(listed!.rationale).toMatch(/ADR-009, ADR-041\(g\)/);
    }
    expect(KNOWN_SCHEMA_VIOLATIONS.filter((v) => v.key.startsWith("WaafiPayTransaction.")).map((v) => v.key)).toEqual([]);
    expect(run(REAL_SCHEMA).violations.filter((v) => v.model === "WaafiPayTransaction")).toEqual([]);
  });

  it("without the declarations, each id is a books -> pm implied link and the build fails", () => {
    const result = run(REAL_SCHEMA, { opaqueReferenceFields: OPAQUE_REFERENCE_FIELDS.filter((o) => !RAIL_IDS.includes(o.field)) });
    expect(result.failures).toEqual([
      expect.stringMatching(/^New cross-area implied link: WaafiPayTransaction\.invoiceId -> Invoice \(books -> pm\)/),
      expect.stringMatching(/^New cross-area implied link: WaafiPayTransaction\.tenantId -> Tenant \(books -> pm\)/),
      expect.stringMatching(/^New cross-area implied link: WaafiPayTransaction\.financialPaymentId -> FinancialPayment \(books -> pm\)/),
    ]);
  });

  it("fails when the relation to the Invoice is declared again", () => {
    const edited = addToModel(
      addToModel(REAL_SCHEMA, "WaafiPayTransaction", "invoice Invoice @relation(fields: [invoiceId], references: [id])"),
      "Invoice",
      "waafiPayTransactions WaafiPayTransaction[]",
    );
    const failures = run(edited).failures;
    expect(failures).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Opaque reference WaafiPayTransaction\.invoiceId declares or backs a relation/),
        expect.stringMatching(/^New cross-area stored link: WaafiPayTransaction\.invoice -> Invoice \(books -> pm\)/),
      ]),
    );
    expect(failures).toHaveLength(2);
  });

  it("the mirror snapshot needed no change: the back-relations were on pm models, which the snapshot does not cover; Company's own list stays", () => {
    const snapshot = mirrorSnapshot as Record<string, string>;
    expect(snapshot["Company.waafiPayTransactions"]).toBe("WaafiPayTransaction");
    expect(Object.keys(snapshot).filter((k) => /^(Invoice|Tenant)\./.test(k))).toEqual([]);
  });
});

describe("R9-25: the books' webhook controller imports no module", () => {
  it("the allowlist holds nothing for the controller, and the real file imports only the kernel and the books", () => {
    expect(KNOWN_CODE_VIOLATIONS.filter((v) => v.key.startsWith(`${WEBHOOK} -> `)).map((v) => v.key)).toEqual([]);
    expect(resolve(WEBHOOK)).toBe("books");
    expect(resolve("src/services/books/ports/payment-rail-port.ts")).toBe("books");
    expect(resolve("src/services/financial/waafi-payment-rail.ts")).toBe("pm");
    const mine = REAL_CROSSINGS.filter((v) => v.file === WEBHOOK || v.file === "src/services/books/ports/payment-rail-port.ts");
    expect(mine.map((v) => v.key)).toEqual([]);
  });

  it("fails when the controller imports pm's WaafiPay service again", () => {
    const result = check([
      { path: WEBHOOK, text: 'import { finalizeWaafiApprovalOrAlarm } from "@/services/financial/waafi-invoice-payment.service";\nexport const f = finalizeWaafiApprovalOrAlarm;' },
      { path: PM_WAAFI, text: "export const finalizeWaafiApprovalOrAlarm = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/WaafiPayWebhookController\.ts:1 \(books\) imports src\/services\/financial\/waafi-invoice-payment\.service\.ts \(pm\)\. books may not read pm/)]);
  });

  it("fails when the port itself reaches into pm, and when the controller reads pm's Invoice", () => {
    const port = check([
      { path: "src/services/books/ports/payment-rail-port.ts", text: 'import { rentInvoicePaymentRail } from "@/services/financial/waafi-payment-rail";\nexport const h = rentInvoicePaymentRail;' },
      { path: "src/services/financial/waafi-payment-rail.ts", text: "export const rentInvoicePaymentRail = 1;" },
    ]);
    expect(port.failures).toEqual([expect.stringMatching(/payment-rail-port\.ts:1 \(books\) imports src\/services\/financial\/waafi-payment-rail\.ts \(pm\)/)]);
    const read = check([{ path: WEBHOOK, text: "export const q = (prisma: any, id: string) => prisma.invoice.findUnique({ where: { id } });" }]);
    expect(read.failures).toEqual([expect.stringMatching(/WaafiPayWebhookController\.ts:1 \(books\) uses the Invoice model \(pm\)/)]);
  });
});

describe("R9-27: two report files are mapped by name; the rest of the folder is not", () => {
  const REPORTS = "src/services/report/accounting-reports.service.ts";
  const VALUATION = "src/services/report/stock-valuation.service.ts";

  it("accounting-reports.service.ts is books, stock-valuation.service.ts is stock, and neither is on the unmapped list", () => {
    expect(resolve(REPORTS)).toBe("books");
    expect(resolve(VALUATION)).toBe("stock");
    expect(KNOWN_UNMAPPED_FILES.map((k) => k.file)).not.toContain(REPORTS);
    expect(KNOWN_UNMAPPED_FILES.map((k) => k.file)).not.toContain(VALUATION);
    // The folder itself is still unmapped (P1-T1): a sibling resolves to no area.
    expect(resolve("src/services/report/rent-collection.service.ts")).toBeUndefined();
  });

  it("the mapping added no allowlist entry: neither file, and no books file for stock's valuation, is on the code allowlist", () => {
    const keys = KNOWN_CODE_VIOLATIONS.map((v) => v.key);
    expect(keys.filter((k) => k.startsWith(`${REPORTS} -> `) || k.startsWith(`${VALUATION} -> `))).toEqual([]);
    expect(keys.filter((k) => k.endsWith(`import:${VALUATION}`))).toEqual([]);
    const real = REAL_CROSSINGS.filter((v) => v.file === REPORTS || v.file === VALUATION);
    expect(real.map((v) => v.key)).toEqual([]);
  });

  it("fails when the books import the stock valuation file again instead of calling the stock port", () => {
    const result = check([
      { path: "src/controller/admin/accounting/AccountingController.ts", text: 'import { openLegacyStockItems } from "@/services/report/stock-valuation.service";\nexport const o = openLegacyStockItems;' },
      { path: VALUATION, text: "export const openLegacyStockItems = 1;" },
    ]);
    expect(result.failures).toEqual([expect.stringMatching(/AccountingController\.ts:1 \(books\) imports src\/services\/report\/stock-valuation\.service\.ts \(stock\)\. books may not read stock/)]);
  });

  it("fails when the accounting reports read pm's Expense Categories themselves, and when the valuation file reads a Shop Product itself", () => {
    const books = check([{ path: REPORTS, text: "export const q = (db: any, companyId: string) => db.expenseCategory.findMany({ where: { companyId } });" }]);
    expect(books.failures).toEqual([expect.stringMatching(/accounting-reports\.service\.ts:1 \(books\) uses the ExpenseCategory model \(pm\)/)]);
    const stock = check([{ path: VALUATION, text: "export const q = (prisma: any) => prisma.saleProduct.findMany({});" }]);
    expect(stock.failures).toEqual([expect.stringMatching(/stock-valuation\.service\.ts:1 \(stock\) uses the SaleProduct model \(shop\)/)]);
  });
});

describe("S6-F2 (ledger review of slice 6): BooksSettings.utilitySupplierVersion has one writer, the books", () => {
  const VERSION_FILE = "src/services/books/supplier-utility-version.ts";
  const REPOST = "src/services/financial/supplier-utility-repost.service.ts";
  const files = readSourceFiles();
  const WRITE = /booksSettings\s*\.\s*(update|updateMany|upsert|create|createMany)\s*\(/;

  it("every production file that writes BooksSettings and names the field is the books' version file", () => {
    const writers = files.filter((f) => WRITE.test(f.text) && /utilitySupplierVersion\s*:/.test(f.text)).map((f) => f.path);
    expect(writers).toEqual([VERSION_FILE]);
    expect(resolve(VERSION_FILE)).toBe("books");
  });

  it("pm's re-post writes nothing of BooksSettings: it asks the books whether it is due and asks them to stamp it", () => {
    const repost = files.find((f) => f.path === REPOST)!;
    expect(resolve(REPOST)).toBe("pm");
    expect(WRITE.test(repost.text)).toBe(false);
    expect(repost.text).toMatch(/supplierUtilityRepostDue\(settings\)/);
    // Brief 18 (P21S7-F3): the stamp also carries the version the re-post read, and the books write it only while it still stands.
    // Ledger review R4 of that fix: the stamp runs in the re-post's transaction runner, so a stale mark landing mid-stamp is a write conflict.
    // The owner's ruling D (15 November 2026) put the Company's re-post claim in front of it, inside the same transaction,
    // so the shape is now `run(async (tx) => { claim; return stamp; })`. Both guarantees are still asserted here: the stamp
    // is inside the runner, it carries the version read at the top, and nothing of BooksSettings is written by pm.
    // Ledger review F13: the first version of this pair used one loose pattern that spanned from
    // the loop's claim to the stamp, so it passed with EITHER claim deleted. Each is now pinned
    // where it stands: the stamp is inside the runner with the version read at the top, the claim
    // is the statement before it, and the loop has its own claim as its first write.
    expect(repost.text).toMatch(/await claimBooksRepost\(tx, companyId\);[\s\S]{0,120}?return stampSupplierUtilityVersion\(tx, settings\.id, settings\.utilitySupplierVersion\);/);
    expect(repost.text).toMatch(/const done = await run\(async \(tx\) => \{[\s\S]{0,600}?await claimBooksRepost\(tx, companyId\);/);
    expect(repost.text).toMatch(/return await run\(async \(tx\) => \{/);
  });
});
// ----- end brief 17, P2-1 slice 7 -----
