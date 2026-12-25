import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import chalk from "chalk";
import RedisStore from "rate-limit-redis";
import logger from "@/lib/logger";
import { getRedisClient, isRedisConnected } from "@/lib/redis";
import { REQUEST_WINDOW_MS, notCounted, requestLimit } from "@/lib/request-limit";
import { apiLogger, redactUrl } from "@/middlewares/api-logger";
import { sanitizeAll } from "@/middlewares/sanitize";

/**
 * THE REQUEST FRONT: the middleware every request passes before its route, whoever serves it.
 *
 * In this order: security headers, CORS, the request line in the log, the general rate limit, the JSON and form bodies, the
 * cookies, the sanitiser and the API log. The order is part of what a caller sees: a request over the limit has its CORS headers
 * already, and a body is read only for a request inside the limit.
 *
 * It is built ONCE for each gateway (src/routes/gateway-input.ts), and the same instances stand in front of the routes NestJS serves
 * (src/routes/nest/binders/chain.ts) and of the last step (./last-step.ts): one rate limiter, so one count for all. Whoever runs them sets
 * `trust proxy` to 1 on its own Express app, which decides the address the limiter and the log see.
 *
 * `whitelist` is the origins CORS lets in. The 404, the error handler and socket.io answer by the same list.
 */
export function createRequestFront(): { front: readonly express.RequestHandler[]; whitelist: (string | undefined)[] } {
  const front: express.RequestHandler[] = [];
  const useFront = (mw: express.RequestHandler) => {
    front.push(mw);
  };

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
    windowMs: REQUEST_WINDOW_MS,
    ...requestLimit(), // each signed-in user alone, everybody else by address
    message: "Too many requests from this IP, please try again later.",
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      // Skip rate limiting for authenticated message notification endpoints
      // These are user-specific and authenticated, so they don't need strict rate limiting
      const path = req.path || "";
      return path.includes("/notifications/messages") || notCounted(req);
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
      const url = chalk.cyan(redactUrl(tokens.url(req, res) ?? ""));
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

  return { front, whitelist };
}
