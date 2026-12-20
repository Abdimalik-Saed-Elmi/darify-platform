import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { Client, LocalAuth, MessageMedia } from "whatsapp-web.js";
import logger from "@/utils/logger";
import {
  assertValidPdfBuffer,
  parsePdfBase64,
  sanitizePdfFilename,
} from "@/utils/pdf-attachment";

export type WhatsAppWebStatus =
  | "disconnected"
  | "initializing"
  | "qr"
  | "authenticating"
  | "ready"
  | "failed";

export type WhatsAppWebScope =
  | { type: "company"; companyId: string }
  /** `parentCompanyId` is the Company the provider serves: its settings row names it on PostgreSQL (ADR-054). */
  | { type: "utility"; utilityCompanyId: string; parentCompanyId: string }
  | { type: "platform" };

export type WhatsAppWebLiveState = {
  webStatus: WhatsAppWebStatus;
  qrCode?: string;
  linkedPhone?: string;
  linkedPushName?: string;
  error?: string;
};

export type WhatsAppWebHooks = {
  onReady: (info: { phone: string; pushName?: string }) => Promise<void>;
  onDisconnected: () => Promise<void>;
  onAuthFailure: (message: string) => Promise<void>;
};

type SessionRuntime = {
  status: WhatsAppWebStatus;
  qrCode?: string;
  linkedPhone?: string;
  linkedPushName?: string;
  error?: string;
  client?: Client;
  bootPromise?: Promise<void>;
};

const sessions = new Map<string, SessionRuntime>();

/** Restoring an authenticated WA Web session can take >45s on Windows VPS/dev. */
const WA_READY_TIMEOUT_MS = 120_000;

function authRoot(): string {
  const root = path.join(process.cwd(), ".wwebjs_auth");
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return root;
}

export function sessionKeyFromScope(scope: WhatsAppWebScope): string {
  if (scope.type === "company") return `company_${scope.companyId}`;
  if (scope.type === "utility") return `utility_${scope.utilityCompanyId}`;
  return "platform";
}

function clientIdForKey(sessionKey: string): string {
  return sessionKey.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function sessionDirForKey(sessionKey: string): string {
  return path.join(authRoot(), `session-${clientIdForKey(sessionKey)}`);
}

function clearPuppeteerProfileLocks(sessionDir: string): void {
  if (!fs.existsSync(sessionDir)) return;

  const lockNames = new Set([
    "SingletonLock",
    "SingletonSocket",
    "SingletonCookie",
    "lockfile",
  ]);

  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;

    for (const name of lockNames) {
      const lockPath = path.join(dir, name);
      try {
        if (fs.existsSync(lockPath)) {
          fs.rmSync(lockPath, { force: true });
        }
      } catch {
        // ignore — file may be held briefly
      }
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name));
      }
    }
  };

  walk(sessionDir);
}

function killBrowserProcessesForSessionDir(sessionDir: string): void {
  const marker = sessionDir.replace(/\\/g, "/");
  try {
    if (process.platform === "win32") {
      const escaped = marker.replace(/'/g, "''");
      execSync(
        `powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -like '*${escaped}*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"`,
        { stdio: "ignore", timeout: 15_000 },
      );
      return;
    }

    execSync(`pkill -f "${marker}"`, { stdio: "ignore", timeout: 10_000 });
  } catch {
    // no matching process or kill unsupported
  }
}

type ForceCleanupOptions = {
  /** Avoid awaiting bootPromise — required when cleanup runs inside bootClient. */
  skipBootWait?: boolean;
  /** Remove persisted Chromium profile (forces a fresh QR link). */
  removeSessionDir?: boolean;
};

/** Tear down in-memory client and clear stale Chromium profile locks. */
export async function forceCleanupWhatsAppSession(
  sessionKey: string,
  options: ForceCleanupOptions = {},
): Promise<void> {
  const runtime = sessions.get(sessionKey);
  const sessionDir = sessionDirForKey(sessionKey);

  if (!options.skipBootWait && runtime?.bootPromise) {
    try {
      await runtime.bootPromise;
    } catch {
      // ignore
    }
  }

  if (runtime?.client) {
    try {
      await runtime.client.destroy();
    } catch {
      // ignore
    }
    runtime.client = undefined;
  }

  killBrowserProcessesForSessionDir(sessionDir);
  clearPuppeteerProfileLocks(sessionDir);

  if (options.removeSessionDir && fs.existsSync(sessionDir)) {
    try {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  if (runtime) {
    if (runtime.status !== "ready") {
      runtime.status = "disconnected";
    }
    runtime.error = undefined;
    runtime.qrCode = undefined;
    if (!options.skipBootWait) {
      runtime.bootPromise = undefined;
    }
  }
}

function isBrowserAlreadyRunningError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("browser is already running");
}

function isBenignPuppeteerNavigationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes("execution context was destroyed") ||
    lower.includes("target closed") ||
    lower.includes("session closed") ||
    lower.includes("navigation failed") ||
    lower.includes("detached frame")
  );
}

