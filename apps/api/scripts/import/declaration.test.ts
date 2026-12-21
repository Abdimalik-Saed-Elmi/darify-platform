import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parsePrismaSchema } from "../../src/architecture/prisma-schema";
import {
  checkDeclaration,
  idHints,
  loadOrder,
  outOfOrder,
  type CheckInput,
  type LiveFields,
} from "./checks";
import { DECLARATION, type Declaration } from "./declaration";
import { liveFields } from "./generate-live-fields";
import { siblingValues } from "./sibling-values";

const API = path.join(__dirname, "..", "..");
const read = (...file: string[]) => fs.readFileSync(path.join(API, ...file), "utf8");
const postgresText = read("prisma", "schema.postgres.prisma");
const preparedText = read("prisma", "schema.prisma");
const live: LiveFields = JSON.parse(read("scripts", "import", "live-fields.json"));
const verdicts = JSON.parse(
  read("..", "..", "docs", "scripts", "money-verdicts", "verdicts.json"),
).verdicts;

function enumsOf(text: string): Record<string, string[]> {
  const blocks = [...text.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)];
  return Object.fromEntries(
    blocks.map(([, name, body]) => [
      name,
      [...body.matchAll(/^\s*([A-Za-z]\w*)/gm)].map((m) => m[1]),
    ]),
  );
}

/**
 * The columns an import never translates, reviewed one by one against the code that writes them. A
 * column moved into either group fails until it is reviewed and added here.
 */
const REVIEWED = {
  notIds: [
    "Person.nationalId",
    "Tenant.nationalId",
    "CompanyPdfSettings.pdfTaxId",
    "UtilityCompanyPdfSettings.pdfTaxId",
    "CompanySmsSettings.senderId",
    "UtilityCompanySmsSettings.senderId",
    "PlatformIntegrationSettings.smsSenderId",
    "SmsMessage.senderId",
    "SmsMessage.providerMessageId",
    "OutboundMessage.providerMessageId",
    "CompanyWaafiPaySettings.apiUserId",
    "PlatformIntegrationSettings.apiUserId",
    "PlatformWaafiPayTransaction.waafiRequestId",
    "WaafiPayTransaction.waafiRequestId",
    "CompanyWhatsAppSettings.businessAccountId",
    "CompanyWhatsAppSettings.phoneNumberId",
    "UtilityCompanyWhatsAppSettings.businessAccountId",
    "UtilityCompanyWhatsAppSettings.phoneNumberId",
    "PlatformIntegrationSettings.whatsappBusinessAccountId",
    "PlatformIntegrationSettings.whatsappPhoneNumberId",
    "PlatformIntegrationSettings.whatsappWebClientId",
    "EntitlementChange.paymentRef",
    "Levy.levyNumber",
    "LevyPayment.receiptNumber",
    "LedgerAccount.systemKey",
    "StockBatchDraw.sourceType",
    "SubscriptionFeatureDefinition.featureKey",
  ],
  evidence: [
    "AuditLog.oldData",
    "AuditLog.newData",
    "AuditLog.metadata",
    "AuditLog.description",
    "WaafiPayTransaction.rawResponse",
    "WaafiPayTransaction.referenceId",
    "WaafiPayWebhookEvent.eventId",
    "PlatformWaafiPayTransaction.rawResponse",
    "PlatformWaafiPayTransaction.referenceId",
    "PlatformPayment.referenceId",
    "FinancialPayment.gatewayReference",
    "SmsMessage.providerResponse",
    "SmsMessage.dlrPayload",
    "InvoiceReminder.messages",
    "OutboundMessage.body",
    "SmsMessage.body",
    "Notification.body",
    "Document.url",
    "Company.logo",
    "CompanyPdfSettings.pdfHeaderLogoUrl",
    "UtilityCompanyPdfSettings.pdfHeaderLogoUrl",
    "Building.imageUrl",
    "Unit.imageUrl",
    "Tenant.photoUrl",
    "Person.photoUrl",
  ],
};

const base: CheckInput = {
  declaration: DECLARATION,
  postgres: parsePrismaSchema(postgresText),
  prepared: parsePrismaSchema(preparedText),
  live,
  enums: enumsOf(postgresText),
  siblingValues: siblingValues(),
  verdicts: new Set(Object.keys(verdicts)),
  idHints: idHints(postgresText),
  reviewed: REVIEWED,
};

