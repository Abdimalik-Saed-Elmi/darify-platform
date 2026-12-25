import type express from "express";
import logger from "@/lib/logger";

/**
 * THE API'S GLOBAL ERROR HANDLER, as a function of the CORS whitelist. The gateway answers every error a NestJS
 * route lets escape with it (LegacyErrorFilter), and the last step (src/platform/last-step.ts) ends in it. The read
 * harness (scripts/postgres-boot/serve-aggregate.ts) hands the same function to the gateway for the routes
 * NestJS serves there, so an escaping error is answered as production answers it - not by Express's default
 * HTML handler (the #135 review).
 */
export function createGlobalErrorHandler(whitelist: ReadonlyArray<string | undefined>): express.ErrorRequestHandler {
  return (
    err: any, // eslint-disable-line @typescript-eslint/no-explicit-any
    req: express.Request,
    res: express.Response,
    next: express.NextFunction, // eslint-disable-line @typescript-eslint/no-unused-vars
  ) => {
    // Set CORS headers for error responses
    const origin = req.headers.origin;
    if (origin && whitelist.indexOf(origin) !== -1) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }

    // A part of the path that cannot be decoded may be a token, an invitation's: the log says what failed, not the part.
    const undecodable = typeof err?.message === "string" && err.message.startsWith("Failed to decode param");
    logger.error("Unhandled error:", undecodable ? "Failed to decode param" : err.message);
    if (process.env.NODE_ENV === "development" && !undecodable) {
      logger.debug("Error stack:", err.stack);
    }
    res.status(500).json({
      error: "Something went wrong!",
      message:
        process.env.NODE_ENV === "development"
          ? err.message
          : "Internal server error",
    });
  };
}
