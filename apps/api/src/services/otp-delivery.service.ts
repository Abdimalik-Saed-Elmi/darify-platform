import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import {
  resolveCompanyResendConfig,
  resolvePlatformResendConfig,
  isCompanyEmailConfigured,
} from "@/services/integration/company-email";
import { sendResendMessage } from "@/services/integration/resend.service";
import {
  sendWhatsAppWebMessage,
  sessionKeyFromScope,
} from "@/services/integration/whatsapp-web.service";
import { buildWhatsAppHooks } from "@/services/integration/whatsapp-settings.helper";
import type { OTPPurpose } from "@/services/otpService";

export type OtpDeliveryChannel = "whatsapp" | "email";

export type OtpUserTarget = {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  companyId?: string | null;
  role?: string;
};

export type ChannelAvailability = {
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  /** Company can enable 2FA if at least one channel is ready. */
  canEnable2FA: boolean;
};

/**
 * Channel resolution order (documented for admins):
 * 1. WhatsApp — company WhatsApp Web is ready/enabled AND user has a phone
 * 2. Email — company Resend (or platform Resend for GLOBAL_ADMIN)
 * 3. Legacy EMAIL_SEND nodemailer bridge (login only fallback)
 */
export async function getCompanyOtpChannelAvailability(
  companyId: string,
): Promise<ChannelAvailability> {
  // Read only: asking which channels a Company has does not make its settings row. A Company with none has no e-mail.
  const [companySettings, waSettings] = await Promise.all([
    prisma.companySettings.findUnique({ where: { companyId } }),
    prisma.companyWhatsAppSettings.findUnique({ where: { companyId } }),
  ]);

  const emailConfigured = companySettings !== null && isCompanyEmailConfigured(companySettings);
  const whatsappConfigured =
    waSettings?.webStatus === "ready" && waSettings.enabled !== false;

  return {
    emailConfigured,
    whatsappConfigured,
    canEnable2FA: emailConfigured || whatsappConfigured,
  };
}

export async function resolveOtpDeliveryChannel(
  user: OtpUserTarget,
): Promise<{
  channel: OtpDeliveryChannel | null;
  deliveredTo?: string;
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  reason?: string;
}> {
  const phone = user.phone?.trim() || null;

  if (user.companyId) {
    const availability = await getCompanyOtpChannelAvailability(user.companyId);

    if (availability.whatsappConfigured && phone) {
      return {
        channel: "whatsapp",
        deliveredTo: phone,
        emailConfigured: availability.emailConfigured,
        whatsappConfigured: true,
      };
    }

    if (availability.emailConfigured) {
      return {
        channel: "email",
        deliveredTo: user.email,
        emailConfigured: true,
        whatsappConfigured: availability.whatsappConfigured,
      };
    }

    // WhatsApp ready but user has no phone — email not configured
    if (availability.whatsappConfigured && !phone) {
      return {
        channel: null,
        emailConfigured: false,
        whatsappConfigured: true,
        reason:
          "WhatsApp is connected but this user has no phone number. Add a phone or configure company email (Resend).",
      };
    }

    return {
      channel: null,
      emailConfigured: false,
      whatsappConfigured: false,
      reason:
        "No OTP delivery channel is configured. Connect WhatsApp or configure company email (Resend) under Settings → Integrations.",
    };
  }

  // Platform / global admin — prefer platform Resend, else legacy EMAIL_SEND
  const platformConfig = await resolvePlatformResendConfig();
  if (platformConfig) {
    return {
      channel: "email",
      deliveredTo: user.email,
      emailConfigured: true,
      whatsappConfigured: false,
    };
  }

  if (process.env.EMAIL_SEND || process.env.EMAIL_USER) {
    return {
      channel: "email",
      deliveredTo: user.email,
      emailConfigured: true,
      whatsappConfigured: false,
    };
  }

  return {
    channel: null,
    emailConfigured: false,
    whatsappConfigured: false,
    reason: "No email delivery is configured for platform OTP.",
  };
}

/**
 * What LOGIN_ENV promises at sign-in and this server cannot do, in words for the person who installs it. Empty when all
 * is well. It sends nothing and changes nothing; the server says it when it starts, and the install command at its end.
 */
