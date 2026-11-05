import { PlatformEmailTemplateType } from "@prisma/client";

/** Professional SkyProperty onboarding email HTML (welcome + credentials). */

export const PLATFORM_WELCOME_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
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
<img src="{{platformLogo}}" alt="SkyProperty" height="45" style="display:block;height:45px;width:auto;max-width:180px;object-fit:contain;border:0;"/>
</td>
<td align="right" valign="middle">
<p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.12em;font-weight:600;">Powered by</p>
<p style="margin:5px 0 0;font-size:15px;color:#0f172a;font-weight:700;">Sky Nova Technology</p>
</td>
</tr>
</table>
<div style="height:3px;background:#0d9488;margin-top:28px;"></div>
<p style="margin:28px 0 8px;font-size:12px;color:#0d9488;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Account Setup Completed</p>
<h1 style="margin:0;font-size:28px;line-height:1.3;color:#0f172a;font-weight:700;">Welcome to SkyProperty</h1>
<p style="margin:12px 0 0;font-size:15px;color:#64748b;line-height:1.6;">Your property management workspace has been successfully created.</p>
</td>
</tr>

<tr>
<td style="padding:40px;">
<h2 style="margin:0 0 14px;font-size:21px;color:#0f172a;font-weight:700;">Hello {{adminName}},</h2>
<p style="margin:0 0 28px;font-size:15px;color:#475569;line-height:1.7;">
Welcome to <strong style="color:#0f172a;">SkyProperty</strong>.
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
If you need any assistance with your SkyProperty setup, our support team will be happy to help you.
</p>
</td>
</tr>

<tr>
<td style="padding:32px 40px;background:#ffffff;border-top:1px solid #e2e8f0;text-align:center;">
<img src="{{developerLogo}}" alt="Sky Nova Technology" height="52" style="display:block;margin:0 auto 16px;height:52px;width:auto;max-width:200px;object-fit:contain;border:0;"/>
<p style="margin:0;font-size:17px;font-weight:700;color:#0f172a;">SkyProperty</p>
<p style="margin:8px 0 18px;font-size:13px;color:#64748b;line-height:1.6;">
Professional Property Management System<br/>
Developed by <strong style="color:#0f172a;">Sky Nova Technology</strong>
</p>
<table cellpadding="0" cellspacing="0" align="center">
<tr>
<td style="padding:0 8px;font-size:13px;color:#475569;">0771993322</td>
<td style="padding:0 8px;font-size:13px;color:#475569;">|</td>
<td style="padding:0 8px;font-size:13px;color:#475569;">0771993311</td>
</tr>
</table>
<p style="margin:14px 0 0;font-size:13px;color:#475569;line-height:1.8;">
info@skyport.so<br/>
Enza Home, Wabari District<br/>
Mogadishu, Somalia
</p>
<div style="height:1px;background:#e2e8f0;margin:24px 0;"></div>
<p style="margin:0;font-size:12px;color:#94a3b8;">© {{year}} Sky Nova Technology. All rights reserved.</p>
<p style="margin:8px 0 0;font-size:12px;color:#94a3b8;">Official notification from SkyProperty.</p>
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
<img src="{{platformLogo}}" alt="SkyProperty" height="45" style="display:block;height:45px;width:auto;max-width:180px;object-fit:contain;border:0;"/>
</td>
<td align="right" valign="middle">
<p style="margin:0;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.12em;font-weight:600;">Powered by</p>
<p style="margin:5px 0 0;font-size:15px;color:#0f172a;font-weight:700;">Sky Nova Technology</p>
</td>
</tr>
</table>
<div style="height:3px;background:#0d9488;margin-top:28px;"></div>
<p style="margin:28px 0 8px;font-size:12px;color:#0d9488;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Account Access</p>
<h1 style="margin:0;font-size:28px;line-height:1.3;color:#0f172a;font-weight:700;">Your login credentials</h1>
<p style="margin:12px 0 0;font-size:15px;color:#64748b;line-height:1.6;">Use these details to sign in to your SkyProperty workspace.</p>
</td>
</tr>

<tr>
<td style="padding:40px;">
<h2 style="margin:0 0 14px;font-size:21px;color:#0f172a;font-weight:700;">Hello {{adminName}},</h2>
<p style="margin:0 0 28px;font-size:15px;color:#475569;line-height:1.7;">
Welcome to <strong style="color:#0f172a;">SkyProperty</strong>.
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
<td style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#64748b;">Temporary Password</td>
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
<a href="{{loginUrl}}" style="display:inline-block;padding:13px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">Sign in to SkyProperty</a>
</td>
</tr>
</table>

<p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#64748b;">
For your security, please change your temporary password after your first login.
</p>
<p style="margin:24px 0 0;font-size:14px;line-height:1.65;color:#0f172a;">
Do not forward this email. If you did not expect this account creation, please contact our support team immediately.
</p>
</td>
</tr>

<tr>
<td style="padding:32px 40px;background:#ffffff;border-top:1px solid #e2e8f0;text-align:center;">
<img src="{{developerLogo}}" alt="Sky Nova Technology" height="52" style="display:block;margin:0 auto 16px;height:52px;width:auto;max-width:200px;object-fit:contain;border:0;"/>
<p style="margin:0;font-size:17px;font-weight:700;color:#0f172a;">SkyProperty</p>
<p style="margin:8px 0 18px;font-size:13px;color:#64748b;line-height:1.6;">
Professional Property Management System<br/>
Developed by <strong style="color:#0f172a;">Sky Nova Technology</strong>
</p>
<p style="margin:0;font-size:13px;color:#475569;line-height:1.8;">
0771993322 | 0771993311<br/>
info@skyport.so<br/>
Enza Home, Wabari District<br/>
Mogadishu, Somalia
</p>
<div style="height:1px;background:#e2e8f0;margin:24px 0;"></div>
<p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.6;">
© {{year}} Sky Nova Technology. All rights reserved.<br/>
This is an official notice regarding your SkyProperty account.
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
      subject: "Welcome to SkyProperty — {{companyName}}",
      htmlBody: PLATFORM_WELCOME_HTML,
    },
    {
      name: "Admin credentials",
      type: PlatformEmailTemplateType.CREDENTIALS,
      subject: "Your SkyProperty login credentials — {{companyName}}",
      htmlBody: PLATFORM_CREDENTIALS_HTML,
    },
  ] as const;
}
