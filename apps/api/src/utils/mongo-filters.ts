/**
 * Prisma-on-MongoDB filters that also match documents where the field was
 * never written (records created before the field existed). A plain
 * `field: null` or `field: { not: true }` skips those documents.
 *
 * ON POSTGRESQL `isSet` does not exist: the client refuses the whole query with
 * `Unknown argument isSet` and the route answers 500. A column is present on every row, so "never
 * written" has no state of its own there - it is whatever the import wrote for a document that
 * lacked the field, and that is a property of each COLUMN OF EACH MODEL (nullable with no default
 * lands as NULL; DEFAULT false lands as false; a required column cannot be null at all).
 * So the PostgreSQL arm is decided per MODEL.FIELD, from a measurement and not from a rule:
 * docs/docs/findings/M2-isset-translation/step1/ (scripts/m2/measure-isset-fields.mjs).
 *
 * THE TABLE IS KEYED BY MODEL AND FIELD, NOT BY FIELD NAME. A field name is not a column:
 * `cancelledAt` is on ten models and only Expense's was measured (AssocBudgetCancellation's is
 * NOT NULL DEFAULT now()); `invoiceId` and `bookRef` are required on other models. The helper
 * cannot see which model its caller filters, so THE CALLER SAYS, and on PostgreSQL:
 *   - a call that names no model THROWS;
 *   - a model.field that was not measured THROWS.
 * An unmeasured column is a STOP, not a guess, on a filter that decides which money a report
 * counts. On MongoDB nothing changed: every helper returns exactly what it returned before,
 * whatever model is or is not named.
 *
 * WHICH DATABASE: lib/db-provider.ts, the same constant lib/prisma.ts builds its client from. If
 * SUKAAN_DB has been changed since that was read, the helpers THROW rather than pick an arm for a
 * client that was built for the other database.
 *
 * THIS FILE IS NOT THE WHOLE `isSet` SURFACE. A site that writes `{ isSet: false }` itself never
 * calls these helpers, so nothing here can see or refuse it; it still answers 500 on PostgreSQL.
 * scripts/m2/sweep-inline-isset.mjs finds every such site (three search shapes that must agree);
 * after M2 ticket 59 seven remain, each on a column with no source rows to measure, named in that
 * ticket's PR and its follow-up.
 */
import { usePostgres } from "@/lib/db-provider";

/**
 * What a document that LACKED the field became in PostgreSQL, per measured column:
 *   "null"  - nullable, no default: absent and explicit null are both NULL, so `{ f: null }` is
 *             exactly "null or missing".
 *   "false" - DEFAULT false: absent landed as false, so `{ f: false }` alone is "false or
 *             missing". An explicit null stays NULL and stays excluded, as on MongoDB.
 * A Map, not an object: `"constructor" in {}` is true, and a name inherited from Object.prototype
 * must not pass for a measurement.
 */
