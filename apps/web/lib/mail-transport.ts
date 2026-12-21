import fs from "fs";
import tls from "tls";
import nodemailer from "nodemailer";

/**
 * The mailbox of web.env (SMTP_HOST, SMTP_PORT, EMAIL_USER, EMAIL_PASS), as the notification routes send through it.
 *
 * The mail server's certificate is always checked, against the public authorities, and also against the one in
 * SMTP_CA_FILE when that setting names a file (a company's own mail server with its own authority).
 */
export function mailTlsOptions(env: NodeJS.ProcessEnv = process.env): tls.ConnectionOptions {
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

export function createMailTransport(timeoutMs: number, env: NodeJS.ProcessEnv = process.env) {
  const port = parseInt(env.SMTP_PORT || "587", 10);
  // SSL/TLS from the first byte on port 465 unless SMTP_SECURE says otherwise; STARTTLS, and only with it, elsewhere.
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465;
  return nodemailer.createTransport({
    host: env.SMTP_HOST || "smtp.zoho.com",
    port,
    secure,
    auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS },
    requireTLS: !secure,
    tls: mailTlsOptions(env),
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });
}
