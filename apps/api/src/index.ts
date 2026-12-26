import "./utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import chalk from "chalk";
import http from "http";
import { port } from "./lib/config";
import prisma from "./lib/prisma";
import logger from "./lib/logger";
import { validateEnvironmentVariables } from "./lib/env-validation";
import { connectDatabase, databaseAnswers } from "./lib/connect-database";
import { initializeRedis } from "./lib/redis";
import { Server as SocketIOServer } from "socket.io";
import { createGatewayInput } from "./routes/gateway-input";
import { createGateway } from "./gateway/create-gateway";
import { registerScannerSocketHandlers } from "./realtime/scanner";
import { startAutomationScheduler } from "./services/jobs/scheduler";
import { reportSignInCodeProblems } from "./services/otp-delivery.service";
import { registerBooksModulePorts } from "./routes/books-module-ports";
import { flushProcessFaults, installProcessFaultHandlers } from "./lib/process-fault";

// The process-wide catch (Brief 19). The policy is src/lib/process-fault.ts and nowhere else:
// an unhandled rejection is logged in full, alerted, and the process keeps serving; an uncaught
// exception is logged, alerted, and the process exits for the supervisor (pm2) to start it again.
// Installed here only. The modules imported above have already been evaluated by the time this
// line runs; a rejection is only reported after the current tick, so none is missed. Scripts and
// tests do not load this file.
let httpServer: http.Server | undefined;
let realtime: SocketIOServer | undefined;

/**
 * HOW LONG A STOP WAITS FOR THE REQUESTS IN FLIGHT. A deploy or a restart sends SIGTERM: the server stops taking new
 * requests at once and lets those it holds finish, up to this long, before it disconnects the database and ends. Without the
 * wait, a payment being recorded when the signal came was cut off with the process. docker-compose.yml gives the API 30 s
 * before it is killed, which is more than this.
 */
const SHUTDOWN_GRACE_MS = 20_000;

/** Stops taking requests and waits for the ones in flight, at most SHUTDOWN_GRACE_MS. Never rejects. */
function finishRequests(): Promise<void> {
  const server = httpServer;
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    const late = setTimeout(() => {
      logger.warn(`Requests still open after ${SHUTDOWN_GRACE_MS / 1000} s; closing them`);
      server.closeAllConnections();
      resolve();
    }, SHUTDOWN_GRACE_MS);
    late.unref();
    // The scanner's sockets stay open for good; they reconnect to the next process by themselves.
    realtime?.disconnectSockets(true);
    // Takes no new connection, closes the idle ones, and calls back when the last request has been answered.
    server.close(() => {
      clearTimeout(late);
      resolve();
    });
  });
}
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

const gatewayInput = createGatewayInput({ ready: () => databaseAnswers(prisma) });
const PORT = port || 3000;

// Start server
async function startServer() {
  try {
    // Test database connection
    await connectDatabase(prisma);
    logger.success("Database connected successfully");
    await reportSignInCodeProblems();

    // The server answers through the NestJS gateway (src/gateway/create-gateway.ts).
    const gateway = await createGateway(gatewayInput);
    const server = http.createServer(gateway.getHttpAdapter().getInstance());
    httpServer = server;
    const io = new SocketIOServer(server, {
      cors: {
        origin: gatewayInput.whitelist,
        credentials: true,
      },
    });

    realtime = io;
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
      // Starts the scheduled jobs only when AUTOMATION_ENABLED is true (the settings: src/services/jobs/scheduler.ts).
      startAutomationScheduler();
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
    await finishRequests();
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
    await finishRequests();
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
