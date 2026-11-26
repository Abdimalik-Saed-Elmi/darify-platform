/**
 * Prisma-on-MongoDB filters that also match documents where the field was
 * never written (records created before the field existed). A plain
 * `field: null` or `field: { not: true }` skips those documents.
 *
 * ON POSTGRESQL (SUKAAN_DB=postgres, the same test lib/prisma.ts makes) `isSet` does not exist:
 * the client refuses the whole query with `Unknown argument isSet` and the route answers 500. A
 * column is present on every row, so "never written" has no state of its own there - it is
 * whatever the import wrote for a document that lacked the field, and that is a property of each
 * COLUMN (nullable with no default lands as NULL; a column with DEFAULT false lands as false).
 * So the PostgreSQL arm is decided per field, from a measurement and not from a rule:
 * docs/docs/findings/M2-isset-translation/step1/ (scripts/m2/measure-isset-fields.mjs).
 *
 * A FIELD THAT IS NOT IN THE TABLES BELOW THROWS ON POSTGRESQL. That is deliberate: an unmeasured
 * field is a STOP, not a guess, on a filter that decides which money a report counts. On MongoDB
 * nothing here changed - every helper returns exactly what it returned before.
 */

const onPostgres = (): boolean => (process.env.SUKAAN_DB || "").toLowerCase() === "postgres";

/**
 * `nullOrUnset` fields whose column is NULLABLE WITH NO DEFAULT, so both an absent field and an
 * explicit null are NULL in PostgreSQL and `{ f: null }` selects exactly "null or missing".
 * Keyed by field name because the helpers are; the models listed are the ones measured.
 */
const NULL_WHEN_UNSET_ON_POSTGRES: Record<string, readonly string[]> = {
  cancelledAt: ["Expense"],
  invoiceId: ["UtilityCharge"],
  stockOpenedAt: ["InventoryItem", "SaleProduct"],
  bookRef: ["Account", "LedgerAccount", "JournalEntry", "JournalLine"],
};

/**
 * `notTrue` fields, and what an ABSENT field became in PostgreSQL:
 *   "false" - the column has DEFAULT false, so absent landed as false and `{ f: false }` alone is
 *             "false or missing". An explicit null stays NULL and stays excluded, as on MongoDB.
 *   "null"  - the column is nullable with NO default, so absent landed as NULL and the filter needs
 *             a null arm. That arm ALSO selects an explicit null, which MongoDB's notTrue excludes:
 *             exact only while no document holds an explicit null.
 */
const NOT_TRUE_WHEN_UNSET_ON_POSTGRES: Record<string, "false" | "null"> = {
  fromSecurityDeposit: "false", // FinancialPayment
  isUtilityOnly: "false", // Invoice
  fromHoldingDeposit: "null", // FinancialPayment
};

function stop(helper: string, field: string): never {
  throw new Error(
    `mongo-filters ${helper}("${field}"): no measured PostgreSQL translation for this field. ` +
      "What the import writes where MongoDB never wrote it has to be measured " +
      "(scripts/m2/measure-isset-fields.mjs) before the field is added to utils/mongo-filters.ts.",
  );
}

/**
 * The arms of "null, or missing" for one field, for a caller that builds its own `OR`.
 * MongoDB: `[{ f: null }, { f: { isSet: false } }]`. PostgreSQL: `[{ f: null }]`.
 */
export function nullOrUnsetArms<F extends string>(field: F): Array<Record<F, null> | Record<F, { isSet: false }>> {
  if (onPostgres()) {
    if (!(field in NULL_WHEN_UNSET_ON_POSTGRES)) return stop("nullOrUnset", field);
    return [{ [field]: null } as Record<F, null>];
  }
  return [{ [field]: null } as Record<F, null>, { [field]: { isSet: false } } as Record<F, { isSet: false }>];
}

/** Field is false, or missing. Use inside an `AND: [...]`. */
export function notTrue(field: string) {
  if (onPostgres()) {
    const absent = NOT_TRUE_WHEN_UNSET_ON_POSTGRES[field];
    if (absent === "false") return { OR: [{ [field]: false }] };
    if (absent === "null") return { OR: [{ [field]: false }, { [field]: null }] };
    return stop("notTrue", field);
  }
  return { OR: [{ [field]: false }, { [field]: { isSet: false } }] };
}

/** Field is null, or missing. Use inside an `AND: [...]`. */
export function nullOrUnset(field: string) {
  if (onPostgres()) {
    if (!(field in NULL_WHEN_UNSET_ON_POSTGRES)) return stop("nullOrUnset", field);
    return { OR: [{ [field]: null }] };
  }
  return { OR: [{ [field]: null }, { [field]: { isSet: false } }] };
}

/**
 * Not cancelled by a Reversal (cancelledAt null or missing). Use inside an
 * `AND: [...]` on Expenses so cancelled ones count nowhere.
 */
export function notCancelled() {
  return nullOrUnset("cancelledAt");
}
