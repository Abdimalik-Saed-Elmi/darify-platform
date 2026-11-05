import { apiFetch } from "@/lib/api-client";

export type IntegrationScope = "platform" | "company" | "utility";

function integrationBase(scope: IntegrationScope, channel: "email" | "sms" | "whatsapp") {
  if (scope === "platform") {
    return `/api/v1/global/settings/integrations/${channel}`;
  }
  if (scope === "utility") {
    return `/api/v1/utility/settings/${channel}`;
  }
  return `/api/v1/admin/settings/${channel}`;
}

export async function fetchEmailSettings(scope: IntegrationScope) {
  return apiFetch<Record<string, unknown>>(integrationBase(scope, "email"));
}

export async function saveEmailSettings(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "email"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function testEmailSettings(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "email") + "/test", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function fetchSmsSettings(scope: IntegrationScope) {
  return apiFetch<Record<string, unknown>>(integrationBase(scope, "sms"));
}

export async function saveSmsSettings(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "sms"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function testSmsConnection(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "sms") + "/test", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function sendSmsTest(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "sms") + "/send-test", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function fetchWhatsAppSettings(scope: IntegrationScope) {
  return apiFetch<Record<string, unknown>>(integrationBase(scope, "whatsapp"));
}

export async function saveWhatsAppSettings(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "whatsapp"), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function connectWhatsAppWeb(scope: IntegrationScope) {
  return apiFetch(integrationBase(scope, "whatsapp") + "/web/connect", {
    method: "POST",
  });
}

export async function disconnectWhatsAppWeb(scope: IntegrationScope) {
  return apiFetch(integrationBase(scope, "whatsapp") + "/web/disconnect", {
    method: "POST",
  });
}

export async function sendWhatsAppTest(
  scope: IntegrationScope,
  body: Record<string, unknown>,
) {
  return apiFetch(integrationBase(scope, "whatsapp") + "/send-test", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Utility portal: delete custom override and inherit parent company config. */
export async function revertUtilityIntegrationToCompanyDefaults(
  scope: IntegrationScope,
  channel: "email" | "sms" | "whatsapp",
) {
  if (scope !== "utility") {
    throw new Error("Company defaults revert is only supported for utility scope");
  }
  const save =
    channel === "email"
      ? saveEmailSettings
      : channel === "sms"
        ? saveSmsSettings
        : saveWhatsAppSettings;
  return save(scope, { useCompanyDefaults: true });
}

/** Company-scoped WaafiPay (admin settings only). */
export async function fetchWaafiPaySettings() {
  return apiFetch<Record<string, unknown>>("/api/v1/admin/settings/waafipay");
}

export async function saveWaafiPaySettings(body: Record<string, unknown>) {
  return apiFetch("/api/v1/admin/settings/waafipay", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function testWaafiPayConnection(body: Record<string, unknown>) {
  return apiFetch("/api/v1/admin/settings/waafipay/test", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
