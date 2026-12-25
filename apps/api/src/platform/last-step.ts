import express from "express";
import fileUploadErrorHandler from "@/middlewares/fileUploadErrorHandler";

/**
 * WHAT ANSWERS A REQUEST NO ROUTE TOOK: /health, and the app's own 404 for every other address.
 *
 * The gateway runs it behind every route NestJS serves (src/gateway/gateway.module.ts). It is a small Express 4 app holding the
 * request front (src/platform/request-front.ts: the same instances every route runs), then these answers. So an address nobody
 * serves has the security and CORS headers, is counted by the general limit, is written to the log, and has its preflight
 * answered as any other; and what the front itself refuses (a body that is not JSON or is too large, an Origin that is not
 * allowed) is answered as it is in front of a route. Nothing passes it: it is called without `next`.
 */
export function createLastStep(input: {
  front: readonly express.RequestHandler[];
  /** The origins the 404 names itself to: the front's own list. */
  whitelist: ReadonlyArray<string | undefined>;
  errorHandler: express.ErrorRequestHandler;
}): express.Express {
  const { front, whitelist, errorHandler } = input;
  const app = express();
  // Trust the first proxy (nginx): it decides the address the limiter and the log see.
  app.set("trust proxy", 1);
  for (const middleware of front) app.use(middleware);

  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "OK",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  app.use(fileUploadErrorHandler);

  app.use("*", (req, res) => {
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

  app.use(errorHandler);
  return app;
}
