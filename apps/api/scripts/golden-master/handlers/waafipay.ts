import type { Handler } from "./handler";

/** Plan 02 M04: WaafiPay on an invoice (initiate, status, cancel). */
export async function waafiInvoiceHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/WaafiPayInvoiceController");
  return {
    adminPayInvoiceWaafi: ctl.adminPayInvoiceWaafi as Handler,
    adminGetWaafiPaymentStatus: ctl.adminGetWaafiPaymentStatus as Handler,
    adminCancelWaafiPayment: ctl.adminCancelWaafiPayment as Handler,
  };
}

/** Plan 02 M04: the WaafiPay settings screen. */
export async function waafiSettingsHandlers() {
  const ctl = await import("../../../src/controller/admin/setting/WaafiIntegrarion");
  return {
    putWaafiPaySettings: ctl.putWaafiPaySettings as Handler,
  };
}

/** Plan 02 M04: the provider's signed callback. */
export async function waafiWebhookHandlers() {
  const ctl = await import("../../../src/controller/public/WaafiPayWebhookController");
  return {
    waafiPayCallbackWebhook: ctl.waafiPayCallbackWebhook as Handler,
  };
}
