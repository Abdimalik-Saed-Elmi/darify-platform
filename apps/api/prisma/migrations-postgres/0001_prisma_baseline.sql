-- CreateEnum
CREATE TYPE "UtilityType" AS ENUM ('ELECTRICITY', 'WASTE', 'WATER');

-- CreateEnum
CREATE TYPE "UtilityBillPaidMethod" AS ENUM ('BANK', 'CASH', 'MOBILE');

-- CreateEnum
CREATE TYPE "UtilityBillStatus" AS ENUM ('CANCELLED', 'DRAFT', 'PAID', 'SENT');

-- CreateEnum
CREATE TYPE "BuildingKind" AS ENUM ('COMMERCIAL', 'MIXED_USE', 'RESIDENTIAL');

-- CreateEnum
CREATE TYPE "UnitStatus" AS ENUM ('AVAILABLE', 'MAINTENANCE', 'OCCUPIED');

-- CreateEnum
CREATE TYPE "OccupancyType" AS ENUM ('OWNER_OCCUPIED', 'RENTAL', 'VACANT');

-- CreateEnum
CREATE TYPE "LeaseOccupantType" AS ENUM ('OWNER', 'TENANT');

-- CreateEnum
CREATE TYPE "FeeAmountType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "OwnerLedgerType" AS ENUM ('DAMAGE_DEDUCTION', 'DEPOSIT', 'OTHER_FEE', 'OWNER_CHARGE', 'OWNER_INVOICE_PAYMENT', 'OWNER_PAYOUT', 'OWNER_TOP_UP', 'RENT_INCOME', 'SERVICE_FEE', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('CANCELLED', 'COMPLETED', 'IN_PROGRESS', 'OPEN');

