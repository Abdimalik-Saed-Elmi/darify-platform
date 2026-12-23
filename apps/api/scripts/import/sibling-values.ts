/*
 * Data import: every value held by a column that decides what an id beside it names.
 * Read from the source text, so nothing here loads the app or its database client.
 */
import fs from "fs";
import path from "path";

const SRC = path.join(__dirname, "..", "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");

/** The quoted values of `const NAME = { KEY: "VALUE" }` or `enum NAME { KEY = 'VALUE' }`. */
function valuesOf(file: string, name: string): string[] {
  const block = new RegExp(`\\b(?:const|enum) ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(
    read(file),
  );
  const values = [...(block?.[1] ?? "").matchAll(/^\s*\w+\s*[:=]\s*["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  if (!values.length) throw new Error(`no values of ${name} found in src/${file}`);
  return values;
}

/** The first group of every match in the file; none is an error, so a moved constant is noticed. */
function matchesIn(file: string, pattern: RegExp): string[] {
  const values = [...read(file).matchAll(pattern)].map((m) => m[1]);
  if (!values.length) throw new Error(`${pattern} matches nothing in src/${file}`);
  return values;
}

function matchesAnywhere(pattern: RegExp): string[] {
  return (fs.readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .flatMap((f) => [...read(f).matchAll(pattern)].map((m) => m[1]));
}

/**
 * Values older rows still hold. Named here so that they stay declared even when no code mentions them.
 */
const STORED_BY_OLDER_VERSIONS: Record<string, string[]> = {
  "OutboundMessage.relatedId": ["RENT_PAYMENT", "RENT_SCHEDULE"],
  "OwnerLedgerTransaction.referenceId": ["MANUAL_DEPOSIT", "MANUAL_WITHDRAWAL"],
  "AuditLog.entityId": ["SYSTEM_FEE"],
};

/** Id column -> every value its sibling column can hold: written today, or stored by an older version. */
export function siblingValues(): Record<string, string[]> {
  const values = writtenSiblingValues();
  for (const [column, older] of Object.entries(STORED_BY_OLDER_VERSIONS))
    values[column] = [...values[column], ...older];
  return values;
}

function writtenSiblingValues(): Record<string, string[]> {
  const journal = [
    ...valuesOf("services/books/posting-plans.ts", "JOURNAL_SOURCE"),
    ...valuesOf("business/assoc/levy-posting-plans.ts", "LEVY_JOURNAL_SOURCE"),
  ];
  const ownerInvoicePayment = ["OWNER_INVOICE_PAYMENT", "OWNER_INVOICE_PAYMENT_CANCEL"];
  return {
    "JournalEntry.sourceId": journal,
    "PostingFailure.sourceId": [
      ...journal,
      ...matchesAnywhere(/\bsourceType: "([^"]+)"/g),
      ...matchesIn("business/assoc/levy-payments.service.ts", /LEVY_GATEWAY_SOURCE_TYPE = "([^"]+)"/g),
    ],
    "AccountTransaction.referenceId": valuesOf(
      "services/financial/cash-and-bank-rules.ts",
      "CASH_AND_BANK_REFERENCE",
    ),
    "OwnerLedgerTransaction.referenceId": [
      ...matchesIn(
        "services/financial/rent-postings.service.ts",
        /export const \w+_REFERENCE = "([^"]+)"/g,
      ),
      ...matchesIn("services/owner-charge.service.ts", /export const \w+_REFERENCE = "([^"]+)"/g),
      ...matchesIn("services/financial/owner-money.service.ts", /CASH_AND_BANK_REFERENCE\.(\w+)/g),
      ...ownerInvoicePayment,
    ],
    "OutboundMessage.relatedId": [
      ...matchesAnywhere(/\bRELATED_(?:ENTITY_\w+|TYPE) = ["']([^"']+)["']/g),
      ...matchesIn(
        "controller/admin/message/OutboundMessageController.ts",
        /relatedType \|\| "([^"]+)"/g,
      ),
    ],
    "StockBatchDraw.sourceId": valuesOf("services/stock/stock.service.ts", "STOCK_DRAW_SOURCE"),
    "AlarmSeen.alarmId": valuesOf("services/alarms/alarm-feed.service.ts", "ALARM_SOURCE"),
    "AuditLog.entityId": [
      ...valuesOf("lib/audit-logger.ts", "EntityType"),
      ...matchesAnywhere(/\bentityType: ["']([^"']+)["']/g),
      ...matchesIn("lib/process-fault.ts", /PROCESS_FAULT_AUDIT_ENTITY = "([^"]+)"/g),
      ...matchesIn("business/sales/sales.controller.ts", /\baudit\(req, \w+, "\w+", "([^"]+)"/g),
    ],
  };
}
