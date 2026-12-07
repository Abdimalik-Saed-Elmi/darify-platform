| flag | verb | /api/manager path | handler | keys (class) | scope check bound to each key |
|---|---|---|---|---|---|
|  | GET | /dashboard | getManagerDashboard | - | own |
|  | GET | /communication | getManagerCommunication | - | own |
|  | GET | /financials | getManagerFinancialsOverview | - | own |
|  | GET | /users | getCompanyUsers (controller/admin/user/CompanyUsers.Controller.ts) | - | - |
|  | POST | /users | createCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /users/:userId | getCompanyUserById (controller/admin/user/CompanyUsers.Controller.ts) | - | - |
|  | PUT | /users/:userId | updateCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | PATCH | /users/:userId/two-factor | toggleCompanyUserTwoFactor (controller/admin/user/CompanyUsers.Controller.ts) | - | - |
|  | PATCH | /users/:userId/status | toggleCompanyUserStatus (controller/admin/user/CompanyUsers.Controller.ts) | - | - |
|  | DELETE | /users/:userId | deleteCompanyUser (controller/admin/user/CompanyUsers.Controller.ts) | - | - |
|  | GET | /units/:unitId/leases | listLeasesForUnit (controller/admin/lease/LeaseController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/leases | createLeaseForUnit (controller/admin/lease/LeaseController.ts) | tenants (tenant) | tenants: denyIfManagerLeaseTenantsDenied |
|  | GET | /units/:unitId/ownerships | listOwnershipsForUnit (controller/admin/unit/OwnershipController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/ownerships | createOwnershipForUnit (controller/admin/unit/OwnershipController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /units/:unitId/owners/bootstrap | bootstrapOwnerForUnit (controller/admin/owner/OwnerController.ts) | - | - |
|  | GET | /units/:unitId/assignment | getUnitAssignment (controller/admin/owner/UnitAssignmentController.ts) | - | denyIfManagerBuildingDenied |
|  | PUT | /units/:unitId/assignment | upsertUnitAssignment (controller/admin/owner/UnitAssignmentController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /units/:unitId/fee-settings | getUnitFeeSettings (controller/admin/owner/UnitFeeSettingsController.ts) | - | denyIfManagerBuildingDenied |
|  | PUT | /units/:unitId/fee-settings | upsertUnitFeeSettings (controller/admin/owner/UnitFeeSettingsController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /unit-assignments | listUnitAssignments (controller/admin/owner/UnitAssignmentController.ts) | - | managerBuildingIdFilter denyIfManagerBuildingDenied managerUnitIdsOutsidePm |
|  | PUT | /ownerships/:ownershipId | updateOwnership (controller/admin/unit/OwnershipController.ts) | - | denyIfManagerBuildingDenied |
|  | DELETE | /ownerships/:ownershipId | deleteOwnership (controller/admin/unit/OwnershipController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /owners | listOwners (controller/admin/owner/OwnerController.ts) | - | managerUnitIdsOutsidePm |
|  | POST | /owners | createOwner (controller/admin/owner/OwnerController.ts) | - | - |
|  | GET | /owners/:ownerId/ledger | getOwnerLedger (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | GET | /owners/:ownerId/summary | getOwnerSummary (controller/admin/owner/OwnerProfileController.ts) | - | managerScope |
|  | GET | /owners/:ownerId/units | listOwnerUnits (controller/admin/owner/OwnerProfileController.ts) | - | - |
|  | PUT | /owners/:ownerId/units/:unitId/service-charge | setOwnerUnitServiceCharge (controller/admin/owner/OwnerProfileController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /owners/:ownerId/top-up | recordOwnerTopUp (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | POST | /owners/:ownerId/payout | recordOwnerPayout (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | POST | /owners/:ownerId/ownerships/bulk | bulkAssignUnitsToOwner (controller/admin/owner/UnitAssignmentController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /owners/:ownerId/deposit | recordOwnerTopUp (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | POST | /owners/:ownerId/withdraw | recordOwnerPayout (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | GET | /owners/:ownerId | getOwnerById (controller/admin/owner/OwnerController.ts) | - | - |
|  | PUT | /owners/:ownerId | updateOwner (controller/admin/owner/OwnerController.ts) | - | - |
|  | DELETE | /owners/:ownerId | deleteOwner (controller/admin/owner/OwnerController.ts) | - | - |
|  | GET | /tenants/:tenantId/leases | listLeasesForTenant (controller/admin/lease/LeaseController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /tenants/:tenantId/documents | listTenantDocuments (controller/admin/tenant/TenantDocumentController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | POST | /tenants/:tenantId/documents | uploadTenantDocument (controller/admin/tenant/TenantDocumentController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /leases/:leaseId/lease-tenants | listLeaseTenantsForLease (controller/admin/lease/LeaseTenantController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/lease-tenants | addLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | leaseId (lease), tenantId (tenant) | leaseId: denyIfManagerBuildingDenied; tenantId: denyIfManagerTenantDenied |
|  | POST | /leases/:leaseId/schedules/regenerate | regenerateSchedules (controller/admin/rent/RentScheduleController.ts) | leaseId (lease) | leaseId: denyIfManagerLeaseDenied |
|  | GET | /leases/:leaseId/schedules | listSchedulesForLease (controller/admin/rent/RentScheduleController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/schedules | createScheduleForLease (controller/admin/rent/RentScheduleController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | GET | /leases/:leaseId/documents | listLeaseDocuments (controller/admin/lease/LeaseDocumentController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/documents | uploadLeaseDocument (controller/admin/lease/LeaseDocumentController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | PUT | /lease-tenants/:leaseTenantId | updateLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | leaseTenantId (lease) | leaseTenantId: denyIfManagerLeaseDenied |
|  | DELETE | /lease-tenants/:leaseTenantId | deleteLeaseTenant (controller/admin/lease/LeaseTenantController.ts) | leaseTenantId (lease) | leaseTenantId: denyIfManagerLeaseDenied |
|  | PUT | /rent-schedules/:scheduleId | updateRentSchedule (controller/admin/rent/RentScheduleController.ts) | - | denyIfManagerLeaseDenied |
|  | DELETE | /rent-schedules/:scheduleId | deleteRentSchedule (controller/admin/rent/RentScheduleController.ts) | - | denyIfManagerLeaseDenied |
|  | GET | /leases | listLeases (controller/admin/lease/LeaseController.ts) | tenantId (tenant) | tenantId: managerLeaseUnitWhere |
|  | POST | /leases/swap-units | swapLeaseUnitsHandler (controller/admin/lease/LeaseController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /leases/:leaseId | getLease (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | PUT | /leases/:leaseId/unit | changeLeaseUnitHandler (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | POST | /leases/:leaseId/terminate | processLeaseTermination (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | PATCH | /leases/:leaseId/archive | archiveLease (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | PATCH | /leases/:leaseId/unarchive | unarchiveLease (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | PUT | /leases/:leaseId | updateLease (controller/admin/lease/LeaseController.ts) | leaseId (lease), tenants (tenant) | leaseId: denyIfManagerBuildingDenied; tenants: denyIfManagerLeaseTenantsDenied |
|  | DELETE | /leases/:leaseId | deleteLease (controller/admin/lease/LeaseController.ts) | leaseId (lease) | leaseId: denyIfManagerBuildingDenied |
|  | GET | /tenants | listTenants (controller/admin/tenant/TenantController.ts) | - | managerTenantWhere managerTenantVisibleWhere managerScope denyIfManagerBuildingDenied |
|  | POST | /tenants | createTenant (controller/admin/tenant/TenantController.ts) | - | - |
| FLAG | POST | /tenants/import | importTenantsBulk (controller/admin/tenant/TenantController.ts) | tenants (tenant) | tenants: NONE |
|  | POST | /tenants/:tenantId/create-user | createTenantUser (controller/admin/tenant/TenantController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /tenants/:tenantId | getTenant (controller/admin/tenant/TenantController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | PUT | /tenants/:tenantId | updateTenant (controller/admin/tenant/TenantController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | DELETE | /tenants/:tenantId | deleteTenant (controller/admin/tenant/TenantController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /facilities | listCompanyFacilities (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | POST | /facilities/bulk | createCompanyFacilitiesBulk (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | POST | /facilities | createCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | GET | /facilities/:facilityId | getCompanyFacilityById (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | PUT | /facilities/:facilityId | updateCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | DELETE | /facilities/:facilityId | deleteCompanyFacility (controller/admin/facility/FacilityCompanyController.ts) | - | - |
|  | GET | /unit-types | listCompanyUnitTypes (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | POST | /unit-types/bulk | createCompanyUnitTypesBulk (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | POST | /unit-types | createCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | GET | /unit-types/:unitTypeId | getCompanyUnitTypeById (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | PUT | /unit-types/:unitTypeId | updateCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | DELETE | /unit-types/:unitTypeId | deleteCompanyUnitType (controller/admin/unit-type/UnitTypeCompanyController.ts) | - | - |
|  | GET | /maintenance-requests | listCompanyMaintenanceRequests (controller/admin/maintenance/MaintenanceCompanyController.ts) | - | - |
|  | POST | /maintenance-requests | createCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /maintenance-requests/:maintenanceId/costs | getMaintenanceRequestCosts (controller/admin/maintenance/MaintenanceCostController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /maintenance-requests/:maintenanceId | getCompanyMaintenanceById (controller/admin/maintenance/MaintenanceCompanyController.ts) | - | denyIfManagerBuildingDenied |
|  | PUT | /maintenance-requests/:maintenanceId | updateCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | - | denyIfManagerBuildingDenied |
|  | DELETE | /maintenance-requests/:maintenanceId | deleteCompanyMaintenanceRequest (controller/admin/maintenance/MaintenanceCompanyController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /sms/messages | listSmsMessages (controller/admin/sms/SmsAdminController.ts) | - | managerScope |
|  | GET | /sms/batches | listSmsBatches (controller/admin/sms/SmsAdminController.ts) | - | managerScope |
|  | GET | /sms/analytics | getSmsAnalytics (controller/admin/sms/SmsAdminController.ts) | - | managerScope |
|  | GET | /sms/recipients | listSmsRecipients (controller/admin/sms/SmsAdminController.ts) | - | managerScope |
|  | GET | /units | listCompanyUnits (controller/admin/unit/UnitCompanyController.ts) | - | leaseUnitIdsOutsidePm managerUnitIdsOutsidePm |
|  | POST | /units/bulk-assign-type | bulkAssignUnitType (controller/admin/unit/UnitCompanyController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /units/upload/:unitId/image | uploadUnitImage (controller/admin/unit/UnitCompanyController.ts) | - | denyIfManagerUnitDenied |
|  | POST | /units/upload/:unitId/gallery | uploadUnitGallery (controller/admin/unit/UnitCompanyController.ts) | - | denyIfManagerUnitDenied |
|  | GET | /units/:unitId | makeGetCompanyUnitById (controller/admin/unit/UnitCompanyController.ts) | - | denyIfManagerUnitDenied denyIfManagerBuildingDenied |
|  | GET | /expenses/categories | getExpenseCategories (controller/admin/expense/ExpenseController.ts) | - | - |
|  | POST | /expenses/categories | createExpenseCategory (controller/admin/expense/ExpenseController.ts) | - | - |
|  | GET | /expenses/categories/:categoryId | getExpenseCategoryById (controller/admin/expense/ExpenseController.ts) | - | - |
|  | PUT | /expenses/categories/:categoryId | updateExpenseCategory (controller/admin/expense/ExpenseController.ts) | - | - |
|  | DELETE | /expenses/categories/:categoryId | deleteExpenseCategory (controller/admin/expense/ExpenseController.ts) | - | - |
|  | GET | /expenses/summary-by-category | getExpenseSummaryByCategory (controller/admin/expense/ExpenseController.ts) | - | - |
|  | GET | /expenses | getExpenses (controller/admin/expense/ExpenseController.ts) | - | - |
|  | POST | /expenses | createExpense (controller/admin/expense/ExpenseController.ts) | - | managerScope denyIfManagerBuildingDenied |
|  | GET | /expenses/:expenseId | getExpenseById (controller/admin/expense/ExpenseController.ts) | - | denyIfManagerBuildingDenied |
|  | PUT | /expenses/:expenseId | updateExpense (controller/admin/expense/ExpenseController.ts) | - | denyIfManagerBuildingDenied |
|  | POST | /expenses/:expenseId/cancel | cancelExpense (controller/admin/expense/ExpenseController.ts) | - | denyIfManagerBuildingDenied |
|  | DELETE | /expenses/:expenseId/permanent | deleteExpensePermanentlyHandler (controller/admin/expense/ExpenseController.ts) | - | managerScope denyIfManagerBuildingDenied |
|  | DELETE | /expenses/:expenseId | cancelExpense (controller/admin/expense/ExpenseController.ts) | - | denyIfManagerBuildingDenied |
|  | GET | /inventory/categories | getInventoryCategories (controller/admin/inventory/InventoryController.ts) | - | - |
|  | POST | /inventory/categories | createInventoryCategory (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/categories/:categoryId | getInventoryCategoryById (controller/admin/inventory/InventoryController.ts) | - | - |
|  | PUT | /inventory/categories/:categoryId | updateInventoryCategory (controller/admin/inventory/InventoryController.ts) | - | - |
|  | DELETE | /inventory/categories/:categoryId | deleteInventoryCategory (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/low-stock | getLowStockItems (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/export | exportInventoryItemsCsv (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items | getInventoryItems (controller/admin/inventory/InventoryController.ts) | - | - |
|  | POST | /inventory/items | createInventoryItem (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/:itemId/usages | getInventoryUsages (controller/admin/inventory/InventoryController.ts) | - | managerScope BUILDING_ACCESS_DENIED |
|  | POST | /inventory/items/:itemId/usages/preview | previewInventoryUsage (controller/admin/inventory/InventoryController.ts) | - | - |
|  | POST | /inventory/items/:itemId/usages | recordInventoryUsage (controller/admin/inventory/InventoryController.ts) | - | - |
|  | POST | /inventory/items/:itemId/adjustments | recordInventoryAdjustment (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/:itemId/history | getInventoryItemHistory (controller/admin/inventory/InventoryController.ts) | - | - |
|  | POST | /inventory/items/:itemId/stock-in | recordInventoryStockIn (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/:itemId/batches | getInventoryItemBatches (controller/admin/inventory/InventoryController.ts) | - | - |
|  | PATCH | /inventory/items/:itemId/batches/:batchId/cost | setInventoryBatchCost (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /inventory/items/:itemId | getInventoryItemById (controller/admin/inventory/InventoryController.ts) | - | - |
|  | PUT | /inventory/items/:itemId | updateInventoryItem (controller/admin/inventory/InventoryController.ts) | - | - |
|  | DELETE | /inventory/items/:itemId | deleteInventoryItem (controller/admin/inventory/InventoryController.ts) | - | - |
|  | GET | /units-of-measure | getUnitsOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | - | - |
|  | POST | /units-of-measure | createUnitOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | - | - |
|  | PATCH | /units-of-measure/:unitId | updateUnitOfMeasure (controller/admin/inventory/UnitsOfMeasureController.ts) | - | - |
|  | GET | /suppliers | getSuppliers (controller/admin/supplier/SupplierController.ts) | - | - |
|  | POST | /suppliers | createSupplier (controller/admin/supplier/SupplierController.ts) | - | - |
|  | PATCH | /suppliers/:supplierId | updateSupplier (controller/admin/supplier/SupplierController.ts) | - | - |
|  | GET | /pos/catalog | getPosCatalog (controller/admin/pos/PosController.ts) | - | - |
|  | GET | /pos/tenant-units/:tenantId | getTenantUnitsForPos (controller/admin/pos/PosController.ts) | tenantId (tenant) | route-guard posTenantInPath (handler: tenantId: NONE) |
|  | GET | /pos/sales | listPosSales (controller/admin/pos/PosController.ts) | - | - |
|  | POST | /pos/sales | createPosSale (controller/admin/pos/PosController.ts) | tenantId (tenant) | route-guard requireManagerTenantVisible (handler: tenantId: NONE) |
| FLAG | GET | /pos/sales/:saleId | getPosSaleById (controller/admin/pos/PosController.ts) | saleId (sale) | saleId: NONE |
| FLAG | POST | /pos/sales/:saleId/void | voidPosSale (controller/admin/pos/PosController.ts) | saleId (sale) | saleId: NONE |
| FLAG | DELETE | /pos/sales/:saleId | removePosSale (controller/admin/pos/PosController.ts) | saleId (sale) | saleId: NONE |
|  | GET | /pos/ledger | listPosLedgers (controller/admin/pos/PosController.ts) | - | - |
|  | GET | /pos/ledger/:tenantId | getPosTenantLedger (controller/admin/pos/PosController.ts) | tenantId (tenant) | route-guard posTenantInPath (handler: tenantId: NONE) |
|  | POST | /pos/ledger/:tenantId/payments | recordPosTenantPayment (controller/admin/pos/PosController.ts) | tenantId (tenant) | route-guard posTenantInPath (handler: tenantId: NONE) |
|  | GET | /financial/owner-payments | listOwnerPayments (controller/admin/owner/OwnerFinanceController.ts) | - | - |
|  | GET | /financial/accounts | listAccounts (controller/admin/financial/AccountController.ts) | - | - |
|  | POST | /financial/accounts | createAccount (controller/admin/financial/AccountController.ts) | - | - |
|  | GET | /financial/accounts/:accountId | getAccountById (controller/admin/financial/AccountController.ts) | - | - |
|  | PUT | /financial/accounts/:accountId | updateAccount (controller/admin/financial/AccountController.ts) | - | - |
|  | POST | /financial/accounts/:accountId/opening-balance | setAccountOpeningBalance (controller/admin/financial/AccountController.ts) | - | - |
|  | DELETE | /financial/accounts/:accountId | deleteAccount (controller/admin/financial/AccountController.ts) | - | - |
|  | GET | /financial/payment-methods | listPaymentMethods (controller/admin/financial/PaymentMethodController.ts) | - | - |
|  | POST | /financial/payment-methods | createPaymentMethod (controller/admin/financial/PaymentMethodController.ts) | - | - |
|  | PUT | /financial/payment-methods/:methodId | updatePaymentMethod (controller/admin/financial/PaymentMethodController.ts) | - | - |
|  | DELETE | /financial/payment-methods/:methodId | deletePaymentMethod (controller/admin/financial/PaymentMethodController.ts) | - | - |
|  | GET | /financial/invoices/kpis | getInvoiceKpis (controller/admin/financial/InvoiceController.ts) | - | - |
|  | GET | /financial/invoices/bulk-generate/preview | bulkInvoiceGeneratePreview (controller/admin/financial/InvoiceController.ts) | - | managerScope |
|  | POST | /financial/invoices/bulk-generate | bulkInvoiceGenerate (controller/admin/financial/InvoiceController.ts) | leaseId (lease) | leaseId: denyIfManagerLeaseDenied |
|  | POST | /financial/invoices/auto-generate | autoGenerateInvoices (controller/admin/financial/InvoiceController.ts) | - | - |
| FLAG | GET | /financial/invoices | listInvoices (controller/admin/financial/InvoiceController.ts) | tenantId (tenant) | tenantId: NONE |
| FLAG | POST | /financial/invoices | createInvoice (controller/admin/financial/InvoiceController.ts) | tenantId (tenant), leaseId (lease) | tenantId: unbound (denyIfManagerBuildingDenied); leaseId: unbound (denyIfManagerBuildingDenied) |
|  | GET | /financial/invoices/:invoiceId | getInvoiceById (controller/admin/financial/InvoiceController.ts) | invoiceId (payment) | invoiceId: denyIfManagerBuildingDenied |
| FLAG | PUT | /financial/invoices/:invoiceId | updateInvoice (controller/admin/financial/InvoiceController.ts) | invoiceId (payment), tenantId (tenant), leaseId (lease) | invoiceId: denyIfManagerBuildingDenied; tenantId: unbound (denyIfManagerBuildingDenied); leaseId: unbound (denyIfManagerBuildingDenied) |
| FLAG | GET | /financial/invoices/:invoiceId/reminder-context | getInvoiceReminderContextHandler (controller/admin/financial/InvoiceController.ts) | invoiceId (payment) | invoiceId: NONE |
| FLAG | POST | /financial/invoices/:invoiceId/send-reminder | sendInvoiceReminderHandler (controller/admin/financial/InvoiceController.ts) | invoiceId (payment) | invoiceId: NONE |
|  | POST | /financial/invoices/:invoiceId/cancel | cancelInvoice (controller/admin/financial/InvoiceController.ts) | invoiceId (payment) | invoiceId: denyIfManagerBuildingDenied |
|  | DELETE | /financial/invoices/:invoiceId | deleteInvoice (controller/admin/financial/InvoiceController.ts) | invoiceId (payment) | invoiceId: denyIfManagerBuildingDenied |
| FLAG | POST | /financial/invoices/:invoiceId/pay-waafi | adminPayInvoiceWaafi (controller/admin/financial/WaafiPayInvoiceController.ts) | invoiceId (payment) | invoiceId: NONE |
| FLAG | GET | /financial/invoices/:invoiceId/waafi-status/:referenceId | adminGetWaafiPaymentStatus (controller/admin/financial/WaafiPayInvoiceController.ts) | invoiceId (payment) | invoiceId: NONE |
| FLAG | POST | /financial/invoices/:invoiceId/waafi-cancel/:referenceId | adminCancelWaafiPayment (controller/admin/financial/WaafiPayInvoiceController.ts) | invoiceId (payment) | invoiceId: NONE |
|  | GET | /financial/waafipay/availability | getWaafiPayAvailability (controller/admin/financial/WaafiPayInvoiceController.ts) | - | - |
| FLAG | GET | /financial/payments | listPayments (controller/admin/financial/PaymentController.ts) | tenantId (tenant) | tenantId: unbound (managerBuildingIdFilter denyIfManagerBuildingDenied) |
| FLAG | POST | /financial/payments/bulk | createBulkPayments (controller/admin/financial/PaymentController.ts) | tenantId (tenant) | tenantId: unbound (managerBuildingOutOfScope) |
| FLAG | POST | /financial/payments | createPayment (controller/admin/financial/PaymentController.ts) | tenantId (tenant), invoiceId (payment), leaseId (lease) | tenantId: unbound (denyIfManagerBuildingDenied denyIfManagerUnitDenied managerBuildingOutOfScope managerScope); invoiceId: unbound (denyIfManagerBuildingDenied denyIfManagerUnitDenied managerBuildingOutOfScope managerScope); leaseId: unbound (denyIfManagerBuildingDenied denyIfManagerUnitDenied managerBuildingOutOfScope managerScope) |
|  | GET | /financial/payments/:paymentId | getPaymentById (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: denyIfManagerBuildingDenied |
|  | POST | /financial/payments/:paymentId/cancel | cancelPayment (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: denyIfManagerBuildingDenied |
|  | DELETE | /financial/payments/:paymentId | cancelPayment (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: denyIfManagerBuildingDenied |
| FLAG | GET | /financial/payments/:paymentId/receipt-context | getPaymentReceiptContextHandler (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: NONE |
| FLAG | POST | /financial/payments/:paymentId/send-receipt | sendPaymentReceiptHandler (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: NONE |
| FLAG | POST | /financial/payments/:paymentId/refund-waafi | refundWaafiPayment (controller/admin/financial/PaymentController.ts) | paymentId (payment) | paymentId: NONE |
|  | GET | /financial/tenants/:tenantId/payment-context | getTenantPaymentContext (controller/admin/financial/PaymentController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /financial/utility-charges/units | listUtilityChargeUnits (controller/admin/financial/UtilityChargeController.ts) | - | managerBuildingIdFilter |
|  | GET | /financial/utility-charges/report | getMeterReport (controller/admin/financial/UtilityChargeController.ts) | - | managerBuildingIdFilter |
|  | GET | /financial/utility-charges | listUtilityCharges (controller/admin/financial/UtilityChargeController.ts) | - | managerBuildingIdFilter |
|  | POST | /financial/utility-charges/bulk | createUtilityChargesBulk (controller/admin/financial/UtilityChargeController.ts) | - | managerScope |
|  | POST | /financial/utility-charges/invoice-pending | invoicePendingCharges (controller/admin/financial/UtilityChargeController.ts) | - | denyIfManagerLeaseDenied |
|  | POST | /financial/utility-charges | createUtilityCharge (controller/admin/financial/UtilityChargeController.ts) | - | denyIfManagerUnitDenied |
|  | DELETE | /financial/utility-charges/:chargeId | deleteUtilityCharge (controller/admin/financial/UtilityChargeController.ts) | chargeId (payment) | chargeId: denyIfManagerUnitDenied |
|  | GET | /financial/owner-invoices/kpis | getOwnerInvoiceKpis (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoices/draft | getOwnerInvoiceDraft (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoices/generate/preview | previewGenerateOwnerInvoices (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | POST | /financial/owner-invoices/generate | generateOwnerInvoicesHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoices | listOwnerInvoices (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | POST | /financial/owner-invoices | createOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoices/:ownerInvoiceId | getOwnerInvoiceById (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/cancel | cancelOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/payments | recordOwnerInvoicePaymentHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoices/:ownerInvoiceId/message-context | getOwnerInvoiceMessageContextHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | POST | /financial/owner-invoices/:ownerInvoiceId/send | sendOwnerInvoiceHandler (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
|  | GET | /financial/owner-invoice-payments | listOwnerInvoicePayments (controller/admin/financial/OwnerInvoiceController.ts) | - | - |
| FLAG | GET | /financial/owner-invoice-payments/:paymentId | getOwnerInvoicePaymentById (controller/admin/financial/OwnerInvoiceController.ts) | paymentId (payment) | paymentId: NONE |
| FLAG | POST | /financial/owner-invoice-payments/:paymentId/cancel | cancelOwnerInvoicePaymentHandler (controller/admin/financial/OwnerInvoiceController.ts) | paymentId (payment) | paymentId: NONE |
| FLAG | GET | /financial/owner-invoice-payments/:paymentId/message-context | getOwnerReceiptMessageContextHandler (controller/admin/financial/OwnerInvoiceController.ts) | paymentId (payment) | paymentId: NONE |
| FLAG | POST | /financial/owner-invoice-payments/:paymentId/send | sendOwnerReceiptHandler (controller/admin/financial/OwnerInvoiceController.ts) | paymentId (payment) | paymentId: NONE |
|  | GET | /financial/bank-deposits | listBankDeposits (controller/admin/financial/BankDepositController.ts) | - | - |
|  | POST | /financial/bank-deposits | createBankDeposit (controller/admin/financial/BankDepositController.ts) | - | - |
|  | DELETE | /financial/bank-deposits/:depositId | deleteBankDeposit (controller/admin/financial/BankDepositController.ts) | - | - |
|  | GET | /reports/dashboard-financials | adminReportDashboardFinancials (controller/admin/report/AdminReportController.ts) | - | managerReportScope |
| FLAG | GET | /reports/maintenance-summary | adminReportMaintenanceSummary (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/rent-collection | adminReportRentCollection (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/expenses | adminReportExpenses (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/occupancy-vacancy | adminReportOccupancyVacancy (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/maintenance-costs | adminReportMaintenanceCosts (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
|  | GET | /reports/tenant-history | adminReportTenantHistory (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
|  | GET | /reports/tenant-statement | adminReportTenantStatement (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: denyIfManagerTenantDenied |
| FLAG | GET | /reports/account-statement | adminReportAccountStatement (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: NONE |
| FLAG | GET | /reports/monthly-income | adminReportMonthlyIncome (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/overdue | adminReportOverdue (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/outstanding | adminReportOutstanding (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/occupancy | adminReportOccupancy (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/lease-analytics | adminReportLeaseAnalytics (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/expense-analysis | adminReportExpenseAnalysis (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
| FLAG | GET | /reports/building-performance | adminReportBuildingPerformance (controller/admin/report/AdminReportController.ts) | tenantId (tenant) | tenantId: unbound (managerReportScope) |
|  | GET | /reports/stock-valuation | adminReportStockValuation (controller/admin/report/AdminReportController.ts) | - | - |
|  | GET | /reports/utility-profit | adminReportUtilityProfit (controller/admin/report/AdminReportController.ts) | - | - |
|  | GET | /reports/communication/sms-delivery | adminReportCommunicationSmsDelivery (controller/admin/report/AdminCommunicationReportController.ts) | - | - |
|  | GET | /reports/communication/sms-failed | adminReportCommunicationSmsFailed (controller/admin/report/AdminCommunicationReportController.ts) | - | - |
|  | GET | /reports/communication/sms-by-building | adminReportCommunicationSmsByBuilding (controller/admin/report/AdminCommunicationReportController.ts) | - | - |
|  | GET | /reports/communication/rent-reminder-effectiveness | adminReportCommunicationRentReminderEffectiveness (controller/admin/report/AdminCommunicationReportController.ts) | - | - |
|  | GET | /reports/communication/sms-export | adminReportCommunicationSmsExport (controller/admin/report/AdminCommunicationReportController.ts) | - | - |