function isStalePuppeteerClientError(err: unknown): boolean {
  return isBenignPuppeteerNavigationError(err);
}

async function isWhatsAppClientAlive(client: Client): Promise<boolean> {
  try {
    const pupBrowser = (client as { pupBrowser?: { isConnected(): boolean } }).pupBrowser;
    const pupPage = (client as { pupPage?: { isClosed(): boolean } }).pupPage;
    if (!pupBrowser?.isConnected()) return false;
    if (!pupPage || pupPage.isClosed()) return false;
    return true;
  } catch {
    return false;
  }
}

/** Drop a dead in-memory client without wiping persisted auth on disk. */
async function resetStaleWhatsAppClient(sessionKey: string): Promise<void> {
  const runtime = sessions.get(sessionKey);
  const sessionDir = sessionDirForKey(sessionKey);

  if (runtime?.client) {
    try {
      await runtime.client.destroy();
    } catch {
      // ignore
    }
    runtime.client = undefined;
  }

  killBrowserProcessesForSessionDir(sessionDir);
  clearPuppeteerProfileLocks(sessionDir);

  if (runtime) {
    runtime.status = "disconnected";
    runtime.bootPromise = undefined;
    runtime.qrCode = undefined;
    runtime.error = undefined;
  }
}

function isWhatsAppReconnectingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("still reconnecting");
}

async function waitForWhatsAppReady(
  sessionKey: string,
  timeoutMs: number = WA_READY_TIMEOUT_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus: WhatsAppWebStatus | undefined;

  while (Date.now() < deadline) {
    const runtime = sessions.get(sessionKey);
    lastStatus = runtime?.status;

    if (runtime?.status === "ready" && runtime.client) {
      // Puppeteer can be briefly flaky right after the "ready" event.
      for (let i = 0; i < 8; i += 1) {
        if (await isWhatsAppClientAlive(runtime.client)) {
          return;
        }
        await sleep(400);
      }
    }

    if (runtime?.status === "failed") {
      throw new Error(
        runtime.error || "WhatsApp Web session failed to restore. Link your device again.",
      );
    }

    await sleep(500);
  }

  throw new Error(
    `WhatsApp Web is still reconnecting (${lastStatus ?? "unknown"}). Wait a moment and try again.`,
  );
}

export async function ensureWhatsAppWebReady(
  sessionKey: string,
  hooks: WhatsAppWebHooks,
): Promise<void> {
  const runtime = sessions.get(sessionKey);

  if (
    runtime?.status === "ready" &&
    runtime.client &&
    (await isWhatsAppClientAlive(runtime.client))
  ) {
    return;
  }

  // Another request is already booting / authenticating — wait instead of resetting.
  if (runtime?.bootPromise || isSessionLinkingInProgress(runtime?.status)) {
    if (runtime?.bootPromise) {
      try {
        await runtime.bootPromise;
      } catch {
        // bootClient may reject while navigation settles; waitForWhatsAppReady decides outcome
      }
    }
    await waitForWhatsAppReady(sessionKey);
    return;
  }

  if (runtime?.client && !(await isWhatsAppClientAlive(runtime.client))) {
    logger.warn("WhatsApp Web client is stale, restarting browser", { sessionKey });
    await resetStaleWhatsAppClient(sessionKey);
  } else if (runtime?.status === "ready" && !runtime.client) {
    await resetStaleWhatsAppClient(sessionKey);
  }

  await startWhatsAppWebSession(sessionKey, hooks);
  await waitForWhatsAppReady(sessionKey);
}

