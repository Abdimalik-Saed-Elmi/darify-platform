import { EmailTemplateType, type EmailTemplate } from "@prisma/client";
import prisma from "@/lib/prisma";
import { decodeHtmlEntities, decodeStoredUrl } from "@/lib/sanitize";

export type EmailTemplateVars = Record<string, string | number | null | undefined>;

export const EMAIL_TEMPLATE_PLACEHOLDERS = [
  "companyName",
  "platformName",
  "companyLogo",
  "tenantName",
  "amount",
  "totalAmount",
  "paidAmount",
  "remainingBalance",
  "invoiceNumber",
  "receiptNumber",
  "dueDate",
  "paymentDate",
  "unitLabel",
  "property",
  "periodLabel",
  "notes",
  "year",
] as const;

/** Escape HTML special chars in user-provided merge values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Replace `{{key}}` and `{key}` placeholders. Values are HTML-escaped by default
 * (safe for HTML body). Pass `escape: false` for plain-text subjects if needed —
 * subjects are still escaped for consistency with user content.
 */
export function renderEmailTemplate(
  template: string,
  vars: EmailTemplateVars,
  options?: { escape?: boolean },
): string {
  const shouldEscape = options?.escape !== false;
  let result = template;

  const URL_VAR_KEYS = new Set([
    "companyLogo",
    "platformLogo",
    "developerLogo",
    "logoUrl",
    "loginUrl",
  ]);

  const normalized: Record<string, string> = {};
  for (const [key, raw] of Object.entries(vars)) {
    const str =
      raw === null || raw === undefined ? "" : String(raw);
    if (URL_VAR_KEYS.has(key)) {
      // img src / href must stay real URLs — never &#x2F; slash-escaped.
      normalized[key] = decodeStoredUrl(str) ?? decodeHtmlEntities(str);
    } else {
      normalized[key] = shouldEscape ? escapeHtml(str) : str;
    }
  }

  // Aliases so both naming conventions work
  const withAliases: Record<string, string> = {
    ...normalized,
    company: normalized.company ?? normalized.companyName ?? "",
    companyName: normalized.companyName ?? normalized.company ?? "",
    unit: normalized.unit ?? normalized.unitLabel ?? "",
    unitLabel: normalized.unitLabel ?? normalized.unit ?? "",
    name: normalized.name ?? normalized.tenantName ?? "",
    amount: normalized.amount ?? normalized.remainingBalance ?? normalized.paidAmount ?? "",
    totalAmount:
      normalized.totalAmount ?? normalized.amount ?? normalized.paidAmount ?? "",
    paidAmount: normalized.paidAmount ?? "",
    balance: normalized.balance ?? normalized.remainingBalance ?? "",
    remainingBalance:
      normalized.remainingBalance ?? normalized.balance ?? "",
    date: normalized.date ?? normalized.dueDate ?? normalized.paymentDate ?? "",
    dueDate: normalized.dueDate ?? normalized.date ?? "",
    paymentDate: normalized.paymentDate ?? normalized.date ?? "",
    periodLabel:
      normalized.periodLabel ??
      normalized.period ??
      normalized.dueDate ??
      "",
    period: normalized.period ?? normalized.periodLabel ?? "",
    year:
      normalized.year ||
      String(new Date().getFullYear()),
    platformName:
      normalized.platformName ||
      normalized.companyName ||
      normalized.company ||
      "",
    adminEmail:
      normalized.adminEmail ||
      normalized.email ||
      "",
    email:
      normalized.email ||
      normalized.adminEmail ||
      "",
    temporaryPassword:
      normalized.temporaryPassword ||
      normalized.password ||
      "",
    password:
      normalized.password ||
      normalized.temporaryPassword ||
      "",
    platformLogo:
      normalized.platformLogo ||
      normalized.companyLogo ||
      "",
    companyLogo:
      normalized.companyLogo ||
      normalized.platformLogo ||
      "",
    developerLogo: normalized.developerLogo || "",
  };

  // Replace {{key}} first, then {key}
  for (const [key, value] of Object.entries(withAliases)) {
    const dbl = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "gi");
    const sgl = new RegExp(`\\{${key}\\}`, "gi");
    result = result.replace(dbl, value).replace(sgl, value);
  }

  // Hide optional notes blocks when notes are empty (don't leave orphan labels).
  if (!(withAliases.notes || "").trim()) {
    result = stripEmptyNotesBlocks(result);
  }

  // Never show raw leftover {{tokens}} in previews or outbound mail.
  result = stripUnreplacedPlaceholders(result);

  // Drop logo <img> tags when {{companyLogo}} resolved empty (no broken image).
  return stripEmptySrcImages(result);
}

