import { Injectable } from "@nestjs/common";
import crypto from "crypto";
import { reportRequestFault } from "@/lib/request-fault";
import { buildResendConfig, sendResendTestMessage, verifyResendApiKey } from "@/services/integration/resend.service";
import { fetchHormuudToken, normalizeSmsPhone, sendHormuudSms } from "@/services/sms/hormuud.client";
import { decryptSmsSecret, encryptSmsSecret, isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import type { CredentialCipherPort, EmailProviderPort, EmailSender, RequestFaultsPort, SmsProviderPort } from "../application/company-settings";

/** Company settings A's outside world (issue #221): Resend, Hormuud, the credential cipher and the request-fault alarm. */

@Injectable()
export class SmsKeyCredentialCipher implements CredentialCipherPort {
  isConfigured(): boolean {
    return isSmsCryptoConfigured();
  }
  encrypt(plain: string): string {
    return encryptSmsSecret(plain);
  }
  decrypt(stored: string): string {
    return decryptSmsSecret(stored);
  }
  newWebhookSecret(): string {
    return crypto.randomBytes(24).toString("hex");
  }
}

@Injectable()
export class ResendEmailProvider implements EmailProviderPort {
  async verifyKey(apiKey: string): Promise<void> {
    await verifyResendApiKey(apiKey);
  }
  async sendTest(input: { sender: EmailSender; to: string; subject: string; message: string }): Promise<unknown> {
    return sendResendTestMessage({ config: buildResendConfig(input.sender), to: input.to, subject: input.subject, message: input.message });
  }
}

@Injectable()
export class HormuudSmsProvider implements SmsProviderPort {
  async checkCredentials(username: string, password: string): Promise<{ expiresInSec?: number }> {
    const { expiresInSec } = await fetchHormuudToken(username, password);
    return { expiresInSec };
  }
  normalizePhone(raw: string): string | null {
    return normalizeSmsPhone(raw);
  }
  async send(input: { username: string; password: string; mobile: string; message: string; senderid: string; refid: string }): Promise<void> {
    await sendHormuudSms(input);
  }
}

@Injectable()
export class RequestFaultAlarm implements RequestFaultsPort {
  async report(where: string, fault: unknown): Promise<void> {
    await reportRequestFault(where, fault);
  }
}
