import { beforeEach, describe, expect, it, vi } from "vitest";

const recordOutboundMessage = vi.fn(async () => undefined);
const sendResendMessage = vi.fn();
const sendWhatsAppWebMessage = vi.fn();
const sendWhatsAppWebDocument = vi.fn();

vi.mock("@/services/messaging/outbound-message-record", () => ({
  recordOutboundMessage: (...args: unknown[]) =>
    (recordOutboundMessage as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("@/services/integration/resend.service", () => ({
  sendResendMessage: (...args: unknown[]) =>
    (sendResendMessage as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("@/services/integration/whatsapp-web.service", () => ({
  sessionKeyFromScope: () => "company:c1",
  sendWhatsAppWebMessage: (...args: unknown[]) =>
    (sendWhatsAppWebMessage as (...a: unknown[]) => unknown)(...args),
  sendWhatsAppWebDocument: (...args: unknown[]) =>
    (sendWhatsAppWebDocument as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("@/services/integration/whatsapp-settings.helper", () => ({
  buildWhatsAppHooks: () => ({}),
}));

import { sendEmailLogged, sendWhatsAppLogged } from "./logged-send";

const PHONE = "+252616666886";
const config = { apiKey: "re_x", fromEmail: "a@b.co" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sendEmailLogged", () => {
  it("logs a SENT email with provider id and related entity", async () => {
    sendResendMessage.mockResolvedValue({ messageId: "msg_1" });
    const r = await sendEmailLogged({
      companyId: "c1",
      sentById: "u1",
      config,
      to: "t@x.co",
      subject: "Hi",
      html: "<p>Body</p>",
      relatedType: "INVOICE",
      relatedId: "inv1",
    });
    expect(r).toEqual({ success: true, providerMessageId: "msg_1" });
    expect(recordOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "c1",
        sentById: "u1",
        channel: "EMAIL",
        to: "t@x.co",
        subject: "Hi",
        status: "SENT",
        providerMessageId: "msg_1",
        relatedType: "INVOICE",
        relatedId: "inv1",
      }),
    );
  });

  it("logs a FAILED email with the provider error and never throws", async () => {
    sendResendMessage.mockRejectedValue(new Error("domain not verified"));
    const r = await sendEmailLogged({
      companyId: "c1",
      config,
      to: "t@x.co",
      subject: "Hi",
      html: "<p>Body</p>",
      relatedType: "PAYMENT",
      relatedId: "p1",
    });
    expect(r).toEqual({ success: false, error: "domain not verified" });
    expect(recordOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "EMAIL",
        status: "FAILED",
        error: "domain not verified",
        relatedType: "PAYMENT",
        relatedId: "p1",
      }),
    );
  });

  it("logs FAILED without calling the provider when email is not configured", async () => {
    const r = await sendEmailLogged({
      companyId: "c1",
      config: null,
      to: "t@x.co",
      subject: "Hi",
      html: "<p>Body</p>",
    });
    expect(r.success).toBe(false);
    expect(sendResendMessage).not.toHaveBeenCalled();
    expect(recordOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({ status: "FAILED", channel: "EMAIL" }),
    );
  });
});

describe("sendWhatsAppLogged", () => {
  const scope = { type: "company" as const, companyId: "c1" };

  it("logs a SENT text message", async () => {
    sendWhatsAppWebMessage.mockResolvedValue(undefined);
    const r = await sendWhatsAppLogged({
      companyId: "c1",
      scope,
      to: PHONE,
      body: "Rent reminder",
      relatedType: "UTILITY_BILL",
      relatedId: "b1",
    });
    expect(r).toEqual({ success: true });
    expect(sendWhatsAppWebDocument).not.toHaveBeenCalled();
    expect(recordOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "WHATSAPP",
        to: PHONE,
        body: "Rent reminder",
        status: "SENT",
        relatedType: "UTILITY_BILL",
        relatedId: "b1",
      }),
    );
  });

  it("sends the document when given and logs failures", async () => {
    sendWhatsAppWebDocument.mockRejectedValue(new Error("session closed"));
    const r = await sendWhatsAppLogged({
      companyId: "c1",
      scope,
      to: PHONE,
      body: "Receipt",
      document: { base64: "QUJD", filename: "Receipt.pdf" },
      relatedType: "PAYMENT",
      relatedId: "p1",
    });
    expect(r).toEqual({ success: false, error: "session closed" });
    expect(sendWhatsAppWebDocument).toHaveBeenCalledWith(
      "company:c1",
      PHONE,
      "QUJD",
      "Receipt.pdf",
      "Receipt",
      {},
    );
    expect(recordOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "WHATSAPP",
        status: "FAILED",
        error: "session closed",
      }),
    );
  });
});
