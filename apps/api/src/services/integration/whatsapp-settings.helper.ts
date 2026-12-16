import prisma from "@/lib/prisma";
import { withAddedCompanyIdFrom } from "@/lib/added-company-id";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
import {
  disconnectWhatsAppWebSession,
  getWhatsAppWebLiveState,
  type WhatsAppWebHooks,
  type WhatsAppWebScope,
  type WhatsAppWebLiveState,
  restoreWhatsAppWebSessionIfNeeded,
  sessionKeyFromScope,
  startWhatsAppWebSession,
  forceCleanupWhatsAppSession,
  isWhatsAppWebReady,
} from "@/services/integration/whatsapp-web.service";

export type WhatsAppSettingsPayload = {
  connectionMode: "web" | "meta";
  configured: boolean;
  enabled: boolean;
  webStatus: string;
  qrCode?: string;
  linkedPhone?: string | null;
  linkedPushName?: string | null;
  lastConnectedAt?: string | null;
  error?: string;
  // legacy meta (hidden in UI)
  phoneNumberId?: string | null;
  businessAccountId?: string | null;
  hasAccessToken?: boolean;
  webhookVerifyToken?: string | null;
  lastVerifiedAt?: string | null;
};

export function utilityScope(utilityCompanyId: string): WhatsAppWebScope {
  return { type: "utility", utilityCompanyId };
}

export function buildWhatsAppHooks(scope: WhatsAppWebScope): WhatsAppWebHooks {
  const sessionKey = sessionKeyFromScope(scope);

  return {
    onReady: async ({ phone, pushName }) => {
      if (scope.type === "company") {
        await prisma.companyWhatsAppSettings.upsert({
          where: { companyId: scope.companyId },
          create: {
            companyId: scope.companyId,
            connectionMode: "web",
            enabled: true,
            webStatus: "ready",
            linkedPhone: phone,
            linkedPushName: pushName ?? null,
            webClientId: sessionKey,
            lastConnectedAt: new Date(),
          },
          update: {
            connectionMode: "web",
            enabled: true,
            webStatus: "ready",
            linkedPhone: phone,
            linkedPushName: pushName ?? null,
            webClientId: sessionKey,
            lastConnectedAt: new Date(),
          },
        });
        return;
      }

      if (scope.type === "utility") {
        await prisma.utilityCompanyWhatsAppSettings.upsert({
          where: { utilityCompanyId: scope.utilityCompanyId },
          // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
          create: await withAddedCompanyIdFrom(
            {
              utilityCompanyId: scope.utilityCompanyId,
              connectionMode: "web",
              enabled: true,
              webStatus: "ready",
              linkedPhone: phone,
              linkedPushName: pushName ?? null,
              webClientId: sessionKey,
              lastConnectedAt: new Date(),
            },
            () =>
              prisma.utilityCompany
                .findUniqueOrThrow({ where: { id: scope.utilityCompanyId }, select: { parentCompanyId: true } })
                .then((u) => u.parentCompanyId),
          ),
          update: {
            connectionMode: "web",
            enabled: true,
            webStatus: "ready",
            linkedPhone: phone,
            linkedPushName: pushName ?? null,
            webClientId: sessionKey,
            lastConnectedAt: new Date(),
          },
        });
        return;
      }

      const row = await getOrCreatePlatformIntegrationSettings();
      await prisma.platformIntegrationSettings.update({
        where: { id: row.id },
        data: {
          whatsappConnectionMode: "web",
          whatsappEnabled: true,
          whatsappWebStatus: "ready",
          whatsappLinkedPhone: phone,
          whatsappLinkedPushName: pushName ?? null,
          whatsappWebClientId: sessionKey,
          whatsappLastConnectedAt: new Date(),
        },
      });
    },
    onDisconnected: async () => {
      if (scope.type === "company") {
        await prisma.companyWhatsAppSettings.updateMany({
          where: { companyId: scope.companyId },
          data: {
            webStatus: "disconnected",
            linkedPhone: null,
            linkedPushName: null,
            enabled: false,
          },
        });
        return;
      }
      if (scope.type === "utility") {
        await prisma.utilityCompanyWhatsAppSettings.updateMany({
          where: { utilityCompanyId: scope.utilityCompanyId },
          data: {
            webStatus: "disconnected",
            linkedPhone: null,
            linkedPushName: null,
            enabled: false,
          },
        });
        return;
      }
      const row = await getOrCreatePlatformIntegrationSettings();
      await prisma.platformIntegrationSettings.update({
        where: { id: row.id },
        data: {
          whatsappWebStatus: "disconnected",
          whatsappLinkedPhone: null,
          whatsappLinkedPushName: null,
          whatsappEnabled: false,
        },
      });
    },
    onAuthFailure: async (message) => {
      if (scope.type === "company") {
        await prisma.companyWhatsAppSettings.updateMany({
          where: { companyId: scope.companyId },
          data: { webStatus: "failed", enabled: false },
        });
        return;
      }
      if (scope.type === "utility") {
        await prisma.utilityCompanyWhatsAppSettings.updateMany({
          where: { utilityCompanyId: scope.utilityCompanyId },
          data: { webStatus: "failed", enabled: false },
        });
        return;
      }
      const row = await getOrCreatePlatformIntegrationSettings();
      await prisma.platformIntegrationSettings.update({
        where: { id: row.id },
        data: { whatsappWebStatus: "failed", whatsappEnabled: false },
      });
      console.error("WhatsApp Web auth failure", { scope, message });
    },
  };
}

