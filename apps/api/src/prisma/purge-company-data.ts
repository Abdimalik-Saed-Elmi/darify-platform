/**
 * Deletes all application data except:
 * - Users with role GLOBAL_ADMIN
 * - PlatformIntegrationSettings (global integration settings)
 *
 * Usage:
 *   npm run db:purge -- --confirm
 */
import { UserRole } from "@prisma/client";
import prisma from "../lib/prisma";

const CONFIRM = process.argv.includes("--confirm");

async function deleteAll(label: string, fn: () => Promise<{ count: number }>) {
  const result = await fn();
  console.log(`  ${label}: ${result.count}`);
  return result.count;
}

async function main() {
  if (!CONFIRM) {
    console.error(
      "Refusing to run without --confirm. This permanently deletes company and tenant data.",
    );
    console.error("  npm run db:purge -- --confirm");
    process.exit(1);
  }

  const globalAdmins = await prisma.user.findMany({
    where: { role: UserRole.GLOBAL_ADMIN, isDeleted: false },
    select: { id: true, email: true },
  });

  if (globalAdmins.length === 0) {
    console.error("No GLOBAL_ADMIN user found. Aborting to avoid locking you out.");
    process.exit(1);
  }

  const keepUserIds = globalAdmins.map((u) => u.id);
  console.log(
    `Keeping ${globalAdmins.length} global admin(s): ${globalAdmins.map((u) => u.email).join(", ")}`,
  );

  const platformSettings = await prisma.platformIntegrationSettings.count();
  console.log(`Keeping PlatformIntegrationSettings: ${platformSettings} row(s)`);

  console.log("\nDeleting data…");

  await deleteAll("Payslip", () => prisma.payslip.deleteMany());
  await deleteAll("PayrollLine", () => prisma.payrollLine.deleteMany());
  await deleteAll("Payroll", () => prisma.payroll.deleteMany());
  await deleteAll("SalaryAdvance", () => prisma.salaryAdvance.deleteMany());
  await deleteAll("SalaryStructureAllowance", () =>
    prisma.salaryStructureAllowance.deleteMany(),
  );
  await deleteAll("SalaryStructureDeduction", () =>
    prisma.salaryStructureDeduction.deleteMany(),
  );
  await deleteAll("SalaryStructure", () => prisma.salaryStructure.deleteMany());
  await deleteAll("Employee", () => prisma.employee.deleteMany());
  await deleteAll("Allowance", () => prisma.allowance.deleteMany());
  await deleteAll("Deduction", () => prisma.deduction.deleteMany());
  await deleteAll("Designation", () => prisma.designation.deleteMany());
  await deleteAll("AccountTransaction", () => prisma.accountTransaction.deleteMany());
  await deleteAll("BankDeposit", () => prisma.bankDeposit.deleteMany());
  await deleteAll("FinancialPayment", () => prisma.financialPayment.deleteMany());
  await deleteAll("UtilityCharge", () => prisma.utilityCharge.deleteMany());
  await deleteAll("OutboundMessage", () => prisma.outboundMessage.deleteMany());
  await deleteAll("InvoiceReminder", () => prisma.invoiceReminder.deleteMany());
  await deleteAll("Invoice", () => prisma.invoice.deleteMany());
  await deleteAll("PaymentMethod", () => prisma.paymentMethod.deleteMany());
  await deleteAll("Account", () => prisma.account.deleteMany());
  await deleteAll("RentPayment", () =>
    // Model removed (ADR 0001); clear any leftover collection documents.
    prisma
      .$runCommandRaw({ delete: "RentPayment", deletes: [{ q: {}, limit: 0 }] })
      .then((r) => ({ count: Number((r as { n?: number }).n ?? 0) })),
  );
  await deleteAll("RentSchedule", () => prisma.rentSchedule.deleteMany());
  await deleteAll("LeaseTenant", () => prisma.leaseTenant.deleteMany());
  await deleteAll("Lease", () => prisma.lease.deleteMany());
  await deleteAll("Tenant", () => prisma.tenant.deleteMany());
  await deleteAll("BulkUtilityBillPayment", () => prisma.bulkUtilityBillPayment.deleteMany());
  await deleteAll("BulkUtilityBill", () => prisma.bulkUtilityBill.deleteMany());
  await deleteAll("UtilityBill", () => prisma.utilityBill.deleteMany());
  await deleteAll("UtilityCustomer", () => prisma.utilityCustomer.deleteMany());
  await deleteAll("UtilityCompanySmsSettings", () =>
    prisma.utilityCompanySmsSettings.deleteMany(),
  );
  await deleteAll("UtilityCompanyWhatsAppSettings", () =>
    prisma.utilityCompanyWhatsAppSettings.deleteMany(),
  );
  await deleteAll("UtilityCompanyIntegrationSettings", () =>
    prisma.utilityCompanyIntegrationSettings.deleteMany(),
  );
  await deleteAll("UtilityCompany", () => prisma.utilityCompany.deleteMany());
  await deleteAll("JournalLine", () => prisma.journalLine.deleteMany());
  await deleteAll("JournalEntry", () => prisma.journalEntry.deleteMany());
  await deleteAll("Expense", () => prisma.expense.deleteMany());
  await deleteAll("ExpenseCategory", () => prisma.expenseCategory.deleteMany());
  await deleteAll("LedgerAccount", () => prisma.ledgerAccount.deleteMany());
  await deleteAll("BooksSettings", () => prisma.booksSettings.deleteMany());
  await deleteAll("StockBatchDraw", () => prisma.stockBatchDraw.deleteMany());
  await deleteAll("StockBatch", () => prisma.stockBatch.deleteMany());
  await deleteAll("InventoryUsage", () => prisma.inventoryUsage.deleteMany());
  await deleteAll("InventoryStockReceipt", () => prisma.inventoryStockReceipt.deleteMany());
  await deleteAll("InventoryItem", () => prisma.inventoryItem.deleteMany());
  await deleteAll("InventoryCategory", () => prisma.inventoryCategory.deleteMany());
  await deleteAll("PosSaleLineItem", () => prisma.posSaleLineItem.deleteMany());
  await deleteAll("PosSale", () => prisma.posSale.deleteMany());
  await deleteAll("PosSaleCounter", () => prisma.posSaleCounter.deleteMany());
  await deleteAll("PosTenantPayment", () => prisma.posTenantPayment.deleteMany());
  await deleteAll("SaleProductStockReceipt", () => prisma.saleProductStockReceipt.deleteMany());
  await deleteAll("SaleProduct", () => prisma.saleProduct.deleteMany());
  await deleteAll("SaleProductCategory", () => prisma.saleProductCategory.deleteMany());
  await deleteAll("UnitOfMeasure", () => prisma.unitOfMeasure.deleteMany());
  await deleteAll("NotificationDelivery", () => prisma.notificationDelivery.deleteMany());
  await deleteAll("Notification", () => prisma.notification.deleteMany());
  await deleteAll("MaintenanceRequest", () => prisma.maintenanceRequest.deleteMany());
  await deleteAll("OwnerLedgerTransaction", () => prisma.ownerLedgerTransaction.deleteMany());
  await deleteAll("UnitFeeSettings", () => prisma.unitFeeSettings.deleteMany());
  await deleteAll("ManagementMandate", () => prisma.managementMandate.deleteMany());
  await deleteAll("Ownership", () => prisma.ownership.deleteMany());
  await deleteAll("Document", () => prisma.document.deleteMany());
  await deleteAll("SmsMessage", () => prisma.smsMessage.deleteMany());
  await deleteAll("SmsBatch", () => prisma.smsBatch.deleteMany());
  await deleteAll("StaffAssignment", () => prisma.staffAssignment.deleteMany());
  await deleteAll("Unit", () => prisma.unit.deleteMany());
  await deleteAll("UnitType", () => prisma.unitType.deleteMany());
  await deleteAll("Facility", () => prisma.facility.deleteMany());
  await deleteAll("Building", () => prisma.building.deleteMany());
  await deleteAll("CompanySmsSettings", () => prisma.companySmsSettings.deleteMany());
  await deleteAll("CompanyWhatsAppSettings", () =>
    prisma.companyWhatsAppSettings.deleteMany(),
  );
  await deleteAll("CompanyPdfSettings", () => prisma.companyPdfSettings.deleteMany());
  await deleteAll("CompanySettings", () => prisma.companySettings.deleteMany());
  await prisma.company.updateMany({ data: { currentPlanId: null, currentMembershipId: null } });
  await deleteAll("CompanyMembership", () => prisma.companyMembership.deleteMany());
  await deleteAll("Company", () => prisma.company.deleteMany());
  await deleteAll("AuditLog", () => prisma.auditLog.deleteMany());
  await deleteAll("User (non-global)", () =>
    prisma.user.deleteMany({
      where: { id: { notIn: keepUserIds } },
    }),
  );

  const remaining = {
    users: await prisma.user.count(),
    companies: await prisma.company.count(),
    platformSettings: await prisma.platformIntegrationSettings.count(),
  };

  console.log("\nDone. Remaining:");
  console.log(`  Users: ${remaining.users}`);
  console.log(`  Companies: ${remaining.companies}`);
  console.log(`  PlatformIntegrationSettings: ${remaining.platformSettings}`);
}

main()
  .catch((e) => {
    console.error("Purge failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