export async function signInCodeProblems(): Promise<string[]> {
  const mode = process.env.LOGIN_ENV || "development";
  if (mode === "development") return [];
  if (mode !== "production" && mode !== "test") {
    return ["LOGIN_ENV is not production, test or empty, so it asks nobody for a code at sign-in."];
  }
  const problems: string[] = [];
  const bridge = process.env.EMAIL_SEND && (process.env.NOTIFICATION_API_KEY || process.env.API_KEY);
  try {
    if (!(await resolvePlatformResendConfig()) && !bridge) {
      problems.push(
        "LOGIN_ENV asks platform logins for a code at sign-in, but this server has no e-mail account to send it with. Until it has one, they sign in with the password alone (platform administrators are not among them: they sign in with their authenticator app).",
      );
    }
  } catch {
    problems.push(
      "The platform's saved e-mail key cannot be read, so platform logins asked for a code cannot sign in, and no authenticator app can be read either: put back the SMS_CREDENTIALS_KEY they were saved with, or empty LOGIN_ENV, restart and save the e-mail key again.",
    );
  }
  if (mode === "production") {
    const companies = await prisma.company.findMany({ where: { isDeleted: false }, select: { id: true } });
    let without = 0;
    for (const { id } of companies) if (!(await getCompanyOtpChannelAvailability(id)).canEnable2FA) without += 1;
    if (without) {
      problems.push(
        `LOGIN_ENV asks everybody for a code at sign-in, but ${without} of ${companies.length} Companies have neither their own e-mail (Resend) nor WhatsApp connected. Until they have, their users sign in with the password alone.`,
      );
    }
  }
  return problems;
}

/** The same, in the server's log. A check that fails is said too, and never stops the server. */
export async function reportSignInCodeProblems(): Promise<void> {
  const problems = await signInCodeProblems().catch(() => ["Whether sign-in codes can be sent could not be checked."]);
  for (const problem of problems) logger.warn(`[SIGN-IN CODES] ${problem}`);
}

function buildOtpEmailHtml(params: {
  userName: string;
  otp: string;
  purpose: OTPPurpose;
}): string {
  const title =
    params.purpose === "password_reset"
      ? "Password reset verification"
      : "Sign-in verification";
  const blurb =
    params.purpose === "password_reset"
      ? "Use this code to confirm your password change."
      : "Use this code to complete sign-in.";

  return `<!DOCTYPE html>
<html><body style="font-family:Segoe UI,Helvetica,Arial,sans-serif;background:#f8fafc;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px">
    <h2 style="margin:0 0 8px;color:#0f172a;font-size:18px">${title}</h2>
    <p style="margin:0 0 16px;color:#64748b;font-size:14px">Hi ${params.userName || "there"}, ${blurb}</p>
    <div style="letter-spacing:6px;font-size:28px;font-weight:700;color:#0f172a;background:#f1f5f9;border-radius:8px;padding:16px;text-align:center">${params.otp}</div>
    <p style="margin:16px 0 0;color:#94a3b8;font-size:12px">This code expires in 10 minutes. If you did not request it, you can ignore this message.</p>
  </div>
</body></html>`;
}

function buildOtpWhatsAppText(params: {
  userName: string;
  otp: string;
  purpose: OTPPurpose;
}): string {
  const action =
    params.purpose === "password_reset" ? "password reset" : "sign-in";
  return `Sukaan security code for ${action}: *${params.otp}*\n\nHi ${params.userName || "there"}, this code expires in 10 minutes. Do not share it.`;
}

