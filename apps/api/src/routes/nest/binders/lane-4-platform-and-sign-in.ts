import type { AreaBinder } from "./index";
import { adminSettingsBinder } from "./admin-settings";
import { alarmsBinder } from "./alarms";
import { auditLogBinder } from "./audit-log";
import { automationBinder } from "./automation";
import { companiesBinder } from "./companies";
import { companyBillingBinder } from "./company-billing";
import { platformIntegrationsBinder } from "./platform-integrations";
import { platformSettingsBinder } from "./platform-settings";
import { platformUsersBinder } from "./platform-users";
import { companyUsersBinder } from "./company-users";
import { moduleAccessBinder } from "./module-access";
import { signInBinder } from "./sign-in";

/**
 * LANE 4 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_4_BINDERS: readonly AreaBinder[] = [
  auditLogBinder, // the audit log: a Company's on the admin mount, everything on the global mount
  alarmsBinder, // the alarm lists: a Company's on the admin mount, the platform's on the global mount
  automationBinder, // the automation jobs, admin mount only
  moduleAccessBinder, // the Company administrator's module access, admin mount only
  adminSettingsBinder, // the last of /admin/settings: profile, automation, lease terms, WaafiPay
  companyUsersBinder, // a Company's users, on the admin and the manager mount
  companiesBinder, // platform staff's Companies, global mount only
  platformUsersBinder, // platform staff's logins, global mount only
  platformSettingsBinder, // Module switches, system settings and e-mail templates, global mount only
  companyBillingBinder, // what the platform bills a Company, global mount only
  platformIntegrationsBinder, // the platform's own e-mail, SMS, WhatsApp and WaafiPay, global mount only
  signInBinder, // sign-in and a login's own password, on /auth and /settings
];