function isLinkingStatus(status: string | undefined): boolean {
  return status === "initializing" || status === "qr" || status === "authenticating";
}

async function getWhatsAppBasePayload(scope: WhatsAppWebScope): Promise<WhatsAppSettingsPayload> {
  if (scope.type === "company") {
    const row = await prisma.companyWhatsAppSettings.findUnique({
      where: { companyId: scope.companyId },
    });
    return companyRowToPayload(row);
  }

  if (scope.type === "utility") {
    const row = await prisma.utilityCompanyWhatsAppSettings.findUnique({
      where: { utilityCompanyId: scope.utilityCompanyId },
    });
    return utilityRowToPayload(row);
  }

  const row = await getOrCreatePlatformIntegrationSettings();
  return platformRowToPayload(row);
}

async function markWhatsAppInitializing(
  scope: WhatsAppWebScope,
  sessionKey: string,
): Promise<void> {
  if (scope.type === "company") {
    await prisma.companyWhatsAppSettings.upsert({
      where: { companyId: scope.companyId },
      create: {
        companyId: scope.companyId,
        connectionMode: "web",
        enabled: false,
        webStatus: "initializing",
        webClientId: sessionKey,
      },
      update: {
        connectionMode: "web",
        webStatus: "initializing",
        webClientId: sessionKey,
      },
    });
    return;
  }

  if (scope.type === "utility") {
    await prisma.utilityCompanyWhatsAppSettings.upsert({
      where: { utilityCompanyId: scope.utilityCompanyId },
      // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
      create: await withAddedCompanyIdFrom(
        {
          utilityCompanyId: scope.utilityCompanyId,
          connectionMode: "web",
          enabled: false,
          webStatus: "initializing",
          webClientId: sessionKey,
        },
        () =>
          prisma.utilityCompany
            .findUniqueOrThrow({ where: { id: scope.utilityCompanyId }, select: { parentCompanyId: true } })
            .then((u) => u.parentCompanyId),
      ),
      update: {
        connectionMode: "web",
        webStatus: "initializing",
        webClientId: sessionKey,
      },
    });
    return;
  }

  const row = await getOrCreatePlatformIntegrationSettings();
  await prisma.platformIntegrationSettings.update({
    where: { id: row.id },
    data: {
      whatsappConnectionMode: "web",
      whatsappWebStatus: "initializing",
      whatsappWebClientId: sessionKey,
    },
  });
}

