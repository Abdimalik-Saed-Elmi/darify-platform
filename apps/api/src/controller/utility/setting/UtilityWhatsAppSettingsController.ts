import { Response } from "express";
import prisma from "@/lib/prisma";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";
import {
  clearUtilityWhatsAppOverride,
  getUtilityIntegrationContext,
  hasUtilityWhatsAppOverride,
  resolveWhatsAppScopeForUtility,
  utilityIntegrationMeta,
} from "@/services/utility/utility-integration-resolver";
import {
  utilityRowToPayload,
  companyRowToPayload,
  disconnectWhatsAppScope,
  mergeWhatsAppWebState,
  beginWhatsAppWebConnection,
  resolveWhatsAppConnectAfterError,
  buildWhatsAppHooks,
} from "@/services/integration/whatsapp-settings.helper";
import {
  sendWhatsAppWebMessage,
  sessionKeyFromScope,
} from "@/services/integration/whatsapp-web.service";
import {
  whatsAppSettingsSendTestSchema,
  whatsAppWebEnabledSchema,
} from "@/validation/admin/setting/WhatsAppSettingsValidation";
import { z } from "zod";
import { reportRequestFault } from "@/lib/request-fault";

const utilityWhatsAppPutSchema = whatsAppWebEnabledSchema.extend({
  useCompanyDefaults: z.boolean().optional(),
});

async function assertCustomWhatsAppAllowed(
  utilityCompanyId: string,
  res: Response,
): Promise<true | Response> {
  const integrationCtx = await getUtilityIntegrationContext(utilityCompanyId);
  if (!integrationCtx?.isOwnCompanyUtility) return true;

  const hasOverride = await hasUtilityWhatsAppOverride(utilityCompanyId);
  if (hasOverride) return true;

  return res.status(400).json({
    success: false,
    error: `Using ${integrationCtx?.parentCompanyName ?? "property company"} WhatsApp settings. Switch to custom settings before disconnecting.`,
  });
}

/** GET /api/v1/utility/settings/whatsapp */
export const getUtilityWhatsAppSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const utilityRow = await prisma.utilityCompanyWhatsAppSettings.findUnique({
      where: { utilityCompanyId: ctx.utilityCompanyId },
    });

    const scope = await resolveWhatsAppScopeForUtility(
      ctx.utilityCompanyId,
      integrationCtx.parentCompanyId,
      integrationCtx.isOwnCompanyUtility,
    );

    const base = integrationCtx.isOwnCompanyUtility
      ? utilityRow
        ? utilityRowToPayload(utilityRow)
        : companyRowToPayload(
            await prisma.companyWhatsAppSettings.findUnique({
              where: { companyId: integrationCtx.parentCompanyId },
            }),
          )
      : utilityRowToPayload(utilityRow);

    const data = await mergeWhatsAppWebState(scope, base);
    const meta = utilityIntegrationMeta(integrationCtx, Boolean(utilityRow));

    return res.status(200).json({
      success: true,
      data: {
        ...data,
        ...meta,
        readOnly: meta.useCompanyDefaults,
      },
    });
  } catch (error) {
    console.error("getUtilityWhatsAppSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch WhatsApp settings",
    });
  }
};

