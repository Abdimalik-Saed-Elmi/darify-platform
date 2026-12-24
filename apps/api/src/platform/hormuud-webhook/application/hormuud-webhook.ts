/**
 * HORMUUD'S DELIVERY REPORTS: the port the controller is given.
 *
 * The handler is HormuudWebhookController.ts's, which stays where it is. It finds the Company by the secret in the address.
 * It reads the request and writes the response itself, exactly as it did behind the Express router. The request and
 * response are the Express objects Nest hands the controller; this layer names no package, so their types are opaque here.
 */
export const HORMUUD_WEBHOOK_HANDLER = Symbol("HORMUUD_WEBHOOK_HANDLER");

export type HormuudWebhookHandler = (req: never, res: never) => Promise<unknown>;
