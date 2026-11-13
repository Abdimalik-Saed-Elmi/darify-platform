import "./utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import chalk from "chalk";
import http from "http";
import { port } from "./lib/config";
import prisma from "./lib/prisma";
import logger from "./lib/logger";
import { validateEnvironmentVariables } from "./lib/env-validation";
import { initializeRedis, getRedisClient, isRedisConnected } from "./lib/redis";
import RedisStore from "rate-limit-redis";
import { Server as SocketIOServer } from "socket.io";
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
import { registerScannerSocketHandlers } from "./realtime/scanner";
import { startAutomationScheduler } from "./services/jobs/scheduler";
import hormuudWebhookRoutes from "./routes/public/hormuudWebhook.routes";
import waafipayWebhookRoutes from "./routes/public/waafipayWebhook.routes";
import waafipayPlatformWebhookRoutes from "./routes/public/waafipayPlatformWebhook.routes";
import { registerBooksModulePorts } from "./routes/books-module-ports";
import { flushProcessFaults, installProcessFaultHandlers } from "./lib/process-fault";

// The process-wide catch (Brief 19). The policy is src/lib/process-fault.ts and nowhere else:
// an unhandled rejection is logged in full, alerted, and the process keeps serving; an uncaught
// exception is logged, alerted, and the process exits for the supervisor (pm2) to start it again.
// Installed here only. The modules imported above have already been evaluated by the time this
// line runs; a rejection is only reported after the current tick, so none is missed. Scripts and
// tests do not load this file.
let httpServer: http.Server | undefined;
installProcessFaultHandlers({
  stopAccepting: () => {
    httpServer?.close();
  },
});

// Load and validate environment variables
validateEnvironmentVariables();

// The books' module ports (P2-1): stock and shop plug into the catch-up and subledger ports.
registerBooksModulePorts();

// Initialize Redis connection
initializeRedis();

const app = express();
const PORT = port || 3000;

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
  max: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP per windowMs (.env.example: RATE_LIMIT_MAX_REQUESTS)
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
app.use(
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
app.use(cors(corsOptions));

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

app.use(
  morgan((tokens, req, res) => {
    const method = tokens["method-colored"](req, res);
    const url = chalk.cyan(tokens.url(req, res));
    const status = tokens["status-colored"](req, res);
    const responseTime = chalk.gray(`${tokens["response-time"](req, res)}ms`);
    return `${chalk.gray(`[${new Date().toLocaleTimeString()}]`)} ${method} ${url} ${status} ${responseTime}`;
  }),
);

app.use(limiter);
app.use(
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
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(cookieParser()); // Parse cookies

// Input sanitization middleware (XSS prevention)
// Apply to all routes except file uploads (which need special handling)
app.use(sanitizeAll);

// API request/response logging (without sensitive data)
app.use(apiLogger);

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
app.use(
  (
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
  },
);

// Start server
async function startServer() {
  try {
    // Test database connection
    await prisma.$connect();
    logger.success("Database connected successfully");

    const server = http.createServer(app);
    httpServer = server;
    const io = new SocketIOServer(server, {
      cors: {
        origin: whitelist as string[],
        credentials: true,
      },
    });

    registerScannerSocketHandlers(io);

    server.listen(PORT, () => {
      console.log(
        "\n" + chalk.bold.cyan("╔════════════════════════════════════════╗"),
      );
      console.log(
        chalk.bold.cyan("║") +
          chalk.bold.white("      🚀 Server Started Successfully    ") +
          chalk.bold.cyan("║"),
      );
      console.log(
        chalk.bold.cyan("╚════════════════════════════════════════╝\n"),
      );
      logger.info(
        `Server running on port ${chalk.bold.yellow(PORT.toString())}`,
      );
      logger.info(
        `Environment: ${chalk.bold.magenta(process.env.NODE_ENV || "development")}`,
      );
      logger.info(
        `Health check: ${chalk.underline.cyan(`http://localhost:${PORT}/health`)}`,
      );
      // console.log("");
      // startAutomationScheduler();
    });
  } catch (error) {
    logger.error("Failed to start server:", error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on("SIGTERM", async () => {
  logger.warn("SIGTERM received, shutting down gracefully");
  // Brief 19: with the process-wide catch a failed disconnect no longer ends the process by
  // itself, so the exit is in a finally: a shutdown that was asked for always happens.
  try {
    // What the catch counted in its last window is logged and alerted before the exit (bounded).
    await flushProcessFaults();
    await prisma.$disconnect();
    logger.success("Database disconnected");
  } catch (error) {
    logger.error("Database disconnect failed during shutdown:", error);
  } finally {
    process.exit(0);
  }
});

process.on("SIGINT", async () => {
  logger.warn("SIGINT received, shutting down gracefully");
  // Brief 19: with the process-wide catch a failed disconnect no longer ends the process by
  // itself, so the exit is in a finally: a shutdown that was asked for always happens.
  try {
    // What the catch counted in its last window is logged and alerted before the exit (bounded).
    await flushProcessFaults();
    await prisma.$disconnect();
    logger.success("Database disconnected");
  } catch (error) {
    logger.error("Database disconnect failed during shutdown:", error);
  } finally {
    process.exit(0);
  }
});

startServer();
