import "./utils/process-zone"; // first: the process zone never decides a day (Brief 15 A, R10-G1)
import chalk from "chalk";
import http from "http";
import { port } from "./lib/config";
import prisma from "./lib/prisma";
import logger from "./lib/logger";
import { validateEnvironmentVariables } from "./lib/env-validation";
import { connectDatabase } from "./lib/connect-database";
import { initializeRedis } from "./lib/redis";
import { Server as SocketIOServer } from "socket.io";
import { createLegacyExpressApp } from "./legacy-express-app";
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

const { app, whitelist } = createLegacyExpressApp();
const PORT = port || 3000;

// Start server
async function startServer() {
  try {
    // Test database connection
    await connectDatabase(prisma);
    logger.success("Database connected successfully");
    await reportSignInCodeProblems();

    // P2-03: the server answers through the NestJS gateway. Nest routes nothing yet, so every request
    // falls through to the legacy Express app below it, exactly as when the app was this handler itself.
    const gateway = await createGateway(app);
    const server = http.createServer(gateway.getHttpAdapter().getInstance());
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