const ABSENT_BECAME_ON_POSTGRES: ReadonlyMap<string, "null" | "false"> = new Map<string, "null" | "false">([
  ["Expense.cancelledAt", "null"],
  ["UtilityCharge.invoiceId", "null"],
  ["InventoryItem.stockOpenedAt", "null"],
  ["SaleProduct.stockOpenedAt", "null"],
  ["Account.bookRef", "null"],
  ["LedgerAccount.bookRef", "null"],
  ["JournalEntry.bookRef", "null"],
  ["JournalLine.bookRef", "null"],
  // M2 m2-tenancy-people: measured CLEAN on m2_tenancy_pg (14 of 14 absent -> NULL; nullable, no default),
  // docs/docs/findings/M2-tenancy-people-1201/isset-user-utility-company-id.json.
  ["User.utilityCompanyId", "null"],
  // M2 m2-global-platform (ticket 49): measured CLEAN on m2_global_pg (41 of 41 absent -> NULL, 19 set -> set;
  // nullable, no default), docs/docs/findings/M2-global-platform-1202/isset-auditlog-company-id.json.
  ["AuditLog.companyId", "null"],
  ["FinancialPayment.fromSecurityDeposit", "false"],
  ["Invoice.isUtilityOnly", "false"],
  // notTrue needs a null arm here, and that arm ALSO selects an explicit null, which MongoDB's
  // notTrue excludes: exact only while no document holds an explicit null.
  ["FinancialPayment.fromHoldingDeposit", "null"],
  // M2 m2-messaging-webhooks (ticket 50): hidden-traces.ts optionalFieldNotIn. Both nullable, no default;
  // measured on m2_messaging_pg with planted absent / explicit-null / value documents,
  // docs/docs/findings/M2-messaging-webhooks-1202/isset/isset-sms-outbound.json.
  ["SmsMessage.relatedEntityType", "null"],
  ["OutboundMessage.relatedType", "null"],
  // sms-manager-scope.ts, "names no Building": a message with no Building and no batch, a batch with no Building. All three nullable,
  // no default, and left out when the row is made without one, so absent and NULL are the same state. Not measured on MongoDB.
  ["SmsMessage.buildingId", "null"],
  ["SmsMessage.batchId", "null"],
  ["SmsBatch.buildingId", "null"],
  // M2 ticket 59 (the inline isSet sites): each measured CLEAN on m2_iis_pg from a planted lane copy
  // (absent -> NULL, null -> NULL, value -> value; all nullable), docs/docs/findings/M2-inline-isset-1202/measure-clean/.
  ["ExpenseCategory.ledgerAccountId", "null"],
  ["SaleProduct.baseUnitId", "null"],
  ["InventoryItem.baseUnitId", "null"],
  // DEFAULT COMPLETED on PostgreSQL, but the measured import wrote NULL for an absent status; the one
  // caller (NOT_VOIDED_SALE) also carries a COMPLETED arm, so either landing is counted.
  ["PosSale.status", "null"],
  ["ReservationLink.usedAt", "null"],
  ["ReservationLink.revokedAt", "null"],
  ["Company.currentPlanId", "null"],
  // M2 ticket 79: utilityBillPeriodWhere (UtilityPortalController.ts), the utility dashboard's period
  // filter. MEASURED CLEAN on t79_utility_pg from the lane copy carrying ticket 79's plant - the only
  // place it CAN be measured, because `sukaan_b23_test` holds 0 UtilityBill rows: 2 ABSENT -> NULL,
  // 1 explicit NULL -> NULL, 3 set -> set; nullable, no default.
  // docs/docs/findings/M2-ticket79-utility-dashboard-1205/measure/isset-utilitybill-billing-period-start.json
  ["UtilityBill.billingPeriodStart", "null"],
  // P2-12 (#110): activeInventoryItem (src/business/sales/inventory-item.service.ts), the open sales
  // inventory item of a Unit, read by sales' building end and attach. MEASURED CLEAN on a lane copy
  // carrying P2-12's plant - `sukaan_b23_test` holds 0 SalesInventoryItem rows: 2 ABSENT -> NULL,
  // 1 explicit NULL -> NULL, 3 set -> set; nullable, no default.
  // docs/docs/findings/P2-12-business-doors/measure/run/isset-salesinventoryitem-effective-to.json
  ["SalesInventoryItem.effectiveTo", "null"],
  // The invoicing runs and the occupancy report (an open-ended Lease), and an Invoice that names no Lease. MEASURED
  // CLEAN through the Phase 5 import; both nullable, no default. docs/docs/findings/P3-invoice-runs/isset-lease-end-date-invoice-lease-id.json
  ["Lease.endDate", "null"],
  ["Invoice.leaseId", "null"],
  // New with migration 0008, nullable and with no default: no document or row holds it before the release.
  ["WaafiPayTransaction.refundClaimedAt", "null"],
  // An invitation not yet accepted: nullable, no default, never written when the row is made, so absent and NULL are
  // the same state (src/platform/onboarding/user-invitation.service.ts).
  ["UserInvitation.acceptedAt", "null"],
  // Not ended yet: a Unit, a share, a shared part and a committee term of an Association, and the last link of a title
  // chain. All five nullable with no default in both schemas, so absent and NULL are the same state. Not measured on MongoDB.
  ["AssocUnit.effectiveTo", "null"],
  ["ParticipationQuota.effectiveTo", "null"],
  ["AssocSharedPart.effectiveTo", "null"],
  ["AssocCommitteeMember.effectiveTo", "null"],
  ["TitleLink.relinquishedOn", "null"],
]);

function onPostgres(): boolean {
  const now = (process.env.SUKAAN_DB || "").toLowerCase() === "postgres";
  if (now !== usePostgres) {
    throw new Error(
      `mongo-filters: SUKAAN_DB now says ${now ? "postgres" : "mongo"} and the client was built for ` +
        `${usePostgres ? "postgres" : "mongo"} (lib/db-provider.ts). Refusing to choose a filter arm for the other database.`,
    );
  }
  return usePostgres;
}