/** A deep copy that a test may change without touching the real declaration. */
type Open<T> = T extends object ? { -readonly [K in keyof T]: Open<T[K]> } : T;
function withDeclaration(plant: (d: Open<Declaration>) => void): string[] {
  const copy = structuredClone(DECLARATION) as Open<Declaration>;
  plant(copy);
  expect(copy, "the plant changed nothing").not.toEqual(DECLARATION);
  return checkDeclaration({ ...base, declaration: copy as Declaration });
}

/** The same schema text with one line added to, or taken from, a model. */
function editModel(text: string, model: string, edit: (body: string) => string) {
  const edited = text.replace(new RegExp(`^model ${model} \\{[\\s\\S]*?^\\}`, "m"), edit);
  expect(edited).not.toBe(text);
  return parsePrismaSchema(edited);
}
const addLine = (line: string) => (body: string) => body.replace(/\{/, `{\n  ${line}`);

describe("data import: the declaration", () => {
  it("covers both schemas, the live field list and every value the app writes", () => {
    expect(checkDeclaration(base)).toEqual([]);
  });

  it("lets a column be both evidence and secret, and names the secrets no pattern finds", () => {
    for (const column of ["AuditLog.newData", "AuditLog.oldData"]) {
      expect(DECLARATION.evidence).toHaveProperty([column]);
      expect(DECLARATION.secrets).toContain(column);
    }
  });

  it("names a script that exists for every filled column", () => {
    for (const [column, script] of Object.entries(DECLARATION.filled))
      expect(fs.existsSync(path.join(API, "scripts", script)), `${column}: ${script}`).toBe(true);
  });

  it("gives an order in which every parent comes first", () => {
    const { order } = loadOrder(DECLARATION, base.postgres);
    expect(order).toHaveLength(108);
    const swapped = order.map((m) =>
      m === "Company" ? "Building" : m === "Building" ? "Company" : m,
    );
    expect(outOfOrder(swapped, DECLARATION, base.postgres).map((e) => e.column)).toContain(
      "Building.companyId",
    );
  });
});

describe("data import: what the checks refuse", () => {
  it("a model that is not declared", () => {
    const found = withDeclaration(
      (d) => void (d.tables.live = d.tables.live.filter((m) => m !== "BankDeposit")),
    );
    expect(found).toContain("BankDeposit is a PostgreSQL model and is not declared");
    expect(found).toContain("BankDeposit is a live collection and is not declared as live");
  });

  it("a model declared twice", () => {
    expect(withDeclaration((d) => void d.tables.live.push("Person"))).toContain(
      "Person is declared 2 times",
    );
  });

  it("a live collection that is not declared", () => {
    const found = checkDeclaration({
      ...base,
      live: { ...live, models: { ...live.models, Leftover: {} } },
    });
    expect(found).toEqual(["Leftover is a live collection and is not declared as live"]);
  });

  it("a live field with no destination", () => {
    const models = { ...live.models, Tenant: { ...live.models.Tenant, leftover: "String" } };
    expect(checkDeclaration({ ...base, live: { ...live, models } })).toEqual([
      "Tenant.leftover is a live field and has no declared destination",
    ]);
    expect(withDeclaration((d) => void delete d.renames["UtilityBill.companyId"])).toContain(
      "UtilityBill.parentCompanyId is a live field and has no declared destination",
    );
  });

  it("a column with no source", () => {
    expect(withDeclaration((d) => void delete d.derived["LeaseTenant.companyId"])).toEqual([
      "LeaseTenant.companyId is a PostgreSQL column and has no declared source",
    ]);
  });

  it("a change of type", () => {
    expect(withDeclaration((d) => void delete d.typeChanges["Lease.discountType"])).toEqual([
      "Lease.discountType changes type from String to DiscountType and is not declared",
    ]);
  });

  it("an id column with no relation", () => {
    const drop = (column: string) => (d: Open<Declaration>) => {
      d.idsByTarget.Company = d.idsByTarget.Company.filter((c) => c !== column);
    };
    expect(withDeclaration(drop("Building.companyId"))).toEqual([
      "Building.companyId is named like an id, has no relation and is not declared",
    ]);
    const postgres = editModel(postgresText, "PosSale", addLine("plantedId String?"));
    expect(checkDeclaration({ ...base, postgres })).toContain(
      "PosSale.plantedId is named like an id, has no relation and is not declared",
    );
  });

  it("a JSON column and a text list", () => {
    expect(withDeclaration((d) => void delete d.idsInside["UnitEvent.summary"])).toEqual([
      "UnitEvent.summary is a JSON column and is not declared",
    ]);
    expect(withDeclaration((d) => void delete d.noIdsInside["Building.amenities"])).toEqual([
      "Building.amenities is a text list and is not declared",
    ]);
  });

  it("a column with two kinds", () => {
    expect(withDeclaration((d) => void (d.notIds["AuditLog.entityId"] = "planted"))).toContain(
      "AuditLog.entityId has more than one declared kind",
    );
  });

  it.each([
    ["JournalEntry.sourceId", "STOCK_IN", "sourceType"],
    ["AccountTransaction.referenceId", "BANK_DEPOSIT", "referenceType"],
    ["OwnerLedgerTransaction.referenceId", "SUPPLY_USAGE", "referenceType"],
    ["OutboundMessage.relatedId", "tenant", "relatedType"],
    ["StockBatch.itemId", "SUPPLY", "itemKind"],
    ["StockBatchDraw.sourceId", "SHOP_SALE_VOID", "sourceType"],
    ["AuditLog.entityId", "OWNERSHIP", "entityType"],
    ["AuditLog.entityId", "SALES_LISTING", "entityType"],
    ["PostingFailure.sourceId", "WAAFI_PAY_TRANSACTION", "sourceType"],
    ["AlarmSeen.alarmId", "PROCESS_FAULT", "source"],
    // Held by older rows only.
    ["OutboundMessage.relatedId", "RENT_PAYMENT", "relatedType"],
    ["OutboundMessage.relatedId", "RENT_SCHEDULE", "relatedType"],
    ["OwnerLedgerTransaction.referenceId", "MANUAL_DEPOSIT", "referenceType"],
    ["OwnerLedgerTransaction.referenceId", "MANUAL_WITHDRAWAL", "referenceType"],
    ["AuditLog.entityId", "SYSTEM_FEE", "entityType"],
  ])("a value the sibling column can hold: %s %s", (column, value, by) => {
    expect(withDeclaration((d) => void delete d.idsBySibling[column].to[value])).toContain(
      `${column} does not declare the value ${value} of ${by}`,
    );
  });

  it("unknown sibling values carried by any column but the free-text one", () => {
    expect(
      withDeclaration(
        (d) => void (d.idsBySibling["AuditLog.entityId"].unknownIsCarried = "planted"),
      ),
    ).toEqual([
      "AuditLog.entityId carries unknown values of entityType, which only OutboundMessage.relatedId may",
    ]);
  });

  it("an id whose name does not say so", () => {
    const drop = (d: Open<Declaration>) => {
      d.idsByTarget.Person = d.idsByTarget.Person.filter(
        (c) => c !== "Ownership.residualShareHolder",
      );
    };
    expect(withDeclaration(drop)).toEqual([
      "Ownership.residualShareHolder is described like an id and is not declared",
    ]);
    const hints = (line: string) =>
      idHints(`model Planted {\n  id String @id\n  first String\n${line}\n}`);
    expect(hints("  /// The ObjectId of the Person.\n  payer String?")).toEqual(["Planted.payer"]);
    expect(hints("  payer String? // `unit:<unitId>`")).toEqual(["Planted.payer"]);
    expect(hints("  approvedBy String?")).toEqual(["Planted.approvedBy"]);
    expect(hints("  /// Shown on the page.\n  payer String?")).toEqual([]);
  });

  it("a different number of withheld live fields", () => {
    expect(checkDeclaration({ ...base, live: { ...live, withheld: 2 } })).toEqual([
      "live-fields.json withholds 2 live fields and the declaration expects 1",
    ]);
  });

  it("a column of a live table that would silently take its default", () => {
    expect(withDeclaration((d) => void delete d.filled["UtilityBill.isVoided"])).toEqual([
      "UtilityBill.isVoided has no live field and would take its default without being declared",
    ]);
    expect(withDeclaration((d) => void delete d.takesDefault["UtilityBill.paidAmount"])).toEqual([
      "UtilityBill.paidAmount has no live field and would take its default without being declared",
    ]);
    expect(
      withDeclaration((d) => void (d.takesDefault["Tenant.contactPhone"] = "planted")),
    ).toContain("Tenant.contactPhone is declared as having no live field and has one");
  });

  it.each(["notIds", "evidence"] as const)("an id column moved into %s", (group) => {
    const found = withDeclaration((d) => {
      d.idsByTarget.Company = d.idsByTarget.Company.filter((c) => c !== "Building.companyId");
      d[group]["Building.companyId"] = "planted";
    });
    expect(found).toEqual([`Building.companyId is in ${group} and is not on its reviewed list`]);
  });

  it("a Float with no verdict, and a secret that is not marked", () => {
    const fewer = new Set(base.verdicts);
    fewer.delete("Invoice.totalAmount");
    expect(checkDeclaration({ ...base, verdicts: fewer })).toEqual([
      "Invoice.totalAmount is a Float and has no money verdict",
    ]);
    expect(
      withDeclaration((d) => void (d.secrets = d.secrets.filter((s) => s !== "User.password"))),
    ).toEqual(["User.password is named like a secret and is not declared"]);
  });

  it("a name that does not exist", () => {
    expect(withDeclaration((d) => void (d.tables.notImported.Ghost = "planted"))).toEqual([
      "Ghost is declared and is not a PostgreSQL model",
    ]);
    for (const plant of [
      (d: Open<Declaration>) => void d.idsByTarget.Company.push("Unit.ghostId"),
      (d: Open<Declaration>) => void (d.idsInside["Unit.ghostId"] = "planted"),
      (d: Open<Declaration>) => void d.secrets.push("Unit.ghostId"),
    ])
      expect(withDeclaration(plant)).toEqual([
        "Unit.ghostId is declared and is not a PostgreSQL column",
      ]);
    expect(
      withDeclaration(
        (d) => void (d.idsBySibling["StockBatchDraw.sourceId"].to.STOCK_ADJUSTMENT = "Ghost"),
      ),
    ).toEqual(["StockBatchDraw.sourceId names Ghost, which is not a PostgreSQL model"]);
    expect(
      withDeclaration((d) => void (d.idsBySibling["StockBatch.itemId"].to.GHOST = "Unit")),
    ).toContain("StockBatch.itemId declares the value GHOST of itemKind, which it never holds");
  });

  it.each(Object.keys(DECLARATION.deferred))(
    "a cycle when the deferred column %s is removed",
    (column) => {
      const found = withDeclaration((d) => void delete d.deferred[column]);
      expect(found.some((p) => p.startsWith(`${column} needs `) && p.includes("cycle"))).toBe(true);
    },
  );

  it("a deferred column that breaks no cycle, or that is required", () => {
    expect(withDeclaration((d) => void (d.deferred["Tenant.personId"] = "planted"))).toEqual([
      "Tenant.personId is deferred and is not part of a cycle",
    ]);
    expect(
      withDeclaration((d) => void (d.deferred["CompanyMembership.companyId"] = "planted")),
    ).toContain(
      "CompanyMembership.companyId is deferred and is required, so it cannot be written empty first",
    );
  });
});

describe("data import: the live field list", () => {
  it("holds only names that schema.prisma already publishes", () => {
    for (const [model, fields] of Object.entries(live.models))
      for (const [name, type] of Object.entries(fields)) {
        const known = base.prepared.models.get(model)?.fields.find((f) => f.name === name);
        expect(known && known.type + (known.isList ? "[]" : ""), `${model}.${name}`).toBe(type);
      }
  });

  it("withholds a name that is not published", () => {
    const schema = parsePrismaSchema(
      "model Tenant {\n  id String @id\n  hidden String\n}\nmodel Hidden {\n  id String @id\n}",
    );
    const { file, withheld } = liveFields("sha", schema, base.prepared);
    expect(withheld).toEqual(["Tenant.hidden", "Hidden"]);
    expect(file).toEqual({ sourceSha: "sha", withheld: 2, models: { Tenant: { id: "String" } } });
  });
});
