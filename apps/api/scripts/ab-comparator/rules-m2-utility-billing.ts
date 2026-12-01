/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-utility-billing`, per route and per JSON pointer.
 * A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced
 * (27 rules, from the first undeclared run's 1260 differences; every one on a 200/200 bulk-bill route):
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
];

/** Pointers that are money, so a money difference is tagged as money. Never normalised. */
export const UTILITY_BILLING_MONEY_POINTERS: Record<string, string> = {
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
  "/data/providers/[]/margin": "computed utility margin - RATE (bulk context)",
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
