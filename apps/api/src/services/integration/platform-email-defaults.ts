import { PlatformEmailTemplateType } from "@prisma/client";

/**
 * Sukaan onboarding e-mail HTML (welcome + credentials). Round 10 H3: the platform is Sukaan in
 * every visible text; the predecessor's developer credit is gone. The version marker below is
 * what ensureDefaultPlatformEmailTemplates() tests to upgrade a stored default once, so a stored
 * template is never rewritten on every read. Bump it whenever these defaults change.
 * v3 (Brief 15 E): the predecessor's footer contacts are replaced by visible placeholders until
 * the owner supplies Sukaan's phone, e-mail and postal address. Never invent them.
 */
export const PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER = "sukaan-platform-email-v4";

export const PLATFORM_WELCOME_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- sukaan-platform-email-v4 -->
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 16px;">
<tr>
<td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">

<tr>
<td style="padding:36px 40px;background:#ffffff;border-bottom:1px solid #e2e8f0;">
<table width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="left" valign="middle">
<img src="{{platformLogo}}" alt="Sukaan" height="45" style="display:block;height:45px;width:auto;max-width:180px;object-fit:contain;border:0;"/>
</td>
</tr>
</table>
<div style="height:3px;background:#0d9488;margin-top:28px;"></div>
<p style="margin:28px 0 8px;font-size:12px;color:#0d9488;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Account Setup Completed</p>
<h1 style="margin:0;font-size:28px;line-height:1.3;color:#0f172a;font-weight:700;">Welcome to Sukaan</h1>
<p style="margin:12px 0 0;font-size:15px;color:#64748b;line-height:1.6;">Your property management workspace has been successfully created.</p>
</td>
</tr>

<tr>
<td style="padding:40px;">
<h2 style="margin:0 0 14px;font-size:21px;color:#0f172a;font-weight:700;">Hello {{adminName}},</h2>
<p style="margin:0 0 28px;font-size:15px;color:#475569;line-height:1.7;">
Welcome to <strong style="color:#0f172a;">Sukaan</strong>.
Your company account has been successfully created and configured.
You can now manage your properties, buildings, tenants, payments, and daily operations through your dedicated workspace.
</p>

<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
<tr>
<td style="padding:24px;">
<table width="100%" cellpadding="0" cellspacing="0">
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Company</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:600;color:#0f172a;">{{companyName}}</td>
</tr>
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Company Email</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:600;color:#0f172a;">{{companyEmail}}</td>
</tr>
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Phone</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:600;color:#0f172a;">{{companyPhone}}</td>
</tr>
<tr>
<td style="padding:12px 0;font-size:14px;color:#64748b;">Administrator</td>
<td align="right" style="padding:12px 0;font-size:14px;font-weight:600;color:#0f172a;">{{adminName}}</td>
</tr>
</table>
</td>
</tr>
</table>

<p style="margin:32px 0 0;font-size:14px;color:#475569;line-height:1.7;">
Your login credentials will be delivered in a separate email.
For security reasons, please keep your credentials confidential and change your password after your first login.
</p>
<p style="margin:24px 0 0;font-size:14px;color:#475569;line-height:1.7;">
If you need any assistance with your Sukaan setup, our support team will be happy to help you.
</p>
</td>
</tr>

<tr>
<td style="padding:32px 40px;background:#ffffff;border-top:1px solid #e2e8f0;text-align:center;">
<p style="margin:0;font-size:17px;font-weight:700;color:#0f172a;">Sukaan</p>
<p style="margin:8px 0 18px;font-size:13px;color:#64748b;line-height:1.6;">
Professional Property Management System
</p>
<table cellpadding="0" cellspacing="0" align="center">
<tr>
<td style="padding:0 8px;font-size:13px;color:#475569;">[phone to be supplied]</td>
</tr>
</table>
<p style="margin:14px 0 0;font-size:13px;color:#475569;line-height:1.8;">
[e-mail to be supplied]<br/>
[postal address to be supplied]
</p>
<div style="height:1px;background:#e2e8f0;margin:24px 0;"></div>
<p style="margin:0;font-size:12px;color:#94a3b8;">© {{year}} Sukaan.</p>
<p style="margin:8px 0 0;font-size:12px;color:#94a3b8;">Official notification from Sukaan.</p>
</td>
</tr>