/** PostgreSQL only: what an absent `model.field` became, or a throw if that was never measured. */
function measured(helper: string, field: string, model: string | readonly string[] | undefined): "null" | "false" {
  const models = model === undefined ? [] : typeof model === "string" ? [model] : [...model];
  if (models.length === 0) {
    throw new Error(
      `mongo-filters ${helper}("${field}"): this call site names no model, so on PostgreSQL there is no ` +
        "telling which column it filters. Pass the Prisma model name; a field name is not a column.",
    );
  }
  let answer: "null" | "false" | undefined;
  for (const m of models) {
    const got = ABSENT_BECAME_ON_POSTGRES.get(`${m}.${field}`);
    if (got === undefined) {
      throw new Error(
        `mongo-filters ${helper}("${field}", "${m}"): no measured PostgreSQL translation for ${m}.${field}. ` +
          "What the import writes where MongoDB never wrote it has to be measured " +
          "(scripts/m2/measure-isset-fields.mjs) before it is added to utils/mongo-filters.ts.",
      );
    }
    if (answer !== undefined && answer !== got) {
      throw new Error(`mongo-filters ${helper}("${field}"): the models named do not share one translation.`);
    }
    answer = got;
  }
  return answer as "null" | "false";
}

/**
 * The arms of "null, or missing" for one field, for a caller that builds its own `OR`.
 * MongoDB: `[{ f: null }, { f: { isSet: false } }]`. PostgreSQL: `[{ f: null }]`.
 */
export function nullOrUnsetArms<F extends string>(
  field: F,
  model?: string | readonly string[],
): Array<Record<F, null> | Record<F, { isSet: false }>> {
  if (onPostgres()) {
    if (measured("nullOrUnset", field, model) !== "null") {
      throw new Error(`mongo-filters nullOrUnset("${field}"): an absent field did not land as NULL on this column.`);
    }
    return [{ [field]: null } as Record<F, null>];
  }
  return [{ [field]: null } as Record<F, null>, { [field]: { isSet: false } } as Record<F, { isSet: false }>];
}

/**
 * Field is false, or missing, OR AN EXPLICIT NULL. Use inside an `AND: [...]`. `model` is the
 * Prisma model filtered.
 *
 * TICKET 78 PUT THE NULL ARM ON BOTH ENGINES, and it is not tidiness - without it the backfill
 * breaks this helper on MongoDB. Measured on a lane copy of `sukaan_b23_test`
 * (scripts/m2/probe-filter-arms-under-backfill.mjs, docs/docs/findings/M2-ticket78-backfill-1205/):
 *
 *   FinancialPayment.fromHoldingDeposit, 90 of 90 documents LACK the field
 *   before the backfill   MongoDB 90   PostgreSQL 90   agree
 *   after it, old arms    MongoDB  0   PostgreSQL 90   EVERY ROW DROPS OUT ON MONGODB
 *
 * because `{ f: false }` does not match an explicit null and `{ f: { isSet: false } }` does not
 * match a field that is present - so a document the backfill normalised matched NEITHER arm. The
 * four callers are money paths (collected-income.service.ts:33 and platform-report.service.ts
 * :43/:67/:148, reaching dashboard-financials, monthly-income, rent-collection and
 * building-performance). The comment this replaces already named the hazard - "exact only while no
 * document holds an explicit null" - and ticket 78's backfill is what makes every one of them hold
 * one. Cause F16, `docs/docs/findings/BROKEN-81-CAUSES.md`.
 *
 * The arms are now the same intent on both engines, and CORRECT BEFORE, DURING AND AFTER the
 * backfill, which matters because the backfill is a re-runnable step and not a one-off: "not true"
 * is false, or null, or (MongoDB only) never written. The per-column measured translation is no
 * longer consulted for an arm - a column that landed DEFAULT false matches the false arm and one
 * that landed NULL matches the null arm, so neither landing needs to be guessed - but it is still
 * REQUIRED to be present, so an unmeasured column is still a STOP and not a silent guess.
 */
export function notTrue(field: string, model?: string) {
  if (onPostgres()) {
    measured("notTrue", field, model);
    return { OR: [{ [field]: false }, { [field]: null }] };
  }
  return { OR: [{ [field]: false }, { [field]: null }, { [field]: { isSet: false } }] };
}

/** Field is null, or missing. Use inside an `AND: [...]`. `model` is the Prisma model filtered. */
export function nullOrUnset(field: string, model?: string) {
  if (onPostgres()) {
    if (measured("nullOrUnset", field, model) !== "null") {
      throw new Error(`mongo-filters nullOrUnset("${field}"): an absent field did not land as NULL on this column.`);
    }
    return { OR: [{ [field]: null }] };
  }
  return { OR: [{ [field]: null }, { [field]: { isSet: false } }] };
}

/**
 * Not cancelled by a Reversal (cancelledAt null or missing). Use inside an
 * `AND: [...]` so cancelled ones count nowhere. `model` is the Prisma model filtered; only
 * Expense.cancelledAt has a measured PostgreSQL translation.
 */
export function notCancelled(model?: string) {
  return nullOrUnset("cancelledAt", model);
}
