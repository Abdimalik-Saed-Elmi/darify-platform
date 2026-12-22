/*
 * Data import, step 1: the one declaration of how every PostgreSQL table and column is filled.
 *
 * It is data, not behaviour. checks.ts proves it against both Prisma schemas, the live field list and
 * the values the app writes; the loader (a later step) reads it and stops on anything it does not cover.
 * "Live" is the database being imported; "prepared" is its copy after the Phase 0 backfills have run.
 */
import { IDS_BY_TARGET } from "./ids-by-target";

/** Where a table's rows come from. Every model of schema.postgres.prisma is in exactly one group. */
export interface Tables {
  /** Copied from the live collection of the same model. */
  live: readonly string[];
  /** Built on the prepared copy by a backfill script, then copied. Model -> the script. */
  prepared: Readonly<Record<string, string>>;
  /** Built by the loader from a list of ids on another model. */
  join: Readonly<Record<string, { from: string; owner: string; member: string }>>;
  /** Must hold no row in the prepared copy; a row stops the import. Reason -> models. */
  empty: Readonly<Record<string, readonly string[]>>;
  /** Never read, rows or not. Model -> why. */
  notImported: Readonly<Record<string, string>>;
}

/** What one value of a sibling column makes an id column mean. */
export type SiblingTarget =
  /** The id of a row of this model, or of one of these models (an id names only one row). */
  | string
  | readonly string[]
  /** Text with an id inside it, such as `batch:<id>`: rewritten like IDS_IN_TEXT. */
  | typeof ID_INSIDE
  /**
   * Not the id of any row here: carried unchanged. A value that is written like an id all the same is
   * listed by the load, and counted by name in the check that no old id is left.
   */
  | typeof NO_ROW
  /** No code writes an id under this value: an id there stops the import. */
  | typeof NEVER_WRITTEN;

export const ID_INSIDE = "(id inside text)";
export const NO_ROW = "(no row)";
export const NEVER_WRITTEN = "(never written)";

export interface SiblingIdColumn {
  /** The column of the same row that decides the table. */
  by: string;
  to: Readonly<Record<string, SiblingTarget>>;
  /**
   * The sibling column takes free text, so a value missing from `to` does not stop the import: the id
   * is carried unchanged and the row is listed and counted. Holds the reason. checks.ts allows it for
   * one column only; everywhere else an unknown value stops.
   */
  unknownIsCarried?: string;
}

export interface Declaration {
  tables: Tables;
  /** PostgreSQL `Model.column` -> the source field it was renamed from. */
  renames: Readonly<Record<string, string>>;
  /** A column no source field holds, taken from the row that `via` names. */
  derived: Readonly<Record<string, { via: string; take: string }>>;
  /** Live tables: a column with no live field, set on every row by a script in scripts/ before the copy. */
  filled: Readonly<Record<string, string>>;
  /** Live tables: a column with no live field and no script, and why its default is right for old rows. */
  takesDefault: Readonly<Record<string, string>>;
  /** Computed by PostgreSQL itself; never written. */
  generated: readonly string[];
  /** Source and PostgreSQL types differ, and how a value is carried. */
  typeChanges: Readonly<Record<string, string>>;
  idsByTarget: Readonly<Record<string, readonly string[]>>;
  idsBySibling: Readonly<Record<string, SiblingIdColumn>>;
  /** Named or described like an id, but not the id of a row here. Carried unchanged. */
  notIds: Readonly<Record<string, string>>;
  /** No code that writes it was found, so nothing is guessed: any value stops the import. */
  unsettled: Readonly<Record<string, string>>;
  /** Text, JSON and lists with old ids inside: each id of an imported row is replaced. */
  idsInside: Readonly<Record<string, string>>;
  /** JSON and lists that hold no id. Carried unchanged; an old id found there fails verification. */
  noIdsInside: Readonly<Record<string, string>>;
  /** Carried byte for byte, and not searched for old ids afterwards. */
  evidence: Readonly<Record<string, string>>;
  /**
   * Copied without decrypting, and never shown in a log, a sample or a refusal. Says nothing about
   * ids, so a column is also in one of the groups above when it needs one.
   */
  secrets: readonly string[];
  /** Written empty, then set in a second pass, because their tables point at each other. */
  deferred: Readonly<Record<string, string>>;
  /** How many live fields live-fields.json leaves out. The loader must handle each before it runs. */
  withheldLiveFields: number;
}

const STOCK_ITEM: SiblingIdColumn = {
  by: "itemKind",
  to: { SUPPLY: "InventoryItem", SHOP_PRODUCT: "SaleProduct" },
};

