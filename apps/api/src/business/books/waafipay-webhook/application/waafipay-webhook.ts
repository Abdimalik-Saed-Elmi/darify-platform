/**
 * WAAFIPAY'S CALLBACK FOR A COMPANY'S PAYMENTS: the port its controller is given.
 *
 * The handler is WaafiPayWebhookController.ts's, which stays where it is. It checks the signature over the raw body.
 * It reads the request and writes the response itself, exactly as it did behind the Express router. The request and
 * response are the Express objects Nest hands the controller; this layer names no package, so their types are opaque here.
 */
export const WAAFIPAY_WEBHOOK_HANDLER = Symbol("WAAFIPAY_WEBHOOK_HANDLER");

export type WaafiPayWebhookHandler = (req: never, res: never) => Promise<unknown>;
