| flag | verb | /api/manager path | handler | names a tenant | scope check seen |
|---|---|---|---|---|---|
|  | GET | /dashboard | getManagerDashboard | - | own |
|  | GET | /communication | getManagerCommunication | - | own |
|  | GET | /financials | getManagerFinancialsOverview | - | own |
|  | GET | /users | getCompanyUsers (controller/admin/user/CompanyUsers.Controller.ts) | no | NONE |
| FLAG | POST | /users | createCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | yes | NONE |
|  | GET | /users/:userId | getCompanyUserById (controller/admin/user/CompanyUsers.Controller.ts) | no | NONE |
|  | PUT | /users/:userId | updateCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | yes | managerScope |
|  | PATCH | /users/:userId/two-factor | toggleCompanyUserTwoFactor (controller/admin/user/CompanyUsers.Controller.ts) | no | NONE |
|  | PATCH | /users/:userId/status | toggleCompanyUserStatus (controller/admin/user/CompanyUsers.Controller.ts) | no | NONE |
|  | DELETE | /users/:userId | deleteCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | no | NONE |
|  | GET | /units/:unitId/leases | listLeasesForUnit (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/leases | createLeaseForUnit (controller/admin/lease/LeaseController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /units/:unitId/ownerships | listOwnershipsForUnit (controller/admin/unit/OwnershipController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/ownerships | createOwnershipForUnit (controller/admin/unit/OwnershipController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/owners/bootstrap | bootstrapOwnerForUnit (controller/admin/owner/OwnerController.ts) | no | NONE |
|  | GET | /units/:unitId/assignment | getUnitAssignment (controller/admin/owner/UnitAssignmentController.ts) | yes | denyIfManagerBuildingDenied |
|  | PUT | /units/:unitId/assignment | upsertUnitAssignment (controller/admin/owner/UnitAssignmentController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /units/:unitId/fee-settings | getUnitFeeSettings (controller/admin/owner/UnitFeeSettingsController.ts) | no | denyIfManagerBuildingDenied |
|  | PUT | /units/:unitId/fee-settings | upsertUnitFeeSettings (controller/admin/owner/UnitFeeSettingsController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /unit-assignments | listUnitAssignments (controller/admin/owner/UnitAssignmentController.ts) | yes | managerBuildingIdFilter |
|  | PUT | /ownerships/:ownershipId | updateOwnership (controller/admin/unit/OwnershipController.ts) | no | denyIfManagerBuildingDenied |
|  | DELETE | /ownerships/:ownershipId | deleteOwnership (controller/admin/unit/OwnershipController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /owners | listOwners (controller/admin/owner/OwnerController.ts) | no | managerUnitIdsOutsidePm |
|  | POST | /owners | createOwner (controller/admin/owner/OwnerController.ts) | no | NONE |
|  | GET | /owners/:ownerId/ledger | getOwnerLedger (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | GET | /owners/:ownerId/summary | getOwnerSummary (controller/admin/owner/OwnerProfileController.ts) | no | managerScope |
| FLAG | GET | /owners/:ownerId/units | listOwnerUnits (controller/admin/owner/OwnerProfileController.ts) | yes | NONE |
|  | PUT | /owners/:ownerId/units/:unitId/service-charge | setOwnerUnitServiceCharge (controller/admin/owner/OwnerProfileController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /owners/:ownerId/top-up | recordOwnerTopUp (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | POST | /owners/:ownerId/payout | recordOwnerPayout (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | POST | /owners/:ownerId/ownerships/bulk | bulkAssignUnitsToOwner (controller/admin/owner/UnitAssignmentController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /owners/:ownerId/deposit | recordOwnerTopUp (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | POST | /owners/:ownerId/withdraw | recordOwnerPayout (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | GET | /owners/:ownerId | getOwnerById (controller/admin/owner/OwnerController.ts) | no | NONE |
|  | PUT | /owners/:ownerId | updateOwner (controller/admin/owner/OwnerController.ts) | no | NONE |
| FLAG | DELETE | /owners/:ownerId | deleteOwner (controller/admin/owner/OwnerController.ts) | yes | NONE |
|  | GET | /tenants/:tenantId/leases | listLeasesForTenant (controller/admin/lease/LeaseController.ts) | PARAM | denyIfManagerTenantDenied |
| FLAG | GET | /tenants/:tenantId/documents | listTenantDocuments (controller/admin/tenant/TenantDocumentController.ts) | PARAM | NONE |
| FLAG | POST | /tenants/:tenantId/documents | uploadTenantDocument (controller/admin/tenant/TenantDocumentController.ts) | PARAM | NONE |
| FLAG | GET | /leases/:leaseId/lease-tenants | listLeaseTenantsForLease (controller/admin/lease/LeaseTenantController.ts) | yes | NONE |
| FLAG | POST | /leases/:leaseId/lease-tenants | addLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | yes | NONE |
|  | POST | /leases/:leaseId/schedules/regenerate | regenerateSchedules (controller/admin/rent/RentScheduleController.ts) | no | denyIfManagerLeaseDenied |
|  | GET | /leases/:leaseId/schedules | listSchedulesForLease (controller/admin/rent/RentScheduleController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/schedules | createScheduleForLease (controller/admin/rent/RentScheduleController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /leases/:leaseId/documents | listLeaseDocuments (controller/admin/lease/LeaseDocumentController.ts) | no | NONE |
|  | POST | /leases/:leaseId/documents | uploadLeaseDocument (controller/admin/lease/LeaseDocumentController.ts) | no | NONE |
| FLAG | PUT | /lease-tenants/:leaseTenantId | updateLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | yes | NONE |
| FLAG | DELETE | /lease-tenants/:leaseTenantId | deleteLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | yes | NONE |
|  | PUT | /rent-schedules/:scheduleId | updateRentSchedule (controller/admin/rent/RentScheduleController.ts) | no | denyIfManagerLeaseDenied |
|  | DELETE | /rent-schedules/:scheduleId | deleteRentSchedule (controller/admin/rent/RentScheduleController.ts) | no | denyIfManagerLeaseDenied |
|  | GET | /leases | listLeases (controller/admin/lease/LeaseController.ts) | yes | managerLeaseUnitWhere |
|  | POST | /leases/swap-units | swapLeaseUnitsHandler (controller/admin/lease/LeaseController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /leases/:leaseId | getLease (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | PUT | /leases/:leaseId/unit | changeLeaseUnitHandler (controller/admin/lease/LeaseController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/terminate | processLeaseTermination (controller/admin/lease/LeaseController.ts) | no | denyIfManagerBuildingDenied |
|  | PATCH | /leases/:leaseId/archive | archiveLease (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | PATCH | /leases/:leaseId/unarchive | unarchiveLease (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | PUT | /leases/:leaseId | updateLease (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | DELETE | /leases/:leaseId | deleteLease (controller/admin/lease/LeaseController.ts) | yes | denyIfManagerBuildingDenied |
|  | GET | /tenants | listTenants (controller/admin/tenant/TenantController.ts) | yes | managerTenantWhere |
| FLAG | POST | /tenants | createTenant (controller/admin/tenant/TenantController.ts) | yes | NONE |
| FLAG | POST | /tenants/import | importTenantsBulk (controller/admin/tenant/TenantController.ts) | yes | NONE |
|  | POST | /tenants/:tenantId/create-user | createTenantUser (controller/admin/tenant/TenantController.ts) | PARAM | denyIfManagerTenantDenied |
|  | GET | /tenants/:tenantId | getTenant (controller/admin/tenant/TenantController.ts) | PARAM | denyIfManagerTenantDenied |
|  | PUT | /tenants/:tenantId | updateTenant (controller/admin/tenant/TenantController.ts) | PARAM | denyIfManagerTenantDenied |
|  | DELETE | /tenants/:tenantId | deleteTenant (controller/admin/tenant/TenantController.ts) | PARAM | denyIfManagerTenantDenied |
|  | GET | /facilities | listCompanyFacilities (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | POST | /facilities/bulk | createCompanyFacilitiesBulk (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | POST | /facilities | createCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | GET | /facilities/:facilityId | getCompanyFacilityById (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | PUT | /facilities/:facilityId | updateCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | DELETE | /facilities/:facilityId | deleteCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | no | NONE |
|  | GET | /unit-types | listCompanyUnitTypes (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | POST | /unit-types/bulk | createCompanyUnitTypesBulk (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | POST | /unit-types | createCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | GET | /unit-types/:unitTypeId | getCompanyUnitTypeById (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | PUT | /unit-types/:unitTypeId | updateCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | DELETE | /unit-types/:unitTypeId | deleteCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | no | NONE |
|  | GET | /maintenance-requests | listCompanyMaintenanceRequests (controller/admin/maintenance/MaintenanceCompanyController.ts) | no | NONE |
|  | POST | /maintenance-requests | createCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /maintenance-requests/:maintenanceId/costs | getMaintenanceRequestCosts (controller/admin/maintenance/MaintenanceCostController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /maintenance-requests/:maintenanceId | getCompanyMaintenanceById (controller/admin/maintenance/MaintenanceCompanyController.ts) | no | denyIfManagerBuildingDenied |
|  | PUT | /maintenance-requests/:maintenanceId | updateCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | no | denyIfManagerBuildingDenied |
|  | DELETE | /maintenance-requests/:maintenanceId | deleteCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /sms/messages | listSmsMessages (controller/admin/sms/SmsAdminController.ts) | no | managerScope |
|  | GET | /sms/batches | listSmsBatches (controller/admin/sms/SmsAdminController.ts) | no | managerScope |
|  | GET | /sms/analytics | getSmsAnalytics (controller/admin/sms/SmsAdminController.ts) | no | managerScope |
|  | GET | /sms/recipients | listSmsRecipients (controller/admin/sms/SmsAdminController.ts) | no | managerScope |
|  | GET | /units | listCompanyUnits (controller/admin/unit/UnitCompanyController.ts) | no | leaseUnitIdsOutsidePm |
|  | POST | /units/bulk-assign-type | bulkAssignUnitType (controller/admin/unit/UnitCompanyController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /units/upload/:unitId/image | uploadUnitImage (controller/admin/unit/UnitCompanyController.ts) | no | denyIfManagerUnitDenied |
|  | POST | /units/upload/:unitId/gallery | uploadUnitGallery (controller/admin/unit/UnitCompanyController.ts) | no | denyIfManagerUnitDenied |
|  | GET | /units/:unitId | makeGetCompanyUnitById (controller/admin/unit/UnitCompanyController.ts) | yes | denyIfManagerUnitDenied |
|  | GET | /expenses/categories | getExpenseCategories (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | POST | /expenses/categories | createExpenseCategory (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | GET | /expenses/categories/:categoryId | getExpenseCategoryById (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | PUT | /expenses/categories/:categoryId | updateExpenseCategory (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | DELETE | /expenses/categories/:categoryId | deleteExpenseCategory (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | GET | /expenses/summary-by-category | getExpenseSummaryByCategory (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | GET | /expenses | getExpenses (controller/admin/expense/ExpenseController.ts) | no | NONE |
|  | POST | /expenses | createExpense (controller/admin/expense/ExpenseController.ts) | no | managerScope |
|  | GET | /expenses/:expenseId | getExpenseById (controller/admin/expense/ExpenseController.ts) | no | denyIfManagerBuildingDenied |
|  | PUT | /expenses/:expenseId | updateExpense (controller/admin/expense/ExpenseController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /expenses/:expenseId/cancel | cancelExpense (controller/admin/expense/ExpenseController.ts) | no | denyIfManagerBuildingDenied |
|  | DELETE | /expenses/:expenseId/permanent | deleteExpensePermanentlyHandler (controller/admin/expense/ExpenseController.ts) | no | managerScope |
|  | DELETE | /expenses/:expenseId | cancelExpense (controller/admin/expense/ExpenseController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /inventory/categories | getInventoryCategories (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | POST | /inventory/categories | createInventoryCategory (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/categories/:categoryId | getInventoryCategoryById (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | PUT | /inventory/categories/:categoryId | updateInventoryCategory (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | DELETE | /inventory/categories/:categoryId | deleteInventoryCategory (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/low-stock | getLowStockItems (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/export | exportInventoryItemsCsv (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items | getInventoryItems (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | POST | /inventory/items | createInventoryItem (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/:itemId/usages | getInventoryUsages (controller/admin/inventory/InventoryController.ts) | no | managerScope |
|  | POST | /inventory/items/:itemId/usages/preview | previewInventoryUsage (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | POST | /inventory/items/:itemId/usages | recordInventoryUsage (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | POST | /inventory/items/:itemId/adjustments | recordInventoryAdjustment (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/:itemId/history | getInventoryItemHistory (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | POST | /inventory/items/:itemId/stock-in | recordInventoryStockIn (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/:itemId/batches | getInventoryItemBatches (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | PATCH | /inventory/items/:itemId/batches/:batchId/cost | setInventoryBatchCost (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /inventory/items/:itemId | getInventoryItemById (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | PUT | /inventory/items/:itemId | updateInventoryItem (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | DELETE | /inventory/items/:itemId | deleteInventoryItem (controller/admin/inventory/InventoryController.ts) | no | NONE |
|  | GET | /units-of-measure | getUnitsOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | no | NONE |
|  | POST | /units-of-measure | createUnitOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | no | NONE |
|  | PATCH | /units-of-measure/:unitId | updateUnitOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | no | NONE |
|  | GET | /suppliers | getSuppliers (controller/admin/supplier/SupplierController.ts) | no | NONE |
|  | POST | /suppliers | createSupplier (controller/admin/supplier/SupplierController.ts) | no | NONE |
|  | PATCH | /suppliers/:supplierId | updateSupplier (controller/admin/supplier/SupplierController.ts) | no | NONE |
| FLAG | GET | /pos/catalog | getPosCatalog (controller/admin/pos/PosController.ts) | yes | NONE |
| FLAG | GET | /pos/tenant-units/:tenantId | getTenantUnitsForPos (controller/admin/pos/PosController.ts) | PARAM | NONE |
| FLAG | GET | /pos/sales | listPosSales (controller/admin/pos/PosController.ts) | yes | NONE |
| FLAG | POST | /pos/sales | createPosSale (controller/admin/pos/PosController.ts) | yes | NONE |
|  | GET | /pos/sales/:saleId | getPosSaleById (controller/admin/pos/PosController.ts) | no | NONE |
|  | POST | /pos/sales/:saleId/void | voidPosSale (controller/admin/pos/PosController.ts) | no | NONE |
|  | DELETE | /pos/sales/:saleId | removePosSale (controller/admin/pos/PosController.ts) | no | NONE |
| FLAG | GET | /pos/ledger | listPosLedgers (controller/admin/pos/PosController.ts) | yes | NONE |
| FLAG | GET | /pos/ledger/:tenantId | getPosTenantLedger (controller/admin/pos/PosController.ts) | PARAM | NONE |
| FLAG | POST | /pos/ledger/:tenantId/payments | recordPosTenantPayment (controller/admin/pos/PosController.ts) | PARAM | NONE |
|  | GET | /financial/owner-payments | listOwnerPayments (controller/admin/owner/OwnerFinanceController.ts) | no | NONE |
|  | GET | /financial/accounts | listAccounts (controller/admin/financial/AccountController.ts) | no | NONE |
|  | POST | /financial/accounts | createAccount (controller/admin/financial/AccountController.ts) | no | NONE |
|  | GET | /financial/accounts/:accountId | getAccountById (controller/admin/financial/AccountController.ts) | no | NONE |
|  | PUT | /financial/accounts/:accountId | updateAccount (controller/admin/financial/AccountController.ts) | no | NONE |
|  | POST | /financial/accounts/:accountId/opening-balance | setAccountOpeningBalance (controller/admin/financial/AccountController.ts) | no | NONE |
|  | DELETE | /financial/accounts/:accountId | deleteAccount (controller/admin/financial/AccountController.ts) | no | NONE |
|  | GET | /financial/payment-methods | listPaymentMethods (controller/admin/financial/PaymentMethodController.ts) | no | NONE |
|  | POST | /financial/payment-methods | createPaymentMethod (controller/admin/financial/PaymentMethodController.ts) | no | NONE |
|  | PUT | /financial/payment-methods/:methodId | updatePaymentMethod (controller/admin/financial/PaymentMethodController.ts) | no | NONE |
|  | DELETE | /financial/payment-methods/:methodId | deletePaymentMethod (controller/admin/financial/PaymentMethodController.ts) | no | NONE |
|  | GET | /financial/invoices/kpis | getInvoiceKpis (controller/admin/financial/InvoiceController.ts) | no | NONE |
|  | GET | /financial/invoices/bulk-generate/preview | bulkInvoiceGeneratePreview (controller/admin/financial/InvoiceController.ts) | no | managerScope |
|  | POST | /financial/invoices/bulk-generate | bulkInvoiceGenerate (controller/admin/financial/InvoiceController.ts) | no | denyIfManagerLeaseDenied |
|  | POST | /financial/invoices/auto-generate | autoGenerateInvoices (controller/admin/financial/InvoiceController.ts) | no | NONE |
| FLAG | GET | /financial/invoices | listInvoices (controller/admin/financial/InvoiceController.ts) | yes | NONE |
|  | POST | /financial/invoices | createInvoice (controller/admin/financial/InvoiceController.ts) | yes | denyIfManagerBuildingDenied |
|  | GET | /financial/invoices/:invoiceId | getInvoiceById (controller/admin/financial/InvoiceController.ts) | no | denyIfManagerBuildingDenied |
|  | PUT | /financial/invoices/:invoiceId | updateInvoice (controller/admin/financial/InvoiceController.ts) | yes | denyIfManagerBuildingDenied |
|  | GET | /financial/invoices/:invoiceId/reminder-context | getInvoiceReminderContextHandler (controller/admin/financial/InvoiceController.ts) | no | NONE |
|  | POST | /financial/invoices/:invoiceId/send-reminder | sendInvoiceReminderHandler (controller/admin/financial/InvoiceController.ts) | no | NONE |
|  | POST | /financial/invoices/:invoiceId/cancel | cancelInvoice (controller/admin/financial/InvoiceController.ts) | no | denyIfManagerBuildingDenied |
|  | DELETE | /financial/invoices/:invoiceId | deleteInvoice (controller/admin/financial/InvoiceController.ts) | no | denyIfManagerBuildingDenied |
| FLAG | POST | /financial/invoices/:invoiceId/pay-waafi | adminPayInvoiceWaafi (controller/admin/financial/WaafiPayInvoiceController.ts) | yes | NONE |
|  | GET | /financial/invoices/:invoiceId/waafi-status/:referenceId | adminGetWaafiPaymentStatus (controller/admin/financial/WaafiPayInvoiceController.ts) | no | NONE |
|  | POST | /financial/invoices/:invoiceId/waafi-cancel/:referenceId | adminCancelWaafiPayment (controller/admin/financial/WaafiPayInvoiceController.ts) | no | NONE |
|  | GET | /financial/waafipay/availability | getWaafiPayAvailability (controller/admin/financial/WaafiPayInvoiceController.ts) | no | NONE |
|  | GET | /financial/payments | listPayments (controller/admin/financial/PaymentController.ts) | yes | managerBuildingIdFilter |
|  | POST | /financial/payments/bulk | createBulkPayments (controller/admin/financial/PaymentController.ts) | yes | managerBuildingOutOfScope |
|  | POST | /financial/payments | createPayment (controller/admin/financial/PaymentController.ts) | yes | denyIfManagerBuildingDenied |
|  | GET | /financial/payments/:paymentId | getPaymentById (controller/admin/financial/PaymentController.ts) | no | denyIfManagerBuildingDenied |
|  | POST | /financial/payments/:paymentId/cancel | cancelPayment (controller/admin/financial/PaymentController.ts) | no | denyIfManagerBuildingDenied |
|  | DELETE | /financial/payments/:paymentId | cancelPayment (controller/admin/financial/PaymentController.ts) | no | denyIfManagerBuildingDenied |
|  | GET | /financial/payments/:paymentId/receipt-context | getPaymentReceiptContextHandler (controller/admin/financial/PaymentController.ts) | no | NONE |
|  | POST | /financial/payments/:paymentId/send-receipt | sendPaymentReceiptHandler (controller/admin/financial/PaymentController.ts) | no | NONE |
|  | POST | /financial/payments/:paymentId/refund-waafi | refundWaafiPayment (controller/admin/financial/PaymentController.ts) | no | NONE |
| FLAG | GET | /financial/tenants/:tenantId/payment-context | getTenantPaymentContext (controller/admin/financial/PaymentController.ts) | PARAM | NONE |
|  | GET | /financial/utility-charges/units | listUtilityChargeUnits (controller/admin/financial/UtilityChargeController.ts) | yes | managerBuildingIdFilter |
|  | GET | /financial/utility-charges/report | getMeterReport (controller/admin/financial/UtilityChargeController.ts) | yes | managerBuildingIdFilter |
|  | GET | /financial/utility-charges | listUtilityCharges (controller/admin/financial/UtilityChargeController.ts) | yes | managerBuildingIdFilter |
|  | POST | /financial/utility-charges/bulk | createUtilityChargesBulk (controller/admin/financial/UtilityChargeController.ts) | no | managerScope |
|  | POST | /financial/utility-charges/invoice-pending | invoicePendingCharges (controller/admin/financial/UtilityChargeController.ts) | no | denyIfManagerLeaseDenied |
|  | POST | /financial/utility-charges | createUtilityCharge (controller/admin/financial/UtilityChargeController.ts) | no | denyIfManagerUnitDenied |
|  | DELETE | /financial/utility-charges/:chargeId | deleteUtilityCharge (controller/admin/financial/UtilityChargeController.ts) | no | denyIfManagerUnitDenied |
|  | GET | /financial/owner-invoices/kpis | getOwnerInvoiceKpis (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoices/draft | getOwnerInvoiceDraft (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoices/generate/preview | previewGenerateOwnerInvoices (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoices/generate | generateOwnerInvoicesHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoices | listOwnerInvoices (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoices | createOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoices/:ownerInvoiceId | getOwnerInvoiceById (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/cancel | cancelOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/payments | recordOwnerInvoicePaymentHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoices/:ownerInvoiceId/message-context | getOwnerInvoiceMessageContextHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/send | sendOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoice-payments | listOwnerInvoicePayments (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoice-payments/:paymentId | getOwnerInvoicePaymentById (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoice-payments/:paymentId/cancel | cancelOwnerInvoicePaymentHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/owner-invoice-payments/:paymentId/message-context | getOwnerReceiptMessageContextHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | POST | /financial/owner-invoice-payments/:paymentId/send | sendOwnerReceiptHandler (controller/admin/financial/OwnerInvoiceController.ts) | no | NONE |
|  | GET | /financial/bank-deposits | listBankDeposits (controller/admin/financial/BankDepositController.ts) | no | NONE |
|  | POST | /financial/bank-deposits | createBankDeposit (controller/admin/financial/BankDepositController.ts) | no | NONE |
|  | DELETE | /financial/bank-deposits/:depositId | deleteBankDeposit (controller/admin/financial/BankDepositController.ts) | no | NONE |
|  | GET | /reports/dashboard-financials | adminReportDashboardFinancials (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/maintenance-summary | adminReportMaintenanceSummary (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/rent-collection | adminReportRentCollection (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/expenses | adminReportExpenses (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/occupancy-vacancy | adminReportOccupancyVacancy (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/maintenance-costs | adminReportMaintenanceCosts (controller/admin/report/AdminReportController.ts) | yes | managerReportScope |
| FLAG | GET | /reports/tenant-history | adminReportTenantHistory (controller/admin/report/AdminReportController.ts) | yes | NONE |
| FLAG | GET | /reports/tenant-statement | adminReportTenantStatement (controller/admin/report/AdminReportController.ts) | yes | NONE |
|  | GET | /reports/account-statement | adminReportAccountStatement (controller/admin/report/AdminReportController.ts) | no | NONE |
|  | GET | /reports/monthly-income | adminReportMonthlyIncome (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/overdue | adminReportOverdue (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/outstanding | adminReportOutstanding (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/occupancy | adminReportOccupancy (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/lease-analytics | adminReportLeaseAnalytics (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/expense-analysis | adminReportExpenseAnalysis (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/building-performance | adminReportBuildingPerformance (controller/admin/report/AdminReportController.ts) | no | managerReportScope |
|  | GET | /reports/stock-valuation | adminReportStockValuation (controller/admin/report/AdminReportController.ts) | no | NONE |
|  | GET | /reports/utility-profit | adminReportUtilityProfit (controller/admin/report/AdminReportController.ts) | no | NONE |
|  | GET | /reports/communication/sms-delivery | adminReportCommunicationSmsDelivery (controller/admin/report/AdminCommunicationReportController.ts) | no | NONE |
|  | GET | /reports/communication/sms-failed | adminReportCommunicationSmsFailed (controller/admin/report/AdminCommunicationReportController.ts) | no | NONE |
|  | GET | /reports/communication/sms-by-building | adminReportCommunicationSmsByBuilding (controller/admin/report/AdminCommunicationReportController.ts) | no | NONE |
|  | GET | /reports/communication/rent-reminder-effectiveness | adminReportCommunicationRentReminderEffectiveness (controller/admin/report/AdminCommunicationReportController.ts) | no | NONE |
|  | GET | /reports/communication/sms-export | adminReportCommunicationSmsExport (controller/admin/report/AdminCommunicationReportController.ts) | no | NONE |
