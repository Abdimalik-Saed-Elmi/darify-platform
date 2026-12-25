import "./utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import express from "express";
import fileUploadErrorHandler from "./middlewares/fileUploadErrorHandler";
import { registerHandover, type Handover, type LegacyErrorHandler } from "./gateway/handover";
import { PortedRoutesModule } from "./routes/nest/ported-routes";
import { createGlobalErrorHandler } from "./gateway/error-handler";
import { createRequestFront } from "./platform/request-front";
import { createLastStep } from "./platform/last-step";

/*
 * THE LEGACY EXPRESS APP, BUILT WITHOUT LISTENING (P2-03, the gateway shell).
 *
 * A test or a harness can build the very app production serves with it, without starting a server,
 * installing the process-wide catch or connecting Redis: src/index.ts does those. The middleware in
 * front of everything is built by src/platform/request-front.ts, the error handler by
 * src/gateway/error-handler.ts; what is left here is /health and the 404.
 *
 * NOTHING REACHES IT ANY MORE. The NestJS gateway (src/gateway/create-gateway.ts) still has it underneath as its fallback, but
 * the last step handed over below (src/platform/last-step.ts) answers /health and every address no route serves before it.
 *
 * `whitelist` is returned as well because src/index.ts hands it to socket.io.
 */
export function createLegacyExpressApp(): { app: express.Express; whitelist: string[] } {
  const app = express();
  // Trust proxy - REQUIRED when behind nginx/reverse proxy for correct IP resolution
  // This allows rate limiting and logging to correctly identify client IPs from X-Forwarded-For header
  app.set("trust proxy", 1); // Trust first proxy (nginx)

  // The front middleware, built once here (src/platform/request-front.ts). The routes NestJS serves run THE SAME instances in the
  // same order (#103, registerHandover below) - one rate limiter window.
  const { front, whitelist } = createRequestFront();
  for (const middleware of front) app.use(middleware);

  // Health check endpoint
  app.get("/health", (req, res) => {
    res.status(200).json({
      status: "OK",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  // Add file upload error handler
  app.use(fileUploadErrorHandler);

  // Public webhooks (no auth)
  // ADR-060: Hormuud's and both WaafiPay webhooks are served by NestJS (src/routes/nest/binders/hormuud-webhook.ts, waafipay-webhooks.ts), behind the middleware above.

  // ADR-060: every mount (/auth, /settings, /global, /admin, /manager, /tenant, /property-owner, /utility) is served by NestJS, each
  // route behind its mount's guards (src/routes/nest). An address under them that no route serves is answered 404.

  // 404 handler - ensure CORS headers are set
  app.use("*", (req, res) => {
    // Set CORS headers for 404 responses
    const origin = req.headers.origin;
    if (origin && whitelist.indexOf(origin) !== -1) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }
    res.status(404).json({
      error: "Route not found",
      path: req.originalUrl,
    });
  });

  // Global error handler - ensure CORS headers are set (src/gateway/error-handler.ts, #104)
  const globalErrorHandler = createGlobalErrorHandler(whitelist);
  app.use(globalErrorHandler);

  // #103: hand the routes NestJS now serves, this error handler and the last step to the gateway (src/gateway/handover.ts).
  registerHandover(app, {
    modules: [PortedRoutesModule.register({ front })],
    errorHandler: globalErrorHandler as unknown as LegacyErrorHandler,
    lastStep: createLastStep({ front, whitelist, errorHandler: globalErrorHandler }) as unknown as Handover["lastStep"],
  });

  return { app, whitelist: whitelist as string[] };
}