async function sendViaLegacyEmailBridge(params: {
  email: string;
  otp: string;
  userName: string;
}): Promise<boolean> {
  const EMAIL_SEND_URL = process.env.EMAIL_SEND || "http://localhost:8080";
  const API_KEY = process.env.NOTIFICATION_API_KEY || process.env.API_KEY;
  if (!API_KEY) {
    logger.warn("OTP legacy email bridge: NOTIFICATION_API_KEY not set");
  }

  try {
    const emailResponse = await fetch(`${EMAIL_SEND_URL}/api/notifications/otp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": API_KEY || "",
      },
      body: JSON.stringify({
        email: params.email,
        otp: params.otp,
        userName: params.userName,
      }),
      signal: AbortSignal.timeout(20000),
    });
    return emailResponse.ok;
  } catch (err) {
    logger.error("OTP legacy email bridge failed", err);
    return false;
  }
}

export type SendOtpResult =
  | {
      ok: true;
      channel: OtpDeliveryChannel;
      deliveredTo: string;
      maskedDestination: string;
    }
  | {
      ok: false;
      channel: null;
      error: string;
      /** True when this server has no channel at all for the login (nothing was tried); false when a send failed. */
      noChannel: boolean;
      softFail: boolean;
      emailConfigured: boolean;
      whatsappConfigured: boolean;
    };

function maskDestination(channel: OtpDeliveryChannel, value: string): string {
  if (channel === "email") {
    const [local, domain] = value.split("@");
    if (!domain) return "***";
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}***@${domain}`;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***${digits.slice(-4)}`;
}

/**
 * Create-side delivery. Never returns plaintext OTP.
 * softFail=true means caller may continue login without OTP (misconfigured 2FA).
 */
export async function sendOtpCode(params: {
  user: OtpUserTarget;
  otp: string;
  purpose: OTPPurpose;
  /** When true (password reset), missing channel is a hard error. */
  requireDelivery?: boolean;
}): Promise<SendOtpResult> {
  const resolved = await resolveOtpDeliveryChannel(params.user);

  if (!resolved.channel || !resolved.deliveredTo) {
    return {
      ok: false,
      channel: null,
      error: resolved.reason || "No OTP delivery channel available.",
      noChannel: true,
      softFail: !params.requireDelivery,
      emailConfigured: resolved.emailConfigured,
      whatsappConfigured: resolved.whatsappConfigured,
    };
  }

  try {
    if (resolved.channel === "whatsapp" && params.user.companyId) {
      const scope = { type: "company" as const, companyId: params.user.companyId };
      const sessionKey = sessionKeyFromScope(scope);
      const hooks = buildWhatsAppHooks(scope);
      await sendWhatsAppWebMessage(
        sessionKey,
        resolved.deliveredTo,
        buildOtpWhatsAppText({
          userName: params.user.name,
          otp: params.otp,
          purpose: params.purpose,
        }),
        hooks,
      );
    } else {
      // Email path
      let sent = false;
      if (params.user.companyId) {
        const config = await resolveCompanyResendConfig(params.user.companyId);
        if (config) {
          await sendResendMessage({
            config,
            to: params.user.email,
            subject:
              params.purpose === "password_reset"
                ? "Your password reset code"
                : "Your sign-in verification code",
            html: buildOtpEmailHtml({
              userName: params.user.name,
              otp: params.otp,
              purpose: params.purpose,
            }),
          });
          sent = true;
        }
      }

      if (!sent && (!params.user.companyId || params.user.role === "GLOBAL_ADMIN")) {
        const platformConfig = await resolvePlatformResendConfig();
        if (platformConfig) {
          await sendResendMessage({
            config: platformConfig,
            to: params.user.email,
            subject:
              params.purpose === "password_reset"
                ? "Your password reset code"
                : "Your sign-in verification code",
            html: buildOtpEmailHtml({
              userName: params.user.name,
              otp: params.otp,
              purpose: params.purpose,
            }),
          });
          sent = true;
        }
      }

      if (!sent) {
        sent = await sendViaLegacyEmailBridge({
          email: params.user.email,
          otp: params.otp,
          userName: params.user.name,
        });
      }

      if (!sent) {
        return {
          ok: false,
          channel: null,
          error: "Failed to send OTP email. Check email integration settings.",
          noChannel: false,
          softFail: !params.requireDelivery,
          emailConfigured: resolved.emailConfigured,
          whatsappConfigured: resolved.whatsappConfigured,
        };
      }
    }

    return {
      ok: true,
      channel: resolved.channel,
      deliveredTo: resolved.deliveredTo,
      maskedDestination: maskDestination(resolved.channel, resolved.deliveredTo),
    };
  } catch (err) {
    logger.error("sendOtpCode failed", err);
    return {
      ok: false,
      channel: null,
      error: "Failed to deliver OTP. Please try again or contact your administrator.",
      noChannel: false,
      softFail: !params.requireDelivery,
      emailConfigured: resolved.emailConfigured,
      whatsappConfigured: resolved.whatsappConfigured,
    };
  }
}
