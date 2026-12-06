import "./utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import chalk from "chalk";
import logger from "./lib/logger";
import { getRedisClient, isRedisConnected } from "./lib/redis";
import RedisStore from "rate-limit-redis";
import authRouter from "./routes/authRoutes";
import settingsRoutes from "./routes/settings/settings.Routes";
import globalRoutes from "./routes/global";
import fileUploadErrorHandler from "./middlewares/fileUploadErrorHandler";
import { sanitizeAll } from "./middlewares/sanitize";
import { apiLogger } from "./middlewares/api-logger";
import adminRoutes from "./routes/admin";
import managerRoutes from "./routes/manager/Manager.Routes";
import tenantPortalRoutes from "./routes/tenant/TenantPortal.Routes";
import propertyOwnerRoutes from "./routes/property-owner/PropertyOwner.Routes";
import utilityRoutes from "./routes/utility/index";
import hormuudWebhookRoutes from "./routes/public/hormuudWebhook.routes";
import waafipayWebhookRoutes from "./routes/public/waafipayWebhook.routes";
import waafipayPlatformWebhookRoutes from "./routes/public/waafipayPlatformWebhook.routes";
import { registerHandover, type LegacyErrorHandler } from "./gateway/handover";
import { PortedRoutesModule } from "./routes/nest/ported-routes";

/*
 * THE LEGACY EXPRESS APP, BUILT WITHOUT LISTENING (P2-03, the gateway shell).
 *
 * Moved here from src/index.ts unchanged, statement for statement and in the same order, so that a
 * test or a harness can build the very app production serves without starting a server, installing
 * the process-wide catch or connecting Redis. src/index.ts still does those, in the order it always
 * did, and calls this where it used to build the app inline.
 *
 * The app is served through the NestJS gateway (src/gateway/create-gateway.ts), which mounts it as
 * its fallback: every request Nest does not route itself - today, every request - reaches this app
 * exactly as it reached it when it was the http.Server's own handler.
 *
 * `whitelist` is returned as well because src/index.ts hands it to socket.io.
 */
