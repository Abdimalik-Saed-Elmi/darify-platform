/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-utility-billing`, per route and per JSON pointer.
 * A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced
 * (27 rules, from the first undeclared run's 1260 differences; every one on a 200/200 bulk-bill route; 13 more derived the same way on 2 December, ticket 53, plus 2 hand-written sort-array rules below):
 * `resolve-id` rules DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the first undeclared run,
 * never written by hand (the m2-leases rule).
 *
 * WHAT IS DELIBERATELY NOT HERE: money (compared exactly, no epsilon, never normalised); `legacyId`
 * (an ADR-018 field the migration adds, DECLARED as a difference); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const UTILITY_BILLING_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/building/id", model: "Building", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/buildingId", model: "Building", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/companyId", model: "Company", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/createdById", model: "User", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/id", model: "BulkUtilityBill", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the BulkUtilityBill row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/account/id", model: "Account", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/accountId", model: "Account", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/bulkUtilityBillId", model: "BulkUtilityBill", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the BulkUtilityBill row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/cashAndBankTransactionId", model: "AccountTransaction", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AccountTransaction row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/companyId", model: "Company", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/id", model: "BulkUtilityBillPayment", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the BulkUtilityBillPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/paymentMethod/id", model: "PaymentMethod", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the PaymentMethod row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/paymentMethodId", model: "PaymentMethod", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the PaymentMethod row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/payments/[]/recordedById", model: "User", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/supplier/id", model: "Supplier", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/supplierId", model: "Supplier", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/utilityCompany/id", model: "UtilityCompany", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/:billId", pointer: "/data/utilityCompanyId", model: "UtilityCompany", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/building/id", model: "Building", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/buildingId", model: "Building", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/companyId", model: "Company", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/createdById", model: "User", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/id", model: "BulkUtilityBill", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the BulkUtilityBill row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/supplier/id", model: "Supplier", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/supplierId", model: "Supplier", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/utilityCompany/id", model: "UtilityCompany", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills", pointer: "/data/rows/[]/utilityCompanyId", model: "UtilityCompany", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  // ---- ticket 53 re-run (2 December): 13 more resolve-id rules, DERIVED by derive-resolve-id-rules.mjs from the
  // undeclared run of the routes that answer on PostgreSQL for the first time (never written by hand).
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/context", pointer: "/data/buildings/[]/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/context", pointer: "/data/providers/[]/id", model: "UtilityCompany", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/context", pointer: "/data/providers/[]/supplier/id", model: "Supplier", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/bulk-utility-bills/context", pointer: "/data/providers/[]/supplierId", model: "Supplier", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/id", model: "UtilityCompany", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/parentCompany/id", model: "Company", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/parentCompanyId", model: "Company", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/supplier/id", model: "Supplier", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/supplierId", model: "Supplier", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies", pointer: "/data/[]/id", model: "UtilityCompany", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies", pointer: "/data/[]/parentCompanyId", model: "Company", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies", pointer: "/data/[]/supplier/id", model: "Supplier", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies", pointer: "/data/[]/supplierId", model: "Supplier", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Supplier row the MongoDB side names." },
  // ---- ticket 53 re-run (2 December): the provider lists answer on PostgreSQL for the first time ----
  // Written by hand: a sort is not derivable. Both handlers order EXPLICITLY by [type asc, name asc]
  // (UtilityCompanyController.ts:126, bulk-utility-bill.service.ts:359), and `type` is the enum
  // UtilityType: MongoDB sorts its stored strings (ELECTRICITY, WASTE, WATER), PostgreSQL sorts an enum
  // by DECLARATION order (ELECTRICITY, WATER, WASTE). So the order is part of the answer and differs.
  // reportOrder keeps it visible as one declared `(order)` difference per request, while every member -
  // money included - is still compared element-for-element against the SAME provider, never by position.
  { kind: "sort-array", route: "/api/v1/admin/utility-companies", pointer: "/data", by: "id", reportOrder: true, reason: "Explicit orderBy [type asc, name asc] over the UtilityType enum: MongoDB orders the strings, PostgreSQL the enum's declaration. Order kept as a declared (order) difference; members compared per provider." },
  { kind: "sort-array", route: "/api/v1/admin/bulk-utility-bills/context", pointer: "/data/providers", by: "id", reportOrder: true, reason: "Explicit orderBy [type asc, name asc] over the UtilityType enum (bulk-utility-bill.service.ts:359): as on the provider list." },
  // ---- M2 TICKET 79 (5 December): the utility portal answers 200 instead of 403 ---------------
  // The planted UTILITY_ADMIN and the six planted UtilityBill rows put ROWS in payloads that were
  // empty before, so id-bearing pointers appear on four routes for the first time. DERIVED by
  // scripts/m2/derive-resolve-id-rules.mjs from the undeclared run (this lane's rule: a resolve-id
  // rule is never written by hand), against t79_utility_pg: 20 rule(s), and 0 (route, pointer)
  // group that is NOT an id spelling. `/data/recentBills/[]/id` resolving on all 23 of its ids is
  // ALSO the plant-visibility proof: the planted bills are in the compared body on BOTH engines, in
  // the same slots, and each PostgreSQL id's legacy_id IS the MongoDB id beside it.
  // docs/docs/findings/M2-ticket79-utility-dashboard-1205/derived-rules.txt
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/users/[]/id", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/users/[]/utilityCompanyId", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId", pointer: "/data/users/[]/utilityCompanyIds/[]", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId/users", pointer: "/data/[]/id", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId/users", pointer: "/data/[]/utilityCompanyId", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/:utilityCompanyId/users", pointer: "/data/[]/utilityCompanyIds/[]", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/assignable-users", pointer: "/data/[]/id", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/assignable-users", pointer: "/data/[]/primaryCompany/id", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/assignable-users", pointer: "/data/[]/utilityCompany/id", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/assignable-users", pointer: "/data/[]/utilityCompanyId", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/utility-companies/assignable-users", pointer: "/data/[]/utilityCompanyIds/[]", model: "UtilityCompany", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/assignedCompanies/[]/id", model: "UtilityCompany", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/companies/[]/company/id", model: "UtilityCompany", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/companies/[]/company/parentCompany/id", model: "Company", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/companies/[]/company/parentCompanyId", model: "Company", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/company/id", model: "UtilityCompany", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/company/parentCompany/id", model: "Company", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/company/parentCompanyId", model: "Company", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/recentBills/[]/id", model: "UtilityBill", reason: "23 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityBill row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/utility/dashboard", pointer: "/data/recentBills/[]/utilityCompany/id", model: "UtilityCompany", reason: "23 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UtilityCompany row the MongoDB side names." },
];

/** Pointers that are money, so a money difference is tagged as money. Never normalised. */
export const UTILITY_BILLING_MONEY_POINTERS: Record<string, string> = {
  // ---- M2 TICKET 79: /api/v1/utility/dashboard, which answers 200 for the first time ----------
  // Every money figure the dashboard folds, so a difference in one is TAGGED as money and compared
  // exactly, with no epsilon. The counts beside them (totalBills, draft, sent, paid, customerCount,
  // occupiedUnits, usage quantity) are NOT money and are deliberately not listed - they are still
  // compared exactly, because nothing in this lane normalises a number.
  "/data/recentBills/[]/totalAmount": "UtilityBill.totalAmount - MONEY (dashboard recent bills)",
  "/data/aggregate/totalAmount": "sum of UtilityBill.totalAmount over the period - MONEY (dashboard aggregate)",
  "/data/aggregate/outstandingAmount": "sum of DRAFT+SENT UtilityBill.totalAmount over the period - MONEY (dashboard aggregate)",
  "/data/aggregate/usage/[]/billed": "usage billed across providers - MONEY (dashboard aggregate)",
  "/data/aggregate/usage/[]/collected": "usage collected across providers - MONEY (dashboard aggregate)",
  "/data/aggregate/usage/[]/outstanding": "usage outstanding across providers - MONEY (dashboard aggregate)",
  "/data/companies/[]/stats/totalAmount": "sum of UtilityBill.totalAmount for one provider - MONEY (dashboard provider card)",
  "/data/companies/[]/stats/outstandingAmount": "sum of DRAFT+SENT UtilityBill.totalAmount for one provider - MONEY (dashboard provider card)",
  "/data/companies/[]/usage/billed": "providerUsage billed - MONEY (dashboard provider card)",
  "/data/companies/[]/usage/collected": "providerUsage collected - MONEY (dashboard provider card)",
  "/data/companies/[]/usage/outstanding": "providerUsage outstanding - MONEY (dashboard provider card)",
  "/data/companies/[]/company/ratePerUnit": "UtilityCompany.ratePerUnit - RATE (dashboard provider card)",
  "/data/companies/[]/company/fixedAmount": "UtilityCompany.fixedAmount - MONEY (dashboard provider card)",
  "/data/stats/totalAmount": "the legacy single-company fold - MONEY (dashboard active context)",
  "/data/stats/outstandingAmount": "the legacy single-company fold - MONEY (dashboard active context)",
  "/data/company/ratePerUnit": "UtilityCompany.ratePerUnit - RATE (dashboard active context)",
  "/data/company/fixedAmount": "UtilityCompany.fixedAmount - MONEY (dashboard active context)",
  "/data/assignedCompanies/[]/ratePerUnit": "UtilityCompany.ratePerUnit - RATE (dashboard assigned list)",
  "/data/assignedCompanies/[]/fixedAmount": "UtilityCompany.fixedAmount - MONEY (dashboard assigned list)",
  // admin/bulk-utility-bills list
  "/data/rows/[]/buyingRate": "BulkUtilityBill.buyingRate - RATE (bulk list)",
  "/data/rows/[]/suggestedTotal": "BulkUtilityBill.suggestedTotal - MONEY (bulk list)",
  "/data/rows/[]/totalAmount": "BulkUtilityBill.totalAmount - MONEY (bulk list)",
  "/data/rows/[]/paidAmount": "BulkUtilityBill.paidAmount - MONEY (bulk list)",
  "/data/rows/[]/balance": "BulkUtilityBill.balance - MONEY (bulk list)",
  "/data/summary/owed": "sum of open BulkUtilityBill.balance - MONEY (bulk list summary)",
  "/data/summary/overdue": "sum of overdue BulkUtilityBill.balance - MONEY (bulk list summary)",
  "/data/summary/paidThisMonth": "sum of BulkUtilityBillPayment.amount this month - MONEY (bulk list summary)",
  // admin/bulk-utility-bills/:billId
  "/data/buyingRate": "BulkUtilityBill.buyingRate - RATE (bulk bill)",
  "/data/suggestedTotal": "BulkUtilityBill.suggestedTotal - MONEY (bulk bill)",
  "/data/totalAmount": "BulkUtilityBill.totalAmount / UtilityBill.totalAmount - MONEY (single bill)",
  "/data/paidAmount": "BulkUtilityBill.paidAmount / UtilityBill.paidAmount - MONEY (single bill)",
  "/data/balance": "BulkUtilityBill.balance - MONEY (bulk bill)",
  "/data/payments/[]/amount": "BulkUtilityBillPayment.amount - MONEY (bulk bill payments)",
  "/data/payments/[]/billBalanceAfter": "BulkUtilityBillPayment.billBalanceAfter - MONEY (bulk bill payments)",
  // admin/bulk-utility-bills/context and admin/utility-companies
  "/data/providers/[]/ratePerUnit": "UtilityCompany.ratePerUnit - RATE (bulk context)",
  "/data/providers/[]/fixedAmount": "UtilityCompany.fixedAmount - MONEY (bulk context)",
  "/data/providers/[]/buyingRate": "UtilityCompany.buyingRate - RATE (bulk context)",
  "/data/providers/[]/sellingRate": "computed selling rate - RATE (bulk context)",
  // The body nests the margin: `margin: { margin, marginPct, sellingBelowBuying }`. The old tag
  // "/data/providers/[]/margin" pointed at the OBJECT and matched no leaf (PR #28 review). Computed,
  // not stored, so no MONEY-VERDICTS entry; the tag's effect is that no mask-volatile rule may touch them.
  "/data/providers/[]/margin/margin": "computed utility margin (sellingRate - buyingRate) - RATE (bulk context)",
  "/data/providers/[]/margin/marginPct": "computed utility margin as a percentage of buyingRate - PERCENTAGE (bulk context)",
  "/data/[]/ratePerUnit": "UtilityCompany.ratePerUnit / UtilityBill.ratePerUnit - RATE (lists)",
  "/data/[]/fixedAmount": "UtilityCompany.fixedAmount - MONEY (provider list)",
  "/data/[]/buyingRate": "UtilityCompany.buyingRate - RATE (provider list)",
  "/data/ratePerUnit": "UtilityCompany.ratePerUnit / UtilityBill.ratePerUnit - RATE (single)",
  "/data/fixedAmount": "UtilityCompany.fixedAmount - MONEY (provider by id)",
  // utility/bills and tenant/utility-bills
  "/data/[]/usageCost": "UtilityBill.usageCost - MONEY (bill lists)",
  "/data/[]/previousBalance": "UtilityBill.previousBalance - MONEY (bill lists)",
  "/data/[]/totalAmount": "UtilityBill.totalAmount - MONEY (bill lists)",
  "/data/[]/paidAmount": "UtilityBill.paidAmount - MONEY (bill lists)",
  "/data/usageCost": "UtilityBill.usageCost - MONEY (single bill)",
  "/data/previousBalance": "UtilityBill.previousBalance - MONEY (single bill)",
  "/data/bill/totalAmount": "UtilityBill.totalAmount - MONEY (send/reminder context)",
};
