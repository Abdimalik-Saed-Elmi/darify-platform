import "../utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import type express from "express";
import type { GatewayInput } from "@/gateway/gateway.module";
import { createGlobalErrorHandler } from "@/gateway/error-handler";
import { createLastStep } from "@/platform/last-step";
import { createRequestFront } from "@/platform/request-front";
import { PortedRoutesModule } from "./nest/ported-routes";

/**
 * WHAT THE GATEWAY OF THE PRODUCT IS BUILT FROM: the one composition root of the API's HTTP side.
 *
 * The gateway is kernel and may import no area, so it is handed the parts: the routes NestJS serves, what answers a request no
 * route took, and the error handler. The request front is built ONCE here and both get the same instances, so there is one rate
 * limiter with one count. Nothing is started: src/index.ts serves the gateway, and a test or a harness builds the same one with
 * createGateway(createGatewayInput()).
 *
 * `whitelist` is the origins CORS lets in; src/index.ts hands it to socket.io. `ready` is the database check of GET /health/ready,
 * handed in by src/index.ts, which holds the database (this root holds no Prisma client).
 */
export function createGatewayInput(
  options: { ready?: () => Promise<boolean> } = {},
): GatewayInput & { lastStep: express.Express; whitelist: string[] } {
  const { front, whitelist } = createRequestFront();
  const errorHandler = createGlobalErrorHandler(whitelist);
  return {
    modules: [PortedRoutesModule.register({ front })],
    lastStep: createLastStep({ front, whitelist, errorHandler, ready: options.ready }),
    errorHandler,
    whitelist: whitelist as string[],
  };
}