export type WhatsAppConnectResult = {
  live: WhatsAppWebLiveState;
  base: WhatsAppSettingsPayload;
  message: string;
};

export async function beginWhatsAppWebConnection(
  scope: WhatsAppWebScope,
): Promise<WhatsAppConnectResult> {
  const sessionKey = sessionKeyFromScope(scope);
  const hooks = buildWhatsAppHooks(scope);

  if (isWhatsAppWebReady(sessionKey)) {
    const live = getWhatsAppWebLiveState(sessionKey);
    const base = await getWhatsAppBasePayload(scope);
    return {
      live,
      base,
      message: "WhatsApp Web is already connected",
    };
  }

  const liveBefore = getWhatsAppWebLiveState(sessionKey);
  const baseBefore = await getWhatsAppBasePayload(scope);
  const inProgress = isLinkingStatus(liveBefore.webStatus);
  const resetProfile =
    baseBefore.webStatus === "failed" || liveBefore.webStatus === "failed";

  if (baseBefore.webStatus === "ready" && liveBefore.webStatus !== "ready") {
    const live = await startWhatsAppWebSession(sessionKey, hooks);
    const base = await getWhatsAppBasePayload(scope);
    return {
      live,
      base,
      message:
        live.webStatus === "ready"
          ? "WhatsApp Web is already connected"
          : "Restoring WhatsApp Web session…",
    };
  }

  if (!inProgress) {
    await forceCleanupWhatsAppSession(sessionKey, { removeSessionDir: resetProfile });
    await markWhatsAppInitializing(scope, sessionKey);
  }

  const live = await startWhatsAppWebSession(sessionKey, hooks);
  const base = await getWhatsAppBasePayload(scope);

  return {
    live,
    base,
    message:
      live.webStatus === "qr"
        ? "Scan the QR code with WhatsApp on your phone"
        : live.webStatus === "ready"
          ? "WhatsApp Web is connected"
          : "Connecting to WhatsApp Web…",
  };
}

export async function resolveWhatsAppConnectAfterError(
  scope: WhatsAppWebScope,
): Promise<WhatsAppConnectResult | null> {
  const sessionKey = sessionKeyFromScope(scope);
  const live = getWhatsAppWebLiveState(sessionKey);

  if (isWhatsAppWebReady(sessionKey) || isLinkingStatus(live.webStatus)) {
    const base = await getWhatsAppBasePayload(scope);
    return {
      live,
      base,
      message:
        live.webStatus === "ready"
          ? "WhatsApp Web is connected"
          : live.webStatus === "qr"
            ? "Scan the QR code with WhatsApp on your phone"
            : "Connecting to WhatsApp Web…",
    };
  }

  return null;
}

export async function mergeWhatsAppWebState(
  scope: WhatsAppWebScope,
  base: Omit<WhatsAppSettingsPayload, "qrCode" | "error" | "webStatus"> & {
    webStatus: string;
  },
): Promise<WhatsAppSettingsPayload> {
  const sessionKey = sessionKeyFromScope(scope);
  const hooks = buildWhatsAppHooks(scope);

  await restoreWhatsAppWebSessionIfNeeded(sessionKey, hooks, base.webStatus);

  const live = getWhatsAppWebLiveState(sessionKey);
  let webStatus = live.webStatus !== "disconnected" ? live.webStatus : base.webStatus;
  if (webStatus === "failed" && live.webStatus === "disconnected" && !live.error) {
    webStatus = "disconnected";
  }

  return {
    ...base,
    webStatus,
    qrCode: live.qrCode,
    linkedPhone: live.linkedPhone ?? base.linkedPhone ?? null,
    linkedPushName: live.linkedPushName ?? base.linkedPushName ?? null,
    error: live.error,
    configured: webStatus === "ready",
    connectionMode: "web",
  };
}