/** JournalEntry.sourceType (services/books/posting-plans.ts names the row behind each value). */
const JOURNAL_SOURCES: SiblingIdColumn["to"] = {
  EXPENSE: "Expense",
  PAYROLL_LINE: "PayrollLine",
  ADVANCE_RECOVERY: "PayrollLine",
  SALARY_ADVANCE: "SalaryAdvance",
  SALARY_ADVANCE_CANCEL: "SalaryAdvance",
  TRANSFER: "BankDeposit",
  CASH_AND_BANK_OPENING: "Account",
  MANUAL: NEVER_WRITTEN,
  INVOICE: "Invoice",
  PAYMENT: "FinancialPayment",
  PAYMENT_REFUND_KEPT: "FinancialPayment",
  OWNER_PAYOUT: "OwnerLedgerTransaction",
  OWNER_TOP_UP: "OwnerLedgerTransaction",
  DEPOSIT_SETTLEMENT: "Lease",
  SECURITY_DEPOSIT_REFUND: "Lease",
  OWNER_INVOICE: "OwnerInvoice",
  OWNER_INVOICE_PAYMENT: "OwnerInvoicePayment",
  BULK_UTILITY_BILL: "BulkUtilityBill",
  BULK_UTILITY_BILL_PAYMENT: "BulkUtilityBillPayment",
  SUPPLIER_BILL: "SupplierBill",
  SUPPLIER_PAYMENT: "SupplierPayment",
  STOCK_IN: "StockBatch",
  STOCK_OPENING: "StockBatch",
  SUPPLY_USAGE: "InventoryUsage",
  SHOP_SALE: "PosSale",
  SHOP_ACCOUNT_PAYMENT: "PosTenantPayment",
  STOCK_ADJUSTMENT: "StockAdjustment",
  ACCOUNT_OPENING: "LedgerAccount",
  OPENING_BALANCES: "Company",
  OPENING_CATCH_UP: ID_INSIDE,
  ASSOC_LEVY: "Levy",
  LEVY_PAYMENT: "LevyPayment",
  SALES_DEPOSIT_RECEIVED: "Deal",
  SALES_DEPOSIT_REFUND: "Deal",
  SALES_DEPOSIT_FORFEIT: "Deal",
  SALES_DEPOSIT_APPLIED: "Deal",
  SALES_DEPOSIT_CORRECTION: ID_INSIDE,
  HOLDING_DEPOSIT_RECEIVED: "Reservation",
  HOLDING_DEPOSIT_REFUND: "Reservation",
  HOLDING_DEPOSIT_FORFEIT: "Reservation",
};

const COMPANY_BOOK = "empty means the company's own book, and no old row is in another";
const NOT_RECORDED = "the app did not record it; empty says so";
const FILE_URL =
  "a stored file's address: its path holds the owner's old id, and the file does not move";
const PROVIDER = "the provider's own record";
const SENT_BODY = "the message as it was sent; an e-mail body can hold a stored file's address";