function isSessionLinkingInProgress(status: WhatsAppWebStatus | undefined): boolean {
  return status === "initializing" || status === "qr" || status === "authenticating";
}

function getOrCreateRuntime(sessionKey: string): SessionRuntime {
  let runtime = sessions.get(sessionKey);
  if (!runtime) {
    runtime = { status: "disconnected" };
    sessions.set(sessionKey, runtime);
  }
  return runtime;
}

export function getWhatsAppWebLiveState(sessionKey: string): WhatsAppWebLiveState {
  const runtime = sessions.get(sessionKey);
  if (!runtime) {
    return { webStatus: "disconnected" };
  }
  return {
    webStatus: runtime.status,
    qrCode: runtime.status === "qr" ? runtime.qrCode : undefined,
    linkedPhone: runtime.linkedPhone,
    linkedPushName: runtime.linkedPushName,
    error: runtime.error,
  };
}

function puppeteerConfig() {
  return {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  };
}

async function attachClientEvents(
  sessionKey: string,
  client: Client,
  hooks: WhatsAppWebHooks,
) {
  const runtime = getOrCreateRuntime(sessionKey);

  client.on("qr", (qr) => {
    runtime.status = "qr";
    runtime.qrCode = qr;
    runtime.error = undefined;
    logger.info("WhatsApp Web QR generated", { sessionKey });
  });

  client.on("authenticated", () => {
    runtime.status = "authenticating";
    runtime.qrCode = undefined;
    logger.info("WhatsApp Web authenticated", { sessionKey });
  });

  client.on("ready", async () => {
    try {
      const info = client.info;
      const phone = info?.wid?.user ?? "";
      const pushName = info?.pushname ?? undefined;
      runtime.status = "ready";
      runtime.linkedPhone = phone;
      runtime.linkedPushName = pushName;
      runtime.qrCode = undefined;
      runtime.error = undefined;
      await hooks.onReady({ phone, pushName });
      logger.info("WhatsApp Web ready", { sessionKey, phone });
    } catch (err) {
      runtime.status = "failed";
      runtime.error =
        err instanceof Error ? err.message : "Failed to finalize WhatsApp session";
    }
  });

  client.on("auth_failure", async (msg) => {
    runtime.status = "failed";
    runtime.error = msg || "Authentication failed";
    runtime.qrCode = undefined;
    await hooks.onAuthFailure(runtime.error);
    logger.warn("WhatsApp Web auth failure", { sessionKey, msg });
  });

  client.on("disconnected", async (reason) => {
    runtime.status = "disconnected";
    runtime.qrCode = undefined;
    runtime.linkedPhone = undefined;
    runtime.linkedPushName = undefined;
    runtime.client = undefined;
    await hooks.onDisconnected();
    logger.warn("WhatsApp Web disconnected", { sessionKey, reason });
  });
}