-- CreateEnum
CREATE TYPE "MaintenancePriority" AS ENUM ('HIGH', 'LOW', 'MEDIUM', 'URGENT');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('GENERAL', 'LEASE_EXPIRED', 'LEASE_EXPIRING', 'MAINTENANCE', 'MAINTENANCE_ASSIGNED', 'MAINTENANCE_CREATED', 'MAINTENANCE_IDLE', 'MAINTENANCE_STATUS_CHANGED', 'OPERATIONAL_ALERT', 'RENT_DUE_REMINDER', 'RENT_OVERDUE', 'RENT_PAYMENT_RECEIVED', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'IN_APP', 'PUSH', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('FAILED', 'QUEUED', 'SENT', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SmsOutboundStatus" AS ENUM ('DELIVERED', 'FAILED', 'PENDING', 'SENT');

-- CreateEnum
CREATE TYPE "SmsRecipientScope" AS ENUM ('ALL_TENANTS', 'BUILDING_TENANTS', 'MANUAL', 'OWNERS', 'SELECTED_USERS', 'STAFF');

-- CreateEnum
CREATE TYPE "SmsMessageSource" AS ENUM ('AUTOMATION', 'BULK', 'MANUAL_NOTIFICATION');

-- CreateEnum
CREATE TYPE "OutboundMessageChannel" AS ENUM ('EMAIL', 'SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "OutboundMessageStatus" AS ENUM ('FAILED', 'PENDING', 'PROCESSING', 'SENT');

-- CreateEnum
CREATE TYPE "LeaseStatus" AS ENUM ('ACTIVE', 'CANCELLED', 'EXPIRED', 'PENDING', 'RENEWED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "PaymentFrequency" AS ENUM ('ANNUALLY', 'CUSTOM', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUALLY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "BillingPeriodStandard" AS ENUM ('CALENDAR', 'LEASE_MONTHS');

-- CreateEnum
CREATE TYPE "RentScheduleStatus" AS ENUM ('OVERDUE', 'PAID', 'PARTIALLY_PAID', 'PENDING', 'WAIVED');

-- CreateEnum
CREATE TYPE "LeaseTenantRole" AS ENUM ('CO_TENANT', 'GUARANTOR', 'OCCUPANT', 'PRIMARY');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('MANAGER');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'GLOBAL_ADMIN', 'MANAGER', 'PROPERTY_OWNER', 'TENANT', 'UTILITY_ADMIN');

-- CreateEnum
CREATE TYPE "MandateOrigin" AS ENUM ('BACKFILL', 'BACKFILL_ASSUMED', 'RECORDED');

-- CreateEnum
CREATE TYPE "PlatformEmailTemplateType" AS ENUM ('CREDENTIALS', 'WELCOME');

-- CreateEnum
CREATE TYPE "UnitEventType" AS ENUM ('CORRECTION', 'DOUBLE_SALE_HOLD_RAISED', 'DOUBLE_SALE_HOLD_RESOLVED', 'LEASED', 'LEASE_RENEWED', 'LEASE_TERMINATED', 'OWNERSHIP_BEGAN', 'OWNERSHIP_ENDED', 'ROLE_ATTACHED', 'ROLE_DETACHED', 'TITLE_EVIDENCE_RECORDED');

-- CreateEnum
CREATE TYPE "UnitEventOrigin" AS ENUM ('BACKFILL', 'RECORDED');

-- CreateEnum
CREATE TYPE "PersonKind" AS ENUM ('INDIVIDUAL', 'ORGANISATION');

-- CreateEnum
CREATE TYPE "PersonOrigin" AS ENUM ('BACKFILL_COMPANY', 'BACKFILL_OWNER_USER', 'BACKFILL_TENANT', 'RECORDED');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'BANK', 'CASH', 'EXPENSE', 'INCOME', 'LIABILITY', 'MOBILE_MONEY');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('CANCELLED', 'OVERDUE', 'PAID', 'PARTIALLY_PAID', 'PENDING');

-- CreateEnum
CREATE TYPE "FinancialPaymentStatus" AS ENUM ('PAID', 'PARTIAL', 'REFUNDED');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('FIXED', 'NONE', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "AccountTransactionType" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "OwnerInvoicePaymentSource" AS ENUM ('ACCOUNT', 'OWNER_BALANCE');

-- CreateEnum
CREATE TYPE "HrmAmountType" AS ENUM ('FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- CreateEnum
CREATE TYPE "SalaryAdvanceRepaymentType" AS ENUM ('LUMP_SUM');

-- CreateEnum
CREATE TYPE "SalaryAdvanceStatus" AS ENUM ('APPROVED', 'CANCELLED', 'PAID', 'PENDING', 'REPAID');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('CANCELLED', 'DRAFT', 'PAID', 'PROCESSED');

-- CreateEnum
CREATE TYPE "PayrollLineStatus" AS ENUM ('DRAFT', 'PAID', 'PROCESSED');

-- CreateEnum
CREATE TYPE "SubscriptionFeatureValueType" AS ENUM ('BOOLEAN', 'CURRENCY', 'NUMBER', 'TEXT', 'UNLIMITED');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'CANCELLED', 'EXPIRED', 'EXPIRING_SOON');

-- CreateEnum
CREATE TYPE "PlatformPaymentType" AS ENUM ('ADD_ON', 'ONE_TIME', 'SETUP', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "PlatformPaymentStatus" AS ENUM ('CANCELLED', 'FAILED', 'PAID', 'PENDING');

-- CreateEnum
CREATE TYPE "PlatformPaymentMethod" AS ENUM ('MANUAL', 'OTHER', 'WAAFIPAY');

-- CreateEnum
CREATE TYPE "PromoDiscountType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "PromoScope" AS ENUM ('ALL', 'COMPANY_LIST');

-- CreateEnum
CREATE TYPE "WaafiPayEnvironment" AS ENUM ('PRODUCTION', 'SANDBOX');

-- CreateEnum
CREATE TYPE "WaafiPayTransactionStatus" AS ENUM ('AMOUNT_REFUSED', 'CANCELLED', 'COMPLETED', 'FAILED', 'PENDING', 'PROCESSING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "EmailTemplateType" AS ENUM ('INVOICE', 'OTHER', 'RECEIPT');

-- CreateEnum
CREATE TYPE "StockItemKind" AS ENUM ('SHOP_PRODUCT', 'SUPPLY');

-- CreateEnum
CREATE TYPE "StockBatchSource" AS ENUM ('OPENING', 'STOCK_IN');

-- CreateEnum
CREATE TYPE "SupplierBillStatus" AS ENUM ('CANCELLED', 'PAID', 'PART_PAID', 'UNPAID');

-- CreateEnum
CREATE TYPE "StockAdjustmentKind" AS ENUM ('COST_WRITE_DOWN', 'QUANTITY_LOSS');

-- CreateEnum
CREATE TYPE "StockAdjustmentReason" AS ENUM ('DAMAGED', 'EXPIRED', 'MISSING', 'OTHER');

-- CreateEnum
CREATE TYPE "PosSalePaymentStatus" AS ENUM ('CUSTOMER_ACCOUNT', 'PAID', 'PARTIAL_PAID');

-- CreateEnum
CREATE TYPE "PosSaleStatus" AS ENUM ('COMPLETED', 'VOIDED');

-- CreateEnum
CREATE TYPE "LedgerAccountKind" AS ENUM ('ASSET', 'EQUITY', 'EXPENSE', 'LIABILITY', 'REVENUE');

-- CreateEnum
CREATE TYPE "BulkUtilityBillStatus" AS ENUM ('CANCELLED', 'PAID', 'PART_PAID', 'UNPAID');

-- CreateEnum
CREATE TYPE "ListingState" AS ENUM ('DRAFT', 'LISTED', 'SOLD', 'UNDER_OFFER', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "PeriodApportionment" AS ENUM ('PRO_RATA', 'WHOLE_PERIOD');

-- CreateEnum
CREATE TYPE "SalesDealState" AS ENUM ('CLOSED', 'CLOSING', 'FALLEN_THROUGH', 'FORFEITED', 'LISTED', 'OFFER', 'RESERVATION', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "LevyPaymentStatus" AS ENUM ('CANCELLED', 'PAID');

-- CreateEnum
CREATE TYPE "TitleDatePrecision" AS ENUM ('DAY', 'MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "TitleAcquisition" AS ENUM ('ALLOCATION', 'GIFT', 'INHERITANCE', 'OTHER', 'PURCHASE');

-- CreateEnum
CREATE TYPE "TitleEvidenceKind" AS ENUM ('COORDINATE_SURVEY', 'ELDERS_APPROVAL', 'IDENTITY_DOCUMENT', 'MUNICIPAL_APPROVAL', 'OTHER', 'SALE_DEED', 'TAX_RECEIPT', 'WITNESS');

-- CreateEnum
CREATE TYPE "DoubleSaleHoldStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "DoubleSaleResolution" AS ENUM ('CLEARED', 'UPHELD');

-- CreateEnum
CREATE TYPE "EntitlementSource" AS ENUM ('add_on', 'grandfathered', 'manual_override', 'plan', 'trial');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('active', 'archived', 'past_due', 'read_only', 'suspended', 'trial');

-- CreateEnum
CREATE TYPE "PmReservationState" AS ENUM ('CONVERTED', 'FORFEITED', 'HELD', 'REFUNDED');

-- CreateEnum
CREATE TYPE "SalesSellMode" AS ENUM ('UNIT_BY_UNIT', 'WHOLE');

-- CreateEnum
CREATE TYPE "SalesCapacity" AS ENUM ('AGENT', 'PRINCIPAL');

-- CreateEnum
CREATE TYPE "BuildingOwnerOrigin" AS ENUM ('NOT_ASKED', 'RECORDED');

-- CreateEnum
CREATE TYPE "AssocVotingRule" AS ENUM ('BY_QUOTA', 'ONE_PER_UNIT');

-- CreateEnum
CREATE TYPE "AssocSharedPartKind" AS ENUM ('GENERATOR', 'GROUNDS', 'GUARD_HOUSE', 'LIFT', 'OTHER', 'ROOF', 'STAIRS', 'WATER_PUMP');

-- CreateEnum
CREATE TYPE "AssocCommitteeOffice" AS ENUM ('CHAIR', 'MEMBER', 'SECRETARY', 'TREASURER');

-- CreateEnum
CREATE TYPE "CompanyOverrideKind" AS ENUM ('discount_amount', 'discount_percent', 'extra_buildings');

-- CreateTable
CREATE TABLE "company" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "tax_number" TEXT,
    "registration_number" TEXT,
    "domain" TEXT,
    "currency" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "max_buildings" INTEGER NOT NULL DEFAULT 5,
    "current_plan_id" TEXT,
    "current_membership_id" TEXT,
    "primary_color" TEXT DEFAULT '#000000',
    "secondary_color" TEXT DEFAULT '#FFFFFF',
    "logo" TEXT,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "type" "UtilityType" NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "contact_person" TEXT,
    "rate_per_unit" DOUBLE PRECISION,
    "fixed_amount" DOUBLE PRECISION,
    "unit_label" TEXT NOT NULL DEFAULT 'KW',
    "payment_instructions" TEXT,
    "is_own_company_utility" BOOLEAN NOT NULL DEFAULT false,
    "buying_rate" DOUBLE PRECISION,
    "supplier_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_customer" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "house_no" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "area" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "unit_id" TEXT,
    "building_id" TEXT,

    CONSTRAINT "utility_customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_bill" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "bill_number" TEXT NOT NULL,
    "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "billing_period_start" TIMESTAMP(3),
    "billing_period_end" TIMESTAMP(3),
    "previous_reading" DOUBLE PRECISION NOT NULL,
    "current_reading" DOUBLE PRECISION NOT NULL,
    "units_used" DOUBLE PRECISION NOT NULL,
    "rate_per_unit" DOUBLE PRECISION NOT NULL,
    "unit_label" TEXT NOT NULL,
    "usage_cost" DOUBLE PRECISION NOT NULL,
    "previous_balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "status" "UtilityBillStatus" NOT NULL DEFAULT 'DRAFT',
    "due_date" TIMESTAMP(3),
    "notes" TEXT,
    "sent_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "paid_amount" DOUBLE PRECISION,
    "paid_method" "UtilityBillPaidMethod",
    "paid_reference" TEXT,
    "is_voided" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "utility_customer_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "company_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "created_by_id" TEXT,

    CONSTRAINT "utility_bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "maintenance_alerts_enabled" BOOLEAN NOT NULL DEFAULT true,
    "general_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
    "automation_enabled" BOOLEAN NOT NULL DEFAULT true,
    "rent_reminder_days" INTEGER[] DEFAULT ARRAY[7, 3, 1]::INTEGER[],
    "lease_expiry_reminder_days" INTEGER[] DEFAULT ARRAY[60, 30, 7]::INTEGER[],
    "maintenance_idle_hours" INTEGER NOT NULL DEFAULT 48,
    "email_channel_enabled" BOOLEAN NOT NULL DEFAULT false,
    "sms_channel_enabled" BOOLEAN NOT NULL DEFAULT false,
    "realtime_push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "auto_invoice_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_invoice_day_of_month" INTEGER NOT NULL DEFAULT 1,
    "auto_invoice_hour" INTEGER NOT NULL DEFAULT 2,
    "auto_invoice_last_run_at" TIMESTAMP(3),
    "billing_period_standard" "BillingPeriodStandard" NOT NULL DEFAULT 'LEASE_MONTHS',
    "invoice_due_day" INTEGER DEFAULT 5,
    "minimum_lease_length" INTEGER NOT NULL DEFAULT 1,
    "email_address" TEXT,
    "email_password" TEXT,
    "smtp_host" TEXT,
    "smtp_port" INTEGER DEFAULT 587,
    "smtp_username" TEXT,
    "smtp_use_tls" BOOLEAN NOT NULL DEFAULT true,
    "from_name" TEXT,
    "resend_api_key_encrypted" TEXT,
    "email_last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_pdf_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "pdf_brand_color" TEXT DEFAULT '#2563eb',
    "pdf_accent_color" TEXT DEFAULT '#7c3aed',
    "pdf_header_logo_url" TEXT,
    "pdf_logo_width" INTEGER NOT NULL DEFAULT 56,
    "pdf_logo_height" INTEGER NOT NULL DEFAULT 56,
    "pdf_subtitle" TEXT,
    "pdf_show_subtitle" BOOLEAN NOT NULL DEFAULT true,
    "pdf_company_name" TEXT,
    "pdf_contact_phone" TEXT,
    "pdf_contact_phone_alt" TEXT,
    "pdf_contact_email" TEXT,
    "pdf_contact_address" TEXT,
    "pdf_website" TEXT,
    "pdf_tax_id" TEXT,
    "pdf_footer_text" TEXT,
    "pdf_bank_details" TEXT,
    "pdf_show_logo" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_qr_code" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_bank_details" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_footer_contact" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_tax_id" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_website" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_paid_stamp" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "company_pdf_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company_pdf_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "pdf_brand_color" TEXT DEFAULT '#2563eb',
    "pdf_accent_color" TEXT DEFAULT '#7c3aed',
    "pdf_header_logo_url" TEXT,
    "pdf_logo_width" INTEGER NOT NULL DEFAULT 56,
    "pdf_logo_height" INTEGER NOT NULL DEFAULT 56,
    "pdf_subtitle" TEXT,
    "pdf_show_subtitle" BOOLEAN NOT NULL DEFAULT true,
    "pdf_company_name" TEXT,
    "pdf_contact_phone" TEXT,
    "pdf_contact_phone_alt" TEXT,
    "pdf_contact_email" TEXT,
    "pdf_contact_address" TEXT,
    "pdf_website" TEXT,
    "pdf_tax_id" TEXT,
    "pdf_footer_text" TEXT,
    "pdf_bank_details" TEXT,
    "pdf_show_logo" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_qr_code" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_bank_details" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_footer_contact" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_tax_id" BOOLEAN NOT NULL DEFAULT false,
    "pdf_show_website" BOOLEAN NOT NULL DEFAULT true,
    "pdf_show_paid_stamp" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_pdf_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_rental_profiles" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "unit_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "monthly_rent" DOUBLE PRECISION,
    "daily_rent" DOUBLE PRECISION,
    "weekly_rent" DOUBLE PRECISION,
    "bi_annual_rent" DOUBLE PRECISION,
    "annual_rent" DOUBLE PRECISION,
    "status" "UnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "service_charge_override" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_rental_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "phone" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "last_login" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT,
    "utility_company_id" TEXT,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_properties" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "core_properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_addresses" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "locality" TEXT,
    "line" TEXT,
    "street" TEXT,
    "city" TEXT,
    "state" TEXT,
    "postal_code" TEXT,
    "country" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "coordinate_accuracy_m" DOUBLE PRECISION,
    "coordinate_decimals" INTEGER,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "core_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "building" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "building_kind" "BuildingKind" NOT NULL DEFAULT 'MIXED_USE',
    "location" TEXT,
    "address" TEXT,
    "street_address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "postal_code" TEXT,
    "country" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "image_url" TEXT,
    "floors" INTEGER,
    "total_units" INTEGER,
    "year_built" INTEGER,
    "year_renovated" INTEGER,
    "parking_spaces" INTEGER,
    "property_manager" TEXT,
    "manager_phone" TEXT,
    "manager_email" TEXT,
    "notes" TEXT,
    "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_head_office" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "property_id" TEXT,
    "address_id" TEXT,

    CONSTRAINT "building_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_assignment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "role" "StaffRole" NOT NULL DEFAULT 'MANAGER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,

    CONSTRAINT "staff_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_type" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "rooms" INTEGER,
    "bathrooms" INTEGER,
    "laundry_rooms" INTEGER,
    "kitchens" INTEGER,
    "unit_size_sm" DOUBLE PRECISION,
    "service_charge_rate" DOUBLE PRECISION,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "unit_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "unit_number" TEXT NOT NULL,
    "floor_number" INTEGER NOT NULL,
    "unit_type" TEXT NOT NULL DEFAULT '2+1',
    "size_sqm" DOUBLE PRECISION,
    "size_sqft" DOUBLE PRECISION,
    "rooms" INTEGER,
    "bathrooms" INTEGER,
    "laundry_rooms" INTEGER,
    "kitchens" INTEGER,
    "image_url" TEXT,
    "monthly_rent" DOUBLE PRECISION,
    "daily_rent" DOUBLE PRECISION,
    "weekly_rent" DOUBLE PRECISION,
    "bi_annual_rent" DOUBLE PRECISION,
    "annual_rent" DOUBLE PRECISION,
    "status" "UnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "usage_purpose" TEXT,
    "electricity_meter_serial" TEXT,
    "water_meter_serial" TEXT,
    "service_charge_override" DOUBLE PRECISION,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT,
    "property_id" TEXT,
    "facility_id" TEXT,
    "unit_type_id" TEXT,

    CONSTRAINT "unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ownership" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "occupancy_type" "OccupancyType" NOT NULL DEFAULT 'VACANT',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_share" INTEGER,
    "person_id" TEXT,
    "residual_share_holder" TEXT,
    "owner_share_parts" INTEGER,

    CONSTRAINT "ownership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_fee_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "service_fee_type" "FeeAmountType" NOT NULL DEFAULT 'PERCENTAGE',
    "service_fee_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "additional_fees" JSONB NOT NULL DEFAULT '[]',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "mandate_id" TEXT,

    CONSTRAINT "unit_fee_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_management_mandates" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "ownership_id" TEXT,
    "representative_owner_user_id" TEXT,
    "representative_person_id" TEXT,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "origin" "MandateOrigin" NOT NULL DEFAULT 'RECORDED',
    "closed_fee_terms" JSONB,
    "fees_are_assumed" BOOLEAN NOT NULL DEFAULT false,
    "period_apportionment" "PeriodApportionment" NOT NULL DEFAULT 'WHOLE_PERIOD',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_management_mandates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_ledger_transaction" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "type" "OwnerLedgerType" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "running_balance" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "fee_name" TEXT,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "recorded_by_id" TEXT,

    CONSTRAINT "owner_ledger_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facility" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "facility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_request" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'OPEN',
    "priority" "MaintenancePriority" NOT NULL DEFAULT 'MEDIUM',
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scheduled_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "reported_by_id" TEXT NOT NULL,
    "assigned_to_id" TEXT,

    CONSTRAINT "maintenance_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL DEFAULT 'GENERAL',
    "read_at" TIMESTAMP(3),
    "related_entity_type" TEXT,
    "related_entity_id" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT,
    "notification_id" TEXT,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "error" TEXT,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_sms_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "username" TEXT NOT NULL,
    "api_password_encrypted" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "dlr_webhook_secret" TEXT,
    "last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "company_sms_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_whats_app_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "connection_mode" TEXT NOT NULL DEFAULT 'web',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "phone_number_id" TEXT,
    "business_account_id" TEXT,
    "access_token_encrypted" TEXT,
    "webhook_verify_token" TEXT,
    "web_status" TEXT NOT NULL DEFAULT 'disconnected',
    "linked_phone" TEXT,
    "linked_push_name" TEXT,
    "web_client_id" TEXT,
    "last_connected_at" TIMESTAMP(3),
    "last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "company_whats_app_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company_sms_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "username" TEXT NOT NULL,
    "api_password_encrypted" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "dlr_webhook_secret" TEXT,
    "last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_sms_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company_whats_app_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "connection_mode" TEXT NOT NULL DEFAULT 'web',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "phone_number_id" TEXT,
    "business_account_id" TEXT,
    "access_token_encrypted" TEXT,
    "webhook_verify_token" TEXT,
    "web_status" TEXT NOT NULL DEFAULT 'disconnected',
    "linked_phone" TEXT,
    "linked_push_name" TEXT,
    "web_client_id" TEXT,
    "last_connected_at" TIMESTAMP(3),
    "last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_whats_app_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company_integration_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "email_address" TEXT,
    "email_password" TEXT,
    "smtp_host" TEXT,
    "smtp_port" INTEGER DEFAULT 587,
    "smtp_username" TEXT,
    "smtp_use_tls" BOOLEAN NOT NULL DEFAULT true,
    "from_name" TEXT,
    "resend_api_key_encrypted" TEXT,
    "email_last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_integration_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_integration_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "smtp_host" TEXT,
    "smtp_port" INTEGER DEFAULT 587,
    "smtp_username" TEXT,
    "smtp_password_encrypted" TEXT,
    "smtp_use_tls" BOOLEAN NOT NULL DEFAULT true,
    "from_email" TEXT,
    "from_name" TEXT,
    "resend_api_key_encrypted" TEXT,
    "email_last_verified_at" TIMESTAMP(3),
    "sms_username" TEXT,
    "sms_api_password_encrypted" TEXT,
    "sms_sender_id" TEXT,
    "sms_last_verified_at" TIMESTAMP(3),
    "whatsapp_connection_mode" TEXT NOT NULL DEFAULT 'web',
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_phone_number_id" TEXT,
    "whatsapp_business_account_id" TEXT,
    "whatsapp_access_token_encrypted" TEXT,
    "whatsapp_webhook_verify_token" TEXT,
    "whatsapp_web_status" TEXT NOT NULL DEFAULT 'disconnected',
    "whatsapp_linked_phone" TEXT,
    "whatsapp_linked_push_name" TEXT,
    "whatsapp_web_client_id" TEXT,
    "whatsapp_last_connected_at" TIMESTAMP(3),
    "whatsapp_last_verified_at" TIMESTAMP(3),
    "waafi_enabled" BOOLEAN NOT NULL DEFAULT false,
    "merchant_uid" TEXT,
    "api_user_id" TEXT,
    "api_key_encrypted" TEXT,
    "environment" "WaafiPayEnvironment" NOT NULL DEFAULT 'SANDBOX',
    "api_url" TEXT,
    "webhook_secret" TEXT,
    "webhook_signing_secret_encrypted" TEXT,
    "waafi_last_verified_at" TIMESTAMP(3),
    "auto_disable_on_expiry" BOOLEAN NOT NULL DEFAULT false,
    "expiring_soon_days" INTEGER NOT NULL DEFAULT 5,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_integration_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_email_templates" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "type" "PlatformEmailTemplateType" NOT NULL,
    "subject" TEXT NOT NULL,
    "html_body" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_batch" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "message_body" TEXT NOT NULL,
    "sender_id_snapshot" TEXT NOT NULL,
    "recipient_scope" "SmsRecipientScope" NOT NULL,
    "recipient_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "building_id" TEXT,

    CONSTRAINT "sms_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_message" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "to_phone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "status" "SmsOutboundStatus" NOT NULL DEFAULT 'PENDING',
    "provider_message_id" TEXT,
    "provider_response" JSONB,
    "failure_reason" TEXT,
    "dlr_payload" JSONB,
    "sent_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "SmsMessageSource",
    "notification_type" "NotificationType",
    "company_id" TEXT NOT NULL,
    "batch_id" TEXT,
    "building_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "user_id" TEXT,
    "notification_id" TEXT,
    "related_entity_type" TEXT,

    CONSTRAINT "sms_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbound_message" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "channel" "OutboundMessageChannel" NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" "OutboundMessageStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "related_type" TEXT,
    "related_id" TEXT,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "sent_by_id" TEXT,

    CONSTRAINT "outbound_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_demo_message" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "message" TEXT NOT NULL,
    "email_to" TEXT NOT NULL,
    "whatsapp_to" TEXT NOT NULL,
    "status" "OutboundMessageStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "sent_at" TIMESTAMP(3),

    CONSTRAINT "scheduled_demo_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "file_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "expiry_date" TIMESTAMP(3),
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_by_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT,
    "tenant_id" TEXT,
    "lease_id" TEXT,
    "unit_id" TEXT,
    "visibility" TEXT,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "display_name" TEXT,
    "title" TEXT,
    "gender" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "id_type" TEXT,
    "photo_url" TEXT,
    "emergency_contact_name" TEXT,
    "emergency_contact_phone" TEXT,
    "reference2_name" TEXT,
    "reference2_phone" TEXT,
    "occupation" TEXT,
    "employer" TEXT,
    "national_id" TEXT,
    "passport_number" TEXT,
    "nationality" TEXT,
    "date_of_birth" TIMESTAMP(3),
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT,
    "person_id" TEXT,

    CONSTRAINT "tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_unit_events" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "type" "UnitEventType" NOT NULL,
    "origin" "UnitEventOrigin" NOT NULL DEFAULT 'RECORDED',
    "occurred_on" TIMESTAMP(3) NOT NULL,
    "module" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "source_kind" TEXT NOT NULL,
    "source_ref" TEXT NOT NULL,
    "source_deleted" BOOLEAN NOT NULL DEFAULT false,
    "person_ids" TEXT[],
    "authorised_by_person_id" TEXT,
    "unit_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "core_unit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_persons" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "kind" "PersonKind" NOT NULL DEFAULT 'INDIVIDUAL',
    "origin" "PersonOrigin" NOT NULL,
    "is_company_self" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT,
    "title" TEXT,
    "gender" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "id_type" TEXT,
    "national_id" TEXT,
    "passport_number" TEXT,
    "nationality" TEXT,
    "date_of_birth" TIMESTAMP(3),
    "photo_url" TEXT,
    "email_needs_review" BOOLEAN NOT NULL DEFAULT false,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT,

    CONSTRAINT "core_persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "contract_number" TEXT,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "rent_amount" DOUBLE PRECISION NOT NULL,
    "payment_frequency" "PaymentFrequency" NOT NULL DEFAULT 'MONTHLY',
    "billing_period_months" INTEGER,
    "billing_day" INTEGER,
    "security_deposit" DOUBLE PRECISION,
    "currency" TEXT,
    "status" "LeaseStatus" NOT NULL DEFAULT 'PENDING',
    "occupant_type" "LeaseOccupantType" NOT NULL DEFAULT 'TENANT',
    "is_historical" BOOLEAN NOT NULL DEFAULT false,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "terms_and_conditions" TEXT,
    "additional_notes" TEXT,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "lease_period_months" INTEGER,
    "number_of_months" INTEGER,
    "discount_type" "DiscountType",
    "discount_amount" DOUBLE PRECISION,
    "terminated_at" TIMESTAMP(3),
    "termination_reason" TEXT,
    "move_out_date" TIMESTAMP(3),
    "termination_notes" TEXT,
    "deposit_deduction_cleaning" DOUBLE PRECISION,
    "deposit_deduction_damages" DOUBLE PRECISION,
    "deposit_deduction_unpaid_rent" DOUBLE PRECISION,
    "deposit_deduction_other" DOUBLE PRECISION,
    "deduction_notes" TEXT,
    "refund_status" TEXT,
    "refund_date" TIMESTAMP(3),
    "refund_amount" DOUBLE PRECISION,
    "forwarding_address" TEXT,
    "forwarding_phone" TEXT,
    "forwarding_email" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,

    CONSTRAINT "lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease_tenant" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "role" "LeaseTenantRole" NOT NULL DEFAULT 'PRIMARY',
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "lease_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "lease_tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rent_schedule" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "period_start_date" TIMESTAMP(3) NOT NULL,
    "period_end_date" TIMESTAMP(3) NOT NULL,
    "due_date" TIMESTAMP(3) NOT NULL,
    "expected_amount" DOUBLE PRECISION NOT NULL,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "RentScheduleStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "lease_id" TEXT NOT NULL,

    CONSTRAINT "rent_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_category" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "ledger_account_id" TEXT,

    CONSTRAINT "expense_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "title" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "description" TEXT,
    "expense_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT,
    "unit_id" TEXT,
    "is_owner_chargeable" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "maintenance_request_id" TEXT,
    "category_id" TEXT NOT NULL,
    "account_id" TEXT,
    "supplier_id" TEXT,

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "type" "AccountType" NOT NULL DEFAULT 'BANK',
    "balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "opening_balance" DOUBLE PRECISION,
    "opening_date" TIMESTAMP(3),
    "bank_name" TEXT,
    "account_number" TEXT,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "book_ref" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_method" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "payment_method_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "invoice_number" TEXT NOT NULL,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "rent_amount" DOUBLE PRECISION,
    "security_deposit_amount" DOUBLE PRECISION,
    "includes_security_deposit" BOOLEAN NOT NULL DEFAULT false,
    "is_utility_only" BOOLEAN DEFAULT false,
    "water_amount" DOUBLE PRECISION,
    "electricity_amount" DOUBLE PRECISION,
    "waste_amount" DOUBLE PRECISION,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balance" DOUBLE PRECISION NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "rent_period" "PaymentFrequency" NOT NULL DEFAULT 'MONTHLY',
    "due_date" TIMESTAMP(3) NOT NULL,
    "period_start_date" TIMESTAMP(3) NOT NULL,
    "period_end_date" TIMESTAMP(3) NOT NULL,
    "rent_periods" JSONB,
    "invoice_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "allow_waafi_pay" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "lease_id" TEXT,
    "building_id" TEXT,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_charge" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "type" "UtilityType" NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "previous_reading" DOUBLE PRECISION,
    "current_reading" DOUBLE PRECISION,
    "units_used" DOUBLE PRECISION,
    "rate_per_unit" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION NOT NULL,
    "reading_date" TIMESTAMP(3),
    "meter_serial" TEXT,
    "notes" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "lease_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "utility_company_id" TEXT,
    "created_by_id" TEXT,
    "invoice_id" TEXT,

    CONSTRAINT "utility_charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_reminder" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "channels" TEXT[],
    "channel_results" JSONB NOT NULL,
    "messages" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "sent_by_id" TEXT NOT NULL,

    CONSTRAINT "invoice_reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "billed_amount" DOUBLE PRECISION,
    "discount_type" "DiscountType" NOT NULL DEFAULT 'NONE',
    "discount_value" DOUBLE PRECISION,
    "allocated_rent" DOUBLE PRECISION,
    "allocated_deposit" DOUBLE PRECISION,
    "allocated_water" DOUBLE PRECISION,
    "allocated_electricity" DOUBLE PRECISION,
    "allocated_waste" DOUBLE PRECISION,
    "receipt_number" TEXT NOT NULL,
    "payment_month" TEXT NOT NULL,
    "payment_period" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "status" "FinancialPaymentStatus" NOT NULL DEFAULT 'PAID',
    "notes" TEXT,
    "gateway_reference" TEXT,
    "from_security_deposit" BOOLEAN DEFAULT false,
    "from_holding_deposit" BOOLEAN,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "invoice_id" TEXT,
    "tenant_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "lease_id" TEXT,
    "account_id" TEXT NOT NULL,
    "payment_method_id" TEXT NOT NULL,
    "recorded_by_id" TEXT,

    CONSTRAINT "financial_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_invoice" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "invoice_number" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "invoice_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMP(3) NOT NULL,
    "unit_count" INTEGER NOT NULL DEFAULT 0,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balance" DOUBLE PRECISION NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,

    CONSTRAINT "owner_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_invoice_line" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "unit_label" TEXT NOT NULL,
    "building_name" TEXT NOT NULL,
    "unit_type_id" TEXT,
    "unit_type_name" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL,
    "rate_source" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "owner_invoice_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "building_id" TEXT,

    CONSTRAINT "owner_invoice_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_invoice_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "source" "OwnerInvoicePaymentSource" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "invoice_balance_after" DOUBLE PRECISION NOT NULL,
    "owner_balance_after" DOUBLE PRECISION,
    "owner_ledger_transaction_id" TEXT,
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "owner_invoice_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "account_id" TEXT,
    "payment_method_id" TEXT,
    "recorded_by_id" TEXT,

    CONSTRAINT "owner_invoice_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_deposit" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "deposited_at" TIMESTAMP(3) NOT NULL,
    "reference_number" TEXT,
    "notes" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "from_account_id" TEXT,
    "to_account_id" TEXT NOT NULL,

    CONSTRAINT "bank_deposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_transaction" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "type" "AccountTransactionType" NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "description" TEXT,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,

    CONSTRAINT "account_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "designation" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "designation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allowance" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "type" "HrmAmountType" NOT NULL DEFAULT 'FIXED_AMOUNT',
    "amount" DOUBLE PRECISION NOT NULL,
    "is_taxable" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "allowance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deduction" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "type" "HrmAmountType" NOT NULL DEFAULT 'FIXED_AMOUNT',
    "amount" DOUBLE PRECISION NOT NULL,
    "is_taxable" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "deduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "employee_code" TEXT,
    "role" "UserRole" NOT NULL,
    "joining_date" TIMESTAMP(3),
    "date_of_birth" TIMESTAMP(3),
    "gender" "Gender",
    "address" TEXT,
    "emergency_contact_name" TEXT,
    "emergency_contact_phone" TEXT,
    "bank_name" TEXT,
    "bank_account_number" TEXT,
    "bank_account_name" TEXT,
    "login_enabled" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT,
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "designation_id" TEXT,
    "user_id" TEXT,

    CONSTRAINT "employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "basic_salary" DOUBLE PRECISION NOT NULL,
    "gross_salary" DOUBLE PRECISION NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,

    CONSTRAINT "salary_structure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_allowance" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "salary_structure_id" TEXT NOT NULL,
    "allowance_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "salary_structure_allowance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_deduction" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "salary_structure_id" TEXT NOT NULL,
    "deduction_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "salary_structure_deduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_advance" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "remaining_balance" DOUBLE PRECISION NOT NULL,
    "request_date" TIMESTAMP(3) NOT NULL,
    "recovered_at" TIMESTAMP(3),
    "recovered_amount" DOUBLE PRECISION,
    "recovered_by_payroll_line_id" TEXT,
    "repayment_type" "SalaryAdvanceRepaymentType" NOT NULL DEFAULT 'LUMP_SUM',
    "reason" TEXT,
    "status" "SalaryAdvanceStatus" NOT NULL DEFAULT 'PENDING',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,

    CONSTRAINT "salary_advance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "pay_date" TIMESTAMP(3) NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "payroll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_line" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "basic_salary" DOUBLE PRECISION NOT NULL,
    "gross_salary" DOUBLE PRECISION NOT NULL,
    "total_allowances" DOUBLE PRECISION NOT NULL,
    "total_deductions" DOUBLE PRECISION NOT NULL,
    "advance_deduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_salary" DOUBLE PRECISION NOT NULL,
    "status" "PayrollLineStatus" NOT NULL DEFAULT 'DRAFT',
    "paid_at" TIMESTAMP(3),
    "allowance_breakdown" JSONB,
    "deduction_breakdown" JSONB,
    "account_id" TEXT,
    "payroll_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "salary_structure_id" TEXT,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "payroll_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslip" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "basic_salary" DOUBLE PRECISION NOT NULL,
    "gross_salary" DOUBLE PRECISION NOT NULL,
    "total_allowances" DOUBLE PRECISION NOT NULL,
    "total_deductions" DOUBLE PRECISION NOT NULL,
    "advance_deduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_salary" DOUBLE PRECISION NOT NULL,
    "allowance_breakdown" JSONB,
    "deduction_breakdown" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "payroll_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "payroll_line_id" TEXT NOT NULL,

    CONSTRAINT "payslip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "monthly_price" DOUBLE PRECISION NOT NULL,
    "setup_price" DOUBLE PRECISION NOT NULL,
    "price_per_extra_building" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "max_buildings" INTEGER NOT NULL,
    "max_units" INTEGER NOT NULL DEFAULT -1,
    "max_staff_users" INTEGER NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "retired_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan_version" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "plan_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "monthly_price" DOUBLE PRECISION NOT NULL,
    "setup_price" DOUBLE PRECISION NOT NULL,
    "price_per_extra_building" DOUBLE PRECISION NOT NULL,
    "max_buildings" INTEGER NOT NULL,
    "max_staff_users" INTEGER NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_plan_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_override" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "kind" "CompanyOverrideKind" NOT NULL,
    "amount" DOUBLE PRECISION,
    "percent" DOUBLE PRECISION,
    "buildings" INTEGER,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "ends_on" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" TEXT,
    "revoked_reason" TEXT,

    CONSTRAINT "company_override_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_feature_definition" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "feature_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_feature_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan_feature" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "plan_id" TEXT NOT NULL,
    "feature_key" TEXT NOT NULL,
    "value_type" "SubscriptionFeatureValueType" NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plan_feature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_membership" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "plan_version_id" TEXT,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3) NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "type" "PlatformPaymentType" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "discount_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "promo_code_id" TEXT,
    "status" "PlatformPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "method" "PlatformPaymentMethod" NOT NULL DEFAULT 'MANUAL',
    "reference_id" TEXT,
    "membership_id" TEXT,
    "notes" TEXT,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "code" TEXT NOT NULL,
    "discount_type" "PromoDiscountType" NOT NULL,
    "discount_value" DOUBLE PRECISION NOT NULL,
    "scope" "PromoScope" NOT NULL DEFAULT 'ALL',
    "max_redemptions" INTEGER,
    "expires_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promo_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_usage" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "promo_code_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "discount_applied" DOUBLE PRECISION NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_code_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_waafipay_transactions" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "reference_id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "phone" TEXT NOT NULL,
    "status" "WaafiPayTransactionStatus" NOT NULL DEFAULT 'PENDING',
    "response_code" TEXT,
    "response_msg" TEXT,
    "waafi_request_id" TEXT,
    "raw_response" JSONB,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "payment_id" TEXT,

    CONSTRAINT "platform_waafipay_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "old_data" JSONB,
    "new_data" JSONB,
    "description" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT,
    "user_name" TEXT,
    "user_email" TEXT,
    "user_role" TEXT,
    "company_id" TEXT,
    "company_name" TEXT,
    "metadata" JSONB,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_waafipay_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "merchant_uid" TEXT NOT NULL,
    "api_user_id" TEXT NOT NULL,
    "api_key_encrypted" TEXT NOT NULL,
    "environment" "WaafiPayEnvironment" NOT NULL DEFAULT 'SANDBOX',
    "api_url" TEXT,
    "default_currency" TEXT NOT NULL DEFAULT 'USD',
    "default_account_id" TEXT,
    "webhook_secret" TEXT,
    "webhook_signing_secret_encrypted" TEXT,
    "last_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_user_id" TEXT,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "company_waafipay_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waafipay_transactions" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "reference_id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "phone" TEXT NOT NULL,
    "status" "WaafiPayTransactionStatus" NOT NULL DEFAULT 'PENDING',
    "response_code" TEXT,
    "response_msg" TEXT,
    "waafi_request_id" TEXT,
    "raw_response" JSONB,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "financial_payment_id" TEXT,
    "initiated_by_user_id" TEXT,

    CONSTRAINT "waafipay_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waafipay_webhook_events" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "event_id" TEXT NOT NULL,
    "company_id" TEXT,
    "event" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waafipay_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_templates" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "type" "EmailTemplateType" NOT NULL,
    "subject" TEXT NOT NULL,
    "html_body" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_category" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "inventory_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_item" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "quantity_on_hand" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minimum_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "location" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "base_unit_id" TEXT,
    "buying_unit_id" TEXT,
    "buying_unit_size" DOUBLE PRECISION,
    "stock_opened_at" TIMESTAMP(3),

    CONSTRAINT "inventory_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_stock_receipt" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "quantity_received" DOUBLE PRECISION NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "reference" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "stock_batch_id" TEXT,

    CONSTRAINT "inventory_stock_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_usage" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "quantity_used" DOUBLE PRECISION NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "reason" TEXT,
    "project_reference" TEXT,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "unit_cost" DOUBLE PRECISION,
    "batch_id" TEXT,
    "total_cost" DOUBLE PRECISION,
    "cost_missing" BOOLEAN DEFAULT false,
    "unit_id" TEXT,
    "charged_to_owner" BOOLEAN DEFAULT false,
    "owner_id" TEXT,
    "owner_ledger_transaction_id" TEXT,
    "maintenance_request_id" TEXT,

    CONSTRAINT "inventory_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_of_measure" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "unit_of_measure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_batch" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "item_kind" "StockItemKind" NOT NULL,
    "item_id" TEXT NOT NULL,
    "source" "StockBatchSource" NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,
    "quantity_received" DOUBLE PRECISION NOT NULL,
    "quantity_left" DOUBLE PRECISION NOT NULL,
    "cost_per_unit" DOUBLE PRECISION NOT NULL,
    "cost_missing" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMP(3),
    "reference" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "recorded_by_id" TEXT,
    "supplier_id" TEXT,
    "paid_from_account_id" TEXT,
    "cash_and_bank_transaction_id" TEXT,
    "total_cost" DOUBLE PRECISION,
    "entered_quantity" DOUBLE PRECISION,
    "entered_in_buying_unit" BOOLEAN,
    "entered_cost_per_unit" DOUBLE PRECISION,

    CONSTRAINT "stock_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_bill" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "bill_number" TEXT NOT NULL,
    "reference" TEXT,
    "description" TEXT NOT NULL,
    "bill_date" TIMESTAMP(3) NOT NULL,
    "due_date" TIMESTAMP(3),
    "total_amount" DOUBLE PRECISION NOT NULL,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balance" DOUBLE PRECISION NOT NULL,
    "status" "SupplierBillStatus" NOT NULL DEFAULT 'UNPAID',
    "notes" TEXT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "building_id" TEXT,
    "unit_id" TEXT,

    CONSTRAINT "supplier_bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "bill_balance_after" DOUBLE PRECISION,
    "cash_and_bank_transaction_id" TEXT,
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "recorded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "supplier_bill_id" TEXT,
    "account_id" TEXT NOT NULL,
    "payment_method_id" TEXT,

    CONSTRAINT "supplier_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_batch_draw" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "item_kind" "StockItemKind" NOT NULL,
    "item_id" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "cost_per_unit" DOUBLE PRECISION NOT NULL,
    "cost_missing" BOOLEAN NOT NULL DEFAULT false,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "drawn_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,

    CONSTRAINT "stock_batch_draw_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "item_kind" "StockItemKind" NOT NULL,
    "item_id" TEXT NOT NULL,
    "kind" "StockAdjustmentKind" NOT NULL,
    "reason" "StockAdjustmentReason" NOT NULL,
    "note" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "cost_per_unit" DOUBLE PRECISION NOT NULL,
    "new_cost_per_unit" DOUBLE PRECISION,
    "value_lost" DOUBLE PRECISION NOT NULL,
    "cost_missing" BOOLEAN NOT NULL DEFAULT false,
    "adjusted_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "recorded_by_id" TEXT NOT NULL,

    CONSTRAINT "stock_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_product_category" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "sale_product_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_product" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "name" TEXT NOT NULL,
    "quantity_on_hand" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit_of_measure" TEXT NOT NULL,
    "selling_price" DOUBLE PRECISION NOT NULL,
    "unit_cost" DOUBLE PRECISION,
    "minimum_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "base_unit_id" TEXT,
    "buying_unit_id" TEXT,
    "buying_unit_size" DOUBLE PRECISION,
    "stock_opened_at" TIMESTAMP(3),

    CONSTRAINT "sale_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_product_stock_receipt" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "quantity_received" DOUBLE PRECISION NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "reference" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "stock_batch_id" TEXT,

    CONSTRAINT "sale_product_stock_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sale" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "sale_number" TEXT NOT NULL,
    "grand_total" DOUBLE PRECISION NOT NULL,
    "subtotal" DOUBLE PRECISION,
    "discount_amount" DOUBLE PRECISION DEFAULT 0,
    "amount_paid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount_owed" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "payment_status" "PosSalePaymentStatus" NOT NULL,
    "notes" TEXT,
    "sold_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "cashier_id" TEXT NOT NULL,
    "paid_into_account_id" TEXT,
    "payment_method_id" TEXT,
    "cash_and_bank_transaction_id" TEXT,
    "status" "PosSaleStatus" DEFAULT 'COMPLETED',
    "voided_at" TIMESTAMP(3),
    "voided_by_id" TEXT,
    "void_reason" TEXT,
    "void_cash_and_bank_transaction_id" TEXT,

    CONSTRAINT "pos_sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sale_line_item" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "item_name" TEXT NOT NULL,
    "item_sku" TEXT,
    "category_name" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL,
    "line_total" DOUBLE PRECISION NOT NULL,
    "total_cost" DOUBLE PRECISION,
    "cost_missing" BOOLEAN DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,

    CONSTRAINT "pos_sale_line_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sale_counter" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "last_number" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pos_sale_counter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_number_counter" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "last_number" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_number_counter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_tenant_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "recorded_by_id" TEXT NOT NULL,
    "paid_into_account_id" TEXT,
    "payment_method_id" TEXT,
    "cash_and_bank_transaction_id" TEXT,

    CONSTRAINT "pos_tenant_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_account" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "kind" "LedgerAccountKind" NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "system_key" TEXT,
    "cash_and_bank_account_id" TEXT,
    "is_built_in" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "book_ref" TEXT,
    "unique_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "book_ref" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "memo" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT,
    "posting_key" TEXT NOT NULL,
    "number" INTEGER,
    "is_manual" BOOLEAN NOT NULL DEFAULT false,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "reversal_of_id" TEXT,
    "reversed_by_id" TEXT,
    "reversed_at" TIMESTAMP(3),
    "reason" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_line" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "book_ref" TEXT,
    "journal_entry_id" TEXT NOT NULL,
    "ledger_account_id" TEXT NOT NULL,
    "debit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "credit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "date" TIMESTAMP(3) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "memo" TEXT,
    "building_id" TEXT,
    "unit_id" TEXT,
    "owner_id" TEXT,
    "supplier_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fund_ref" TEXT,

    CONSTRAINT "journal_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posting_failure" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT,
    "error_name" TEXT NOT NULL,
    "error_message" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posting_failure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_repost_guards" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "books_repost_guards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_alarm_seen" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "source" TEXT NOT NULL,
    "alarm_id" TEXT NOT NULL,
    "company_id" TEXT,
    "seen_by_id" TEXT NOT NULL,
    "seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "books_alarm_seen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_user_invitations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "user_id" TEXT NOT NULL,
    "company_id" TEXT,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_user_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_settings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "books_start_date" TIMESTAMP(3),
    "chart_version" INTEGER NOT NULL DEFAULT 0,
    "last_manual_journal_number" INTEGER NOT NULL DEFAULT 0,
    "utility_supplier_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "books_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_utility_bill" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "utility_type" "UtilityType" NOT NULL,
    "period_key" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "bill_date" TIMESTAMP(3) NOT NULL,
    "due_date" TIMESTAMP(3),
    "usage" DOUBLE PRECISION,
    "unit_label" TEXT,
    "buying_rate" DOUBLE PRECISION,
    "suggested_total" DOUBLE PRECISION,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balance" DOUBLE PRECISION NOT NULL,
    "status" "BulkUtilityBillStatus" NOT NULL DEFAULT 'UNPAID',
    "reference" TEXT,
    "notes" TEXT,
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "utility_company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "supplier_id" TEXT,

    CONSTRAINT "bulk_utility_bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_utility_bill_payment" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "bill_balance_after" DOUBLE PRECISION NOT NULL,
    "cash_and_bank_transaction_id" TEXT,
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "recorded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "company_id" TEXT NOT NULL,
    "bulk_utility_bill_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "payment_method_id" TEXT,

    CONSTRAINT "bulk_utility_bill_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_rental_units" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "attached_by_user_id" TEXT,
    "detached_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_rental_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_inventory_items" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "attached_by_user_id" TEXT,
    "detached_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_listings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "sales_inventory_item_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "asking_price_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "state" "ListingState" NOT NULL DEFAULT 'DRAFT',
    "state_changed_at" TIMESTAMP(3) NOT NULL,
    "listed_at" TIMESTAMP(3),
    "available_from" TIMESTAMP(3),
    "notes" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_associations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "property_id" TEXT,
    "name" TEXT NOT NULL,
    "period_apportionment" "PeriodApportionment" NOT NULL DEFAULT 'WHOLE_PERIOD',
    "money_account_id" TEXT,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_associations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_units" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "attached_by_id" TEXT,
    "detached_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_quotas" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "basis_points" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "basis" TEXT,
    "basis_input_thousandths" BIGINT,
    "took_remainder" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_quotas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_deals" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "buyer_person_id" TEXT NOT NULL,
    "seller_person_id" TEXT,
    "state" "SalesDealState" NOT NULL,
    "offer_price_minor" INTEGER NOT NULL,
    "agreed_price_minor" INTEGER,
    "currency" TEXT NOT NULL,
    "deposit_minor" INTEGER NOT NULL DEFAULT 0,
    "deposit_account_id" TEXT,
    "deposit_payment_method_id" TEXT,
    "deposit_received_at" TIMESTAMP(3),
    "deposit_outcome" TEXT,
    "deposit_settled_at" TIMESTAMP(3),
    "deposit_settled_account_id" TEXT,
    "state_changed_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_deals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_budgets" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "period_months" INTEGER NOT NULL DEFAULT 1,
    "total_minor" INTEGER NOT NULL,
    "memo" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levy_runs" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "budget_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "levy_count" INTEGER NOT NULL,
    "due_date" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "planned_levies" JSONB NOT NULL,
    "residual_history" JSONB NOT NULL,
    "unit_allocations" JSONB NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exclusions" JSONB,
    "excluded_minor" INTEGER,

    CONSTRAINT "assoc_levy_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levies" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "levy_run_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "levy_number" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "residual_minor" INTEGER NOT NULL,
    "basis_points" INTEGER NOT NULL,
    "owner_weight" INTEGER NOT NULL,
    "due_date" TIMESTAMP(3) NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unit_amount_minor" INTEGER,
    "unit_residual_minor" INTEGER,
    "owner_weight_total" INTEGER,

    CONSTRAINT "assoc_levies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_reconciliations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "bank_minor" INTEGER NOT NULL,
    "fund_minor" INTEGER NOT NULL,
    "owners_minor" INTEGER NOT NULL,
    "arrears_minor" INTEGER NOT NULL,
    "owner_credit_minor" INTEGER NOT NULL,
    "books_receivable_minor" INTEGER NOT NULL,
    "books_owner_credit_minor" INTEGER NOT NULL,
    "book_ref" TEXT NOT NULL,
    "book_net_minor" INTEGER NOT NULL,
    "difference_minor" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "mismatches" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "levied_minor" INTEGER,
    "received_minor" INTEGER,
    "cash_record_minor" INTEGER,
    "books_bank_now_minor" INTEGER,
    "foreign_cash_count" INTEGER,
    "over_applied_minor" INTEGER,
    "checks" JSONB,

    CONSTRAINT "assoc_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levy_payments" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "applied_minor" INTEGER NOT NULL,
    "overpayment_minor" INTEGER NOT NULL DEFAULT 0,
    "receipt_number" TEXT NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "account_id" TEXT NOT NULL,
    "payment_method_id" TEXT,
    "gateway_reference" TEXT,
    "application_order" TEXT NOT NULL,
    "status" "LevyPaymentStatus" NOT NULL DEFAULT 'PAID',
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancelled_by_id" TEXT,
    "replaces_levy_payment_id" TEXT,
    "notes" TEXT,
    "recorded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_levy_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levy_allocations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "levy_payment_id" TEXT NOT NULL,
    "levy_id" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assoc_levy_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_deal_events" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'TRANSITION',
    "from_state" "SalesDealState" NOT NULL,
    "to_state" "SalesDealState" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "by_user_id" TEXT,
    "note" TEXT,
    "facts" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_deal_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_deal_documents" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "by_user_id" TEXT,
    "attached_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_deal_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_title_chains" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "property_id" TEXT,
    "address_id" TEXT,
    "plot_number" TEXT,
    "parcel_number" TEXT,
    "plot_description" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "coordinate_accuracy_m" DOUBLE PRECISION,
    "coordinate_decimals" INTEGER,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_title_chains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_title_links" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "title_chain_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "owner_person_id" TEXT NOT NULL,
    "acquired_on" TIMESTAMP(3),
    "acquired_on_precision" "TitleDatePrecision" NOT NULL DEFAULT 'DAY',
    "relinquished_on" TIMESTAMP(3),
    "relinquished_on_precision" "TitleDatePrecision" NOT NULL DEFAULT 'DAY',
    "acquired_by" "TitleAcquisition" NOT NULL DEFAULT 'PURCHASE',
    "note" TEXT,
    "recorded_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_title_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_title_evidence" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "title_chain_id" TEXT NOT NULL,
    "title_link_id" TEXT,
    "kind" "TitleEvidenceKind" NOT NULL,
    "person_id" TEXT,
    "document_id" TEXT,
    "issued_on" TIMESTAMP(3),
    "reference" TEXT,
    "issuer" TEXT,
    "note" TEXT,
    "recorded_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_title_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_title_holds" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "title_chain_id" TEXT,
    "status" "DoubleSaleHoldStatus" NOT NULL DEFAULT 'OPEN',
    "fingerprint" TEXT NOT NULL,
    "match_kinds" TEXT[],
    "matches" JSONB NOT NULL,
    "record" JSONB NOT NULL,
    "raised_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raised_by_user_id" TEXT,
    "resolution" "DoubleSaleResolution",
    "resolution_note" TEXT,
    "resolved_on" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "resolved_by_user_id" TEXT,
    "resolved_by_person_id" TEXT,

    CONSTRAINT "sales_title_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_entitlements" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "source" "EntitlementSource" NOT NULL,
    "status" "EntitlementStatus" NOT NULL,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "ends_on" TIMESTAMP(3),
    "trial_ends_on" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_entitlement_changes" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "entitlement_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "from_status" "EntitlementStatus",
    "to_status" "EntitlementStatus" NOT NULL,
    "from_source" "EntitlementSource",
    "to_source" "EntitlementSource" NOT NULL,
    "actor_user_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "payment_ref" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_entitlement_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_user_module_access" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "changed_by_user_id" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_user_module_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levy_exclusions" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "excluded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assoc_levy_exclusions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_budget_months" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "budget_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "levy_run_id" TEXT,

    CONSTRAINT "assoc_budget_months_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_levy_reopenings" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "levy_id" TEXT NOT NULL,
    "levy_payment_id" TEXT NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reopened_at" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assoc_levy_reopenings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_reconciliation_resolutions" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "reconciliation_id" TEXT NOT NULL,
    "matched_reconciliation_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "correcting_document" TEXT NOT NULL,
    "resolved_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assoc_reconciliation_resolutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_budget_cancellations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "budget_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "cancelled_by_id" TEXT NOT NULL,
    "cancelled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assoc_budget_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_reservations" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "state" "PmReservationState" NOT NULL,
    "hold_from" TIMESTAMP(3) NOT NULL,
    "hold_until" TIMESTAMP(3) NOT NULL,
    "deposit_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "deposit_account_id" TEXT NOT NULL,
    "deposit_payment_method_id" TEXT,
    "deposit_received_at" TIMESTAMP(3) NOT NULL,
    "deposit_outcome" TEXT,
    "deposit_settled_at" TIMESTAMP(3),
    "deposit_settled_account_id" TEXT,
    "converted_lease_id" TEXT,
    "transferred_minor" INTEGER,
    "note" TEXT,
    "state_changed_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_reservation_links" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "hold_from" TIMESTAMP(3) NOT NULL,
    "hold_until" TIMESTAMP(3) NOT NULL,
    "deposit_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "sent_to" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "used_reservation_id" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm_reservation_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_reservation_events" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "reservation_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'TRANSITION',
    "from_state" "PmReservationState" NOT NULL,
    "to_state" "PmReservationState" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "by_user_id" TEXT,
    "note" TEXT,
    "facts" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm_reservation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_unit_letting_guards" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pm_unit_letting_guards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_building_attachments" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "open_slot" TEXT NOT NULL,
    "attached_by_user_id" TEXT,
    "detached_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "owner_origin" "BuildingOwnerOrigin" NOT NULL DEFAULT 'NOT_ASKED',

    CONSTRAINT "pm_building_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_building_owners" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "owner_person_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "open_slot" TEXT NOT NULL,
    "recorded_by_user_id" TEXT,
    "ended_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_building_owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_building_attachments" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "owner_person_id" TEXT,
    "sell_mode" "SalesSellMode" NOT NULL,
    "capacity" "SalesCapacity" NOT NULL,
    "cost_minor" INTEGER,
    "asking_price_minor" INTEGER,
    "currency" TEXT NOT NULL,
    "offer_terms" TEXT,
    "description" TEXT,
    "viewing_arrangements" TEXT,
    "open_slot" TEXT NOT NULL,
    "attached_by_user_id" TEXT,
    "detached_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "owner_origin" "BuildingOwnerOrigin" NOT NULL DEFAULT 'NOT_ASKED',

    CONSTRAINT "sales_building_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_building_attachments" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "founded_on" TIMESTAMP(3),
    "bylaws_dated_on" TIMESTAMP(3),
    "owner_person_id" TEXT,
    "bylaws_document_id" TEXT,
    "voting_rule" "AssocVotingRule" NOT NULL,
    "quorum_basis_points" INTEGER,
    "open_slot" TEXT NOT NULL,
    "attached_by_id" TEXT,
    "detached_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "owner_origin" "BuildingOwnerOrigin" NOT NULL DEFAULT 'NOT_ASKED',

    CONSTRAINT "assoc_building_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_shared_parts" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "attachment_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,
    "kind" "AssocSharedPartKind" NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "attached_by_id" TEXT,
    "detached_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_shared_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assoc_committee_members" (
    "id" TEXT NOT NULL,
    "legacy_id" TEXT,
    "company_id" TEXT NOT NULL,
    "attachment_id" TEXT NOT NULL,
    "association_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "office" "AssocCommitteeOffice" NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "attached_by_id" TEXT,
    "detached_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assoc_committee_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_company_building" (
    "utility_company_id" TEXT NOT NULL,
    "building_id" TEXT NOT NULL,

    CONSTRAINT "utility_company_building_pkey" PRIMARY KEY ("utility_company_id","building_id")
);

-- CreateTable
CREATE TABLE "user_utility_company" (
    "user_id" TEXT NOT NULL,
    "utility_company_id" TEXT NOT NULL,

    CONSTRAINT "user_utility_company_pkey" PRIMARY KEY ("user_id","utility_company_id")
);

-- CreateTable
CREATE TABLE "promo_code_company" (
    "promo_code_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,

    CONSTRAINT "promo_code_company_pkey" PRIMARY KEY ("promo_code_id","company_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_legacy_id_key" ON "company"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_email_key" ON "company"("email");

-- CreateIndex
CREATE INDEX "company_code_idx" ON "company"("code");

-- CreateIndex
CREATE INDEX "company_current_plan_id_idx" ON "company"("current_plan_id");

-- CreateIndex
CREATE INDEX "company_current_membership_id_idx" ON "company"("current_membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_legacy_id_key" ON "utility_company"("legacy_id");

-- CreateIndex
CREATE INDEX "utility_company_company_id_idx" ON "utility_company"("company_id");

-- CreateIndex
CREATE INDEX "utility_company_type_idx" ON "utility_company"("type");

-- CreateIndex
CREATE INDEX "utility_company_is_active_idx" ON "utility_company"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "utility_customer_legacy_id_key" ON "utility_customer"("legacy_id");

-- CreateIndex
CREATE INDEX "utility_customer_utility_company_id_idx" ON "utility_customer"("utility_company_id");

-- CreateIndex
CREATE INDEX "utility_customer_company_id_idx" ON "utility_customer"("company_id");

-- CreateIndex
CREATE INDEX "utility_customer_tenant_id_idx" ON "utility_customer"("tenant_id");

-- CreateIndex
CREATE INDEX "utility_customer_house_no_idx" ON "utility_customer"("house_no");

-- CreateIndex
CREATE UNIQUE INDEX "utility_bill_legacy_id_key" ON "utility_bill"("legacy_id");

-- CreateIndex
CREATE INDEX "utility_bill_utility_company_id_idx" ON "utility_bill"("utility_company_id");

-- CreateIndex
CREATE INDEX "utility_bill_utility_customer_id_idx" ON "utility_bill"("utility_customer_id");

-- CreateIndex
CREATE INDEX "utility_bill_company_id_idx" ON "utility_bill"("company_id");

-- CreateIndex
CREATE INDEX "utility_bill_tenant_id_idx" ON "utility_bill"("tenant_id");

-- CreateIndex
CREATE INDEX "utility_bill_status_idx" ON "utility_bill"("status");

-- CreateIndex
CREATE INDEX "utility_bill_bill_number_idx" ON "utility_bill"("bill_number");

-- CreateIndex
CREATE UNIQUE INDEX "company_settings_legacy_id_key" ON "company_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_settings_company_id_key" ON "company_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_pdf_settings_legacy_id_key" ON "company_pdf_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_pdf_settings_company_id_key" ON "company_pdf_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_pdf_settings_legacy_id_key" ON "utility_company_pdf_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_pdf_settings_utility_company_id_key" ON "utility_company_pdf_settings"("utility_company_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_rental_profiles_legacy_id_key" ON "pm_rental_profiles"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_rental_profiles_unit_id_key" ON "pm_rental_profiles"("unit_id");

-- CreateIndex
CREATE INDEX "pm_rental_profiles_company_id_idx" ON "pm_rental_profiles"("company_id");

-- CreateIndex
CREATE INDEX "pm_rental_profiles_status_idx" ON "pm_rental_profiles"("status");

-- CreateIndex
CREATE UNIQUE INDEX "user_legacy_id_key" ON "user"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "user_company_id_idx" ON "user"("company_id");

-- CreateIndex
CREATE INDEX "user_utility_company_id_idx" ON "user"("utility_company_id");

-- CreateIndex
CREATE INDEX "user_role_idx" ON "user"("role");

-- CreateIndex
CREATE INDEX "user_is_active_idx" ON "user"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "core_properties_legacy_id_key" ON "core_properties"("legacy_id");

-- CreateIndex
CREATE INDEX "core_properties_company_id_idx" ON "core_properties"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "core_addresses_legacy_id_key" ON "core_addresses"("legacy_id");

-- CreateIndex
CREATE INDEX "core_addresses_company_id_idx" ON "core_addresses"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "building_legacy_id_key" ON "building"("legacy_id");

-- CreateIndex
CREATE INDEX "building_company_id_idx" ON "building"("company_id");

-- CreateIndex
CREATE INDEX "building_is_active_idx" ON "building"("is_active");

-- CreateIndex
CREATE INDEX "building_building_kind_idx" ON "building"("building_kind");

-- CreateIndex
CREATE INDEX "building_code_idx" ON "building"("code");

-- CreateIndex
CREATE INDEX "building_property_id_idx" ON "building"("property_id");

-- CreateIndex
CREATE INDEX "building_address_id_idx" ON "building"("address_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_assignment_legacy_id_key" ON "staff_assignment"("legacy_id");

-- CreateIndex
CREATE INDEX "staff_assignment_company_id_idx" ON "staff_assignment"("company_id");

-- CreateIndex
CREATE INDEX "staff_assignment_user_id_idx" ON "staff_assignment"("user_id");

-- CreateIndex
CREATE INDEX "staff_assignment_building_id_idx" ON "staff_assignment"("building_id");

-- CreateIndex
CREATE INDEX "staff_assignment_role_idx" ON "staff_assignment"("role");

-- CreateIndex
CREATE INDEX "staff_assignment_is_active_idx" ON "staff_assignment"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "staff_assignment_user_id_building_id_role_key" ON "staff_assignment"("user_id", "building_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "unit_type_legacy_id_key" ON "unit_type"("legacy_id");

-- CreateIndex
CREATE INDEX "unit_type_company_id_idx" ON "unit_type"("company_id");

-- CreateIndex
CREATE INDEX "unit_type_is_active_idx" ON "unit_type"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "unit_type_company_id_name_key" ON "unit_type"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "unit_legacy_id_key" ON "unit"("legacy_id");

-- CreateIndex
CREATE INDEX "unit_company_id_idx" ON "unit"("company_id");

-- CreateIndex
CREATE INDEX "unit_building_id_idx" ON "unit"("building_id");

-- CreateIndex
CREATE INDEX "unit_property_id_idx" ON "unit"("property_id");

-- CreateIndex
CREATE INDEX "unit_facility_id_idx" ON "unit"("facility_id");

-- CreateIndex
CREATE INDEX "unit_unit_type_id_idx" ON "unit"("unit_type_id");

-- CreateIndex
CREATE INDEX "unit_status_idx" ON "unit"("status");

-- CreateIndex
CREATE UNIQUE INDEX "unit_building_id_unit_number_key" ON "unit"("building_id", "unit_number");

-- CreateIndex
CREATE UNIQUE INDEX "ownership_legacy_id_key" ON "ownership"("legacy_id");

-- CreateIndex
CREATE INDEX "ownership_company_id_idx" ON "ownership"("company_id");

-- CreateIndex
CREATE INDEX "ownership_unit_id_idx" ON "ownership"("unit_id");

-- CreateIndex
CREATE INDEX "ownership_owner_id_idx" ON "ownership"("owner_id");

-- CreateIndex
CREATE INDEX "ownership_person_id_idx" ON "ownership"("person_id");

-- CreateIndex
CREATE INDEX "ownership_is_active_idx" ON "ownership"("is_active");

-- CreateIndex
CREATE INDEX "ownership_occupancy_type_idx" ON "ownership"("occupancy_type");

-- CreateIndex
CREATE UNIQUE INDEX "unit_fee_settings_legacy_id_key" ON "unit_fee_settings"("legacy_id");

-- CreateIndex
CREATE INDEX "unit_fee_settings_company_id_idx" ON "unit_fee_settings"("company_id");

-- CreateIndex
CREATE INDEX "unit_fee_settings_unit_id_idx" ON "unit_fee_settings"("unit_id");

-- CreateIndex
CREATE INDEX "unit_fee_settings_mandate_id_idx" ON "unit_fee_settings"("mandate_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_management_mandates_legacy_id_key" ON "pm_management_mandates"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_management_mandates_company_id_idx" ON "pm_management_mandates"("company_id");

-- CreateIndex
CREATE INDEX "pm_management_mandates_unit_id_idx" ON "pm_management_mandates"("unit_id");

-- CreateIndex
CREATE INDEX "pm_management_mandates_unit_id_is_active_idx" ON "pm_management_mandates"("unit_id", "is_active");

-- CreateIndex
CREATE INDEX "pm_management_mandates_ownership_id_idx" ON "pm_management_mandates"("ownership_id");

-- CreateIndex
CREATE UNIQUE INDEX "owner_ledger_transaction_legacy_id_key" ON "owner_ledger_transaction"("legacy_id");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_company_id_idx" ON "owner_ledger_transaction"("company_id");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_owner_id_idx" ON "owner_ledger_transaction"("owner_id");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_unit_id_idx" ON "owner_ledger_transaction"("unit_id");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_type_idx" ON "owner_ledger_transaction"("type");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_created_at_idx" ON "owner_ledger_transaction"("created_at");

-- CreateIndex
CREATE INDEX "owner_ledger_transaction_reference_id_idx" ON "owner_ledger_transaction"("reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "facility_legacy_id_key" ON "facility"("legacy_id");

-- CreateIndex
CREATE INDEX "facility_company_id_idx" ON "facility"("company_id");

-- CreateIndex
CREATE INDEX "facility_is_active_idx" ON "facility"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "facility_company_id_name_key" ON "facility"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_request_legacy_id_key" ON "maintenance_request"("legacy_id");

-- CreateIndex
CREATE INDEX "maintenance_request_company_id_idx" ON "maintenance_request"("company_id");

-- CreateIndex
CREATE INDEX "maintenance_request_building_id_idx" ON "maintenance_request"("building_id");

-- CreateIndex
CREATE INDEX "maintenance_request_unit_id_idx" ON "maintenance_request"("unit_id");

-- CreateIndex
CREATE INDEX "maintenance_request_reported_by_id_idx" ON "maintenance_request"("reported_by_id");

-- CreateIndex
CREATE INDEX "maintenance_request_assigned_to_id_idx" ON "maintenance_request"("assigned_to_id");

-- CreateIndex
CREATE INDEX "maintenance_request_status_idx" ON "maintenance_request"("status");

-- CreateIndex
CREATE INDEX "maintenance_request_created_at_idx" ON "maintenance_request"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_legacy_id_key" ON "notification"("legacy_id");

-- CreateIndex
CREATE INDEX "notification_company_id_idx" ON "notification"("company_id");

-- CreateIndex
CREATE INDEX "notification_user_id_idx" ON "notification"("user_id");

-- CreateIndex
CREATE INDEX "notification_read_at_idx" ON "notification"("read_at");

-- CreateIndex
CREATE INDEX "notification_created_at_idx" ON "notification"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_delivery_legacy_id_key" ON "notification_delivery"("legacy_id");

-- CreateIndex
CREATE INDEX "notification_delivery_company_id_created_at_idx" ON "notification_delivery"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_delivery_company_id_dedupe_key_channel_key" ON "notification_delivery"("company_id", "dedupe_key", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "company_sms_settings_legacy_id_key" ON "company_sms_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_sms_settings_company_id_key" ON "company_sms_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_whats_app_settings_legacy_id_key" ON "company_whats_app_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_whats_app_settings_company_id_key" ON "company_whats_app_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_sms_settings_legacy_id_key" ON "utility_company_sms_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_sms_settings_utility_company_id_key" ON "utility_company_sms_settings"("utility_company_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_whats_app_settings_legacy_id_key" ON "utility_company_whats_app_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_whats_app_settings_utility_company_id_key" ON "utility_company_whats_app_settings"("utility_company_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_integration_settings_legacy_id_key" ON "utility_company_integration_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_company_integration_settings_utility_company_id_key" ON "utility_company_integration_settings"("utility_company_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_integration_settings_legacy_id_key" ON "platform_integration_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_email_templates_legacy_id_key" ON "platform_email_templates"("legacy_id");

-- CreateIndex
CREATE INDEX "platform_email_templates_type_idx" ON "platform_email_templates"("type");

-- CreateIndex
CREATE UNIQUE INDEX "sms_batch_legacy_id_key" ON "sms_batch"("legacy_id");

-- CreateIndex
CREATE INDEX "sms_batch_company_id_created_at_idx" ON "sms_batch"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "sms_batch_building_id_idx" ON "sms_batch"("building_id");

-- CreateIndex
CREATE UNIQUE INDEX "sms_message_legacy_id_key" ON "sms_message"("legacy_id");

-- CreateIndex
CREATE INDEX "sms_message_company_id_created_at_idx" ON "sms_message"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "sms_message_company_id_batch_id_idx" ON "sms_message"("company_id", "batch_id");

-- CreateIndex
CREATE INDEX "sms_message_company_id_building_id_idx" ON "sms_message"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "sms_message_provider_message_id_idx" ON "sms_message"("provider_message_id");

-- CreateIndex
CREATE INDEX "sms_message_status_idx" ON "sms_message"("status");

-- CreateIndex
CREATE UNIQUE INDEX "outbound_message_legacy_id_key" ON "outbound_message"("legacy_id");

-- CreateIndex
CREATE INDEX "outbound_message_company_id_created_at_idx" ON "outbound_message"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "outbound_message_company_id_channel_idx" ON "outbound_message"("company_id", "channel");

-- CreateIndex
CREATE INDEX "outbound_message_company_id_status_idx" ON "outbound_message"("company_id", "status");

-- CreateIndex
CREATE INDEX "outbound_message_to_idx" ON "outbound_message"("to");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_demo_message_legacy_id_key" ON "scheduled_demo_message"("legacy_id");

-- CreateIndex
CREATE INDEX "scheduled_demo_message_status_scheduled_at_idx" ON "scheduled_demo_message"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "scheduled_demo_message_company_id_created_at_idx" ON "scheduled_demo_message"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_legacy_id_key" ON "document"("legacy_id");

-- CreateIndex
CREATE INDEX "document_company_id_idx" ON "document"("company_id");

-- CreateIndex
CREATE INDEX "document_building_id_idx" ON "document"("building_id");

-- CreateIndex
CREATE INDEX "document_tenant_id_idx" ON "document"("tenant_id");

-- CreateIndex
CREATE INDEX "document_lease_id_idx" ON "document"("lease_id");

-- CreateIndex
CREATE INDEX "document_unit_id_idx" ON "document"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_legacy_id_key" ON "tenant"("legacy_id");

-- CreateIndex
CREATE INDEX "tenant_company_id_idx" ON "tenant"("company_id");

-- CreateIndex
CREATE INDEX "tenant_user_id_idx" ON "tenant"("user_id");

-- CreateIndex
CREATE INDEX "tenant_person_id_idx" ON "tenant"("person_id");

-- CreateIndex
CREATE INDEX "tenant_is_active_idx" ON "tenant"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "core_unit_events_legacy_id_key" ON "core_unit_events"("legacy_id");

-- CreateIndex
CREATE INDEX "core_unit_events_unit_id_source_kind_idx" ON "core_unit_events"("unit_id", "source_kind");

-- CreateIndex
CREATE INDEX "core_unit_events_company_id_idx" ON "core_unit_events"("company_id");

-- CreateIndex
CREATE INDEX "core_unit_events_source_kind_source_ref_idx" ON "core_unit_events"("source_kind", "source_ref");

-- CreateIndex
CREATE UNIQUE INDEX "core_persons_legacy_id_key" ON "core_persons"("legacy_id");

-- CreateIndex
CREATE INDEX "core_persons_company_id_idx" ON "core_persons"("company_id");

-- CreateIndex
CREATE INDEX "core_persons_user_id_idx" ON "core_persons"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lease_legacy_id_key" ON "lease"("legacy_id");

-- CreateIndex
CREATE INDEX "lease_company_id_idx" ON "lease"("company_id");

-- CreateIndex
CREATE INDEX "lease_unit_id_idx" ON "lease"("unit_id");

-- CreateIndex
CREATE INDEX "lease_status_idx" ON "lease"("status");

-- CreateIndex
CREATE INDEX "lease_is_archived_idx" ON "lease"("is_archived");

-- CreateIndex
CREATE INDEX "lease_start_date_idx" ON "lease"("start_date");

-- CreateIndex
CREATE INDEX "lease_end_date_idx" ON "lease"("end_date");

-- CreateIndex
CREATE INDEX "lease_occupant_type_idx" ON "lease"("occupant_type");

-- CreateIndex
CREATE UNIQUE INDEX "lease_tenant_legacy_id_key" ON "lease_tenant"("legacy_id");

-- CreateIndex
CREATE INDEX "lease_tenant_lease_id_idx" ON "lease_tenant"("lease_id");

-- CreateIndex
CREATE INDEX "lease_tenant_tenant_id_idx" ON "lease_tenant"("tenant_id");

-- CreateIndex
CREATE INDEX "lease_tenant_role_idx" ON "lease_tenant"("role");

-- CreateIndex
CREATE UNIQUE INDEX "lease_tenant_lease_id_tenant_id_key" ON "lease_tenant"("lease_id", "tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "rent_schedule_legacy_id_key" ON "rent_schedule"("legacy_id");

-- CreateIndex
CREATE INDEX "rent_schedule_company_id_idx" ON "rent_schedule"("company_id");

-- CreateIndex
CREATE INDEX "rent_schedule_lease_id_idx" ON "rent_schedule"("lease_id");

-- CreateIndex
CREATE INDEX "rent_schedule_due_date_idx" ON "rent_schedule"("due_date");

-- CreateIndex
CREATE INDEX "rent_schedule_status_idx" ON "rent_schedule"("status");

-- CreateIndex
CREATE UNIQUE INDEX "expense_category_legacy_id_key" ON "expense_category"("legacy_id");

-- CreateIndex
CREATE INDEX "expense_category_company_id_idx" ON "expense_category"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_category_name_company_id_key" ON "expense_category"("name", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_legacy_id_key" ON "expense"("legacy_id");

-- CreateIndex
CREATE INDEX "expense_company_id_idx" ON "expense"("company_id");

-- CreateIndex
CREATE INDEX "expense_account_id_idx" ON "expense"("account_id");

-- CreateIndex
CREATE INDEX "expense_supplier_id_idx" ON "expense"("supplier_id");

-- CreateIndex
CREATE INDEX "expense_building_id_idx" ON "expense"("building_id");

-- CreateIndex
CREATE INDEX "expense_unit_id_idx" ON "expense"("unit_id");

-- CreateIndex
CREATE INDEX "expense_maintenance_request_id_idx" ON "expense"("maintenance_request_id");

-- CreateIndex
CREATE INDEX "expense_category_id_idx" ON "expense"("category_id");

-- CreateIndex
CREATE INDEX "expense_created_at_idx" ON "expense"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "account_legacy_id_key" ON "account"("legacy_id");

-- CreateIndex
CREATE INDEX "account_company_id_idx" ON "account"("company_id");

-- CreateIndex
CREATE INDEX "account_type_idx" ON "account"("type");

-- CreateIndex
CREATE INDEX "account_is_active_idx" ON "account"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "payment_method_legacy_id_key" ON "payment_method"("legacy_id");

-- CreateIndex
CREATE INDEX "payment_method_company_id_idx" ON "payment_method"("company_id");

-- CreateIndex
CREATE INDEX "payment_method_is_active_idx" ON "payment_method"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "payment_method_company_id_name_key" ON "payment_method"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_legacy_id_key" ON "invoice"("legacy_id");

-- CreateIndex
CREATE INDEX "invoice_company_id_idx" ON "invoice"("company_id");

-- CreateIndex
CREATE INDEX "invoice_tenant_id_idx" ON "invoice"("tenant_id");

-- CreateIndex
CREATE INDEX "invoice_unit_id_idx" ON "invoice"("unit_id");

-- CreateIndex
CREATE INDEX "invoice_lease_id_idx" ON "invoice"("lease_id");

-- CreateIndex
CREATE INDEX "invoice_status_idx" ON "invoice"("status");

-- CreateIndex
CREATE INDEX "invoice_due_date_idx" ON "invoice"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_company_id_invoice_number_key" ON "invoice"("company_id", "invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "utility_charge_legacy_id_key" ON "utility_charge"("legacy_id");

-- CreateIndex
CREATE INDEX "utility_charge_company_id_unit_id_type_idx" ON "utility_charge"("company_id", "unit_id", "type");

-- CreateIndex
CREATE INDEX "utility_charge_lease_id_invoice_id_idx" ON "utility_charge"("lease_id", "invoice_id");

-- CreateIndex
CREATE INDEX "utility_charge_invoice_id_idx" ON "utility_charge"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_reminder_legacy_id_key" ON "invoice_reminder"("legacy_id");

-- CreateIndex
CREATE INDEX "invoice_reminder_company_id_invoice_id_idx" ON "invoice_reminder"("company_id", "invoice_id");

-- CreateIndex
CREATE INDEX "invoice_reminder_invoice_id_created_at_idx" ON "invoice_reminder"("invoice_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "financial_payment_legacy_id_key" ON "financial_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "financial_payment_company_id_idx" ON "financial_payment"("company_id");

-- CreateIndex
CREATE INDEX "financial_payment_invoice_id_idx" ON "financial_payment"("invoice_id");

-- CreateIndex
CREATE INDEX "financial_payment_tenant_id_idx" ON "financial_payment"("tenant_id");

-- CreateIndex
CREATE INDEX "financial_payment_unit_id_idx" ON "financial_payment"("unit_id");

-- CreateIndex
CREATE INDEX "financial_payment_account_id_idx" ON "financial_payment"("account_id");

-- CreateIndex
CREATE INDEX "financial_payment_paid_at_idx" ON "financial_payment"("paid_at");

-- CreateIndex
CREATE INDEX "financial_payment_status_idx" ON "financial_payment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_legacy_id_key" ON "owner_invoice"("legacy_id");

-- CreateIndex
CREATE INDEX "owner_invoice_company_id_idx" ON "owner_invoice"("company_id");

-- CreateIndex
CREATE INDEX "owner_invoice_owner_id_idx" ON "owner_invoice"("owner_id");

-- CreateIndex
CREATE INDEX "owner_invoice_status_idx" ON "owner_invoice"("status");

-- CreateIndex
CREATE INDEX "owner_invoice_due_date_idx" ON "owner_invoice"("due_date");

-- CreateIndex
CREATE INDEX "owner_invoice_period_start_idx" ON "owner_invoice"("period_start");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_company_id_invoice_number_key" ON "owner_invoice"("company_id", "invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_owner_id_period_key_key" ON "owner_invoice"("owner_id", "period_key");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_line_legacy_id_key" ON "owner_invoice_line"("legacy_id");

-- CreateIndex
CREATE INDEX "owner_invoice_line_owner_invoice_id_idx" ON "owner_invoice_line"("owner_invoice_id");

-- CreateIndex
CREATE INDEX "owner_invoice_line_company_id_building_id_idx" ON "owner_invoice_line"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "owner_invoice_line_unit_id_idx" ON "owner_invoice_line"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_payment_legacy_id_key" ON "owner_invoice_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "owner_invoice_payment_company_id_idx" ON "owner_invoice_payment"("company_id");

-- CreateIndex
CREATE INDEX "owner_invoice_payment_owner_invoice_id_idx" ON "owner_invoice_payment"("owner_invoice_id");

-- CreateIndex
CREATE INDEX "owner_invoice_payment_owner_id_idx" ON "owner_invoice_payment"("owner_id");

-- CreateIndex
CREATE INDEX "owner_invoice_payment_paid_at_idx" ON "owner_invoice_payment"("paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "owner_invoice_payment_company_id_receipt_number_key" ON "owner_invoice_payment"("company_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "bank_deposit_legacy_id_key" ON "bank_deposit"("legacy_id");

-- CreateIndex
CREATE INDEX "bank_deposit_company_id_idx" ON "bank_deposit"("company_id");

-- CreateIndex
CREATE INDEX "bank_deposit_to_account_id_idx" ON "bank_deposit"("to_account_id");

-- CreateIndex
CREATE INDEX "bank_deposit_deposited_at_idx" ON "bank_deposit"("deposited_at");

-- CreateIndex
CREATE UNIQUE INDEX "account_transaction_legacy_id_key" ON "account_transaction"("legacy_id");

-- CreateIndex
CREATE INDEX "account_transaction_company_id_idx" ON "account_transaction"("company_id");

-- CreateIndex
CREATE INDEX "account_transaction_account_id_idx" ON "account_transaction"("account_id");

-- CreateIndex
CREATE INDEX "account_transaction_created_at_idx" ON "account_transaction"("created_at");

-- CreateIndex
CREATE INDEX "account_transaction_reference_type_reference_id_idx" ON "account_transaction"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "designation_legacy_id_key" ON "designation"("legacy_id");

-- CreateIndex
CREATE INDEX "designation_company_id_idx" ON "designation"("company_id");

-- CreateIndex
CREATE INDEX "designation_is_active_idx" ON "designation"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "allowance_legacy_id_key" ON "allowance"("legacy_id");

-- CreateIndex
CREATE INDEX "allowance_company_id_idx" ON "allowance"("company_id");

-- CreateIndex
CREATE INDEX "allowance_is_active_idx" ON "allowance"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "deduction_legacy_id_key" ON "deduction"("legacy_id");

-- CreateIndex
CREATE INDEX "deduction_company_id_idx" ON "deduction"("company_id");

-- CreateIndex
CREATE INDEX "deduction_is_active_idx" ON "deduction"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "employee_legacy_id_key" ON "employee"("legacy_id");

-- CreateIndex
CREATE INDEX "employee_company_id_email_idx" ON "employee"("company_id", "email");

-- CreateIndex
CREATE INDEX "employee_company_id_idx" ON "employee"("company_id");

-- CreateIndex
CREATE INDEX "employee_designation_id_idx" ON "employee"("designation_id");

-- CreateIndex
CREATE INDEX "employee_user_id_idx" ON "employee"("user_id");

-- CreateIndex
CREATE INDEX "employee_is_active_idx" ON "employee"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "employee_company_id_employee_code_key" ON "employee"("company_id", "employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_legacy_id_key" ON "salary_structure"("legacy_id");

-- CreateIndex
CREATE INDEX "salary_structure_company_id_idx" ON "salary_structure"("company_id");

-- CreateIndex
CREATE INDEX "salary_structure_employee_id_idx" ON "salary_structure"("employee_id");

-- CreateIndex
CREATE INDEX "salary_structure_is_active_idx" ON "salary_structure"("is_active");

-- CreateIndex
CREATE INDEX "salary_structure_effective_from_idx" ON "salary_structure"("effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_allowance_legacy_id_key" ON "salary_structure_allowance"("legacy_id");

-- CreateIndex
CREATE INDEX "salary_structure_allowance_allowance_id_idx" ON "salary_structure_allowance"("allowance_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_allowance_salary_structure_id_allowance_id_key" ON "salary_structure_allowance"("salary_structure_id", "allowance_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_deduction_legacy_id_key" ON "salary_structure_deduction"("legacy_id");

-- CreateIndex
CREATE INDEX "salary_structure_deduction_deduction_id_idx" ON "salary_structure_deduction"("deduction_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_deduction_salary_structure_id_deduction_id_key" ON "salary_structure_deduction"("salary_structure_id", "deduction_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_advance_legacy_id_key" ON "salary_advance"("legacy_id");

-- CreateIndex
CREATE INDEX "salary_advance_company_id_idx" ON "salary_advance"("company_id");

-- CreateIndex
CREATE INDEX "salary_advance_employee_id_idx" ON "salary_advance"("employee_id");

-- CreateIndex
CREATE INDEX "salary_advance_account_id_idx" ON "salary_advance"("account_id");

-- CreateIndex
CREATE INDEX "salary_advance_status_idx" ON "salary_advance"("status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_legacy_id_key" ON "payroll"("legacy_id");

-- CreateIndex
CREATE INDEX "payroll_company_id_idx" ON "payroll"("company_id");

-- CreateIndex
CREATE INDEX "payroll_status_idx" ON "payroll"("status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_company_id_year_month_key" ON "payroll"("company_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_line_legacy_id_key" ON "payroll_line"("legacy_id");

-- CreateIndex
CREATE INDEX "payroll_line_employee_id_idx" ON "payroll_line"("employee_id");

-- CreateIndex
CREATE INDEX "payroll_line_account_id_idx" ON "payroll_line"("account_id");

-- CreateIndex
CREATE INDEX "payroll_line_status_idx" ON "payroll_line"("status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_line_payroll_id_employee_id_key" ON "payroll_line"("payroll_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payslip_legacy_id_key" ON "payslip"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "payslip_payroll_line_id_key" ON "payslip"("payroll_line_id");

-- CreateIndex
CREATE INDEX "payslip_company_id_idx" ON "payslip"("company_id");

-- CreateIndex
CREATE INDEX "payslip_payroll_id_idx" ON "payslip"("payroll_id");

-- CreateIndex
CREATE INDEX "payslip_employee_id_idx" ON "payslip"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_legacy_id_key" ON "subscription_plan"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_name_key" ON "subscription_plan"("name");

-- CreateIndex
CREATE INDEX "subscription_plan_is_active_idx" ON "subscription_plan"("is_active");

-- CreateIndex
CREATE INDEX "subscription_plan_sort_order_idx" ON "subscription_plan"("sort_order");

-- CreateIndex
CREATE INDEX "subscription_plan_is_deleted_idx" ON "subscription_plan"("is_deleted");

-- CreateIndex
CREATE INDEX "subscription_plan_retired_at_idx" ON "subscription_plan"("retired_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_version_legacy_id_key" ON "subscription_plan_version"("legacy_id");

-- CreateIndex
CREATE INDEX "subscription_plan_version_plan_id_idx" ON "subscription_plan_version"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_version_plan_id_version_key" ON "subscription_plan_version"("plan_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "company_override_legacy_id_key" ON "company_override"("legacy_id");

-- CreateIndex
CREATE INDEX "company_override_company_id_idx" ON "company_override"("company_id");

-- CreateIndex
CREATE INDEX "company_override_company_id_kind_idx" ON "company_override"("company_id", "kind");

-- CreateIndex
CREATE INDEX "company_override_revoked_at_idx" ON "company_override"("revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_feature_definition_legacy_id_key" ON "subscription_feature_definition"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_feature_definition_feature_key_key" ON "subscription_feature_definition"("feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_feature_legacy_id_key" ON "subscription_plan_feature"("legacy_id");

-- CreateIndex
CREATE INDEX "subscription_plan_feature_plan_id_idx" ON "subscription_plan_feature"("plan_id");

-- CreateIndex
CREATE INDEX "subscription_plan_feature_feature_key_idx" ON "subscription_plan_feature"("feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_feature_plan_id_feature_key_key" ON "subscription_plan_feature"("plan_id", "feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "company_membership_legacy_id_key" ON "company_membership"("legacy_id");

-- CreateIndex
CREATE INDEX "company_membership_company_id_idx" ON "company_membership"("company_id");

-- CreateIndex
CREATE INDEX "company_membership_plan_id_idx" ON "company_membership"("plan_id");

-- CreateIndex
CREATE INDEX "company_membership_status_idx" ON "company_membership"("status");

-- CreateIndex
CREATE INDEX "company_membership_end_date_idx" ON "company_membership"("end_date");

-- CreateIndex
CREATE INDEX "company_membership_start_date_idx" ON "company_membership"("start_date");

-- CreateIndex
CREATE UNIQUE INDEX "platform_payment_legacy_id_key" ON "platform_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "platform_payment_company_id_idx" ON "platform_payment"("company_id");

-- CreateIndex
CREATE INDEX "platform_payment_type_idx" ON "platform_payment"("type");

-- CreateIndex
CREATE INDEX "platform_payment_status_idx" ON "platform_payment"("status");

-- CreateIndex
CREATE INDEX "platform_payment_method_idx" ON "platform_payment"("method");

-- CreateIndex
CREATE INDEX "platform_payment_promo_code_id_idx" ON "platform_payment"("promo_code_id");

-- CreateIndex
CREATE INDEX "platform_payment_membership_id_idx" ON "platform_payment"("membership_id");

-- CreateIndex
CREATE INDEX "platform_payment_created_at_idx" ON "platform_payment"("created_at");

-- CreateIndex
CREATE INDEX "platform_payment_reference_id_idx" ON "platform_payment"("reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_legacy_id_key" ON "promo_code"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_code_key" ON "promo_code"("code");

-- CreateIndex
CREATE INDEX "promo_code_is_active_idx" ON "promo_code"("is_active");

-- CreateIndex
CREATE INDEX "promo_code_scope_idx" ON "promo_code"("scope");

-- CreateIndex
CREATE INDEX "promo_code_is_deleted_idx" ON "promo_code"("is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_usage_legacy_id_key" ON "promo_code_usage"("legacy_id");

-- CreateIndex
CREATE INDEX "promo_code_usage_promo_code_id_idx" ON "promo_code_usage"("promo_code_id");

-- CreateIndex
CREATE INDEX "promo_code_usage_company_id_idx" ON "promo_code_usage"("company_id");

-- CreateIndex
CREATE INDEX "promo_code_usage_payment_id_idx" ON "promo_code_usage"("payment_id");

-- CreateIndex
CREATE INDEX "promo_code_usage_used_at_idx" ON "promo_code_usage"("used_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_waafipay_transactions_legacy_id_key" ON "platform_waafipay_transactions"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_waafipay_transactions_reference_id_key" ON "platform_waafipay_transactions"("reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_waafipay_transactions_payment_id_key" ON "platform_waafipay_transactions"("payment_id");

-- CreateIndex
CREATE INDEX "platform_waafipay_transactions_company_id_idx" ON "platform_waafipay_transactions"("company_id");

-- CreateIndex
CREATE INDEX "platform_waafipay_transactions_status_idx" ON "platform_waafipay_transactions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "audit_log_legacy_id_key" ON "audit_log"("legacy_id");

-- CreateIndex
CREATE INDEX "audit_log_action_idx" ON "audit_log"("action");

-- CreateIndex
CREATE INDEX "audit_log_entity_type_idx" ON "audit_log"("entity_type");

-- CreateIndex
CREATE INDEX "audit_log_entity_id_idx" ON "audit_log"("entity_id");

-- CreateIndex
CREATE INDEX "audit_log_user_id_idx" ON "audit_log"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_company_id_idx" ON "audit_log"("company_id");

-- CreateIndex
CREATE INDEX "audit_log_timestamp_idx" ON "audit_log"("timestamp");

-- CreateIndex
CREATE INDEX "audit_log_is_deleted_idx" ON "audit_log"("is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "company_waafipay_settings_legacy_id_key" ON "company_waafipay_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_waafipay_settings_company_id_key" ON "company_waafipay_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "waafipay_transactions_legacy_id_key" ON "waafipay_transactions"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "waafipay_transactions_reference_id_key" ON "waafipay_transactions"("reference_id");

-- CreateIndex
CREATE INDEX "waafipay_transactions_company_id_idx" ON "waafipay_transactions"("company_id");

-- CreateIndex
CREATE INDEX "waafipay_transactions_invoice_id_idx" ON "waafipay_transactions"("invoice_id");

-- CreateIndex
CREATE INDEX "waafipay_transactions_tenant_id_idx" ON "waafipay_transactions"("tenant_id");

-- CreateIndex
CREATE INDEX "waafipay_transactions_status_idx" ON "waafipay_transactions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "waafipay_webhook_events_legacy_id_key" ON "waafipay_webhook_events"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "waafipay_webhook_events_event_id_key" ON "waafipay_webhook_events"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_templates_legacy_id_key" ON "email_templates"("legacy_id");

-- CreateIndex
CREATE INDEX "email_templates_company_id_idx" ON "email_templates"("company_id");

-- CreateIndex
CREATE INDEX "email_templates_company_id_type_idx" ON "email_templates"("company_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_category_legacy_id_key" ON "inventory_category"("legacy_id");

-- CreateIndex
CREATE INDEX "inventory_category_company_id_idx" ON "inventory_category"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_category_name_company_id_key" ON "inventory_category"("name", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_item_legacy_id_key" ON "inventory_item"("legacy_id");

-- CreateIndex
CREATE INDEX "inventory_item_company_id_idx" ON "inventory_item"("company_id");

-- CreateIndex
CREATE INDEX "inventory_item_category_id_idx" ON "inventory_item"("category_id");

-- CreateIndex
CREATE INDEX "inventory_item_name_idx" ON "inventory_item"("name");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_stock_receipt_legacy_id_key" ON "inventory_stock_receipt"("legacy_id");

-- CreateIndex
CREATE INDEX "inventory_stock_receipt_company_id_idx" ON "inventory_stock_receipt"("company_id");

-- CreateIndex
CREATE INDEX "inventory_stock_receipt_item_id_idx" ON "inventory_stock_receipt"("item_id");

-- CreateIndex
CREATE INDEX "inventory_stock_receipt_recorded_by_id_idx" ON "inventory_stock_receipt"("recorded_by_id");

-- CreateIndex
CREATE INDEX "inventory_stock_receipt_received_at_idx" ON "inventory_stock_receipt"("received_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_usage_legacy_id_key" ON "inventory_usage"("legacy_id");

-- CreateIndex
CREATE INDEX "inventory_usage_company_id_idx" ON "inventory_usage"("company_id");

-- CreateIndex
CREATE INDEX "inventory_usage_maintenance_request_id_idx" ON "inventory_usage"("maintenance_request_id");

-- CreateIndex
CREATE INDEX "inventory_usage_item_id_idx" ON "inventory_usage"("item_id");

-- CreateIndex
CREATE INDEX "inventory_usage_recorded_by_id_idx" ON "inventory_usage"("recorded_by_id");

-- CreateIndex
CREATE INDEX "inventory_usage_used_at_idx" ON "inventory_usage"("used_at");

-- CreateIndex
CREATE INDEX "inventory_usage_unit_id_idx" ON "inventory_usage"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_of_measure_legacy_id_key" ON "unit_of_measure"("legacy_id");

-- CreateIndex
CREATE INDEX "unit_of_measure_company_id_idx" ON "unit_of_measure"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_of_measure_name_company_id_key" ON "unit_of_measure"("name", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_batch_legacy_id_key" ON "stock_batch"("legacy_id");

-- CreateIndex
CREATE INDEX "stock_batch_company_id_idx" ON "stock_batch"("company_id");

-- CreateIndex
CREATE INDEX "stock_batch_company_id_item_kind_item_id_received_at_idx" ON "stock_batch"("company_id", "item_kind", "item_id", "received_at");

-- CreateIndex
CREATE INDEX "stock_batch_supplier_id_idx" ON "stock_batch"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_legacy_id_key" ON "supplier"("legacy_id");

-- CreateIndex
CREATE INDEX "supplier_company_id_idx" ON "supplier"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_name_company_id_key" ON "supplier"("name", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bill_legacy_id_key" ON "supplier_bill"("legacy_id");

-- CreateIndex
CREATE INDEX "supplier_bill_company_id_supplier_id_idx" ON "supplier_bill"("company_id", "supplier_id");

-- CreateIndex
CREATE INDEX "supplier_bill_company_id_status_idx" ON "supplier_bill"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bill_company_id_bill_number_key" ON "supplier_bill"("company_id", "bill_number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_legacy_id_key" ON "supplier_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "supplier_payment_company_id_supplier_id_idx" ON "supplier_payment"("company_id", "supplier_id");

-- CreateIndex
CREATE INDEX "supplier_payment_supplier_bill_id_idx" ON "supplier_payment"("supplier_bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_batch_draw_legacy_id_key" ON "stock_batch_draw"("legacy_id");

-- CreateIndex
CREATE INDEX "stock_batch_draw_company_id_idx" ON "stock_batch_draw"("company_id");

-- CreateIndex
CREATE INDEX "stock_batch_draw_batch_id_idx" ON "stock_batch_draw"("batch_id");

-- CreateIndex
CREATE INDEX "stock_batch_draw_source_type_source_id_idx" ON "stock_batch_draw"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "stock_batch_draw_company_id_item_kind_item_id_idx" ON "stock_batch_draw"("company_id", "item_kind", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustment_legacy_id_key" ON "stock_adjustment"("legacy_id");

-- CreateIndex
CREATE INDEX "stock_adjustment_company_id_idx" ON "stock_adjustment"("company_id");

-- CreateIndex
CREATE INDEX "stock_adjustment_company_id_item_kind_item_id_adjusted_at_idx" ON "stock_adjustment"("company_id", "item_kind", "item_id", "adjusted_at");

-- CreateIndex
CREATE INDEX "stock_adjustment_batch_id_idx" ON "stock_adjustment"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_product_category_legacy_id_key" ON "sale_product_category"("legacy_id");

-- CreateIndex
CREATE INDEX "sale_product_category_company_id_idx" ON "sale_product_category"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_product_category_name_company_id_key" ON "sale_product_category"("name", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_product_legacy_id_key" ON "sale_product"("legacy_id");

-- CreateIndex
CREATE INDEX "sale_product_company_id_idx" ON "sale_product"("company_id");

-- CreateIndex
CREATE INDEX "sale_product_category_id_idx" ON "sale_product"("category_id");

-- CreateIndex
CREATE INDEX "sale_product_name_idx" ON "sale_product"("name");

-- CreateIndex
CREATE UNIQUE INDEX "sale_product_stock_receipt_legacy_id_key" ON "sale_product_stock_receipt"("legacy_id");

-- CreateIndex
CREATE INDEX "sale_product_stock_receipt_company_id_idx" ON "sale_product_stock_receipt"("company_id");

-- CreateIndex
CREATE INDEX "sale_product_stock_receipt_product_id_idx" ON "sale_product_stock_receipt"("product_id");

-- CreateIndex
CREATE INDEX "sale_product_stock_receipt_recorded_by_id_idx" ON "sale_product_stock_receipt"("recorded_by_id");

-- CreateIndex
CREATE INDEX "sale_product_stock_receipt_received_at_idx" ON "sale_product_stock_receipt"("received_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sale_legacy_id_key" ON "pos_sale"("legacy_id");

-- CreateIndex
CREATE INDEX "pos_sale_company_id_idx" ON "pos_sale"("company_id");

-- CreateIndex
CREATE INDEX "pos_sale_tenant_id_idx" ON "pos_sale"("tenant_id");

-- CreateIndex
CREATE INDEX "pos_sale_unit_id_idx" ON "pos_sale"("unit_id");

-- CreateIndex
CREATE INDEX "pos_sale_cashier_id_idx" ON "pos_sale"("cashier_id");

-- CreateIndex
CREATE INDEX "pos_sale_sold_at_idx" ON "pos_sale"("sold_at");

-- CreateIndex
CREATE INDEX "pos_sale_payment_status_idx" ON "pos_sale"("payment_status");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sale_company_id_sale_number_key" ON "pos_sale"("company_id", "sale_number");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sale_line_item_legacy_id_key" ON "pos_sale_line_item"("legacy_id");

-- CreateIndex
CREATE INDEX "pos_sale_line_item_company_id_idx" ON "pos_sale_line_item"("company_id");

-- CreateIndex
CREATE INDEX "pos_sale_line_item_sale_id_idx" ON "pos_sale_line_item"("sale_id");

-- CreateIndex
CREATE INDEX "pos_sale_line_item_product_id_idx" ON "pos_sale_line_item"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sale_counter_legacy_id_key" ON "pos_sale_counter"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sale_counter_company_id_key" ON "pos_sale_counter"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_number_counter_legacy_id_key" ON "document_number_counter"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_number_counter_company_id_kind_period_key" ON "document_number_counter"("company_id", "kind", "period");

-- CreateIndex
CREATE UNIQUE INDEX "pos_tenant_payment_legacy_id_key" ON "pos_tenant_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "pos_tenant_payment_company_id_idx" ON "pos_tenant_payment"("company_id");

-- CreateIndex
CREATE INDEX "pos_tenant_payment_tenant_id_idx" ON "pos_tenant_payment"("tenant_id");

-- CreateIndex
CREATE INDEX "pos_tenant_payment_unit_id_idx" ON "pos_tenant_payment"("unit_id");

-- CreateIndex
CREATE INDEX "pos_tenant_payment_recorded_by_id_idx" ON "pos_tenant_payment"("recorded_by_id");

-- CreateIndex
CREATE INDEX "pos_tenant_payment_paid_at_idx" ON "pos_tenant_payment"("paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_legacy_id_key" ON "ledger_account"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_unique_key_key" ON "ledger_account"("unique_key");

-- CreateIndex
CREATE INDEX "ledger_account_company_id_idx" ON "ledger_account"("company_id");

-- CreateIndex
CREATE INDEX "ledger_account_company_id_kind_idx" ON "ledger_account"("company_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_legacy_id_key" ON "journal_entry"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_posting_key_key" ON "journal_entry"("posting_key");

-- CreateIndex
CREATE INDEX "journal_entry_company_id_date_idx" ON "journal_entry"("company_id", "date");

-- CreateIndex
CREATE INDEX "journal_entry_company_id_source_type_source_id_idx" ON "journal_entry"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_line_legacy_id_key" ON "journal_line"("legacy_id");

-- CreateIndex
CREATE INDEX "journal_line_company_id_ledger_account_id_date_idx" ON "journal_line"("company_id", "ledger_account_id", "date");

-- CreateIndex
CREATE INDEX "journal_line_journal_entry_id_idx" ON "journal_line"("journal_entry_id");

-- CreateIndex
CREATE INDEX "journal_line_company_id_building_id_idx" ON "journal_line"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "journal_line_company_id_owner_id_idx" ON "journal_line"("company_id", "owner_id");

-- CreateIndex
CREATE INDEX "journal_line_company_id_supplier_id_idx" ON "journal_line"("company_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "posting_failure_legacy_id_key" ON "posting_failure"("legacy_id");

-- CreateIndex
CREATE INDEX "posting_failure_company_id_created_at_idx" ON "posting_failure"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "posting_failure_company_id_source_type_source_id_idx" ON "posting_failure"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "books_repost_guards_legacy_id_key" ON "books_repost_guards"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "books_alarm_seen_legacy_id_key" ON "books_alarm_seen"("legacy_id");

-- CreateIndex
CREATE INDEX "books_alarm_seen_company_id_seen_at_idx" ON "books_alarm_seen"("company_id", "seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "books_alarm_seen_source_alarm_id_key" ON "books_alarm_seen"("source", "alarm_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_user_invitations_legacy_id_key" ON "platform_user_invitations"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_user_invitations_token_hash_key" ON "platform_user_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "platform_user_invitations_user_id_accepted_at_idx" ON "platform_user_invitations"("user_id", "accepted_at");

-- CreateIndex
CREATE INDEX "platform_user_invitations_email_idx" ON "platform_user_invitations"("email");

-- CreateIndex
CREATE UNIQUE INDEX "books_settings_legacy_id_key" ON "books_settings"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "books_settings_company_id_key" ON "books_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "bulk_utility_bill_legacy_id_key" ON "bulk_utility_bill"("legacy_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_company_id_idx" ON "bulk_utility_bill"("company_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_company_id_status_idx" ON "bulk_utility_bill"("company_id", "status");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_building_id_idx" ON "bulk_utility_bill"("building_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_period_start_idx" ON "bulk_utility_bill"("period_start");

-- CreateIndex
CREATE UNIQUE INDEX "bulk_utility_bill_utility_company_id_building_id_period_key_key" ON "bulk_utility_bill"("utility_company_id", "building_id", "period_key");

-- CreateIndex
CREATE UNIQUE INDEX "bulk_utility_bill_payment_legacy_id_key" ON "bulk_utility_bill_payment"("legacy_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_payment_company_id_idx" ON "bulk_utility_bill_payment"("company_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_payment_bulk_utility_bill_id_idx" ON "bulk_utility_bill_payment"("bulk_utility_bill_id");

-- CreateIndex
CREATE INDEX "bulk_utility_bill_payment_paid_at_idx" ON "bulk_utility_bill_payment"("paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "pm_rental_units_legacy_id_key" ON "pm_rental_units"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_rental_units_company_id_unit_id_idx" ON "pm_rental_units"("company_id", "unit_id");

-- CreateIndex
CREATE INDEX "pm_rental_units_unit_id_effective_to_idx" ON "pm_rental_units"("unit_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "sales_inventory_items_legacy_id_key" ON "sales_inventory_items"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_inventory_items_company_id_unit_id_idx" ON "sales_inventory_items"("company_id", "unit_id");

-- CreateIndex
CREATE INDEX "sales_inventory_items_unit_id_effective_to_idx" ON "sales_inventory_items"("unit_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "sales_listings_legacy_id_key" ON "sales_listings"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_listings_company_id_state_idx" ON "sales_listings"("company_id", "state");

-- CreateIndex
CREATE INDEX "sales_listings_sales_inventory_item_id_state_idx" ON "sales_listings"("sales_inventory_item_id", "state");

-- CreateIndex
CREATE INDEX "sales_listings_unit_id_idx" ON "sales_listings"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_associations_legacy_id_key" ON "assoc_associations"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_associations_company_id_idx" ON "assoc_associations"("company_id");

-- CreateIndex
CREATE INDEX "assoc_associations_property_id_idx" ON "assoc_associations"("property_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_units_legacy_id_key" ON "assoc_units"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_units_company_id_idx" ON "assoc_units"("company_id");

-- CreateIndex
CREATE INDEX "assoc_units_association_id_effective_to_idx" ON "assoc_units"("association_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_units_unit_id_effective_to_idx" ON "assoc_units"("unit_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_quotas_legacy_id_key" ON "assoc_quotas"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_quotas_company_id_idx" ON "assoc_quotas"("company_id");

-- CreateIndex
CREATE INDEX "assoc_quotas_association_id_effective_to_idx" ON "assoc_quotas"("association_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_quotas_unit_id_idx" ON "assoc_quotas"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_quotas_association_id_version_unit_id_key" ON "assoc_quotas"("association_id", "version", "unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_deals_legacy_id_key" ON "sales_deals"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_deals_company_id_state_idx" ON "sales_deals"("company_id", "state");

-- CreateIndex
CREATE INDEX "sales_deals_listing_id_idx" ON "sales_deals"("listing_id");

-- CreateIndex
CREATE INDEX "sales_deals_unit_id_idx" ON "sales_deals"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_budgets_legacy_id_key" ON "assoc_budgets"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_budgets_association_id_period_start_idx" ON "assoc_budgets"("association_id", "period_start");

-- CreateIndex
CREATE INDEX "assoc_budgets_company_id_association_id_idx" ON "assoc_budgets"("company_id", "association_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_runs_legacy_id_key" ON "assoc_levy_runs"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levy_runs_company_id_association_id_idx" ON "assoc_levy_runs"("company_id", "association_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_runs_association_id_period_start_key" ON "assoc_levy_runs"("association_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levies_legacy_id_key" ON "assoc_levies"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levies_company_id_association_id_period_start_idx" ON "assoc_levies"("company_id", "association_id", "period_start");

-- CreateIndex
CREATE INDEX "assoc_levies_company_id_person_id_idx" ON "assoc_levies"("company_id", "person_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levies_association_id_levy_number_key" ON "assoc_levies"("association_id", "levy_number");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levies_levy_run_id_unit_id_person_id_key" ON "assoc_levies"("levy_run_id", "unit_id", "person_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_reconciliations_legacy_id_key" ON "assoc_reconciliations"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_reconciliations_company_id_association_id_period_star_idx" ON "assoc_reconciliations"("company_id", "association_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_payments_legacy_id_key" ON "assoc_levy_payments"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levy_payments_company_id_association_id_person_id_idx" ON "assoc_levy_payments"("company_id", "association_id", "person_id");

-- CreateIndex
CREATE INDEX "assoc_levy_payments_company_id_gateway_reference_idx" ON "assoc_levy_payments"("company_id", "gateway_reference");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_payments_association_id_receipt_number_key" ON "assoc_levy_payments"("association_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_allocations_legacy_id_key" ON "assoc_levy_allocations"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levy_allocations_company_id_levy_id_idx" ON "assoc_levy_allocations"("company_id", "levy_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_allocations_levy_payment_id_sequence_key" ON "assoc_levy_allocations"("levy_payment_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "sales_deal_events_legacy_id_key" ON "sales_deal_events"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_deal_events_deal_id_created_at_idx" ON "sales_deal_events"("deal_id", "created_at");

-- CreateIndex
CREATE INDEX "sales_deal_events_company_id_idx" ON "sales_deal_events"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_deal_documents_legacy_id_key" ON "sales_deal_documents"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_deal_documents_deal_id_idx" ON "sales_deal_documents"("deal_id");

-- CreateIndex
CREATE INDEX "sales_deal_documents_document_id_idx" ON "sales_deal_documents"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_chains_legacy_id_key" ON "sales_title_chains"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_title_chains_company_id_idx" ON "sales_title_chains"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_chains_unit_id_key" ON "sales_title_chains"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_links_legacy_id_key" ON "sales_title_links"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_title_links_company_id_idx" ON "sales_title_links"("company_id");

-- CreateIndex
CREATE INDEX "sales_title_links_owner_person_id_idx" ON "sales_title_links"("owner_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_links_title_chain_id_sequence_key" ON "sales_title_links"("title_chain_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_evidence_legacy_id_key" ON "sales_title_evidence"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_title_evidence_company_id_idx" ON "sales_title_evidence"("company_id");

-- CreateIndex
CREATE INDEX "sales_title_evidence_title_chain_id_idx" ON "sales_title_evidence"("title_chain_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_holds_legacy_id_key" ON "sales_title_holds"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_title_holds_company_id_status_idx" ON "sales_title_holds"("company_id", "status");

-- CreateIndex
CREATE INDEX "sales_title_holds_unit_id_idx" ON "sales_title_holds"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_title_holds_deal_id_fingerprint_key" ON "sales_title_holds"("deal_id", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "platform_entitlements_legacy_id_key" ON "platform_entitlements"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_entitlements_company_id_capability_key" ON "platform_entitlements"("company_id", "capability");

-- CreateIndex
CREATE UNIQUE INDEX "platform_entitlement_changes_legacy_id_key" ON "platform_entitlement_changes"("legacy_id");

-- CreateIndex
CREATE INDEX "platform_entitlement_changes_entitlement_id_at_idx" ON "platform_entitlement_changes"("entitlement_id", "at");

-- CreateIndex
CREATE INDEX "platform_entitlement_changes_company_id_capability_at_idx" ON "platform_entitlement_changes"("company_id", "capability", "at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_user_module_access_legacy_id_key" ON "platform_user_module_access"("legacy_id");

-- CreateIndex
CREATE INDEX "platform_user_module_access_company_id_capability_idx" ON "platform_user_module_access"("company_id", "capability");

-- CreateIndex
CREATE UNIQUE INDEX "platform_user_module_access_user_id_capability_key" ON "platform_user_module_access"("user_id", "capability");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_exclusions_legacy_id_key" ON "assoc_levy_exclusions"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levy_exclusions_company_id_association_id_idx" ON "assoc_levy_exclusions"("company_id", "association_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_exclusions_association_id_period_start_unit_id_key" ON "assoc_levy_exclusions"("association_id", "period_start", "unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_budget_months_legacy_id_key" ON "assoc_budget_months"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_budget_months_association_id_month_key" ON "assoc_budget_months"("association_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_levy_reopenings_legacy_id_key" ON "assoc_levy_reopenings"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_levy_reopenings_company_id_levy_id_idx" ON "assoc_levy_reopenings"("company_id", "levy_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_reconciliation_resolutions_legacy_id_key" ON "assoc_reconciliation_resolutions"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_reconciliation_resolutions_company_id_association_id_idx" ON "assoc_reconciliation_resolutions"("company_id", "association_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_reconciliation_resolutions_reconciliation_id_key" ON "assoc_reconciliation_resolutions"("reconciliation_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_budget_cancellations_legacy_id_key" ON "assoc_budget_cancellations"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_budget_cancellations_budget_id_key" ON "assoc_budget_cancellations"("budget_id");

-- CreateIndex
CREATE INDEX "assoc_budget_cancellations_company_id_association_id_idx" ON "assoc_budget_cancellations"("company_id", "association_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_reservations_legacy_id_key" ON "pm_reservations"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_reservations_company_id_state_idx" ON "pm_reservations"("company_id", "state");

-- CreateIndex
CREATE INDEX "pm_reservations_unit_id_state_idx" ON "pm_reservations"("unit_id", "state");

-- CreateIndex
CREATE INDEX "pm_reservations_person_id_idx" ON "pm_reservations"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_reservation_links_legacy_id_key" ON "pm_reservation_links"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_reservation_links_token_hash_key" ON "pm_reservation_links"("token_hash");

-- CreateIndex
CREATE INDEX "pm_reservation_links_company_id_unit_id_idx" ON "pm_reservation_links"("company_id", "unit_id");

-- CreateIndex
CREATE INDEX "pm_reservation_links_person_id_idx" ON "pm_reservation_links"("person_id");

-- CreateIndex
CREATE INDEX "pm_reservation_links_company_id_used_at_idx" ON "pm_reservation_links"("company_id", "used_at");

-- CreateIndex
CREATE UNIQUE INDEX "pm_reservation_events_legacy_id_key" ON "pm_reservation_events"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_reservation_events_reservation_id_created_at_idx" ON "pm_reservation_events"("reservation_id", "created_at");

-- CreateIndex
CREATE INDEX "pm_reservation_events_company_id_idx" ON "pm_reservation_events"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_unit_letting_guards_legacy_id_key" ON "pm_unit_letting_guards"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_building_attachments_legacy_id_key" ON "pm_building_attachments"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_building_attachments_company_id_building_id_idx" ON "pm_building_attachments"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "pm_building_attachments_building_id_effective_to_idx" ON "pm_building_attachments"("building_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "pm_building_attachments_company_id_building_id_open_slot_key" ON "pm_building_attachments"("company_id", "building_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "pm_building_owners_legacy_id_key" ON "pm_building_owners"("legacy_id");

-- CreateIndex
CREATE INDEX "pm_building_owners_company_id_building_id_idx" ON "pm_building_owners"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "pm_building_owners_building_id_effective_to_idx" ON "pm_building_owners"("building_id", "effective_to");

-- CreateIndex
CREATE INDEX "pm_building_owners_company_id_owner_person_id_idx" ON "pm_building_owners"("company_id", "owner_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "pm_building_owners_company_id_building_id_open_slot_key" ON "pm_building_owners"("company_id", "building_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "sales_building_attachments_legacy_id_key" ON "sales_building_attachments"("legacy_id");

-- CreateIndex
CREATE INDEX "sales_building_attachments_company_id_building_id_idx" ON "sales_building_attachments"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "sales_building_attachments_building_id_effective_to_idx" ON "sales_building_attachments"("building_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "sales_building_attachments_company_id_building_id_open_slot_key" ON "sales_building_attachments"("company_id", "building_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_building_attachments_legacy_id_key" ON "assoc_building_attachments"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_building_attachments_company_id_building_id_idx" ON "assoc_building_attachments"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "assoc_building_attachments_building_id_effective_to_idx" ON "assoc_building_attachments"("building_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_building_attachments_association_id_effective_to_idx" ON "assoc_building_attachments"("association_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_building_attachments_company_id_building_id_open_slot_key" ON "assoc_building_attachments"("company_id", "building_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_shared_parts_legacy_id_key" ON "assoc_shared_parts"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_shared_parts_company_id_building_id_idx" ON "assoc_shared_parts"("company_id", "building_id");

-- CreateIndex
CREATE INDEX "assoc_shared_parts_attachment_id_effective_to_idx" ON "assoc_shared_parts"("attachment_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_shared_parts_association_id_effective_to_idx" ON "assoc_shared_parts"("association_id", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "assoc_committee_members_legacy_id_key" ON "assoc_committee_members"("legacy_id");

-- CreateIndex
CREATE INDEX "assoc_committee_members_company_id_idx" ON "assoc_committee_members"("company_id");

-- CreateIndex
CREATE INDEX "assoc_committee_members_attachment_id_effective_to_idx" ON "assoc_committee_members"("attachment_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_committee_members_association_id_effective_to_idx" ON "assoc_committee_members"("association_id", "effective_to");

-- CreateIndex
CREATE INDEX "assoc_committee_members_person_id_idx" ON "assoc_committee_members"("person_id");

-- CreateIndex
CREATE INDEX "utility_company_building_building_id_idx" ON "utility_company_building"("building_id");

-- CreateIndex
CREATE INDEX "user_utility_company_utility_company_id_idx" ON "user_utility_company"("utility_company_id");

-- CreateIndex
CREATE INDEX "promo_code_company_company_id_idx" ON "promo_code_company"("company_id");

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_current_plan_id_fkey" FOREIGN KEY ("current_plan_id") REFERENCES "subscription_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_current_membership_id_fkey" FOREIGN KEY ("current_membership_id") REFERENCES "company_membership"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "utility_company" ADD CONSTRAINT "utility_company_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company" ADD CONSTRAINT "utility_company_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_customer" ADD CONSTRAINT "utility_customer_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_customer" ADD CONSTRAINT "utility_customer_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_customer" ADD CONSTRAINT "utility_customer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_customer" ADD CONSTRAINT "utility_customer_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_customer" ADD CONSTRAINT "utility_customer_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_utility_customer_id_fkey" FOREIGN KEY ("utility_customer_id") REFERENCES "utility_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_bill" ADD CONSTRAINT "utility_bill_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_pdf_settings" ADD CONSTRAINT "company_pdf_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_pdf_settings" ADD CONSTRAINT "utility_company_pdf_settings_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_pdf_settings" ADD CONSTRAINT "utility_company_pdf_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignment" ADD CONSTRAINT "staff_assignment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignment" ADD CONSTRAINT "staff_assignment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignment" ADD CONSTRAINT "staff_assignment_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "facility"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_unit_type_id_fkey" FOREIGN KEY ("unit_type_id") REFERENCES "unit_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership" ADD CONSTRAINT "ownership_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership" ADD CONSTRAINT "ownership_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_fee_settings" ADD CONSTRAINT "unit_fee_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_fee_settings" ADD CONSTRAINT "unit_fee_settings_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_fee_settings" ADD CONSTRAINT "unit_fee_settings_mandate_id_fkey" FOREIGN KEY ("mandate_id") REFERENCES "pm_management_mandates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_ledger_transaction" ADD CONSTRAINT "owner_ledger_transaction_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_ledger_transaction" ADD CONSTRAINT "owner_ledger_transaction_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_ledger_transaction" ADD CONSTRAINT "owner_ledger_transaction_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_ledger_transaction" ADD CONSTRAINT "owner_ledger_transaction_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_request" ADD CONSTRAINT "maintenance_request_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_request" ADD CONSTRAINT "maintenance_request_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_request" ADD CONSTRAINT "maintenance_request_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_request" ADD CONSTRAINT "maintenance_request_reported_by_id_fkey" FOREIGN KEY ("reported_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_request" ADD CONSTRAINT "maintenance_request_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_sms_settings" ADD CONSTRAINT "company_sms_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_whats_app_settings" ADD CONSTRAINT "company_whats_app_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_sms_settings" ADD CONSTRAINT "utility_company_sms_settings_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_sms_settings" ADD CONSTRAINT "utility_company_sms_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_whats_app_settings" ADD CONSTRAINT "utility_company_whats_app_settings_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_whats_app_settings" ADD CONSTRAINT "utility_company_whats_app_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_integration_settings" ADD CONSTRAINT "utility_company_integration_settings_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_integration_settings" ADD CONSTRAINT "utility_company_integration_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_batch" ADD CONSTRAINT "sms_batch_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_batch" ADD CONSTRAINT "sms_batch_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_batch" ADD CONSTRAINT "sms_batch_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "sms_batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_message" ADD CONSTRAINT "outbound_message_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_message" ADD CONSTRAINT "outbound_message_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_demo_message" ADD CONSTRAINT "scheduled_demo_message_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant" ADD CONSTRAINT "tenant_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant" ADD CONSTRAINT "tenant_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease" ADD CONSTRAINT "lease_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease" ADD CONSTRAINT "lease_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_tenant" ADD CONSTRAINT "lease_tenant_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_tenant" ADD CONSTRAINT "lease_tenant_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_tenant" ADD CONSTRAINT "lease_tenant_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rent_schedule" ADD CONSTRAINT "rent_schedule_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rent_schedule" ADD CONSTRAINT "rent_schedule_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_category" ADD CONSTRAINT "expense_category_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_category" ADD CONSTRAINT "expense_category_ledger_account_id_fkey" FOREIGN KEY ("ledger_account_id") REFERENCES "ledger_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_maintenance_request_id_fkey" FOREIGN KEY ("maintenance_request_id") REFERENCES "maintenance_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_method" ADD CONSTRAINT "payment_method_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_charge" ADD CONSTRAINT "utility_charge_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_reminder" ADD CONSTRAINT "invoice_reminder_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_reminder" ADD CONSTRAINT "invoice_reminder_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_reminder" ADD CONSTRAINT "invoice_reminder_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_reminder" ADD CONSTRAINT "invoice_reminder_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_payment" ADD CONSTRAINT "financial_payment_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice" ADD CONSTRAINT "owner_invoice_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice" ADD CONSTRAINT "owner_invoice_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_line" ADD CONSTRAINT "owner_invoice_line_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_line" ADD CONSTRAINT "owner_invoice_line_owner_invoice_id_fkey" FOREIGN KEY ("owner_invoice_id") REFERENCES "owner_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_line" ADD CONSTRAINT "owner_invoice_line_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_owner_invoice_id_fkey" FOREIGN KEY ("owner_invoice_id") REFERENCES "owner_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invoice_payment" ADD CONSTRAINT "owner_invoice_payment_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit" ADD CONSTRAINT "bank_deposit_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit" ADD CONSTRAINT "bank_deposit_from_account_id_fkey" FOREIGN KEY ("from_account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_deposit" ADD CONSTRAINT "bank_deposit_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_transaction" ADD CONSTRAINT "account_transaction_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_transaction" ADD CONSTRAINT "account_transaction_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "designation" ADD CONSTRAINT "designation_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allowance" ADD CONSTRAINT "allowance_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deduction" ADD CONSTRAINT "deduction_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_designation_id_fkey" FOREIGN KEY ("designation_id") REFERENCES "designation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee" ADD CONSTRAINT "employee_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure" ADD CONSTRAINT "salary_structure_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure" ADD CONSTRAINT "salary_structure_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_allowance" ADD CONSTRAINT "salary_structure_allowance_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_allowance" ADD CONSTRAINT "salary_structure_allowance_allowance_id_fkey" FOREIGN KEY ("allowance_id") REFERENCES "allowance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_allowance" ADD CONSTRAINT "salary_structure_allowance_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_deduction" ADD CONSTRAINT "salary_structure_deduction_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_deduction" ADD CONSTRAINT "salary_structure_deduction_deduction_id_fkey" FOREIGN KEY ("deduction_id") REFERENCES "deduction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_deduction" ADD CONSTRAINT "salary_structure_deduction_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advance" ADD CONSTRAINT "salary_advance_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advance" ADD CONSTRAINT "salary_advance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advance" ADD CONSTRAINT "salary_advance_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll" ADD CONSTRAINT "payroll_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_line" ADD CONSTRAINT "payroll_line_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_line" ADD CONSTRAINT "payroll_line_payroll_id_fkey" FOREIGN KEY ("payroll_id") REFERENCES "payroll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_line" ADD CONSTRAINT "payroll_line_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_line" ADD CONSTRAINT "payroll_line_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_line" ADD CONSTRAINT "payroll_line_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_payroll_id_fkey" FOREIGN KEY ("payroll_id") REFERENCES "payroll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_payroll_line_id_fkey" FOREIGN KEY ("payroll_line_id") REFERENCES "payroll_line"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plan_version" ADD CONSTRAINT "subscription_plan_version_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_override" ADD CONSTRAINT "company_override_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plan_feature" ADD CONSTRAINT "subscription_plan_feature_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_plan_feature" ADD CONSTRAINT "subscription_plan_feature_feature_key_fkey" FOREIGN KEY ("feature_key") REFERENCES "subscription_feature_definition"("feature_key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_membership" ADD CONSTRAINT "company_membership_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_membership" ADD CONSTRAINT "company_membership_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "subscription_plan_version"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_membership" ADD CONSTRAINT "company_membership_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_payment" ADD CONSTRAINT "platform_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_payment" ADD CONSTRAINT "platform_payment_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_code"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_payment" ADD CONSTRAINT "platform_payment_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "company_membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_usage" ADD CONSTRAINT "promo_code_usage_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_code"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_usage" ADD CONSTRAINT "promo_code_usage_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_usage" ADD CONSTRAINT "promo_code_usage_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "platform_payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_waafipay_transactions" ADD CONSTRAINT "platform_waafipay_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_waafipay_transactions" ADD CONSTRAINT "platform_waafipay_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "platform_payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_waafipay_settings" ADD CONSTRAINT "company_waafipay_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waafipay_transactions" ADD CONSTRAINT "waafipay_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_category" ADD CONSTRAINT "inventory_category_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "inventory_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_base_unit_id_fkey" FOREIGN KEY ("base_unit_id") REFERENCES "unit_of_measure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_buying_unit_id_fkey" FOREIGN KEY ("buying_unit_id") REFERENCES "unit_of_measure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_receipt" ADD CONSTRAINT "inventory_stock_receipt_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_receipt" ADD CONSTRAINT "inventory_stock_receipt_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_receipt" ADD CONSTRAINT "inventory_stock_receipt_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_usage" ADD CONSTRAINT "inventory_usage_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_usage" ADD CONSTRAINT "inventory_usage_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_usage" ADD CONSTRAINT "inventory_usage_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_usage" ADD CONSTRAINT "inventory_usage_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_usage" ADD CONSTRAINT "inventory_usage_maintenance_request_id_fkey" FOREIGN KEY ("maintenance_request_id") REFERENCES "maintenance_request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_of_measure" ADD CONSTRAINT "unit_of_measure_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch" ADD CONSTRAINT "stock_batch_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch" ADD CONSTRAINT "stock_batch_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch" ADD CONSTRAINT "stock_batch_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_supplier_bill_id_fkey" FOREIGN KEY ("supplier_bill_id") REFERENCES "supplier_bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch_draw" ADD CONSTRAINT "stock_batch_draw_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch_draw" ADD CONSTRAINT "stock_batch_draw_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "stock_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "stock_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product_category" ADD CONSTRAINT "sale_product_category_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product" ADD CONSTRAINT "sale_product_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product" ADD CONSTRAINT "sale_product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "sale_product_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product" ADD CONSTRAINT "sale_product_base_unit_id_fkey" FOREIGN KEY ("base_unit_id") REFERENCES "unit_of_measure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product" ADD CONSTRAINT "sale_product_buying_unit_id_fkey" FOREIGN KEY ("buying_unit_id") REFERENCES "unit_of_measure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product_stock_receipt" ADD CONSTRAINT "sale_product_stock_receipt_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product_stock_receipt" ADD CONSTRAINT "sale_product_stock_receipt_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "sale_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_product_stock_receipt" ADD CONSTRAINT "sale_product_stock_receipt_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_paid_into_account_id_fkey" FOREIGN KEY ("paid_into_account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale" ADD CONSTRAINT "pos_sale_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_line_item" ADD CONSTRAINT "pos_sale_line_item_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_line_item" ADD CONSTRAINT "pos_sale_line_item_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos_sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_line_item" ADD CONSTRAINT "pos_sale_line_item_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "sale_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_paid_into_account_id_fkey" FOREIGN KEY ("paid_into_account_id") REFERENCES "account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_tenant_payment" ADD CONSTRAINT "pos_tenant_payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_ledger_account_id_fkey" FOREIGN KEY ("ledger_account_id") REFERENCES "ledger_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_repost_guards" ADD CONSTRAINT "books_repost_guards_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill" ADD CONSTRAINT "bulk_utility_bill_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill" ADD CONSTRAINT "bulk_utility_bill_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill" ADD CONSTRAINT "bulk_utility_bill_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill" ADD CONSTRAINT "bulk_utility_bill_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill_payment" ADD CONSTRAINT "bulk_utility_bill_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill_payment" ADD CONSTRAINT "bulk_utility_bill_payment_bulk_utility_bill_id_fkey" FOREIGN KEY ("bulk_utility_bill_id") REFERENCES "bulk_utility_bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill_payment" ADD CONSTRAINT "bulk_utility_bill_payment_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_utility_bill_payment" ADD CONSTRAINT "bulk_utility_bill_payment_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_building" ADD CONSTRAINT "utility_company_building_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "utility_company_building" ADD CONSTRAINT "utility_company_building_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "building"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_utility_company" ADD CONSTRAINT "user_utility_company_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_utility_company" ADD CONSTRAINT "user_utility_company_utility_company_id_fkey" FOREIGN KEY ("utility_company_id") REFERENCES "utility_company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_company" ADD CONSTRAINT "promo_code_company_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_code"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_company" ADD CONSTRAINT "promo_code_company_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