export function createLegacyExpressApp(): { app: express.Express; whitelist: string[] } {
  const app = express();
  // #103: the front middleware, each instance kept as it is used, so the routes NestJS now serves run
  // THE SAME instances in the same order (src/routes/nest/ported-routes.ts) - one rate limiter window.
  const front: express.RequestHandler[] = [];
  const useFront = (mw: express.RequestHandler) => {
    front.push(mw);
    app.use(mw);
  };

  // Trust proxy - REQUIRED when behind nginx/reverse proxy for correct IP resolution
  // This allows rate limiting and logging to correctly identify client IPs from X-Forwarded-For header
  app.set("trust proxy", 1); // Trust first proxy (nginx)

  // CORS whitelist configuration
  // CORS_ORIGIN accepts a comma-separated list of extra origins.
  // Values are trimmed and trailing slashes removed so they match the browser's Origin header exactly.
  const whitelist = [
    "http://localhost:3000",
    process.env.FRONTEND_URL,
    process.env.ADMIN_URL,
    process.env.AGENCY_URL,
    ...(process.env.CORS_ORIGIN || "").split(","),
  ]
    .map((origin) => origin?.trim().replace(/\/+$/, ""))
    .filter(Boolean); // Remove empty/undefined values

  const corsOptions = {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Handle requests without origin header
      if (!origin) {
        // In development, allow requests with no origin (for testing with curl, Postman, etc.)
        if (process.env.NODE_ENV !== "production") {
          return callback(null, true);
        }

        // In production, allow same-origin requests (no origin header is common for same-origin requests)
        // This is safe because same-origin requests don't need CORS validation
        // We'll log it for monitoring but allow it
        logger.info(
          "ℹ️  Request with no origin header (likely same-origin request)",
        );
        return callback(null, true);
      }

      // Validate origin against whitelist
      if (whitelist.indexOf(origin) !== -1) {
        callback(null, true);
      } else {
        logger.warn(`⚠️  CORS blocked origin: ${origin}`);
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Accept",
      "Origin",
      "Access-Control-Request-Method",
      "Access-Control-Request-Headers",
      // Utility portal multi-company scope (see api-client + resolveUtilityContext)
      "X-Utility-Company-Id",
    ],
    exposedHeaders: ["Content-Range", "X-Content-Range"],
    maxAge: 86400, // 24 hours - cache preflight requests
  };

  // Rate limiting with Redis store (falls back to memory if Redis unavailable)
  const redisClient = getRedisClient();
  const limiter = rateLimit({
    store:
      redisClient && isRedisConnected()
        ? new RedisStore({
            // @ts-ignore - rate-limit-redis types may be outdated
            client: redisClient,
            prefix: "rl:",
          } as any)
        : undefined, // Falls back to memory store
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: "Too many requests from this IP, please try again later.",
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      // Skip rate limiting for authenticated message notification endpoints
      // These are user-specific and authenticated, so they don't need strict rate limiting
      const path = req.path || "";
      const url = req.originalUrl || "";
      return (
        path.includes("/notifications/messages") ||
        url.includes("/webhooks/") ||
        url.includes("/admin/settings/") ||
        url.includes("/global/settings/")
      );
    },
  });

  // Middleware
  // Configure helmet with CSP
  useFront(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'", // Needed for some frontend frameworks
            "'unsafe-eval'", // Only if absolutely necessary
          ],
          styleSrc: [
            "'self'",
            "'unsafe-inline'", // Needed for inline styles
            "https://fonts.googleapis.com",
          ],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: [
            "'self'",
            "data:",
            "https:",
            "http:", // Allow images from any source (adjust as needed)
          ],
          connectSrc: [
            "'self'",
            process.env.FRONTEND_URL || "http://localhost:3000",
            process.env.ADMIN_URL || "http://localhost:3001",
          ],

          frameSrc: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests:
            process.env.NODE_ENV === "production" ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false, // Disable if it breaks your app
    }),
  );
  useFront(cors(corsOptions));

  // Custom morgan format with beautiful colors
  morgan.token(
    "status-colored",
    (req: express.Request, res: express.Response) => {
      const status = res.statusCode;
      if (status >= 500) return chalk.red(status.toString());
      if (status >= 400) return chalk.yellow(status.toString());
      if (status >= 300) return chalk.cyan(status.toString());
      return chalk.green(status.toString());
    },
  );

  morgan.token("method-colored", (req: express.Request) => {
    const method = req.method;
    if (method === "GET") return chalk.blue(method);
    if (method === "POST") return chalk.green(method);
    if (method === "PUT") return chalk.yellow(method);
    if (method === "DELETE") return chalk.red(method);
    return chalk.white(method);
  });

  useFront(
    morgan((tokens, req, res) => {
      const method = tokens["method-colored"](req, res);
      const url = chalk.cyan(tokens.url(req, res));
      const status = tokens["status-colored"](req, res);
      const responseTime = chalk.gray(`${tokens["response-time"](req, res)}ms`);
      return `${chalk.gray(`[${new Date().toLocaleTimeString()}]`)} ${method} ${url} ${status} ${responseTime}`;
    }),
  );

  useFront(limiter);
  useFront(
    express.json({
      limit: "50mb",
      verify: (req, _res, buf) => {
        const request = req as express.Request;
        if (request.originalUrl?.includes("/webhooks/waafipay")) {
          request.rawBody = buf;
        }
      },
    }),
  );
  useFront(express.urlencoded({ extended: true, limit: "50mb" }));
  useFront(cookieParser()); // Parse cookies

  // Input sanitization middleware (XSS prevention)
  // Apply to all routes except file uploads (which need special handling)
  useFront(sanitizeAll);

  // API request/response logging (without sensitive data)
  useFront(apiLogger);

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
  app.use("/api/v1/webhooks/hormuud", hormuudWebhookRoutes);
  app.use("/api/v1/webhooks/waafipay", waafipayWebhookRoutes);
  app.use("/api/v1/webhooks/waafipay/platform", waafipayPlatformWebhookRoutes);

  // Global Routes
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/settings", settingsRoutes);
  app.use("/api/v1/global", globalRoutes);
  app.use("/api/v1/admin", adminRoutes);
  app.use("/api/v1/manager", managerRoutes);
  app.use("/api/v1/tenant", tenantPortalRoutes);
  app.use("/api/v1/property-owner", propertyOwnerRoutes);
  app.use("/api/v1/utility", utilityRoutes);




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

  // Global error handler - ensure CORS headers are set
  const globalErrorHandler = (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    // Set CORS headers for error responses
    const origin = req.headers.origin;
    if (origin && whitelist.indexOf(origin) !== -1) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }

    logger.error("Unhandled error:", err.message);
    if (process.env.NODE_ENV === "development") {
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
  app.use(globalErrorHandler);

  // #103: hand the routes NestJS now serves, and this error handler, to the gateway (src/gateway/handover.ts).
  registerHandover(app, {
    modules: [PortedRoutesModule.register({ front })],
    errorHandler: globalErrorHandler as unknown as LegacyErrorHandler,
  });


  return { app, whitelist: whitelist as string[] };
}
