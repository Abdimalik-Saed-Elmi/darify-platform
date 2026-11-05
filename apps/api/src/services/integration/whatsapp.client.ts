const GRAPH_BASE =
  process.env.WHATSAPP_GRAPH_API_BASE?.replace(/\/$/, "") ||
  "https://graph.facebook.com/v21.0";

export type WhatsAppApiResponse = Record<string, unknown>;

async function graphRequest(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<WhatsAppApiResponse> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as WhatsAppApiResponse;
  if (!res.ok) {
    const err = json.error as { message?: string } | undefined;
    throw new Error(err?.message || `WhatsApp API error (HTTP ${res.status})`);
  }
  return json;
}

export async function verifyWhatsAppCredentials(
  phoneNumberId: string,
  accessToken: string,
): Promise<WhatsAppApiResponse> {
  return graphRequest(`/${phoneNumberId.trim()}`, accessToken.trim(), {
    method: "GET",
  });
}

export function normalizeWhatsAppPhone(raw: string): string {
  return raw.replace(/\D/g, "");
}

export async function sendWhatsAppTextMessage(input: {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  message: string;
}): Promise<WhatsAppApiResponse> {
  const to = normalizeWhatsAppPhone(input.toPhone);
  if (to.length < 8) {
    throw new Error("Invalid WhatsApp phone number");
  }
  return graphRequest(`/${input.phoneNumberId.trim()}/messages`, input.accessToken.trim(), {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: input.message },
    }),
  });
}
