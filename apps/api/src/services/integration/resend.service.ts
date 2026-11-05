import { Resend } from "resend";

export type ResendConfig = {
  apiKey: string;
  fromEmail: string;
  fromName?: string | null;
};

export type ResendAttachment = {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  /** When set, embed as inline image via `cid:{contentId}` in HTML. */
  contentId?: string;
};

export function buildResendConfig(input: {
  apiKey: string;
  fromEmail: string;
  fromName?: string | null;
}): ResendConfig {
  return {
    apiKey: input.apiKey.trim(),
    fromEmail: input.fromEmail.trim(),
    fromName: input.fromName?.trim() || null,
  };
}

function formatFrom(cfg: ResendConfig): string {
  const label = cfg.fromName || "SkyProperty";
  return `${label} <${cfg.fromEmail}>`;
}

function createClient(apiKey: string) {
  return new Resend(apiKey);
}

function throwIfResendError(error: unknown, fallback: string): never {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as { message?: unknown }).message || fallback);
    throw new Error(msg);
  }
  throw new Error(fallback);
}

/** Validate API key by listing domains (no email sent). */
export async function verifyResendApiKey(apiKey: string): Promise<void> {
  const resend = createClient(apiKey.trim());
  const { error } = await resend.domains.list();
  if (error) {
    throwIfResendError(error, "Resend API key verification failed");
  }
}

export async function sendResendMessage(input: {
  config: ResendConfig;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: ResendAttachment[];
}) {
  const resend = createClient(input.config.apiKey);
  const text =
    input.text?.trim() ||
    (input.html
      ? input.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      : "");
  const html =
    input.html?.trim() ||
    `<div style="font-family:Inter,sans-serif;line-height:1.6;color:#334155"><p>${(input.text || "").replace(/\n/g, "<br/>")}</p></div>`;

  const { data, error } = await resend.emails.send({
    from: formatFrom(input.config),
    to: [input.to.trim()],
    subject: input.subject.trim(),
    html,
    text: text || undefined,
    attachments: input.attachments?.map((a) => ({
      filename: a.filename,
      content:
        typeof a.content === "string"
          ? a.content
          : a.content.toString("base64"),
      contentType:
        a.contentType ??
        (a.contentId
          ? undefined
          : "application/pdf"),
      ...(a.contentId ? { contentId: a.contentId } : {}),
    })),
  });

  if (error) {
    throwIfResendError(error, "Failed to send email via Resend");
  }

  return {
    messageId: data?.id ?? null,
    accepted: [input.to.trim()],
    rejected: [] as string[],
  };
}

export async function sendResendTestMessage(input: {
  config: ResendConfig;
  to: string;
  subject: string;
  message: string;
}) {
  await verifyResendApiKey(input.config.apiKey);
  return sendResendMessage({
    config: input.config,
    to: input.to,
    subject: input.subject,
    text: input.message,
    html: `<div style="font-family:Inter,sans-serif;line-height:1.6;color:#334155"><p>${input.message.replace(/\n/g, "<br/>")}</p><p style="font-size:12px;color:#94a3b8">This is a test message from your Resend integration settings.</p></div>`,
  });
}
