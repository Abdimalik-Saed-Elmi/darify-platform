/**
 * WAAFIPAY'S CALLBACK FOR THE PLATFORM'S SUBSCRIPTIONS: the port its controller is given.
 *
 * The handler is PlatformWaafiPayWebhookController.ts's, which stays where it is. It checks the secret in the address.
 * It reads the request and writes the response itself, exactly as it did behind the Express router. The request and
 * response are the Express objects Nest hands the controller; this layer names no package, so their types are opaque here.
 */
export const PLATFORM_WAAFIPAY_WEBHOOK_HANDLER = Symbol("PLATFORM_WAAFIPAY_WEBHOOK_HANDLER");

export type PlatformWaafiPayWebhookHandler = (req: never, res: never) => Promise<unknown>;