/** PUT /api/v1/utility/settings/whatsapp */
export const putUtilityWhatsAppSettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = utilityWhatsAppPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    if (parsed.data.useCompanyDefaults === true) {
      if (!integrationCtx.isOwnCompanyUtility) {
        return res.status(400).json({
          success: false,
          error:
            "This service manages its own integrations and cannot revert to property company defaults",
        });
      }
      await clearUtilityWhatsAppOverride(ctx.utilityCompanyId);
      const companyRow = await prisma.companyWhatsAppSettings.findUnique({
        where: { companyId: integrationCtx.parentCompanyId },
      });
      const scope = await resolveWhatsAppScopeForUtility(
        ctx.utilityCompanyId,
        integrationCtx.parentCompanyId,
        integrationCtx.isOwnCompanyUtility,
      );
      const base = companyRowToPayload(companyRow);
      const data = await mergeWhatsAppWebState(scope, base);
      const meta = utilityIntegrationMeta(integrationCtx, false);
      return res.status(200).json({
        success: true,
        data: { ...data, ...meta, readOnly: true },
        message: "Reverted to property company WhatsApp settings",
      });
    }

    const existing = await prisma.utilityCompanyWhatsAppSettings.findUnique({
      where: { utilityCompanyId: ctx.utilityCompanyId },
    });

    if (!existing || existing.webStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "Link WhatsApp Web with the QR code before enabling messaging.",
      });
    }

    const saved = await prisma.utilityCompanyWhatsAppSettings.update({
      where: { utilityCompanyId: ctx.utilityCompanyId },
      data: { enabled: parsed.data.enabled },
    });

    const scope = await resolveWhatsAppScopeForUtility(
      ctx.utilityCompanyId,
      integrationCtx.parentCompanyId,
      integrationCtx.isOwnCompanyUtility,
    );
    const base = utilityRowToPayload(saved);
    const data = await mergeWhatsAppWebState(scope, base);
    const meta = utilityIntegrationMeta(integrationCtx, true);

    return res.status(200).json({
      success: true,
      data: { ...data, ...meta, readOnly: false },
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Failed to update WhatsApp settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /api/v1/utility/settings/whatsapp/web/connect */
export const postUtilityWhatsAppWebConnect = async (req: AuthRequest, res: Response) => {
  let ctx: Awaited<ReturnType<typeof resolveUtilityContext>> = null;
  try {
    ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const scope = { type: "utility" as const, utilityCompanyId: ctx.utilityCompanyId };
    const { live, base, message } = await beginWhatsAppWebConnection(scope);

    const meta = utilityIntegrationMeta(integrationCtx, true);

    return res.status(200).json({
      success: true,
      message,
      data: {
        ...base,
        ...meta,
        readOnly: false,
        webStatus: live.webStatus,
        qrCode: live.qrCode,
        error: live.error,
        configured: live.webStatus === "ready",
      },
    });
  } catch (error) {
    if (ctx) {
      const scope = {
        type: "utility" as const,
        utilityCompanyId: ctx.utilityCompanyId,
      };
      // Phase 4: an await inside the catch. See the admin controller for the reasoning.
      let recovered: Awaited<ReturnType<typeof resolveWhatsAppConnectAfterError>> | null = null;
      try {
        recovered = await resolveWhatsAppConnectAfterError(scope);
      } catch (recoveryFault) {
        await reportRequestFault("POST /utility/settings/whatsapp/web/connect (recovery after a failed connect)", recoveryFault);
      }
      if (recovered) {
        // Phase 4: the second await inside the same catch.
        let integrationCtx: Awaited<ReturnType<typeof getUtilityIntegrationContext>> | null = null;
        try {
          integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
        } catch (recoveryFault) {
          await reportRequestFault("POST /utility/settings/whatsapp/web/connect (reading the integration context after a failed connect)", recoveryFault);
        }
        const meta = integrationCtx
          ? utilityIntegrationMeta(integrationCtx, true)
          : {};
        return res.status(200).json({
          success: true,
          message: recovered.message,
          data: {
            ...recovered.base,
            ...meta,
            webStatus: recovered.live.webStatus,
            qrCode: recovered.live.qrCode,
            error: recovered.live.error,
            configured: recovered.live.webStatus === "ready",
          },
        });
      }
    }

    const msg =
      error instanceof Error ? error.message : "Failed to start WhatsApp Web session";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /api/v1/utility/settings/whatsapp/web/disconnect */
export const postUtilityWhatsAppWebDisconnect = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const blocked = await assertCustomWhatsAppAllowed(ctx.utilityCompanyId, res);
    if (blocked !== true) return;

    await disconnectWhatsAppScope({
      type: "utility",
      utilityCompanyId: ctx.utilityCompanyId,
    });

    const meta = utilityIntegrationMeta(integrationCtx, false);
    return res.status(200).json({
      success: true,
      message: "WhatsApp Web disconnected",
      data: { ...utilityRowToPayload(null), ...meta, readOnly: false },
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Failed to disconnect WhatsApp Web";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /api/v1/utility/settings/whatsapp/send-test */
export const postUtilityWhatsAppSettingsSendTest = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const integrationCtx = await getUtilityIntegrationContext(ctx.utilityCompanyId);
    if (!integrationCtx) {
      return res.status(404).json({ success: false, error: "Service provider not found" });
    }

    const parsed = whatsAppSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const scope = await resolveWhatsAppScopeForUtility(
      ctx.utilityCompanyId,
      integrationCtx.parentCompanyId,
      integrationCtx.isOwnCompanyUtility,
    );

    const utilityRow = await prisma.utilityCompanyWhatsAppSettings.findUnique({
      where: { utilityCompanyId: ctx.utilityCompanyId },
    });
    const companyRow = await prisma.companyWhatsAppSettings.findUnique({
      where: { companyId: integrationCtx.parentCompanyId },
    });

    const effective = integrationCtx.isOwnCompanyUtility
      ? utilityRow ?? companyRow
      : utilityRow;
    if (!effective || effective.webStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "WhatsApp Web is not connected. Link your device first.",
      });
    }

    const sessionKey = sessionKeyFromScope(scope);
    const hooks = buildWhatsAppHooks(scope);
    await sendWhatsAppWebMessage(
      sessionKey,
      parsed.data.toPhone,
      parsed.data.message,
      hooks,
    );

    return res.status(200).json({
      success: true,
      message: "Test WhatsApp message sent successfully",
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "WhatsApp send test failed";
    return res.status(400).json({ success: false, error: msg });
  }
};
