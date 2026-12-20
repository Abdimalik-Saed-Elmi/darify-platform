/**
 * Brief 19 (ledger review M4): every detached promise in `src` that `detached-promises.ts` can see,
 * as it stood when the process-wide catch was added (42 sites in 32 entries).
 *
 * **The list may only shrink.** A site that is not on it fails the build; an entry whose sites are
 * gone, or fewer than its count, fails as stale. To add one, read `src/lib/process-fault.ts` first:
 * the process keeps serving after an unhandled rejection only because nothing here writes money
 * without its own catch.
 *
 * `basis` starts with MONEY for a site that writes money, and says what brings it to a known
 * state. There are two: one that runs (the background books catch-up) and one that does not
 * (the hourly cron tick, whose scheduler is not started; ledger re-check N6).
 */
import type { KnownDetachedPromise } from "./detached-promises";

const LOG_ROW = "not money: the outbound-message log row; the callee's whole body is in try/catch";
const NOTIFY = "not money: staff notifications; the callee's whole body is in try/catch";
const SCRIPT = "not money in the server: a script run by hand, never loaded by the server; its promise ends in .catch";
const CATCH_ITSELF = "not money: the process-wide catch itself; the callee never rejects (every path is inside a try)";

export const KNOWN_DETACHED_PROMISES: readonly KnownDetachedPromise[] = [
  // ----- the one that writes money -----
  {
    file: "src/services/books/books-catch-up.service.ts",
    kind: "VOID",
    what: "(async function)",
    count: 1,
    basis: "MONEY: the background books catch-up and the modules' re-posting. Whole body in try/catch/finally; each record posts in its own transaction; the catch writes the CATCH_UP_BACKGROUND alarm row (raisePostingFailure never throws); what is unposted stays waiting and the next sync posts it",
  },

  // ----- messaging and notifications -----
  // #163: the two maintenance controllers' four sites (two each) are one store's two (both routers call it).
  { file: "src/areas/pm/maintenance/infrastructure/prisma-maintenance.ts", kind: "VOID", what: "sendMaintenanceCreatedMessages", count: 1, basis: NOTIFY },
  { file: "src/areas/pm/maintenance/infrastructure/prisma-maintenance.ts", kind: "VOID", what: "sendMaintenanceUpdatedMessages", count: 1, basis: NOTIFY },
  // #221: the port awaits recordOutboundMessage, whose whole body is in try/catch; the controller does not await the port.
  { file: "src/areas/platform/company-settings/presentation/whatsapp-settings.controller.ts", kind: "VOID", what: "this.settings.logMessage", count: 2, basis: LOG_ROW },
  { file: "src/services/messaging/automated-message.service.ts", kind: "VOID", what: "recordOutboundMessage", count: 2, basis: LOG_ROW },
  { file: "src/services/messaging/logged-send.ts", kind: "VOID", what: "recordOutboundMessage", count: 5, basis: LOG_ROW },
  { file: "src/services/sms/sms-outbound.service.ts", kind: "VOID", what: "recordOutboundMessage", count: 2, basis: LOG_ROW },

  // ----- WhatsApp Web -----
  { file: "src/services/integration/whatsapp-web.service.ts", kind: "VOID", what: "bootClient", count: 1, basis: "not money: restoring a WhatsApp session; .catch on the call" },
  { file: "src/services/integration/whatsapp-web.service.ts", kind: "FLOATING", what: "attachClientEvents", count: 1, basis: "not money: registers the listeners; declared async but awaits nothing, so it cannot reject after its first line" },
  { file: "src/services/integration/whatsapp-web.service.ts", kind: "CALLBACK", what: "client.on ready", count: 1, basis: "not money: whole body in try/catch" },
  { file: "src/services/integration/whatsapp-web.service.ts", kind: "CALLBACK", what: "client.on auth_failure", count: 1, basis: "not money: the stored session status; NO catch of its own (catch-report F2), reported by the process-wide catch" },
  { file: "src/services/integration/whatsapp-web.service.ts", kind: "CALLBACK", what: "client.on disconnected", count: 1, basis: "not money: the stored session status; NO catch of its own (catch-report F2), reported by the process-wide catch" },

  // ----- the scanner sockets -----
  { file: "src/realtime/scanner.ts", kind: "CALLBACK", what: "socket.on scanner:pos:join", count: 1, basis: "not money: pairing in Redis; NO catch of its own (catch-report F2), reported by the process-wide catch" },
  { file: "src/realtime/scanner.ts", kind: "CALLBACK", what: "socket.on scanner:phone:join", count: 1, basis: "not money: pairing in Redis; NO catch of its own (catch-report F2), reported by the process-wide catch" },
  { file: "src/realtime/scanner.ts", kind: "CALLBACK", what: "socket.on scanner:barcode", count: 1, basis: "not money: relays a barcode, writes no sale; NO catch of its own (catch-report F2), reported by the process-wide catch" },
  { file: "src/realtime/scanner.ts", kind: "CALLBACK", what: "socket.on disconnect", count: 1, basis: "not money: whole body in try/catch" },

  // ----- sign-in and tokens -----
  { file: "src/controller/auth/AuthController.ts", kind: "CHAIN", what: "prisma.user.update", count: 2, basis: "not money: the lastLogin stamp; .catch on the call" },
  { file: "src/lib/token-blacklist.ts", kind: "CHAIN", what: "this.cleanupExpiredTokens", count: 1, basis: "not money: the hourly clean-up timer; .catch on the call" },

  // ----- the scheduler (not started: src/index.ts leaves startAutomationScheduler commented out) -----
  { file: "src/services/jobs/scheduler.ts", kind: "CALLBACK", what: "cron.schedule", count: 1, basis: "MONEY, NOT RUNNING: the hourly tick runs auto-invoice, which creates Invoices; each job in its own try/catch, but a failed job is only logged, with NO alarm row (catch-report F3: that must be fixed before startAutomationScheduler is switched on in src/index.ts)" },
  { file: "src/services/jobs/scheduler.ts", kind: "CALLBACK", what: "cron.schedule * * * * *", count: 1, basis: "not money, NOT RUNNING: the demo message poll; whole body in try/catch/finally" },

  // ----- the entry point and the catch itself -----
  { file: "src/index.ts", kind: "FLOATING", what: "startServer", count: 1, basis: "not money: start-up; whole body in try/catch, then exit 1" },
  { file: "src/index.ts", kind: "CALLBACK", what: "process.on SIGTERM", count: 1, basis: "not money: shutdown; try/catch/finally, the exit is in the finally" },
  { file: "src/index.ts", kind: "CALLBACK", what: "process.on SIGINT", count: 1, basis: "not money: shutdown; try/catch/finally, the exit is in the finally" },
  { file: "src/lib/process-fault.ts", kind: "VOID", what: "flush", count: 2, basis: CATCH_ITSELF },
  { file: "src/lib/process-fault.ts", kind: "VOID", what: "reporter.unhandledRejection", count: 1, basis: CATCH_ITSELF },
  { file: "src/lib/process-fault.ts", kind: "VOID", what: "reporter.uncaughtException", count: 2, basis: CATCH_ITSELF },
  { file: "src/lib/process-fault.ts", kind: "CHAIN", what: "reporter.flush", count: 1, basis: CATCH_ITSELF },

  // ----- scripts run by hand -----
  { file: "src/prisma/backfill-is-own-company-utility.ts", kind: "CHAIN", what: "run", count: 1, basis: SCRIPT },
  { file: "src/prisma/purge-company-data.ts", kind: "CHAIN", what: "main", count: 1, basis: SCRIPT },
  { file: "src/prisma/starting-data.ts", kind: "CHAIN", what: "createStartingData", count: 1, basis: SCRIPT },
  { file: "src/prisma/create-platform-admin.ts", kind: "CHAIN", what: "main", count: 1, basis: SCRIPT },
  { file: "src/prisma/seed.ts", kind: "CHAIN", what: "main", count: 1, basis: SCRIPT },
];