</table>
</td>
</tr>
</table>
</body>
</html>`;

export const PLATFORM_CREDENTIALS_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- sukaan-platform-email-v4 -->
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 16px;">
<tr>
<td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">

<tr>
<td style="padding:36px 40px;background:#ffffff;border-bottom:1px solid #e2e8f0;">
<table width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="left" valign="middle">
<img src="{{platformLogo}}" alt="Sukaan" height="45" style="display:block;height:45px;width:auto;max-width:180px;object-fit:contain;border:0;"/>
</td>
</tr>
</table>
<div style="height:3px;background:#0d9488;margin-top:28px;"></div>
<p style="margin:28px 0 8px;font-size:12px;color:#0d9488;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Account Access</p>
<h1 style="margin:0;font-size:28px;line-height:1.3;color:#0f172a;font-weight:700;">Your login credentials</h1>
<p style="margin:12px 0 0;font-size:15px;color:#64748b;line-height:1.6;">Use these details to sign in to your Sukaan workspace.</p>
</td>
</tr>

<tr>
<td style="padding:40px;">
<h2 style="margin:0 0 14px;font-size:21px;color:#0f172a;font-weight:700;">Hello {{adminName}},</h2>
<p style="margin:0 0 28px;font-size:15px;color:#475569;line-height:1.7;">
Welcome to <strong style="color:#0f172a;">Sukaan</strong>.
Your company account has been successfully created and configured.
Below are your administrator sign-in credentials for <strong style="color:#0f172a;">{{companyName}}</strong>.
</p>

<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
<tr>
<td style="padding:24px;">
<table width="100%" cellpadding="0" cellspacing="0">
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Company</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:600;color:#0f172a;">{{companyName}}</td>
</tr>
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Email</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:600;color:#0f172a;">{{adminEmail}}</td>
</tr>
<tr>
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Password</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:700;color:#0d9488;">{{temporaryPassword}}</td>
</tr>
<tr>
<td style="padding:12px 0;font-size:14px;color:#64748b;">Administrator</td>
<td align="right" style="padding:12px 0;font-size:14px;font-weight:600;color:#0f172a;">{{adminName}}</td>
</tr>
</table>
</td>
</tr>
</table>

<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 0;">
<tr>
<td style="border-radius:8px;background:#0d9488;">
<a href="{{invitationLink}}" style="display:inline-block;padding:13px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">Set your password</a>
</td>
</tr>
</table>

<p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#64748b;">
This link is for you alone and nobody here can see the password you choose. It stops working {{invitationExpires}}; if it has, ask for another.
</p>
<p style="margin:24px 0 0;font-size:14px;line-height:1.65;color:#0f172a;">
Do not forward this email. If you did not expect this account creation, please contact our support team immediately.
</p>
</td>
</tr>

<tr>
<td style="padding:32px 40px;background:#ffffff;border-top:1px solid #e2e8f0;text-align:center;">
<p style="margin:0;font-size:17px;font-weight:700;color:#0f172a;">Sukaan</p>
<p style="margin:8px 0 18px;font-size:13px;color:#64748b;line-height:1.6;">
Professional Property Management System
</p>
<p style="margin:0;font-size:13px;color:#475569;line-height:1.8;">
[phone to be supplied]<br/>
[e-mail to be supplied]<br/>
[postal address to be supplied]
</p>
<div style="height:1px;background:#e2e8f0;margin:24px 0;"></div>
<p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.6;">
© {{year}} Sukaan.<br/>
This is an official notice regarding your Sukaan account.
</p>
</td>
</tr>

</table>
</td>
</tr>
</table>
</body>
</html>`;

export function getPlatformDefaultTemplateDefs() {
  return [
    {
      name: "Company welcome",
      type: PlatformEmailTemplateType.WELCOME,
      subject: "Welcome to Sukaan — {{companyName}}",
      htmlBody: PLATFORM_WELCOME_HTML,
    },
    {
      name: "Admin credentials",
      type: PlatformEmailTemplateType.CREDENTIALS,
      subject: "Your Sukaan login credentials — {{companyName}}",
      htmlBody: PLATFORM_CREDENTIALS_HTML,
    },
  ] as const;
}