async function bootClient(
  sessionKey: string,
  hooks: WhatsAppWebHooks,
  retryOnLock = true,
): Promise<void> {
  const runtime = getOrCreateRuntime(sessionKey);

  if (runtime.status === "ready" && runtime.client) {
    if (await isWhatsAppClientAlive(runtime.client)) {
      return;
    }
    logger.warn("WhatsApp Web marked ready but browser is dead, restarting", {
      sessionKey,
    });
    await resetStaleWhatsAppClient(sessionKey);
  }

  if (runtime.bootPromise) {
    return runtime.bootPromise;
  }

  const hasActiveSession =
    Boolean(runtime.client) && isSessionLinkingInProgress(runtime.status);

  runtime.bootPromise = (async () => {
    if (hasActiveSession) {
      return;
    }

    await forceCleanupWhatsAppSession(sessionKey, { skipBootWait: true });
    runtime.status = "initializing";
    runtime.error = undefined;

    const client = new Client({
      authStrategy: new LocalAuth({
        clientId: clientIdForKey(sessionKey),
        dataPath: authRoot(),
      }),
      puppeteer: puppeteerConfig(),
    });

    runtime.client = client;
    attachClientEvents(sessionKey, client, hooks);

    try {
      await client.initialize();
    } catch (err) {
      const rt = sessions.get(sessionKey);
      if (
        rt &&
        (rt.status === "ready" ||
          rt.status === "qr" ||
          rt.status === "authenticating")
      ) {
        logger.warn("WhatsApp Web initialize finished after navigation", {
          sessionKey,
          status: rt.status,
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      if (isBenignPuppeteerNavigationError(err)) {
        for (let i = 0; i < 24; i += 1) {
          await sleep(500);
          const state = sessions.get(sessionKey);
          if (state?.status === "ready" || state?.status === "qr") {
            logger.warn("WhatsApp Web recovered after puppeteer navigation error", {
              sessionKey,
              status: state.status,
            });
            return;
          }
          if (state?.status === "failed") break;
        }
      }

      if (retryOnLock && isBrowserAlreadyRunningError(err)) {
        logger.warn("WhatsApp Web browser lock detected, cleaning up and retrying", {
          sessionKey,
        });
        try {
          await client.destroy();
        } catch {
          // ignore
        }
        runtime.client = undefined;
        await forceCleanupWhatsAppSession(sessionKey, {
          skipBootWait: true,
          removeSessionDir: true,
        });
        runtime.bootPromise = undefined;
        await bootClient(sessionKey, hooks, false);
        return;
      }

      runtime.status = "failed";
      runtime.error =
        err instanceof Error ? err.message : "Failed to start WhatsApp Web client";
      runtime.client = undefined;
      throw err;
    }
  })().finally(() => {
    const rt = sessions.get(sessionKey);
    if (rt) rt.bootPromise = undefined;
  });

  return runtime.bootPromise;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function startWhatsAppWebSession(
  sessionKey: string,
  hooks: WhatsAppWebHooks,
): Promise<WhatsAppWebLiveState> {
  await bootClient(sessionKey, hooks);

  // Allow time for QR / auth / ready during cold start (esp. after server restart).
  for (let i = 0; i < 80; i += 1) {
    const state = getWhatsAppWebLiveState(sessionKey);
    if (
      state.webStatus === "qr" ||
      state.webStatus === "ready" ||
      state.webStatus === "failed"
    ) {
      return state;
    }
    await sleep(500);
  }

  return getWhatsAppWebLiveState(sessionKey);
}

export async function restoreWhatsAppWebSessionIfNeeded(
  sessionKey: string,
  hooks: WhatsAppWebHooks,
  storedStatus?: string | null,
): Promise<void> {
  if (storedStatus !== "ready") return;
  const runtime = sessions.get(sessionKey);
  if (
    runtime?.status === "ready" &&
    runtime.client &&
    (await isWhatsAppClientAlive(runtime.client))
  ) {
    return;
  }
  if (runtime?.status === "initializing" || runtime?.status === "qr") return;

  if (runtime?.client && !(await isWhatsAppClientAlive(runtime.client))) {
    await resetStaleWhatsAppClient(sessionKey);
  }

  try {
    void bootClient(sessionKey, hooks).catch((err) => {
      logger.warn("WhatsApp Web restore failed", {
        sessionKey,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  } catch (err) {
    logger.warn("WhatsApp Web restore failed", {
      sessionKey,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function disconnectWhatsAppWebSession(sessionKey: string): Promise<void> {
  const runtime = sessions.get(sessionKey);
  if (runtime?.client) {
    try {
      await runtime.client.logout();
    } catch {
      // session may already be invalid
    }
    try {
      await runtime.client.destroy();
    } catch {
      // ignore
    }
  }
  sessions.delete(sessionKey);

  const sessionDir = sessionDirForKey(sessionKey);
  if (fs.existsSync(sessionDir)) {
    fs.rmSync(sessionDir, { recursive: true, force: true });
  }
}

export function normalizeWhatsAppWebPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `252${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("61")) digits = `252${digits}`;
  return digits;
}

function resolveWhatsAppChatId(toPhone: string): string {
  const digits = normalizeWhatsAppWebPhone(toPhone);
  if (digits.length < 8) {
    throw new Error("Invalid phone number");
  }
  return `${digits}@c.us`;
}

async function deliverWhatsAppMessage(
  sessionKey: string,
  chatId: string,
  deliver: (client: Client) => Promise<void>,
  hooks?: WhatsAppWebHooks,
): Promise<void> {
  if (hooks) {
    await ensureWhatsAppWebReady(sessionKey, hooks);
  }

  const run = async () => {
    const runtime = sessions.get(sessionKey);
    if (!runtime?.client || runtime.status !== "ready") {
      throw new Error(
        "WhatsApp Web is not connected. Link your device with the QR code first.",
      );
    }
    await deliver(runtime.client);
  };

  try {
    await run();
  } catch (err) {
    if (!hooks || !isStalePuppeteerClientError(err)) {
      throw err;
    }

    logger.warn("WhatsApp send failed on stale browser, restoring session", {
      sessionKey,
      error: err instanceof Error ? err.message : String(err),
    });
    await resetStaleWhatsAppClient(sessionKey);
    await startWhatsAppWebSession(sessionKey, hooks);
    await waitForWhatsAppReady(sessionKey);
    await run();
  }
}

export async function sendWhatsAppWebMessage(
  sessionKey: string,
  toPhone: string,
  message: string,
  hooks?: WhatsAppWebHooks,
): Promise<void> {
  const chatId = resolveWhatsAppChatId(toPhone);
  await deliverWhatsAppMessage(
    sessionKey,
    chatId,
    async (client) => {
      await client.sendMessage(chatId, message);
    },
    hooks,
  );
}

function buildPdfMessageMedia(pdfBuffer: Buffer, filename: string): MessageMedia {
  assertValidPdfBuffer(pdfBuffer);
  const safeName = sanitizePdfFilename(filename, "document.pdf");
  // Keep bytes in memory — temp files were deleted before WA finished reading them.
  const media = new MessageMedia(
    "application/pdf",
    pdfBuffer.toString("base64"),
    safeName,
  );
  media.filename = safeName;
  media.mimetype = "application/pdf";
  return media;
}

/** Send a PDF document with an optional caption (plain text). */
export async function sendWhatsAppWebDocument(
  sessionKey: string,
  toPhone: string,
  pdfBase64: string,
  filename: string,
  caption?: string,
  hooks?: WhatsAppWebHooks,
): Promise<void> {
  const chatId = resolveWhatsAppChatId(toPhone);
  const pdfBuffer = parsePdfBase64(pdfBase64);
  const safeName = sanitizePdfFilename(filename, "document.pdf");
  const media = buildPdfMessageMedia(pdfBuffer, safeName);

  const sendOptions: {
    sendMediaAsDocument: boolean;
    caption?: string;
  } = { sendMediaAsDocument: true };
  if (caption?.trim()) {
    sendOptions.caption = caption.trim();
  }

  try {
    await deliverWhatsAppMessage(
      sessionKey,
      chatId,
      async (client) => {
        await client.sendMessage(chatId, media, sendOptions);
      },
      hooks,
    );
  } catch (err) {
    logger.error("WhatsApp document send failed", {
      sessionKey,
      chatId,
      filename: safeName,
      sizeBytes: pdfBuffer.length,
      error: err instanceof Error ? err.message : String(err),
    });

    // Fallback: text first, then PDF without caption (skip if session never became ready).
    if (caption?.trim() && !isWhatsAppReconnectingError(err)) {
      try {
        await sendWhatsAppWebMessage(sessionKey, toPhone, caption.trim(), hooks);
        const docOnly = buildPdfMessageMedia(pdfBuffer, safeName);
        await deliverWhatsAppMessage(
          sessionKey,
          chatId,
          async (client) => {
            await client.sendMessage(chatId, docOnly, {
              sendMediaAsDocument: true,
            });
          },
          hooks,
        );
        return;
      } catch (fallbackErr) {
        logger.error("WhatsApp document fallback send failed", {
          sessionKey,
          chatId,
          error:
            fallbackErr instanceof Error
              ? fallbackErr.message
              : String(fallbackErr),
        });
      }
    }
    throw err;
  }
}

export function isWhatsAppWebReady(sessionKey: string): boolean {
  const runtime = sessions.get(sessionKey);
  return runtime?.status === "ready" && Boolean(runtime.client);
}
