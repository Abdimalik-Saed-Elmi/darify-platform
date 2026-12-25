import type { IncomingMessage, ServerResponse } from "http";
import type { DynamicModule, Type } from "@nestjs/common";

/** The legacy app's global error handler: the four-argument Express middleware at the end of its chain. */
export type LegacyErrorHandler = (err: unknown, req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;

/**
 * What a legacy app hands over to the gateway (issue #103): the NestJS modules that now serve some of its
 * routes, and its global error handler, which answers anything a Nest route or its middleware throws.
 */
export interface Handover {
  modules: Array<Type<unknown> | DynamicModule>;
  errorHandler: LegacyErrorHandler;
  /** What answers every request no route took (src/platform/last-step.ts). With it the handler underneath is asked nothing. */
  lastStep?: (req: IncomingMessage, res: ServerResponse) => void;
}

/**
 * THE HANDOVER REGISTRY, keyed by the legacy app itself.
 *
 * The gateway is kernel: it may import no area, so it cannot name the modules that took routes over. The
 * composition root that builds the legacy app (src/legacy-express-app.ts) registers them here against the
 * app it returns, and createGateway(legacy) looks them up. So every caller of createGateway - src/index.ts,
 * the comparator's serve-arm.ts, the tests - gets the ported routes without changing a line, and a
 * handler with no handover (a test's bare probe app) gets the pure fall-through gateway of P2-03.
 */
const handovers = new WeakMap<object, Handover>();

export function registerHandover(legacy: object, handover: Handover): void {
  handovers.set(legacy, handover);
}

export function handoverOf(legacy: object): Handover | undefined {
  return handovers.get(legacy);
}