/** Remove elements marked data-if="notes" when notes resolved empty. */
export function stripEmptyNotesBlocks(html: string): string {
  return html
    .replace(/<div[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<p[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/p>/gi, "")
    .replace(/<tr[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/tr>/gi, "")
    .replace(/<!--\s*notes:start\s*-->[\s\S]*?<!--\s*notes:end\s*-->/gi, "");
}

/** Remove any remaining `{{token}}` placeholders after merge. */
export function stripUnreplacedPlaceholders(html: string): string {
  return html.replace(/\{\{\s*[\w.]+\s*\}\}/g, "");
}

/** Remove <img> tags whose src is empty/whitespace after merge. */
export function stripEmptySrcImages(html: string): string {
  return html.replace(/<img\b[^>]*\bsrc=(["'])\s*\1[^>]*>/gi, "");
}

type DefaultDef = {
  name: string;
  type: EmailTemplateType;
  subject: string;
  htmlBody: string;
};

export const EMAIL_BRAND = {
  ink: "#0f172a",
  muted: "#64748b",
  border: "#e2e8f0",
  bg: "#f8fafc",
  card: "#ffffff",
  accent: "#0d9488", // teal — brand-friendly, not purple
  accentSoft: "#ccfbf1",
  danger: "#dc2626",
  success: "#059669",
};

/** Shared HTML shell used by company + platform email templates. */
export function emailShell(opts: {
  eyebrow: string;
  title: string;
  intro: string;
  rows: Array<{ label: string; value: string; valueColor?: string }>;
  footerNote: string;
  /** When true, renders a notes panel that is stripped if {{notes}} is empty. */
  includeNotesSection?: boolean;
  /** Optional CTA button below the footer note. */
  ctaLabel?: string;
  ctaHref?: string;
}): string {
  const rowsHtml = opts.rows
    .map(
      (r) => `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid ${EMAIL_BRAND.border};color:${EMAIL_BRAND.muted};font-size:13px;width:42%;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">${r.label}</td>
        <td style="padding:12px 0;border-bottom:1px solid ${EMAIL_BRAND.border};color:${r.valueColor || EMAIL_BRAND.ink};font-size:14px;font-weight:600;text-align:right;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">${r.value}</td>
      </tr>`,
    )
    .join("");

  const notesSection = opts.includeNotesSection
    ? `
            <div data-if="notes" style="margin:24px 0 0;padding:14px 16px;background:${EMAIL_BRAND.bg};border:1px solid ${EMAIL_BRAND.border};border-radius:8px">
              <p style="margin:0 0 6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${EMAIL_BRAND.muted};font-weight:600">Notes</p>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;line-height:1.55;color:${EMAIL_BRAND.ink}">{{notes}}</p>
            </div>`
    : "";

  const ctaSection =
    opts.ctaLabel && opts.ctaHref
      ? `
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 0">
              <tr>
                <td style="border-radius:6px;background:${EMAIL_BRAND.accent}">
                  <a href="${opts.ctaHref}" style="display:inline-block;padding:12px 22px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none">${opts.ctaLabel}</a>
                </td>
              </tr>
            </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background:${EMAIL_BRAND.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_BRAND.bg};padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${EMAIL_BRAND.card};border-radius:4px;overflow:hidden;border:1px solid ${EMAIL_BRAND.border}">
        <tr>
          <td style="background:${EMAIL_BRAND.ink};padding:28px 32px;border-bottom:3px solid ${EMAIL_BRAND.accent}">
            <img src="{{companyLogo}}" alt="{{companyName}}" height="40" style="display:block;max-height:40px;width:auto;max-width:160px;margin:0 0 14px;border:0;object-fit:contain" />
            <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,255,255,0.65)">${opts.eyebrow}</p>
            <h1 style="margin:0;font-size:22px;font-weight:700;color:#ffffff;line-height:1.3;letter-spacing:-0.01em">{{companyName}}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:32px">
            <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:${EMAIL_BRAND.accent};font-weight:700">${opts.title}</p>
            <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:${EMAIL_BRAND.ink}">${opts.intro}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${EMAIL_BRAND.border}">${rowsHtml}</table>
            ${notesSection}
            <p style="margin:24px 0 0;font-size:14px;line-height:1.65;color:${EMAIL_BRAND.ink}">${opts.footerNote}</p>
            ${ctaSection}
          </td>
        </tr>
        <tr>
          <td style="padding:16px 32px;background:${EMAIL_BRAND.bg};border-top:1px solid ${EMAIL_BRAND.border}">
            <p style="margin:0;font-size:12px;color:${EMAIL_BRAND.muted};text-align:center;line-height:1.5">© {{year}} {{platformName}}. All rights reserved.<br/>This is an official notice regarding your account.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function getDefaultEmailTemplateDefs(): DefaultDef[] {
  return [
    {
      name: "Professional Invoice Reminder",
      type: EmailTemplateType.INVOICE,
      subject: "Payment reminder — {{invoiceNumber}}",
      htmlBody: emailShell({
        eyebrow: "Official notice",
        title: "Payment reminder",
        intro:
          "Dear {{tenantName}}, please find a summary of your outstanding invoice below. A payment of <strong>{{amount}}</strong> is due on <strong>{{dueDate}}</strong> for {{unitLabel}} at {{property}}.",
        rows: [
          { label: "Invoice number", value: "{{invoiceNumber}}" },
          { label: "Billing period", value: "{{periodLabel}}" },
          { label: "Property", value: "{{property}}" },
          { label: "Unit", value: "{{unitLabel}}" },
          { label: "Invoice total", value: "{{totalAmount}}" },
          { label: "Amount paid", value: "{{paidAmount}}" },
          {
            label: "Remaining balance",
            value: "{{remainingBalance}}",
            valueColor: EMAIL_BRAND.danger,
          },
          { label: "Due date", value: "{{dueDate}}" },
        ],
        footerNote:
          "Please arrange payment at your earliest convenience. Your invoice PDF is attached when available. If you have already paid, kindly disregard this notice.",
        includeNotesSection: true,
      }),
    },
    {
      name: "Professional Payment Receipt",
      type: EmailTemplateType.RECEIPT,
      subject: "Payment received — {{receiptNumber}}",
      htmlBody: emailShell({
        eyebrow: "Payment confirmation",
        title: "Official receipt",
        intro:
          "Dear {{tenantName}}, we confirm receipt of your payment of <strong>{{paidAmount}}</strong> on <strong>{{paymentDate}}</strong>. Please retain this email for your records.",
        rows: [
          { label: "Receipt number", value: "{{receiptNumber}}" },
          { label: "Invoice number", value: "{{invoiceNumber}}" },
          {
            label: "Amount paid",
            value: "{{paidAmount}}",
            valueColor: EMAIL_BRAND.success,
          },
          { label: "Remaining balance", value: "{{remainingBalance}}" },
          { label: "Property", value: "{{property}}" },
          { label: "Unit", value: "{{unitLabel}}" },
          { label: "Payment date", value: "{{paymentDate}}" },
        ],
        footerNote:
          "Your payment receipt PDF is attached when available. Thank you for your payment.",
        includeNotesSection: true,
      }),
    },
    {
      name: "Professional General Notice",
      type: EmailTemplateType.OTHER,
      subject: "Message from {{companyName}}",
      htmlBody: emailShell({
        eyebrow: "Official notice",
        title: "Update from {{companyName}}",
        intro: "Dear {{tenantName}}, we wanted to share an update with you.",
        rows: [
          { label: "Property", value: "{{property}}" },
          { label: "Unit", value: "{{unitLabel}}" },
          { label: "Period", value: "{{periodLabel}}" },
          { label: "Reference", value: "{{invoiceNumber}}" },
        ],
        footerNote:
          "If you have questions, reply to this email or contact {{companyName}} directly.",
        includeNotesSection: true,
      }),
    },
  ];
}

export async function ensureDefaultEmailTemplates(
  companyId: string,
): Promise<EmailTemplate[]> {
  const existing = await prisma.emailTemplate.findMany({
    where: { companyId },
    orderBy: { createdAt: "asc" },
  });
  if (existing.length > 0) return existing;

  const defs = getDefaultEmailTemplateDefs();
  const created: EmailTemplate[] = [];

  for (const def of defs) {
    const row = await prisma.emailTemplate.create({
      data: {
        companyId,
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

  return created;
}

export async function listEmailTemplates(
  companyId: string,
  type?: EmailTemplateType,
): Promise<EmailTemplate[]> {
  await ensureDefaultEmailTemplates(companyId);
  return prisma.emailTemplate.findMany({
    where: {
      companyId,
      ...(type ? { type } : {}),
    },
    orderBy: [{ type: "asc" }, { isActive: "desc" }, { createdAt: "asc" }],
  });
}

export async function getEmailTemplateById(
  companyId: string,
  id: string,
): Promise<EmailTemplate | null> {
  return prisma.emailTemplate.findFirst({
    where: { id, companyId },
  });
}

export async function getActiveEmailTemplate(
  companyId: string,
  type: EmailTemplateType,
): Promise<EmailTemplate | null> {
  await ensureDefaultEmailTemplates(companyId);
  const row = await prisma.emailTemplate.findFirst({
    where: { companyId, type, isActive: true },
  });
  if (!row) return null;
  return {
    ...row,
    subject: decodeHtmlEntities(row.subject),
    htmlBody: normalizeEmailHtmlBody(row.htmlBody),
  };
}

export async function createEmailTemplate(input: {
  companyId: string;
  name: string;
  type: EmailTemplateType;
  subject: string;
  htmlBody: string;
  activate?: boolean;
}): Promise<EmailTemplate> {
  await ensureDefaultEmailTemplates(input.companyId);

  if (input.activate) {
    await prisma.emailTemplate.updateMany({
      where: { companyId: input.companyId, type: input.type, isActive: true },
      data: { isActive: false },
    });
  }

  return prisma.emailTemplate.create({
    data: {
      companyId: input.companyId,
      name: input.name.trim(),
      type: input.type,
      subject: decodeHtmlEntities(input.subject),
      htmlBody: normalizeEmailHtmlBody(input.htmlBody),
      isDefault: false,
      isActive: Boolean(input.activate),
    },
  });
}

export async function updateEmailTemplate(input: {
  companyId: string;
  id: string;
  name?: string;
  subject?: string;
  htmlBody?: string;
}): Promise<EmailTemplate | null> {
  const existing = await getEmailTemplateById(input.companyId, input.id);
  if (!existing) return null;

  return prisma.emailTemplate.update({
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

export async function activateEmailTemplate(
  companyId: string,
  id: string,
): Promise<EmailTemplate | null> {
  const existing = await getEmailTemplateById(companyId, id);
  if (!existing) return null;

  await prisma.$transaction([
    prisma.emailTemplate.updateMany({
      where: {
        companyId,
        type: existing.type,
        isActive: true,
        NOT: { id: existing.id },
      },
      data: { isActive: false },
    }),
    prisma.emailTemplate.update({
      where: { id: existing.id },
      data: { isActive: true },
    }),
  ]);

  return getEmailTemplateById(companyId, id);
}

export async function restoreDefaultEmailTemplate(
  companyId: string,
  id: string,
): Promise<EmailTemplate | null> {
  const existing = await getEmailTemplateById(companyId, id);
  if (!existing || !existing.isDefault) return null;

  const def = getDefaultEmailTemplateDefs().find(
    (d) => d.type === existing.type,
  );
  if (!def) return null;

  return prisma.emailTemplate.update({
    where: { id: existing.id },
    data: {
      name: def.name,
      subject: def.subject,
      htmlBody: def.htmlBody,
    },
  });
}

export async function deleteEmailTemplate(
  companyId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await getEmailTemplateById(companyId, id);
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

  await prisma.emailTemplate.delete({ where: { id: existing.id } });
  return { ok: true };
}

export type SampleCompanyContext = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  logo?: string | null;
};

/** Sample vars for admin live preview. Company fields use the current tenant. */
export function sampleEmailTemplateVars(
  type: EmailTemplateType,
  company?: SampleCompanyContext | null,
): EmailTemplateVars {
  const year = String(new Date().getFullYear());
  const companyName = (company?.name?.trim() || "Your company").trim();
  const addressParts = [
    company?.address?.trim(),
    company?.city?.trim(),
    company?.country?.trim(),
  ].filter(Boolean);
  const companyAddress = addressParts.join(", ");

  const base: EmailTemplateVars = {
    companyName,
    company: companyName,
    platformName: companyName,
    companyEmail: company?.email?.trim() || "",
    companyPhone: company?.phone?.trim() || "",
    companyAddress,
    companyLogo: decodeStoredUrl(company?.logo) || "",
    tenantName: "Amina Hassan",
    amount: "$1,250.00",
    totalAmount: "$2,500.00",
    paidAmount: "$1,250.00",
    remainingBalance: "$1,250.00",
    balance: "$1,250.00",
    invoiceNumber: "INV-26-4829",
    receiptNumber: "RCP-2026-0188",
    dueDate: "Aug 15, 2026",
    paymentDate: "Aug 2, 2026",
    unitLabel: "Unit 4B",
    property: "Horizon Residences",
    periodLabel: "Aug 1, 2026 – Aug 31, 2026",
    notes: "",
    year,
  };

  if (type === EmailTemplateType.RECEIPT) {
    return { ...base, remainingBalance: "$0.00", balance: "$0.00" };
  }
  if (type === EmailTemplateType.OTHER) {
    return {
      ...base,
      notes:
        "Please note our office will be closed next Friday for a public holiday.",
    };
  }
  return base;
}

/**
 * Repair bodies that were HTML-escaped by the global sanitize middleware
 * before intentional HTML fields were excluded.
 */
export function normalizeEmailHtmlBody(html: string): string {
  const trimmed = html?.trim() ?? "";
  if (!trimmed) return trimmed;
  const hasEscapedTags = /&lt;\/?[a-z!]/i.test(trimmed);
  const hasRealTags = /<\/?[a-z!]/i.test(trimmed);
  if (hasEscapedTags && !hasRealTags) {
    return decodeHtmlEntities(trimmed);
  }
  return trimmed;
}

export function toPublicEmailTemplate(row: EmailTemplate) {
  return {
    id: row.id,
    companyId: row.companyId,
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
