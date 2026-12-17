import type { Request, Response } from "express";

/**
 * GOLDEN-MASTER HANDLERS, ONE FILE PER AREA (Phase 3 F3, plan 02 §1 Finding E).
 *
 * ../scenario.ts calls the app's handlers in-process. It imports none of them itself: each file in this directory
 * loads ONE area's handlers and returns exactly the ones the scenario calls, by name. A slice that ports a handler to
 * NestJS re-points ITS OWN AREA FILE in the same PR (as #108 re-pointed the unit screens, ../unit-screens.ts), and
 * touches neither scenario.ts nor another area's file.
 *
 *   invoices.ts        M02  InvoiceController
 *   payments.ts        M03  PaymentController
 *   waafipay.ts        M04  WaafiPayInvoiceController, WaafiIntegrarion (settings), WaafiPayWebhookController
 *   ownership.ts       M05  OwnershipController, UnitFeeSettingsController, UnitAssignmentController
 *   owners.ts          M06  OwnerFinanceController (the owner statement), OwnerProfileController, OwnerController
 *   owner-invoices.ts  M07  OwnerInvoiceController
 *   leases.ts          M08  LeaseController
 *   accounting.ts      M10  AccountingController
 *   cash-and-bank.ts   M01  #205 (done): the NestJS CashAndBankController, ../cash-and-bank-screens.ts
 *   tenants.ts         #203 (done): the NestJS tenant create, ../tenant-screens.ts
 *   units.ts           #108 (done): the NestJS unit screens, ../unit-screens.ts
 *
 * Three rules keep a run byte-identical:
 *   - ONE `await import(...)` PER LOADER, AND NOTHING AWAITED BEFORE IT. scenario.ts calls the loaders inside the same
 *     Promise.all groups, in the same order, as it once called import(...) itself, so the app's modules still load in
 *     the order they did. Two imports in one loader would load the second one later than it was.
 *   - RETURN A HANDLER UNDER THE NAME THE SCENARIO USES. A re-pointed handler keeps its name, so the call site in
 *     scenario.ts does not change. A handler the scenario starts to call is added to its area's return.
 *   - ONLY DYNAMIC IMPORTS OF APP CODE. run.ts installs the frozen clock, the seeded randomness and the pinned
 *     environment before the scenario loads anything; a static import here would load app code earlier.
 */
export type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