export const DECLARATION: Declaration = {
  tables: {
    live: [
      "Account",
      "AccountTransaction",
      "Allowance",
      "AuditLog",
      "BankDeposit",
      "BooksSettings",
      "Building",
      "BulkUtilityBill",
      "BulkUtilityBillPayment",
      "Company",
      "CompanyMembership",
      "CompanyPdfSettings",
      "CompanySettings",
      "CompanySmsSettings",
      "CompanyWaafiPaySettings",
      "CompanyWhatsAppSettings",
      "Deduction",
      "Designation",
      "Document",
      "EmailTemplate",
      "Employee",
      "Expense",
      "ExpenseCategory",
      "Facility",
      "FinancialPayment",
      "InventoryCategory",
      "InventoryItem",
      "InventoryStockReceipt",
      "InventoryUsage",
      "Invoice",
      "InvoiceReminder",
      "JournalEntry",
      "JournalLine",
      "Lease",
      "LeaseTenant",
      "LedgerAccount",
      "MaintenanceRequest",
      "Notification",
      "NotificationDelivery",
      "OutboundMessage",
      "OwnerInvoice",
      "OwnerInvoiceLine",
      "OwnerInvoicePayment",
      "OwnerLedgerTransaction",
      "Ownership",
      "PaymentMethod",
      "Payroll",
      "PayrollLine",
      "Payslip",
      "PlatformEmailTemplate",
      "PlatformIntegrationSettings",
      "PlatformPayment",
      "PlatformWaafiPayTransaction",
      "PosSale",
      "PosSaleCounter",
      "PosSaleLineItem",
      "PosTenantPayment",
      "PromoCode",
      "PromoCodeUsage",
      "RentSchedule",
      "SalaryAdvance",
      "SalaryStructure",
      "SalaryStructureAllowance",
      "SalaryStructureDeduction",
      "SaleProduct",
      "SaleProductCategory",
      "SaleProductStockReceipt",
      "ScheduledDemoMessage",
      "SmsBatch",
      "SmsMessage",
      "StaffAssignment",
      "StockAdjustment",
      "StockBatch",
      "StockBatchDraw",
      "SubscriptionFeatureDefinition",
      "SubscriptionPlan",
      "SubscriptionPlanFeature",
      "Supplier",
      "SupplierBill",
      "SupplierPayment",
      "Tenant",
      "Unit",
      "UnitFeeSettings",
      "UnitOfMeasure",
      "UnitType",
      "User",
      "UtilityBill",
      "UtilityCharge",
      "UtilityCompany",
      "UtilityCompanyIntegrationSettings",
      "UtilityCompanyPdfSettings",
      "UtilityCompanySmsSettings",
      "UtilityCompanyWhatsAppSettings",
      "UtilityCustomer",
      "WaafiPayTransaction",
      "WaafiPayWebhookEvent",
    ],
    prepared: {
      Address: "phase0-through-step9-with-8.ts",
      Property: "phase0-through-step9-with-8.ts",
      Person: "phase0-through-step9-with-8.ts",
      UnitEvent: "phase0-through-step9-with-8.ts",
      ManagementMandate: "phase0-through-step9-with-8.ts",
      RentalProfile: "phase0-through-step9-with-8.ts",
      Entitlement: "backfill-pm-entitlements.ts",
      EntitlementChange: "backfill-pm-entitlements.ts",
      SubscriptionPlanVersion: "backfill-plan-versions.ts",
    },
    join: {
      UserUtilityCompany: {
        from: "User.utilityCompanyIds",
        owner: "userId",
        member: "utilityCompanyId",
      },
      UtilityCompanyBuilding: {
        from: "UtilityCompany.assignedBuildingIds",
        owner: "utilityCompanyId",
        member: "buildingId",
      },
      PromoCodeCompany: { from: "PromoCode.companyIds", owner: "promoCodeId", member: "companyId" },
    },
    empty: {
      "the app creates these as it runs": [
        "AlarmSeen",
        "BooksRepostGuard",
        "CompanyOverride",
        "PostingFailure",
        "UnitLettingGuard",
        "UserInvitation",
        "UserModuleAccess",
      ],
      "no backfill fills these Property Management tables": [
        "PmBuildingAttachment",
        "PmBuildingOwner",
        "RentalUnit",
        "Reservation",
        "ReservationEvent",
        "ReservationLink",
      ],
      "Association Management is closed at go-live": [
        "AssocBudget",
        "AssocBudgetCancellation",
        "AssocBudgetMonth",
        "AssocBuildingAttachment",
        "AssocCommitteeMember",
        "AssocLevyExclusion",
        "AssocReconciliation",
        "AssocReconciliationResolution",
        "AssocSharedPart",
        "AssocUnit",
        "Association",
        "Levy",
        "LevyAllocation",
        "LevyPayment",
        "LevyReopening",
        "LevyRun",
        "ParticipationQuota",
      ],
      "Real Estate sales is closed at go-live": [
        "Deal",
        "DealDocument",
        "DealEvent",
        "DoubleSaleHold",
        "Listing",
        "SalesBuildingAttachment",
        "SalesInventoryItem",
        "TitleChain",
        "TitleEvidence",
        "TitleLink",
      ],
    },
    notImported: {
      DocumentNumberCounter: "the app starts each counter from the highest number already issued",
    },
  },

  renames: {
    "UtilityCompany.companyId": "parentCompanyId",
    "UtilityCustomer.companyId": "parentCompanyId",
    "UtilityBill.companyId": "parentCompanyId",
  },

  derived: {
    "LeaseTenant.companyId": { via: "leaseId", take: "companyId" },
    "PayrollLine.companyId": { via: "payrollId", take: "companyId" },
    "SalaryStructureAllowance.companyId": { via: "salaryStructureId", take: "companyId" },
    "SalaryStructureDeduction.companyId": { via: "salaryStructureId", take: "companyId" },
    "UtilityCompanyIntegrationSettings.companyId": { via: "utilityCompanyId", take: "companyId" },
    "UtilityCompanyPdfSettings.companyId": { via: "utilityCompanyId", take: "companyId" },
    "UtilityCompanySmsSettings.companyId": { via: "utilityCompanyId", take: "companyId" },
    "UtilityCompanyWhatsAppSettings.companyId": { via: "utilityCompanyId", take: "companyId" },
  },

  filled: {
    "Building.addressId": "p0-step4-address-up.ts",
    "Building.propertyId": "p0-step3-property-up.ts",
    "Unit.propertyId": "p0-step3-property-up.ts",
    "Tenant.personId": "phase0-step5-person-up.ts",
    "Ownership.ownerShare": "phase0-step6-ownership-up.ts",
    "Ownership.personId": "phase0-step6-ownership-up.ts",
    "UnitFeeSettings.mandateId": "phase0-step8-mandate-up.ts",
    "SubscriptionPlan.currentVersion": "backfill-plan-versions.ts",
    "CompanyMembership.planVersionId": "backfill-plan-versions.ts",
    // Its default, false, is wrong for a cancelled bill.
    "UtilityBill.isVoided": "utility-bill-index-up.ts",
  },

  takesDefault: {
    "User.sessionVersion": "0: an imported login starts with no session ended; its first password change makes it 1",
    "User.failedSignIns": "0: an imported login has spent no sign-in try",
    "User.signInLockedUntil": "empty: an imported login is not locked",
    "User.appSecret": "empty: an imported login has no authenticator app; an administrator sets one up at the first sign-in",
    "User.appPendingSecret": "empty: an imported login is setting up no app",
    "User.appEnabledAt": "empty: an imported login has no authenticator app",
    "User.appLastStep": "empty: an imported login has used no app code",
    "User.appRecoveryCodes": "empty: an imported login has no recovery codes",
    "Account.bookRef": COMPANY_BOOK,
    "JournalEntry.bookRef": COMPANY_BOOK,
    "JournalLine.bookRef": COMPANY_BOOK,
    "JournalLine.fundRef": COMPANY_BOOK,
    "LedgerAccount.bookRef": COMPANY_BOOK,
    "CompanySettings.minimumLeaseLength": "one month; checked on new leases and renewals only",
    "Document.visibility": "empty means a public file, and every old upload is public",
    "FinancialPayment.fromHoldingDeposit": "no old payment came from a reservation",
    "Ownership.ownerShareParts": "empty for a sole owner, and step 6 allows only sole owners",
    "Ownership.residualShareHolder": "empty for a sole owner, and step 6 allows only sole owners",
    "SalaryAdvance.recoveredAmount": NOT_RECORDED,
    "SalaryAdvance.recoveredAt": NOT_RECORDED,
    "SalaryAdvance.recoveredByPayrollLineId": NOT_RECORDED,
    "SmsMessage.relatedEntityType": "empty keeps the message in every list, as it is now",
    "SubscriptionPlan.pricePerExtraBuilding": "no old plan charges for an extra building",
    "SubscriptionPlan.retiredAt": "no old plan was retired; isActive is copied",
    "UtilityBill.paidAmount": NOT_RECORDED,
    "UtilityBill.paidMethod": NOT_RECORDED,
    "UtilityBill.paidReference": NOT_RECORDED,
    "WaafiPayTransaction.refundClaimedAt": "empty: the old system did not mark a refund it was sending",
    "WaafiPayTransaction.outcomeUnknownAt": "empty: the old system ended an unanswered attempt by age",
    "PlatformWaafiPayTransaction.outcomeUnknownAt": "empty: the old system ended an unanswered attempt by age",
  },

  generated: [
    "AuditLog.userNameFolded",
    "Building.nameFolded",
    "Facility.nameFolded",
    "InventoryCategory.nameFolded",
    "InventoryItem.nameFolded",
    "Invoice.invoiceNumberFolded",
    "OwnerInvoice.invoiceNumberFolded",
    "PaymentMethod.nameFolded",
    "SaleProduct.nameFolded",
    "SaleProductCategory.nameFolded",
    "Supplier.nameFolded",
    "Unit.unitNumberFolded",
    "UnitType.nameFolded",
    "User.nameFolded",
    "UtilityCompany.nameFolded",
    "UtilityCustomer.houseNoFolded",
  ],

  typeChanges: {
    "Lease.discountType": "free text to an enum: a spelling the enum lacks is refused (bad-enum)",
  },

  idsByTarget: IDS_BY_TARGET,

  idsBySibling: {
    "JournalEntry.sourceId": { by: "sourceType", to: JOURNAL_SOURCES },
    // The import never writes this table: it must be empty (see `empty`). A payment is named here by the
    // reference its provider holds and not by its row's id. That reference is evidence on the payment's
    // own row and stays as it is there, so translating it here would part the two.
    "PostingFailure.sourceId": {
      by: "sourceType",
      to: {
        ...JOURNAL_SOURCES,
        ASSOC_LEVY_RUN: "LevyRun",
        ASSOC_RECONCILIATION: "AssocReconciliation",
        BOOKS_CATCH_UP: NEVER_WRITTEN, // always written empty
        LEASE: NO_ROW, // the lease's id and the period's first day, joined by a colon (RENT_PERIOD_PART_BILLED)
        LEVY_GATEWAY_PAYMENT: NO_ROW, // the provider's reference
        PM_BUILDING_ATTACHMENT: "PmBuildingAttachment",
        SCHEDULED_JOB: NO_ROW, // the job's name
        WAAFI_PAY_TRANSACTION: NO_ROW, // the transaction's referenceId
      },
    },
    "AccountTransaction.referenceId": {
      by: "referenceType",
      to: {
        OPENING_BALANCE: "Account",
        PAYMENT: "FinancialPayment",
        PAYMENT_DELETE: "FinancialPayment",
        PAYMENT_REFUND: "FinancialPayment",
        EXPENSE: "Expense",
        BANK_DEPOSIT: "BankDeposit",
        BANK_DEPOSIT_REVERSAL: "BankDeposit",
        PAYROLL_LINE: "PayrollLine",
        SALARY_ADVANCE: "SalaryAdvance",
        OWNER_TOP_UP: "OwnerLedgerTransaction",
        OWNER_PAYOUT: "OwnerLedgerTransaction",
        SECURITY_DEPOSIT_REFUND: "Lease",
        OWNER_INVOICE_PAYMENT: "OwnerInvoicePayment",
        OWNER_INVOICE_PAYMENT_CANCEL: "OwnerInvoicePayment",
        STOCK_IN: "StockBatch",
        SHOP_SALE: "PosSale",
        SHOP_SALE_VOID: "PosSale",
        SHOP_ACCOUNT_PAYMENT: "PosTenantPayment",
        MANUAL_JOURNAL: "JournalEntry",
        MANUAL_JOURNAL_REVERSAL: "JournalEntry",
        SUPPLIER_PAYMENT: "SupplierPayment",
        SUPPLIER_PAYMENT_CANCEL: "SupplierPayment",
        BULK_UTILITY_BILL_PAYMENT: "BulkUtilityBillPayment",
        BULK_UTILITY_BILL_PAYMENT_CANCEL: "BulkUtilityBillPayment",
        LEVY_PAYMENT: "LevyPayment",
        LEVY_PAYMENT_CANCEL: "LevyPayment",
        SALES_DEPOSIT: "Deal",
        SALES_DEPOSIT_REFUND: "Deal",
        SALES_DEPOSIT_CORRECTION: "Deal",
        HOLDING_DEPOSIT: "Reservation",
        HOLDING_DEPOSIT_REFUND: "Reservation",
      },
    },
    "OwnerLedgerTransaction.referenceId": {
      by: "referenceType",
      to: {
        FINANCIAL_PAYMENT: "FinancialPayment",
        FINANCIAL_PAYMENT_REFUND_KEPT: "FinancialPayment",
        DEPOSIT_SETTLEMENT: "Lease",
        EXPENSE: "Expense",
        SUPPLY_USAGE: "InventoryUsage",
        OWNER_INVOICE_PAYMENT: "OwnerInvoicePayment",
        OWNER_INVOICE_PAYMENT_CANCEL: "OwnerInvoicePayment",
        OWNER_TOP_UP: NEVER_WRITTEN,
        OWNER_PAYOUT: NEVER_WRITTEN,
        // The older names of the two above (scripts/migrate-owner-ledger-types.ts): no id either.
        MANUAL_DEPOSIT: NEVER_WRITTEN,
        MANUAL_WITHDRAWAL: NEVER_WRITTEN,
      },
    },
    "OutboundMessage.relatedId": {
      by: "relatedType",
      to: {
        MAINTENANCE_REQUEST: "MaintenanceRequest",
        LEASE: "Lease",
        INVOICE: "Invoice",
        PAYMENT: "FinancialPayment",
        UTILITY_BILL: "UtilityBill",
        UTILITY_UNIT_STATEMENT: "Unit",
        OWNER_INVOICE: "OwnerInvoice",
        OWNER_INVOICE_PAYMENT: "OwnerInvoicePayment",
        RESERVATION_LINK: "ReservationLink",
        ASSOC_ASSOCIATION: "Association",
        ScheduledDemoMessage: "ScheduledDemoMessage",
        tenant: "Tenant",
        // Older rows only. Rent payments became payments, and the app reads the id as one.
        RENT_PAYMENT: "FinancialPayment",
        RENT_SCHEDULE: "RentSchedule",
      },
      unknownIsCarried: "a client may send any text as the type",
    },
    "StockBatch.itemId": STOCK_ITEM,
    "StockAdjustment.itemId": STOCK_ITEM,
    "StockBatchDraw.itemId": STOCK_ITEM,
    "StockBatchDraw.sourceId": {
      by: "sourceType",
      to: {
        SUPPLY_USAGE: "InventoryUsage",
        SHOP_SALE_LINE: "PosSaleLineItem",
        SHOP_SALE_VOID: "PosSaleLineItem",
        STOCK_ADJUSTMENT: "StockAdjustment",
      },
    },
    "AlarmSeen.alarmId": {
      by: "source",
      to: { POSTING_FAILURE: "PostingFailure", PROCESS_FAULT: "AuditLog" },
    },
    // Some values are written for two tables, so both are named. A value that is not an id at all
    // ("unknown", "owner-invoices-2026-01") is carried unchanged.
    "AuditLog.entityId": {
      by: "entityType",
      to: {
        USER: "User",
        COMPANY: "Company",
        Company: "Company",
        BUILDING: "Building",
        UNIT: "Unit",
        UNIT_TYPE: "UnitType",
        UNIT_FEE_SETTINGS: "UnitFeeSettings",
        FACILITY: "Facility",
        OWNERSHIP: ["Ownership", "User"],
        OWNER_LEDGER: "OwnerLedgerTransaction",
        TENANT: "Tenant",
        LEASE: "Lease",
        LEASE_TENANT: "LeaseTenant",
        RENT_SCHEDULE: ["RentSchedule", "Lease"],
        INVOICE: ["Invoice", "OwnerInvoice"],
        PAYMENT: ["FinancialPayment", "OwnerInvoicePayment"],
        MAINTENANCE_REQUEST: "MaintenanceRequest",
        DOCUMENT: "Document",
        UTILITY_COMPANY: "UtilityCompany",
        PERSON: "Person",
        SUBSCRIPTION_PLAN: "SubscriptionPlan",
        COMPANY_MEMBERSHIP: "CompanyMembership",
        CompanyMembership: "CompanyMembership",
        COMPANY_OVERRIDE: "CompanyOverride",
        PlatformPayment: "PlatformPayment",
        BOOKS_SETTINGS: "BooksSettings",
        USER_MODULE_ACCESS: "UserModuleAccess",
        LEASE_TERMS: "CompanySettings",
        PLATFORM_EMAIL_TEMPLATE: "PlatformEmailTemplate",
        AUDIT_LOG: "AuditLog",
        RESERVATION: "Reservation",
        RESERVATION_LINK: "ReservationLink",
        PM_BUILDING_ATTACHMENT: "PmBuildingAttachment",
        ASSOCIATION: "Association",
        ASSOC_BUILDING_ATTACHMENT: "AssocBuildingAttachment",
        SALES_INVENTORY_ITEM: "SalesInventoryItem",
        SALES_LISTING: "Listing",
        SALES_BUILDING_ATTACHMENT: "SalesBuildingAttachment",
        PROCESS: NO_ROW, // a word for what went wrong
        SYSTEM_FEE: NO_ROW, // a real id, and neither schema has a table of system fees
        WaafiPayTransaction: NO_ROW, // the attempt's referenceId (settle with WaafiPay), not a row id
        PlatformWaafiPayTransaction: NO_ROW, // the platform attempt's referenceId (settled as not taken), not a row id
        CUSTOMER: NEVER_WRITTEN,
        BOOKING: NEVER_WRITTEN,
        FLIGHT: NEVER_WRITTEN,
        TICKET: NEVER_WRITTEN,
        PASSENGER: NEVER_WRITTEN,
        SEAT: NEVER_WRITTEN,
        BRANCH: NEVER_WRITTEN,
        FINANCIAL_RECORD: NEVER_WRITTEN,
        REPORT: NEVER_WRITTEN,
      },
    },
  },

  notIds: {
    "Person.nationalId": "a national identity number",
    "Tenant.nationalId": "a national identity number",
    "CompanyPdfSettings.pdfTaxId": "a tax number printed on documents",
    "UtilityCompanyPdfSettings.pdfTaxId": "a tax number printed on documents",
    "CompanySmsSettings.senderId": "the sender name an SMS shows",
    "UtilityCompanySmsSettings.senderId": "the sender name an SMS shows",
    "PlatformIntegrationSettings.smsSenderId": "the sender name an SMS shows",
    "SmsMessage.senderId": "the sender name an SMS shows",
    "SmsMessage.providerMessageId": PROVIDER,
    "OutboundMessage.providerMessageId": PROVIDER,
    "CompanyWaafiPaySettings.apiUserId": "the payment provider's account id",
    "PlatformIntegrationSettings.apiUserId": "the payment provider's account id",
    "PlatformWaafiPayTransaction.waafiRequestId": PROVIDER,
    "WaafiPayTransaction.waafiRequestId": PROVIDER,
    "CompanyWhatsAppSettings.businessAccountId": "a WhatsApp account id",
    "CompanyWhatsAppSettings.phoneNumberId": "a WhatsApp account id",
    "UtilityCompanyWhatsAppSettings.businessAccountId": "a WhatsApp account id",
    "UtilityCompanyWhatsAppSettings.phoneNumberId": "a WhatsApp account id",
    "PlatformIntegrationSettings.whatsappBusinessAccountId": "a WhatsApp account id",
    "PlatformIntegrationSettings.whatsappPhoneNumberId": "a WhatsApp account id",
    "PlatformIntegrationSettings.whatsappWebClientId": "a fixed WhatsApp session name",
    "EntitlementChange.paymentRef": "a payment reference typed by staff",
    "Levy.levyNumber": "a printed number",
    "LevyPayment.receiptNumber": "a printed number",
    "LedgerAccount.systemKey": "the name of a built-in account",
    "StockBatchDraw.sourceType": "decides what sourceId names",
    "SubscriptionFeatureDefinition.featureKey": "a catalogue key",
  },

  unsettled: {
    "Notification.relatedEntityId": "no code creates a Notification",
    "NotificationDelivery.notificationId": "the one writer of the table leaves it out",
  },

  idsInside: {
    "LedgerAccount.uniqueKey": "`<company>:<key>`, `<company>:cash:<account>` or a category's id",
    "LedgerAccount.bookRef": "`assoc:<association>`",
    "Account.bookRef": "`assoc:<association>`",
    "JournalEntry.bookRef": "`assoc:<association>`",
    "JournalEntry.postingKey": "`<company>:<type>:<source>`, and the entry's id once reversed",
    "JournalLine.bookRef": "`assoc:<association>`",
    "JournalLine.fundRef": "`assoc:<association>:fund`",
    "AssocReconciliation.bookRef": "`assoc:<association>`",
    "DocumentNumberCounter.period": "an association's counter holds its id",
    "NotificationDelivery.dedupeKey":
      "the record and recipient; read so a message is not sent twice",
    "OwnerInvoice.periodKey": "`<period>:cancelled:<invoice>` once cancelled",
    "BulkUtilityBill.periodKey": "`<period>:cancelled:<bill>` once cancelled",
    "CompanyWhatsAppSettings.webClientId": "`company_<company>`",
    "UtilityCompanyWhatsAppSettings.webClientId": "`utility_<utility company>`",
    "PmBuildingAttachment.openSlot": "the row's own id once it is closed",
    "PmBuildingOwner.openSlot": "the row's own id once it is closed",
    "SalesBuildingAttachment.openSlot": "the row's own id once it is closed",
    "AssocBuildingAttachment.openSlot": "the row's own id once it is closed",
    "AccountTransaction.description": "a transfer with no reference number is described by its id",
    "UnitEvent.sourceRef": "the whole value is the id of the Ownership, Lease or role row",
    "UnitEvent.summary": "the facts of the event name rows",
    "PayrollLine.allowanceBreakdown": "each element's `id` is an Allowance",
    "PayrollLine.deductionBreakdown": "each element's `id` is a Deduction",
    "Payslip.allowanceBreakdown": "each element's `id` is an Allowance",
    "Payslip.deductionBreakdown": "each element's `id` is a Deduction",
    "LevyRun.plannedLevies": "Unit and Person ids",
    "LevyRun.residualHistory": "Unit and Person ids",
    "LevyRun.unitAllocations": "Unit ids",
    "LevyRun.exclusions": "Unit, User and exclusion ids",
    "DealEvent.facts": "ledger, account and hold ids",
    "DoubleSaleHold.matches": "Unit, title chain and Deal ids",
    "DoubleSaleHold.record": "the parties and chains of the hold",
    "ReservationEvent.facts": "ledger and account ids",
  },

  noIdsInside: {
    "UnitFeeSettings.additionalFees": "fee name, type and value",
    "ManagementMandate.closedFeeTerms": "fee types and values",
    "Invoice.rentPeriods": "dates, amounts, a kind and the full rent and discount billed under",
    "InvoiceReminder.channels": "channel names",
    "InvoiceReminder.channelResults": "channel, success and error text",
    "Building.amenities": "amenity names",
    "User.appRecoveryCodes": "hashes of recovery codes (an imported login has none)",
    "DoubleSaleHold.matchKinds": "match names",
    "AssocReconciliation.mismatches": "printed check lines",
    "AssocReconciliation.checks": "printed check lines",
  },

  evidence: {
    "AuditLog.oldData": "the record as it was",
    "AuditLog.newData": "the record as it was",
    "AuditLog.metadata": "the record as it was",
    "AuditLog.description": "the sentence as it was written; many name a record by its id",
    "WaafiPayTransaction.rawResponse": PROVIDER,
    "WaafiPayTransaction.referenceId": "the reference the provider holds",
    "WaafiPayWebhookEvent.eventId": "the reference the provider holds",
    "PlatformWaafiPayTransaction.rawResponse": PROVIDER,
    "PlatformWaafiPayTransaction.referenceId": "the reference the provider holds",
    "PlatformPayment.referenceId": "the reference that was sent to the provider",
    "FinancialPayment.gatewayReference": "the reference the provider holds",
    "SmsMessage.providerResponse": PROVIDER,
    "SmsMessage.dlrPayload": PROVIDER,
    "InvoiceReminder.messages": SENT_BODY,
    "OutboundMessage.body": SENT_BODY,
    "SmsMessage.body": SENT_BODY,
    "Notification.body": SENT_BODY,
    "Document.url": FILE_URL,
    "Company.logo": FILE_URL,
    "CompanyPdfSettings.pdfHeaderLogoUrl": FILE_URL,
    "UtilityCompanyPdfSettings.pdfHeaderLogoUrl": FILE_URL,
    "Building.imageUrl": FILE_URL,
    "Unit.imageUrl": FILE_URL,
    "Tenant.photoUrl": FILE_URL,
    "Person.photoUrl": FILE_URL,
  },

  secrets: [
    "AuditLog.newData",
    "AuditLog.oldData",
    "CompanySettings.emailPassword",
    "CompanySettings.resendApiKeyEncrypted",
    "CompanySmsSettings.apiPasswordEncrypted",
    "CompanySmsSettings.dlrWebhookSecret",
    "CompanyWaafiPaySettings.apiKeyEncrypted",
    "CompanyWaafiPaySettings.webhookSecret",
    "CompanyWaafiPaySettings.webhookSigningSecretEncrypted",
    "CompanyWhatsAppSettings.accessTokenEncrypted",
    "CompanyWhatsAppSettings.webhookVerifyToken",
    "PlatformIntegrationSettings.apiKeyEncrypted",
    "PlatformIntegrationSettings.resendApiKeyEncrypted",
    "PlatformIntegrationSettings.smsApiPasswordEncrypted",
    "PlatformIntegrationSettings.smtpPasswordEncrypted",
    "PlatformIntegrationSettings.webhookSecret",
    "PlatformIntegrationSettings.webhookSigningSecretEncrypted",
    "PlatformIntegrationSettings.whatsappAccessTokenEncrypted",
    "PlatformIntegrationSettings.whatsappWebhookVerifyToken",
    "ReservationLink.tokenHash",
    "User.appPendingSecret",
    "User.appSecret",
    "User.password",
    "UserInvitation.tokenHash",
    "UtilityCompanyIntegrationSettings.emailPassword",
    "UtilityCompanyIntegrationSettings.resendApiKeyEncrypted",
    "UtilityCompanySmsSettings.apiPasswordEncrypted",
    "UtilityCompanySmsSettings.dlrWebhookSecret",
    "UtilityCompanyWhatsAppSettings.accessTokenEncrypted",
    "UtilityCompanyWhatsAppSettings.webhookVerifyToken",
  ],

  deferred: {
    "Company.currentMembershipId": "CompanyMembership requires its Company",
    "AccountTransaction.referenceId":
      "sales, stock batches and payments point back at their transaction",
    "OwnerLedgerTransaction.referenceId":
      "supply usages and owner invoice payments point back at their ledger row",
  },

  withheldLiveFields: 1,
};
