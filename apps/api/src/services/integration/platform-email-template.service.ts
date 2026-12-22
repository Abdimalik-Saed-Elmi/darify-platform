import fs from "fs";
import path from "path";
import {
  PlatformEmailTemplateType,
  type PlatformEmailTemplate,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { uniqueViolationTarget } from "@/lib/unique-violation";
import { decodeHtmlEntities } from "@/lib/sanitize";
import logger from "@/utils/logger";
import { resolvePlatformResendConfig } from "@/services/integration/company-email";
import {
  sendResendMessage,
  type ResendAttachment,
} from "@/services/integration/resend.service";
import {
  normalizeEmailHtmlBody,
  renderEmailTemplate,
  type EmailTemplateVars,
} from "@/services/integration/email-template.service";
import { getPlatformDefaultTemplateDefs, PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER } from "@/services/integration/platform-email-defaults";

/** Inline CID ids — must match `cid:` refs used when sending. */
export const PLATFORM_LOGO_CID = "skyproperty-logo";
export const DEVELOPER_LOGO_CID = "sky-nova-logo";

export const PLATFORM_EMAIL_TEMPLATE_PLACEHOLDERS = [
  "platformName",
  "platformLogo",
  "developerLogo",
  "companyName",
  "companyLogo",
  "companyEmail",
  "companyPhone",
  "companyAddress",
  "adminName",
  "adminEmail",
  "email",
  "temporaryPassword",
  "password",
  // Phase 6 (the owner, 15 November 2026): a password is never e-mailed again. A template that still
  // prints {{temporaryPassword}} now prints the sentence that says so, and these two carry the
  // invitation in its place.
  "invitationLink",
  "invitationExpires",
  "loginUrl",
  "year",
] as const;

type DefaultDef = {
  name: string;
  type: PlatformEmailTemplateType;
  subject: string;
  htmlBody: string;
};

export function getDefaultPlatformEmailTemplateDefs(): DefaultDef[] {
  return [...getPlatformDefaultTemplateDefs()];
}

export function getFrontendBaseUrl(): string {
  return (
    process.env.FRONTEND_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

export function getPlatformLoginUrl(): string {
  return `${getFrontendBaseUrl()}/auth/sign-in`;
}

/** Where an invitation's token is accepted. The token is in the path, so this URL is the secret. */
export function getInvitationUrl(token: string): string {
  return `${getFrontendBaseUrl()}/auth/invitation/${token}`;
}

/**
 * What a template that still prints {{temporaryPassword}} prints instead, now that no password is
 * ever e-mailed (phase 6). It is a sentence, not a secret.
 */
export const PASSWORD_NOT_EMAILED = "Set by you, from the link below";

/**
 * Preview / browser URLs (localhost works in the dashboard iframe).
 * Real outbound mail must use CID attachments — see `getPlatformEmailInlineAssets`.
 */
export function getPlatformEmailAssetUrls() {
  const base = getFrontendBaseUrl();
  return {
    platformLogo: `${base}/sky-logo.png`,
    developerLogo: `${base}/nova.jpg`,
  };
}

function resolveEmailAssetPath(filename: string): string {
  const candidates = [
    path.join(process.cwd(), "assets", "email", filename),
    path.join(__dirname, "..", "..", "..", "assets", "email", filename),
    path.join(process.cwd(), "frontend", "public", filename),
    path.join(process.cwd(), "..", "frontend", "public", filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Email asset not found: ${filename}`);
}

/**
 * Inline logo attachments for Resend. Email clients cannot load localhost
 * FRONTEND_URL images, so we embed files via cid: references.
 */
export function getPlatformEmailInlineAssets(): {
  urls: { platformLogo: string; developerLogo: string; companyLogo: string };
  attachments: ResendAttachment[];
} {
  const skyPath = resolveEmailAssetPath("sky-logo.png");
  const novaPath = resolveEmailAssetPath("nova.jpg");

  return {
    urls: {
      platformLogo: `cid:${PLATFORM_LOGO_CID}`,
      developerLogo: `cid:${DEVELOPER_LOGO_CID}`,
      companyLogo: `cid:${PLATFORM_LOGO_CID}`,
    },
    attachments: [
      {
        filename: "sky-logo.png",
        content: fs.readFileSync(skyPath),
        contentType: "image/png",
        contentId: PLATFORM_LOGO_CID,
      },
      {
        filename: "nova.jpg",
        content: fs.readFileSync(novaPath),
        contentType: "image/jpeg",
        contentId: DEVELOPER_LOGO_CID,
      },
    ],
  };
}

/** After merge, rewrite any leftover http(s) logo URLs to CID (saved templates). */
export function rewritePlatformLogoUrlsToCid(html: string): string {
  const assets = getPlatformEmailAssetUrls();
  let out = html;
  const replacements: Array<[string, string]> = [
    [assets.platformLogo, `cid:${PLATFORM_LOGO_CID}`],
    [assets.developerLogo, `cid:${DEVELOPER_LOGO_CID}`],
    // Escaped ampersands if any
    [escapeAttr(assets.platformLogo), `cid:${PLATFORM_LOGO_CID}`],
    [escapeAttr(assets.developerLogo), `cid:${DEVELOPER_LOGO_CID}`],
  ];
  for (const [from, to] of replacements) {
    if (!from) continue;
    out = out.split(from).join(to);
  }
  return out;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function ensureDefaultPlatformEmailTemplates(): Promise<
  PlatformEmailTemplate[]
> {
  const existing = await prisma.platformEmailTemplate.findMany({
    orderBy: { createdAt: "asc" },
  });
  const defs = getDefaultPlatformEmailTemplateDefs();

  if (existing.length === 0) {
    const created: PlatformEmailTemplate[] = [];
    try {
      for (const def of defs) {
        const row = await prisma.platformEmailTemplate.create({
          data: {
            name: def.name,
            type: def.type,
            subject: def.subject,
            htmlBody: def.htmlBody,
            isDefault: true,
            isActive: true,
          },
        });
        created.push(row);
      }
    } catch (err) {
      // Another request made the defaults at the same moment: one active template of a type is allowed, so its are kept.
      if (!uniqueViolationTarget(err)) throw err;
      return prisma.platformEmailTemplate.findMany({ orderBy: { createdAt: "asc" } });
    }
    return created;
  }

  // One-time upgrade of a stored default template to the current Sukaan HTML. The test is the
  // version marker (round 10 H3), not a brand string, so a stored default is rewritten once per
  // version and never on every read.
  for (const def of defs) {
    const defaults = existing.filter((r) => r.isDefault && r.type === def.type);
    for (const row of defaults) {
      const isLegacyShell =
        row.htmlBody.includes("Welcome aboard") ||
        row.htmlBody.includes("Account access") ||
        row.htmlBody.includes("emailShell") ||
        !row.htmlBody.includes(PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER);
      if (isLegacyShell) {
        await prisma.platformEmailTemplate.update({
          where: { id: row.id },
          data: {
            name: def.name,
            subject: def.subject,
            htmlBody: def.htmlBody,
          },
        });
      }
    }
  }

  return prisma.platformEmailTemplate.findMany({
    orderBy: { createdAt: "asc" },
  });
}

export async function listPlatformEmailTemplates(
  type?: PlatformEmailTemplateType,
): Promise<PlatformEmailTemplate[]> {
  await ensureDefaultPlatformEmailTemplates();
  return prisma.platformEmailTemplate.findMany({
    where: type ? { type } : undefined,
    orderBy: [{ type: "asc" }, { isActive: "desc" }, { createdAt: "asc" }],
  });
}

export async function getPlatformEmailTemplateById(
  id: string,
): Promise<PlatformEmailTemplate | null> {
  return prisma.platformEmailTemplate.findFirst({ where: { id } });
}

export async function getActivePlatformEmailTemplate(
  type: PlatformEmailTemplateType,
): Promise<PlatformEmailTemplate | null> {
  await ensureDefaultPlatformEmailTemplates();
  const row = await prisma.platformEmailTemplate.findFirst({
    where: { type, isActive: true },
  });
  if (!row) return null;
  return {
    ...row,
    subject: decodeHtmlEntities(row.subject),
    htmlBody: normalizeEmailHtmlBody(row.htmlBody),
  };
}

export async function createPlatformEmailTemplate(input: {
  name: string;
  type: PlatformEmailTemplateType;
  subject: string;
  htmlBody: string;
  activate?: boolean;
}): Promise<PlatformEmailTemplate> {
  await ensureDefaultPlatformEmailTemplates();

  // One transaction: the one in use is switched off and the new one made, or neither. At most one template of a type
  // is active (PostgreSQL's one_active_platform_email_template_per_type); of two switched on at once, the second is
  // refused.
  return onlyOneActive(() =>
    prisma.$transaction(async (tx) => {
      if (input.activate) {
        await tx.platformEmailTemplate.updateMany({
          where: { type: input.type, isActive: true },
          data: { isActive: false },
        });
      }
      return tx.platformEmailTemplate.create({
        data: {
          name: input.name.trim(),
          type: input.type,
          subject: decodeHtmlEntities(input.subject),
          htmlBody: normalizeEmailHtmlBody(input.htmlBody),
          isDefault: false,
          isActive: Boolean(input.activate),
        },
      });
    }),
  );
}

/** Another template of the type was switched on at the same moment as this one. */
export class AnotherTemplateActivated extends Error {
  constructor() {
    super("Another template of this type was switched on at the same moment. Reload the list and try again.");
    this.name = "AnotherTemplateActivated";
  }
}

/** A unique refusal of a write that switches a template on is the one-active rule's: answered as a refusal. */
async function onlyOneActive<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (uniqueViolationTarget(err)) throw new AnotherTemplateActivated();
    throw err;
  }
}

export async function updatePlatformEmailTemplate(input: {
  id: string;
  name?: string;
  subject?: string;
  htmlBody?: string;
}): Promise<PlatformEmailTemplate | null> {
  const existing = await getPlatformEmailTemplateById(input.id);
  if (!existing) return null;

  return prisma.platformEmailTemplate.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.subject !== undefined
        ? { subject: decodeHtmlEntities(input.subject) }
        : {}),
      ...(input.htmlBody !== undefined
        ? { htmlBody: normalizeEmailHtmlBody(input.htmlBody) }
        : {}),
    },
  });
}

export async function activatePlatformEmailTemplate(
  id: string,
): Promise<PlatformEmailTemplate | null> {
  const existing = await getPlatformEmailTemplateById(id);
  if (!existing) return null;

  await onlyOneActive(() =>
    prisma.$transaction([
      prisma.platformEmailTemplate.updateMany({
        where: {
          type: existing.type,
          isActive: true,
          NOT: { id: existing.id },
        },
        data: { isActive: false },
      }),
      prisma.platformEmailTemplate.updateMany({
        where: { id: existing.id },
        data: { isActive: true },
      }),
    ]),
  );

  return getPlatformEmailTemplateById(id);
}

export async function restoreDefaultPlatformEmailTemplate(
  id: string,
): Promise<PlatformEmailTemplate | null> {
  const existing = await getPlatformEmailTemplateById(id);
  if (!existing || !existing.isDefault) return null;

  const def = getDefaultPlatformEmailTemplateDefs().find(
    (d) => d.type === existing.type,
  );
  if (!def) return null;

  return prisma.platformEmailTemplate.update({
    where: { id: existing.id },
    data: {
      name: def.name,
      subject: def.subject,
      htmlBody: def.htmlBody,
    },
  });
}

export async function deletePlatformEmailTemplate(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await getPlatformEmailTemplateById(id);
  if (!existing) return { ok: false, error: "Template not found" };
  if (existing.isDefault) {
    return { ok: false, error: "Default templates cannot be deleted" };
  }
  if (existing.isActive) {
    return {
      ok: false,
      error: "Activate another template before deleting the active one",
    };
  }

  // Only while it is still a custom template not in use: of two deletes at once, the second removes nothing and is
  // answered as a template nobody has.
  const removed = await prisma.platformEmailTemplate.deleteMany({
    where: { id: existing.id, isDefault: false, isActive: false },
  });
  if (removed.count === 0) {
    const now = await getPlatformEmailTemplateById(id);
    if (!now) return { ok: false, error: "Template not found" };
    return { ok: false, error: "Activate another template before deleting the active one" };
  }
  return { ok: true };
}

export function buildPlatformEmailVars(
  overrides?: Partial<EmailTemplateVars>,
): EmailTemplateVars {
  const assets = getPlatformEmailAssetUrls();
  const year = String(new Date().getFullYear());
  const loginUrl = getPlatformLoginUrl();

  return {
    platformName: "Sukaan",
    platformLogo: assets.platformLogo,
    developerLogo: assets.developerLogo,
    companyName: "Horizon Properties",
    companyLogo: assets.platformLogo,
    companyEmail: "admin@horizon.example",
    companyPhone: "+252 61 000 0000",
    companyAddress: "Mogadishu, Somalia",
    adminName: "Amina Hassan",
    adminEmail: "admin@horizon.example",
    email: "admin@horizon.example",
    temporaryPassword: "TempPass!234",
    password: "TempPass!234",
    invitationLink: `${getFrontendBaseUrl()}/auth/invitation/0123456789abcdef`,
    invitationExpires: "in 3 days",
    loginUrl,
    year,
    ...overrides,
  };
}

export function samplePlatformEmailTemplateVars(
  type: PlatformEmailTemplateType,
): EmailTemplateVars {
  const base = buildPlatformEmailVars();
  if (type === PlatformEmailTemplateType.WELCOME) {
    return { ...base, temporaryPassword: "", password: "" };
  }
  return base;
}

export function toPublicPlatformEmailTemplate(row: PlatformEmailTemplate) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    subject: decodeHtmlEntities(row.subject),
    htmlBody: normalizeEmailHtmlBody(row.htmlBody),
    isDefault: row.isDefault,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type CompanyOnboardingEmailInput = {
  companyName: string;
  companyEmail?: string | null;
  companyPhone?: string | null;
  companyAddress?: string | null;
  companyLogo?: string | null;
  adminName: string;
  adminEmail: string;
  /** Phase 6: kept so no caller breaks, and NOT merged into either e-mail. */
  password?: string;
  /** Where the admin sets their own password. */
  invitationLink?: string;
  /** "on 2026-11-18", for the sentence that says when the link stops working. */
  invitationExpires?: string;
  platformName?: string | null;
};

function renderPlatformEmailForSend(
  subjectTemplate: string,
  htmlTemplate: string,
  vars: EmailTemplateVars,
): { subject: string; html: string; attachments: ResendAttachment[] } {
  const inline = getPlatformEmailInlineAssets();
  const sendVars: EmailTemplateVars = {
    ...vars,
    platformLogo: inline.urls.platformLogo,
    developerLogo: inline.urls.developerLogo,
    companyLogo: inline.urls.companyLogo,
  };

  const subject = renderEmailTemplate(subjectTemplate, sendVars);
  let html = renderEmailTemplate(
    normalizeEmailHtmlBody(htmlTemplate),
    sendVars,
  );
  // Templates saved with http://localhost preview URLs still get CID rewrite.
  html = rewritePlatformLogoUrlsToCid(html);

  return { subject, html, attachments: inline.attachments };
}

/**
 * Send welcome + credentials emails via platform Resend.
 * Failures are logged and do not throw — company creation must not roll back.
 *
 * Phase 6 (the owner, 15 November 2026): `password` is no longer used. It is kept on the input so no
 * caller breaks, and it is NOT merged into either e-mail; what the admin gets is `invitationLink`.
 */
export async function sendCompanyOnboardingEmails(
  input: CompanyOnboardingEmailInput,
): Promise<{ welcomeSent: boolean; credentialsSent: boolean }> {
  const result = { welcomeSent: false, credentialsSent: false };

  try {
    const config = await resolvePlatformResendConfig();
    if (!config) {
      logger.warn(
        "Platform Resend not configured — skipped company onboarding emails",
      );
      return result;
    }

    const platformName =
      input.platformName?.trim() || config.fromName?.trim() || "Sukaan";

    const vars = buildPlatformEmailVars({
      platformName,
      companyName: input.companyName,
      companyEmail: input.companyEmail?.trim() || input.adminEmail,
      companyPhone: input.companyPhone?.trim() || "",
      companyAddress: input.companyAddress?.trim() || "",
      adminName: input.adminName,
      adminEmail: input.adminEmail,
      email: input.adminEmail,
      // Phase 6: the password is NOT in this e-mail. Whatever the template asks for, it gets the
      // sentence, and the invitation link is what the person actually uses.
      temporaryPassword: PASSWORD_NOT_EMAILED,
      password: PASSWORD_NOT_EMAILED,
      invitationLink: input.invitationLink ?? getPlatformLoginUrl(),
      invitationExpires: input.invitationExpires ?? "",
    });

    const to = input.adminEmail.trim();

    const welcome = await getActivePlatformEmailTemplate(
      PlatformEmailTemplateType.WELCOME,
    );
    if (welcome) {
      const rendered = renderPlatformEmailForSend(
        welcome.subject,
        welcome.htmlBody,
        vars,
      );
      await sendResendMessage({
        config,
        to,
        subject: rendered.subject,
        html: rendered.html,
        attachments: rendered.attachments,
      });
      result.welcomeSent = true;
    }

    const credentials = await getActivePlatformEmailTemplate(
      PlatformEmailTemplateType.CREDENTIALS,
    );
    if (credentials) {
      const rendered = renderPlatformEmailForSend(
        credentials.subject,
        credentials.htmlBody,
        vars,
      );
      await sendResendMessage({
        config,
        to,
        subject: rendered.subject,
        html: rendered.html,
        attachments: rendered.attachments,
      });
      result.credentialsSent = true;
    }
  } catch (error) {
    logger.error("sendCompanyOnboardingEmails failed", error);
  }

  return result;
}

/**
 * CAN AN INVITATION BE SENT AT ALL, AND IF NOT, WHY? (the owner's decision 4, 23 November 2026
 * 16:50: "Stop returning the invitation link in the response. When platform e-mail cannot send, the
 * invitation fails loudly and says platform e-mail is not configured.")
 *
 * ASKED BEFORE THE INVITATION IS ISSUED, and that order is the whole reason this exists rather than
 * the caller simply reading `sendInvitationEmail`'s `false`. **Issuing an invitation CLOSES the
 * previous one.** So "issue, then discover there is no e-mail" destroys a link that may have been
 * working and replaces it with one nobody can deliver - the holder ends up worse off than before
 * anybody pressed the button. Asked first, nothing is issued and nothing is lost.
 *
 * It names WHICH half is missing, because "no Resend" and "no active CREDENTIALS template" need
 * different people to do different things - and the owner owes us both: "the blocker is mine, not
 * yours: I owe you Resend and the CREDENTIALS template."
 */
export async function platformInvitationReadiness(): Promise<
  { ready: true } | { ready: false; reason: string }
> {
  try {
    const config = await resolvePlatformResendConfig();
    if (!config) {
      return {
        ready: false,
        reason:
          "Platform e-mail is not configured, so an invitation cannot be sent. An invitation link " +
          "is a credential and is never handed back through this API, so nobody can be invited " +
          "until platform e-mail (Resend) is set up.",
      };
    }
    const template = await getActivePlatformEmailTemplate(PlatformEmailTemplateType.CREDENTIALS);
    if (!template) {
      return {
        ready: false,
        reason:
          "Platform e-mail is configured but there is no active CREDENTIALS template, so an " +
          "invitation cannot be sent. An invitation link is a credential and is never handed back " +
          "through this API.",
      };
    }
    return { ready: true };
  } catch (error) {
    logger.error("platformInvitationReadiness could not be determined", error);
    return {
      ready: false,
      reason:
        "Whether an invitation can be sent could not be determined, so none was issued. That is " +
        "not the same answer as 'platform e-mail is not configured' and it is not reported as one.",
    };
  }
}

/**
 * Phase 6: the invitation e-mail. It is the CREDENTIALS template - "here is how you get in" - with
 * the invitation link where the password used to be, so there is one template and one meaning.
 * Returns whether it was sent; a platform with no e-mail configured gets `false`, never a throw,
 * because the invitation exists either way and the platform screen says so.
 */
export async function sendInvitationEmail(input: {
  to: string;
  adminName: string;
  companyName: string;
  token: string;
  expiresAt: Date;
}): Promise<boolean> {
  try {
    const config = await resolvePlatformResendConfig();
    if (!config) {
      logger.warn("Platform Resend not configured - the invitation was not e-mailed");
      return false;
    }
    const template = await getActivePlatformEmailTemplate(PlatformEmailTemplateType.CREDENTIALS);
    if (!template) {
      logger.warn("No active CREDENTIALS template - the invitation was not e-mailed");
      return false;
    }
    const vars = buildPlatformEmailVars({
      companyName: input.companyName,
      adminName: input.adminName,
      adminEmail: input.to,
      email: input.to,
      temporaryPassword: PASSWORD_NOT_EMAILED,
      password: PASSWORD_NOT_EMAILED,
      invitationLink: getInvitationUrl(input.token),
      invitationExpires: `on ${input.expiresAt.toISOString().slice(0, 10)}`,
    });
    const rendered = renderPlatformEmailForSend(template.subject, template.htmlBody, vars);
    await sendResendMessage({ config, to: input.to.trim(), subject: rendered.subject, html: rendered.html, attachments: rendered.attachments });
    return true;
  } catch (error) {
    logger.error("sendInvitationEmail failed", error);
    return false;
  }
}

/** Send a single template test via platform Resend (sample merge vars). */
export async function sendPlatformEmailTemplateTest(input: {
  to: string;
  type: PlatformEmailTemplateType;
  subject: string;
  htmlBody: string;
}): Promise<{ messageId: string | null }> {
  const config = await resolvePlatformResendConfig();
  if (!config) {
    throw new Error(
      "Platform Resend is not configured. Save email settings under Integrations first.",
    );
  }

  const vars = samplePlatformEmailTemplateVars(input.type);
  const rendered = renderPlatformEmailForSend(
    input.subject,
    input.htmlBody,
    vars,
  );

  const result = await sendResendMessage({
    config,
    to: input.to.trim(),
    subject: `[Test] ${rendered.subject}`,
    html: rendered.html,
    attachments: rendered.attachments,
  });

  return { messageId: result.messageId };
}