export async function disconnectWhatsAppScope(scope: WhatsAppWebScope): Promise<void> {
  const sessionKey = sessionKeyFromScope(scope);
  await disconnectWhatsAppWebSession(sessionKey);

  if (scope.type === "company") {
    await prisma.companyWhatsAppSettings.updateMany({
      where: { companyId: scope.companyId },
      data: {
        webStatus: "disconnected",
        linkedPhone: null,
        linkedPushName: null,
        enabled: false,
        lastConnectedAt: null,
      },
    });
    return;
  }

  if (scope.type === "utility") {
    await prisma.utilityCompanyWhatsAppSettings.updateMany({
      where: { utilityCompanyId: scope.utilityCompanyId },
      data: {
        webStatus: "disconnected",
        linkedPhone: null,
        linkedPushName: null,
        enabled: false,
        lastConnectedAt: null,
      },
    });
    return;
  }

  const row = await getOrCreatePlatformIntegrationSettings();
  await prisma.platformIntegrationSettings.update({
    where: { id: row.id },
    data: {
      whatsappWebStatus: "disconnected",
      whatsappLinkedPhone: null,
      whatsappLinkedPushName: null,
      whatsappEnabled: false,
      whatsappLastConnectedAt: null,
    },
  });
}

export function companyRowToPayload(
  row: {
    connectionMode: string;
    enabled: boolean;
    webStatus: string;
    linkedPhone: string | null;
    linkedPushName: string | null;
    lastConnectedAt: Date | null;
    phoneNumberId: string | null;
    businessAccountId: string | null;
    accessTokenEncrypted: string | null;
    webhookVerifyToken: string | null;
    lastVerifiedAt: Date | null;
  } | null,
): WhatsAppSettingsPayload {
  if (!row) {
    return {
      connectionMode: "web",
      configured: false,
      enabled: false,
      webStatus: "disconnected",
      linkedPhone: null,
      linkedPushName: null,
    };
  }

  const isWeb = row.connectionMode !== "meta";
  return {
    connectionMode: isWeb ? "web" : "meta",
    configured: isWeb ? row.webStatus === "ready" : Boolean(row.phoneNumberId && row.accessTokenEncrypted),
    enabled: row.enabled,
    webStatus: row.webStatus ?? "disconnected",
    linkedPhone: row.linkedPhone,
    linkedPushName: row.linkedPushName,
    lastConnectedAt: row.lastConnectedAt?.toISOString() ?? null,
    phoneNumberId: row.phoneNumberId,
    businessAccountId: row.businessAccountId,
    hasAccessToken: Boolean(row.accessTokenEncrypted),
    webhookVerifyToken: row.webhookVerifyToken,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
  };
}

export const utilityRowToPayload = companyRowToPayload;

export function platformRowToPayload(row: Awaited<ReturnType<typeof getOrCreatePlatformIntegrationSettings>>): WhatsAppSettingsPayload {
  const isWeb = row.whatsappConnectionMode !== "meta";
  return {
    connectionMode: isWeb ? "web" : "meta",
    configured: isWeb
      ? row.whatsappWebStatus === "ready"
      : Boolean(row.whatsappPhoneNumberId && row.whatsappAccessTokenEncrypted),
    enabled: row.whatsappEnabled,
    webStatus: row.whatsappWebStatus ?? "disconnected",
    linkedPhone: row.whatsappLinkedPhone,
    linkedPushName: row.whatsappLinkedPushName,
    lastConnectedAt: row.whatsappLastConnectedAt?.toISOString() ?? null,
    phoneNumberId: row.whatsappPhoneNumberId,
    businessAccountId: row.whatsappBusinessAccountId,
    hasAccessToken: Boolean(row.whatsappAccessTokenEncrypted),
    webhookVerifyToken: row.whatsappWebhookVerifyToken,
    lastVerifiedAt: row.whatsappLastVerifiedAt?.toISOString() ?? null,
  };
}
