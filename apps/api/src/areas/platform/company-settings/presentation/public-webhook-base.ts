/** The API's public address, for the delivery-report URL given to the SMS provider. */
export function publicWebhookBase(): string {
  return process.env.API_PUBLIC_URL?.replace(/\/$/, "") || process.env.APP_URL?.replace(/\/$/, "") || "";
}
