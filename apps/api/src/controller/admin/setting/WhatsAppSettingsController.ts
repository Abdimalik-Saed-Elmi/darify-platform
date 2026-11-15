import { Request, Response } from "express";
import {
  OutboundMessageChannel,
  OutboundMessageStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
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
import { recordOutboundMessage } from "@/services/messaging/outbound-message-record";
import { reportRequestFault } from "@/lib/request-fault";
import {
  whatsAppSettingsSendTestSchema,
  whatsAppWebEnabledSchema,
} from "@/validation/admin/setting/WhatsAppSettingsValidation";

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

function companyScope(companyId: string) {
  return { type: "company" as const, companyId };
}

/** GET /api/v1/admin/settings/whatsapp */
export const getWhatsAppSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.companyWhatsAppSettings.findUnique({
      where: { companyId },
    });

    const base = companyRowToPayload(row);
    const data = await mergeWhatsAppWebState(companyScope(companyId), base);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("getWhatsAppSettings", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch WhatsApp settings",
    });
  }
};

/** PUT /api/v1/admin/settings/whatsapp — toggle enabled when linked */
export const putWhatsAppSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = whatsAppWebEnabledSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.companyWhatsAppSettings.findUnique({
      where: { companyId },
    });

    if (!existing || existing.webStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "Link WhatsApp Web with the QR code before enabling messaging.",
      });
    }

    const saved = await prisma.companyWhatsAppSettings.update({
      where: { companyId },
      data: { enabled: parsed.data.enabled },
    });

    const base = companyRowToPayload(saved);
    const data = await mergeWhatsAppWebState(companyScope(companyId), base);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Failed to update WhatsApp settings";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /api/v1/admin/settings/whatsapp/web/connect */
export const postWhatsAppWebConnect = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const scope = companyScope(companyId);
    const { live, base, message } = await beginWhatsAppWebConnection(scope);

    return res.status(200).json({
      success: true,
      message,
      data: {
        ...base,
        webStatus: live.webStatus,
        qrCode: live.qrCode,
        error: live.error,
        configured: live.webStatus === "ready",
      },
    });
  } catch (error) {
    const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
    if (companyId) {
      // Phase 4: this await sits INSIDE the catch. If it rejects, nothing answers the request
      // (Express 4 does not follow the promise). The alarm is raised and the handler falls through
      // to its own 400, which carries the original error - the more useful sentence of the two.
      let recovered: Awaited<ReturnType<typeof resolveWhatsAppConnectAfterError>> | null = null;
      try {
        recovered = await resolveWhatsAppConnectAfterError(companyScope(companyId));
      } catch (recoveryFault) {
        await reportRequestFault("POST /admin/settings/whatsapp/web/connect (recovery after a failed connect)", recoveryFault);
      }
      if (recovered) {
        return res.status(200).json({
          success: true,
          message: recovered.message,
          data: {
            ...recovered.base,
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

/** POST /api/v1/admin/settings/whatsapp/web/disconnect */
export const postWhatsAppWebDisconnect = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    await disconnectWhatsAppScope(companyScope(companyId));

    return res.status(200).json({
      success: true,
      message: "WhatsApp Web disconnected",
      data: companyRowToPayload(null),
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Failed to disconnect WhatsApp Web";
    return res.status(400).json({ success: false, error: msg });
  }
};

/** POST /api/v1/admin/settings/whatsapp/send-test */
export const postWhatsAppSettingsSendTest = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = whatsAppSettingsSendTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.companyWhatsAppSettings.findUnique({
      where: { companyId },
    });

    if (!existing || existing.webStatus !== "ready") {
      return res.status(400).json({
        success: false,
        error: "WhatsApp Web is not connected. Link your device first.",
      });
    }

    const scope = companyScope(companyId);
    const sessionKey = sessionKeyFromScope(scope);
    const hooks = buildWhatsAppHooks(scope);
    await sendWhatsAppWebMessage(
      sessionKey,
      parsed.data.toPhone,
      parsed.data.message,
      hooks,
    );

    void recordOutboundMessage({
      companyId,
      sentById: (req as { user?: { id?: string } }).user?.id,
      channel: OutboundMessageChannel.WHATSAPP,
      to: parsed.data.toPhone,
      body: parsed.data.message,
      status: OutboundMessageStatus.SENT,
    });

    return res.status(200).json({
      success: true,
      message: "Test WhatsApp message sent successfully",
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "WhatsApp send test failed";
    const companyId = (req as { user?: { companyId?: string } }).user?.companyId;
    if (companyId && req.body?.toPhone && req.body?.message) {
      void recordOutboundMessage({
        companyId,
        sentById: (req as { user?: { id?: string } }).user?.id,
        channel: OutboundMessageChannel.WHATSAPP,
        to: String(req.body.toPhone),
        body: String(req.body.message),
        status: OutboundMessageStatus.FAILED,
        error: msg,
      });
    }
    return res.status(400).json({ success: false, error: msg });
  }
};
