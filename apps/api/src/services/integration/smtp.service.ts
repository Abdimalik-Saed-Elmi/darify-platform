import fs from "fs";
import tls from "tls";
import nodemailer from "nodemailer";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  useTls: boolean;
  username?: string | null;
  password?: string | null;
  fromEmail: string;
  fromName?: string | null;
};

export function buildSmtpConfig(input: {
  host: string;
  port?: number | null;
  useTls?: boolean | null;
  username?: string | null;
  password?: string | null;
  fromEmail: string;
  fromName?: string | null;
}): SmtpConfig {
  const port = input.port ?? 587;
  const secure = port === 465;
  return {
    host: input.host.trim(),
    port,
    secure,
    useTls: input.useTls ?? !secure,
    username: input.username?.trim() || null,
    password: input.password || null,
    fromEmail: input.fromEmail.trim(),
    fromName: input.fromName?.trim() || null,
  };
}

/**
 * How mail reaches its server: the server's certificate is always checked, against the public authorities, and also
 * against the one in SMTP_CA_FILE when that setting names a file (a company's own mail server with its own authority).
 */
export function smtpTlsOptions(env: NodeJS.ProcessEnv = process.env): tls.ConnectionOptions {
  const file = env.SMTP_CA_FILE?.trim();
  if (!file) return { rejectUnauthorized: true };
  let own: string;
  try {
    own = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(`SMTP_CA_FILE names ${file}, which cannot be read.`);
  }
  return { rejectUnauthorized: true, ca: [...tls.rootCertificates, own] };
}

export function createSmtpTransport(cfg: SmtpConfig) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth:
      cfg.username && cfg.password
        ? { user: cfg.username, pass: cfg.password }
        : undefined,
    requireTLS: cfg.useTls && !cfg.secure,
    tls: smtpTlsOptions(),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 15_000,
    pool: false,
  } as nodemailer.TransportOptions);
}

export async function verifySmtpConnection(cfg: SmtpConfig) {
  const transport = createSmtpTransport(cfg);
  await transport.verify();
}

export async function sendSmtpTestMessage(input: {
  config: SmtpConfig;
  to: string;
  subject: string;
  message: string;
}) {
  const transport = createSmtpTransport(input.config);
  await transport.verify();
  const fromLabel = input.config.fromName || "Sukaan";
  const info = await transport.sendMail({
    from: `"${fromLabel}" <${input.config.fromEmail}>`,
    to: input.to.trim(),
    subject: input.subject.trim(),
    text: input.message,
    html: `<div style="font-family:Inter,sans-serif;line-height:1.6;color:#334155"><p>${input.message.replace(/\n/g, "<br/>")}</p><p style="font-size:12px;color:#94a3b8">This is a test message from your integration settings.</p></div>`,
  });
  return {
    messageId: info.messageId,
    accepted: info.accepted,
    rejected: info.rejected,
    response: info.response,
  };
}

export type SmtpAttachment = {
  filename: string;
  content: Buffer;
  contentType?: string;
};

export async function sendSmtpMessage(input: {
  config: SmtpConfig;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: SmtpAttachment[];
}) {
  const transport = createSmtpTransport(input.config);
  const fromLabel = input.config.fromName || "Sukaan";
  const info = await transport.sendMail({
    from: `"${fromLabel}" <${input.config.fromEmail}>`,
    to: input.to.trim(),
    subject: input.subject.trim(),
    text: input.text,
    html: input.html,
    attachments: input.attachments?.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType ?? "application/pdf",
    })),
  });
  return {
    messageId: info.messageId,
    accepted: info.accepted,
    rejected: info.rejected,
  };
}
